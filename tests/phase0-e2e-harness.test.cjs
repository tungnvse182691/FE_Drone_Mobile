const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

test('Phase 0 RED/GREEN: shared E2E harness redacts secrets, Bearer tokens, and presigned URL signatures', () => {
  const harness = require(path.join(__dirname, 'e2e/shared/harness.cjs'));
  const raw = [
    'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
    'password=SuperSecret123!',
    'url=http://192.168.1.17:19106/bucket/obj?X-Amz-Signature=deadbeef1234&X-Amz-Credential=minio%2F2026',
  ].join('\n');

  const safe = harness.redactSensitiveText(raw);
  assert.ok(!safe.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(!safe.includes('SuperSecret123!'));
  assert.ok(!safe.includes('deadbeef1234'));
  assert.match(safe, /Bearer \[REDACTED\]/);
  assert.match(safe, /X-Amz-Signature=\[REDACTED\]/);
});

test('Phase 0 RED/GREEN: assertLiveModeStatus fails closed on HTTP 503 instead of auto-switching to mock', () => {
  const harness = require(path.join(__dirname, 'e2e/shared/harness.cjs'));
  assert.throws(
    () => harness.assertLiveEndpointReady('M01', 503, { mode: 'LIVE' }),
    /LIVE_ENDPOINT_BLOCKED_503/,
  );
  assert.equal(harness.assertLiveEndpointReady('M16', 200, { mode: 'LIVE' }), 'READY');
  assert.equal(harness.assertLiveEndpointReady('C-01b', 503, { mode: 'LIVE', expect503: true }), 'EXPECTED_503');
});
