const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const STRONG_LIST_TOKEN =
  'google-form-list-token-0123456789-abcdefghijklmnop';
const DRIVE_FOLDER_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
const VALID_SERVICE_ACCOUNT_JSON = {
  type: 'service_account',
  project_id: 'sigap-test-project',
  client_email: 'sigap-drive@sigap-test-project.iam.gserviceaccount.com',
  private_key:
    '-----BEGIN PRIVATE KEY-----\nMIIBVAIBADANBgkqhkiG9w0BAQEFAASCAT4wggE6\n-----END PRIVATE KEY-----\n',
};

function encodeServiceAccountKey(value) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
}

function loadRuntimeConfig(overrides = {}, expression = null) {
  const environment = {
    ...process.env,
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-session-secret-that-is-long-enough-for-tests',
  };

  delete environment.GOOGLE_FORM_APPS_SCRIPT_URL;
  delete environment.GOOGLE_FORM_LIST_TOKEN;
  delete environment.GOOGLE_FORM_LIST_TOKEN_FILE;
  delete environment.GOOGLE_FORM_IMAGE_RELAY_TOKEN;
  delete environment.GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE;
  delete environment.CLIENT_URL;
  delete environment.CLIENT_URLS;
  delete environment.MONGODB_URI;
  delete environment.IMAGE_STORAGE;
  delete environment.GOOGLE_DRIVE_FOLDER_ID;
  delete environment.GOOGLE_DRIVE_AUTH;
  delete environment.GOOGLE_SERVICE_ACCOUNT_KEY_B64;
  delete environment.GOOGLE_SERVICE_ACCOUNT_KEY_B64_FILE;
  delete environment.GOOGLE_OAUTH_CLIENT_ID;
  delete environment.GOOGLE_OAUTH_CLIENT_SECRET;
  delete environment.GOOGLE_OAUTH_CLIENT_SECRET_FILE;
  delete environment.GOOGLE_OAUTH_REFRESH_TOKEN;
  delete environment.GOOGLE_OAUTH_REFRESH_TOKEN_FILE;
  Object.assign(environment, overrides);

  // Run outside the repository so the child process cannot re-inject the
  // developer's .env file after this helper has removed the variables under
  // test. The config module itself is still loaded from the repository.
  const workingDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'sigap-runtime-config-'),
  );
  try {
    const configPath = path.join(REPO_ROOT, 'backend', 'src', 'config');
    const script = expression
      ? `const config = require(${JSON.stringify(configPath)}); console.log(JSON.stringify(${expression}));`
      : `require(${JSON.stringify(configPath)})`;
    return spawnSync(process.execPath, ['-e', script], {
      cwd: workingDirectory,
      encoding: 'utf8',
      env: environment,
    });
  } finally {
    fs.rmSync(workingDirectory, { recursive: true, force: true });
  }
}

function writeSecretFile(value) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sigap-runtime-secret-'));
  const filePath = path.join(directory, 'token');
  fs.writeFileSync(filePath, `${value}\n`, { mode: 0o600 });
  return filePath;
}

