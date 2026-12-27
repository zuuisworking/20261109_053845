const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const GuestVisit = require('./guestModel');
const config = require('../../config');
const AppError = require('../../shared/errors/AppError');
const {
  GUEST_OFFICER_NAME_MAX_LENGTH,
} = require('../../shared/constants/domainLimits');
const { guestSyncCoordinator } = require('./guestSyncCoordinator');
const {
  ALLOWED_IMAGE_MIME_TYPES,
  createImageStorage,
  detectImageType,
} = require('../../shared/storage/imageStorage');

const UPSTREAM_TIMEOUT_MS = 10000;
const MAX_UPSTREAM_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_GUEST_IMAGE_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_GUEST_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_GUEST_IMAGE_ATTEMPTS_PER_SYNC = 50;
const GUEST_IMAGE_SYNC_DEADLINE_MS = 30000;
const MAX_REDIRECTS = 2;
const GOOGLE_FORM_INITIAL_HOST = 'script.google.com';
const GOOGLE_FORM_REDIRECT_HOST = 'script.googleusercontent.com';
const GOOGLE_FORM_REDIRECT_PATH = '/macros/echo';
const GOOGLE_FORM_REDIRECT_QUERY_KEY = 'user_content_key';
const GOOGLE_FORM_REDIRECT_QUERY_KEYS = new Set([
  GOOGLE_FORM_REDIRECT_QUERY_KEY,
  'lib',
]);
const DATABASE_BATCH_SIZE = 500;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const MAX_PAGE_NUMBER = 10000;
const MAX_INVALID_SAMPLES = 100;
const GOOGLE_FORM_IMAGE_ACTION = 'image';

const guestImageStorage = createImageStorage({
  rootDirectory: config.uploadDir,
  directoryName: 'guests',
  maxBytes: MAX_GUEST_IMAGE_BYTES,
});

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function validationDetails(path, code, message) {
  return [{ path, code, message }];
}

function semanticValidationError(message, details) {
  return new AppError(message, 422, details, 'VALIDATION_ERROR');
}

function databaseUnavailableError(error) {
  console.error('[GuestSync] Database operation failed.', {
    name: error?.name || 'Error',
    code: error?.code || null,
  });
  return new AppError(
    'Database tidak tersedia untuk sinkronisasi tamu.',
    503,
    null,
    'DEPENDENCY_UNAVAILABLE',
  );
}

async function runGuestDatabaseOperation(operation) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AppError || error?.code === 11000) throw error;
    throw databaseUnavailableError(error);
  }
}

function parseBoundedInteger(value, fallback, minimum, maximum, path) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw semanticValidationError(
      'Permintaan tidak valid.',
      validationDetails(
        path,
        'VALIDATION_ERROR',
        `${path} harus berupa bilangan bulat antara ${minimum} dan ${maximum}.`,
      ),
    );
  }
  return parsed;
}

function isPlaceholder(value) {
  if (value === undefined || value === null) return true;
  const normalized = String(value).trim().toLowerCase();
  return normalized === '' || normalized === '-' || normalized === 'n/a' || normalized === 'null';
}

function sourceText(value) {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    if (Object.prototype.hasOwnProperty.call(value, 'text')) {
      return String(value.text).trim();
    }
  }
  const text = String(value).trim();
  return text === '' ? null : text;
}

function normalizeSourceTimestamp(value) {
  if (value === null || value === undefined) {
    return { timestamp: null, timestampRaw: null };
  }

  const timestampRaw = String(value).trim();
  if (!timestampRaw) return { timestamp: null, timestampRaw: null };

  const parsed = new Date(timestampRaw);
  if (Number.isNaN(parsed.getTime())) {
    return { timestamp: null, timestampRaw };
  }
  return { timestamp: parsed, timestampRaw };
}

function pickSourceValue(item, keys) {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(item, key)) {
      const value = sourceText(item[key]);
      if (value !== null) return value;
    }
  }
  return null;
}

function hasSourceField(item, keys) {
  return keys.some((key) => Object.prototype.hasOwnProperty.call(item, key));
}

function pickSourceArray(item, keys) {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(item, key)) {
      const value = item[key];
      if (Array.isArray(value)) return value;
    }
  }
  return null;
}

function parseImageSize(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= MAX_GUEST_IMAGE_BYTES
    ? parsed
    : null;
}

function readSourceImageEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const fileId = pickSourceValue(entry, ['fileId', 'file_id', 'id', 'imageFileId']);
  if (!fileId) return null;
  return {
    fileId,
    name: pickSourceValue(entry, ['name', 'imageName', 'image_name']),
    mimeType: pickSourceValue(entry, ['mimeType', 'mime_type', 'imageMimeType']),
    size: parseImageSize(pickSourceValue(entry, ['size', 'imageSize', 'image_size'])),
  };
}

/**
 * Membaca status foto dari satu record sumber. Mendukung dua kontrak:
 * - baru: `images` (array `{fileId,name,mimeType,size}`);
 * - legacy (deployment lama): satu `imageFileId`/`imageName`/`imageMimeType`/`imageSize`.
 *
 * Mengembalikan `null` bila record tidak membawa kontrak foto sama sekali, jika
 * tidak `{ status, errorCode, images: [] }`.
 */
