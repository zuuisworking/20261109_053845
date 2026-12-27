const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { findBash, runScript, makeTempDir } = require('../helpers/bash');

const bash = findBash();
const describeIfBash = bash ? describe : describe.skip;

const LIST_TOKEN = 'google-form-list-token-0123456789-abcdefghijklmnop';
const RELAY_TOKEN = 'google-form-relay-token-0123456789-abcdefghijklmnop';
// This token is intentionally different from LIST_TOKEN while the SHA-256
// digests have the same aggregate character-code sum. It is a deterministic
// regression fixture for the former sum-based digest comparison.
const SAME_SUM_COLLISION_TOKEN =
  'wrong-host-token-2-abcdefghijklmnop';

function digest(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function characterCodeSum(value) {
  return [...value].reduce((sum, character) => sum + character.charCodeAt(0), 0);
}

function writeEnvFile(directory, values, name = '.env') {
  const filePath = path.join(directory, name);
  fs.writeFileSync(
    filePath,
    `${Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n')}\n`,
    { mode: 0o600 },
  );
  return filePath;
}

describeIfBash('Google Form deployment-host token binding', () => {
  it('accepts an inline list token that matches the canonical digest', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const envFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
    });

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        envFile,
        '--secrets-dir',
        directory,
        '--expected-list-sha256',
        digest(LIST_TOKEN),
      ],
      {},
    );

    expect(result.status).toBe(0);
    expect(result.output).toMatch(/match the canonical release values/i);
    expect(result.output).not.toContain(LIST_TOKEN);
  });

  it('rejects a host list token that differs from the canonical digest', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const envFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: 'different-list-token-with-at-least-thirty-two-characters',
    });

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        envFile,
        '--secrets-dir',
        directory,
        '--expected-list-sha256',
        digest(LIST_TOKEN),
      ],
      {},
    );

    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/does not match the canonical release value/i);
    expect(result.output).not.toContain(LIST_TOKEN);
  });

  it('accepts a file-backed list token from the canonical secrets directory', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const secretsDirectory = path.join(directory, 'secrets');
    fs.mkdirSync(secretsDirectory);
    fs.writeFileSync(
      path.join(secretsDirectory, 'google-form-list-token'),
      `${LIST_TOKEN}\n`,
      { mode: 0o600 },
    );
    const envFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: '',
      GOOGLE_FORM_LIST_TOKEN_FILE: '/run/secrets/google-form-list-token',
    });

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        envFile,
        '--secrets-dir',
        secretsDirectory,
        '--expected-list-sha256',
        digest(LIST_TOKEN),
      ],
      {},
    );

    expect(result.status).toBe(0);
    expect(result.output).not.toContain(LIST_TOKEN);
  });

  it('rejects simultaneous inline and file-backed list tokens', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const envFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
      GOOGLE_FORM_LIST_TOKEN_FILE: '/run/secrets/google-form-list-token',
    });

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        envFile,
        '--secrets-dir',
        directory,
        '--expected-list-sha256',
        digest(LIST_TOKEN),
      ],
      {},
    );

    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/cannot both be configured/i);
  });

  it('requires the relay token when the canonical release enables it', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const envFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
    });

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        envFile,
        '--secrets-dir',
        directory,
        '--expected-list-sha256',
        digest(LIST_TOKEN),
        '--expected-relay-sha256',
        digest(RELAY_TOKEN),
      ],
      {},
    );

    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/canonical release enables the guest-photo relay/i);
  });

  it('rejects a host relay token when the canonical release disables it', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const envFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
      GOOGLE_FORM_IMAGE_RELAY_TOKEN: RELAY_TOKEN,
    });

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        envFile,
        '--secrets-dir',
        directory,
        '--expected-list-sha256',
        digest(LIST_TOKEN),
      ],
      {},
    );

    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/canonical release disables the guest-photo relay/i);
    expect(result.output).not.toContain(RELAY_TOKEN);
  });

  it('accepts a matching file-backed relay token', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const secretsDirectory = path.join(directory, 'secrets');
    fs.mkdirSync(secretsDirectory);
    fs.writeFileSync(
      path.join(secretsDirectory, 'google-form-image-relay-token'),
      `${RELAY_TOKEN}\n`,
      { mode: 0o600 },
    );
    const envFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
      GOOGLE_FORM_IMAGE_RELAY_TOKEN: '',
      GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE:
        '/run/secrets/google-form-image-relay-token',
    });

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        envFile,
        '--secrets-dir',
        secretsDirectory,
        '--expected-list-sha256',
        digest(LIST_TOKEN),
        '--expected-relay-sha256',
        digest(RELAY_TOKEN),
      ],
      {},
    );

    expect(result.status).toBe(0);
    expect(result.output).not.toContain(LIST_TOKEN);
    expect(result.output).not.toContain(RELAY_TOKEN);
  });

  it('rejects a relay token that differs from the canonical digest', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const envFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
      GOOGLE_FORM_IMAGE_RELAY_TOKEN: RELAY_TOKEN,
    });

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        envFile,
        '--secrets-dir',
        directory,
        '--expected-list-sha256',
        digest(LIST_TOKEN),
        '--expected-relay-sha256',
        digest(
          'different-relay-token-with-at-least-thirty-two-characters',
        ),
      ],
      {},
    );

    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/does not match the canonical release value/i);
    expect(result.output).not.toContain(RELAY_TOKEN);
  });

  it('rejects a different token whose digest has the same aggregate character-code sum', () => {
    const expectedDigest = digest(LIST_TOKEN);
    const collisionDigest = digest(SAME_SUM_COLLISION_TOKEN);

    expect(collisionDigest).not.toBe(expectedDigest);
    expect(characterCodeSum(collisionDigest)).toBe(
      characterCodeSum(expectedDigest),
    );

    const directory = makeTempDir('sigap-token-binding-');
    const envFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: SAME_SUM_COLLISION_TOKEN,
    });

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        envFile,
        '--secrets-dir',
        directory,
        '--expected-list-sha256',
        expectedDigest,
      ],
      {},
    );

    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/does not match the canonical release value/i);
    expect(result.output).not.toContain(SAME_SUM_COLLISION_TOKEN);
  });

  it('uses a later file-backed source instead of an earlier inline source', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const secretsDirectory = path.join(directory, 'secrets');
    fs.mkdirSync(secretsDirectory);
    fs.writeFileSync(
      path.join(secretsDirectory, 'google-form-list-token'),
      `${LIST_TOKEN}\n`,
      { mode: 0o600 },
    );
    const firstEnvFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
    }, 'first.env');
    const secondEnvFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: '',
      GOOGLE_FORM_LIST_TOKEN_FILE: '/run/secrets/google-form-list-token',
    }, 'second.env');

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        firstEnvFile,
        '--env-file',
        secondEnvFile,
        '--secrets-dir',
        secretsDirectory,
        '--expected-list-sha256',
        digest(LIST_TOKEN),
      ],
      {},
    );

    expect(result.status).toBe(0);
    expect(result.output).not.toContain(LIST_TOKEN);
  });

  it('uses a later inline source instead of an earlier file-backed source', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const secretsDirectory = path.join(directory, 'secrets');
    fs.mkdirSync(secretsDirectory);
    fs.writeFileSync(
      path.join(secretsDirectory, 'google-form-list-token'),
      'different-file-backed-token-with-at-least-thirty-two-characters\n',
      { mode: 0o600 },
    );
    const firstEnvFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: '',
      GOOGLE_FORM_LIST_TOKEN_FILE: '/run/secrets/google-form-list-token',
    }, 'first.env');
    const secondEnvFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: LIST_TOKEN,
    }, 'second.env');

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        firstEnvFile,
        '--env-file',
        secondEnvFile,
        '--secrets-dir',
        secretsDirectory,
        '--expected-list-sha256',
        digest(LIST_TOKEN),
      ],
      {},
    );

    expect(result.status).toBe(0);
    expect(result.output).not.toContain(LIST_TOKEN);
  });

  it('rejects a nested file-backed token path', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const secretsDirectory = path.join(directory, 'secrets');
    fs.mkdirSync(path.join(secretsDirectory, 'nested'), { recursive: true });
    fs.writeFileSync(
      path.join(secretsDirectory, 'nested', 'google-form-list-token'),
      `${LIST_TOKEN}\n`,
      { mode: 0o600 },
    );
    const envFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: '',
      GOOGLE_FORM_LIST_TOKEN_FILE: '/run/secrets/nested/google-form-list-token',
    });

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        envFile,
        '--secrets-dir',
        secretsDirectory,
        '--expected-list-sha256',
        digest(LIST_TOKEN),
      ],
      {},
    );

    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/canonical \/run\/secrets\/<file-name> path/i);
  });

  it('rejects a weak host list token', () => {
    const directory = makeTempDir('sigap-token-binding-');
    const envFile = writeEnvFile(directory, {
      GOOGLE_FORM_LIST_TOKEN: 'too-short',
    });

    const result = runScript(
      'scripts/verify-google-form-token-binding.sh',
      [
        '--env-file',
        envFile,
        '--secrets-dir',
        directory,
        '--expected-list-sha256',
        digest('too-short'),
      ],
      {},
    );

    expect(result.status).not.toBe(0);
    expect(result.output).toMatch(/at least 32 characters/i);
  });
});
