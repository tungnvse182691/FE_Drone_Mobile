const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');
const { withTestFixture } = require('./helpers/test-fixture.cjs');

const vector = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'docs', 'roadguard', 'r4', 'MOBILE', 'crew-task-capture-v3.json'), 'utf8'),
);
const sha256 = async (utf8) => crypto.createHash('sha256').update(utf8, 'utf8').digest('hex');

function loadTsModule(rel, deps) {
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, {
    module: mod,
    exports: mod.exports,
    require: (name) => (Object.prototype.hasOwnProperty.call(deps, name) ? deps[name] : undefined),
    Date,
    URL,
    setTimeout,
    clearTimeout,
  }, { filename: rel });
  return mod.exports;
}

function makeRealSqliteHarness(dbFile = ':memory:', openDatabase = (f) => new DatabaseSync(f)) {
  let raw = openDatabase(dbFile);
  const ensureSchema = (conn) => {
    conn.exec('CREATE TABLE IF NOT EXISTS local_draft(id TEXT PRIMARY KEY,kind TEXT,payload TEXT,created_at TEXT,updated_at TEXT)');
  };
  ensureSchema(raw);

  // Real SQLite adapter with exclusive transaction queue (mirrors expo-sqlite serialization)
  let txQueue = Promise.resolve();
  const db = {
    getAllAsync: async (sql, ...params) => raw.prepare(sql).all(...params),
    getFirstAsync: async (sql, ...params) => raw.prepare(sql).get(...params),
    runAsync: async (sql, ...params) => raw.prepare(sql).run(...params),
    withExclusiveTransactionAsync: async (fn) => {
      let release;
      const prev = txQueue;
      txQueue = new Promise((r) => { release = r; });
      await prev;
      raw.exec('BEGIN IMMEDIATE');
      try {
        const res = await fn(db);
        raw.exec('COMMIT');
        return res;
      } catch (e) {
        try { raw.exec('ROLLBACK'); } catch { /* ignore */ }
        throw e;
      } finally {
        release();
      }
    },
  };

  const identityA = {
    actor: vector.operation.originalActorId,
    role: 'REPAIR_CREW',
    environment: 'http://192.168.1.17:18106/api/v1',
    scope: 'session-A',
    partition: `h01:${JSON.stringify(['http://192.168.1.17:18106/api/v1', vector.operation.originalActorId, 'REPAIR_CREW'])}`,
  };
  let currentIdentity = identityA;
  let uuidSeq = 1;
  let signCalls = 0;
  let signDelayMs = 0;
  const dispatched = [];
  const serverBatchId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const canonicalSourceId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

  const sameQueueIdentity = (a, b = currentIdentity) =>
    !!b && ['actor', 'role', 'environment', 'scope', 'partition'].every((k) => a[k] === b[k]);

  const protocol = loadTsModule('src/api/crewOfflineProtocol.ts', {});
  const crewApiStub = {
    isCrewResourceId: (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) && v !== '00000000-0000-0000-0000-000000000000',
    isRepairItemVersion: (v) => typeof v === 'string' && /^[A-Za-z0-9+/]{10}[AEIMQUYcgkosw048]=$/.test(v),
  };
  const dbDep = {
    openDatabase: () => db,
    initDatabase: async () => {},
    saveDraft: async (tx, id, kind, payload) =>
      tx.runAsync('INSERT OR REPLACE INTO local_draft(id,kind,payload,created_at,updated_at) VALUES (?,?,?,?,?)',
        id, kind, JSON.stringify(payload), new Date().toISOString(), new Date().toISOString()),
  };
  const repairDraft = loadTsModule('src/api/crewRepairDraft.ts', {
    './crewOfflineProtocol': protocol,
    './crewApi': crewApiStub,
    '../offline/database': dbDep,
    '../offline/upload-queue': { currentQueueIdentity: () => currentIdentity, sameQueueIdentity },
    './crewSafetyWorkflow': { crewReadGuard: () => {} },
    '../store/auth': {},
    './client': {},
    './crewFieldDraft': {},
    '../utils/uuid': { uuidv4: () => `30000000-0000-4000-8000-${String(uuidSeq++).padStart(12, '0')}` },
  });
  const normalState = loadTsModule('src/api/crewNormalOfflineState.ts', {
    './crewOfflineProtocol': protocol,
  });
  const p1Contract = loadTsModule('src/api/crewFastTrackP1Contract.ts', {
    './crewApi': crewApiStub,
  });

  // REAL openOfflineJournal using real node:sqlite!
  const journalMod = loadTsModule('src/api/crewOfflineJournal.ts', {
    '../offline/database': dbDep,
    '../offline/upload-queue': {
      currentQueueIdentity: () => currentIdentity,
      sameQueueIdentity,
    },
    './crewRepairDraft': repairDraft,
    './crewOfflineProtocol': protocol,
    './crewNormalOfflineState': normalState,
    './crewFastTrackP1Contract': p1Contract,
  });

  const validReceipt = (op = vector.operation) => ({
    batchId: serverBatchId,
    localQueueInstruction: 'KEEP_UNACKNOWLEDGED_OR_CONFLICTED_ITEMS',
    items: [
      {
        originId: op.originId,
        kind: 'CREW_TASK_CAPTURE',
        state: 'COMMITTED',
        code: null,
        effectId: op.effectId,
        canonicalOriginId: canonicalSourceId,
        durableAcknowledgment: true,
        serverReceivedAt: '2026-12-14T01:05:00+00:00',
        outcome: {
          captureOriginId: op.crewCapture.captureOriginId,
          clientResultId: op.crewCapture.clientResultId,
        },
      },
    ],
  });

  let httpPostHandler = async (url, body, config) => {
    dispatched.push({ url, body, key: config?.headers?.['Idempotency-Key'] });
    return { status: 200, data: validReceipt() };
  };
  let httpGetHandler = async () => ({ status: 200, data: validReceipt() });

  const crewReadGuard = (owner) => {
    if (!sameQueueIdentity(owner)) throw Error('offline_session_changed');
  };

  const nativeMock = {
    installationId: async () => vector.operation.sourceDeviceId,
    capability: async () => ({
      available: true,
      apiLevel: 34,
      securityProfile: 'HARDWARE_PROTECTED',
      storageUsable: true,
      keysetStatus: 'READY',
      existingKeysUsable: true,
      signingUsable: true,
      agreementUsable: true,
      securityLevel: { signing: 'TRUSTED_ENVIRONMENT', agreement: 'TRUSTED_ENVIRONMENT' },
    }),
    publicKeys: async () => ({ signingPublicKey: 'pub-sign', encryptionPublicKey: 'pub-enc' }),
    signManifest: async () => {
      signCalls += 1;
      if (signDelayMs > 0) await new Promise((r) => setTimeout(r, signDelayMs));
      return 'A'.repeat(86) + '==';
    },
    verifyManifest: async () => true,
  };

  const workflowMod = loadTsModule('src/api/crewOfflineWorkflow.ts', {
    './client': {
      apiClient: {
        post: async (url, body, config) => httpPostHandler(url, body, config),
        get: async (url) => httpGetHandler(url),
      },
    },
    './crewSafetyWorkflow': { crewReadGuard },
    './crewApi': crewApiStub,
    './crewOfflineJournal': journalMod,
    '../../modules/roadguard-offline-crypto': {
      offlineNative: nativeMock,
      offlineQaNativeFor: () => null,
      offlineQaWrappedSoftwareAllowed: () => false,
      unavailableCapability: { available: false },
    },
  });

  const deviceReceipt = {
    id: vector.sourceDeviceRegistrationId,
    projectId: vector.projectId,
    actorId: identityA.actor,
    deviceId: vector.operation.sourceDeviceId,
    revision: 1,
    role: 'RepairCrew',
    signingPublicKey: 'pub-sign',
    encryptionPublicKey: 'pub-enc',
    keyFingerprint: 'fp',
    registeredAt: '2026-12-14T00:00:00Z',
    revokedAt: null,
  };

  const snapshotReceipt = {
    id: vector.operation.snapshotId,
    taskId: vector.operation.taskId,
    assignmentId: vector.operation.assignmentId,
    originalActorId: identityA.actor,
    deviceRegistrationId: vector.sourceDeviceRegistrationId,
    taskVersion: vector.operation.taskVersion,
    assignmentHash: 'a'.repeat(64),
    contentHash: 'b'.repeat(64),
    downloadedAt: '2026-12-14T00:30:00+00:00',
    snapshot: {
      id: vector.operation.taskId,
      projectId: vector.projectId,
      assignmentId: vector.operation.assignmentId,
      originalActorId: identityA.actor,
      location: { lat: 10.77, lon: 106.701 },
      revisionId: vector.operation.crewCapture.revisionId,
      timeAnchorId: vector.operation.crewCapture.timeAnchorId,
      round: vector.operation.crewCapture.round,
      state: 'ACCEPTED',
      acceptedAt: '2026-12-14T00:40:00+00:00',
    },
  };

  const deviceMod = loadTsModule('src/api/crewOfflineDevice.ts', {
    './client': { apiClient: {} },
    './crewSafetyWorkflow': { crewReadGuard },
    './crewApi': crewApiStub,
    './crewOfflineCrypto': { offlineP1363: () => {}, offlineSigningPublicKey: () => {} },
    './crewOfflineJournal': journalMod,
    './crewOfflineWorkflow': workflowMod,
    '../utils/uuid': { uuidv4: () => `20000000-0000-4000-8000-${String(uuidSeq++).padStart(12, '0')}` },
  });

  const syncMod = loadTsModule('src/offline/crewCaptureV3Sync.ts', {
    '../api/crewSafetyWorkflow': { crewReadGuard },
    '../api/crewOfflineJournal': journalMod,
    '../api/crewOfflineProtocol': protocol,
    '../api/crewOfflineCrypto': { offlineP1363: () => {} },
    '../api/crewOfflineWorkflow': workflowMod,
    '../api/crewOfflineDevice': deviceMod,
    '../utils/uuid': { uuidv4: () => `10000000-0000-4000-8000-${String(uuidSeq++).padStart(12, '0')}` },
  });

  async function seedDeviceAndSnapshot(id = currentIdentity) {
    const j = await journalMod.openOfflineJournal(id, db);
    const enroll = await j.prepare({
      id: '90000000-0000-4000-8000-000000000001',
      identity: id,
      projectId: vector.projectId,
      path: `/projects/${vector.projectId}/offline/devices`,
      key: 'enroll-key-1',
      body: JSON.stringify({
        deviceId: vector.operation.sourceDeviceId,
        signingPublicKey: 'pub-sign',
        encryptionPublicKey: 'pub-enc',
      }),
      proof: { kind: 'enrollment', taskId: vector.operation.taskId, assignmentId: vector.operation.assignmentId, taskVersion: vector.operation.taskVersion },
    });
    const enrollInFlight = await j.transition(enroll, 'IN_FLIGHT');
    const enrollRecv = await j.transition(enrollInFlight, 'RECEIVED', deviceReceipt);
    await j.transition(enrollRecv, 'RECONCILED', deviceReceipt);

    const snap = await j.prepare({
      id: '90000000-0000-4000-8000-000000000002',
      identity: id,
      projectId: vector.projectId,
      path: `/projects/${vector.projectId}/offline/snapshots`,
      key: 'snap-key-1',
      body: JSON.stringify({ deviceRegistrationId: vector.sourceDeviceRegistrationId, taskId: vector.operation.taskId }),
      proof: { kind: 'snapshot', assignmentId: vector.operation.assignmentId, taskVersion: vector.operation.taskVersion },
    });
    const snapInFlight = await j.transition(snap, 'IN_FLIGHT');
    const snapRecv = await j.transition(snapInFlight, 'RECEIVED', snapshotReceipt);
    await j.transition(snapRecv, 'RECONCILED', snapshotReceipt);
    return { enrollId: enroll.id, snapId: snap.id };
  }

  const defaultTaskSource = () => ({
    projectId: vector.projectId,
    taskId: vector.operation.taskId,
    assignmentId: vector.operation.assignmentId,
    snapshotId: vector.operation.snapshotId,
    taskVersion: vector.operation.taskVersion,
    revisionId: vector.operation.crewCapture.revisionId,
    timeAnchorId: vector.operation.crewCapture.timeAnchorId,
    round: vector.operation.crewCapture.round,
    state: 'ACCEPTED',
    acceptedAt: '2026-12-14T00:40:00+00:00',
  });

  return {
    db,
    get raw() { return raw; },
    restart: () => {
      raw.close();
      raw = openDatabase(dbFile);
      ensureSchema(raw);
    },
    close: () => { try { raw.close(); } catch { /* ignore */ } },
    identityA,
    getCurrent: () => currentIdentity,
    setCurrent: (next) => { currentIdentity = next; },
    switchSession: (scope = 'session-B') => {
      currentIdentity = { ...identityA, scope };
      return currentIdentity;
    },
    journalMod,
    syncMod,
    protocol,
    dispatched,
    getSignCalls: () => signCalls,
    setSignDelayMs: (ms) => { signDelayMs = ms; },
    setHttpPost: (fn) => { httpPostHandler = fn; },
    setHttpGet: (fn) => { httpGetHandler = fn; },
    validReceipt,
    seedDeviceAndSnapshot,
    defaultTaskSource,
    deviceReceipt,
  };
}

