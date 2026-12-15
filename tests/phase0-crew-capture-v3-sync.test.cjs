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
const fixtureBaseURL = 'https://crew-r4-fixture.invalid/api/v1';

function loadTsModule(rel, deps, globals = {}) {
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
    ...globals,
  }, { filename: rel });
  return mod.exports;
}

function makeRealR4SqliteHarness(dbFile = ':memory:', openDatabase = (f) => new DatabaseSync(f)) {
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
    environment: fixtureBaseURL,
    scope: 'session-A',
    partition: `h01:${JSON.stringify([fixtureBaseURL, vector.operation.originalActorId, 'REPAIR_CREW'])}`,
  };
  let currentIdentity = identityA;
  let uuidSeq = 1;
  let signCalls = 0;
  let signDelayMs = 0;
  const dispatched = [];
  const serverBatchId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const canonicalSourceId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  const routeId = '70000000-0000-4000-8000-000000000002';

  const sameQueueIdentity = (a, b = currentIdentity) =>
    !!b && ['actor', 'role', 'environment', 'scope', 'partition'].every((k) => a[k] === b[k]);

  const protocol = loadTsModule('src/api/crewOfflineProtocol.ts', {});
  const crewApiStub = {
    isCrewResourceId: (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) && v !== '00000000-0000-0000-0000-000000000000',
    isRepairItemVersion: (v) => typeof v === 'string' && /^[A-Za-z0-9+/]{10}[AEIMQUYcgkosw048]=$/.test(v),
    // Explicitly fail if anything in R4 path ever calls legacy FieldInspectionTasks!
    getFieldInspectionTaskDetailReal: async () => { throw new Error('LEGACY_P1_FIELD_TASK_FORBIDDEN_IN_R4'); },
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
    if (url.endsWith('/offline/devices')) {
      return { status: 201, data: deviceReceipt };
    }
    dispatched.push({ url, body, key: config?.headers?.['Idempotency-Key'] });
    const parsed = JSON.parse(body);
    return { status: 200, data: validReceipt(parsed.operations[0]) };
  };
  let httpGetHandler = async (url) => {
    if (url.includes('/offline/devices/')) {
      return { status: 200, data: deviceReceipt };
    }
    const lastOp = dispatched.length ? JSON.parse(dispatched.at(-1).body).operations[0] : vector.operation;
    return { status: 200, data: validReceipt(lastOp) };
  };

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
    signManifest: async (_binding, manifest) => {
      // Challenge during device enrollment should not count as capture batch signing
      if (!String(manifest).startsWith('roadguard.offline.enrollment.v1:')) {
        signCalls += 1;
        if (signDelayMs > 0) await new Promise((r) => setTimeout(r, signDelayMs));
      }
      return 'A'.repeat(86) + '==';
    },
    verifyManifest: async () => true,
  };

  const mobileR4Contract = loadTsModule('src/api/mobileR4Contract.ts', {}, {
    process: { env: { EXPO_PUBLIC_R4_VERIFIED_API_BASE_URL: fixtureBaseURL } },
  });
  const workflowMod = loadTsModule('src/api/crewOfflineWorkflow.ts', {
    './mobileR4Contract': mobileR4Contract,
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

  const deviceMod = loadTsModule('src/api/crewOfflineDevice.ts', {
    './mobileR4Contract': mobileR4Contract,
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

  // Exact BE Int64 big-endian Base64 version encoder (CrewTasks.cs:252-254)
  function encodeBeVersion(num) {
    const buf = Buffer.alloc(8);
    buf.writeBigInt64BE(BigInt(num), 0);
    return buf.toString('base64');
  }

  // Exact BE M05 bundle payload (FieldInspectionWorkflowRepository.CrewRead.cs:39-60) — NO P1 snapshot!
  function makeM05Bundle(overrides = {}) {
    const { task: taskOverrides, ...rest } = overrides;
    return {
      task: {
        taskId: vector.operation.taskId,
        projectId: vector.projectId,
        routeId,
        kind: 'NORMAL',
        state: 'ACCEPTED',
        assignmentId: vector.operation.assignmentId,
        crewId: identityA.actor,
        revisionId: vector.operation.crewCapture.revisionId,
        assignedAt: '2026-12-14T00:20:00+00:00',
        endsAt: '2026-12-15T00:00:00+00:00',
        transferCount: 0,
        version: vector.operation.taskVersion,
        actions: ['DOWNLOAD', 'WORK'],
        packageId: null,
        ...(taskOverrides ?? {}),
      },
      deviceId: vector.operation.sourceDeviceId,
      snapshotId: vector.operation.snapshotId,
      timeAnchorId: vector.operation.crewCapture.timeAnchorId,
      serverTime: '2026-12-14T00:40:00+00:00',
      round: vector.operation.crewCapture.round,
      ...rest,
    };
  }

  // Real R4 device registration + M05 persistence (ZERO legacy P1 snapshot rows!)
  async function registerR4DeviceAndPersistM05(id = currentIdentity, bundleOverrides = {}) {
    assert.equal(typeof deviceMod.prepareCrewR4DeviceEnrollment, 'function', 'prepareCrewR4DeviceEnrollment must exist');
    assert.equal(typeof deviceMod.saveCrewR4BundleSource, 'function', 'saveCrewR4BundleSource must exist');
    const enrollPrepared = await deviceMod.prepareCrewR4DeviceEnrollment(id, vector.projectId);
    const enrollReceived = await workflowMod.dispatchOfflineIntent(enrollPrepared, id);
    await deviceMod.reconcileDeviceIntent(enrollReceived);

    const bundle = makeM05Bundle(bundleOverrides);
    await deviceMod.saveCrewR4BundleSource(id, vector.projectId, vector.sourceDeviceRegistrationId, bundle, `"${bundle.task.version}"`);
    return { bundle };
  }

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
    switchSession: (scope = 'session-B') => {
      currentIdentity = { ...identityA, scope };
      return currentIdentity;
    },
    journalMod,
    deviceMod,
    workflowMod,
    syncMod,
    protocol,
    dispatched,
    getSignCalls: () => signCalls,
    resetSignCalls: () => { signCalls = 0; },
    setSignDelayMs: (ms) => { signDelayMs = ms; },
    setHttpPost: (fn) => { httpPostHandler = fn; },
    setHttpGet: (fn) => { httpGetHandler = fn; },
    validReceipt,
    makeM05Bundle,
    encodeBeVersion,
    registerR4DeviceAndPersistM05,
    deviceReceipt,
  };
}

test('Phase 0.3 P0-04 RED/GREEN (real SQLite, ZERO P1 snapshots): R4 device enrollment + M05 bundle -> restart -> offline prepare -> online sync -> NORMAL round 2 transition', withTestFixture('v3-p0-04', async (temp) => {
  const dbPath = path.join(temp.directory(), 'r4-p0-04.db');
  const h = makeRealR4SqliteHarness(dbPath, (f) => temp.openDatabase(f));
  try {
    await h.registerR4DeviceAndPersistM05();

    // Verify ZERO legacy P1 snapshot rows exist in SQLite!
    const j0 = await h.journalMod.openOfflineJournal(h.identityA, h.db);
    assert.equal((await j0.list()).some((r) => r.proof.kind === 'snapshot'), false, 'R4 MUST NOT depend on legacy P1 snapshot');

    // Restart app and go completely OFFLINE (block HTTP)
    h.restart();
    const savedPost = h.setHttpPost;
    const savedGet = h.setHttpGet;
    savedPost(async () => { throw new Error('OFFLINE_NO_NETWORK'); });
    savedGet(async () => { throw new Error('OFFLINE_NO_NETWORK'); });

    const events = [];
    const unsub = h.journalMod.subscribeOfflineJournal(h.identityA, (rec) => {
      events.push({ kind: rec.proof.kind, phase: rec.phase, verified: rec.verifiedItems?.length ?? 0 });
    });

    // Offline prepare works purely from persisted R4 device + M05 SQLite source
    const preparedR1 = await h.syncMod.prepareSignedCrewCaptureBatch(
      h.identityA,
      vector.projectId,
      vector.sourceDeviceRegistrationId,
      [vector.operation],
      sha256,
    );
    assert.equal(preparedR1.phase, 'PREPARED');
    assert.equal(preparedR1.proof.kind, 'signed-crew-capture-v3-batch');

    // Network restored -> sync round 1 batch to RECONCILED
    savedPost(async (url, body, config) => {
      h.dispatched.push({ url, body, key: config?.headers?.['Idempotency-Key'] });
      const parsed = JSON.parse(body);
      return { status: 200, data: h.validReceipt(parsed.operations[0]) };
    });
    savedGet(async () => ({ status: 200, data: h.validReceipt(JSON.parse(h.dispatched.at(-1).body).operations[0]) }));

    const reconciledR1 = await h.syncMod.sendSignedCrewCaptureBatch(preparedR1, h.identityA);
    assert.equal(reconciledR1.phase, 'RECONCILED');
    assert.equal(reconciledR1.verifiedItems[0].kind, 'CREW_TASK_CAPTURE');
    assert.ok(events.some((e) => e.kind === 'signed-crew-capture-v3-batch' && e.phase === 'RECONCILED'));
    unsub();

    // NORMAL round change (P1-05): BE issues NEW snapshotId, NEW timeAnchorId, higher Int64 big-endian version, and round = 2
    const round2Version = h.encodeBeVersion(500);
    const round2SnapshotId = '55555555-5555-4555-8555-555555555502';
    const round2TimeAnchorId = '88888888-8888-4888-8888-888888888802';
    const bundleR2 = h.makeM05Bundle({
      round: 2,
      snapshotId: round2SnapshotId,
      timeAnchorId: round2TimeAnchorId,
      task: { version: round2Version, state: 'ACCEPTED' },
    });
    await h.deviceMod.saveCrewR4BundleSource(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, bundleR2, `"${round2Version}"`);

    // Stale round 1 M05 bundle MUST NOT overwrite round 2
    await assert.rejects(
      () => h.deviceMod.saveCrewR4BundleSource(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, h.makeM05Bundle({ round: 1 })),
      /offline_r4_source_stale_round/,
    );

    // Capturing against old round 1 (old round / old snapshotId / old timeAnchorId / old version) MUST fail closed BEFORE signing
    h.resetSignCalls();
    for (const mutate of [
      (op) => { /* old round 1 everything */ },
      (op) => { op.taskVersion = round2Version; op.crewCapture.round = 2; /* still old snapshotId + timeAnchorId */ },
      (op) => { op.taskVersion = round2Version; op.snapshotId = round2SnapshotId; op.crewCapture.round = 2; /* still old timeAnchorId */ },
    ]) {
      const staleOp = JSON.parse(JSON.stringify(vector.operation));
      staleOp.originId = '44444444-4444-4444-8444-444444444501';
      staleOp.effectId = staleOp.originId;
      staleOp.crewCapture.captureOriginId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa501';
      mutate(staleOp);
      staleOp.corePayloadHash = await h.protocol.crewCaptureCoreHash(staleOp, sha256);
      await assert.rejects(
        () => h.syncMod.prepareSignedCrewCaptureBatch(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, [staleOp], sha256),
        /offline_capture_v3_source_invalid/,
      );
    }
    assert.equal(h.getSignCalls(), 0, 'old-round source must fail BEFORE calling native signManifest');

    // Restart SQLite again -> round 2 with new snapshotId/timeAnchorId/version/round persists and signs/syncs cleanly!
    h.restart();
    const round2Op = JSON.parse(JSON.stringify(vector.operation));
    round2Op.originId = '44444444-4444-4444-8444-444444444502';
    round2Op.effectId = round2Op.originId;
    round2Op.taskVersion = round2Version;
    round2Op.snapshotId = round2SnapshotId;
    round2Op.crewCapture.timeAnchorId = round2TimeAnchorId;
    round2Op.crewCapture.round = 2;
    round2Op.crewCapture.captureOriginId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa502';
    round2Op.corePayloadHash = await h.protocol.crewCaptureCoreHash(round2Op, sha256);

    const preparedR2 = await h.syncMod.prepareSignedCrewCaptureBatch(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, [round2Op], sha256);
    const reconciledR2 = await h.syncMod.sendSignedCrewCaptureBatch(preparedR2, h.identityA);
    assert.equal(reconciledR2.phase, 'RECONCILED');
    assert.equal(reconciledR2.verifiedItems[0].originId, round2Op.originId);

    // Legacy signed-field-batch MUST STILL reject CREW_TASK_CAPTURE in verifiedItems
    const fakeLegacy = JSON.stringify({ ...reconciledR2, proof: { ...reconciledR2.proof, kind: 'signed-field-batch' } });
    assert.throws(() => h.journalMod.decodeOfflineJournalRecord(fakeLegacy), /offline_checkpoint_invalid/);
  } finally {
    h.close();
  }
}));

test('Phase 0.3 P0-05 RED/GREEN (real SQLite): explicit taskSource CANNOT override verified SUBMITTED state, missing acceptedAt, or earlier acceptedAt', withTestFixture('v3-p0-05', async (temp) => {
  const dbPath = path.join(temp.directory(), 'r4-p0-05.db');
  const h = makeRealR4SqliteHarness(dbPath, (f) => temp.openDatabase(f));
  try {
    await h.registerR4DeviceAndPersistM05(h.identityA, { task: { state: 'SUBMITTED' } });
    h.resetSignCalls();

    // Attempt to spoof explicit taskSource with state='ACCEPTED' -> MUST FAIL before signing!
    await assert.rejects(
      () => h.syncMod.prepareSignedCrewCaptureBatch(
        h.identityA,
        vector.projectId,
        vector.sourceDeviceRegistrationId,
        [vector.operation],
        sha256,
        {
          projectId: vector.projectId,
          taskId: vector.operation.taskId,
          assignmentId: vector.operation.assignmentId,
          snapshotId: vector.operation.snapshotId,
          taskVersion: vector.operation.taskVersion,
          revisionId: vector.operation.crewCapture.revisionId,
          timeAnchorId: vector.operation.crewCapture.timeAnchorId,
          round: vector.operation.crewCapture.round,
          state: 'ACCEPTED',
          acceptedAt: '2026-12-14T00:00:00+00:00',
        },
      ),
      /offline_capture_v3_task_not_accepted|offline_capture_v3_source_invalid/,
    );
    assert.equal(h.getSignCalls(), 0, 'signManifest MUST NOT be called when verified source is SUBMITTED');

    // Case 2: verified source has serverTime (acceptedAt) AFTER capturedAt -> explicit earlier acceptedAt CANNOT bypass!
    // Use a newer round/version cleanly via a fresh DB or higher big-endian version to avoid P0-06 SUBMITTED->ACCEPTED block
  } finally {
    h.close();
  }
}));

test('Phase 0.3 P0-05b (real SQLite): verified missing acceptedAt or capturedAt < acceptedAt cannot be overridden by explicit taskSource', withTestFixture('v3-p0-05b', async (temp) => {
  const dbPath = path.join(temp.directory(), 'r4-p0-05b.db');
  const h = makeRealR4SqliteHarness(dbPath, (f) => temp.openDatabase(f));
  try {
    const v1 = h.encodeBeVersion(1);
    const v2 = h.encodeBeVersion(2);
    await h.registerR4DeviceAndPersistM05(h.identityA, { task: { state: 'ACCEPTED', version: v1 }, serverTime: '2026-12-14T05:00:00+00:00' });
    h.resetSignCalls();
    const opV1 = JSON.parse(JSON.stringify(vector.operation));
    opV1.taskVersion = v1;

    await assert.rejects(
      () => h.syncMod.prepareSignedCrewCaptureBatch(
        h.identityA,
        vector.projectId,
        vector.sourceDeviceRegistrationId,
        [opV1],
        sha256,
        { state: 'ACCEPTED', acceptedAt: '2026-12-14T00:00:00+00:00' },
      ),
      /offline_capture_v3_captured_before_accept|offline_capture_v3_source_invalid/,
    );
    assert.equal(h.getSignCalls(), 0, 'signManifest MUST NOT be called when capturedAt < verified acceptedAt');

    await h.deviceMod.saveCrewR4BundleSource(
      h.identityA,
      vector.projectId,
      vector.sourceDeviceRegistrationId,
      h.makeM05Bundle({ task: { state: 'ACCEPTED', version: v2 }, serverTime: null }),
    );
    const opV2 = JSON.parse(JSON.stringify(vector.operation));
    opV2.taskVersion = v2;
    await assert.rejects(
      () => h.syncMod.prepareSignedCrewCaptureBatch(
        h.identityA,
        vector.projectId,
        vector.sourceDeviceRegistrationId,
        [opV2],
        sha256,
        { state: 'ACCEPTED', acceptedAt: '2026-12-14T00:00:00+00:00' },
      ),
      /offline_capture_v3_accepted_at_required|offline_capture_v3_source_invalid/,
    );
    assert.equal(h.getSignCalls(), 0, 'signManifest MUST NOT be called when verified acceptedAt is missing');
  } finally {
    h.close();
  }
}));

test('Phase 0.4 P0-06 RED/GREEN (real SQLite): out-of-order M05 stale version, same-version conflict, and SUBMITTED->ACCEPTED same-round regression are blocked atomically', withTestFixture('v3-p0-06', async (temp) => {
  const dbPath = path.join(temp.directory(), 'r4-p0-06.db');
  const h = makeRealR4SqliteHarness(dbPath, (f) => temp.openDatabase(f));
  try {
    const v2 = h.encodeBeVersion(2);
    const v5 = h.encodeBeVersion(5);
    const v6 = h.encodeBeVersion(6);
    const v7 = h.encodeBeVersion(7);

    // Persist v5 ACCEPTED first (simulating newer response arriving first)
    await h.registerR4DeviceAndPersistM05(h.identityA, { task: { version: v5, state: 'ACCEPTED' } });

    // 1. Out-of-order older version v2 (Int64 big-endian 2 < 5) in same round MUST FAIL
    await assert.rejects(
      () => h.deviceMod.saveCrewR4BundleSource(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, h.makeM05Bundle({ task: { version: v2, state: 'ACCEPTED' } })),
      /offline_r4_source_stale_version/,
    );

    // 2. Same version v5 with conflicting business data (different state or snapshotId) MUST FAIL
    await assert.rejects(
      () => h.deviceMod.saveCrewR4BundleSource(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, h.makeM05Bundle({ task: { version: v5, state: 'SUBMITTED' } })),
      /offline_r4_source_version_conflict/,
    );
    await assert.rejects(
      () => h.deviceMod.saveCrewR4BundleSource(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, h.makeM05Bundle({ snapshotId: '55555555-5555-4555-8555-555555555599', task: { version: v5, state: 'ACCEPTED' } })),
      /offline_r4_source_version_conflict/,
    );

    // Same version v5 with identical business data is idempotent and succeeds
    await h.deviceMod.saveCrewR4BundleSource(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, h.makeM05Bundle({ task: { version: v5, state: 'ACCEPTED' } }));

    // 3. Advance to v6 SUBMITTED (valid forward transition in same round)
    await h.deviceMod.saveCrewR4BundleSource(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, h.makeM05Bundle({ task: { version: v6, state: 'SUBMITTED' } }));

    // 4. SUBMITTED -> ACCEPTED in the SAME round MUST FAIL even with higher version v7!
    await assert.rejects(
      () => h.deviceMod.saveCrewR4BundleSource(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, h.makeM05Bundle({ task: { version: v7, state: 'ACCEPTED' } })),
      /offline_r4_source_state_regression/,
    );

    // Verify persisted head is still v6 SUBMITTED
    const j = await h.journalMod.openOfflineJournal(h.identityA, h.db);
    const head = await j.readR4TaskSource(vector.projectId, vector.operation.taskId);
    assert.equal(head.taskVersion, v6);
    assert.equal(head.state, 'SUBMITTED');
  } finally {
    h.close();
  }
}));

test('Phase 0.3 P1-03 RED/GREEN (real SQLite): concurrent send produces ONLY 1 HTTP POST and never flips active IN_FLIGHT to UNKNOWN_OUTCOME', withTestFixture('v3-p1-03', async (temp) => {
  const dbPath = path.join(temp.directory(), 'r4-p1-03.db');
  const h = makeRealR4SqliteHarness(dbPath, (f) => temp.openDatabase(f));
  try {
    await h.registerR4DeviceAndPersistM05();
    const prepared = await h.syncMod.prepareSignedCrewCaptureBatch(
      h.identityA,
      vector.projectId,
      vector.sourceDeviceRegistrationId,
      [vector.operation],
      sha256,
    );

    let releasePost;
    const postGate = new Promise((r) => { releasePost = r; });
    h.setHttpPost(async (url, body, config) => {
      h.dispatched.push({ url, body, key: config?.headers?.['Idempotency-Key'] });
      await postGate;
      return { status: 200, data: h.validReceipt() };
    });

    // Launch two concurrent sends on the exact same batch
    const send1 = h.syncMod.sendSignedCrewCaptureBatch(prepared, h.identityA);
    // Allow send1 to transition PREPARED -> IN_FLIGHT and enter HTTP POST
    await new Promise((r) => setTimeout(r, 15));
    const jMid = await h.journalMod.openOfflineJournal(h.identityA, h.db);
    const inFlightRow = (await jMid.list()).find((r) => r.id === prepared.id);
    assert.equal(inFlightRow.phase, 'IN_FLIGHT');

    // Concurrent send2 MUST fail closed without issuing a 2nd HTTP POST or flipping IN_FLIGHT -> UNKNOWN_OUTCOME
    await assert.rejects(
      () => h.syncMod.sendSignedCrewCaptureBatch(inFlightRow, h.identityA),
      /offline_capture_v3_send_in_progress/,
    );
    const stillInFlight = (await jMid.list()).find((r) => r.id === prepared.id);
    assert.equal(stillInFlight.phase, 'IN_FLIGHT', 'active IN_FLIGHT row must NOT be flipped to UNKNOWN_OUTCOME');
    assert.equal(h.dispatched.length, 1, 'strictly ONE HTTP POST allowed');

    releasePost();
    const done1 = await send1;
    assert.equal(done1.phase, 'RECONCILED');
    assert.equal(h.dispatched.length, 1);

    // Part B: an orphaned IN_FLIGHT row (e.g. from another worker / crash) MUST NOT auto-flip without explicit recovery flag
    const op2 = JSON.parse(JSON.stringify(vector.operation));
    op2.originId = '44444444-4444-4444-8444-444444444601';
    op2.effectId = op2.originId;
    op2.crewCapture.captureOriginId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa601';
    op2.corePayloadHash = await h.protocol.crewCaptureCoreHash(op2, sha256);
    const prepared2 = await h.syncMod.prepareSignedCrewCaptureBatch(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, [op2], sha256);
    const stuckInFlight = await jMid.transition(prepared2, 'IN_FLIGHT');

    h.setHttpPost(async (url, body, config) => {
      h.dispatched.push({ url, body, key: config?.headers?.['Idempotency-Key'] });
      return { status: 200, data: h.validReceipt(op2) };
    });
    h.setHttpGet(async () => ({ status: 200, data: h.validReceipt(op2) }));

    await assert.rejects(
      () => h.syncMod.sendSignedCrewCaptureBatch(stuckInFlight, h.identityA),
      /offline_capture_v3_in_flight_active/,
    );
    assert.equal(h.dispatched.length, 1, 'must NOT auto-flip IN_FLIGHT and POST without explicit recovery');

    // Explicit post-crash recovery after restart succeeds cleanly
    h.restart();
    const jAfterCrash = await h.journalMod.openOfflineJournal(h.identityA, h.db);
    const crashRow = (await jAfterCrash.list()).find((r) => r.id === prepared2.id);
    const recovered = await h.syncMod.sendSignedCrewCaptureBatch(crashRow, h.identityA, { recoverOrphanedInFlight: true });
    assert.equal(recovered.phase, 'RECONCILED');
    assert.equal(h.dispatched.length, 2);
  } finally {
    h.close();
  }
}));

test('V3 reconciles pending and terminal origins in a retained batch after restart without another POST', withTestFixture('v3-terminal', async (temp) => {
  const h = makeRealR4SqliteHarness(path.join(temp.directory(), 'v3-terminal.db'), (file) => temp.openDatabase(file));
  try {
    await h.registerR4DeviceAndPersistM05();
    const second = structuredClone(vector.operation);
    second.originId = second.effectId = '44444444-4444-4444-8444-444444444799';
    second.crewCapture.captureOriginId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa799';
    second.corePayloadHash = await h.protocol.crewCaptureCoreHash(second, sha256);
    const ok = h.validReceipt();
    const pending = { ...ok.items[0], state: 'PENDING_DEPENDENCY', effectId: null, canonicalOriginId: null,
      durableAcknowledgment: false, outcome: null };
    const stale = { ...h.validReceipt(second).items[0], state: 'STALE_SNAPSHOT', code: 'stale_snapshot',
      effectId: null, canonicalOriginId: null, durableAcknowledgment: false, outcome: null };
    let result = { ...ok, items: [pending, stale] };
    let origin = { ...stale, effectId: vector.operation.effectId };
    h.setHttpPost(async (url, body, config) => {
      h.dispatched.push({ url, body, key: config.headers['Idempotency-Key'] });
      return { data: result };
    });
    h.setHttpGet(async (url) => ({ data: url.includes('/origins/') ? origin : result }));
    const prepared = await h.syncMod.prepareSignedCrewCaptureBatch(
      h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, [vector.operation, second], sha256,
    );
    await assert.rejects(h.syncMod.sendSignedCrewCaptureBatch(prepared, h.identityA), /offline_origin_readback_mismatch/);
    const journal = await h.journalMod.openOfflineJournal(h.identityA, h.db);
    const received = (await journal.list()).find((row) => row.id === prepared.id);
    assert.equal(received.phase, 'RECEIVED');
    origin = stale;
    const partial = await h.syncMod.sendSignedCrewCaptureBatch(received, h.identityA);
    assert.equal(partial.phase, 'RECEIVED');
    assert.equal(partial.terminalItems[0].effectId, second.effectId);
    assert.equal(partial.verifiedItems, undefined);
    await assert.rejects(journal.transition(partial, 'IN_FLIGHT'), /offline_terminal_batch_retained/);
    h.restart();
    result = { ...ok, items: [ok.items[0], stale] };
    const reconciled = await h.syncMod.sendSignedCrewCaptureBatch(partial, h.identityA);
    assert.equal(reconciled.phase, 'RECONCILED');
    assert.deepEqual(Array.from(reconciled.verifiedItems, ({ originId }) => originId), [vector.operation.originId]);
    assert.deepEqual(Array.from(reconciled.terminalItems, ({ originId }) => originId), [second.originId]);
    assert.equal(reconciled.body, prepared.body);
    assert.equal(reconciled.key, prepared.key);
    assert.equal(h.dispatched.length, 1);
    assert.equal((await h.syncMod.sendSignedCrewCaptureBatch(reconciled, h.identityA)).phase, 'RECONCILED');
    assert.equal(h.dispatched.length, 1);
  } finally {
    h.close();
  }
}));

test('Phase 0.3 Regression (real SQLite): concurrent prepare race, cross-session confirmSession, revocation, and session switch mid-prepare', withTestFixture('v3-p0-reg', async (temp) => {
  const dbPath = path.join(temp.directory(), 'r4-reg.db');
  const h = makeRealR4SqliteHarness(dbPath, (f) => temp.openDatabase(f));
  try {
    await h.registerR4DeviceAndPersistM05();
    h.setSignDelayMs(25);

    const opA = JSON.parse(JSON.stringify(vector.operation));
    const opB = JSON.parse(JSON.stringify(vector.operation));
    opB.originId = '44444444-4444-4444-8444-444444444701';
    opB.effectId = opB.originId;

    const [r1, r2] = await Promise.allSettled([
      h.syncMod.prepareSignedCrewCaptureBatch(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, [opA], sha256),
      h.syncMod.prepareSignedCrewCaptureBatch(h.identityA, vector.projectId, vector.sourceDeviceRegistrationId, [opB], sha256),
    ]);
    assert.equal([r1, r2].filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal([r1, r2].filter((r) => r.status === 'rejected').length, 1);
    const prepared = r1.status === 'fulfilled' ? r1.value : r2.value;

    // Cross-session without confirmSession MUST fail; with confirmSession succeeds
    const sessionB = h.switchSession('session-B');
    const jB = await h.journalMod.openOfflineJournal(sessionB, h.db);
    await assert.rejects(() => h.syncMod.sendSignedCrewCaptureBatch(prepared, sessionB), /offline_session_changed/);
    await jB.confirmSession(
      {
        id: '90000000-0000-4000-8000-000000000099',
        identity: sessionB,
        projectId: vector.projectId,
        path: `/projects/${vector.projectId}/offline/devices/${vector.sourceDeviceRegistrationId}`,
        key: 'confirm-b-r4',
        body: JSON.stringify({ registrationId: vector.sourceDeviceRegistrationId, confirmedScope: sessionB.scope, snapshotIds: [], revokedSnapshotIds: [] }),
        proof: { kind: 'session-confirm', registrationId: vector.sourceDeviceRegistrationId, confirmedScope: sessionB.scope, snapshotIds: [], revokedSnapshotIds: [] },
      },
      h.deviceReceipt,
    );
    const reconciled = await h.syncMod.sendSignedCrewCaptureBatch(prepared, sessionB);
    assert.equal(reconciled.phase, 'RECONCILED');

    // Revocation blocks new R4 capture prepare
    await jB.prepare({
      id: '90000000-0000-4000-8000-000000000098',
      identity: sessionB,
      projectId: vector.projectId,
      path: `/projects/${vector.projectId}/offline/devices/${vector.sourceDeviceRegistrationId}/revoke`,
      key: 'revoke-r4',
      body: JSON.stringify({ reason: 'lost' }),
      proof: { kind: 'revocation', registrationId: vector.sourceDeviceRegistrationId },
    });
    const op3 = JSON.parse(JSON.stringify(vector.operation));
    op3.originId = '44444444-4444-4444-8444-444444444702';
    op3.effectId = op3.originId;
    op3.crewCapture.captureOriginId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa702';
    op3.corePayloadHash = await h.protocol.crewCaptureCoreHash(op3, sha256);
    await assert.rejects(
      () => h.syncMod.prepareSignedCrewCaptureBatch(sessionB, vector.projectId, vector.sourceDeviceRegistrationId, [op3], sha256),
      /offline_device_revocation_requires_online_check/,
    );
  } finally {
    h.close();
  }
}));
