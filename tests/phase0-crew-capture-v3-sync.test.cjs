const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const vector = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'docs', 'roadguard', 'r4', 'MOBILE', 'crew-task-capture-v3.json'), 'utf8'),
);
const sha256 = async (utf8) => crypto.createHash('sha256').update(utf8, 'utf8').digest('hex');

function loadTsModule(rel, mocks) {
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, {
    module: mod,
    exports: mod.exports,
    require: (name) => {
      if (Object.prototype.hasOwnProperty.call(mocks, name)) return mocks[name];
      return require(name);
    },
  }, { filename: rel });
  return mod.exports;
}

function makeHarness(overrides = {}) {
  const protocol = loadTsModule('src/api/crewOfflineProtocol.ts', {});
  const identity = {
    actor: vector.operation.originalActorId,
    role: 'REPAIR_CREW',
    environment: 'http://192.168.1.17:18106/api/v1',
    scope: 'session-a',
  };
  let rows = [];
  let uuidSeq = 1;
  const dispatched = [];
  const serverBatchId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const canonicalSourceId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  const validReceipt = () => ({
    batchId: serverBatchId,
    localQueueInstruction: 'KEEP_UNACKNOWLEDGED_OR_CONFLICTED_ITEMS',
    items: [
      {
        originId: vector.operation.originId,
        kind: 'CREW_TASK_CAPTURE',
        state: 'COMMITTED',
        code: null,
        effectId: vector.operation.effectId,
        canonicalOriginId: canonicalSourceId,
        durableAcknowledgment: true,
        serverReceivedAt: '2026-12-14T01:05:00+00:00',
        outcome: {
          captureOriginId: vector.operation.crewCapture.captureOriginId,
          clientResultId: vector.operation.crewCapture.clientResultId,
        },
      },
    ],
  });

  const journal = {
    list: async () => rows.map((r) => JSON.parse(JSON.stringify(r))),
    prepare: async (intent) => {
      const rec = { ...intent, schema: 1, phase: 'PREPARED', receipt: null, verifiedItems: [] };
      rows.push(rec);
      return JSON.parse(JSON.stringify(rec));
    },
    transition: async (old, phase, receipt) => {
      const idx = rows.findIndex((r) => r.id === old.id);
      if (idx < 0) throw new Error('missing_record');
      const next = { ...rows[idx], phase, receipt: receipt !== undefined ? receipt : rows[idx].receipt };
      rows[idx] = next;
      return JSON.parse(JSON.stringify(next));
    },
    checkpoint: async (old, items) => {
      const idx = rows.findIndex((r) => r.id === old.id);
      if (idx < 0) throw new Error('missing_record');
      const next = { ...rows[idx], verifiedItems: [...(rows[idx].verifiedItems ?? []), ...items] };
      rows[idx] = next;
      return JSON.parse(JSON.stringify(next));
    },
  };

  const device = {
    id: vector.sourceDeviceRegistrationId,
    actorId: identity.actor,
    deviceId: vector.operation.sourceDeviceId,
    revision: 1,
    role: 'RepairCrew',
    signingPublicKey: 'pub-sign',
    encryptionPublicKey: 'pub-enc',
    keyFingerprint: 'fp',
    registeredAt: '2026-12-14T00:00:00Z',
    revokedAt: null,
  };

  const native = {
    publicKeys: async () => ({ signingPublicKey: 'pub-sign', encryptionPublicKey: 'pub-enc' }),
    signManifest: async () => 'A'.repeat(86) + '==',
    verifyManifest: async () => true,
  };

  let dispatchHandler = overrides.dispatchHandler ?? (async (rec) => {
    dispatched.push({ body: rec.body, key: rec.key, path: rec.path });
    return journal.transition(rec, 'RECEIVED', validReceipt());
  });
  let readbackHandler = overrides.readbackHandler ?? (async () => validReceipt());

  const mod = loadTsModule('src/offline/crewCaptureV3Sync.ts', {
    '../api/crewSafetyWorkflow': { crewReadGuard: overrides.crewReadGuard ?? (() => {}) },
    '../api/crewOfflineJournal': {
      openOfflineJournal: async () => journal,
      sameOfflinePartition: (a, b) => a.actor === b.actor && a.environment === b.environment,
    },
    '../api/crewOfflineProtocol': protocol,
    '../api/crewOfflineCrypto': { offlineP1363: () => {} },
    '../api/crewOfflineWorkflow': {
      dispatchOfflineIntent: async (rec) => dispatchHandler(rec),
      readOfflineResource: async (_auth, _proj, kind, id) => readbackHandler(kind, id),
      validateDevice: () => {},
      validateBatch: (b) => {
        if (!b || !b.batchId || !Array.isArray(b.items) || !b.items.length) throw new Error('offline_batch_receipt_invalid');
      },
      offlineProjectPath: (p) => `/projects/${p}/offline`,
      requireOfflineNativeAcceptance: async () => {},
    },
    '../api/crewOfflineDevice': {
      inspectOfflineDevice: async () => ({ deviceId: vector.operation.sourceDeviceId, capability: { available: true } }),
      deviceBinding: (_id, devId) => devId,
      readLocalOfflineSources: async () => ({ device, snapshots: [] }),
      crewOfflineNative: () => native,
    },
    '../utils/uuid': {
      uuidv4: () => `10000000-0000-4000-8000-${String(uuidSeq++).padStart(12, '0')}`,
    },
  });

  return { mod, identity, journal, rows, dispatched, validReceipt, setDispatch: (fn) => { dispatchHandler = fn; }, setReadback: (fn) => { readbackHandler = fn; } };
}

