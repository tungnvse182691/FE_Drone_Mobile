'use strict';

const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');

/**
 * Shared E2E harness utilities (Phase 0.2).
 * - Masks email, phone, GPS coordinates, Cookie/Set-Cookie headers & JSON, Bearer/JWT tokens,
 *   access_token/refresh_token/accessToken/refreshToken, passwords, OTP, and presigned URLs.
 * - Accepts ONLY mode === 'LIVE' or 'MOCK'.
 * - Synced 1:1 with all 33 operations in docs/roadguard/r4/MOBILE/openapi.yaml (plus be_get_reports and /me profile ops).
 * - Rejects unknown operationId unless explicit expectedStatuses contract is provided.
 * - expect503 strictly requires HTTP 503 (a 200 fails closed instead of passing as READY).
 * - Never silently converts a live HTTP 503 into a mock run.
 */
const OPERATION_EXPECTED_STATUSES = Object.freeze({
  // Crew (M01..M10, M25..M31, offline sync) — synced 1:1 with openapi.yaml
  M01: [200],
  M02: [200],
  M03: [200],
  M04: [200],
  M05: [200],
  M06: [200],
  M07: [200],
  M08: [200],
  M09: [200],
  M10: [200],
  M25: [201],
  M26: [200],
  M27: [202],
  M28: [200], // GET /api/v1/uploads/{uploadId}
  M29: [200], // GET /api/v1/files/{fileId}
  M30: [201], // POST /api/v1/offline/uploads
  M31: [201], // POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/capture-admissions
  be_post_projects_projectId_offline_sync: [200],
  // Reporter (M11..M14, M20..M24, reports list) — synced 1:1 with openapi.yaml
  M11: [201],
  M12: [200],
  M13: [200],
  M14: [200],
  M20: [201],
  M21: [200],
  M22: [202],
  M23: [200],
  M24: [200],
  be_get_reports: [200],
  // Drone Operator (M15..M19, M32) — synced 1:1 with openapi.yaml
  M15: [200],
  M16: [200],
  M17: [200],
  M18: [202],
  M19: [200],
  M32: [200],
  // Shared Profile (/me)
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
    // JSON Set-Cookie / Cookie array or string fields
    .replace(/("(?:set-cookie|cookie)"\s*:\s*)\[[^\]]*\]/gi, '$1["[REDACTED]"]')
    .replace(/("(?:set-cookie|cookie)"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
    // Cookie / Set-Cookie HTTP header lines
    .replace(/(^|[\r\n])((?:Set-)?Cookie\s*:\s*)[^\r\n]+/gi, '$1$2[REDACTED]')
    // Presigned URL signature parameters
    .replace(/(X-Amz-Signature|X-Amz-Security-Token|X-Amz-Credential|X-Amz-SignedHeaders|X-Amz-Date|X-Amz-Algorithm|sig)=([^\s&"']+)/gi, '$1=[REDACTED]')
    // JSON secret/credential fields (camelCase and snake_case)
    .replace(/("(?:password|accessToken|refreshToken|access_token|refresh_token|id_token|token|secret|otp|authorization)"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
    // Query/kv secret fields (camelCase and snake_case)
    .replace(/\b(password|accessToken|refreshToken|access_token|refresh_token|id_token|token|secret|otp)=([^\s&;"']+)/gi, '$1=[REDACTED]')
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
 * - Unknown operationId fails closed (UNKNOWN_OPERATION_ID) unless explicit expectedStatuses is provided.
 * - expect503 === true requires HTTP 503 strictly (a 200 throws UNEXPECTED_HTTP_STATUS_200).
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
  const knownDefault = Object.prototype.hasOwnProperty.call(OPERATION_EXPECTED_STATUSES, operationId)
    ? OPERATION_EXPECTED_STATUSES[operationId]
    : undefined;

  if (!expect503 && options.expectedStatuses === undefined && knownDefault === undefined) {
    throw new Error(`UNKNOWN_OPERATION_ID:${operationId}`);
  }

  const rawExpected = expect503 ? [503] : (options.expectedStatuses ?? knownDefault);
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