function readSourceImages(item) {
  const rawImages = pickSourceArray(item, ['images', 'imageFiles', 'image_files']);
  const hasImagesContract = Array.isArray(rawImages);
  const legacyFileId = pickSourceValue(item, ['imageFileId', 'image_file_id']);
  const rawStatus = pickSourceValue(item, ['imageStatus', 'image_status']);
  const hasLegacyContract = hasSourceField(item, [
    'imageFileId',
    'image_file_id',
    'imageStatus',
    'image_status',
  ]);

  if (!hasImagesContract && !hasLegacyContract) return null;

  const images = [];
  if (hasImagesContract) {
    for (const entry of rawImages) {
      const parsed = readSourceImageEntry(entry);
      if (parsed) images.push(parsed);
    }
  } else if (legacyFileId) {
    const legacy = readSourceImageEntry({
      fileId: legacyFileId,
      name: pickSourceValue(item, ['imageName', 'image_name']),
      mimeType: pickSourceValue(item, ['imageMimeType', 'image_mime_type']),
      size: pickSourceValue(item, ['imageSize', 'image_size']),
    });
    if (legacy) images.push(legacy);
  }

  let status = String(rawStatus || '').trim().toLowerCase();
  if (!['none', 'available', 'failed'].includes(status)) {
    status = images.length > 0 ? 'available' : 'none';
  }
  if (status === 'none' && images.length > 0) status = 'available';

  return {
    status,
    errorCode: pickSourceValue(item, ['imageErrorCode', 'image_error_code']),
    images,
  };
}

function isValidGoogleFormImageFileId(value) {
  return (
    typeof value === 'string' &&
    value.length >= 10 &&
    value.length <= 512 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

function buildGoogleFormListUrl(baseUrl, token) {
  if (!token) {
    throw new AppError(
      'Token sinkronisasi Google Form belum dikonfigurasi di server.',
      503,
      null,
      'GOOGLE_FORM_LIST_TOKEN_NOT_CONFIGURED',
    );
  }

  const listUrl = new URL(baseUrl);
  listUrl.searchParams.set('token', token);
  return listUrl;
}

function buildGoogleFormImageRelayUrl(baseUrl, fileId, token) {
  if (!token) {
    throw new AppError(
      'Relay foto Google Form belum dikonfigurasi di server.',
      503,
      null,
      'IMAGE_RELAY_NOT_CONFIGURED',
    );
  }
  if (!isValidGoogleFormImageFileId(fileId)) {
    throw new AppError(
      'Identifier foto Google Form tidak valid.',
      502,
      null,
      'INVALID_IMAGE_REFERENCE',
    );
  }

  const relayUrl = new URL(baseUrl);
  relayUrl.searchParams.set('action', GOOGLE_FORM_IMAGE_ACTION);
  relayUrl.searchParams.set('fileId', fileId);
  relayUrl.searchParams.set('token', token);
  return relayUrl;
}

function relayErrorToAppError(errorCode) {
  const normalized = String(errorCode || '').trim().toUpperCase();
  const mappings = {
    UNAUTHORIZED: ['IMAGE_RELAY_UNAUTHORIZED', 502],
    INVALID_FILE_ID: ['INVALID_IMAGE_REFERENCE', 502],
    FILE_NOT_FOUND: ['IMAGE_FILE_NOT_FOUND', 502],
    UNSUPPORTED_IMAGE_TYPE: ['IMAGE_RELAY_INVALID_IMAGE', 502],
    IMAGE_SIZE_INVALID: ['IMAGE_RELAY_INVALID_IMAGE', 502],
    IMAGE_UNAVAILABLE: ['IMAGE_RELAY_ERROR', 502],
    IMAGE_RELAY_NOT_CONFIGURED: ['IMAGE_RELAY_NOT_CONFIGURED', 503],
  };
  const mapping = mappings[normalized] || ['IMAGE_RELAY_ERROR', 502];
  return new AppError(
    'Relay foto Google Apps Script tidak dapat menyediakan foto.',
    mapping[1],
    null,
    mapping[0]
  );
}

function upstreamInvalidResponseError(message) {
  return new AppError(message, 502, null, 'UPSTREAM_INVALID_RESPONSE');
}

function upstreamListErrorToAppError(errorCode) {
  const normalized = String(errorCode || '').trim().toUpperCase();
  if (normalized === 'UNAUTHORIZED') {
    return new AppError(
      'Google Apps Script menolak token sinkronisasi.',
      502,
      null,
      'UPSTREAM_AUTH_FAILED',
    );
  }
  if (normalized === 'LIST_AUTH_NOT_CONFIGURED') {
    return new AppError(
      'Autentikasi Google Apps Script belum dikonfigurasi di server.',
      503,
      null,
      'UPSTREAM_AUTH_NOT_CONFIGURED',
    );
  }

  return new AppError(
    'Google Apps Script mengembalikan respons sinkronisasi yang tidak valid.',
    502,
    null,
    'UPSTREAM_INVALID_RESPONSE',
  );
}

function decodeRelayImagePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AppError('Payload foto Google Form tidak valid.', 502, null, 'INVALID_IMAGE_RESPONSE');
  }

  if (payload.error) {
    throw relayErrorToAppError(payload.error);
  }

  const mimeType = String(payload.mimeType || '').trim().toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(mimeType)) {
    throw new AppError(
      'Format foto Google Form tidak diizinkan.',
      502,
      null,
      'INVALID_IMAGE_RESPONSE',
    );
  }

  const encoded = String(payload.base64 || '');
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new AppError('Payload foto Google Form tidak valid.', 502, null, 'INVALID_IMAGE_RESPONSE');
  }

  const buffer = Buffer.from(encoded, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_GUEST_IMAGE_BYTES) {
    throw new AppError(
      `Ukuran foto Google Form maksimal ${MAX_GUEST_IMAGE_BYTES} byte.`,
      502,
      null,
      'INVALID_IMAGE_RESPONSE',
    );
  }

  const reportedSize = Number(payload.size);
  if (
    Number.isInteger(reportedSize) &&
    reportedSize > 0 &&
    reportedSize !== buffer.length
  ) {
    throw new AppError('Payload foto Google Form tidak valid.', 502, null, 'INVALID_IMAGE_RESPONSE');
  }

  const detected = detectImageType(buffer);
  if (!detected || detected.mimeType !== mimeType) {
    throw new AppError(
      'Isi foto Google Form tidak sesuai dengan format yang diizinkan.',
      502,
      null,
      'INVALID_IMAGE_RESPONSE',
    );
  }

  return {
    buffer,
    mimeType,
    size: buffer.length,
  };
}

