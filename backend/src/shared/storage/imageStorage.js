const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const multer = require('multer');
const AppError = require('../errors/AppError');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIME_TYPES = Object.freeze([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const IMAGE_SIGNATURES = Object.freeze({
  'image/jpeg': {
    extension: '.jpg',
    matches: (buffer) =>
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff,
  },
  'image/png': {
    extension: '.png',
    matches: (buffer) =>
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a,
  },
  'image/webp': {
    extension: '.webp',
    matches: (buffer) =>
      buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP',
  },
});

function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;

  for (const [mimeType, signature] of Object.entries(IMAGE_SIGNATURES)) {
    if (signature.matches(buffer)) {
      return { mimeType, extension: signature.extension };
    }
  }

  return null;
}

function normalizeMimeType(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .split(';', 1)[0];
}

function sanitizeOriginalName(value) {
  const rawName = String(value || '').trim();
  const basename = rawName.split(/[\\/]/).pop() || '';
  const sanitized = basename
    .split('')
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .replace(/["\\]/g, '_')
    .trim();

  return (sanitized || 'image').slice(0, 255);
}

function isSafeRelativePath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath) return false;
  if (relativePath.includes('\0') || relativePath.includes('\\')) return false;
  if (path.posix.isAbsolute(relativePath) || path.win32.isAbsolute(relativePath)) {
    return false;
  }

  const segments = relativePath.split('/');
  return segments.every(
    (segment) => segment && segment !== '.' && segment !== '..',
  );
}

function validateImageFile(
  file,
  { maxBytes = MAX_IMAGE_BYTES, allowedMimeTypes = ALLOWED_IMAGE_MIME_TYPES } = {},
) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new AppError(
      'File gambar tidak valid.',
      400,
      null,
      'MALFORMED_MULTIPART',
    );
  }

  const allowedTypes =
    allowedMimeTypes instanceof Set ? allowedMimeTypes : new Set(allowedMimeTypes);
  const size = file.buffer.length;
  if (size > maxBytes) {
    throw new AppError(
      `Ukuran gambar maksimal ${maxBytes} byte.`,
      413,
      null,
      'PAYLOAD_TOO_LARGE',
    );
  }

  const declaredMimeType = normalizeMimeType(file.mimetype);
  if (!allowedTypes.has(declaredMimeType)) {
    throw new AppError(
      'Format gambar harus JPEG, PNG, atau WebP.',
      415,
      null,
      'UNSUPPORTED_MEDIA_TYPE',
    );
  }

  const detectedImage = detectImageType(file.buffer);
  if (
    !detectedImage ||
    !allowedTypes.has(detectedImage.mimeType) ||
    detectedImage.mimeType !== declaredMimeType
  ) {
    throw new AppError(
      'Isi file gambar tidak sesuai dengan format yang diizinkan.',
      415,
      null,
      'UNSUPPORTED_MEDIA_TYPE',
    );
  }

  return {
    extension: detectedImage.extension,
    mimeType: detectedImage.mimeType,
    originalName: sanitizeOriginalName(file.originalname),
    size,
  };
}

