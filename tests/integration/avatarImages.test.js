const fs = require('fs');
const fsPromises = require('fs/promises');
const os = require('os');
const path = require('path');
const request = require('supertest');

const uploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sigap-avatar-images-'));
process.env.UPLOAD_DIR = uploadRoot;

const app = require('../../backend/src/app');
const User = require('../../backend/src/modules/auth/userModel');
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
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03,
]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x01]);
const WEBP_BYTES = Buffer.from('RIFF0000WEBP', 'ascii');
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

function storedAvatarFiles() {
  const directory = path.join(uploadRoot, 'avatars');
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory);
}

beforeAll(async () => {
  await connectTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  fs.rmSync(path.join(uploadRoot, 'avatars'), { recursive: true, force: true });
});

afterAll(async () => {
  await closeTestDatabase();
  fs.rmSync(uploadRoot, { recursive: true, force: true });
});

describe('shared image storage used by avatar uploads', () => {
  it('stores an avatar on the persistent volume and serves it to the owner only', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    const upload = await authenticatedRequest(app, session)
      .post('/api/v1/auth/profile/avatar')
      .attach('avatar', PNG_BYTES, {
        filename: 'avatar.png',
        contentType: 'image/png',
      });

    expect(upload.status).toBe(200);
    expect(upload.body.data.avatar).toMatch(/^\/api\/v1\/auth\/avatar\/[a-f0-9]{24}$/);
    expect(storedAvatarFiles()).toHaveLength(1);

    const user = await User.findOne({ adminId: 'testadmin' }).lean();
    expect(user.avatarMetadata.path).toMatch(/^avatars\/[a-f0-9]{64}\.png$/);
    expect(user.avatarMetadata.mimeType).toBe('image/png');
    expect(user.avatarMetadata.size).toBe(PNG_BYTES.length);

    const image = await authenticatedRequest(app, session).get(
      `/api/v1/auth/avatar/${user._id.toString()}`,
    );
    expect(image.status).toBe(200);
    expect(image.headers['content-type']).toMatch(/^image\/png/);
    expect(image.headers['cache-control']).toContain('private');
    expect(image.headers['cache-control']).toContain('no-store');
    expect(Buffer.from(image.body)).toEqual(PNG_BYTES);
  });

  it('accepts a valid WebP avatar', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    const upload = await authenticatedRequest(app, session)
      .post('/api/v1/auth/profile/avatar')
      .attach('avatar', WEBP_BYTES, {
        filename: 'avatar.webp',
        contentType: 'image/webp',
      });

    expect(upload.status).toBe(200);
    const user = await User.findOne({ adminId: 'testadmin' }).lean();
    expect(user.avatarMetadata.mimeType).toBe('image/webp');
    expect(user.avatarMetadata.path).toMatch(/^avatars\/[a-f0-9]{64}\.webp$/);
  });

  it('replaces the stored avatar and removes the previous file', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    const first = await authenticatedRequest(app, session)
      .post('/api/v1/auth/profile/avatar')
      .attach('avatar', PNG_BYTES, { filename: 'first.png', contentType: 'image/png' });
    expect(first.status).toBe(200);
    const firstFile = storedAvatarFiles()[0];

    const second = await authenticatedRequest(app, session)
      .post('/api/v1/auth/profile/avatar')
      .attach('avatar', JPEG_BYTES, { filename: 'second.jpg', contentType: 'image/jpeg' });
    expect(second.status).toBe(200);

    const remaining = storedAvatarFiles();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]).not.toBe(firstFile);
    expect(fs.existsSync(path.join(uploadRoot, 'avatars', firstFile))).toBe(false);
  });

  it('rejects a declared MIME type that does not match the file signature', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    const response = await authenticatedRequest(app, session)
      .post('/api/v1/auth/profile/avatar')
      .attach('avatar', JPEG_BYTES, { filename: 'fake.png', contentType: 'image/png' });

    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(storedAvatarFiles()).toHaveLength(0);
  });

  it('rejects an unsupported media type, a missing part, and an oversized file', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    const unsupported = await authenticatedRequest(app, session)
      .post('/api/v1/auth/profile/avatar')
      .attach('avatar', Buffer.from('GIF89a'), {
        filename: 'avatar.gif',
        contentType: 'image/gif',
      });
    expect(unsupported.status).toBe(415);
    expect(unsupported.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');

    const missing = await authenticatedRequest(app, session)
      .post('/api/v1/auth/profile/avatar');
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('MALFORMED_MULTIPART');

    const oversized = await authenticatedRequest(app, session)
      .post('/api/v1/auth/profile/avatar')
      .attach('avatar', Buffer.alloc(MAX_AVATAR_BYTES + 1), {
        filename: 'large.png',
        contentType: 'image/png',
      });
    expect(oversized.status).toBe(413);
    expect(oversized.body.error.code).toBe('PAYLOAD_TOO_LARGE');

    expect(storedAvatarFiles()).toHaveLength(0);
  });

  it('normalizes a local storage failure without exposing the filesystem cause', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    const writeError = Object.assign(new Error('disk full at a private path'), {
      code: 'ENOSPC',
    });
    const writeSpy = vi
      .spyOn(fsPromises, 'writeFile')
      .mockRejectedValueOnce(writeError);

    try {
      const response = await authenticatedRequest(app, session)
        .post('/api/v1/auth/profile/avatar')
        .attach('avatar', PNG_BYTES, {
          filename: 'avatar.png',
          contentType: 'image/png',
        });

      expect(response.status).toBe(500);
      expect(response.body.error.code).toBe('IMAGE_STORAGE_ERROR');
      expect(response.body.error.message).not.toContain('disk full');
      expect(JSON.stringify(response.body)).not.toContain('private path');
      expect(storedAvatarFiles()).toHaveLength(0);
    } finally {
      writeSpy.mockRestore();
    }
  });

  it('requires an authenticated session to read an avatar', async () => {
    await createTestUser();
    const session = await loginTestUser(app);

    await authenticatedRequest(app, session)
      .post('/api/v1/auth/profile/avatar')
      .attach('avatar', PNG_BYTES, { filename: 'avatar.png', contentType: 'image/png' });

    const user = await User.findOne({ adminId: 'testadmin' }).lean();

    const unauthenticated = await request(app).get(
      `/api/v1/auth/avatar/${user._id.toString()}`,
    );
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.body.error.code).toBe('UNAUTHENTICATED');
  });
});
