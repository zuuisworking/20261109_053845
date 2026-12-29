const CANONICAL_TIMESTAMP = 'Timestamp';
const CANONICAL_GUEST_ID = 'ID Tamu';
const CANONICAL_GUEST_NAME = 'Nama Tamu';
const CANONICAL_OFFICER_NAME = 'Nama Petugas';
const CANONICAL_PHONE = 'No HP';
const CANONICAL_CUSTOMER_ID = 'ID Pelanggan';
const CANONICAL_PURPOSE = 'Keperluan';
const CANONICAL_GUEST_PHOTO = 'Foto Dokumentasi';

const LIST_TOKEN_PROPERTY = 'GOOGLE_FORM_LIST_TOKEN';
const IMAGE_RELAY_TOKEN_PROPERTY = 'GOOGLE_FORM_IMAGE_RELAY_TOKEN';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MIN_TOKEN_LENGTH = 32;
const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const DRIVE_FILE_ID_PATTERN = /^[A-Za-z0-9_-]{10,512}$/;

/**
 * Web-app entry point.
 *
 * Both branches require a server-side shared token:
 *
 * - the default branch returns every Form response as a top-level JSON array;
 * - the `action=image` branch returns one base64-encoded photo.
 *
 * The browser never receives either token. The backend appends the matching
 * token to the stable deployment URL when it calls this web app.
 */
function doGet(event) {
  const parameters = event && event.parameter ? event.parameter : {};
  if (parameters.action === 'image') {
    return handleImageRelayRequest(parameters);
  }

  return handleListRequest(parameters);
}

/**
 * Authenticates the list branch before any Form or Drive API is called.
 */
function handleListRequest(parameters) {
  const properties = PropertiesService.getScriptProperties();
  const expectedToken = properties.getProperty(LIST_TOKEN_PROPERTY);
  const relayToken = properties.getProperty(IMAGE_RELAY_TOKEN_PROPERTY);

  if (!isStrongToken(expectedToken)) {
    return jsonOutput({ error: 'LIST_AUTH_NOT_CONFIGURED' });
  }
  if (relayToken && safeTokenEquals(expectedToken, relayToken)) {
    return jsonOutput({ error: 'LIST_AUTH_NOT_CONFIGURED' });
  }

  const providedToken = String(parameters.token || '');
  if (!safeTokenEquals(providedToken, expectedToken)) {
    return jsonOutput({ error: 'UNAUTHORIZED' });
  }

  return listGuestResponses();
}

/**
 * Returns every response from the bound Google Form as a top-level JSON array.
 */
function listGuestResponses() {
  const form = FormApp.getActiveForm();
  if (!form) {
    throw new Error(
      'This script must be bound to a Google Form before it can return guest responses.'
    );
  }

  const records = form.getResponses().map(function (response) {
    return toCanonicalGuestRecord(response);
  });

  return jsonOutput(records);
}

/**
 * Maps one Form response to the canonical backend contract.
 */
function toCanonicalGuestRecord(response) {
  const itemResponses = response.getItemResponses();
  const image = readGuestImages(response, itemResponses);

  return {
    'Timestamp': toIsoTimestamp(response.getTimestamp()),
    'ID Tamu': response.getId(),
    'Nama Tamu': readItemResponse(itemResponses, CANONICAL_GUEST_NAME),
    'Nama Petugas': readItemResponse(itemResponses, CANONICAL_OFFICER_NAME),
    'No HP': readItemResponse(itemResponses, CANONICAL_PHONE),
    'ID Pelanggan': readItemResponse(itemResponses, CANONICAL_CUSTOMER_ID),
    'Keperluan': readItemResponse(itemResponses, CANONICAL_PURPOSE),
    'imageStatus': image.status,
    'images': image.images || [],
    'imageErrorCode': image.errorCode || '',
  };
}

/**
 * Reads a question answer by its exact title. Unanswered optional questions are
 * represented by an empty string; the backend preserves that distinction.
 */
function readItemResponse(itemResponses, title) {
  for (let index = 0; index < itemResponses.length; index += 1) {
    const itemResponse = itemResponses[index];
    if (itemResponse.getItem().getTitle() !== title) {
      continue;
    }

    const answer = itemResponse.getResponse();
    return answer === null || answer === undefined ? '' : String(answer);
  }

  return '';
}

