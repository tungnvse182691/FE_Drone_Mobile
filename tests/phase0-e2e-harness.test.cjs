const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  OPERATION_EXPECTED_STATUSES,
  redactSensitiveText,
  assertLiveEndpointReady,
  createRunId,
} = require('./e2e/shared/harness.cjs');

function parseOpenApiMobileOps() {
  const yaml = fs.readFileSync(
    path.join(__dirname, '..', 'docs', 'roadguard', 'r4', 'MOBILE', 'openapi.yaml'),
    'utf8',
  );
  const lines = yaml.split(/\r?\n/);
  const ops = [];
  let curPath = null;
  let curOp = null;
  let inResponses = false;
  for (const line of lines) {
    const pm = line.match(/^  (\/[^:]+):$/);
    if (pm) { curPath = pm[1]; curOp = null; inResponses = false; continue; }
    const mm = line.match(/^    (get|post|put|patch|delete):$/);
    if (mm) { curOp = { path: curPath, method: mm[1].toUpperCase(), opId: null, okStatuses: [] }; ops.push(curOp); inResponses = false; continue; }
    if (!curOp) continue;
    const om = line.match(/^      operationId:\s*(\S+)/);
    if (om) { curOp.opId = om[1]; continue; }
    if (/^      responses:$/.test(line)) { inResponses = true; continue; }
    if (inResponses) {
      if (/^      \S/.test(line)) { inResponses = false; continue; }
      const sm = line.match(/^        '?(\d{3})'?:/);
      if (sm) {
        const code = Number(sm[1]);
        if (code >= 200 && code < 300) curOp.okStatuses.push(code);
      }
    }
  }
  return ops;
}

