const fs = require('fs');
const fsPromises = require('fs/promises');
const os = require('os');
const path = require('path');
const request = require('supertest');

const uploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sigap-guest-images-'));
process.env.UPLOAD_DIR = uploadRoot;

const config = require('../../backend/src/config');
const app = require('../../backend/src/app');
const GuestVisit = require('../../backend/src/modules/guests/guestModel');
const guestService = require('../../backend/src/modules/guests/guestService');
const AppError = require('../../backend/src/shared/errors/AppError');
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

const INITIAL_GOOGLE_FORM_URL = 'https://script.google.com/macros/s/test/exec';
const IMAGE_FILE_ID = 'drive-file-123456789';
const IMAGE_RELAY_TOKEN =
  'test-image-relay-token-with-at-least-thirty-two-characters';
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const PNG_BYTES_2 = Buffer.concat([PNG_BYTES, Buffer.from([0x00, 0x01])]);

// Kontrak sumber LAMA (deployment Apps Script saat ini): satu foto datar.
function legacyImageState(fileId, name = 'dokumentasi.png') {
  return {
    imageStatus: 'available',
    imageFileId: fileId,
    imageName: name,
    imageMimeType: 'image/png',
    imageSize: PNG_BYTES.length,
  };
}

// Kontrak sumber BARU: array `images`.
function multiImageState(entries) {
  return {
    imageStatus: 'available',
    images: entries.map((entry) => ({
      fileId: entry.fileId,
      name: entry.name,
      mimeType: 'image/png',
      size: entry.size ?? PNG_BYTES.length,
    })),
  };
}

function guestPayload(imageState = {}) {
  return [
    {
      Timestamp: '2026-11-26T10:30:00+07:00',
      'ID Tamu': 'response-id-1',
      'Nama Tamu': 'Budi Santoso',
      'No HP': '08123456789',
      Keperluan: 'Rapat',
      'ID Pelanggan': 'CUST-001',
      ...imageState,
    },
  ];
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function imageRelayResponse(bytes = PNG_BYTES) {
  return jsonResponse({
    mimeType: 'image/png',
    size: bytes.length,
    base64: bytes.toString('base64'),
  });
}

function storedGuestFiles() {
  const directory = path.join(uploadRoot, 'guests');
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory);
}

beforeAll(async () => {
  await connectTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  fs.rmSync(path.join(uploadRoot, 'guests'), { recursive: true, force: true });
  config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;
  config.googleFormImageRelayToken = IMAGE_RELAY_TOKEN;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await closeTestDatabase();
  fs.rmSync(uploadRoot, { recursive: true, force: true });
});