describe('Google Form runtime token configuration', () => {
  it('rejects a list token shorter than 32 characters', () => {
    const result = loadRuntimeConfig({
      GOOGLE_FORM_LIST_TOKEN: 'too-short',
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_FORM_LIST_TOKEN must contain at least 32 characters/,
    );
  });

  it('rejects a relay token shorter than 32 characters', () => {
    const result = loadRuntimeConfig({
      GOOGLE_FORM_LIST_TOKEN: STRONG_LIST_TOKEN,
      GOOGLE_FORM_IMAGE_RELAY_TOKEN: 'too-short',
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_FORM_IMAGE_RELAY_TOKEN must contain at least 32 characters/,
    );
  });

  it('rejects reuse of the list token for the photo relay', () => {
    const result = loadRuntimeConfig({
      GOOGLE_FORM_LIST_TOKEN: STRONG_LIST_TOKEN,
      GOOGLE_FORM_IMAGE_RELAY_TOKEN: STRONG_LIST_TOKEN,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_FORM_LIST_TOKEN and GOOGLE_FORM_IMAGE_RELAY_TOKEN must be different values/,
    );
  });

  it('loads the list and relay tokens from file-backed secrets', () => {
    const listTokenFile = writeSecretFile(STRONG_LIST_TOKEN);
    const relayToken = 'google-form-relay-token-0123456789-abcdefghijklmnop';
    const relayTokenFile = writeSecretFile(relayToken);

    const result = loadRuntimeConfig({
      GOOGLE_FORM_LIST_TOKEN_FILE: listTokenFile,
      GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE: relayTokenFile,
    });

    expect(result.status).toBe(0);
    expect(result.stderr).not.toMatch(/cannot both be configured|could not be read|must use the canonical/i);
  });

  it('rejects simultaneous inline and file-backed list tokens', () => {
    const listTokenFile = writeSecretFile(STRONG_LIST_TOKEN);

    const result = loadRuntimeConfig({
      GOOGLE_FORM_LIST_TOKEN: STRONG_LIST_TOKEN,
      GOOGLE_FORM_LIST_TOKEN_FILE: listTokenFile,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_FORM_LIST_TOKEN and GOOGLE_FORM_LIST_TOKEN_FILE cannot both be configured/,
    );
  });

  it('rejects simultaneous inline and file-backed relay tokens', () => {
    const relayToken = 'google-form-relay-token-0123456789-abcdefghijklmnop';
    const relayTokenFile = writeSecretFile(relayToken);

    const result = loadRuntimeConfig({
      GOOGLE_FORM_LIST_TOKEN: STRONG_LIST_TOKEN,
      GOOGLE_FORM_IMAGE_RELAY_TOKEN: relayToken,
      GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE: relayTokenFile,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_FORM_IMAGE_RELAY_TOKEN and GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE cannot both be configured/,
    );
  });

  it('rejects a non-canonical production file-backed list token path', () => {
    const listTokenFile = writeSecretFile(STRONG_LIST_TOKEN);

    const result = loadRuntimeConfig({
      NODE_ENV: 'production',
      CLIENT_URL: 'https://app.example.test',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/sigap-test',
      GOOGLE_FORM_LIST_TOKEN_FILE: listTokenFile,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_FORM_LIST_TOKEN_FILE must use the canonical \/run\/secrets\/<file-name> path in production/,
    );
  });

  it('allows production startup without a list token when Google Form sync is disabled', () => {
    const result = loadRuntimeConfig({
      NODE_ENV: 'production',
      CLIENT_URL: 'https://app.example.test',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/sigap-test',
    });

    expect(result.status).toBe(0);
  });

  it('requires the list token during production startup when Google Form sync is configured', () => {
    const result = loadRuntimeConfig({
      NODE_ENV: 'production',
      CLIENT_URL: 'https://app.example.test',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/sigap-test',
      GOOGLE_FORM_APPS_SCRIPT_URL:
        'https://script.google.com/macros/s/test-deployment/exec',
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_FORM_LIST_TOKEN must be explicitly configured in production when GOOGLE_FORM_APPS_SCRIPT_URL is set/,
    );
  });
});

describe('image storage runtime configuration', () => {
  it('defaults image storage to the local disk adapter', () => {
    const result = loadRuntimeConfig({}, 'config.imageStorage');

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout.trim())).toBe('local');
  });

  it('rejects an unsupported image storage adapter', () => {
    const result = loadRuntimeConfig({ IMAGE_STORAGE: 's3' });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/IMAGE_STORAGE must be either local or drive/);
  });

  it('requires a Drive folder id when the drive adapter is selected', () => {
    const result = loadRuntimeConfig({
      IMAGE_STORAGE: 'drive',
      GOOGLE_SERVICE_ACCOUNT_KEY_B64: encodeServiceAccountKey(
        VALID_SERVICE_ACCOUNT_JSON,
      ),
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_DRIVE_FOLDER_ID must be configured when IMAGE_STORAGE=drive/,
    );
  });

  it('rejects a Drive folder URL instead of a folder id', () => {
    const result = loadRuntimeConfig({
      IMAGE_STORAGE: 'drive',
      GOOGLE_DRIVE_FOLDER_ID:
        'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUv',
      GOOGLE_SERVICE_ACCOUNT_KEY_B64: encodeServiceAccountKey(
        VALID_SERVICE_ACCOUNT_JSON,
      ),
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_DRIVE_FOLDER_ID must be a valid Google Drive folder ID/,
    );
  });

  it('requires a service account key when the drive adapter is selected', () => {
    const result = loadRuntimeConfig({
      IMAGE_STORAGE: 'drive',
      GOOGLE_DRIVE_FOLDER_ID: DRIVE_FOLDER_ID,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_SERVICE_ACCOUNT_KEY_B64 must be configured when IMAGE_STORAGE=drive/,
    );
  });

  it('rejects a malformed service account key without echoing its value', () => {
    const malformedValue = 'not-a-valid-base64-key!!!';
    const result = loadRuntimeConfig({
      IMAGE_STORAGE: 'drive',
      GOOGLE_DRIVE_FOLDER_ID: DRIVE_FOLDER_ID,
      GOOGLE_SERVICE_ACCOUNT_KEY_B64: malformedValue,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_SERVICE_ACCOUNT_KEY_B64 must be a base64-encoded service account JSON key/,
    );
    expect(result.stderr).not.toContain(malformedValue);
  });

  it('rejects a service account JSON key missing required fields', () => {
    const incompleteKey = encodeServiceAccountKey({
      type: 'service_account',
      client_email: 'sigap-drive@example.iam.gserviceaccount.com',
    });
    const result = loadRuntimeConfig({
      IMAGE_STORAGE: 'drive',
      GOOGLE_DRIVE_FOLDER_ID: DRIVE_FOLDER_ID,
      GOOGLE_SERVICE_ACCOUNT_KEY_B64: incompleteKey,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /must contain a valid service account JSON key with client_email and private_key/,
    );
    expect(result.stderr).not.toContain(incompleteKey);
  });

  it('loads the Drive folder id and service account credentials', () => {
    const result = loadRuntimeConfig(
      {
        IMAGE_STORAGE: 'drive',
        GOOGLE_DRIVE_FOLDER_ID: DRIVE_FOLDER_ID,
        GOOGLE_SERVICE_ACCOUNT_KEY_B64: encodeServiceAccountKey(
          VALID_SERVICE_ACCOUNT_JSON,
        ),
      },
      `({
        imageStorage: config.imageStorage,
        folderId: config.googleDrive.folderId,
        authMode: config.googleDrive.authMode,
        clientEmail: config.googleDrive.serviceAccountKey.client_email,
        hasPrivateKey: Boolean(config.googleDrive.serviceAccountKey.private_key),
        hasOAuth: Boolean(config.googleDrive.oauth),
      })`,
    );

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout.trim())).toEqual({
      imageStorage: 'drive',
      folderId: DRIVE_FOLDER_ID,
      authMode: 'service_account',
      clientEmail: VALID_SERVICE_ACCOUNT_JSON.client_email,
      hasPrivateKey: true,
      hasOAuth: false,
    });
  });

  it('rejects an unsupported Drive auth mode', () => {
    const result = loadRuntimeConfig({
      IMAGE_STORAGE: 'drive',
      GOOGLE_DRIVE_FOLDER_ID: DRIVE_FOLDER_ID,
      GOOGLE_DRIVE_AUTH: 'api_key',
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_DRIVE_AUTH must be either service_account or oauth/,
    );
  });

  it('requires OAuth credentials when GOOGLE_DRIVE_AUTH=oauth', () => {
    const result = loadRuntimeConfig({
      IMAGE_STORAGE: 'drive',
      GOOGLE_DRIVE_FOLDER_ID: DRIVE_FOLDER_ID,
      GOOGLE_DRIVE_AUTH: 'oauth',
      GOOGLE_OAUTH_CLIENT_ID: 'sigap-client.apps.googleusercontent.com',
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REFRESH_TOKEN must be configured when GOOGLE_DRIVE_AUTH=oauth/,
    );
  });

  it('rejects malformed OAuth credentials without echoing secret values', () => {
    const clientSecret = 'short';
    const refreshToken = 'tiny';
    const result = loadRuntimeConfig({
      IMAGE_STORAGE: 'drive',
      GOOGLE_DRIVE_FOLDER_ID: DRIVE_FOLDER_ID,
      GOOGLE_DRIVE_AUTH: 'oauth',
      GOOGLE_OAUTH_CLIENT_ID: 'sigap-client.apps.googleusercontent.com',
      GOOGLE_OAUTH_CLIENT_SECRET: clientSecret,
      GOOGLE_OAUTH_REFRESH_TOKEN: refreshToken,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/GOOGLE_OAUTH_CLIENT_SECRET is invalid/);
    expect(result.stderr).not.toContain(clientSecret);
    expect(result.stderr).not.toContain(refreshToken);
  });

  it('loads OAuth Drive credentials without requiring a service account key', () => {
    const result = loadRuntimeConfig(
      {
        IMAGE_STORAGE: 'drive',
        GOOGLE_DRIVE_FOLDER_ID: DRIVE_FOLDER_ID,
        GOOGLE_DRIVE_AUTH: 'oauth',
        GOOGLE_OAUTH_CLIENT_ID:
          '1234567890-sigapclient.apps.googleusercontent.com',
        GOOGLE_OAUTH_CLIENT_SECRET: 'sigap-oauth-client-secret-value',
        GOOGLE_OAUTH_REFRESH_TOKEN: '1//sigap-refresh-token-value',
      },
      `({
        imageStorage: config.imageStorage,
        folderId: config.googleDrive.folderId,
        authMode: config.googleDrive.authMode,
        clientId: config.googleDrive.oauth.clientId,
        clientSecret: config.googleDrive.oauth.clientSecret,
        refreshToken: config.googleDrive.oauth.refreshToken,
        hasServiceAccount: Boolean(config.googleDrive.serviceAccountKey),
      })`,
    );

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout.trim())).toEqual({
      imageStorage: 'drive',
      folderId: DRIVE_FOLDER_ID,
      authMode: 'oauth',
      clientId: '1234567890-sigapclient.apps.googleusercontent.com',
      clientSecret: 'sigap-oauth-client-secret-value',
      refreshToken: '1//sigap-refresh-token-value',
      hasServiceAccount: false,
    });
  });
});
