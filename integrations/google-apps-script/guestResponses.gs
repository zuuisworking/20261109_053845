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
const IMAGE_FOLDER_ID_PROPERTY = 'GOOGLE_FORM_IMAGE_FOLDER_ID';
const IMAGE_FOLDER_NAME = 'SIGAP - Foto Tamu - Private';
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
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
 * Copies an optional Form upload into a private Drive folder owned by the
 * script account. The backend receives only an internal Drive file id; the
 * browser never receives that id or a public sharing URL.
 */
/**
 * Copies every uploaded documentation photo into the private Drive folder and
 * returns their private file ids. A Google Form file-upload question may carry
 * more than one file, so the result is an array. Per-file validation failures
 * do not discard the other photos; the aggregate `status` is 'available' when
 * at least one photo is stored, otherwise 'failed'.
 */
function readGuestImages(response, itemResponses) {
  const upload = findFileUpload(itemResponses, CANONICAL_GUEST_PHOTO);
  if (!upload) {
    return { status: 'none', errorCode: '', images: [] };
  }

  const normalized = normalizeUploadAnswers(upload);
  if (normalized.errorCode) {
    return { status: 'failed', errorCode: normalized.errorCode, images: [] };
  }
  const uploads = normalized.uploads || [];
  if (uploads.length === 0) {
    return { status: 'none', errorCode: '', images: [] };
  }

  let locked = false;
  const lock = LockService.getScriptLock();
  try {
    locked = lock.tryLock(30000);
  } catch (error) {
    locked = false;
  }
  if (!locked) {
    return { status: 'failed', errorCode: 'IMAGE_SOURCE_BUSY', images: [] };
  }

  const images = [];
  let errorCode = '';
  try {
    const folder = getOrCreatePrivateImageFolder();
    for (let index = 0; index < uploads.length; index += 1) {
      const item = uploads[index];
      try {
        const bytes = item.blob.getBytes();
        const mimeType = detectImageMimeType(bytes);
        if (ALLOWED_IMAGE_MIME_TYPES.indexOf(mimeType) < 0) {
          errorCode = errorCode || 'UNSUPPORTED_IMAGE_TYPE';
          continue;
        }
        if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
          errorCode = errorCode || 'IMAGE_SIZE_INVALID';
          continue;
        }

        const uploadId = imageContentDigest(bytes);
        const originalName =
          safeFileNamePart(item.name || '', 120) || 'foto-dokumentasi';
        const extension = imageExtension(mimeType);
        const storedName =
          [
            'sigap-guest',
            safeFileNamePart(response.getId(), 80),
            uploadId,
          ]
            .filter(Boolean)
            .join('-') + extension;

        const existingFiles = folder.getFilesByName(storedName);
        const storedFile = findPrivateFileFromIterator(existingFiles);
        const savedFile = storedFile || folder.createFile(
          Utilities.newBlob(bytes, mimeType, storedName)
        );
        if (!driveItemIsPrivateToEffectiveUser(savedFile)) {
          throw new Error('The stored image file is not private to the script account.');
        }

        images.push({
          fileId: savedFile.getId(),
          name: originalName,
          mimeType: mimeType,
          size: savedFile.getSize(),
        });
      } catch (error) {
        errorCode = errorCode || 'IMAGE_SOURCE_UNAVAILABLE';
      }
    }
  } finally {
    lock.releaseLock();
  }

  if (images.length > 0) {
    return { status: 'available', errorCode: errorCode, images: images };
  }
  return {
    status: 'failed',
    errorCode: errorCode || 'IMAGE_SOURCE_UNAVAILABLE',
    images: [],
  };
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
 * Normalizes a single file-upload answer shape into `{ blob, name }`.
 *
 * Google Forms deployments have returned Blob values, Drive file objects, and
 * Drive file-id strings. Returns `{ status }` so the caller can tell an empty
 * answer (`none`) from an unusable one (`failed`).
 */
