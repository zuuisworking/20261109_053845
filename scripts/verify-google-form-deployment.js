#!/usr/bin/env node
'use strict';

const INITIAL_HOST = 'script.google.com';
const REDIRECT_HOST = 'script.googleusercontent.com';
const ECHO_PATH = '/macros/echo';
const MAX_REDIRECTS = 2;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const ALLOWED_ECHO_QUERY_KEYS = new Set(['user_content_key', 'lib']);

function isStrongToken(value) {
  return typeof value === 'string' && value.length >= 32;
}

function hasDotPathSegment(rawUrl) {
  const rawWithoutFragment = String(rawUrl).split('#')[0];
  const rawWithoutQuery = rawWithoutFragment.split('?')[0];
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(rawWithoutQuery);
  } catch (_error) {
    return true;
  }
  return decodedPath.split(/[\\/]/).some((segment) => segment === '.' || segment === '..');
}

function validateInitialUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch (_error) {
    throw new Error('GOOGLE_FORM_APPS_SCRIPT_URL must be an absolute HTTPS URL.');
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    (parsed.port && parsed.port !== '443') ||
    parsed.hostname !== INITIAL_HOST ||
    parsed.search ||
    parsed.hash ||
    hasDotPathSegment(rawUrl)
  ) {
    throw new Error('GOOGLE_FORM_APPS_SCRIPT_URL is not an approved stable Apps Script URL.');
  }
  if (!/^\/macros\/(?:s\/)?[^/]+\/exec$/.test(parsed.pathname)) {
    throw new Error('GOOGLE_FORM_APPS_SCRIPT_URL must use the /macros/.../exec path.');
  }
  return parsed;
}

function validateRedirectUrl(location, currentUrl) {
  if (!location) {
    throw new Error('The Apps Script returned a redirect without a location.');
  }

  let target;
  try {
    target = new URL(location, currentUrl);
  } catch (_error) {
    throw new Error('The Apps Script returned an invalid redirect location.');
  }

  if (
    target.protocol !== 'https:' ||
    target.username ||
    target.password ||
    (target.port && target.port !== '443') ||
    target.hash ||
    hasDotPathSegment(location)
  ) {
    throw new Error('The Apps Script returned an unsafe redirect location.');
  }

  if (target.hostname === INITIAL_HOST) {
    if (
      !/^\/macros\/(?:s\/)?[^/]+\/exec$/.test(target.pathname) ||
      target.search
    ) {
      throw new Error('The Apps Script returned an unapproved script.google.com path.');
    }
    return target;
  }

  if (target.hostname !== REDIRECT_HOST) {
    throw new Error('The Apps Script returned an unapproved redirect host.');
  }
  if (target.pathname !== ECHO_PATH && target.pathname !== `${ECHO_PATH}/`) {
    throw new Error('The Apps Script returned an unapproved redirect path.');
  }

  const rawQuery = target.search.startsWith('?') ? target.search.slice(1) : target.search;
  const seen = new Set();
  if (!rawQuery) {
    throw new Error('The Apps Script redirect did not include the required query.');
  }
  for (const part of rawQuery.split('&')) {
    const separatorIndex = part.indexOf('=');
    const key = separatorIndex > 0 ? part.slice(0, separatorIndex) : '';
    const rawValue = separatorIndex > 0 ? part.slice(separatorIndex + 1) : '';
    const decodedValue = target.searchParams.get(key);
    if (
      !ALLOWED_ECHO_QUERY_KEYS.has(key) ||
      seen.has(key) ||
      !rawValue ||
      /%(?![0-9a-f]{2})/i.test(rawValue) ||
      !decodedValue ||
      !decodedValue.trim()
    ) {
      throw new Error('The Apps Script redirect included an unapproved query.');
    }
    seen.add(key);
  }
  if (!seen.has('user_content_key')) {
    throw new Error('The Apps Script redirect did not include user_content_key.');
  }
  return target;
}

async function fetchJsonWithSafeRedirects(initialUrl) {
  let currentUrl = initialUrl;
  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    const response = await fetch(currentUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'manual',
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (redirectCount >= MAX_REDIRECTS) {
        throw new Error('The Apps Script exceeded the redirect limit.');
      }
      currentUrl = validateRedirectUrl(
        response.headers.get('location'),
        currentUrl,
      );
      continue;
    }

    const body = await response.text();
    if (Buffer.byteLength(body, 'utf8') > MAX_RESPONSE_BYTES) {
      throw new Error('The Apps Script response exceeded the size limit.');
    }
    let payload;
    try {
      payload = JSON.parse(body);
    } catch (_error) {
      throw new Error(`The Apps Script returned invalid JSON (HTTP ${response.status}).`);
    }
    return { response, payload };
  }
  throw new Error('The Apps Script exceeded the redirect limit.');
}

function withToken(baseUrl, token) {
  const url = new URL(baseUrl);
  url.searchParams.set('token', token);
  return url;
}