test('Phase 0.2 P0-01 RED/GREEN (real SQLite): PREPARED -> IN_FLIGHT -> RECEIVED -> checkpoint -> RECONCILED, queue notifications, restart readback, and legacy P1 stays isolated', withTestFixture('v3-p0-01', async (temp) => {
  const dbPath = path.join(temp.directory(), 'journal-p0-01.db');
  const h = makeRealSqliteHarness(dbPath, (f) => temp.openDatabase(f));
  try {
    await h.seedDeviceAndSnapshot();
    const events = [];
    const unsubscribe = h.journalMod.subscribeOfflineJournal(h.identityA, (rec) => {
      events.push({ kind: rec.proof.kind, phase: rec.phase, verified: rec.verifiedItems?.length ?? 0 });
    });

    const prepared = await h.syncMod.prepareSignedCrewCaptureBatch(
      h.identityA,
      vector.projectId,
      vector.sourceDeviceRegistrationId,
      [vector.operation],
      sha256,
      h.defaultTaskSource(),
    );
    assert.equal(prepared.phase, 'PREPARED');
    assert.equal(prepared.proof.kind, 'signed-crew-capture-v3-batch');

    const reconciled = await h.syncMod.sendSignedCrewCaptureBatch(prepared, h.identityA);
    assert.equal(reconciled.phase, 'RECONCILED');
    assert.equal(reconciled.verifiedItems.length, 1);
    assert.equal(reconciled.verifiedItems[0].kind, 'CREW_TASK_CAPTURE');

    // Queue notification MUST have fired for signed-crew-capture-v3-batch transitions
    assert.ok(events.some((e) => e.kind === 'signed-crew-capture-v3-batch' && e.phase === 'PREPARED'));
    assert.ok(events.some((e) => e.kind === 'signed-crew-capture-v3-batch' && e.phase === 'RECONCILED' && e.verified === 1));
    unsubscribe();

    // Close & reopen real SQLite file -> readback still decodes cleanly
    h.restart();
    const jAfter = await h.journalMod.openOfflineJournal(h.identityA, h.db);
    const listed = await jAfter.list();
    const persisted = listed.find((r) => r.id === prepared.id);
    assert.ok(persisted);
    assert.equal(persisted.phase, 'RECONCILED');
    assert.equal(persisted.verifiedItems[0].kind, 'CREW_TASK_CAPTURE');

    // Legacy signed-field-batch MUST STILL reject CREW_TASK_CAPTURE in verifiedItems
    const fakeLegacyPayload = JSON.stringify({
      ...persisted,
      proof: { ...persisted.proof, kind: 'signed-field-batch' },
    });
    assert.throws(() => h.journalMod.decodeOfflineJournalRecord(fakeLegacyPayload), /offline_checkpoint_invalid/);
  } finally {
    h.close();
  }
}));

