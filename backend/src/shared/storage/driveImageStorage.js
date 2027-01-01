const crypto = require('crypto');
const fs = require('fs');
const fsPromises = require('fs/promises');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  createImageStorageError,
  isSafeRelativePath,
  validateImageFile,
} = require('./imageStorage');

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const DRIVE_FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

function escapeDriveQueryValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function isDriveNotFound(error) {
  return (
    error?.code === 404 ||
    error?.code === '404' ||
    error?.status === 404 ||
    error?.response?.status === 404 ||
    error?.response?.data?.error?.code === 404
  );
}

function toBuffer(payload) {
  if (Buffer.isBuffer(payload)) return payload;
  if (payload instanceof ArrayBuffer) return Buffer.from(payload);
  if (ArrayBuffer.isView(payload)) {
    return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  return null;
}

class DriveImageStorage {
  constructor({
    rootFolderId,
    directoryName,
    maxBytes = MAX_IMAGE_BYTES,
    allowedMimeTypes = ALLOWED_IMAGE_MIME_TYPES,
    driveClient = null,
    serviceAccountKey = null,
    oauth = null,
    cacheDirectory = path.join(os.tmpdir(), 'sigap-image-cache'),
  }) {
    if (typeof rootFolderId !== 'string' || !rootFolderId.trim()) {
      throw new Error('Drive image storage requires a root folder id.');
    }
    if (
      typeof directoryName !== 'string' ||
      !/^[A-Za-z0-9_-]+$/.test(directoryName)
    ) {
      throw new Error('Image storage requires a safe directory name.');
    }

    const hasServiceAccount =
      Boolean(serviceAccountKey) && typeof serviceAccountKey === 'object';
    const hasOAuth =
      Boolean(oauth) &&
      typeof oauth === 'object' &&
      Boolean(oauth.clientId) &&
      Boolean(oauth.clientSecret) &&
      Boolean(oauth.refreshToken);

    if (!driveClient && !hasServiceAccount && !hasOAuth) {
      throw new Error('Drive image storage requires Google credentials.');
    }
    if (!driveClient && hasServiceAccount && hasOAuth) {
      throw new Error('Drive image storage accepts only one Google credential mode.');
    }

    this.rootFolderId = rootFolderId.trim();
    this.directoryName = directoryName;
    this.maxBytes = maxBytes;
    this.allowedMimeTypes =
      allowedMimeTypes instanceof Set
        ? allowedMimeTypes
        : new Set(allowedMimeTypes);
    this.driveClient = driveClient;
    this.serviceAccountKey = hasServiceAccount ? serviceAccountKey : null;
    this.oauth = hasOAuth ? oauth : null;
    this.cacheRoot = path.resolve(
      cacheDirectory || path.join(os.tmpdir(), 'sigap-image-cache'),
    );
    this.cacheDirectory = path.resolve(this.cacheRoot, directoryName);
    this.subfolderId = null;
  }

  get drive() {
    if (this.driveClient) return this.driveClient;

    const { google } = require('googleapis');
    let auth;
    if (this.oauth) {
      auth = new google.auth.OAuth2(
        this.oauth.clientId,
        this.oauth.clientSecret,
      );
      auth.setCredentials({ refresh_token: this.oauth.refreshToken });
    } else {
      auth = new google.auth.GoogleAuth({
        credentials: this.serviceAccountKey,
        scopes: [DRIVE_SCOPE],
      });
    }
    this.driveClient = google.drive({ version: 'v3', auth });
    return this.driveClient;
  }

  validate(file) {
    return validateImageFile(file, {
      maxBytes: this.maxBytes,
      allowedMimeTypes: this.allowedMimeTypes,
    });
  }

  parseRelativePath(relativePath) {
    if (!isSafeRelativePath(relativePath)) return null;

    const segments = relativePath.split('/');
    if (segments.length !== 2 || segments[0] !== this.directoryName) {
      return null;
    }

    return { filename: segments[1] };
  }

  async getSubfolderId({ create = false } = {}) {
    if (this.subfolderId) return this.subfolderId;

    const response = await this.drive.files.list({
      q:
        `'${escapeDriveQueryValue(this.rootFolderId)}' in parents` +
        ` and name = '${escapeDriveQueryValue(this.directoryName)}'` +
        ` and mimeType = '${DRIVE_FOLDER_MIME_TYPE}' and trashed = false`,
      fields: 'files(id, name)',
      pageSize: 10,
      spaces: 'drive',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    const existing = (response.data?.files || []).find(
      (file) => typeof file?.id === 'string' && file.id,
    );
    if (existing) {
      this.subfolderId = existing.id;
      return existing.id;
    }
    if (!create) return null;

    const created = await this.drive.files.create({
      requestBody: {
        name: this.directoryName,
        mimeType: DRIVE_FOLDER_MIME_TYPE,
        parents: [this.rootFolderId],
      },
      fields: 'id',
      supportsAllDrives: true,
    });
    const createdId = created.data?.id;
    if (typeof createdId !== 'string' || !createdId) {
      throw new Error('Google Drive did not return a folder id.');
    }

    this.subfolderId = createdId;
    return createdId;
  }

  async findFile(relativePath) {
    const parsed = this.parseRelativePath(relativePath);
    if (!parsed) return null;

    const folderId = await this.getSubfolderId({ create: false });
    if (!folderId) return null;

    const response = await this.drive.files.list({
      q:
        `'${escapeDriveQueryValue(folderId)}' in parents` +
        ` and name = '${escapeDriveQueryValue(parsed.filename)}'` +
        ' and trashed = false',
      fields: 'files(id, name)',
      pageSize: 10,
      spaces: 'drive',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    const found = (response.data?.files || []).find(
      (file) => typeof file?.id === 'string' && file.id,
    );
    return found ? { id: found.id, filename: parsed.filename } : null;
  }

  async store(file) {
    const validated = this.validate(file);

    try {
      const folderId = await this.getSubfolderId({ create: true });
      const filename = `${crypto.randomBytes(32).toString('hex')}${validated.extension}`;
      const response = await this.drive.files.create({
        requestBody: {
          name: filename,
          parents: [folderId],
        },
        media: {
          mimeType: validated.mimeType,
          body: Readable.from([file.buffer]),
        },
        fields: 'id, name, size',
        supportsAllDrives: true,
      });
      if (typeof response.data?.id !== 'string' || !response.data.id) {
        throw new Error('Google Drive did not return a file id.');
      }

      return {
        path: `${this.directoryName}/${filename}`,
        filename,
        originalName: validated.originalName,
        mimeType: validated.mimeType,
        size: validated.size,
        uploadedAt: new Date(),
      };
    } catch (error) {
      throw createImageStorageError(error);
    }
  }

  async prepareForServing(relativePath) {
    const parsed = this.parseRelativePath(relativePath);
    if (!parsed) return null;

    const localPath = path.join(this.cacheDirectory, parsed.filename);
    try {
      const stats = await fsPromises.stat(localPath);
      if (stats.isFile()) return localPath;
    } catch (_error) {
      // Cache miss: resolve and download the original bytes below.
    }

    let file;
    try {
      file = await this.findFile(relativePath);
    } catch (error) {
      if (isDriveNotFound(error)) return null;
      throw createImageStorageError(error);
    }

    if (!file) {
      return null;
    }

    try {
      await fsPromises.mkdir(this.cacheDirectory, {
        recursive: true,
        mode: 0o700,
      });
    } catch (error) {
      throw createImageStorageError(error);
    }

    const tempPath = path.join(
      this.cacheDirectory,
      `.${parsed.filename}.${crypto.randomBytes(8).toString('hex')}.tmp`,
    );

    try {
      const response = await this.drive.files.get(
        { fileId: file.id, alt: 'media', supportsAllDrives: true },
        { responseType: 'stream' },
      );
      const payload = response.data;
      const buffered = toBuffer(payload);

      if (buffered) {
        await fsPromises.writeFile(tempPath, buffered, {
          flag: 'wx',
          mode: 0o600,
        });
      } else if (
        payload &&
        (typeof payload.pipe === 'function' ||
          typeof payload[Symbol.asyncIterator] === 'function')
      ) {
        await pipeline(
          payload,
          fs.createWriteStream(tempPath, {
            flags: 'wx',
            mode: 0o600,
          }),
        );
      } else {
        throw new Error('Google Drive returned an invalid media response.');
      }

      await fsPromises.rename(tempPath, localPath);
      return localPath;
    } catch (error) {
      await fsPromises.unlink(tempPath).catch(() => undefined);
      if (isDriveNotFound(error)) return null;

      // On platforms where rename cannot replace an existing file, a parallel
      // request may have already completed the same immutable cache entry.
      try {
        const stats = await fsPromises.stat(localPath);
        if (stats.isFile()) return localPath;
      } catch (_error) {
        // Fall through to the normalized storage error.
      }

      throw createImageStorageError(error);
    }
  }

  async exists(relativePath) {
    if (!this.parseRelativePath(relativePath)) return false;

    try {
      return Boolean(await this.findFile(relativePath));
    } catch (_error) {
      return false;
    }
  }

  async remove(relativePath) {
    const parsed = this.parseRelativePath(relativePath);
    if (!parsed) return false;

    const localPath = path.join(this.cacheDirectory, parsed.filename);
    let file;
    try {
      file = await this.findFile(relativePath);
    } catch (error) {
      throw createImageStorageError(error);
    }

    if (!file) {
      await fsPromises.unlink(localPath).catch(() => undefined);
      return false;
    }

    try {
      await this.drive.files.delete({
        fileId: file.id,
        supportsAllDrives: true,
      });
      await fsPromises.unlink(localPath).catch(() => undefined);
      return true;
    } catch (error) {
      if (isDriveNotFound(error)) {
        await fsPromises.unlink(localPath).catch(() => undefined);
        return false;
      }
      throw createImageStorageError(error);
    }
  }
}

module.exports = {
  DriveImageStorage,
};