test('Phase 0.1 RED/GREEN: prepareSignedCrewCaptureBatch signs v3 batch durably, rejects legacy FIELD_ACCEPT and duplicate pending captureOriginId', async () => {
  const h = makeHarness();

  // Legacy FIELD_ACCEPT must be rejected by v3 path
  await assert.rejects(
    () => h.mod.prepareSignedCrewCaptureBatch(
      h.identity,
      vector.projectId,
      vector.sourceDeviceRegistrationId,
      [{ ...vector.operation, schemaVersion: 1, kind: 'FIELD_ACCEPT', crewCapture: null }],
      sha256,
    ),
    /offline_capture_v3_source_invalid/,
  );

  // Valid v3 batch prepares cleanly with isolated proof.kind
  const prepared = await h.mod.prepareSignedCrewCaptureBatch(
    h.identity,
    vector.projectId,
    vector.sourceDeviceRegistrationId,
    [vector.operation],
    sha256,
  );
  assert.equal(prepared.phase, 'PREPARED');
  assert.equal(prepared.proof.kind, 'signed-crew-capture-v3-batch');
  assert.equal(prepared.path, `/projects/${vector.projectId}/offline/sync`);

  // Preparing another pending v3 batch with same captureOriginId must fail closed
  const second = JSON.parse(JSON.stringify(vector.operation));
  second.originId = '44444444-4444-4444-8444-444444444445';
  second.effectId = second.originId;
  await assert.rejects(
    () => h.mod.prepareSignedCrewCaptureBatch(
      h.identity,
      vector.projectId,
      vector.sourceDeviceRegistrationId,
      [second],
      sha256,
    ),
    /offline_capture_v3_duplicate_pending/,
  );
});

test('Phase 0.1 RED/GREEN: sendSignedCrewCaptureBatch reconciles via GET /batches/{id} and verifies captureOriginId + clientResultId', async () => {
  const h = makeHarness();
  const prepared = await h.mod.prepareSignedCrewCaptureBatch(
    h.identity,
    vector.projectId,
    vector.sourceDeviceRegistrationId,
    [vector.operation],
    sha256,
  );

  let readbackCalls = 0;
  h.setReadback(async (kind, id) => {
    readbackCalls += 1;
    assert.equal(kind, 'batches');
    assert.equal(id, 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
    return h.validReceipt();
  });

  const reconciled = await h.mod.sendSignedCrewCaptureBatch(prepared, h.identity);
  assert.equal(reconciled.phase, 'RECONCILED');
  assert.equal(readbackCalls, 1);
  assert.equal(reconciled.verifiedItems.length, 1);
  assert.equal(reconciled.verifiedItems[0].kind, 'CREW_TASK_CAPTURE');
});

test('Phase 0.1 RED/GREEN: sendSignedCrewCaptureBatch preserves exact bytes/key on 503/uncertain and rejects readback outcome mismatch', async () => {
  const h = makeHarness();
  const prepared = await h.mod.prepareSignedCrewCaptureBatch(
    h.identity,
    vector.projectId,
    vector.sourceDeviceRegistrationId,
    [vector.operation],
    sha256,
  );

  // First attempt hits 503 -> moves to UNKNOWN_OUTCOME, preserves exact body + key
  let attempt = 0;
  h.setDispatch(async (rec) => {
    attempt += 1;
    h.dispatched.push({ body: rec.body, key: rec.key, path: rec.path });
    if (attempt === 1) {
      await h.journal.transition(rec, 'UNKNOWN_OUTCOME');
      throw Object.assign(new Error('service_unavailable'), { response: { status: 503 } });
    }
    return h.journal.transition(rec, 'RECEIVED', h.validReceipt());
  });

  await assert.rejects(() => h.mod.sendSignedCrewCaptureBatch(prepared, h.identity), /service_unavailable/);

  // Tampered readback outcome.captureOriginId MUST fail closed without RECONCILED
  h.setReadback(async () => {
    const bad = h.validReceipt();
    bad.items[0].outcome.captureOriginId = '99999999-9999-4999-8999-999999999991';
    return bad;
  });

  const afterFailure = (await h.journal.list())[0];
  assert.equal(afterFailure.phase, 'UNKNOWN_OUTCOME');
  await assert.rejects(() => h.mod.sendSignedCrewCaptureBatch(afterFailure, h.identity), /offline_capture_v3_readback_mismatch/);

  // Exact replay used identical body and Idempotency-Key
  assert.equal(h.dispatched.length, 2);
  assert.equal(h.dispatched[0].body, h.dispatched[1].body);
  assert.equal(h.dispatched[0].key, h.dispatched[1].key);
});