function hasDotPathSegment(rawUrl) {
  const rawWithoutFragment = String(rawUrl).split('#')[0];
  const rawWithoutQuery = rawWithoutFragment.split('?')[0];
  let decodedPath;

  try {
    decodedPath = decodeURIComponent(rawWithoutQuery);
  } catch (_error) {
    return true;
  }

  return decodedPath.split(/[\\/]/).some((segment) => segment === '.' || segment === '..');
}

function validateGoogleFormUrl(rawUrl) {
  if (!rawUrl || !String(rawUrl).trim()) {
    throw new AppError(
      'Integrasi Google Form belum dikonfigurasi di server.',
      503
    );
  }

  if (/placeholder|url_apps_script_kamu/i.test(String(rawUrl))) {
    throw new AppError(
      'Integrasi Google Form belum dikonfigurasi di server.',
      503
    );
  }

  let parsed;
  try {
    parsed = new URL(String(rawUrl).trim());
  } catch (_error) {
    throw new AppError('URL Google Apps Script yang dikonfigurasi tidak valid.', 503);
  }

  if (parsed.protocol !== 'https:') {
    throw new AppError('URL Google Apps Script harus menggunakan HTTPS.', 503);
  }
  if (parsed.username || parsed.password) {
    throw new AppError('URL Google Apps Script tidak boleh memuat kredensial.', 503);
  }
  if (parsed.port && parsed.port !== '443') {
    throw new AppError('URL Google Apps Script harus menggunakan port HTTPS standar.', 503);
  }
  if (parsed.hostname !== GOOGLE_FORM_INITIAL_HOST) {
    throw new AppError('Host Google Apps Script tidak diizinkan.', 503);
  }
  if (parsed.search || parsed.hash) {
    throw new AppError('URL Google Apps Script tidak boleh memuat query atau fragment.', 503);
  }
  if (hasDotPathSegment(rawUrl)) {
    throw new AppError('URL Google Apps Script memiliki path yang tidak diizinkan.', 503);
  }

  const validPath = /^\/macros\/(?:s\/)?[^/]+\/exec$/.test(parsed.pathname);
  if (!validPath) {
    throw new AppError(
      'URL Google Apps Script harus berbentuk /macros/.../exec.',
      503
    );
  }

  return parsed;
}

function hasUnsafeQueryValue(value) {
  for (let index = 0; index < value.length; index += 1) {
    const characterCode = value.charCodeAt(index);
    if (characterCode <= 32 || characterCode === 127) {
      return true;
    }
  }

  return false;
}

function validateRedirectUrl(location, currentUrl) {
  if (!location) {
    throw upstreamInvalidResponseError(
      'Upstream mengembalikan redirect tanpa tujuan yang valid.'
    );
  }

  let target;
  try {
    target = new URL(location, currentUrl);
  } catch (_error) {
    throw upstreamInvalidResponseError(
      'Upstream mengembalikan tujuan redirect yang tidak valid.'
    );
  }

  if (target.protocol !== 'https:' || target.username || target.password) {
    throw upstreamInvalidResponseError(
      'Upstream mencoba redirect ke tujuan yang tidak aman.'
    );
  }
  if (target.port && target.port !== '443') {
    throw upstreamInvalidResponseError(
      'Upstream mencoba redirect ke port yang tidak aman.'
    );
  }
  if (hasDotPathSegment(location)) {
    throw upstreamInvalidResponseError(
      'Upstream mencoba redirect ke endpoint yang tidak diizinkan.'
    );
  }
  if (target.hash) {
    throw upstreamInvalidResponseError(
      'Upstream mencoba redirect dengan fragment yang tidak diizinkan.'
    );
  }

  if (target.hostname === GOOGLE_FORM_INITIAL_HOST) {
    const validPath = /^\/macros\/(?:s\/)?[^/]+\/exec$/.test(target.pathname);
    if (!validPath || target.search) {
      throw upstreamInvalidResponseError(
        'Upstream mencoba redirect ke endpoint yang tidak diizinkan.'
      );
    }
    return target;
  }

  if (target.hostname !== GOOGLE_FORM_REDIRECT_HOST) {
    throw upstreamInvalidResponseError(
      'Upstream mencoba redirect ke host yang tidak diizinkan.'
    );
  }
  if (
    target.pathname !== GOOGLE_FORM_REDIRECT_PATH &&
    target.pathname !== `${GOOGLE_FORM_REDIRECT_PATH}/`
  ) {
    throw upstreamInvalidResponseError(
      'Upstream mencoba redirect ke endpoint yang tidak diizinkan.'
    );
  }
  const rawQuery = target.search.startsWith('?') ? target.search.slice(1) : target.search;
  const seenQueryKeys = new Set();
  if (!rawQuery) {
    throw upstreamInvalidResponseError(
      'Upstream mencoba redirect dengan query yang tidak diizinkan.'
    );
  }

  for (const part of rawQuery.split('&')) {
    const separatorIndex = part.indexOf('=');
    const rawKey = separatorIndex > 0 ? part.slice(0, separatorIndex) : '';
    const rawValue = separatorIndex > 0 ? part.slice(separatorIndex + 1) : '';
    const decodedValue = target.searchParams.get(rawKey);

    if (
      !GOOGLE_FORM_REDIRECT_QUERY_KEYS.has(rawKey) ||
      seenQueryKeys.has(rawKey) ||
      !rawValue ||
      /%(?![0-9a-f]{2})/i.test(rawValue) ||
      !decodedValue ||
      !decodedValue.trim() ||
      hasUnsafeQueryValue(decodedValue)
    ) {
      throw upstreamInvalidResponseError(
        'Upstream mencoba redirect dengan query yang tidak diizinkan.'
      );
    }

    seenQueryKeys.add(rawKey);
  }

  if (!seenQueryKeys.has(GOOGLE_FORM_REDIRECT_QUERY_KEY)) {
    throw upstreamInvalidResponseError(
      'Upstream mencoba redirect dengan query yang tidak diizinkan.'
    );
  }

  return target;
}