function normalizeSingleUpload(answer) {
  if (answer === null || answer === undefined || answer === '') {
    return { status: 'none' };
  }

  if (typeof answer.getBytes === 'function') {
    return {
      status: 'available',
      blob: answer,
      name:
        typeof answer.getName === 'function'
          ? answer.getName()
          : 'foto-dokumentasi',
    };
  }

  if (typeof answer.getBlob === 'function') {
    try {
      const blob = answer.getBlob();
      if (blob && typeof blob.getBytes === 'function') {
        return {
          status: 'available',
          blob: blob,
          name:
            typeof blob.getName === 'function'
              ? blob.getName()
              : 'foto-dokumentasi',
        };
      }
    } catch (error) {
      return { status: 'failed', errorCode: 'IMAGE_SOURCE_UNAVAILABLE' };
    }
  }

  if (typeof answer.getId === 'function') {
    try {
      const file = DriveApp.getFileById(answer.getId());
      return {
        status: 'available',
        blob: file.getBlob(),
        name: file.getName(),
      };
    } catch (error) {
      return { status: 'failed', errorCode: 'IMAGE_SOURCE_UNAVAILABLE' };
    }
  }

  if (typeof answer === 'string') {
    if (!DRIVE_FILE_ID_PATTERN.test(answer)) {
      return { status: 'failed', errorCode: 'INVALID_IMAGE_SOURCE' };
    }
    try {
      const file = DriveApp.getFileById(answer);
      return {
        status: 'available',
        blob: file.getBlob(),
        name: file.getName(),
      };
    } catch (error) {
      return { status: 'failed', errorCode: 'IMAGE_SOURCE_UNAVAILABLE' };
    }
  }

  return { status: 'failed', errorCode: 'IMAGE_SOURCE_UNAVAILABLE' };
}

/**
 * Normalizes the file-upload answer into a list of `{ blob, name }` uploads.
 *
 * A Google Form file-upload question with "allow multiple files" can return a
 * single Blob, an array of Blobs, or a `getFiles()` iterator. Every non-empty
 * upload is kept; an unusable answer yields an `errorCode` and no uploads.
 */
function normalizeUploadAnswers(answer) {
  if (answer === null || answer === undefined || answer === '') {
    return { uploads: [], errorCode: '' };
  }

  if (Array.isArray(answer)) {
    const uploads = [];
    for (let index = 0; index < answer.length; index += 1) {
      const value = answer[index];
      if (value === null || value === undefined || value === '') continue;
      const single = normalizeSingleUpload(value);
      if (single.status === 'available') {
        uploads.push({ blob: single.blob, name: single.name });
      } else if (single.status === 'failed') {
        return { uploads: [], errorCode: single.errorCode };
      }
    }
    return { uploads: uploads, errorCode: '' };
  }

  if (typeof answer.getFiles === 'function') {
    try {
      const files = answer.getFiles();
      const uploads = [];
      while (files.hasNext()) {
        const file = files.next();
        uploads.push({ blob: file.getBlob(), name: file.getName() });
      }
      return { uploads: uploads, errorCode: '' };
    } catch (error) {
      return { uploads: [], errorCode: 'IMAGE_SOURCE_UNAVAILABLE' };
    }
  }

  const single = normalizeSingleUpload(answer);
  if (single.status === 'available') {
    return { uploads: [{ blob: single.blob, name: single.name }], errorCode: '' };
  }
  if (single.status === 'failed') {
    return { uploads: [], errorCode: single.errorCode };
  }
  return { uploads: [], errorCode: '' };
}

/**
 * Produces a stable content identifier without relying on a Blob file id.
 * The same response and bytes therefore resolve to the same Drive file name
 * on every list call.
 */
