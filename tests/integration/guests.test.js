const config = require('../../backend/src/config');
const GuestVisit = require('../../backend/src/modules/guests/guestModel');
const guestService = require('../../backend/src/modules/guests/guestService');
const app = require('../../backend/src/app');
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
const LIST_TOKEN =
  'test-google-form-list-token-with-at-least-thirty-two-characters';
const LIST_REQUEST_URL = `${INITIAL_GOOGLE_FORM_URL}?token=${LIST_TOKEN}`;
const OFFICIAL_REDIRECT_URL =
  'https://script.googleusercontent.com/macros/echo?user_content_key=valid-token&lib=library-token';

function redirectResponse(location) {
  return new Response(null, {
    status: 302,
    headers: { Location: location },
  });
}

function guestPayload() {
  return [
    {
      Timestamp: '2026-11-26T10:30:00+07:00',
      'ID Tamu': 'form-response-id-001',
      'Nama Tamu': 'Budi Santoso',
      'Nama Petugas': 'Petugas ULP',
      'No HP': '08123456789',
      Keperluan: 'Rapat',
      'ID Pelanggan': 'CUST-001',
    },
  ];
}

function jsonResponse(payload = guestPayload(), status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeAll(async () => {
  await connectTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await closeTestDatabase();
});

describe('Google Forms guest synchronization', () => {
  it('uses a versioned, byte-length-delimited fingerprint over canonical source fields', () => {
    // SHA-256 of "v2|10:2026-11-26|8:évelyne|11:08123456789".
    // The name length is 8 bytes, not 7 JavaScript characters.
    const fingerprint = guestService.generateFingerprint(
      '2026-11-26',
      'évelyne',
      '08123456789'
    );

    expect(fingerprint).toBe(
      '73037804a73088b1565ed8cdf1da9940524b8bd6349bd0e468a77ce687941a9a'
    );
    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/);

    const equivalentFingerprint = guestService.generateFingerprint(
      ' 2026-11-26 ',
      '  Évelyne  ',
      '+0812-3456-789'
    );
    expect(equivalentFingerprint).toBe(fingerprint);

    expect(
      guestService.generateFingerprint('2026-11-27', 'évelyne', '08123456789')
    ).not.toBe(fingerprint);
    expect(
      guestService.generateFingerprint('2026-11-26', 'évelynea', '08123456789')
    ).not.toBe(fingerprint);
    expect(
      guestService.generateFingerprint('2026-11-26', 'évelyne', '08123456788')
    ).not.toBe(fingerprint);
  });

  it('does not collide when canonical fields have ambiguous concatenation boundaries', () => {
    const firstFields = ['2026-11-26T10:00|00', '00', '0812'];
    const secondFields = ['2026-11-26T10:00', '00|00', '0812'];

    // A separator-only encoding is ambiguous: both field tuples produce this
    // same text even though their boundaries differ.
    expect(firstFields.join('|')).toBe(secondFields.join('|'));

    const firstFingerprint = guestService.generateFingerprint(...firstFields);
    const secondFingerprint = guestService.generateFingerprint(...secondFields);
    expect(firstFingerprint).not.toBe(secondFingerprint);
  });

  it('retains parsed, raw, and synchronization provenance with the canonical source', async () => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = 'https://script.google.com/macros/s/test/exec';

    const payload = [
      {
        Timestamp: '2026-11-26T10:30:00+07:00',
        'Nama Tamu': 'Budi Santoso',
        'Nama Petugas': 'Petugas ULP',
        'No HP': '08123456789',
        Keperluan: 'Rapat',
        'ID Pelanggan': 'CUST-001',
      },
      {
        Timestamp: 'not-a-real-timestamp',
        'Nama Tamu': 'Siti Aminah',
        'No HP': '08129876543',
        Keperluan: 'Pengujian',
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    const syncStartedAt = Date.now();
    try {
      const result = await guestService.syncFromGoogleForm();
      const syncCompletedAt = Date.now();

      expect(result).toMatchObject({
        totalFetched: 2,
        insertedCount: 2,
        duplicateCount: 0,
        rejectedCount: 0,
      });

      const guests = await GuestVisit.find({}).sort({ guestName: 1 }).lean();
      expect(guests).toHaveLength(2);

      const [budi, siti] = guests;
      expect(budi.timestamp).toBeInstanceOf(Date);
      expect(budi.timestamp.toISOString()).toBe('2026-11-26T03:30:00.000Z');
      expect(budi.timestampRaw).toBe('2026-11-26T10:30:00+07:00');
      expect(budi.syncedAt).toBeInstanceOf(Date);
      expect(budi.syncedAt.getTime()).toBeGreaterThanOrEqual(syncStartedAt);
      expect(budi.syncedAt.getTime()).toBeLessThanOrEqual(syncCompletedAt);
      expect(budi.source).toBe('google_form');
      expect(budi.officerName).toBe('Petugas ULP');
      expect(budi.syncFingerprint).toBe(
        guestService.generateFingerprint(
          '2026-11-26T10:30:00+07:00',
          'Budi Santoso',
          '08123456789'
        )
      );

      expect(siti.timestamp).toBeNull();
      expect(siti.timestampRaw).toBe('not-a-real-timestamp');
      expect(siti.syncedAt).toBeInstanceOf(Date);
      expect(siti.syncedAt.getTime()).toBeGreaterThanOrEqual(syncStartedAt);
      expect(siti.syncedAt.getTime()).toBeLessThanOrEqual(syncCompletedAt);
      expect(siti.source).toBe('google_form');
      expect(siti.officerName).toBeNull();
    } finally {
      config.googleFormUrl = originalUrl;
      vi.unstubAllGlobals();
    }
  });

  it('updates the officer name on an existing guest without creating a duplicate', async () => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = 'https://script.google.com/macros/s/test/exec';

    const timestampRaw = '2026-11-26T10:30:00+07:00';
    const fingerprint = guestService.generateFingerprint(
      timestampRaw,
      'Budi Santoso',
      '08123456789',
    );
    await GuestVisit.create({
      syncFingerprint: fingerprint,
      timestamp: new Date('2026-11-26T03:30:00.000Z'),
      timestampRaw,
      guestName: 'Budi Santoso',
      officerName: null,
      phone: '08123456789',
      purpose: 'Rapat',
      source: 'google_form',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify([
            {
              Timestamp: timestampRaw,
              'ID Tamu': 'form-response-id-001',
              'Nama Tamu': 'Budi Santoso',
              'Nama Petugas': 'Petugas Pengganti',
              'No HP': '08123456789',
              Keperluan: 'Rapat',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    try {
      const result = await guestService.syncFromGoogleForm();
      expect(result).toMatchObject({ insertedCount: 0, duplicateCount: 1 });

      const guest = await GuestVisit.findOne({ syncFingerprint: fingerprint }).lean();
      expect(guest.officerName).toBe('Petugas Pengganti');
      expect(await GuestVisit.countDocuments({})).toBe(1);
    } finally {
      config.googleFormUrl = originalUrl;
      vi.unstubAllGlobals();
    }
  });

  it('follows the official Google redirect and writes the canonical guest response', async () => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirectResponse(OFFICIAL_REDIRECT_URL))
      .mockResolvedValueOnce(jsonResponse());
    vi.stubGlobal('fetch', fetchMock);

    try {
      const result = await guestService.syncFromGoogleForm();

      expect(result).toMatchObject({
        totalFetched: 1,
        insertedCount: 1,
        rejectedCount: 0,
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
        LIST_REQUEST_URL,
        OFFICIAL_REDIRECT_URL,
      ]);
      expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
      expect(await GuestVisit.countDocuments({})).toBe(1);
      const guest = await GuestVisit.findOne({ guestName: 'Budi Santoso' }).lean();
      expect(guest.sourceRecordId).toBe('form-response-id-001');
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it('accepts an approved script.google.com redirect to the canonical exec path', async () => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;
    const approvedRedirect =
      'https://script.google.com/macros/s/second-deployment/exec';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirectResponse(approvedRedirect))
      .mockResolvedValueOnce(jsonResponse());
    vi.stubGlobal('fetch', fetchMock);

    try {
      const result = await guestService.syncFromGoogleForm();

      expect(result.insertedCount).toBe(1);
      expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
        LIST_REQUEST_URL,
        approvedRedirect,
      ]);
      expect(await GuestVisit.countDocuments({})).toBe(1);
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it('accepts the official echo redirect with one trailing slash', async () => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;
    const trailingSlashRedirect =
      'https://script.googleusercontent.com/macros/echo/?user_content_key=valid-token';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirectResponse(trailingSlashRedirect))
      .mockResolvedValueOnce(jsonResponse());
    vi.stubGlobal('fetch', fetchMock);

    try {
      const result = await guestService.syncFromGoogleForm();

      expect(result.insertedCount).toBe(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(await GuestVisit.countDocuments({})).toBe(1);
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it('rejects a valid redirect followed by a non-array final payload', async () => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirectResponse(OFFICIAL_REDIRECT_URL))
      .mockResolvedValueOnce(jsonResponse({ error: 'debug-object' }));
    vi.stubGlobal('fetch', fetchMock);

    try {
      await expect(guestService.syncFromGoogleForm()).rejects.toMatchObject({
        name: 'AppError',
        statusCode: 502,
        code: 'UPSTREAM_INVALID_RESPONSE',
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(await GuestVisit.countDocuments({})).toBe(0);
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it('fails closed before the upstream request when the list token is absent', async () => {
    const originalUrl = config.googleFormUrl;
    const originalToken = config.googleFormListToken;
    config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;
    config.googleFormListToken = '';

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    try {
      await expect(guestService.syncFromGoogleForm()).rejects.toMatchObject({
        name: 'AppError',
        statusCode: 503,
        code: 'GOOGLE_FORM_LIST_TOKEN_NOT_CONFIGURED',
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await GuestVisit.countDocuments({})).toBe(0);
    } finally {
      config.googleFormUrl = originalUrl;
      config.googleFormListToken = originalToken;
    }
  });

  it.each([401, 403])(
    'fails closed when the upstream rejects the configured list token with HTTP %s',
    async (status) => {
      const originalUrl = config.googleFormUrl;
      config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;

      const fetchMock = vi
        .fn()
        .mockResolvedValue(jsonResponse({ error: 'UNAUTHORIZED' }, status));
      vi.stubGlobal('fetch', fetchMock);

      try {
        await expect(guestService.syncFromGoogleForm()).rejects.toMatchObject({
          name: 'AppError',
          statusCode: 502,
          code: 'UPSTREAM_AUTH_FAILED',
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(await GuestVisit.countDocuments({})).toBe(0);
      } finally {
        config.googleFormUrl = originalUrl;
      }
    },
  );

  it('maps an unconfigured upstream list token to a stable dependency error', async () => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;

    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: 'LIST_AUTH_NOT_CONFIGURED' }));
    vi.stubGlobal('fetch', fetchMock);

    try {
      await expect(guestService.syncFromGoogleForm()).rejects.toMatchObject({
        name: 'AppError',
        statusCode: 503,
        code: 'UPSTREAM_AUTH_NOT_CONFIGURED',
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(await GuestVisit.countDocuments({})).toBe(0);
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it('maps a MongoDB write failure to dependency-unavailable instead of a false success', async () => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;

    const fetchMock = vi.fn(async () => jsonResponse());
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(GuestVisit, 'bulkWrite').mockRejectedValueOnce(
      new Error('MongoDB is unavailable'),
    );

    try {
      await expect(guestService.syncFromGoogleForm()).rejects.toMatchObject({
        name: 'AppError',
        statusCode: 503,
        code: 'DEPENDENCY_UNAVAILABLE',
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(await GuestVisit.countDocuments({})).toBe(0);
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it('retries a MongoDB duplicate-key write and completes the synchronization', async () => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;
    const duplicateKeyError = Object.assign(
      new Error('E11000 duplicate key'),
      { code: 11000 },
    );
    const originalBulkWrite = GuestVisit.bulkWrite.bind(GuestVisit);
    const bulkWriteSpy = vi
      .spyOn(GuestVisit, 'bulkWrite')
      .mockRejectedValueOnce(duplicateKeyError)
      .mockImplementationOnce(originalBulkWrite);

    const fetchMock = vi.fn(async () => jsonResponse());
    vi.stubGlobal('fetch', fetchMock);

    try {
      const result = await guestService.syncFromGoogleForm();

      expect(result).toMatchObject({
        totalFetched: 1,
        insertedCount: 1,
        rejectedCount: 0,
      });
      expect(bulkWriteSpy).toHaveBeenCalledTimes(2);
      expect(await GuestVisit.countDocuments({})).toBe(1);
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it('allows exactly two consecutive official redirects', async () => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;

    const firstRedirect =
      'https://script.googleusercontent.com/macros/echo?user_content_key=first-token';
    const secondRedirect =
      'https://script.googleusercontent.com/macros/echo?user_content_key=second-token';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirectResponse(firstRedirect))
      .mockResolvedValueOnce(redirectResponse(secondRedirect))
      .mockResolvedValueOnce(jsonResponse());
    vi.stubGlobal('fetch', fetchMock);

    try {
      const result = await guestService.syncFromGoogleForm();

      expect(result.insertedCount).toBe(1);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
        LIST_REQUEST_URL,
        firstRedirect,
        secondRedirect,
      ]);
      expect(await GuestVisit.countDocuments({})).toBe(1);
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it.each([
    [
      'plain attacker host',
      'https://attacker.example/macros/echo?user_content_key=token',
    ],
    [
      'lookalike host',
      'https://script.googleusercontent.com.attacker.example/macros/echo?user_content_key=token',
    ],
    [
      'query on the approved script host',
      'https://script.google.com/macros/s/second-deployment/exec?token=unexpected',
    ],
    [
      'invalid path',
      'https://script.googleusercontent.com/macros/not-echo?user_content_key=token',
    ],
    [
      'dot-segment path',
      'https://script.googleusercontent.com/macros/echo/../echo?user_content_key=token',
    ],
    [
      'missing user_content_key',
      'https://script.googleusercontent.com/macros/echo',
    ],
    [
      'empty user_content_key',
      'https://script.googleusercontent.com/macros/echo?user_content_key=',
    ],
    [
      'additional query parameter',
      'https://script.googleusercontent.com/macros/echo?user_content_key=token&next=attacker',
    ],
    [
      'duplicate user_content_key',
      'https://script.googleusercontent.com/macros/echo?user_content_key=one&user_content_key=two',
    ],
    [
      'malformed query encoding',
      'https://script.googleusercontent.com/macros/echo?user_content_key=%ZZ',
    ],
    [
      'non-HTTPS scheme',
      'http://script.googleusercontent.com/macros/echo?user_content_key=token',
    ],
    [
      'non-standard port',
      'https://script.googleusercontent.com:444/macros/echo?user_content_key=token',
    ],
    [
      'embedded credentials',
      'https://user@script.googleusercontent.com/macros/echo?user_content_key=token',
    ],
  ])('rejects a redirect with an illegal %s without writing', async (_label, location) => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;

    const fetchMock = vi.fn(async () => redirectResponse(location));
    vi.stubGlobal('fetch', fetchMock);

    try {
      await expect(guestService.syncFromGoogleForm()).rejects.toMatchObject({
        name: 'AppError',
        statusCode: 502,
        code: 'UPSTREAM_INVALID_RESPONSE',
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(await GuestVisit.countDocuments({})).toBe(0);
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it('rejects a third redirect without writing', async () => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = INITIAL_GOOGLE_FORM_URL;

    const fetchMock = vi.fn(async () => redirectResponse(OFFICIAL_REDIRECT_URL));
    vi.stubGlobal('fetch', fetchMock);

    try {
      await expect(guestService.syncFromGoogleForm()).rejects.toMatchObject({
        name: 'AppError',
        statusCode: 502,
        code: 'UPSTREAM_INVALID_RESPONSE',
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(await GuestVisit.countDocuments({})).toBe(0);
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it.each([
    ['non-HTTPS scheme', 'http://script.google.com/macros/s/test/exec'],
    [
      'lookalike host',
      'https://script.google.com.attacker.example/macros/s/test/exec',
    ],
    [
      'redirect host',
      'https://script.googleusercontent.com/macros/echo?user_content_key=token',
    ],
    ['invalid path', 'https://script.google.com/macros/s/test/view'],
    [
      'query string',
      'https://script.google.com/macros/s/test/exec?user_content_key=token',
    ],
    [
      'non-standard port',
      'https://script.google.com:444/macros/s/test/exec',
    ],
  ])('rejects an initial URL with an illegal %s without fetching or writing', async (
    _label,
    initialUrl
  ) => {
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = initialUrl;

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    try {
      await expect(guestService.syncFromGoogleForm()).rejects.toMatchObject({
        name: 'AppError',
        statusCode: 503,
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await GuestVisit.countDocuments({})).toBe(0);
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it('returns and searches the officer name in the guest list', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    await GuestVisit.create({
      syncFingerprint: 'b'.repeat(64),
      timestamp: new Date('2026-12-17T03:00:00.000Z'),
      timestampRaw: '17 December 2026 10:00 WIB',
      guestName: 'Tamu Petugas',
      officerName: 'Petugas Pencatatan',
      phone: '08129876543',
      purpose: 'Kunjungan officer',
      source: 'google_form',
    });

    const list = await authenticatedRequest(app, session).get(
      '/api/v1/guests?q=Pencatatan',
    );
    expect(list.status).toBe(200);
    expect(list.body.meta).toMatchObject({ total: 1, totalPages: 1 });
    expect(list.body.data[0]).toMatchObject({
      guestName: 'Tamu Petugas',
      officerName: 'Petugas Pencatatan',
    });
  });

  it('fails closed when the server has no configured endpoint', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = '';

    try {
      const response = await authenticatedRequest(app, session)
        .post('/api/v1/guests/sync')
        .send({ customUrl: 'https://attacker.example/guest-data' });

      expect(response.status).toBe(503);
      expect(response.body.error.message).toContain('belum dikonfigurasi');
      expect(await GuestVisit.countDocuments({})).toBe(0);

      const list = await authenticatedRequest(app, session).get('/api/v1/guests');
      expect(list.status).toBe(200);
      expect(list.body.data).toEqual([]);
      expect(list.body.meta).toMatchObject({
        page: 1,
        pageSize: 20,
        total: 0,
        totalPages: 0,
      });
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });

  it('rejects a configured endpoint outside the server allowlist', async () => {
    await createTestUser();
    const session = await loginTestUser(app);
    const originalUrl = config.googleFormUrl;
    config.googleFormUrl = 'https://attacker.example/exec';

    try {
      const response = await authenticatedRequest(app, session).post('/api/v1/guests/sync');
      expect(response.status).toBe(503);
      expect(await GuestVisit.countDocuments({})).toBe(0);
    } finally {
      config.googleFormUrl = originalUrl;
    }
  });
});