describe('guest image synchronization', () => {
  it('stores and serves a private guest image without exposing its source reference', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(guestPayload(legacyImageState(IMAGE_FILE_ID))))
      .mockResolvedValueOnce(imageRelayResponse());
    vi.stubGlobal('fetch', fetchMock);

    const result = await guestService.syncFromGoogleForm();

    expect(result).toMatchObject({
      totalFetched: 1,
      insertedCount: 1,
      duplicateCount: 0,
      rejectedCount: 0,
      imageFetchedCount: 1,
      imageStoredCount: 1,
      imageFailedCount: 0,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const listUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(listUrl.origin + listUrl.pathname).toBe(INITIAL_GOOGLE_FORM_URL);
    expect(listUrl.searchParams.get('action')).toBeNull();
    expect(listUrl.searchParams.get('token')).toBe(config.googleFormListToken);

    expect(String(fetchMock.mock.calls[1][0])).toBe(
      `${INITIAL_GOOGLE_FORM_URL}?action=image&fileId=${IMAGE_FILE_ID}&token=${IMAGE_RELAY_TOKEN}`,
    );

    const guest = await GuestVisit.findOne({ guestName: 'Budi Santoso' })
      .select('images imageStatus imageErrorCode')
      .lean();
    expect(guest.imageStatus).toBe('available');
    expect(guest.images).toHaveLength(1);
    expect(guest.images[0].sourceFileId).toBe(IMAGE_FILE_ID);
    expect(guest.images[0].path).toMatch(/^guests\/[a-f0-9]{64}\.png$/);
    expect(guest.images[0].originalName).toBe('dokumentasi.png');
    expect(
      fs.existsSync(path.join(uploadRoot, ...guest.images[0].path.split('/'))),
    ).toBe(true);

    await createTestUser({ role: 'admin' });
    const session = await loginTestUser(app);
    const listResponse = await authenticatedRequest(app, session).get('/api/v1/guests');
    expect(listResponse.status).toBe(200);
    expect(listResponse.body.data[0]).toMatchObject({
      id: guest._id.toString(),
      hasImage: true,
      imageCount: 1,
      imageStatus: 'available',
    });
    expect(listResponse.body.data[0].images).toHaveLength(1);
    expect(listResponse.body.data[0].images[0]).toMatchObject({
      url: `/api/v1/guests/${guest._id.toString()}/image/0`,
      name: 'dokumentasi.png',
      mimeType: 'image/png',
    });
    // Referensi internal (Drive file id) tidak pernah diekspos ke browser.
    const serializedImage = JSON.stringify(listResponse.body.data[0].images[0]);
    expect(serializedImage).not.toContain('sourceFileId');
    expect(listResponse.body.data[0]).not.toHaveProperty('imageErrorCode');

    const imageResponse = await authenticatedRequest(app, session).get(
      `/api/v1/guests/${guest._id.toString()}/image/0`,
    );
    expect(imageResponse.status).toBe(200);
    expect(imageResponse.headers['content-type']).toMatch(/^image\/png/);
    expect(imageResponse.headers['cache-control']).toContain('private');
    expect(Buffer.from(imageResponse.body)).toEqual(PNG_BYTES);
  });

  it('stores and serves multiple photos for a single guest', async () => {
    const firstFileId = 'drive-file-multi-first-123456';
    const secondFileId = 'drive-file-multi-second-1';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          guestPayload(
            multiImageState([
              { fileId: firstFileId, name: 'satu.png' },
              { fileId: secondFileId, name: 'dua.png', size: PNG_BYTES_2.length },
            ]),
          ),
        ),
      )
      .mockResolvedValueOnce(imageRelayResponse(PNG_BYTES))
      .mockResolvedValueOnce(imageRelayResponse(PNG_BYTES_2));
    vi.stubGlobal('fetch', fetchMock);

    const result = await guestService.syncFromGoogleForm();
    expect(result).toMatchObject({
      insertedCount: 1,
      imageFetchedCount: 2,
      imageStoredCount: 2,
      imageFailedCount: 0,
    });

    const guest = await GuestVisit.findOne({ guestName: 'Budi Santoso' }).lean();
    expect(guest.imageStatus).toBe('available');
    expect(guest.images).toHaveLength(2);
    expect(guest.images.map((image) => image.sourceFileId)).toEqual([
      firstFileId,
      secondFileId,
    ]);

    await createTestUser({ role: 'admin' });
    const session = await loginTestUser(app);
    const listResponse = await authenticatedRequest(app, session).get('/api/v1/guests');
    expect(listResponse.body.data[0].imageCount).toBe(2);
    expect(listResponse.body.data[0].images).toHaveLength(2);
    expect(listResponse.body.data[0].images[1].url).toBe(
      `/api/v1/guests/${guest._id.toString()}/image/1`,
    );

    const secondImage = await authenticatedRequest(app, session).get(
      `/api/v1/guests/${guest._id.toString()}/image/1`,
    );
    expect(secondImage.status).toBe(200);
    expect(Buffer.from(secondImage.body)).toEqual(PNG_BYTES_2);
  });

  it('keeps the guest record when the image relay fails and retries on the next sync', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(guestPayload(legacyImageState(IMAGE_FILE_ID))))
      .mockResolvedValueOnce(jsonResponse({ error: 'unavailable' }, 502))
      .mockResolvedValueOnce(jsonResponse(guestPayload(legacyImageState(IMAGE_FILE_ID))))
      .mockResolvedValueOnce(imageRelayResponse());
    vi.stubGlobal('fetch', fetchMock);

    const firstResult = await guestService.syncFromGoogleForm();
    expect(firstResult).toMatchObject({
      insertedCount: 1,
      imageFetchedCount: 1,
      imageStoredCount: 0,
      imageFailedCount: 1,
    });
    expect(await GuestVisit.countDocuments({})).toBe(1);

    const failedGuest = await GuestVisit.findOne({ guestName: 'Budi Santoso' }).lean();
    expect(failedGuest.imageStatus).toBe('failed');
    expect(failedGuest.images).toHaveLength(0);

    const secondResult = await guestService.syncFromGoogleForm();
    expect(secondResult).toMatchObject({
      insertedCount: 0,
      duplicateCount: 1,
      imageFetchedCount: 1,
      imageStoredCount: 1,
      imageFailedCount: 0,
    });
    expect(await GuestVisit.countDocuments({})).toBe(1);

    const recoveredGuest = await GuestVisit.findOne({ guestName: 'Budi Santoso' }).lean();
    expect(recoveredGuest.imageStatus).toBe('available');
    expect(recoveredGuest.images[0].path).toMatch(/^guests\//);
    expect(storedGuestFiles()).toHaveLength(1);
  });

  it('isolates a local storage failure, continues the batch, and retries the failed image', async () => {
    const firstFileId = 'drive-file-storage-first-123456';
    const secondFileId = 'drive-file-storage-second-1';
    const firstRecord = {
      ...guestPayload(legacyImageState(firstFileId, 'storage-first.png'))[0],
      'ID Tamu': 'response-id-storage-first',
      'Nama Tamu': 'Budi Storage First',
      'No HP': '081200000001',
    };
    const secondRecord = {
      ...guestPayload(legacyImageState(secondFileId, 'storage-second.png'))[0],
      'ID Tamu': 'response-id-storage-second',
      'Nama Tamu': 'Budi Storage Second',
      'No HP': '081200000002',
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([firstRecord, secondRecord]))
      .mockResolvedValueOnce(imageRelayResponse())
      .mockResolvedValueOnce(imageRelayResponse());
    vi.stubGlobal('fetch', fetchMock);

    const originalWriteFile = fsPromises.writeFile.bind(fsPromises);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(fsPromises, 'writeFile').mockImplementationOnce(async (...args) => {
      await originalWriteFile(...args);
      const error = new Error('simulated image storage failure');
      error.code = 'EIO';
      throw error;
    });

    const firstResult = await guestService.syncFromGoogleForm();

    expect(firstResult).toMatchObject({
      insertedCount: 2,
      imageFetchedCount: 2,
      imageStoredCount: 1,
      imageFailedCount: 1,
      imageDeferredCount: 0,
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(console.error).toHaveBeenCalledWith(
      '[GuestImage] Failed to store a relayed image.',
      expect.objectContaining({
        causeCode: 'EIO',
        causeMessage: 'simulated image storage failure',
        causeStack: expect.any(String),
      }),
    );

    const failedGuest = await GuestVisit.findOne({
      guestName: 'Budi Storage First',
    }).lean();
    expect(failedGuest.imageStatus).toBe('failed');
    expect(failedGuest.imageErrorCode).toBe('IMAGE_STORAGE_ERROR');
    expect(failedGuest.images).toHaveLength(0);

    const continuedGuest = await GuestVisit.findOne({
      guestName: 'Budi Storage Second',
    }).lean();
    expect(continuedGuest.imageStatus).toBe('available');
    expect(continuedGuest.images[0].path).toMatch(/^guests\//);
    expect(storedGuestFiles()).toHaveLength(1);

    const recoveryFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([firstRecord, secondRecord]))
      .mockResolvedValueOnce(imageRelayResponse());
    vi.stubGlobal('fetch', recoveryFetch);

    const secondResult = await guestService.syncFromGoogleForm();

    expect(secondResult).toMatchObject({
      insertedCount: 0,
      duplicateCount: 2,
      imageFetchedCount: 1,
      imageStoredCount: 1,
      imageFailedCount: 0,
      imageSkippedCount: 1,
    });
    expect(recoveryFetch).toHaveBeenCalledTimes(2);

    const recoveredGuest = await GuestVisit.findOne({
      guestName: 'Budi Storage First',
    }).lean();
    expect(recoveredGuest.imageStatus).toBe('available');
    expect(recoveredGuest.imageErrorCode).toBeNull();
    expect(recoveredGuest.images[0].path).toMatch(/^guests\//);
    expect(storedGuestFiles()).toHaveLength(2);
  });

  it.each([
    ['UNAUTHORIZED', 'IMAGE_RELAY_UNAUTHORIZED'],
    ['INVALID_FILE_ID', 'INVALID_IMAGE_REFERENCE'],
    ['FILE_NOT_FOUND', 'IMAGE_FILE_NOT_FOUND'],
    ['UNSUPPORTED_IMAGE_TYPE', 'IMAGE_RELAY_INVALID_IMAGE'],
    ['IMAGE_SIZE_INVALID', 'IMAGE_RELAY_INVALID_IMAGE'],
    ['IMAGE_UNAVAILABLE', 'IMAGE_RELAY_ERROR'],
    ['IMAGE_RELAY_NOT_CONFIGURED', 'IMAGE_RELAY_NOT_CONFIGURED'],
    ['UNKNOWN_RELAY_ERROR', 'IMAGE_RELAY_ERROR'],
  ])(
    'maps the structured relay error %s to a stable guest image status',
    async (relayError, expectedImageErrorCode) => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse(guestPayload(legacyImageState(IMAGE_FILE_ID))),
        )
        .mockResolvedValueOnce(jsonResponse({ error: relayError }, 403));
      vi.stubGlobal('fetch', fetchMock);

      const result = await guestService.syncFromGoogleForm();

      expect(result).toMatchObject({
        insertedCount: 1,
        imageFetchedCount: 1,
        imageStoredCount: 0,
        imageFailedCount: 1,
      });
      const guest = await GuestVisit.findOne({ guestName: 'Budi Santoso' })
        .select('images imageStatus imageErrorCode')
        .lean();
      expect(guest.imageStatus).toBe('failed');
      expect(guest.imageErrorCode).toBe(expectedImageErrorCode);
      expect(guest.images).toHaveLength(0);
    },
  );

  it('installs an image on an existing duplicate guest without changing its fingerprint', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(guestPayload()))
      .mockResolvedValueOnce(
        jsonResponse(guestPayload(legacyImageState(IMAGE_FILE_ID))),
      )
      .mockResolvedValueOnce(imageRelayResponse());
    vi.stubGlobal('fetch', fetchMock);

    const firstResult = await guestService.syncFromGoogleForm();
    const firstGuest = await GuestVisit.findOne({ guestName: 'Budi Santoso' }).lean();
    expect(firstResult.insertedCount).toBe(1);
    expect(firstGuest.imageStatus).toBe('none');

    const secondResult = await guestService.syncFromGoogleForm();
    const secondGuest = await GuestVisit.findOne({ guestName: 'Budi Santoso' }).lean();
    expect(secondResult).toMatchObject({
      insertedCount: 0,
      duplicateCount: 1,
      imageStoredCount: 1,
    });
    expect(secondGuest.syncFingerprint).toBe(firstGuest.syncFingerprint);
    expect(secondGuest.imageStatus).toBe('available');
    expect(await GuestVisit.countDocuments({})).toBe(1);
  });

  it('does not return a false success when the image metadata database write fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(guestPayload(legacyImageState(IMAGE_FILE_ID))),
      )
      .mockResolvedValueOnce(imageRelayResponse());
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(GuestVisit, 'findOneAndUpdate').mockRejectedValueOnce(
      new Error('MongoDB is unavailable'),
    );

    await expect(guestService.syncFromGoogleForm()).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 503,
      code: 'DEPENDENCY_UNAVAILABLE',
    });

    expect(await GuestVisit.countDocuments({})).toBe(1);
    const guest = await GuestVisit.findOne({ guestName: 'Budi Santoso' }).lean();
    expect(guest.imageStatus).toBe('none');
    expect(guest.images).toHaveLength(0);
    expect(storedGuestFiles()).toHaveLength(0);
  });

  it('mempertahankan salinan lokal lama saat penggantian gagal dan menghapusnya hanya setelah metadata baru tersimpan', async () => {
    const syncFingerprint = 'fingerprint-replacement-atomicity';
    const oldRelativePath = 'guests/old-image.png';
    const oldAbsolutePath = path.join(uploadRoot, 'guests', 'old-image.png');
    fs.mkdirSync(path.join(uploadRoot, 'guests'), { recursive: true });
    fs.writeFileSync(oldAbsolutePath, PNG_BYTES);

    await GuestVisit.create({
      syncFingerprint,
      guestName: 'Budi Replacement',
      phone: '081200000099',
      purpose: 'Rapat',
      imageStatus: 'available',
      images: [
        {
          path: oldRelativePath,
          filename: 'old-image.png',
          originalName: 'lama.png',
          mimeType: 'image/png',
          size: PNG_BYTES.length,
          uploadedAt: new Date(),
          sourceFileId: 'drive-file-old-123456789',
        },
      ],
    });

    vi.spyOn(guestService, 'fetchGuestImageFromGoogleForm').mockResolvedValue({
      buffer: PNG_BYTES,
      mimeType: 'image/png',
    });

    const record = {
      syncFingerprint,
      sourceImages: {
        status: 'available',
        errorCode: null,
        images: [
          {
            fileId: 'drive-file-new-123456789',
            name: 'pengganti.png',
            mimeType: 'image/png',
            size: PNG_BYTES.length,
          },
        ],
      },
    };
    const makeBudget = () => ({
      attempts: 0,
      deadlineAt: Date.now() + 30000,
      exhausted() {
        return false;
      },
      remainingMs() {
        return 30000;
      },
    });
    const makeCounts = () => ({
      imageFetchedCount: 0,
      imageStoredCount: 0,
      imageFailedCount: 0,
      imageSkippedCount: 0,
      imageDeferredCount: 0,
    });

    const metadataFailure = vi
      .spyOn(GuestVisit, 'findOneAndUpdate')
      .mockRejectedValueOnce(new Error('MongoDB is unavailable'));

    await expect(
      guestService.processGuestImageState(record, makeCounts(), makeBudget()),
    ).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 503,
      code: 'DEPENDENCY_UNAVAILABLE',
    });

    // Gagal: salinan lama utuh, file baru dibersihkan, guest belum berubah.
    expect(fs.existsSync(oldAbsolutePath)).toBe(true);
    const afterFailedReplacement = await GuestVisit.findOne({ syncFingerprint }).lean();
    expect(afterFailedReplacement.images[0].path).toBe(oldRelativePath);
    expect(storedGuestFiles()).toEqual(['old-image.png']);
    metadataFailure.mockRestore();

    const successCounts = makeCounts();
    await guestService.processGuestImageState(record, successCounts, makeBudget());

    expect(successCounts.imageStoredCount).toBe(1);
    // Berhasil: file lama dibersihkan, guest merujuk file baru.
    expect(fs.existsSync(oldAbsolutePath)).toBe(false);
    const afterSuccessfulReplacement = await GuestVisit.findOne({ syncFingerprint }).lean();
    expect(afterSuccessfulReplacement.images).toHaveLength(1);
    expect(afterSuccessfulReplacement.images[0].path).not.toBe(oldRelativePath);
    expect(
      fs.existsSync(
        path.join(uploadRoot, ...afterSuccessfulReplacement.images[0].path.split('/')),
      ),
    ).toBe(true);
  });

  it('passes only the remaining overall image budget to a relay attempt', async () => {
    const syncFingerprint = 'fingerprint-with-remaining-budget';
    await GuestVisit.create({
      syncFingerprint,
      guestName: 'Budi Santoso',
      phone: '08123456789',
      purpose: 'Rapat',
      imageStatus: 'none',
    });

    let observedTimeoutMs = null;
    vi.spyOn(guestService, 'fetchGuestImageFromGoogleForm').mockImplementation(
      async (_fileId, timeoutMs) => {
        observedTimeoutMs = timeoutMs;
        return { buffer: PNG_BYTES, mimeType: 'image/png' };
      },
    );

    const remainingBudgetMs = 17;
    const budget = {
      attempts: 0,
      deadlineAt: Date.now() + 30000,
      exhausted() {
        return this.attempts >= 50;
      },
      remainingMs() {
        return remainingBudgetMs;
      },
    };
    const counts = {
      imageFetchedCount: 0,
      imageStoredCount: 0,
      imageFailedCount: 0,
      imageSkippedCount: 0,
      imageDeferredCount: 0,
    };

    await guestService.processGuestImageState(
      {
        syncFingerprint,
        sourceImages: {
          status: 'available',
          errorCode: null,
          images: [
            {
              fileId: IMAGE_FILE_ID,
              name: 'dokumentasi.png',
              mimeType: 'image/png',
              size: PNG_BYTES.length,
            },
          ],
        },
      },
      counts,
      budget,
    );

    expect(observedTimeoutMs).toBeGreaterThan(0);
    expect(observedTimeoutMs).toBeLessThanOrEqual(remainingBudgetMs);
    expect(counts.imageStoredCount).toBe(1);
  });

  it('defers the 51st image after the aggregate 50-attempt budget is exhausted', async () => {
    const records = Array.from({ length: 51 }, (_value, index) => ({
      syncFingerprint: `budget-fingerprint-${index}`,
      sourceImages: {
        status: 'available',
        errorCode: null,
        images: [
          {
            fileId: `${IMAGE_FILE_ID}-${index}`,
            name: 'dokumentasi.png',
            mimeType: 'image/png',
            size: PNG_BYTES.length,
          },
        ],
      },
    }));
    await GuestVisit.create(
      records.map((record, index) => ({
        syncFingerprint: record.syncFingerprint,
        guestName: `Tamu ${index}`,
        phone: `0812345678${String(index).padStart(2, '0')}`,
        purpose: 'Rapat',
        imageStatus: 'none',
      })),
    );

    const fetchImageSpy = vi
      .spyOn(guestService, 'fetchGuestImageFromGoogleForm')
      .mockResolvedValue({ buffer: PNG_BYTES, mimeType: 'image/png' });

    const counts = await guestService.processGuestImages(records);

    expect(fetchImageSpy).toHaveBeenCalledTimes(50);
    expect(counts).toMatchObject({
      imageFetchedCount: 50,
      imageStoredCount: 50,
      imageFailedCount: 0,
      imageDeferredCount: 1,
    });
    const deferredGuest = await GuestVisit.findOne({
      syncFingerprint: 'budget-fingerprint-50',
    })
      .select('imageStatus imageErrorCode')
      .lean();
    expect(deferredGuest).toMatchObject({
      imageStatus: 'failed',
      imageErrorCode: 'IMAGE_SYNC_DEFERRED',
    });
  });

  it('defers a relay timeout that consumes the remaining image window', async () => {
    const syncFingerprint = 'fingerprint-with-deferred-timeout';
    await GuestVisit.create({
      syncFingerprint,
      guestName: 'Budi Santoso',
      phone: '08123456789',
      purpose: 'Rapat',
      imageStatus: 'none',
    });

    let remainingBudgetMs = 25;
    vi.spyOn(guestService, 'fetchGuestImageFromGoogleForm').mockImplementation(
      async () => {
        remainingBudgetMs = 0;
        throw new AppError(
          'Relay foto Google Apps Script tidak merespons.',
          504,
          null,
          'IMAGE_RELAY_TIMEOUT',
        );
      },
    );

    const budget = {
      attempts: 0,
      deadlineAt: Date.now() + 30000,
      exhausted() {
        return false;
      },
      remainingMs() {
        return remainingBudgetMs;
      },
    };
    const counts = {
      imageFetchedCount: 0,
      imageStoredCount: 0,
      imageFailedCount: 0,
      imageSkippedCount: 0,
      imageDeferredCount: 0,
    };

    await guestService.processGuestImageState(
      {
        syncFingerprint,
        sourceImages: {
          status: 'available',
          errorCode: null,
          images: [
            {
              fileId: IMAGE_FILE_ID,
              name: 'dokumentasi.png',
              mimeType: 'image/png',
              size: PNG_BYTES.length,
            },
          ],
        },
      },
      counts,
      budget,
    );

    expect(counts.imageDeferredCount).toBe(1);
    expect(counts.imageFailedCount).toBe(0);
    const guest = await GuestVisit.findOne({ syncFingerprint })
      .select('imageStatus imageErrorCode')
      .lean();
    expect(guest).toMatchObject({
      imageStatus: 'failed',
      imageErrorCode: 'IMAGE_SYNC_DEFERRED',
    });
  });

  it('aborts a relay request at the supplied remaining-budget timeout', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn(
        (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener(
              'abort',
              () => reject(new DOMException('Aborted', 'AbortError')),
              { once: true },
            );
          }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const relayPromise = guestService.fetchGuestImageFromGoogleForm(
        IMAGE_FILE_ID,
        25,
      );
      const rejection = expect(relayPromise).rejects.toMatchObject({
        name: 'AppError',
        statusCode: 504,
        code: 'IMAGE_RELAY_TIMEOUT',
      });

      await vi.advanceTimersByTimeAsync(25);
      await rejection;
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips photos already stored for a guest on a later sync', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(guestPayload(legacyImageState(IMAGE_FILE_ID))))
      .mockResolvedValueOnce(imageRelayResponse())
      .mockResolvedValueOnce(jsonResponse(guestPayload(legacyImageState(IMAGE_FILE_ID))));
    vi.stubGlobal('fetch', fetchMock);

    await guestService.syncFromGoogleForm();
    const secondResult = await guestService.syncFromGoogleForm();

    expect(secondResult).toMatchObject({
      duplicateCount: 1,
      imageFetchedCount: 0,
      imageStoredCount: 0,
      imageSkippedCount: 1,
    });
    // Hanya satu panggilan relay (sinkronisasi pertama); yang kedua skip.
    const relayCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('action=image'),
    );
    expect(relayCalls).toHaveLength(1);
  });

  it('removes a stored photo the source no longer references', async () => {
    const syncFingerprint = 'fingerprint-photo-removed';
    await GuestVisit.create({
      syncFingerprint,
      guestName: 'Budi Removal',
      phone: '081200000098',
      purpose: 'Rapat',
      imageStatus: 'available',
      images: [
        {
          path: 'guests/removed-image.png',
          filename: 'removed-image.png',
          originalName: 'lama.png',
          mimeType: 'image/png',
          size: PNG_BYTES.length,
          uploadedAt: new Date(),
          sourceFileId: 'drive-file-removed-1234567',
        },
      ],
    });
    fs.mkdirSync(path.join(uploadRoot, 'guests'), { recursive: true });
    fs.writeFileSync(
      path.join(uploadRoot, 'guests', 'removed-image.png'),
      PNG_BYTES,
    );

    // Sumber tidak membawa kontrak foto lagi (status none) -> bersihkan.
    const counts = {
      imageFetchedCount: 0,
      imageStoredCount: 0,
      imageFailedCount: 0,
      imageSkippedCount: 0,
      imageDeferredCount: 0,
    };
    await guestService.processGuestImageState(
      {
        syncFingerprint,
        sourceImages: { status: 'none', errorCode: null, images: [] },
      },
      counts,
      {
        attempts: 0,
        deadlineAt: Date.now() + 30000,
        exhausted: () => false,
        remainingMs: () => 30000,
      },
    );

    const guest = await GuestVisit.findOne({ syncFingerprint }).lean();
    expect(guest.imageStatus).toBe('none');
    expect(guest.images).toHaveLength(0);
    expect(storedGuestFiles()).toHaveLength(0);
  });

  it('requires an authenticated administrator session to retrieve a guest image', async () => {
    await createTestUser({ role: 'admin' });
    const session = await loginTestUser(app);
    const guest = await GuestVisit.create({
      syncFingerprint: 'fingerprint-without-image',
      guestName: 'Tanpa Foto',
      phone: '08123456789',
      purpose: 'Kunjungan',
    });

    const unauthenticated = await request(app).get(
      `/api/v1/guests/${guest._id.toString()}/image/0`,
    );
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.body.error.code).toBe('UNAUTHENTICATED');

    const missingImage = await authenticatedRequest(app, session).get(
      `/api/v1/guests/${guest._id.toString()}/image/0`,
    );
    expect(missingImage.status).toBe(404);
    expect(missingImage.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });
});