test('Phase 0.2 P0-01 RED/GREEN (real SQLite): cross-session recovery requires confirmSession and blocks when device is revoked', withTestFixture('v3-p0-01-recovery', async (temp) => {
  const dbPath = path.join(temp.directory(), 'journal-recovery.db');
  const h = makeRealSqliteHarness(dbPath, (f) => temp.openDatabase(f));
  try {
    const { snapId } = await h.seedDeviceAndSnapshot();
    const prepared = await h.syncMod.prepareSignedCrewCaptureBatch(
      h.identityA,
      vector.projectId,
      vector.sourceDeviceRegistrationId,
      [vector.operation],
      sha256,
      h.defaultTaskSource(),
    );

    // Timeout on first send -> leaves UNKNOWN_OUTCOME durably in SQLite
    let attempts = 0;
    h.setHttpPost(async (url, body, config) => {
      attempts += 1;
      h.dispatched.push({ url, body, key: config?.headers?.['Idempotency-Key'] });
      if (attempts === 1) throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
      return { status: 200, data: h.validReceipt() };
    });
    await assert.rejects(() => h.syncMod.sendSignedCrewCaptureBatch(prepared, h.identityA), /timeout/);

    // Restart + switch to session-B (same actor/env) WITHOUT confirmSession -> MUST FAIL
    h.restart();
    const sessionB = h.switchSession('session-B');
    const jB = await h.journalMod.openOfflineJournal(sessionB, h.db);
    const pendingBeforeConfirm = (await jB.list()).find((r) => r.id === prepared.id);
    assert.equal(pendingBeforeConfirm.phase, 'UNKNOWN_OUTCOME');
    await assert.rejects(() => h.syncMod.sendSignedCrewCaptureBatch(pendingBeforeConfirm, sessionB), /offline_session_changed/);

    // Confirm session-B -> recovery replay now succeeds with exact immutable body & key
    await jB.confirmSession(
      {
        id: '90000000-0000-4000-8000-000000000003',
        identity: sessionB,
        projectId: vector.projectId,
        path: `/projects/${vector.projectId}/offline/devices/${vector.sourceDeviceRegistrationId}`,
        key: 'confirm-b-1',
        body: JSON.stringify({ registrationId: vector.sourceDeviceRegistrationId, confirmedScope: sessionB.scope, snapshotIds: [snapId], revokedSnapshotIds: [] }),
        proof: { kind: 'session-confirm', registrationId: vector.sourceDeviceRegistrationId, confirmedScope: sessionB.scope, snapshotIds: [snapId], revokedSnapshotIds: [] },
      },
      h.deviceReceipt,
    );

    const reconciled = await h.syncMod.sendSignedCrewCaptureBatch(pendingBeforeConfirm, sessionB);
    assert.equal(reconciled.phase, 'RECONCILED');
    assert.equal(h.dispatched.length, 2);
    assert.equal(h.dispatched[0].body, h.dispatched[1].body);
    assert.equal(h.dispatched[0].key, h.dispatched[1].key);

    // Revocation blocks both new prepare AND cross-session send
    await jB.prepare({
      id: '90000000-0000-4000-8000-000000000004',
      identity: sessionB,
      projectId: vector.projectId,
      path: `/projects/${vector.projectId}/offline/devices/${vector.sourceDeviceRegistrationId}/revoke`,
      key: 'revoke-1',
      body: JSON.stringify({ reason: 'lost' }),
      proof: { kind: 'revocation', registrationId: vector.sourceDeviceRegistrationId },
    });
    const op2 = JSON.parse(JSON.stringify(vector.operation));
    op2.originId = '44444444-4444-4444-8444-444444444449';
    op2.effectId = op2.originId;
    op2.crewCapture.captureOriginId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa99';
    op2.corePayloadHash = await h.protocol.crewCaptureCoreHash(op2, sha256);
    await assert.rejects(
      () => h.syncMod.prepareSignedCrewCaptureBatch(sessionB, vector.projectId, vector.sourceDeviceRegistrationId, [op2], sha256, h.defaultTaskSource()),
      /offline_device_revocation_requires_online_check/,
    );
  } finally {
    h.close();
  }
}));

