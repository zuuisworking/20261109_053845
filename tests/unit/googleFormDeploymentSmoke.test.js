const {
  validateInitialUrl,
  validateRedirectUrl,
  verifyDeployment,
} = require('../../scripts/verify-google-form-deployment');

const LIST_TOKEN = 'google-form-list-token-0123456789-abcdefghijklmnop';
const RELAY_TOKEN = 'google-form-relay-token-0123456789-abcdefghijklmnop';
const APP_URL = 'https://script.google.com/macros/s/test-deployment/exec';

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Google Apps Script deployment smoke verification', () => {
  it('accepts only the canonical stable initial URL', () => {
    expect(validateInitialUrl(APP_URL).toString()).toBe(APP_URL);
    expect(() =>
      validateInitialUrl('https://script.googleusercontent.com/macros/echo?user_content_key=x'),
    ).toThrow(/not an approved stable Apps Script URL/i);
    expect(() =>
      validateInitialUrl('https://script.google.com/macros/s/test/exec?extra=value'),
    ).toThrow(/not an approved stable Apps Script URL/i);
  });

  it('accepts the official echo path with one trailing slash', () => {
    expect(
      validateRedirectUrl(
        'https://script.googleusercontent.com/macros/echo/?user_content_key=valid',
        APP_URL,
      ).toString(),
    ).toBe(
      'https://script.googleusercontent.com/macros/echo/?user_content_key=valid',
    );
  });

  it('rejects a query on an approved script.google.com redirect', () => {
    expect(() =>
      validateRedirectUrl(
        'https://script.google.com/macros/s/second/exec?token=unexpected',
        APP_URL,
      ),
    ).toThrow(/unapproved script.google.com path/i);
  });

  it('verifies authentication on both protected branches without returning payload data', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'UNAUTHORIZED' }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ error: 'UNAUTHORIZED' }))
      .mockResolvedValueOnce(jsonResponse({ error: 'INVALID_FILE_ID' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      verifyDeployment({
        url: APP_URL,
        listToken: LIST_TOKEN,
        relayToken: RELAY_TOKEN,
      }),
    ).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const unauthorizedRelayUrl = new URL(String(fetchMock.mock.calls[2][0]));
    expect(unauthorizedRelayUrl.searchParams.get('action')).toBe('image');
    expect(unauthorizedRelayUrl.searchParams.get('token')).toBe('wrong-token');
    const relayUrl = new URL(String(fetchMock.mock.calls[3][0]));
    expect(relayUrl.searchParams.get('action')).toBe('image');
    expect(relayUrl.searchParams.get('token')).toBe(RELAY_TOKEN);
  });

  it('rejects an older deployment whose list branch ignores authentication', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse([{ 'Nama Tamu': 'SITI AMINAH' }])),
    );

    await expect(
      verifyDeployment({
        url: APP_URL,
        listToken: LIST_TOKEN,
      }),
    ).rejects.toThrow(/did not reject an unauthenticated request/i);
  });

  it('fails when the protected list branch rejects the canonical token', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'UNAUTHORIZED' }))
      .mockResolvedValueOnce(jsonResponse({ error: 'UNAUTHORIZED' }, 403));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      verifyDeployment({
        url: APP_URL,
        listToken: LIST_TOKEN,
      }),
    ).rejects.toThrow(/protected guest-list branch returned HTTP 403/i);
  });

  it('fails when the protected relay branch rejects the canonical token', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'UNAUTHORIZED' }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ error: 'UNAUTHORIZED' }))
      .mockResolvedValueOnce(jsonResponse({ error: 'UNAUTHORIZED' }, 403));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      verifyDeployment({
        url: APP_URL,
        listToken: LIST_TOKEN,
        relayToken: RELAY_TOKEN,
      }),
    ).rejects.toThrow(/relay rejected the canonical token/i);
  });

  it('requires the disabled relay branch to match the canonical release state', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'UNAUTHORIZED' }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ error: 'IMAGE_RELAY_NOT_CONFIGURED' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      verifyDeployment({
        url: APP_URL,
        listToken: LIST_TOKEN,
      }),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
