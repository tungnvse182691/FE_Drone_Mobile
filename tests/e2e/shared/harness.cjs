'use strict';

const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');

/**
 * Shared E2E harness utilities (Phase 0).
 * - Never prints passwords, Bearer tokens, refresh tokens, or presigned URL signatures.
 * - Never silently converts a live HTTP 503 into a mock run.
 */
function createRunId(prefix = 'r4') {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

function redactSensitiveText(input) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/("(?:password|accessToken|refreshToken|token|secret|otp)"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
    .replace(/(password|accessToken|refreshToken|token|secret|otp)=([^\s&;]+)/gi, '$1=[REDACTED]')
    .replace(/(X-Amz-Signature|X-Amz-Security-Token|X-Amz-Credential)=([^\s&]+)/gi, '$1=[REDACTED]');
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
 * Enforces explicit LIVE vs MOCK separation.
 * A live 503 throws LIVE_ENDPOINT_BLOCKED_503 unless the test case explicitly expects 503 (e.g. C-01b).
 */
function assertLiveEndpointReady(operationId, httpStatus, options = {}) {
  const { mode = 'LIVE', expect503 = false } = options;
  if (mode !== 'LIVE') return 'MOCK_MODE';
  if (httpStatus === 503) {
    if (expect503) return 'EXPECTED_503';
    throw new Error(`LIVE_ENDPOINT_BLOCKED_503:${operationId}`);
  }
  if (httpStatus >= 500) {
    throw new Error(`LIVE_ENDPOINT_SERVER_ERROR_${httpStatus}:${operationId}`);
  }
  return 'READY';
}

module.exports = {
  createRunId,
  redactSensitiveText,
  loadDockerAccountByKey,
  assertLiveEndpointReady,
};