function responseErrorCode(payload) {
  return String(payload?.error || '').trim().toUpperCase();
}

async function verifyListBranch(baseUrl, token) {
  // The unauthenticated probe is mandatory. An older deployment that ignores
  // the token and returns the guest array must not pass this smoke check.
  const unauthenticated = await fetchJsonWithSafeRedirects(baseUrl);
  if (responseErrorCode(unauthenticated.payload) !== 'UNAUTHORIZED') {
    throw new Error(
      'The protected guest-list branch did not reject an unauthenticated request.',
    );
  }
  if (Array.isArray(unauthenticated.payload)) {
    throw new Error(
      'The protected guest-list branch returned guest data without authentication.',
    );
  }

  const { response, payload } = await fetchJsonWithSafeRedirects(
    withToken(baseUrl, token),
  );
  if (!response.ok) {
    throw new Error(`The protected guest-list branch returned HTTP ${response.status}.`);
  }
  if (!Array.isArray(payload)) {
    throw new Error('The protected guest-list branch did not return a top-level JSON array.');
  }
}

async function verifyRelayBranch(baseUrl, token) {
  const unauthorizedUrl = new URL(baseUrl);
  unauthorizedUrl.searchParams.set('action', 'image');
  unauthorizedUrl.searchParams.set('fileId', 'invalid');
  unauthorizedUrl.searchParams.set('token', 'wrong-token');

  const unauthorized = await fetchJsonWithSafeRedirects(unauthorizedUrl);
  if (responseErrorCode(unauthorized.payload) !== 'UNAUTHORIZED') {
    throw new Error(
      'The protected guest-photo relay did not reject an unauthenticated request.',
    );
  }
  if (unauthorized.payload?.base64) {
    throw new Error(
      'The protected guest-photo relay returned image bytes without authentication.',
    );
  }

  const url = new URL(baseUrl);
  url.searchParams.set('action', 'image');
  url.searchParams.set('fileId', 'invalid');
  url.searchParams.set('token', token);

  const { response, payload } = await fetchJsonWithSafeRedirects(url);
  const errorCode = responseErrorCode(payload);
  if (errorCode === 'UNAUTHORIZED') {
    throw new Error('The protected guest-photo relay rejected the canonical token.');
  }
  if (errorCode !== 'INVALID_FILE_ID') {
    throw new Error('The protected guest-photo relay did not return the expected synthetic-file error.');
  }
  if (response.ok && payload?.base64) {
    throw new Error('The synthetic guest-photo relay smoke check unexpectedly returned image bytes.');
  }
}

async function verifyDisabledRelayBranch(baseUrl) {
  const url = new URL(baseUrl);
  url.searchParams.set('action', 'image');
  url.searchParams.set('fileId', 'invalid');
  url.searchParams.set('token', 'disabled-relay-probe-token');

  const { payload } = await fetchJsonWithSafeRedirects(url);
  if (responseErrorCode(payload) !== 'IMAGE_RELAY_NOT_CONFIGURED') {
    throw new Error(
      'The canonical release disables the guest-photo relay, but the deployment does not.',
    );
  }
  if (payload?.base64) {
    throw new Error(
      'The disabled guest-photo relay smoke check unexpectedly returned image bytes.',
    );
  }
}

async function verifyDeployment({
  url = process.env.GOOGLE_FORM_APPS_SCRIPT_URL,
  listToken = process.env.GOOGLE_FORM_LIST_TOKEN,
  relayToken = process.env.GOOGLE_FORM_IMAGE_RELAY_TOKEN,
} = {}) {
  listToken = typeof listToken === 'string' ? listToken.trim() : listToken;
  relayToken = typeof relayToken === 'string' ? relayToken.trim() : relayToken;

  if (!isStrongToken(listToken)) {
    throw new Error('GOOGLE_FORM_LIST_TOKEN must contain at least 32 characters.');
  }
  if (relayToken && !isStrongToken(relayToken)) {
    throw new Error('GOOGLE_FORM_IMAGE_RELAY_TOKEN must contain at least 32 characters.');
  }
  if (relayToken && relayToken === listToken) {
    throw new Error('The guest-list and guest-photo relay tokens must be different.');
  }

  const baseUrl = validateInitialUrl(url);
  await verifyListBranch(baseUrl, listToken);
  if (relayToken) {
    await verifyRelayBranch(baseUrl, relayToken);
  } else {
    await verifyDisabledRelayBranch(baseUrl);
  }
}

module.exports = {
  validateInitialUrl,
  validateRedirectUrl,
  verifyDeployment,
};

if (require.main === module) {
  verifyDeployment()
    .then(() => {
      process.stdout.write('Protected Google Apps Script deployment verified.\n');
    })
    .catch((error) => {
      process.stderr.write(`Google Apps Script deployment verification failed: ${error.message}\n`);
      process.exitCode = 1;
    });
}
