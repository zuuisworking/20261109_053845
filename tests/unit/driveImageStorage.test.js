const fs = require('fs');
const fsPromises = require('fs/promises');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');

const config = require('../../backend/src/config');
const {
  createImageStorage,
} = require('../../backend/src/shared/storage/imageStorage');
const {
  DriveImageStorage,
} = require('../../backend/src/shared/storage/driveImageStorage');

const ROOT_FOLDER_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01,
]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x01]);
const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

function consumeBody(body) {
  if (Buffer.isBuffer(body)) return Promise.resolve(body);
  if (body && typeof body[Symbol.asyncIterator] === 'function') {
    return (async () => {
      const chunks = [];
      for await (const chunk of body) {
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    })();
  }
  return Promise.reject(new Error('Unsupported upload body in fake Drive.'));
}

function createFakeDrive() {
  let sequence = 0;
  const folders = new Map();
  const files = new Map();

  function parseQuery(query) {
    const parent = String(query).match(/'([^']+)' in parents/);
    const name = String(query).match(/name = '([^']+)'/);
    return {
      parentId: parent ? parent[1] : null,
      name: name ? name[1] : null,
      foldersOnly: String(query).includes('mimeType ='),
    };
  }

  const drive = {
    files: {
      list: async ({ q }) => {
        const { parentId, name, foldersOnly } = parseQuery(q);
        const source = foldersOnly ? [...folders.values()] : [...files.values()];
        const matches = source
          .filter((entry) => entry.parentId === parentId && entry.name === name)
          .map((entry) => ({ id: entry.id, name: entry.name }));
        return { data: { files: matches } };
      },
      create: async ({ requestBody, media }) => {
        if (requestBody.mimeType === FOLDER_MIME_TYPE) {
          const id = `folder-${(sequence += 1)}`;
          folders.set(id, {
            id,
            name: requestBody.name,
            parentId: requestBody.parents[0],
          });
          return { data: { id, name: requestBody.name } };
        }

        const bytes = await consumeBody(media.body);
        const id = `file-${(sequence += 1)}`;
        files.set(id, {
          id,
          name: requestBody.name,
          parentId: requestBody.parents[0],
          mimeType: media.mimeType,
          bytes,
        });
        return {
          data: { id, name: requestBody.name, size: bytes.length },
        };
      },
      get: async ({ fileId, alt }) => {
        const file = files.get(fileId);
        if (!file || alt !== 'media') {
          const error = new Error('File not found');
          error.code = 404;
          throw error;
        }
        return { data: Readable.from([file.bytes]) };
      },
      delete: async ({ fileId }) => {
        if (!files.has(fileId)) {
          const error = new Error('File not found');
          error.code = 404;
          throw error;
        }
        files.delete(fileId);
        return { data: {} };
      },
    },
  };

  return { drive, folders, files };
}

function imageFile(buffer = PNG_BYTES, overrides = {}) {
  return {
    buffer,
    mimetype: buffer === JPEG_BYTES ? 'image/jpeg' : 'image/png',
    originalname: buffer === JPEG_BYTES ? 'foto.jpg' : 'foto.png',
    ...overrides,
  };
}

function createTempCacheRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sigap-drive-storage-'));
}

