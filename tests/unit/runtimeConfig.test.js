const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const STRONG_LIST_TOKEN =
  'google-form-list-token-0123456789-abcdefghijklmnop';

function loadRuntimeConfig(overrides = {}) {
  const environment = {
    ...process.env,
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-session-secret-that-is-long-enough-for-tests',
  };

  delete environment.GOOGLE_FORM_LIST_TOKEN;
  delete environment.GOOGLE_FORM_LIST_TOKEN_FILE;
  delete environment.GOOGLE_FORM_IMAGE_RELAY_TOKEN;
  delete environment.GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE;
  delete environment.CLIENT_URL;
  delete environment.CLIENT_URLS;
  delete environment.MONGODB_URI;
  Object.assign(environment, overrides);

  // Run outside the repository so the child process cannot re-inject the
  // developer's .env file after this helper has removed the variables under
  // test. The config module itself is still loaded from the repository.
  const workingDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'sigap-runtime-config-'),
  );
  try {
    const configPath = path.join(REPO_ROOT, 'backend', 'src', 'config');
    return spawnSync(
      process.execPath,
      ['-e', `require(${JSON.stringify(configPath)})`],
      {
        cwd: workingDirectory,
        encoding: 'utf8',
        env: environment,
      },
    );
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

  it('requires the list token during production startup', () => {
    const result = loadRuntimeConfig({
      NODE_ENV: 'production',
      CLIENT_URL: 'https://app.example.test',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/sigap-test',
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /GOOGLE_FORM_LIST_TOKEN must be explicitly configured in production/,
    );
  });
});