/**
 * Uses an unambiguous UTC timestamp while keeping the source response time.
 */
function toIsoTimestamp(value) {
  if (!value || typeof value.getTime !== 'function') {
    return '';
  }

  const milliseconds = value.getTime();
  if (typeof milliseconds !== 'number' || Number.isNaN(milliseconds)) {
    return '';
  }

  return new Date(milliseconds).toISOString();
}

/**
 * Reads the `Foto Dokumentasi` answer and returns the Drive file ids the backend
 * will relay later, one entry per photo. A Google Form file-upload question may
 * carry more than one file, so the result is an array. The aggregate `status`
 * is 'available' when at least one id is found, 'none' when the answer is empty,
 * and 'failed' with an `errorCode` when the shape yields no usable id.
 */
function readGuestImages(response, itemResponses) {
  const upload = findFileUpload(itemResponses, CANONICAL_GUEST_PHOTO);
  if (!upload) {
    return { status: 'none', errorCode: '', images: [] };
  }

  // Lazy photo handling: extract the Drive file IDs straight from the Form
  // answer with NO DriveApp work. The previous approach copied every photo
  // into a private Drive folder inside this list request, which pushed the
  // list past the backend's 10-second budget once several responses carried
  // photos. The image-relay branch now reads each original file on demand,
  // inside the backend's separate photo budget.
  const extracted = extractUploadFileIds(upload);
  if (extracted.fileIds.length === 0) {
    return {
      status: extracted.errorCode ? 'failed' : 'none',
      errorCode: extracted.errorCode || '',
      images: [],
    };
  }

  const images = [];
  for (let index = 0; index < extracted.fileIds.length; index += 1) {
    images.push({ fileId: extracted.fileIds[index] });
  }
  return {
    status: 'available',
    errorCode: extracted.errorCode || '',
    images: images,
  };
}

/**
 * Extracts Drive file ids from a `Foto Dokumentasi` answer without touching
 * DriveApp. Accepts a single id string, a Drive-file-like object exposing
 * getId(), a getFiles() iterator, or an array combining any of those. Returns
 * the ids found plus an errorCode when the shape yields no usable id (for
 * example a raw Blob, which carries no Drive id for the lazy relay to fetch).
 */
function extractUploadFileIds(answer) {
  if (answer === null || answer === undefined || answer === '') {
    return { fileIds: [], errorCode: '' };
  }
  const fileIds = [];
  let errorCode = '';
  const values = Array.isArray(answer) ? answer : [answer];
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === null || value === undefined || value === '') continue;
    if (typeof value === 'string') {
      if (DRIVE_FILE_ID_PATTERN.test(value)) fileIds.push(value);
      else errorCode = errorCode || 'INVALID_IMAGE_SOURCE';
      continue;
    }
    if (typeof value.getId === 'function') {
      try {
        const id = String(value.getId() || '');
        if (DRIVE_FILE_ID_PATTERN.test(id)) fileIds.push(id);
        else errorCode = errorCode || 'INVALID_IMAGE_SOURCE';
      } catch (error) {
        errorCode = errorCode || 'IMAGE_SOURCE_UNAVAILABLE';
      }
      continue;
    }
    if (typeof value.getFiles === 'function') {
      try {
        const files = value.getFiles();
        while (files.hasNext()) {
          const file = files.next();
          const id =
            file && typeof file.getId === 'function'
              ? String(file.getId() || '')
              : '';
          if (DRIVE_FILE_ID_PATTERN.test(id)) fileIds.push(id);
        }
      } catch (error) {
        errorCode = errorCode || 'IMAGE_SOURCE_UNAVAILABLE';
      }
      continue;
    }
    errorCode = errorCode || 'UNSUPPORTED_IMAGE_SOURCE';
  }
  return { fileIds: fileIds, errorCode: errorCode };
}

function findFileUpload(itemResponses, title) {
  for (let index = 0; index < itemResponses.length; index += 1) {
    const itemResponse = itemResponses[index];
    if (itemResponse.getItem().getTitle() !== title) {
      continue;
    }

    const answer = itemResponse.getResponse();
    if (!answer) return null;
    return answer;
  }

  return null;
}