test('Phase 0.2 P1-02 RED/GREEN: redactSensitiveText masks email, phone, GPS, Cookie/Set-Cookie headers & JSON, Bearer, access_token/refresh_token, password, OTP, and presigned URLs', () => {
  const raw = [
    'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
    'Cookie: rg_session=secret-cookie-123; csrf=abc999',
    'Set-Cookie: refresh_cookie=tok987; Path=/; HttpOnly',
    '{"Set-Cookie":["json_cookie_1=valA; HttpOnly","json_cookie_2=valB"],"set-cookie":"single_cookie=valC"}',
    '{"access_token":"at-snake-111","refresh_token":"rt-snake-222","email":"crew.demo@hoanghai.vn","phoneNumber":"+84901234567","password":"SecretValue!","refreshToken":"rt-999","otp":"123456"}',
    'access_token=qs_at_333&refresh_token=qs_rt_444 contact=0912345678 backup=user+tag@example.org',
    'gps={"latitude":10.741123,"longitude":106.572245,"accuracyMeters":6.2} pair=[106.572245, 10.741123] lat=10.7411&lon=106.5722',
    'url=http://192.168.1.17:19106/bucket/obj?X-Amz-Signature=deadbeef1234&X-Amz-Credential=minio%2F2026&X-Amz-Security-Token=stoken',
  ].join('\n');

  const safe = redactSensitiveText(raw);
  for (const leaked of [
    'eyJhbGciOiJIUzI1NiJ9',
    'secret-cookie-123',
    'tok987',
    'json_cookie_1',
    'valA',
    'json_cookie_2',
    'valB',
    'single_cookie',
    'valC',
    'at-snake-111',
    'rt-snake-222',
    'qs_at_333',
    'qs_rt_444',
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

test('Phase 0.2 P1-01 RED/GREEN: OPERATION_EXPECTED_STATUSES matches all 33 operations in docs/roadguard/r4/MOBILE/openapi.yaml 1:1', () => {
  const ops = parseOpenApiMobileOps();
  assert.equal(ops.length, 33, 'R4 Mobile OpenAPI must contain exactly 33 operations');

  // Spot-check critical Codex P1-01 corrections explicitly
  assert.deepEqual(OPERATION_EXPECTED_STATUSES.M07, [200]);
  assert.deepEqual(OPERATION_EXPECTED_STATUSES.M14, [200]);
  assert.deepEqual(OPERATION_EXPECTED_STATUSES.M21, [200]);
  assert.deepEqual(OPERATION_EXPECTED_STATUSES.M22, [202]);
  assert.deepEqual(OPERATION_EXPECTED_STATUSES.M24, [200]);
  assert.deepEqual(OPERATION_EXPECTED_STATUSES.M26, [200]);
  assert.deepEqual(OPERATION_EXPECTED_STATUSES.M27, [202]);
  assert.deepEqual(OPERATION_EXPECTED_STATUSES.M28, [200]);
  assert.deepEqual(OPERATION_EXPECTED_STATUSES.M30, [201]);
  assert.deepEqual(OPERATION_EXPECTED_STATUSES.M31, [201]);

  for (const op of ops) {
    assert.ok(op.opId, `missing operationId for ${op.method} ${op.path}`);
    assert.ok(
      Object.prototype.hasOwnProperty.call(OPERATION_EXPECTED_STATUSES, op.opId),
      `OPERATION_EXPECTED_STATUSES missing OpenAPI operationId: ${op.opId}`,
    );
    assert.deepEqual(
      [...OPERATION_EXPECTED_STATUSES[op.opId]].sort((a, b) => a - b),
      [...op.okStatuses].sort((a, b) => a - b),
      `status mismatch for ${op.opId} (${op.method} ${op.path})`,
    );
  }
});

test('Phase 0.2 P1-01/P1-02 RED/GREEN: assertLiveEndpointReady rejects unknown operationId without explicit contract, invalid mode/status, and 200 when expect503=true', () => {
  // Unknown operationId without explicit expectedStatuses MUST FAIL
  assert.throws(
    () => assertLiveEndpointReady('UNDECLARED_OP', 200, { mode: 'LIVE' }),
    /UNKNOWN_OPERATION_ID:UNDECLARED_OP/,
  );
  // Unknown operationId WITH explicit contract is allowed
  assert.equal(assertLiveEndpointReady('CUSTOM_SMOKE', 200, { mode: 'LIVE', expectedStatuses: [200] }), 'READY');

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
    assert.throws(() => assertLiveEndpointReady('M01', badStatus, { mode: 'LIVE' }), /INVALID_HTTP_STATUS/);
    assert.throws(() => assertLiveEndpointReady('M01', badStatus, { mode: 'MOCK' }), /INVALID_HTTP_STATUS/);
  }

  // 400/401/403/404/409/412/422/428/429 MUST NOT default to READY
  for (const errStatus of [400, 401, 403, 404, 409, 412, 422, 428, 429]) {
    assert.throws(() => assertLiveEndpointReady('M15', errStatus, { mode: 'LIVE' }), new RegExp(`UNEXPECTED_HTTP_STATUS_${errStatus}`));
    assert.throws(() => assertLiveEndpointReady('M15', errStatus, { mode: 'MOCK' }), new RegExp(`UNEXPECTED_HTTP_STATUS_${errStatus}`));
  }

  // Per-operation contract enforcement
  assert.equal(assertLiveEndpointReady('M11', 201, { mode: 'LIVE' }), 'READY');
  assert.throws(() => assertLiveEndpointReady('M11', 200, { mode: 'LIVE' }), /UNEXPECTED_HTTP_STATUS_200/);
  assert.equal(assertLiveEndpointReady('M22', 202, { mode: 'LIVE' }), 'READY');
  assert.throws(() => assertLiveEndpointReady('M22', 200, { mode: 'LIVE' }), /UNEXPECTED_HTTP_STATUS_200/);
  assert.equal(assertLiveEndpointReady('M28', 200, { mode: 'LIVE' }), 'READY');
  assert.throws(() => assertLiveEndpointReady('M28', 201, { mode: 'LIVE' }), /UNEXPECTED_HTTP_STATUS_201/);
  assert.equal(assertLiveEndpointReady('M30', 201, { mode: 'LIVE' }), 'READY');
  assert.equal(assertLiveEndpointReady('M31', 201, { mode: 'LIVE' }), 'READY');
  assert.equal(assertLiveEndpointReady('M18', 202, { mode: 'MOCK' }), 'MOCK_READY');

  // Explicit negative test expectation (M14 after W08 expects 409)
  assert.equal(assertLiveEndpointReady('M14', 409, { mode: 'LIVE', expectedStatuses: [409] }), 'READY');

  // expect503 MUST fail on 200 (not pass as READY!) and accept ONLY 503
  assert.throws(() => assertLiveEndpointReady('M01', 200, { mode: 'LIVE', expect503: true }), /UNEXPECTED_HTTP_STATUS_200:M01:expected=503/);
  assert.equal(assertLiveEndpointReady('M01', 503, { mode: 'LIVE', expect503: true }), 'EXPECTED_503');
  assert.throws(() => assertLiveEndpointReady('M01', 503, { mode: 'LIVE' }), /LIVE_ENDPOINT_BLOCKED_503:M01/);

  assert.match(createRunId('p02'), /^p02-/);
});
