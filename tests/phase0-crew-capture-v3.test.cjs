const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const vectorPath = path.join(__dirname, '..', 'docs', 'roadguard', 'r4', 'MOBILE', 'crew-task-capture-v3.json');
const vector = JSON.parse(fs.readFileSync(vectorPath, 'utf8'));

function loadProtocol() {
  const rel = 'src/api/crewOfflineProtocol.ts';
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require }, { filename: rel });
  return mod.exports;
}

const sha256 = async (utf8) => crypto.createHash('sha256').update(utf8, 'utf8').digest('hex');

async function cloneAndHash(protocol, mutate) {
  const op = JSON.parse(JSON.stringify(vector.operation));
  mutate(op);
  op.corePayloadHash = await protocol.crewCaptureCoreHash(op, sha256);
  return op;
}

test('Phase 0.1: crewCaptureCoreCanonical and crewCaptureCoreHash match official R4 v3 vector', async () => {
  const protocol = loadProtocol();
  const coreCanonical = protocol.crewCaptureCoreCanonical(vector.operation);
  assert.equal(coreCanonical, vector.coreCanonicalUtf8);
  const coreHash = await protocol.crewCaptureCoreHash(vector.operation, sha256);
  assert.equal(coreHash, vector.coreSha256);
});

test('Phase 0.1: serializeOfflineOperation, describeOfflineOperation, and canonicalOfflineManifest match R4 v3 vector byte-for-byte', async () => {
  const protocol = loadProtocol();
  const envelopeCanonical = protocol.serializeOfflineOperation(vector.operation);
  assert.equal(envelopeCanonical, vector.envelopeCanonicalUtf8);
  assert.equal(await sha256(envelopeCanonical), vector.envelopeSha256);

  const descriptor = await protocol.describeOfflineOperation(vector.operation, sha256);
  assert.equal(descriptor.kind, 'CREW_TASK_CAPTURE');
  assert.equal(descriptor.envelopeHash, vector.envelopeSha256);
  assert.equal(descriptor.corePayloadHash, vector.coreSha256);
  assert.equal(descriptor.repairResourceId, null);

  const manifestCanonical = protocol.canonicalOfflineManifest(
    vector.projectId,
    vector.sourceBatchId,
    vector.sourceDeviceRegistrationId,
    [descriptor],
  );
  assert.equal(manifestCanonical, vector.manifestCanonicalUtf8);
  assert.equal(await sha256(manifestCanonical), vector.manifestSha256);
});

test('Phase 0.1: canonicalOfflineManifest and canonicalOfflineAttached reject mixing CREW_TASK_CAPTURE with FIELD_ACCEPT', async () => {
  const protocol = loadProtocol();
  const captureDesc = await protocol.describeOfflineOperation(vector.operation, sha256);
  const legacyDesc = {
    originId: '44444444-4444-4444-8444-444444444445',
    effectId: '44444444-4444-4444-8444-444444444445',
    kind: 'FIELD_ACCEPT',
    envelopeHash: 'a'.repeat(64),
    corePayloadHash: 'b'.repeat(64),
    taskId: vector.operation.taskId,
    assignmentId: vector.operation.assignmentId,
    snapshotId: vector.operation.snapshotId,
    repairResourceId: null,
  };

  assert.throws(
    () => protocol.canonicalOfflineManifest(
      vector.projectId,
      vector.sourceBatchId,
      vector.sourceDeviceRegistrationId,
      [captureDesc, legacyDesc],
    ),
    /offline_protocol_invalid_or_unproved/,
  );

  const legacyOp = {
    schemaVersion: 1,
    originId: '44444444-4444-4444-8444-444444444445',
    effectId: '44444444-4444-4444-8444-444444444445',
    kind: 'FIELD_ACCEPT',
    originalActorId: vector.operation.originalActorId,
    sourceDeviceId: vector.operation.sourceDeviceId,
    snapshotId: vector.operation.snapshotId,
    taskId: vector.operation.taskId,
    assignmentId: vector.operation.assignmentId,
    taskVersion: vector.operation.taskVersion,
    corePayloadHash: 'c'.repeat(64),
    dependencies: [],
    claimedFinishedAt: null,
    fieldStart: null,
    fieldSubmission: null,
    repair: null,
    fieldAction: { reason: 'accepted', assignedToUserId: null, handover: null },
  };
  legacyOp.corePayloadHash = await protocol.fieldCoreHash(legacyOp, sha256);

  await assert.rejects(
    () => protocol.canonicalOfflineAttached(
      vector.sourceBatchId,
      vector.sourceDeviceRegistrationId,
      [vector.operation, legacyOp],
      'base64-sig-fixture',
      sha256,
    ),
    /offline_protocol_invalid_or_unproved/,
  );
});

