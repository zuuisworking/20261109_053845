const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

function readRepositoryFile(relativePath) {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
}

describe('Google Form deployment configuration', () => {
  it('passes both Google Form tokens and file-backed variants to the local backend container', () => {
    const compose = readRepositoryFile('docker-compose.yml');

    expect(compose).toMatch(
      /GOOGLE_FORM_LIST_TOKEN:\s*\$\{GOOGLE_FORM_LIST_TOKEN:-\}/,
    );
    expect(compose).toMatch(
      /GOOGLE_FORM_LIST_TOKEN_FILE:\s*\$\{GOOGLE_FORM_LIST_TOKEN_FILE:-\}/,
    );
    expect(compose).toMatch(
      /GOOGLE_FORM_IMAGE_RELAY_TOKEN:\s*\$\{GOOGLE_FORM_IMAGE_RELAY_TOKEN:-\}/,
    );
    expect(compose).toMatch(
      /GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE:\s*\$\{GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE:-\}/,
    );
    expect(compose).toMatch(/\.\/secrets:\/run\/secrets:ro/);
  });

  it('passes inline and file-backed Google Form tokens to production', () => {
    const compose = readRepositoryFile('deploy/docker-compose.prod.yml');

    expect(compose).toMatch(
      /GOOGLE_FORM_LIST_TOKEN:\s*\$\{GOOGLE_FORM_LIST_TOKEN:-\}/,
    );
    expect(compose).toMatch(
      /GOOGLE_FORM_LIST_TOKEN_FILE:\s*\$\{GOOGLE_FORM_LIST_TOKEN_FILE:-\}/,
    );
    expect(compose).toMatch(
      /GOOGLE_FORM_IMAGE_RELAY_TOKEN:\s*\$\{GOOGLE_FORM_IMAGE_RELAY_TOKEN:-\}/,
    );
    expect(compose).toMatch(
      /GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE:\s*\$\{GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE:-\}/,
    );
    expect(compose).toMatch(/\.\/secrets:\/run\/secrets:ro/);
  });

  it('makes the deployment URL and both token secrets available to release validation', () => {
    const workflow = readRepositoryFile('.github/workflows/deploy.yml');

    expect(workflow).toMatch(
      /GOOGLE_FORM_APPS_SCRIPT_URL:\s*\$\{\{\s*secrets\.GOOGLE_FORM_APPS_SCRIPT_URL\s*\}\}/,
    );
    expect(workflow).toMatch(
      /GOOGLE_FORM_LIST_TOKEN:\s*\$\{\{\s*secrets\.GOOGLE_FORM_LIST_TOKEN\s*\}\}/,
    );
    expect(workflow).toMatch(
      /GOOGLE_FORM_IMAGE_RELAY_TOKEN:\s*\$\{\{\s*secrets\.GOOGLE_FORM_IMAGE_RELAY_TOKEN\s*\}\}/,
    );
  });

  it('binds the validated GitHub tokens to the effective deployment-host environment', () => {
    const workflow = readRepositoryFile('.github/workflows/deploy.yml');

    expect(workflow).toContain('scripts/verify-google-form-token-binding.sh');
    expect(workflow).toContain('--expected-list-sha256');
    expect(workflow).toContain('--expected-relay-sha256');
    expect(workflow).toContain(
      'unset GOOGLE_FORM_LIST_TOKEN GOOGLE_FORM_LIST_TOKEN_FILE',
    );
    expect(workflow).toContain(
      'unset GOOGLE_FORM_IMAGE_RELAY_TOKEN GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE',
    );
  });

  it('smoke-checks the protected Apps Script list and relay branches', () => {
    const workflow = readRepositoryFile('.github/workflows/deploy.yml');

    expect(workflow).toContain('node scripts/verify-google-form-deployment.js');
  });

  it('reconciles the remote release-control secret inventory', () => {
    const controls = readRepositoryFile('scripts/check-github-release-controls.sh');

    expect(controls).toMatch(/REQUIRED_SECRETS=\([\s\S]*GOOGLE_FORM_LIST_TOKEN/);
    expect(controls).toMatch(
      /OPTIONAL_SECRETS=\([\s\S]*GOOGLE_FORM_IMAGE_RELAY_TOKEN/,
    );
    for (const secretName of [
      'SESSION_SECRET',
      'COMPOSE_MONGODB_URI',
      'RELEASE_MANIFEST_SIGNING_KEY_B64',
      'RELEASE_MANIFEST_PUBLIC_KEY_B64',
      'GOOGLE_FORM_APPS_SCRIPT_URL',
    ]) {
      expect(controls).toContain(secretName);
    }
  });
});
