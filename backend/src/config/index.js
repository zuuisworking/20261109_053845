require('dotenv').config();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function parseBoundedInteger(value, fallback, { min, max, name }) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }

  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }

  return parsed;
}

function normalizeOrigin(value, name) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${name} must contain at least one valid HTTP(S) origin.`);
  }

  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch (_error) {
    throw new Error(`${name} contains an invalid URL.`);
  }

  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin === 'null') {
    throw new Error(`${name} may contain only HTTP(S) origins.`);
  }

  if (isProduction && parsed.protocol !== 'https:') {
    throw new Error(`${name} must use HTTPS in production.`);
  }

  if (parsed.username || parsed.password) {
    throw new Error(`${name} must not contain embedded credentials.`);
  }

  return parsed.origin;
}

function parseAdditionalOrigins(value) {
  if (!value || !String(value).trim()) {
    return [];
  }

  const rawValue = String(value).trim();
  let entries;

  if (rawValue.startsWith('[')) {
    try {
      entries = JSON.parse(rawValue);
    } catch (_error) {
      throw new Error('CLIENT_URLS must be a comma-separated list or a JSON array of origins.');
    }

    if (!Array.isArray(entries)) {
      throw new Error('CLIENT_URLS must be a comma-separated list or a JSON array of origins.');
    }
  } else {
    entries = rawValue.split(',');
  }

  return entries
    .filter((entry) => typeof entry === 'string' && entry.trim())
    .map((entry) => normalizeOrigin(entry, 'CLIENT_URLS'));
}

function sanitizeMongoUri(uri) {
  try {
    const parsed = new URL(uri);
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch (_error) {
    return '[configured MongoDB URI]';
  }
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

function readSecretValue(name, { requireCanonicalContainerPath = false } = {}) {
  const filePath = String(process.env[`${name}_FILE`] || '').trim();
  const environmentValue = process.env[name];
  if (filePath && environmentValue !== undefined && String(environmentValue).trim()) {
    throw new Error(`${name} and ${name}_FILE cannot both be configured.`);
  }
  if (filePath) {
    if (
      requireCanonicalContainerPath &&
      !/^\/run\/secrets\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(filePath)
    ) {
      throw new Error(
        `${name}_FILE must use the canonical /run/secrets/<file-name> path in production.`
      );
    }
    try {
      const stats = fs.lstatSync(filePath);
      if (!stats.isFile() || stats.isSymbolicLink()) {
        throw new Error('NOT_A_REGULAR_FILE');
      }
      return fs.readFileSync(filePath, 'utf8').trim();
    } catch (error) {
      const code = error.message === 'NOT_A_REGULAR_FILE'
        ? 'NOT_A_REGULAR_FILE'
        : error.code || 'READ_ERROR';
      throw new Error(`${name}_FILE could not be read: ${code}.`);
    }
  }
  return typeof environmentValue === 'string' ? environmentValue.trim() : '';
}

function resolveSecret(name) {
  const value = readSecretValue(name);

  if (isProduction) {
    if (!value || value.length < 32) {
      throw new Error(`${name} must be explicitly configured with at least 32 characters in production.`);
    }

    if (/replace-with|fallback|change[-_]?me|example|super_secret/i.test(value)) {
      throw new Error(`${name} contains a known placeholder value and cannot be used in production.`);
    }
  }

  return value || crypto.randomBytes(48).toString('base64url');
}

function resolveConfiguredValue(name, fallback = '') {
  const value = readSecretValue(name);
  return value || fallback;
}

function resolveOptionalSecret(name) {
  const value = readSecretValue(name, {
    requireCanonicalContainerPath: isProduction,
  });
  if (!value) return '';

  if (value.length < 32) {
    throw new Error(`${name} must contain at least 32 characters when configured.`);
  }

  if (
    isProduction &&
    /replace[-_]?with|fallback|change[-_]?me|placeholder|example|dummy|sample|super_secret/i.test(
      value
    )
  ) {
    throw new Error(`${name} contains a known placeholder value and cannot be used in production.`);
  }

  return value;
}

const sessionSecret = resolveSecret('SESSION_SECRET');
const googleFormListToken = resolveOptionalSecret('GOOGLE_FORM_LIST_TOKEN');
const googleFormImageRelayToken = resolveOptionalSecret(
  'GOOGLE_FORM_IMAGE_RELAY_TOKEN'
);

if (
  googleFormListToken &&
  googleFormImageRelayToken &&
  googleFormListToken === googleFormImageRelayToken
) {
  throw new Error(
    'GOOGLE_FORM_LIST_TOKEN and GOOGLE_FORM_IMAGE_RELAY_TOKEN must be different values.'
  );
}

const googleFormUrl = String(process.env.GOOGLE_FORM_APPS_SCRIPT_URL || '').trim();

if (isProduction && googleFormUrl && !googleFormListToken) {
  throw new Error(
    'GOOGLE_FORM_LIST_TOKEN must be explicitly configured in production when GOOGLE_FORM_APPS_SCRIPT_URL is set.'
  );
}

function parseImageStorageDriver() {
  const driver = String(process.env.IMAGE_STORAGE || 'local')
    .trim()
    .toLowerCase();
  if (!['local', 'drive'].includes(driver)) {
    throw new Error('IMAGE_STORAGE must be either local or drive.');
  }
  return driver;
}

function parseGoogleDriveFolderId() {
  const folderId = String(process.env.GOOGLE_DRIVE_FOLDER_ID || '').trim();
  if (!folderId) {
    throw new Error(
      'GOOGLE_DRIVE_FOLDER_ID must be configured when IMAGE_STORAGE=drive.'
    );
  }
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(folderId)) {
    throw new Error('GOOGLE_DRIVE_FOLDER_ID must be a valid Google Drive folder ID.');
  }
  return folderId;
}

function parseGoogleServiceAccountKey() {
  const rawValue = readSecretValue('GOOGLE_SERVICE_ACCOUNT_KEY_B64');
  const compact = rawValue.replace(/\s+/g, '');
  if (!compact) {
    throw new Error(
      'GOOGLE_SERVICE_ACCOUNT_KEY_B64 must be configured when IMAGE_STORAGE=drive.'
    );
  }
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) {
    throw new Error(
      'GOOGLE_SERVICE_ACCOUNT_KEY_B64 must be a base64-encoded service account JSON key.'
    );
  }

  let parsed;
  try {
    const decoded = Buffer.from(
      compact.replace(/-/g, '+').replace(/_/g, '/'),
      'base64'
    ).toString('utf8');
    parsed = JSON.parse(decoded);
  } catch (_error) {
    throw new Error(
      'GOOGLE_SERVICE_ACCOUNT_KEY_B64 must contain a valid service account JSON key.'
    );
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    parsed.type !== 'service_account' ||
    typeof parsed.client_email !== 'string' ||
    !parsed.client_email.includes('@') ||
    typeof parsed.private_key !== 'string' ||
    !/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(parsed.private_key) ||
    !parsed.private_key.includes('-----END')
  ) {
    throw new Error(
      'GOOGLE_SERVICE_ACCOUNT_KEY_B64 must contain a valid service account JSON key with client_email and private_key.'
    );
  }

  return parsed;
}

function parseGoogleDriveAuthMode() {
  const mode = String(process.env.GOOGLE_DRIVE_AUTH || 'service_account')
    .trim()
    .toLowerCase();
  if (!['service_account', 'oauth'].includes(mode)) {
    throw new Error('GOOGLE_DRIVE_AUTH must be either service_account or oauth.');
  }
  return mode;
}

function parseGoogleOAuthCredentials() {
  const clientId = String(process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  const clientSecret = readSecretValue('GOOGLE_OAUTH_CLIENT_SECRET');
  const refreshToken = readSecretValue('GOOGLE_OAUTH_REFRESH_TOKEN');

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      'GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REFRESH_TOKEN must be configured when GOOGLE_DRIVE_AUTH=oauth.'
    );
  }
  if (!/^[A-Za-z0-9._-]+$/.test(clientId)) {
    throw new Error('GOOGLE_OAUTH_CLIENT_ID must be a valid Google OAuth client id.');
  }
  if (clientSecret.length < 8) {
    throw new Error('GOOGLE_OAUTH_CLIENT_SECRET is invalid.');
  }
  if (refreshToken.length < 8) {
    throw new Error('GOOGLE_OAUTH_REFRESH_TOKEN is invalid.');
  }

  return { clientId, clientSecret, refreshToken };
}

function parseGoogleDriveConfig() {
  const folderId = parseGoogleDriveFolderId();
  const authMode = parseGoogleDriveAuthMode();
  if (authMode === 'oauth') {
    return {
      folderId,
      authMode,
      oauth: parseGoogleOAuthCredentials(),
    };
  }

  return {
    folderId,
    authMode,
    serviceAccountKey: parseGoogleServiceAccountKey(),
  };
}

const imageStorage = parseImageStorageDriver();
const googleDrive =
  imageStorage === 'drive' ? parseGoogleDriveConfig() : null;

if (isProduction && !process.env.CLIENT_URL) {
  throw new Error('CLIENT_URL must be explicitly configured in production.');
}

const configuredMongoUri = resolveConfiguredValue('MONGODB_URI');

if (isProduction && !configuredMongoUri) {
  throw new Error('MONGODB_URI must be explicitly configured in production.');
}

const clientUrl = normalizeOrigin(
  process.env.CLIENT_URL || 'http://localhost:5173',
  'CLIENT_URL'
);
const clientUrls = parseAdditionalOrigins(process.env.CLIENT_URLS);
const allowedOrigins = [...new Set([clientUrl, ...clientUrls])];
const allowedOriginSet = new Set(allowedOrigins);

const uploadDir = path.resolve(
  process.cwd(),
  process.env.UPLOAD_DIR || 'storage/uploads'
);
const sessionTtlHours = parseBoundedInteger(process.env.SESSION_TTL_HOURS, 8, {
  min: 1,
  max: 168,
  name: 'SESSION_TTL_HOURS',
});

function parseTrustProxy(value) {
  if (value === undefined || value === null || value === '') {
    return 1;
  }

  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true') return 1;
  if (normalized === 'false') return 0;

  return parseBoundedInteger(value, 1, {
    min: 0,
    max: 10,
    name: 'TRUST_PROXY',
  });
}

module.exports = {
  port: parseBoundedInteger(process.env.PORT, 5000, {
    min: 1,
    max: 65535,
    name: 'PORT',
  }),
  nodeEnv,
  isProduction,
  isTest,
  mongodbUri: configuredMongoUri || 'mongodb://127.0.0.1:27017/sigap_ulp_labuhan',
  sanitizedMongodbUri: sanitizeMongoUri(
    configuredMongoUri || 'mongodb://127.0.0.1:27017/sigap_ulp_labuhan'
  ),
  clientUrl,
  clientUrls,
  allowedOrigins,
  isAllowedOrigin(origin) {
    return typeof origin === 'string' && allowedOriginSet.has(origin);
  },
  sessionSecret,
  sessionCookieName: 'sigap_session',
  csrfCookieName: 'sigap_csrf',
  sessionTtlHours,
  sessionTtlMs: sessionTtlHours * 60 * 60 * 1000,
  sessionLastUsedUpdateIntervalMs: parseBoundedInteger(
    process.env.SESSION_LAST_USED_UPDATE_INTERVAL_MS,
    5 * 60 * 1000,
    {
      min: 1000,
      max: 60 * 60 * 1000,
      name: 'SESSION_LAST_USED_UPDATE_INTERVAL_MS',
    }
  ),
  loginRateLimitWindowMs: parseBoundedInteger(
    process.env.LOGIN_RATE_LIMIT_WINDOW_MS,
    15 * 60 * 1000,
    {
      min: 1000,
      max: 24 * 60 * 60 * 1000,
      name: 'LOGIN_RATE_LIMIT_WINDOW_MS',
    }
  ),
  loginRateLimitLimit: parseBoundedInteger(
    process.env.LOGIN_RATE_LIMIT_MAX,
    10,
    {
      min: 1,
      max: 1000,
      name: 'LOGIN_RATE_LIMIT_MAX',
    }
  ),
  guestSyncRateLimitWindowMs: parseBoundedInteger(
    process.env.GUEST_SYNC_RATE_LIMIT_WINDOW_MS,
    60 * 1000,
    {
      min: 1000,
      max: 24 * 60 * 60 * 1000,
      name: 'GUEST_SYNC_RATE_LIMIT_WINDOW_MS',
    }
  ),
  guestSyncRateLimitLimit: parseBoundedInteger(
    process.env.GUEST_SYNC_RATE_LIMIT_MAX,
    10,
    {
      min: 1,
      max: 1000,
      name: 'GUEST_SYNC_RATE_LIMIT_MAX',
    }
  ),
  jsonBodyLimit: process.env.JSON_BODY_LIMIT || '1mb',
  urlencodedBodyLimit: process.env.URLENCODED_BODY_LIMIT || '100kb',
  // Export guards: a row ceiling alone does not bound the produced bytes, so
  // exports also have a hard output-byte ceiling and a concurrency ceiling.
  exportMaxBytes: parseBoundedInteger(process.env.EXPORT_MAX_BYTES, 64 * 1024 * 1024, {
    min: 1024 * 1024,
    max: 1024 * 1024 * 1024,
    name: 'EXPORT_MAX_BYTES',
  }),
  exportMaxConcurrent: parseBoundedInteger(process.env.EXPORT_MAX_CONCURRENT, 2, {
    min: 1,
    max: 64,
    name: 'EXPORT_MAX_CONCURRENT',
  }),
  maxAvatarBytes: 2 * 1024 * 1024,
  uploadDir,
  avatarUploadDir: path.join(uploadDir, 'avatars'),
  guestUploadDir: path.join(uploadDir, 'guests'),
  trustProxyHops: parseTrustProxy(process.env.TRUST_PROXY),
  imageStorage,
  googleDrive,
  googleFormUrl,
  googleFormListToken,
  googleFormImageRelayToken,
};