test('Phase 0.1: canonicalOfflineAttached rejects duplicate captureOriginId across CREW_TASK_CAPTURE operations', async () => {
  const protocol = loadProtocol();
  const second = JSON.parse(JSON.stringify(vector.operation));
  second.originId = '44444444-4444-4444-8444-444444444445';
  second.effectId = second.originId;
  await assert.rejects(
    () => protocol.canonicalOfflineAttached(
      vector.sourceBatchId,
      vector.sourceDeviceRegistrationId,
      [vector.operation, second],
      'base64-sig-fixture',
      sha256,
    ),
    /offline_protocol_invalid_or_unproved/,
  );
});

test('Phase 0.1 RED/GREEN: CREW_TASK_CAPTURE v3 matches BE OfflineWorkflowEngine.cs envelope constraints', async () => {
  const protocol = loadProtocol();

  const wrongVersion = JSON.parse(JSON.stringify(vector.operation));
  wrongVersion.schemaVersion = 2;
  await assert.rejects(() => protocol.describeOfflineOperation(wrongVersion, sha256), /offline_protocol_invalid_or_unproved/);

  const tampered = JSON.parse(JSON.stringify(vector.operation));
  tampered.crewCapture.sizeBytes = 9999;
  await assert.rejects(() => protocol.describeOfflineOperation(tampered, sha256), /offline_protocol_invalid_or_unproved/);

  // Non-null claimedFinishedAt must fail (OfflineWorkflowEngine.cs:88)
  const withClaimedFinished = await cloneAndHash(protocol, (op) => {
    op.claimedFinishedAt = '2026-12-14T01:05:00+00:00';
  });
  await assert.rejects(() => protocol.describeOfflineOperation(withClaimedFinished, sha256), /offline_protocol_invalid_or_unproved/);

  // Non-empty dependencies must fail (OfflineWorkflowEngine.cs:89)
  const withDeps = await cloneAndHash(protocol, (op) => {
    op.dependencies = ['55555555-5555-4555-8555-555555555556'];
  });
  await assert.rejects(() => protocol.describeOfflineOperation(withDeps, sha256), /offline_protocol_invalid_or_unproved/);

  // originId === clientResultId must fail (OfflineWorkflowEngine.cs:89)
  const sameOriginAndResult = await cloneAndHash(protocol, (op) => {
    op.crewCapture.clientResultId = op.originId;
  });
  await assert.rejects(() => protocol.describeOfflineOperation(sameOriginAndResult, sha256), /offline_protocol_invalid_or_unproved/);
});

test('Phase 0.1 RED/GREEN: ValidCrewCapture enforces BEFORE/AFTER only, mediaType, sizeBytes <= 20MiB, and capturedAt != default', async () => {
  const protocol = loadProtocol();

  // Reject MEASUREMENT / VERIFICATION / SURVEY / EVIDENCE (BE allows ONLY BEFORE or AFTER)
  for (const badPurpose of ['MEASUREMENT', 'VERIFICATION', 'SURVEY', 'EVIDENCE', 'before']) {
    const op = await cloneAndHash(protocol, (o) => { o.crewCapture.purpose = badPurpose; });
    await assert.rejects(() => protocol.describeOfflineOperation(op, sha256), /offline_protocol_invalid_or_unproved/, `purpose=${badPurpose} must fail`);
  }

  // Accept image/jpeg and image/png; reject image/webp or others
  const jpegOp = await cloneAndHash(protocol, (o) => { o.crewCapture.mediaType = 'image/jpeg'; });
  const jpegDesc = await protocol.describeOfflineOperation(jpegOp, sha256);
  assert.equal(jpegDesc.kind, 'CREW_TASK_CAPTURE');

  for (const badMime of ['image/webp', 'image/heic', 'application/octet-stream', 'IMAGE/JPEG']) {
    const op = await cloneAndHash(protocol, (o) => { o.crewCapture.mediaType = badMime; });
    await assert.rejects(() => protocol.describeOfflineOperation(op, sha256), /offline_protocol_invalid_or_unproved/, `mediaType=${badMime} must fail`);
  }

  // SizeBytes must be 1 .. 20 * 1024 * 1024
  const maxAllowed = await cloneAndHash(protocol, (o) => { o.crewCapture.sizeBytes = 20 * 1024 * 1024; });
  assert.equal((await protocol.describeOfflineOperation(maxAllowed, sha256)).kind, 'CREW_TASK_CAPTURE');

  const overMax = await cloneAndHash(protocol, (o) => { o.crewCapture.sizeBytes = 20 * 1024 * 1024 + 1; });
  await assert.rejects(() => protocol.describeOfflineOperation(overMax, sha256), /offline_protocol_invalid_or_unproved/);

  const zeroSize = await cloneAndHash(protocol, (o) => { o.crewCapture.sizeBytes = 0; });
  await assert.rejects(() => protocol.describeOfflineOperation(zeroSize, sha256), /offline_protocol_invalid_or_unproved/);

  // Round <= 0 must fail
  const badRound = await cloneAndHash(protocol, (o) => { o.crewCapture.round = 0; });
  await assert.rejects(() => protocol.describeOfflineOperation(badRound, sha256), /offline_protocol_invalid_or_unproved/);

  // Default DateTimeOffset (0001-01-01T00:00:00Z) must fail
  const defaultCapturedAt = await cloneAndHash(protocol, (o) => { o.crewCapture.capturedAt = '0001-01-01T00:00:00+00:00'; });
  await assert.rejects(() => protocol.describeOfflineOperation(defaultCapturedAt, sha256), /offline_protocol_invalid_or_unproved/);
});

