const fs = require('fs');
const fsPromises = require('fs/promises');
const os = require('os');
const path = require('path');
const request = require('supertest');

const uploadRoot = fs.mkdtempSync(
  path.join(os.tmpdir(), 'sigap-transformer-images-'),
);
process.env.UPLOAD_DIR = uploadRoot;

const app = require('../../backend/src/app');
const Transformer = require('../../backend/src/modules/transformers/transformerModel');
const {
  clearTestDatabase,
  closeTestDatabase,
  connectTestDatabase,
} = require('../helpers/database');
const {
  authenticatedRequest,
  createTestUser,
  loginTestUser,
} = require('../helpers/auth');

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x01]);
const WEBP_BYTES = Buffer.from(
  'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA',
  'base64',
);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function absoluteStoredPath(relativePath) {
  return path.join(uploadRoot, ...relativePath.split('/'));
}

function storedTransformerFiles() {
  const directory = path.join(uploadRoot, 'transformers');
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory);
}

async function createTransformer(session, name) {
  const response = await authenticatedRequest(app, session)
    .post('/api/v1/transformers')
    .send({ name });

  expect(response.status).toBe(201);
  return response.body.data;
}

beforeAll(async () => {
  await connectTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  fs.rmSync(path.join(uploadRoot, 'transformers'), {
    recursive: true,
    force: true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await closeTestDatabase();
  fs.rmSync(uploadRoot, { recursive: true, force: true });
});

describe('transformer image storage', () => {
  it('requires an authenticated session for every image endpoint', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    const transformer = await createTransformer(session, 'Trafo Akses Gambar');

    const getResponse = await request(app).get(
      `/api/v1/transformers/${transformer.id}/image`,
    );
    expect(getResponse.status).toBe(401);
    expect(getResponse.body.error.code).toBe('UNAUTHENTICATED');

    const uploadResponse = await request(app)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', PNG_BYTES, {
        filename: 'trafo.png',
        contentType: 'image/png',
      });
    expect(uploadResponse.status).toBe(401);
    expect(uploadResponse.body.error.code).toBe('UNAUTHENTICATED');

    const deleteResponse = await request(app).delete(
      `/api/v1/transformers/${transformer.id}/image`,
    );
    expect(deleteResponse.status).toBe(401);
    expect(deleteResponse.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('stores and serves one valid PNG image for a transformer', async () => {
    await createTestUser({ role: 'admin' });
    const session = await loginTestUser(app);
    const transformer = await createTransformer(session, 'Trafo Foto PNG');

    const uploadResponse = await authenticatedRequest(app, session)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', PNG_BYTES, {
        filename: 'foto trafo.png',
        contentType: 'image/png',
      });

    expect(uploadResponse.status).toBe(200);
    expect(uploadResponse.body.data).toMatchObject({
      id: transformer.id,
      hasImage: true,
      imageUrl: `/api/v1/transformers/${transformer.id}/image`,
    });
    expect(uploadResponse.body.data).not.toHaveProperty('imageMetadata');
    expect(uploadResponse.body.data).not.toHaveProperty('imagePath');

    const stored = await Transformer.findById(transformer.id).lean();
    expect(stored.imageMetadata).toMatchObject({
      originalName: 'foto trafo.png',
      mimeType: 'image/png',
      size: PNG_BYTES.length,
    });
    expect(stored.imageMetadata.path).toMatch(
      /^transformers\/[a-f0-9]{64}\.png$/,
    );
    expect(stored.imageMetadata.filename).toBe(
      path.posix.basename(stored.imageMetadata.path),
    );
    expect(stored.imageMetadata.uploadedAt).toBeInstanceOf(Date);
    expect(path.isAbsolute(stored.imageMetadata.path)).toBe(false);
    expect(stored.imageMetadata.path).not.toContain('..');
    expect(fs.existsSync(absoluteStoredPath(stored.imageMetadata.path))).toBe(true);

    const detailResponse = await authenticatedRequest(app, session).get(
      `/api/v1/transformers/${transformer.id}`,
    );
    expect(detailResponse.status).toBe(200);
    expect(detailResponse.body.data).toMatchObject({
      hasImage: true,
      imageUrl: `/api/v1/transformers/${transformer.id}/image`,
    });

    const listResponse = await authenticatedRequest(app, session).get(
      '/api/v1/transformers',
    );
    expect(listResponse.status).toBe(200);
    expect(listResponse.body.data[0]).toMatchObject({
      id: transformer.id,
      hasImage: true,
      imageUrl: `/api/v1/transformers/${transformer.id}/image`,
    });

    const imageResponse = await authenticatedRequest(app, session).get(
      `/api/v1/transformers/${transformer.id}/image`,
    );
    expect(imageResponse.status).toBe(200);
    expect(imageResponse.headers['content-type']).toMatch(/^image\/png/);
    expect(imageResponse.headers['content-disposition']).toMatch(/^inline;/);
    expect(Buffer.from(imageResponse.body)).toEqual(PNG_BYTES);
  });

  it('stores and serves a valid WebP image for a transformer', async () => {
    await createTestUser({ role: 'admin' });
    const session = await loginTestUser(app);
    const transformer = await createTransformer(session, 'Trafo Foto WebP');

    const uploadResponse = await authenticatedRequest(app, session)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', WEBP_BYTES, {
        filename: 'foto trafo.webp',
        contentType: 'image/webp',
      });

    expect(uploadResponse.status).toBe(200);
    expect(uploadResponse.body.data).toMatchObject({
      id: transformer.id,
      hasImage: true,
      imageUrl: `/api/v1/transformers/${transformer.id}/image`,
    });

    const stored = await Transformer.findById(transformer.id).lean();
    expect(stored.imageMetadata).toMatchObject({
      originalName: 'foto trafo.webp',
      mimeType: 'image/webp',
      size: WEBP_BYTES.length,
    });
    expect(stored.imageMetadata.path).toMatch(
      /^transformers\/[a-f0-9]{64}\.webp$/,
    );
    expect(fs.existsSync(absoluteStoredPath(stored.imageMetadata.path))).toBe(true);

    const imageResponse = await authenticatedRequest(app, session).get(
      `/api/v1/transformers/${transformer.id}/image`,
    );
    expect(imageResponse.status).toBe(200);
    expect(imageResponse.headers['content-type']).toMatch(/^image\/webp/);
    expect(Buffer.from(imageResponse.body)).toEqual(WEBP_BYTES);
  });

  it('rejects a zero-byte multipart image without storing metadata or a file', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    const transformer = await createTransformer(session, 'Trafo Foto Kosong');

    const uploadResponse = await authenticatedRequest(app, session)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', Buffer.alloc(0), {
        filename: 'foto kosong.png',
        contentType: 'image/png',
      });

    expect(uploadResponse.status).toBe(400);
    expect(uploadResponse.body.error.code).toBe('MALFORMED_MULTIPART');

    const stored = await Transformer.findById(transformer.id).lean();
    expect(stored.imageMetadata?.path).toBeUndefined();
    expect(storedTransformerFiles()).toEqual([]);
  });

  it('rejects unsupported MIME types, invalid signatures, and oversized files', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    const transformer = await createTransformer(session, 'Trafo Foto Invalid');

    const unsupportedMime = await authenticatedRequest(app, session)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', Buffer.from('plain text'), {
        filename: 'trafo.txt',
        contentType: 'text/plain',
      });
    expect(unsupportedMime.status).toBe(415);
    expect(unsupportedMime.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');

    const invalidSignature = await authenticatedRequest(app, session)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', Buffer.from('not really a png'), {
        filename: 'trafo.png',
        contentType: 'image/png',
      });
    expect(invalidSignature.status).toBe(415);
    expect(invalidSignature.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');

    const oversized = Buffer.alloc(MAX_IMAGE_BYTES + 1);
    PNG_BYTES.copy(oversized, 0);
    const tooLarge = await authenticatedRequest(app, session)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', oversized, {
        filename: 'trafo besar.png',
        contentType: 'image/png',
      });
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.error.code).toBe('PAYLOAD_TOO_LARGE');

    const missingFile = await authenticatedRequest(app, session).post(
      `/api/v1/transformers/${transformer.id}/image`,
    );
    expect(missingFile.status).toBe(400);
    expect(missingFile.body.error.code).toBe('MALFORMED_MULTIPART');

    const stored = await Transformer.findById(transformer.id).lean();
    expect(stored.imageMetadata?.path).toBeUndefined();
    expect(storedTransformerFiles()).toEqual([]);
  });

  it('normalizes a local storage failure and removes the partial file', async () => {
    await createTestUser({ role: 'admin' });
    const session = await loginTestUser(app);
    const transformer = await createTransformer(session, 'Trafo Foto Storage Gagal');
    const originalWriteFile = fsPromises.writeFile.bind(fsPromises);

    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(fsPromises, 'writeFile').mockImplementationOnce(async (...args) => {
      await originalWriteFile(...args);
      const error = new Error('simulated image storage failure');
      error.code = 'EIO';
      throw error;
    });

    const uploadResponse = await authenticatedRequest(app, session)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', PNG_BYTES, {
        filename: 'trafo-gagal.png',
        contentType: 'image/png',
      });

    expect(uploadResponse.status).toBe(500);
    expect(uploadResponse.body.error.code).toBe('IMAGE_STORAGE_ERROR');
    expect(uploadResponse.body.error.message).not.toContain('simulated');
    expect(uploadResponse.headers['content-disposition']).toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(
      '[API Error]',
      expect.objectContaining({
        causeCode: 'EIO',
        causeMessage: 'simulated image storage failure',
        causeStack: expect.any(String),
      }),
    );
    expect(storedTransformerFiles()).toEqual([]);

    const stored = await Transformer.findById(transformer.id).lean();
    expect(stored.imageMetadata?.path).toBeUndefined();
  });

  it('replaces an image atomically and keeps it during ordinary JSON edits', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    const transformer = await createTransformer(session, 'Trafo Foto Diganti');

    const firstUpload = await authenticatedRequest(app, session)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', PNG_BYTES, {
        filename: 'pertama.png',
        contentType: 'image/png',
      });
    expect(firstUpload.status).toBe(200);

    const firstStored = await Transformer.findById(transformer.id).lean();
    const firstPath = firstStored.imageMetadata.path;
    const firstAbsolutePath = absoluteStoredPath(firstPath);
    expect(fs.existsSync(firstAbsolutePath)).toBe(true);

    const replacement = await authenticatedRequest(app, session)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', JPEG_BYTES, {
        filename: 'kedua.jpg',
        contentType: 'image/jpeg',
      });
    expect(replacement.status).toBe(200);
    expect(replacement.body.data).toMatchObject({
      hasImage: true,
      imageUrl: `/api/v1/transformers/${transformer.id}/image`,
    });

    const replacementStored = await Transformer.findById(transformer.id).lean();
    const replacementPath = replacementStored.imageMetadata.path;
    expect(replacementPath).not.toBe(firstPath);
    expect(replacementStored.imageMetadata).toMatchObject({
      originalName: 'kedua.jpg',
      mimeType: 'image/jpeg',
    });
    expect(fs.existsSync(firstAbsolutePath)).toBe(false);
    expect(fs.existsSync(absoluteStoredPath(replacementPath))).toBe(true);

    const edited = await authenticatedRequest(app, session)
      .put(`/api/v1/transformers/${transformer.id}`)
      .send({ name: 'Trafo Foto Diganti Edit', feeder: 'FEEDER-FOTO' });
    expect(edited.status).toBe(200);
    expect(edited.body.data).toMatchObject({
      hasImage: true,
      imageUrl: `/api/v1/transformers/${transformer.id}/image`,
    });

    const editedStored = await Transformer.findById(transformer.id).lean();
    expect(editedStored.imageMetadata.path).toBe(replacementPath);
    expect(fs.existsSync(absoluteStoredPath(replacementPath))).toBe(true);

    const imageResponse = await authenticatedRequest(app, session).get(
      `/api/v1/transformers/${transformer.id}/image`,
    );
    expect(imageResponse.status).toBe(200);
    expect(imageResponse.headers['content-type']).toMatch(/^image\/jpeg/);
  });

  it('deletes the image metadata and its stored file', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    const transformer = await createTransformer(session, 'Trafo Foto Dihapus');

    const uploadResponse = await authenticatedRequest(app, session)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', PNG_BYTES, {
        filename: 'dihapus.png',
        contentType: 'image/png',
      });
    expect(uploadResponse.status).toBe(200);

    const stored = await Transformer.findById(transformer.id).lean();
    const storedPath = stored.imageMetadata.path;
    const storedAbsolutePath = absoluteStoredPath(storedPath);
    expect(fs.existsSync(storedAbsolutePath)).toBe(true);

    const deleteResponse = await authenticatedRequest(app, session).delete(
      `/api/v1/transformers/${transformer.id}/image`,
    );
    expect(deleteResponse.status).toBe(200);
    expect(deleteResponse.body.data).toMatchObject({
      id: transformer.id,
      deleted: true,
    });
    expect(fs.existsSync(storedAbsolutePath)).toBe(false);

    const afterDelete = await Transformer.findById(transformer.id).lean();
    expect(afterDelete.imageMetadata?.path).toBeUndefined();

    const getAfterDelete = await authenticatedRequest(app, session).get(
      `/api/v1/transformers/${transformer.id}/image`,
    );
    expect(getAfterDelete.status).toBe(404);
    expect(getAfterDelete.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('cleans up the stored image when the transformer is deleted', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    const transformer = await createTransformer(session, 'Trafo Foto Deleted');

    const uploadResponse = await authenticatedRequest(app, session)
      .post(`/api/v1/transformers/${transformer.id}/image`)
      .attach('image', PNG_BYTES, {
        filename: 'deleted.png',
        contentType: 'image/png',
      });
    expect(uploadResponse.status).toBe(200);

    const stored = await Transformer.findById(transformer.id).lean();
    const storedAbsolutePath = absoluteStoredPath(stored.imageMetadata.path);
    expect(fs.existsSync(storedAbsolutePath)).toBe(true);

    const deleteResponse = await authenticatedRequest(app, session).delete(
      `/api/v1/transformers/${transformer.id}`,
    );
    expect(deleteResponse.status).toBe(200);
    expect(deleteResponse.body.data).toMatchObject({
      id: transformer.id,
      deleted: true,
    });
    expect(fs.existsSync(storedAbsolutePath)).toBe(false);
    expect(storedTransformerFiles()).toEqual([]);
  });
});
