const { test } = require('node:test');
const assert = require('node:assert/strict');
const { redactSensitiveText, assertLiveEndpointReady, createRunId } = require('./e2e/shared/harness.cjs');

test('Phase 0.1 RED/GREEN: redactSensitiveText masks email, phone, GPS, Cookie, Bearer token, password, OTP, and presigned URLs', () => {
  const raw = [
    'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
    'Cookie: rg_session=secret-cookie-123; csrf=abc999',
    'Set-Cookie: refresh_cookie=tok987; Path=/; HttpOnly',
    '{"email":"crew.demo@hoanghai.vn","phoneNumber":"+84901234567","password":"SecretValue!","refreshToken":"rt-999","otp":"123456"}',
    'contact=0912345678 backup=user+tag@example.org',
    'gps={"latitude":10.741123,"longitude":106.572245,"accuracyMeters":6.2} pair=[106.572245, 10.741123] lat=10.7411&lon=106.5722',
    'url=http://192.168.1.17:19106/bucket/obj?X-Amz-Signature=deadbeef1234&X-Amz-Credential=minio%2F2026&X-Amz-Security-Token=stoken',
  ].join('\n');

  const safe = redactSensitiveText(raw);
  for (const leaked of [
    'eyJhbGciOiJIUzI1NiJ9',
    'secret-cookie-123',
    'tok987',
    'crew.demo@hoanghai.vn',
    'user+tag@example.org',
    '+84901234567',
    '0912345678',
    'SecretValue!',
    'rt-999',
    '123456',
    '10.741123',
    '106.572245',
    '10.7411',
    '106.5722',
    'deadbeef1234',
    'minio%2F2026',
    'stoken',
  ]) {
    assert.ok(!safe.includes(leaked), `must redact sensitive value: ${leaked}\nActual:\n${safe}`);
  }
  assert.match(safe, /Bearer \[REDACTED\]/);
  assert.match(safe, /Cookie: \[REDACTED\]/i);
  assert.match(safe, /\[REDACTED_EMAIL\]/);
  assert.match(safe, /\[REDACTED_PHONE\]/);
  assert.match(safe, /\[REDACTED_GPS\]/);
  assert.match(safe, /X-Amz-Signature=\[REDACTED\]/);
});

test('Phase 0.1 RED/GREEN: assertLiveEndpointReady only accepts LIVE or MOCK and rejects undefined/401/403/404/409/429 by default', () => {
  // Invalid mode must throw
  for (const badMode of ['FAKE', '', null, 123, 'live']) {
    assert.throws(
      () => assertLiveEndpointReady('M01', 200, { mode: badMode }),
      /INVALID_TEST_MODE/,
      `mode=${String(badMode)} must fail`,
    );
  }

  // Invalid / missing HTTP status must throw in BOTH LIVE and MOCK
  for (const badStatus of [undefined, null, NaN, '200', 0, 99, 600]) {
    assert.throws(
      () => assertLiveEndpointReady('M01', badStatus, { mode: 'LIVE' }),
      /INVALID_HTTP_STATUS/,
      `LIVE status=${String(badStatus)} must fail`,
    );
    assert.throws(
      () => assertLiveEndpointReady('M01', badStatus, { mode: 'MOCK' }),
      /INVALID_HTTP_STATUS/,
      `MOCK status=${String(badStatus)} must fail`,
    );
  }

  // 401/403/404/409/429/400/412/422/428 MUST NOT default to READY
  for (const errStatus of [400, 401, 403, 404, 409, 412, 422, 428, 429]) {
    assert.throws(
      () => assertLiveEndpointReady('M15', errStatus, { mode: 'LIVE' }),
      new RegExp(`UNEXPECTED_HTTP_STATUS_${errStatus}`),
      `status ${errStatus} must never default to READY`,
    );
    assert.throws(
      () => assertLiveEndpointReady('M15', errStatus, { mode: 'MOCK' }),
      new RegExp(`UNEXPECTED_HTTP_STATUS_${errStatus}`),
      `MOCK status ${errStatus} must never default to READY`,
    );
  }
});

test('Phase 0.1 RED/GREEN: assertLiveEndpointReady checks per-operation expected HTTP status and fails closed on 503', () => {
  // Default per-operation expectations (e.g. M11 create -> 201, M18 upload attach -> 202, M01 list -> 200)
  assert.equal(assertLiveEndpointReady('M01', 200, { mode: 'LIVE' }), 'READY');
  assert.equal(assertLiveEndpointReady('M11', 201, { mode: 'LIVE' }), 'READY');
  assert.throws(() => assertLiveEndpointReady('M11', 200, { mode: 'LIVE' }), /UNEXPECTED_HTTP_STATUS_200/);
  assert.equal(assertLiveEndpointReady('M18', 202, { mode: 'MOCK' }), 'MOCK_READY');
  assert.throws(() => assertLiveEndpointReady('M18', 200, { mode: 'MOCK' }), /UNEXPECTED_HTTP_STATUS_200/);

  // Explicit negative test expectation (e.g., M14 after W08 expects 409)
  assert.equal(assertLiveEndpointReady('M14', 409, { mode: 'LIVE', expectedStatuses: [409] }), 'READY');

  // 503 in LIVE fails closed unless expect503=true
  assert.throws(() => assertLiveEndpointReady('M01', 503, { mode: 'LIVE' }), /LIVE_ENDPOINT_BLOCKED_503:M01/);
  assert.equal(assertLiveEndpointReady('M01', 503, { mode: 'LIVE', expect503: true }), 'EXPECTED_503');
  assert.match(createRunId('p0'), /^p0-/);
});