test('Phase 0.1 RED/GREEN: ValidCrewCapture enforces GPS bounds, accuracy 0..60, BEFORE requires GPS, AFTER allows all-null or all-valid, rejects partial GPS', async () => {
  const protocol = loadProtocol();

  // AFTER with all-null GPS is valid
  const afterAllNull = await cloneAndHash(protocol, (o) => {
    o.crewCapture.purpose = 'AFTER';
    o.crewCapture.latitude = null;
    o.crewCapture.longitude = null;
    o.crewCapture.accuracyMeters = null;
  });
  assert.equal((await protocol.describeOfflineOperation(afterAllNull, sha256)).kind, 'CREW_TASK_CAPTURE');

  // AFTER with all-valid GPS at boundaries (0 and 60) is valid
  const afterBoundary = await cloneAndHash(protocol, (o) => {
    o.crewCapture.purpose = 'AFTER';
    o.crewCapture.latitude = -90;
    o.crewCapture.longitude = 180;
    o.crewCapture.accuracyMeters = 60;
  });
  assert.equal((await protocol.describeOfflineOperation(afterBoundary, sha256)).kind, 'CREW_TASK_CAPTURE');

  // BEFORE with all-null GPS MUST FAIL
  const beforeAllNull = await cloneAndHash(protocol, (o) => {
    o.crewCapture.purpose = 'BEFORE';
    o.crewCapture.latitude = null;
    o.crewCapture.longitude = null;
    o.crewCapture.accuracyMeters = null;
  });
  await assert.rejects(() => protocol.describeOfflineOperation(beforeAllNull, sha256), /offline_protocol_invalid_or_unproved/);

  // Partial GPS missing each field individually MUST FAIL for both BEFORE and AFTER
  const partialCases = [
    { purpose: 'BEFORE', latitude: null, longitude: 106.7, accuracyMeters: 6 },
    { purpose: 'BEFORE', latitude: 10.77, longitude: null, accuracyMeters: 6 },
    { purpose: 'BEFORE', latitude: 10.77, longitude: 106.7, accuracyMeters: null },
    { purpose: 'AFTER', latitude: null, longitude: 106.7, accuracyMeters: 6 },
    { purpose: 'AFTER', latitude: 10.77, longitude: null, accuracyMeters: 6 },
    { purpose: 'AFTER', latitude: 10.77, longitude: 106.7, accuracyMeters: null },
    { purpose: 'AFTER', latitude: 10.77, longitude: null, accuracyMeters: null },
    { purpose: 'AFTER', latitude: null, longitude: 106.7, accuracyMeters: null },
    { purpose: 'AFTER', latitude: null, longitude: null, accuracyMeters: 6 },
  ];
  for (const tc of partialCases) {
    const op = await cloneAndHash(protocol, (o) => {
      o.crewCapture.purpose = tc.purpose;
      o.crewCapture.latitude = tc.latitude;
      o.crewCapture.longitude = tc.longitude;
      o.crewCapture.accuracyMeters = tc.accuracyMeters;
    });
    await assert.rejects(
      () => protocol.describeOfflineOperation(op, sha256),
      /offline_protocol_invalid_or_unproved/,
      `partial GPS ${JSON.stringify(tc)} must fail`,
    );
  }

  // Out-of-range lat/lon/accuracy MUST FAIL
  const rangeCases = [
    { latitude: 90.0001, longitude: 106.7, accuracyMeters: 6 },
    { latitude: -90.0001, longitude: 106.7, accuracyMeters: 6 },
    { latitude: 10.77, longitude: 180.0001, accuracyMeters: 6 },
    { latitude: 10.77, longitude: -180.0001, accuracyMeters: 6 },
    { latitude: 10.77, longitude: 106.7, accuracyMeters: -0.01 },
    { latitude: 10.77, longitude: 106.7, accuracyMeters: 60.0001 },
  ];
  for (const tc of rangeCases) {
    const op = await cloneAndHash(protocol, (o) => {
      o.crewCapture.latitude = tc.latitude;
      o.crewCapture.longitude = tc.longitude;
      o.crewCapture.accuracyMeters = tc.accuracyMeters;
    });
    await assert.rejects(
      () => protocol.describeOfflineOperation(op, sha256),
      /offline_protocol_invalid_or_unproved/,
      `out-of-range GPS ${JSON.stringify(tc)} must fail`,
    );
  }
});