async function fetchWithSafeRedirects(initialUrl, signal) {
  let currentUrl = initialUrl;

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    const response = await fetch(currentUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      redirect: 'manual',
      signal,
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (redirectCount >= MAX_REDIRECTS) {
        throw upstreamInvalidResponseError(
          'Upstream terlalu banyak melakukan redirect.'
        );
      }
      currentUrl = validateRedirectUrl(
        response.headers.get('location'),
        currentUrl
      );
      continue;
    }

    return response;
  }

  throw upstreamInvalidResponseError(
    'Upstream terlalu banyak melakukan redirect.'
  );
}

async function readLimitedResponse(
  response,
  maxBytes = MAX_UPSTREAM_RESPONSE_BYTES,
) {
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new AppError('Respons Google Apps Script melebihi batas ukuran yang diizinkan.', 502);
  }
  if (!response.body) {
    throw new AppError('Respons Google Apps Script tidak memiliki body.', 502);
  }

  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new AppError('Respons Google Apps Script melebihi batas ukuran yang diizinkan.', 502);
      }
      chunks.push(Buffer.from(value));
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Gagal membaca respons Google Apps Script.', 502);
  }

  return Buffer.concat(chunks).toString('utf8');
}

function serializeGuest(guest) {
  const source =
    guest && typeof guest.toObject === 'function' ? guest.toObject() : guest || {};
  const guestId = String(source._id);
  const rawImages = Array.isArray(source.images) ? source.images : [];
  // `index` pada url harus sama dengan posisi foto pada array `images` tersimpan
  // karena endpoint gambar melayani per-indeks. `sourceFileId` tidak pernah
  // diekspos ke browser.
  const images = rawImages
    .map((image, index) => ({ image, index }))
    .filter(({ image }) => image && image.path)
    .map(({ image, index }) => ({
      url: `/api/v1/guests/${guestId}/image/${index}`,
      name: image.originalName || image.filename || null,
      mimeType: image.mimeType || null,
      size: Number.isFinite(image.size) ? image.size : null,
    }));
  const hasImage = images.length > 0;
  const imageStatus = ['none', 'available', 'failed'].includes(source.imageStatus)
    ? source.imageStatus
    : hasImage
      ? 'available'
      : 'none';

  return {
    id: guestId,
    guestName: source.guestName ?? null,
    officerName: source.officerName ?? null,
    phone: source.phone ?? null,
    customerId: source.customerId ?? null,
    purpose: source.purpose ?? null,
    timestamp: source.timestamp ? new Date(source.timestamp).toISOString() : null,
    timestampRaw: source.timestampRaw ?? null,
    source: source.source ?? null,
    syncedAt: source.syncedAt ? new Date(source.syncedAt).toISOString() : null,
    syncFingerprint: source.syncFingerprint ?? null,
    sourceRecordId: source.sourceRecordId ?? null,
    hasImage,
    imageCount: images.length,
    images,
    imageStatus,
    createdAt: source.createdAt ? new Date(source.createdAt).toISOString() : null,
    updatedAt: source.updatedAt ? new Date(source.updatedAt).toISOString() : null,
  };
}