function createImageStorageError(cause) {
  const error = new AppError(
    'Gagal menyimpan file gambar.',
    500,
    null,
    'IMAGE_STORAGE_ERROR',
  );

  if (cause) {
    // Keep the operating-system error available to server-side diagnostics
    // without serialising its path or message into the client response.
    Object.defineProperty(error, 'cause', {
      value: cause,
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }

  return error;
}

class ImageStorage {
  constructor({
    rootDirectory,
    directoryName,
    maxBytes = MAX_IMAGE_BYTES,
    allowedMimeTypes = ALLOWED_IMAGE_MIME_TYPES,
  }) {
    if (typeof rootDirectory !== 'string' || !rootDirectory.trim()) {
      throw new Error('Image storage requires a root directory.');
    }
    if (
      typeof directoryName !== 'string' ||
      !/^[A-Za-z0-9_-]+$/.test(directoryName)
    ) {
      throw new Error('Image storage requires a safe directory name.');
    }

    this.rootDirectory = path.resolve(rootDirectory);
    this.directoryName = directoryName;
    this.directory = path.resolve(this.rootDirectory, directoryName);
    this.maxBytes = maxBytes;
    this.allowedMimeTypes = new Set(allowedMimeTypes);

    const relativeDirectory = path.relative(this.rootDirectory, this.directory);
    if (
      !relativeDirectory ||
      relativeDirectory.startsWith('..') ||
      path.isAbsolute(relativeDirectory)
    ) {
      throw new Error('Image storage directory must be inside its root directory.');
    }
  }

  validate(file) {
    return validateImageFile(file, {
      maxBytes: this.maxBytes,
      allowedMimeTypes: this.allowedMimeTypes,
    });
  }

  async store(file) {
    const validated = this.validate(file);

    try {
      await fs.mkdir(this.directory, { recursive: true, mode: 0o750 });
    } catch (error) {
      throw createImageStorageError(error);
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const filename = `${crypto.randomBytes(32).toString('hex')}${validated.extension}`;
      const absolutePath = path.join(this.directory, filename);

      try {
        await fs.writeFile(absolutePath, file.buffer, {
          flag: 'wx',
          mode: 0o600,
        });
      } catch (error) {
        if (error.code === 'EEXIST') continue;

        // A failed write can leave a partial file behind (for example after
        // ENOSPC). Remove it best-effort so an unreferenced image is not
        // retained in the privacy-sensitive upload volume.
        await fs.unlink(absolutePath).catch(() => undefined);
        throw createImageStorageError(error);
      }

      return {
        path: path.posix.join(this.directoryName, filename),
        filename,
        originalName: validated.originalName,
        mimeType: validated.mimeType,
        size: validated.size,
        uploadedAt: new Date(),
      };
    }

    throw createImageStorageError();
  }

  resolve(relativePath) {
    if (!isSafeRelativePath(relativePath)) return null;

    const segments = relativePath.split('/');
    if (segments[0] !== this.directoryName) return null;

    const absolutePath = path.resolve(this.rootDirectory, ...segments);
    const pathFromDirectory = path.relative(this.directory, absolutePath);
    if (
      !pathFromDirectory ||
      pathFromDirectory.startsWith('..') ||
      path.isAbsolute(pathFromDirectory)
    ) {
      return null;
    }

    return absolutePath;
  }

  async prepareForServing(relativePath) {
    const absolutePath = this.resolve(relativePath);
    if (!absolutePath) return null;

    try {
      const stats = await fs.stat(absolutePath);
      return stats.isFile() ? absolutePath : null;
    } catch (_error) {
      return null;
    }
  }

  async exists(relativePath) {
    return (await this.prepareForServing(relativePath)) !== null;
  }

  async remove(relativePath) {
    const absolutePath = this.resolve(relativePath);
    if (!absolutePath) return false;

    try {
      await fs.unlink(absolutePath);
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  }
}

function createImageStorage(options) {
  const config = require('../../config');
  if (config.imageStorage === 'drive') {
    const { DriveImageStorage } = require('./driveImageStorage');
    return new DriveImageStorage({
      ...options,
      rootFolderId: config.googleDrive.folderId,
      serviceAccountKey: config.googleDrive.serviceAccountKey,
      oauth: config.googleDrive.oauth,
    });
  }
  return new ImageStorage(options);
}

function createImageUploadMiddleware({
  field = 'image',
  label = 'gambar',
  maxBytes = MAX_IMAGE_BYTES,
  allowedMimeTypes = ALLOWED_IMAGE_MIME_TYPES,
} = {}) {
  const allowedTypes = new Set(allowedMimeTypes);
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxBytes,
      files: 1,
      fields: 0,
      parts: 1,
    },
    fileFilter: (_req, file, callback) => {
      const mimeType = normalizeMimeType(file.mimetype);
      if (!allowedTypes.has(mimeType)) {
        return callback(
          new AppError(
            `Format ${label} harus JPEG, PNG, atau WebP.`,
            415,
            null,
            'UNSUPPORTED_MEDIA_TYPE',
          ),
        );
      }

      if (file.size > maxBytes) {
        return callback(
          new AppError(
            `Ukuran ${label} maksimal ${maxBytes} byte.`,
            413,
            null,
            'PAYLOAD_TOO_LARGE',
          ),
        );
      }

      return callback(null, true);
    },
  });

  return function imageUploadMiddleware(req, res, next) {
    upload.single(field)(req, res, (error) => {
      if (!error) {
        if (!req.file) {
          return next(
            new AppError(
              `Field ${field} wajib diisi.`,
              400,
              null,
              'MALFORMED_MULTIPART',
            ),
          );
        }
        return next();
      }

      if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
          return next(
            new AppError(
              `Ukuran ${label} maksimal ${maxBytes} byte.`,
              413,
              null,
              'PAYLOAD_TOO_LARGE',
            ),
          );
        }
        return next(
          new AppError(
            `Permintaan multipart ${label} tidak valid.`,
            400,
            null,
            'MALFORMED_MULTIPART',
          ),
        );
      }

      return next(error);
    });
  };
}

module.exports = {
  ALLOWED_IMAGE_MIME_TYPES,
  ImageStorage,
  MAX_IMAGE_BYTES,
  createImageStorage,
  createImageStorageError,
  createImageUploadMiddleware,
  detectImageType,
  isSafeRelativePath,
  normalizeMimeType,
  sanitizeOriginalName,
  validateImageFile,
};