describe('Google Drive image storage adapter', () => {
  const tempDirectories = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    while (tempDirectories.length > 0) {
      const directory = tempDirectories.pop();
      await fsPromises.rm(directory, { recursive: true, force: true });
    }
  });

  function buildStorage(fakeDrive, overrides = {}) {
    const cacheRoot = overrides.cacheRoot || createTempCacheRoot();
    if (!overrides.cacheRoot) tempDirectories.push(cacheRoot);
    const storage = new DriveImageStorage({
      rootFolderId: ROOT_FOLDER_ID,
      directoryName: 'avatars',
      driveClient: fakeDrive.drive,
      cacheDirectory: cacheRoot,
      ...overrides,
    });
    return { storage, cacheRoot };
  }

  it('stores a validated image in a per-directory Drive subfolder and reuses the folder', async () => {
    const fakeDrive = createFakeDrive();
    const { storage } = buildStorage(fakeDrive);

    const first = await storage.store(imageFile());

    expect(first.path).toMatch(/^avatars\/[a-f0-9]{64}\.png$/);
    expect(first.filename).toBe(path.posix.basename(first.path));
    expect(first.originalName).toBe('foto.png');
    expect(first.mimeType).toBe('image/png');
    expect(first.size).toBe(PNG_BYTES.length);
    expect(first.uploadedAt).toBeInstanceOf(Date);

    const folders = [...fakeDrive.folders.values()];
    expect(folders).toHaveLength(1);
    expect(folders[0]).toMatchObject({
      name: 'avatars',
      parentId: ROOT_FOLDER_ID,
    });

    const filesAfterFirst = [...fakeDrive.files.values()];
    expect(filesAfterFirst).toHaveLength(1);
    expect(filesAfterFirst[0]).toMatchObject({
      name: first.filename,
      parentId: folders[0].id,
      mimeType: 'image/png',
    });
    expect(filesAfterFirst[0].bytes).toEqual(PNG_BYTES);

    const second = await storage.store(imageFile(JPEG_BYTES));

    expect(second.path).toMatch(/^avatars\/[a-f0-9]{64}\.jpg$/);
    expect(fakeDrive.folders.size).toBe(1);
    expect(fakeDrive.files.size).toBe(2);
  });

  it('validates the image signature and size before touching Drive', async () => {
    const fakeDrive = createFakeDrive();
    const { storage } = buildStorage(fakeDrive);
    const createSpy = vi.spyOn(fakeDrive.drive.files, 'create');
    const listSpy = vi.spyOn(fakeDrive.drive.files, 'list');

    await expect(
      storage.store(imageFile(JPEG_BYTES, { mimetype: 'image/png' })),
    ).rejects.toMatchObject({
      statusCode: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
    });
    await expect(
      storage.store(imageFile(Buffer.alloc(0))),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'MALFORMED_MULTIPART',
    });

    expect(createSpy).not.toHaveBeenCalled();
    expect(listSpy).not.toHaveBeenCalled();
  });

  it('downloads a stored image into the local cache and reuses the cached copy', async () => {
    const fakeDrive = createFakeDrive();
    const cacheRoot = createTempCacheRoot();
    tempDirectories.push(cacheRoot);
    const writer = buildStorage(fakeDrive, { cacheRoot }).storage;
    const metadata = await writer.store(imageFile());

    const reader = buildStorage(fakeDrive, { cacheRoot }).storage;
    const getSpy = vi.spyOn(fakeDrive.drive.files, 'get');
    const listSpy = vi.spyOn(fakeDrive.drive.files, 'list');

    const servedPath = await reader.prepareForServing(metadata.path);

    expect(servedPath).toBe(
      path.join(cacheRoot, 'avatars', metadata.filename),
    );
    await expect(fsPromises.readFile(servedPath)).resolves.toEqual(PNG_BYTES);
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(getSpy).toHaveBeenCalledWith(
      { fileId: expect.stringMatching(/^file-/), alt: 'media', supportsAllDrives: true },
      { responseType: 'stream' },
    );
    // A fresh storage instance resolves the subfolder and then the file.
    expect(listSpy).toHaveBeenCalledTimes(2);

    const secondServedPath = await reader.prepareForServing(metadata.path);
    expect(secondServedPath).toBe(servedPath);
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(listSpy).toHaveBeenCalledTimes(2);
  });

  it('returns null for missing files and rejects unsafe relative paths without Drive calls', async () => {
    const fakeDrive = createFakeDrive();
    const { storage } = buildStorage(fakeDrive);
    const metadata = await storage.store(imageFile());
    const listSpy = vi.spyOn(fakeDrive.drive.files, 'list');

    const missing = await storage.prepareForServing(
      `avatars/${'a'.repeat(64)}.png`,
    );
    expect(missing).toBeNull();
    expect(listSpy).toHaveBeenCalledTimes(1);

    listSpy.mockClear();
    for (const unsafePath of [
      '../avatars/file.png',
      'transformers/file.png',
      'avatars/nested/file.png',
      '/avatars/file.png',
      'avatars\\file.png',
      '',
      null,
    ]) {
      await expect(storage.prepareForServing(unsafePath)).resolves.toBeNull();
      await expect(storage.exists(unsafePath)).resolves.toBe(false);
      await expect(storage.remove(unsafePath)).resolves.toBe(false);
    }
    expect(listSpy).not.toHaveBeenCalled();

    fakeDrive.files.clear();
    await fsPromises.rm(path.join(storage.cacheDirectory, metadata.filename), {
      force: true,
    });
    await expect(storage.prepareForServing(metadata.path)).resolves.toBeNull();
  });

  it('removes the Drive file and any cached local copy', async () => {
    const fakeDrive = createFakeDrive();
    const { storage } = buildStorage(fakeDrive);
    const metadata = await storage.store(imageFile());

    await expect(storage.exists(metadata.path)).resolves.toBe(true);
    const servedPath = await storage.prepareForServing(metadata.path);
    expect(fs.existsSync(servedPath)).toBe(true);

    await expect(storage.remove(metadata.path)).resolves.toBe(true);
    expect(fakeDrive.files.size).toBe(0);
    expect(fs.existsSync(servedPath)).toBe(false);
    await expect(storage.exists(metadata.path)).resolves.toBe(false);
    await expect(storage.remove(metadata.path)).resolves.toBe(false);
  });

  it('normalizes Drive upload failures without exposing upstream details', async () => {
    const fakeDrive = createFakeDrive();
    const { storage } = buildStorage(fakeDrive);
    const upstreamError = Object.assign(
      new Error('quota project private-detail'),
      { code: 403 },
    );
    vi.spyOn(fakeDrive.drive.files, 'list').mockRejectedValueOnce(upstreamError);

    const failure = await storage.store(imageFile()).catch((error) => error);

    expect(failure).toMatchObject({
      statusCode: 500,
      code: 'IMAGE_STORAGE_ERROR',
    });
    expect(failure.message).not.toContain('private-detail');
    expect(failure.cause).toBe(upstreamError);
  });

  it('normalizes Drive download failures and leaves no partial cache file', async () => {
    const fakeDrive = createFakeDrive();
    const { storage, cacheRoot } = buildStorage(fakeDrive);
    const metadata = await storage.store(imageFile());
    const upstreamError = Object.assign(
      new Error('upstream temporary failure with private detail'),
      { code: 503 },
    );
    vi.spyOn(fakeDrive.drive.files, 'get').mockRejectedValueOnce(upstreamError);

    const failure = await storage
      .prepareForServing(metadata.path)
      .catch((error) => error);

    expect(failure).toMatchObject({
      statusCode: 500,
      code: 'IMAGE_STORAGE_ERROR',
    });
    expect(failure.message).not.toContain('private detail');
    const cacheEntries = fs.existsSync(path.join(cacheRoot, 'avatars'))
      ? fs.readdirSync(path.join(cacheRoot, 'avatars'))
      : [];
    expect(cacheEntries).toEqual([]);
  });

  it('requires Google credentials and accepts only one credential mode', () => {
    const cacheRoot = createTempCacheRoot();
    tempDirectories.push(cacheRoot);

    expect(
      () =>
        new DriveImageStorage({
          rootFolderId: ROOT_FOLDER_ID,
          directoryName: 'avatars',
          cacheDirectory: cacheRoot,
        }),
    ).toThrow('Drive image storage requires Google credentials.');

    expect(
      () =>
        new DriveImageStorage({
          rootFolderId: ROOT_FOLDER_ID,
          directoryName: 'avatars',
          cacheDirectory: cacheRoot,
          serviceAccountKey: {
            type: 'service_account',
            client_email: 'sigap-drive@example.iam.gserviceaccount.com',
            private_key: '-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----\n',
          },
          oauth: {
            clientId: 'sigap-client.apps.googleusercontent.com',
            clientSecret: 'sigap-oauth-client-secret-value',
            refreshToken: '1//sigap-refresh-token-value',
          },
        }),
    ).toThrow('Drive image storage accepts only one Google credential mode.');
  });

  it('is selected by the shared image storage factory when IMAGE_STORAGE=drive', () => {
    const originalImageStorage = config.imageStorage;
    const originalGoogleDrive = config.googleDrive;
    config.imageStorage = 'drive';
    config.googleDrive = {
      folderId: ROOT_FOLDER_ID,
      authMode: 'oauth',
      oauth: {
        clientId: 'sigap-client.apps.googleusercontent.com',
        clientSecret: 'sigap-oauth-client-secret-value',
        refreshToken: '1//sigap-refresh-token-value',
      },
    };

    try {
      const storage = createImageStorage({
        rootDirectory: '/unused/root',
        directoryName: 'avatars',
        maxBytes: 1024,
        allowedMimeTypes: ['image/png'],
      });
      expect(storage).toBeInstanceOf(DriveImageStorage);
      expect(storage.rootFolderId).toBe(ROOT_FOLDER_ID);
      expect(storage.directoryName).toBe('avatars');
      expect(storage.maxBytes).toBe(1024);
      expect(storage.oauth).toEqual(config.googleDrive.oauth);
    } finally {
      config.imageStorage = originalImageStorage;
      config.googleDrive = originalGoogleDrive;
    }
  });
});