test('Phase 0.2 P0-02 RED/GREEN (real SQLite): concurrent prepare / double-tap creates AT MOST ONE PREPARED batch in SQLite', withTestFixture('v3-p0-02-race', async (temp) => {
  const dbPath = path.join(temp.directory(), 'journal-race.db');
  const h = makeRealSqliteHarness(dbPath, (f) => temp.openDatabase(f));
  try {
    await h.seedDeviceAndSnapshot();
    // Simulate async signing delay so two concurrent prepares overlap BEFORE journal.prepare
    h.setSignDelayMs(30);

    const opA = JSON.parse(JSON.stringify(vector.operation));
    const opB = JSON.parse(JSON.stringify(vector.operation));
    opB.originId = '44444444-4444-4444-8444-444444444448';
    opB.effectId = opB.originId;
    // Same captureOriginId -> concurrent race on the same photo!

    const [r1, r2] = await Promise.allSettled([
      h.syncMod.prepareSignedCrewCaptureBatch(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, [opA], sha256, h.defaultTaskSource()),
      h.syncMod.prepareSignedCrewCaptureBatch(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, [opB], sha256, h.defaultTaskSource()),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1, 'exactly one concurrent prepare may succeed');
    assert.equal(rejected.length, 1, 'second concurrent prepare must fail closed');
    assert.match(String(rejected[0].reason?.message), /offline_capture_v3_duplicate_pending/);

    // Verify real SQLite contains ONLY 1 signed-crew-capture-v3-batch row
    const j = await h.journalMod.openOfflineJournal(h.identityA, h.db);
    const v3Rows = (await j.list()).filter((r) => r.proof.kind === 'signed-crew-capture-v3-batch');
    assert.equal(v3Rows.length, 1);

    // Even direct concurrent journal.prepare bypassing sync layer MUST be serialized by SQLite tx
    const directBatch2 = {
      ...v3Rows[0],
      id: '30000000-0000-4000-8000-000000000009',
      key: 'direct-bypass-key',
    };
    await assert.rejects(() => j.prepare(directBatch2), /offline_capture_v3_duplicate_pending/);
  } finally {
    h.close();
  }
}));

test('Phase 0.2 P0-02 RED/GREEN (real SQLite): pre-sign source validation rejects mismatched snapshot/assignment/revision/round/timeAnchor/device BEFORE calling native signer', withTestFixture('v3-p0-02-source', async (temp) => {
  const dbPath = path.join(temp.directory(), 'journal-source.db');
  const h = makeRealSqliteHarness(dbPath, (f) => temp.openDatabase(f));
  try {
    await h.seedDeviceAndSnapshot();
    const badSources = [
      { label: 'mismatched assignmentId', patch: { assignmentId: '66666666-6666-4666-8666-666666666699' } },
      { label: 'mismatched snapshotId', patch: { snapshotId: '55555555-5555-4555-8555-555555555599' } },
      { label: 'mismatched revisionId', patch: { revisionId: '77777777-7777-4777-8777-777777777799' } },
      { label: 'mismatched timeAnchorId', patch: { timeAnchorId: '88888888-8888-4888-8888-888888888899' } },
      { label: 'mismatched round', patch: { round: 2 } },
      { label: 'not accepted state', patch: { state: 'SUBMITTED' } },
      { label: 'capturedAt before acceptedAt', patch: { acceptedAt: '2026-12-14T02:00:00+00:00' } },
    ];
    for (const tc of badSources) {
      await assert.rejects(
        () => h.syncMod.prepareSignedCrewCaptureBatch(
          h.identityA,
          vector.projectId,
          vector.sourceDeviceRegistrationId,
          [vector.operation],
          sha256,
          { ...h.defaultTaskSource(), ...tc.patch },
        ),
        /offline_capture_v3_source_invalid|offline_verified_snapshot_not_downloaded|offline_snapshot_invalid/,
        `expected rejection for ${tc.label}`,
      );
    }
    assert.equal(h.getSignCalls(), 0, 'native signManifest MUST NOT be called when source verification fails');

    // Session switch during prepare aborts before persisting
    h.setSignDelayMs(25);
    const pendingPrepare = h.syncMod.prepareSignedCrewCaptureBatch(
      h.identityA,
      vector.projectId,
      vector.sourceDeviceRegistrationId,
      [vector.operation],
      sha256,
      h.defaultTaskSource(),
    );
    setTimeout(() => h.switchSession('session-C'), 5);
    await assert.rejects(() => pendingPrepare, /offline_session_changed/);
    const jC = await h.journalMod.openOfflineJournal(h.getCurrent(), h.db);
    assert.equal((await jC.list()).filter((r) => r.proof.kind === 'signed-crew-capture-v3-batch').length, 0);
  } finally {
    h.close();
  }
}));
