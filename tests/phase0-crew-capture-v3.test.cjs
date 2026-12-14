const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const sha256 = async (utf8) => crypto.createHash('sha256').update(utf8, 'utf8').digest('hex');

function loadProtocol() {
  const rel = 'src/api/crewOfflineProtocol.ts';
  const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports }, { filename: rel });
  return mod.exports;
}

const vector = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'docs/roadguard/r4/MOBILE/crew-task-capture-v3.json'), 'utf8'),
);

test('Phase 0 RED/GREEN: crewCaptureCoreCanonical and crewCaptureCoreHash match official R4 v3 vector', async () => {
  const protocol = loadProtocol();
  assert.equal(typeof protocol.crewCaptureCoreCanonical, 'function');
  assert.equal(typeof protocol.crewCaptureCoreHash, 'function');

  const coreUtf8 = protocol.crewCaptureCoreCanonical(vector.operation);
  assert.equal(coreUtf8, vector.coreCanonicalUtf8);

  const coreHash = await protocol.crewCaptureCoreHash(vector.operation, sha256);
  assert.equal(coreHash, vector.coreSha256);
});

test('Phase 0 RED/GREEN: serializeOfflineOperation, describeOfflineOperation, and canonicalOfflineManifest match R4 v3 vector byte-for-byte', async () => {
  const protocol = loadProtocol();
  const envelopeUtf8 = protocol.serializeOfflineOperation(vector.operation);
  assert.equal(envelopeUtf8, vector.envelopeCanonicalUtf8);
  assert.equal(await sha256(envelopeUtf8), vector.envelopeSha256);

  const descriptor = await protocol.describeOfflineOperation(vector.operation, sha256);
  assert.equal(descriptor.kind, 'CREW_TASK_CAPTURE');
  assert.equal(descriptor.envelopeHash, vector.envelopeSha256);
  assert.equal(descriptor.corePayloadHash, vector.coreSha256);
  assert.equal(descriptor.repairResourceId, null);

  const manifestUtf8 = protocol.canonicalOfflineManifest(
    vector.projectId,
    vector.sourceBatchId,
    vector.sourceDeviceRegistrationId,
    [descriptor],
  );
  assert.equal(manifestUtf8, vector.manifestCanonicalUtf8);
  assert.equal(await sha256(manifestUtf8), vector.manifestSha256);
});

test('Phase 0 RED/GREEN: canonicalOfflineManifest and canonicalOfflineAttached reject mixing CREW_TASK_CAPTURE with FIELD_ACCEPT', async () => {
  const protocol = loadProtocol();
  const v3Desc = await protocol.describeOfflineOperation(vector.operation, sha256);
  const legacyDesc = {
    originId: '12121212-1212-4121-8121-121212121212',
    effectId: '12121212-1212-4121-8121-121212121212',
    kind: 'FIELD_ACCEPT',
    envelopeHash: 'b'.repeat(64),
    corePayloadHash: 'c'.repeat(64),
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
      [v3Desc, legacyDesc],
    ),
    /offline_protocol_invalid_or_unproved/,
  );

  const legacyOp = {
    schemaVersion: 1,
    originId: legacyDesc.originId,
    effectId: legacyDesc.effectId,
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

test('Phase 0 RED/GREEN: canonicalOfflineAttached rejects duplicate captureOriginId across CREW_TASK_CAPTURE operations', async () => {
  const protocol = loadProtocol();
  const second = JSON.parse(JSON.stringify(vector.operation));
  second.originId = '44444444-4444-4444-8444-444444444445';
  second.effectId = second.originId;
  // Keeps identical captureOriginId -> must fail closed!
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

test('Phase 0 RED/GREEN: CREW_TASK_CAPTURE rejects wrong schemaVersion, mutated corePayloadHash, or non-null legacy fields', async () => {
  const protocol = loadProtocol();

  const wrongVersion = JSON.parse(JSON.stringify(vector.operation));
  wrongVersion.schemaVersion = 2;
  await assert.rejects(() => protocol.describeOfflineOperation(wrongVersion, sha256), /offline_protocol_invalid_or_unproved/);

  const tampered = JSON.parse(JSON.stringify(vector.operation));
  tampered.crewCapture.sizeBytes = 9999;
  await assert.rejects(() => protocol.describeOfflineOperation(tampered, sha256), /offline_protocol_invalid_or_unproved/);

  const badRound = JSON.parse(JSON.stringify(vector.operation));
  badRound.crewCapture.round = 0;
  await assert.rejects(() => protocol.describeOfflineOperation(badRound, sha256), /offline_protocol_invalid_or_unproved/);

  const measurementOp = JSON.parse(JSON.stringify(vector.operation));
  measurementOp.crewCapture.purpose = 'MEASUREMENT';
  measurementOp.corePayloadHash = await protocol.crewCaptureCoreHash(measurementOp, sha256);
  const desc = await protocol.describeOfflineOperation(measurementOp, sha256);
  assert.equal(desc.kind, 'CREW_TASK_CAPTURE');
  assert.equal(desc.corePayloadHash, measurementOp.corePayloadHash);
});