/**
 * Returns a token-protected image payload. The token is read from Script
 * Properties and is never returned to the caller.
 */
function handleImageRelayRequest(parameters) {
  const properties = PropertiesService.getScriptProperties();
  const expectedToken = properties.getProperty(IMAGE_RELAY_TOKEN_PROPERTY);
  const listToken = properties.getProperty(LIST_TOKEN_PROPERTY);

  if (!isStrongToken(expectedToken)) {
    return jsonOutput({ error: 'IMAGE_RELAY_NOT_CONFIGURED' });
  }
  if (listToken && safeTokenEquals(expectedToken, listToken)) {
    return jsonOutput({ error: 'IMAGE_RELAY_NOT_CONFIGURED' });
  }

  const providedToken = String(parameters.token || '');
  if (!safeTokenEquals(providedToken, expectedToken)) {
    return jsonOutput({ error: 'UNAUTHORIZED' });
  }

  const fileId = String(parameters.fileId || '');
  if (!DRIVE_FILE_ID_PATTERN.test(fileId)) {
    return jsonOutput({ error: 'INVALID_FILE_ID' });
  }

  try {
    // Lazy relay: read the original Form upload directly. The list branch no
    // longer copies photos into a private folder, so there is no parent-folder
    // check here; access stays gated by the relay token, the file-id pattern,
    // and DriveApp (which only reaches files this account can read).
    const file = DriveApp.getFileById(fileId);
    if (typeof file.isTrashed === 'function' && file.isTrashed()) {
      return jsonOutput({ error: 'FILE_NOT_FOUND' });
    }

    const blob = file.getBlob();
    const bytes = blob.getBytes();
    const mimeType = detectImageMimeType(bytes);
    if (ALLOWED_IMAGE_MIME_TYPES.indexOf(mimeType) < 0) {
      return jsonOutput({ error: 'UNSUPPORTED_IMAGE_TYPE' });
    }
    if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
      return jsonOutput({ error: 'IMAGE_SIZE_INVALID' });
    }

    return jsonOutput({
      mimeType: mimeType,
      size: bytes.length,
      base64: Utilities.base64Encode(bytes),
    });
  } catch (error) {
    return jsonOutput({ error: 'IMAGE_UNAVAILABLE' });
  }
}

function detectImageMimeType(bytes) {
  if (!bytes || bytes.length < 12) return '';
  // Mask each byte to its low 8 bits before comparing. The live Apps Script
  // runtime can return getBytes() values that are not strict numbers, so a
  // direct `bytes[i] === 0xff` silently missed valid JPEGs. The mask coerces
  // reliably and keeps detection consistent regardless of the runtime.
  const at = (index) => bytes[index] & 0xff;
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) {
    return 'image/jpeg';
  }
  if (
    at(0) === 0x89 &&
    at(1) === 0x50 &&
    at(2) === 0x4e &&
    at(3) === 0x47 &&
    at(4) === 0x0d &&
    at(5) === 0x0a &&
    at(6) === 0x1a &&
    at(7) === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    at(0) === 0x52 &&
    at(1) === 0x49 &&
    at(2) === 0x46 &&
    at(3) === 0x46 &&
    at(8) === 0x57 &&
    at(9) === 0x45 &&
    at(10) === 0x42 &&
    at(11) === 0x50
  ) {
    return 'image/webp';
  }
  return '';
}

/**
 * Enforces the minimum server-side secret length before a token can protect
 * either branch.
 */
function isStrongToken(value) {
  return typeof value === 'string' && value.length >= MIN_TOKEN_LENGTH;
}

/**
 * Compares SHA-256 digests so the comparison always processes two fixed-size
 * values, regardless of the supplied token length.
 */
function safeTokenEquals(left, right) {
  if (!left || !right) return false;
  const leftDigest = tokenDigest(left);
  const rightDigest = tokenDigest(right);
  let difference = 0;
  for (let index = 0; index < leftDigest.length; index += 1) {
    difference |= leftDigest[index] ^ rightDigest[index];
  }
  return difference === 0;
}

function tokenDigest(value) {
  const bytes = Utilities.newBlob(String(value), 'text/plain').getBytes();
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
}

function jsonOutput(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