class GuestService {
  generateFingerprint(timestamp, name, phone) {
    const canonicalTimestamp = String(timestamp || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const canonicalName = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const canonicalPhone = String(phone || '').replace(/\D/g, '');
    const fields = [canonicalTimestamp, canonicalName, canonicalPhone].map((field) => {
      const byteLength = Buffer.byteLength(field, 'utf8');
      return `${byteLength}:${field}`;
    });
    const raw = `v2|${fields.join('|')}`;
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
  }

  async fetchGuestImageFromGoogleForm(
    fileId,
    timeoutMs = UPSTREAM_TIMEOUT_MS,
  ) {
    const configuredUrl = validateGoogleFormUrl(config.googleFormUrl);
    const relayUrl = buildGoogleFormImageRelayUrl(
      configuredUrl.toString(),
      fileId,
      config.googleFormImageRelayToken,
    );
    const controller = new AbortController();
    const requestedTimeoutMs = Number(timeoutMs);
    const boundedTimeoutMs = Number.isFinite(requestedTimeoutMs)
      ? Math.max(1, Math.min(UPSTREAM_TIMEOUT_MS, requestedTimeoutMs))
      : UPSTREAM_TIMEOUT_MS;
    const timeout = setTimeout(() => controller.abort(), boundedTimeoutMs);

    try {
      const response = await fetchWithSafeRedirects(relayUrl, controller.signal);
      const responseText = await readLimitedResponse(
        response,
        MAX_GUEST_IMAGE_RESPONSE_BYTES,
      );

      let payload = null;
      let parsed = false;
      try {
        payload = JSON.parse(responseText);
        parsed = true;
      } catch (_error) {
        parsed = false;
      }

      if (parsed && payload && typeof payload === 'object' && payload.error) {
        return decodeRelayImagePayload(payload);
      }

      if (!response.ok) {
        throw new AppError(
          `Gagal mengambil foto dari Google Apps Script: HTTP ${response.status}.`,
          502,
          null,
          'IMAGE_RELAY_ERROR',
        );
      }

      if (!parsed) {
        throw new AppError(
          'Format respons foto Google Apps Script bukan JSON yang valid.',
          502,
          null,
          'INVALID_IMAGE_RESPONSE',
        );
      }

      return decodeRelayImagePayload(payload);
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (controller.signal.aborted) {
        throw new AppError(
          'Google Apps Script tidak merespons foto sebelum batas waktu.',
          504,
          null,
          'IMAGE_RELAY_TIMEOUT',
        );
      }
      throw new AppError(
        'Gagal menghubungi relay foto Google Apps Script.',
        502,
        null,
        'IMAGE_RELAY_ERROR',
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async getGuestImage(id, imageIndex = 0) {
    if (!/^[a-f\d]{24}$/i.test(String(id || ''))) {
      throw new AppError('ID tamu tidak valid.', 400);
    }
    const index = Number(imageIndex);
    if (!Number.isInteger(index) || index < 0) {
      throw new AppError('Indeks foto tidak valid.', 400);
    }

    const guest = await GuestVisit.findById(id).select('images imageStatus').lean();
    if (!guest) throw new AppError('Data tamu tidak ditemukan.', 404);
    const image = Array.isArray(guest.images) ? guest.images[index] : null;
    if (!image?.path) {
      throw new AppError('Foto tamu tidak ditemukan.', 404, null, 'RESOURCE_NOT_FOUND');
    }

    const absolutePath = guestImageStorage.resolve(image.path);
    if (!absolutePath) {
      throw new AppError('Foto tamu tidak ditemukan.', 404, null, 'RESOURCE_NOT_FOUND');
    }

    try {
      const stats = await fs.stat(absolutePath);
      if (!stats.isFile()) {
        throw new AppError('Foto tamu tidak ditemukan.', 404, null, 'RESOURCE_NOT_FOUND');
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('Foto tamu tidak ditemukan.', 404, null, 'RESOURCE_NOT_FOUND');
    }

    const mimeType = ALLOWED_IMAGE_MIME_TYPES.includes(image.mimeType)
      ? image.mimeType
      : 'application/octet-stream';

    return {
      absolutePath,
      filename: path.basename(absolutePath),
      mimeType,
      size: image.size,
    };
  }

  async removeStoredGuestImage(relativePath) {
    if (!relativePath) return;

    try {
      await guestImageStorage.remove(relativePath);
    } catch (error) {
      console.error('[GuestImage] Failed to remove a stored image file.');
      if (error?.code) console.error('[GuestImage] Storage error code:', error.code);
    }
  }

  async storedGuestImageExists(relativePath) {
    const absolutePath = guestImageStorage.resolve(relativePath);
    if (!absolutePath) return false;

    try {
      const stats = await fs.stat(absolutePath);
      return stats.isFile();
    } catch (_error) {
      return false;
    }
  }

  normalizeImageErrorCode(value, fallback = 'IMAGE_RELAY_ERROR') {
    const normalized = String(value || '').trim().toUpperCase();
    return /^[A-Z0-9_]{1,100}$/.test(normalized) ? normalized : fallback;
  }

  async processGuestImageState(record, counts, budget) {
    const state = record.sourceImages;
    if (!state) return;

    const guest = await runGuestDatabaseOperation(() =>
      GuestVisit.findOne({ syncFingerprint: record.syncFingerprint })
        .select('images imageStatus')
        .lean()
    );
    if (!guest) return;

    const existingImages = Array.isArray(guest.images) ? guest.images : [];

    // Sumber tidak membawa file foto sama sekali.
    if (state.images.length === 0) {
      if (state.status === 'failed') {
        // Kontrak foto gagal tanpa file (mis. lampiran ditolak sumber): tandai
        // gagal namun pertahankan foto yang sudah tersimpan.
        await runGuestDatabaseOperation(() =>
          GuestVisit.updateOne(
            { syncFingerprint: record.syncFingerprint },
            {
              $set: {
                imageStatus: 'failed',
                imageErrorCode: this.normalizeImageErrorCode(
                  state.errorCode,
                  'IMAGE_SOURCE_FAILED',
                ),
              },
            },
          )
        );
        counts.imageFailedCount += 1;
        return;
      }
      // status 'none': bersihkan seluruh foto tersimpan.
      if (existingImages.length > 0) {
        await runGuestDatabaseOperation(() =>
          GuestVisit.findOneAndUpdate(
            { syncFingerprint: record.syncFingerprint },
            {
              $set: { images: [], imageStatus: 'none', imageErrorCode: null },
            },
            { returnDocument: 'after' },
          )
        );
        for (const existing of existingImages) {
          await this.removeStoredGuestImage(existing.path);
        }
      }
      return;
    }

    const storedByFileId = new Map();
    for (const existing of existingImages) {
      if (existing.sourceFileId) storedByFileId.set(existing.sourceFileId, existing);
    }

    const nextImages = [];
    const seenFileIds = new Set();
    let hadFailure = false;
    let hadDefer = false;
    let lastErrorCode = null;

    for (const sourceImage of state.images) {
      const fileId = sourceImage.fileId;
      if (!isValidGoogleFormImageFileId(fileId)) {
        hadFailure = true;
        lastErrorCode = 'INVALID_IMAGE_REFERENCE';
        counts.imageFailedCount += 1;
        continue;
      }
      seenFileIds.add(fileId);

      const alreadyStored = storedByFileId.get(fileId);
      if (
        alreadyStored &&
        alreadyStored.path &&
        (await this.storedGuestImageExists(alreadyStored.path))
      ) {
        nextImages.push(alreadyStored);
        counts.imageSkippedCount += 1;
        continue;
      }

      const remainingMs = budget.remainingMs();
      if (budget.exhausted() || remainingMs <= 0) {
        hadDefer = true;
        lastErrorCode = 'IMAGE_SYNC_DEFERRED';
        counts.imageDeferredCount += 1;
        continue;
      }

      budget.attempts += 1;
      counts.imageFetchedCount += 1;
      let stored = null;
      try {
        const fetched = await this.fetchGuestImageFromGoogleForm(fileId, remainingMs);
        stored = await guestImageStorage.store({
          buffer: fetched.buffer,
          mimetype: fetched.mimeType,
          originalname: sourceImage.name || 'foto dokumentasi tamu',
        });
        nextImages.push({
          path: stored.path,
          filename: stored.filename,
          originalName: stored.originalName || sourceImage.name || stored.filename,
          mimeType: stored.mimeType || fetched.mimeType,
          size: Number.isFinite(stored.size) ? stored.size : fetched.buffer.length,
          uploadedAt: stored.uploadedAt || new Date(),
          sourceFileId: fileId,
        });
        counts.imageStoredCount += 1;
      } catch (error) {
        if (stored?.path) {
          await this.removeStoredGuestImage(stored.path);
        }
        if (!(error instanceof AppError)) {
          throw error;
        }
        if (error.code === 'DEPENDENCY_UNAVAILABLE') {
          throw error;
        }

        const errorCode = this.normalizeImageErrorCode(error?.code, 'IMAGE_RELAY_ERROR');
        if (
          errorCode === 'IMAGE_SYNC_DEFERRED' ||
          (error.code === 'IMAGE_RELAY_TIMEOUT' && budget.remainingMs() <= 0)
        ) {
          hadDefer = true;
          lastErrorCode = 'IMAGE_SYNC_DEFERRED';
          counts.imageDeferredCount += 1;
          continue;
        }

        if (errorCode === 'IMAGE_STORAGE_ERROR') {
          console.error('[GuestImage] Failed to store a relayed image.', {
            causeCode: error?.cause?.code || null,
            causeMessage: error?.cause?.message || null,
            causeStack: error?.cause?.stack || null,
          });
        }
        hadFailure = true;
        lastErrorCode = errorCode;
        counts.imageFailedCount += 1;
      }
    }

    let imageStatus;
    if (nextImages.length > 0) imageStatus = 'available';
    else if (hadFailure || hadDefer) imageStatus = 'failed';
    else imageStatus = 'none';

    const existingPaths = new Set(
      existingImages.map((image) => image && image.path).filter(Boolean),
    );
    try {
      await runGuestDatabaseOperation(() =>
        GuestVisit.findOneAndUpdate(
          { syncFingerprint: record.syncFingerprint },
          {
            $set: {
              images: nextImages,
              imageStatus,
              imageErrorCode: imageStatus === 'available' ? null : lastErrorCode,
            },
          },
          { returnDocument: 'after' },
        )
      );
    } catch (error) {
      // Bila metadata gagal ditulis, buang file yang baru saja disimpan agar
      // tidak tertinggal yatim, dan pertahankan salinan lama (masih dirujuk).
      for (const image of nextImages) {
        if (image?.path && !existingPaths.has(image.path)) {
          await this.removeStoredGuestImage(image.path);
        }
      }
      throw error;
    }

    // Metadata sudah tersimpan: baru buang file lama yang tidak lagi dirujuk
    // sumber (foto dihapus dari Form) sehingga salinan lama tak hilang prematur.
    for (const existing of existingImages) {
      if (existing.sourceFileId && !seenFileIds.has(existing.sourceFileId)) {
        await this.removeStoredGuestImage(existing.path);
      }
    }
  }

  async processGuestImages(records) {
    const counts = {
      imageFetchedCount: 0,
      imageStoredCount: 0,
      imageFailedCount: 0,
      imageSkippedCount: 0,
      imageDeferredCount: 0,
    };
    const budget = {
      attempts: 0,
      deadlineAt: Date.now() + GUEST_IMAGE_SYNC_DEADLINE_MS,
      exhausted() {
        return (
          this.attempts >= MAX_GUEST_IMAGE_ATTEMPTS_PER_SYNC ||
          Date.now() >= this.deadlineAt
        );
      },
      remainingMs() {
        return Math.max(0, this.deadlineAt - Date.now());
      },
    };

    for (const record of records) {
      try {
        await this.processGuestImageState(record, counts, budget);
      } catch (error) {
        if (
          !(error instanceof AppError) ||
          error.statusCode >= 500
        ) {
          throw error;
        }
        counts.imageFailedCount += 1;
      }
    }

    return counts;
  }

  async getGuests({ search = '', q = '', page = 1, limit, pageSize } = {}) {
    const searchTerm = String(q || search || '').trim();
    const pageNumber = parseBoundedInteger(page, 1, 1, MAX_PAGE_NUMBER, 'page');
    const pageSizeValue = parseBoundedInteger(
      limit ?? pageSize,
      DEFAULT_PAGE_SIZE,
      1,
      MAX_PAGE_SIZE,
      'pageSize'
    );

    const query = {};
    if (searchTerm.length > 100) {
      throw semanticValidationError(
        'Permintaan tidak valid.',
        validationDetails('q', 'VALIDATION_ERROR', 'q maksimal 100 karakter.'),
      );
    }
    if (searchTerm) {
      const escaped = escapeRegExp(searchTerm);
      const literalPattern = new RegExp(escaped, 'i');
      const clauses = [
        { guestName: literalPattern },
        { officerName: literalPattern },
        { phone: literalPattern },
        { purpose: literalPattern },
      ];
      if (/^\d+$/.test(searchTerm)) {
        clauses.push({ customerId: searchTerm });
      }
      query.$or = clauses;
    }

    const skip = (pageNumber - 1) * pageSizeValue;
    const [items, totalItems] = await Promise.all([
      GuestVisit.find(query)
        .sort({ timestamp: -1, _id: -1 })
        .skip(skip)
        .limit(pageSizeValue)
        .lean(),
      GuestVisit.countDocuments(query),
    ]);

    return {
      items: items.map(serializeGuest),
      meta: {
        page: pageNumber,
        pageSize: pageSizeValue,
        total: totalItems,
        totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / pageSizeValue),
      },
    };
  }

  /**
   * Runs one guest synchronization at a time.
   *
   * Concurrent callers join the active upstream fetch and database upsert and
   * receive the same result, so a burst of requests cannot multiply upstream
   * traffic or duplicate writes. A failed operation releases the slot and the
   * next request retries from scratch.
   */
  async syncFromGoogleForm() {
    return guestSyncCoordinator.run(() => this.runSyncFromGoogleForm());
  }

  async runSyncFromGoogleForm() {
    const configuredUrl = validateGoogleFormUrl(config.googleFormUrl);
    const requestUrl = buildGoogleFormListUrl(
      configuredUrl.toString(),
      config.googleFormListToken
    );
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    let response;
    let responseText;
    try {
      response = await fetchWithSafeRedirects(
        requestUrl,
        controller.signal
      );
      responseText = await readLimitedResponse(response);
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (controller.signal.aborted) {
        throw new AppError(
          'Google Apps Script tidak merespons sebelum batas waktu.',
          504,
          null,
          'UPSTREAM_TIMEOUT'
        );
      }
      throw new AppError('Gagal menghubungi Google Apps Script.', 502);
    } finally {
      clearTimeout(timeout);
    }

    let data;
    try {
      data = JSON.parse(responseText);
    } catch (_error) {
      if (!response.ok) {
        throw upstreamInvalidResponseError(
          `Gagal mengambil data dari Google Apps Script: HTTP ${response.status}.`
        );
      }
      throw upstreamInvalidResponseError(
        'Format respon Google Apps Script bukan JSON yang valid.'
      );
    }

    if (
      data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      data.error
    ) {
      throw upstreamListErrorToAppError(data.error);
    }

    if (!response.ok) {
      throw upstreamInvalidResponseError(
        `Gagal mengambil data dari Google Apps Script: HTTP ${response.status}.`
      );
    }

    if (!Array.isArray(data)) {
      throw upstreamInvalidResponseError(
        'Format respon Google Apps Script tidak valid (harus berupa JSON Array).'
      );
    }

    const validRecords = new Map();
    const invalidRows = [];
    let invalidCount = 0;
    let duplicatesInFile = 0;

    data.forEach((item, index) => {
      const rowNumber = index + 1;
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        invalidCount += 1;
        if (invalidRows.length < MAX_INVALID_SAMPLES) {
          invalidRows.push({
            rowNumber,
            errors: [{ field: 'record', code: 'INVALID_RECORD', message: 'Record harus berupa object.' }],
          });
        }
        return;
      }

      const timestampValue = pickSourceValue(item, [
        'Timestamp',
        'timestamp',
        'waktu',
        'Waktu Kunjungan',
      ]);
      const sourceRecordIdValue = pickSourceValue(item, [
        'ID Tamu',
        'sourceRecordId',
        'recordId',
      ]);
      const guestNameValue = pickSourceValue(item, [
        'Nama Tamu',
        'nama',
        'nama_tamu',
        'guestName',
      ]);
      const officerNameValue = pickSourceValue(item, [
        'Nama Petugas',
        'nama_petugas',
        'namaPetugas',
        'officerName',
        'petugas',
      ]);
      const phoneValue = pickSourceValue(item, [
        'No HP',
        'no_hp',
        'hp',
        'nomor_hp',
        'phone',
      ]);
      const customerIdValue = pickSourceValue(item, [
        'ID Pelanggan',
        'id_pelanggan',
        'idpel',
        'customerId',
      ]);
      const purposeValue = pickSourceValue(item, [
        'Keperluan',
        'keperluan',
        'purpose',
      ]);
      const sourceImages = readSourceImages(item);

      const timestampSource = isPlaceholder(timestampValue)
        ? { timestamp: null, timestampRaw: null }
        : normalizeSourceTimestamp(timestampValue);
      const timestamp = timestampSource.timestamp;
      const timestampRaw = timestampSource.timestampRaw;
      const sourceRecordId = isPlaceholder(sourceRecordIdValue)
        ? null
        : sourceRecordIdValue;
      const guestName = isPlaceholder(guestNameValue) ? null : guestNameValue;
      const officerName = isPlaceholder(officerNameValue) ? null : officerNameValue;
      const phone = isPlaceholder(phoneValue) ? null : phoneValue;
      const customerId = isPlaceholder(customerIdValue) ? null : customerIdValue;
      const purpose = isPlaceholder(purposeValue) ? null : purposeValue;
      const errors = [];

      if (!guestName) {
        errors.push({ field: 'guestName', code: 'REQUIRED', message: 'Nama tamu wajib diisi.' });
      } else if (guestName.length > 200) {
        errors.push({ field: 'guestName', code: 'TOO_LONG', message: 'Nama tamu terlalu panjang.' });
      }

      if (officerName && officerName.length > GUEST_OFFICER_NAME_MAX_LENGTH) {
        errors.push({
          field: 'officerName',
          code: 'TOO_LONG',
          message: `Nama petugas maksimal ${GUEST_OFFICER_NAME_MAX_LENGTH} karakter.`,
        });
      }

      if (!phone) {
        errors.push({ field: 'phone', code: 'REQUIRED', message: 'Nomor HP wajib diisi.' });
      } else {
        const phoneDigits = phone.replace(/\D/g, '');
        if (phoneDigits.length < 9 || phoneDigits.length > 15) {
          errors.push({
            field: 'phone',
            code: 'INVALID_PHONE',
            message: 'Nomor HP harus terdiri dari 9 sampai 15 digit.',
          });
        }
      }

      if (!purpose) {
        errors.push({ field: 'purpose', code: 'REQUIRED', message: 'Keperluan wajib diisi.' });
      } else if (purpose.length > 1000) {
        errors.push({ field: 'purpose', code: 'TOO_LONG', message: 'Keperluan terlalu panjang.' });
      }

      if (customerId && customerId.length > 64) {
        errors.push({
          field: 'customerId',
          code: 'TOO_LONG',
          message: 'ID Pelanggan terlalu panjang.',
        });
      }
      if (timestampRaw && timestampRaw.length > 100) {
        errors.push({
          field: 'timestamp',
          code: 'TOO_LONG',
          message: 'Waktu kunjungan terlalu panjang.',
        });
      }

      if (errors.length > 0) {
        invalidCount += 1;
        if (invalidRows.length < MAX_INVALID_SAMPLES) {
          invalidRows.push({ rowNumber, errors });
        }
        return;
      }

      const syncFingerprint = this.generateFingerprint(timestampRaw, guestName, phone);
      if (validRecords.has(syncFingerprint)) {
        duplicatesInFile += 1;
        const existingRecord = validRecords.get(syncFingerprint);
        const existingHasImages =
          existingRecord.sourceImages && existingRecord.sourceImages.images.length > 0;
        const incomingHasImages =
          sourceImages && sourceImages.images.length > 0;
        if (incomingHasImages && !existingHasImages) {
          existingRecord.sourceImages = sourceImages;
        }
        return;
      }

      validRecords.set(syncFingerprint, {
        syncFingerprint,
        timestamp,
        timestampRaw,
        sourceRecordId,
        guestName,
        officerName,
        phone,
        customerId,
        purpose,
        source: 'google_form',
        imageStatus: 'none',
        imageErrorCode: null,
        sourceImages,
        syncedAt: new Date(),
      });
    });

    const candidateRecords = Array.from(validRecords.values());
    const existingFingerprints = await this.findExistingFingerprints(
      candidateRecords.map((record) => record.syncFingerprint)
    );

    const operations = candidateRecords.map((record) => {
      const guestRecord = { ...record };
      delete guestRecord.sourceImages;

      const update = {};
      if (record.officerName) {
        update.$set = { officerName: record.officerName };
        delete guestRecord.officerName;
      }
      update.$setOnInsert = guestRecord;

      return {
        updateOne: {
          filter: { syncFingerprint: record.syncFingerprint },
          update,
          upsert: true,
        },
      };
    });

    for (let offset = 0; offset < operations.length; offset += DATABASE_BATCH_SIZE) {
      const batch = operations.slice(offset, offset + DATABASE_BATCH_SIZE);
      try {
        await runGuestDatabaseOperation(() =>
          GuestVisit.bulkWrite(batch, { ordered: false })
        );
      } catch (error) {
        if (error?.code !== 11000) throw error;

        // A concurrent sync may have inserted the same fingerprint. Retrying the
        // same bulk upsert makes those records match the existing unique key.
        await runGuestDatabaseOperation(() =>
          GuestVisit.bulkWrite(batch, { ordered: false })
        );
      }
    }

    const currentFingerprints = await this.findExistingFingerprints(
      candidateRecords.map((record) => record.syncFingerprint)
    );
    let insertedCount = 0;
    for (const record of candidateRecords) {
      if (
        currentFingerprints.has(record.syncFingerprint) &&
        !existingFingerprints.has(record.syncFingerprint)
      ) {
        insertedCount += 1;
      }
    }

    const duplicateCount = duplicatesInFile + existingFingerprints.size;
    const imageCounts = await this.processGuestImages(candidateRecords);
    const lastSyncTime = new Date().toISOString();

    return {
      totalFetched: data.length,
      fetchedCount: data.length,
      insertedCount,
      duplicateCount,
      duplicateSkipped: duplicateCount,
      duplicatesInFile,
      existingDuplicateCount: existingFingerprints.size,
      invalidCount,
      rejectedCount: invalidCount,
      invalidRows,
      invalidRowsTruncated: invalidCount > invalidRows.length,
      ...imageCounts,
      lastSyncTime,
    };
  }

  async findExistingFingerprints(fingerprints) {
    const existing = new Set();

    for (let offset = 0; offset < fingerprints.length; offset += DATABASE_BATCH_SIZE) {
      const batch = fingerprints.slice(offset, offset + DATABASE_BATCH_SIZE);
      const guests = await runGuestDatabaseOperation(() =>
        GuestVisit.find({ syncFingerprint: { $in: batch } })
          .select('syncFingerprint')
          .lean()
      );
      for (const guest of guests) {
        existing.add(guest.syncFingerprint);
      }
    }

    return existing;
  }
}

module.exports = new GuestService();
