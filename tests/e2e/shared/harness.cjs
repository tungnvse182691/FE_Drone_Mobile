'use strict';

const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');

/**
 * Shared E2E harness utilities (Phase 0.1).
 * - Masks email, phone, GPS coordinates, Cookie/Set-Cookie, Bearer/JWT tokens, passwords, OTP, and presigned URLs.
 * - Accepts ONLY mode === 'LIVE' or 'MOCK'.
 * - Validates per-operation expected HTTP statuses; never defaults undefined/400/401/403/404/409/412/422/428/429 to READY.
 * - Never silently converts a live HTTP 503 into a mock run.
 */
const OPERATION_EXPECTED_STATUSES = Object.freeze({
  // Crew (M01..M10, M25..M31, offline sync)
  M01: [200],
  M02: [200],
  M03: [200],
  M04: [200],
  M05: [200],
  M06: [200],
  M07: [200, 201],
  M08: [200],
  M09: [200],
  M10: [200],
  M25: [201],
  M26: [200, 201],
  M27: [200, 201],
  M28: [201],
  M29: [200],
  M30: [200],
  M31: [200, 201],
  be_post_projects_projectId_offline_sync: [200],
  // Reporter (M11..M14, M20..M24, reports list)
  M11: [201],
  M12: [200],
  M13: [200],
  M14: [200, 201],
  M20: [201],
  M21: [200, 201],
  M22: [200, 201],
  M23: [200],
  M24: [200, 204],
  be_get_reports: [200],
  // Drone Operator (M15..M19, M32)
  M15: [200],
  M16: [200],
  M17: [200],
  M18: [202],
  M19: [200],
  M32: [200],
  // Profile & Auth
  GET_ME: [200],
  PATCH_ME: [200],
  GET_ME_PHONE: [200],
  PATCH_ME_PHONE: [204],
});

function createRunId(prefix = 'r4') {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

function redactSensitiveText(input) {
  if (typeof input !== 'string') return '';
  return input
    // Authorization / Bearer tokens
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    // Cookie / Set-Cookie headers (full line value)
    .replace(/((?:Set-)?Cookie\s*:\s*)[^\r\n]+/gi, '$1[REDACTED]')
    // Presigned URL signature parameters
    .replace(/(X-Amz-Signature|X-Amz-Security-Token|X-Amz-Credential|X-Amz-SignedHeaders|X-Amz-Date|X-Amz-Algorithm|sig)=([^\s&"']+)/gi, '$1=[REDACTED]')
    // JSON secret/credential fields
    .replace(/("(?:password|accessToken|refreshToken|token|secret|otp|cookie|authorization)"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
    // Query/kv secret fields
    .replace(/\b(password|accessToken|refreshToken|token|secret|otp)=([^\s&;"']+)/gi, '$1=[REDACTED]')
    // Email addresses (JSON or prose)
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]')
    // GPS JSON numeric fields (latitude, longitude, accuracyMeters)
    .replace(/("(?:latitude|longitude|lat|lon|lng|accuracyMeters)"\s*:\s*)-?\d+(?:\.\d+)?/gi, '$1"[REDACTED_GPS]"')
    // GPS query/kv pairs (lat=..., lon=..., lng=...)
    .replace(/\b(latitude|longitude|lat|lon|lng)=(-?\d+(?:\.\d+)?)/gi, '$1=[REDACTED_GPS]')
    // GPS coordinate array pairs [lon, lat] or [lat, lon] with decimals
    .replace(/\[\s*-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}\s*\]/g, '[[REDACTED_GPS]]')
    // Phone numbers (JSON phoneNumber or standalone VN/international phone numbers)
    .replace(/("(?:phone|phoneNumber|contact)"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED_PHONE]"')
    .replace(/(?:\+84|(?<![\w.])0(?:3|5|7|8|9))\d{8,10}\b/g, '[REDACTED_PHONE]')
    .replace(/(?<![\w.])\+[1-9]\d{7,14}\b/g, '[REDACTED_PHONE]');
}

/**
 * Loads a single demo account by key into memory ONLY.
 * Never logs or returns the full account file.
 */
function loadDockerAccountByKey(accountKey, containerName = 'roadguard-b6-local-api-1') {
  if (!accountKey || typeof accountKey !== 'string') {
    throw new Error('account_key_required');
  }
  const raw = execFileSync('docker', ['exec', containerName, 'cat', '/handoff/demo-accounts.json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const list = JSON.parse(raw);
  const found = Array.isArray(list) ? list.find((a) => a && a.key === accountKey) : null;
  if (!found || !found.email || !found.password) {
    throw new Error(`account_not_found:${accountKey}`);
  }
  return { key: found.key, email: found.email, password: found.password, role: found.role };
}

/**
 * Enforces explicit LIVE vs MOCK separation and per-operation expected HTTP status.
 * - mode MUST be strictly 'LIVE' or 'MOCK'.
 * - httpStatus MUST be a valid integer 100..599 (undefined/null/NaN always fails).
 * - 400/401/403/404/409/412/422/428/429 NEVER default to READY unless explicitly passed in expectedStatuses.
 * - Live 503 throws LIVE_ENDPOINT_BLOCKED_503 unless expect503 === true or 503 is in expectedStatuses.
 */
function assertLiveEndpointReady(operationId, httpStatus, options = {}) {
  if (!operationId || typeof operationId !== 'string') {
    throw new Error('INVALID_OPERATION_ID');
  }
  const mode = options.mode === undefined ? 'LIVE' : options.mode;
  if (mode !== 'LIVE' && mode !== 'MOCK') {
    throw new Error(`INVALID_TEST_MODE:${String(mode)}`);
  }
  if (typeof httpStatus !== 'number' || !Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599) {
    throw new Error(`INVALID_HTTP_STATUS:${operationId}:${String(httpStatus)}`);
  }

  const expect503 = options.expect503 === true;
  const rawExpected = options.expectedStatuses ?? OPERATION_EXPECTED_STATUSES[operationId] ?? [200, 201, 202, 204];
  const expectedList = Array.isArray(rawExpected) ? rawExpected : [rawExpected];
  if (expectedList.length === 0 || expectedList.some((s) => !Number.isInteger(s) || s < 100 || s > 599)) {
    throw new Error(`INVALID_EXPECTED_STATUSES:${operationId}`);
  }

  if (mode === 'LIVE' && httpStatus === 503) {
    if (expect503 || expectedList.includes(503)) return 'EXPECTED_503';
    throw new Error(`LIVE_ENDPOINT_BLOCKED_503:${operationId}`);
  }

  if (httpStatus >= 500 && !expectedList.includes(httpStatus)) {
    throw new Error(`${mode}_ENDPOINT_SERVER_ERROR_${httpStatus}:${operationId}`);
  }

  if (!expectedList.includes(httpStatus)) {
    throw new Error(`UNEXPECTED_HTTP_STATUS_${httpStatus}:${operationId}:expected=${expectedList.join(',')}`);
  }

  return mode === 'MOCK' ? 'MOCK_READY' : 'READY';
}

module.exports = {
  OPERATION_EXPECTED_STATUSES,
  createRunId,
  redactSensitiveText,
  loadDockerAccountByKey,
  assertLiveEndpointReady,
};