function imageContentDigest(bytes) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
  let hexadecimal = '';
  for (let index = 0; index < digest.length; index += 1) {
    hexadecimal += ('0' + (digest[index] & 0xff).toString(16)).slice(-2);
  }
  return hexadecimal.slice(0, 32) || 'upload';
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
    const folder = getOrCreatePrivateImageFolder();
    const file = DriveApp.getFileById(fileId);
    if (
      (typeof file.isTrashed === 'function' && file.isTrashed()) ||
      !fileHasParent(file, folder.getId())
    ) {
      return jsonOutput({ error: 'FILE_NOT_FOUND' });
    }
    if (!driveItemIsPrivateToEffectiveUser(file)) {
      return jsonOutput({ error: 'IMAGE_UNAVAILABLE' });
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

/**
 * Creates a dedicated folder on first use. Apps Script files are private by
 * default, and this function intentionally never creates a sharing permission.
 */
function getOrCreatePrivateImageFolder() {
  const properties = PropertiesService.getScriptProperties();
  const effectiveEmail = getEffectiveUserEmail();
  if (!effectiveEmail) {
    throw new Error('The effective script account could not be verified.');
  }

  const folderId = properties.getProperty(IMAGE_FOLDER_ID_PROPERTY);
  if (folderId) {
    try {
      const folder = DriveApp.getFolderById(folderId);
      if (
        folderIsOwnedByEffectiveUser(folder, effectiveEmail) &&
        driveItemIsPrivateToEffectiveUser(folder, effectiveEmail)
      ) {
        return folder;
      }
    } catch (error) {
      // A stale Script Property is not trusted. The function continues by
      // resolving or creating a folder that the effective account owns.
    }
    properties.deleteProperty(IMAGE_FOLDER_ID_PROPERTY);
  }

  const existingFolders = DriveApp.getFoldersByName(IMAGE_FOLDER_NAME);
  const existingFolder = findOwnedFolderFromIterator(
    existingFolders,
    effectiveEmail
  );
  if (existingFolder) {
    properties.setProperty(IMAGE_FOLDER_ID_PROPERTY, existingFolder.getId());
    return existingFolder;
  }

  const createdFolder = DriveApp.createFolder(IMAGE_FOLDER_NAME);
  if (
    !folderIsOwnedByEffectiveUser(createdFolder, effectiveEmail) ||
    !driveItemIsPrivateToEffectiveUser(createdFolder, effectiveEmail)
  ) {
    throw new Error('The private image folder is not private to the script account.');
  }
  properties.setProperty(IMAGE_FOLDER_ID_PROPERTY, createdFolder.getId());
  return createdFolder;
}

/**
 * Finds a private file among every same-name match. A shared earlier match
 * must not prevent a later private match from being reused.
 */
function findPrivateFileFromIterator(iterator) {
  if (!iterator) return null;
  if (typeof iterator.hasNext === 'function') {
    while (iterator.hasNext()) {
      const file = iterator.next();
      if (driveItemIsPrivateToEffectiveUser(file)) return file;
    }
    return null;
  }
  if (Array.isArray(iterator)) {
    for (const file of iterator) {
      if (driveItemIsPrivateToEffectiveUser(file)) return file;
    }
  }
  return null;
}

/**
 * Finds an owned, genuinely private folder among every same-name match. Shared
 * folders are skipped even when the effective account owns them.
 */
function findOwnedFolderFromIterator(iterator, effectiveEmail) {
  if (!iterator) return null;
  if (typeof iterator.hasNext === 'function') {
    while (iterator.hasNext()) {
      const folder = iterator.next();
      if (
        folderIsOwnedByEffectiveUser(folder, effectiveEmail) &&
        driveItemIsPrivateToEffectiveUser(folder, effectiveEmail)
      ) {
        return folder;
      }
    }
    return null;
  }
  if (Array.isArray(iterator)) {
    for (const folder of iterator) {
      if (
        folderIsOwnedByEffectiveUser(folder, effectiveEmail) &&
        driveItemIsPrivateToEffectiveUser(folder, effectiveEmail)
      ) {
        return folder;
      }
    }
  }
  return null;
}

/**
 * Verifies that a Drive folder belongs to the account that executes the web
 * app. A shared folder with the same name is never reused for private guest
 * photos, even when its id was previously stored in Script Properties.
 */
function folderIsOwnedByEffectiveUser(folder, effectiveEmail) {
  return driveItemIsOwnedByEffectiveUser(folder, effectiveEmail);
}

/**
 * Verifies that a Drive item belongs to the account that executes the web
 * app. The owner is checked separately from viewers and editors because an
 * item with a different owner is not private merely because no explicit
 * viewer is listed.
 */
function driveItemIsOwnedByEffectiveUser(item, effectiveEmail) {
  if (!item || typeof item.getOwner !== 'function') return false;

  try {
    const owner = item.getOwner();
    const ownerEmail = owner && typeof owner.getEmail === 'function'
      ? normalizeEmail(owner.getEmail())
      : '';
    const effective = normalizeEmail(
      effectiveEmail || getEffectiveUserEmail()
    );

    return Boolean(ownerEmail && effective && ownerEmail === effective);
  } catch (error) {
    return false;
  }
}

/**
 * Verifies that a Drive item has no viewer or editor other than the effective
 * script account. Missing accessors, malformed principals, and failed checks
 * are treated as not private so the caller fails closed.
 */
function driveItemIsPrivateToEffectiveUser(item, effectiveEmail) {
  if (
    !item ||
    typeof item.getViewers !== 'function' ||
    typeof item.getEditors !== 'function'
  ) {
    return false;
  }

  const effective = normalizeEmail(effectiveEmail || getEffectiveUserEmail());
  if (!effective) return false;

  try {
    return (
      driveItemIsOwnedByEffectiveUser(item, effective) &&
      permissionListContainsOnlyEffectiveUser(item.getViewers(), effective) &&
      permissionListContainsOnlyEffectiveUser(item.getEditors(), effective)
    );
  } catch (error) {
    return false;
  }
}

function permissionListContainsOnlyEffectiveUser(accessors, effectiveEmail) {
  const principals = [];
  try {
    if (Array.isArray(accessors)) {
      principals.push(...accessors);
    } else if (
      accessors &&
      typeof accessors.hasNext === 'function' &&
      typeof accessors.next === 'function'
    ) {
      while (accessors.hasNext()) {
        principals.push(accessors.next());
      }
    } else {
      return false;
    }
  } catch (error) {
    return false;
  }

  for (const principal of principals) {
    if (!principal || typeof principal.getEmail !== 'function') {
      return false;
    }

    let principalEmail;
    try {
      principalEmail = normalizeEmail(principal.getEmail());
    } catch (error) {
      return false;
    }
    if (!principalEmail || principalEmail !== effectiveEmail) {
      return false;
    }
  }

  return true;
}

function getEffectiveUserEmail() {
  try {
    const effectiveUser = Session.getEffectiveUser();
    return effectiveUser && typeof effectiveUser.getEmail === 'function'
      ? normalizeEmail(effectiveUser.getEmail())
      : '';
  } catch (error) {
    return '';
  }
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function fileHasParent(file, folderId) {
  const parents = file.getParents();
  if (!parents) return false;
  if (typeof parents.hasNext === 'function') {
    while (parents.hasNext()) {
      if (parents.next().getId() === folderId) return true;
    }
    return false;
  }
  if (Array.isArray(parents)) {
    return parents.some(function (parent) {
      return parent.getId() === folderId;
    });
  }
  return false;
}

function detectImageMimeType(bytes) {
  if (!bytes || bytes.length < 12) return '';
  if (
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return '';
}

function imageExtension(mimeType) {
  if (mimeType === 'image/jpeg') return '.jpg';
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/webp') return '.webp';
  return '';
}

function safeFileNamePart(value, maxLength) {
  return String(value || '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength);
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
