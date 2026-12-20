'use strict';
/**
 * P1-04 Full M05 Bundle + M06 Reference Evidence Offline Readiness Tests
 * Uses real `node:sqlite` (DatabaseSync) on a temp file to verify:
 * - Full M05 bundle durable persistence in `local_draft` (zero dependency on legacy FieldInspectionTasks)
 * - M06 reference image download + REAL SHA-256 checksum verification
 * - Missing or mismatched checksum keeps task `INCOMPLETE` and blocks `OFFLINE_READY`
 * - Offline read (zero network), SQLite close/reopen (`restart`), re-login continuity & cross-account isolation
 * - NORMAL round 1 -> round 2 transition (new snapshotId, timeAnchorId, version, round, roundDueAt)
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');

const PROJECT_ID = '72f84201-c001-4000-8000-000000000002';
const ROUTE_ID = '70000000-0000-4000-8000-000000000002';
const TASK_ID = '70000000-0000-4000-8000-000000000003';
const CREW_A = '70000000-0000-4000-8000-000000000004';
const CREW_B = '70000000-0000-4000-8000-000000000005';
const ASSIGN_A = '70000000-0000-4000-8000-000000000006';
const REV_V1 = '70000000-0000-4000-8000-000000000010';
const DEVICE_ID = '70000000-0000-4000-8000-000000000026';
const FILE_REF_1 = '70000000-0000-4000-8000-000000000017';
const FILE_REF_2 = '70000000-0000-4000-8000-000000000018';

function createSqlitePort(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS local_draft (
      id         TEXT PRIMARY KEY,
      kind       TEXT NOT NULL,
      payload    TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  return {
    raw: db,
    close: () => db.close(),
    execAsync: async (sql) => { db.exec(sql); },
    runAsync: async (sql, ...params) => db.prepare(sql).run(...params),
    getFirstAsync: async (sql, ...params) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql, ...params) => db.prepare(sql).all(...params),
  };
}

function loadBundleStore(secureStore = new Map(), { imports = [], readBytes = async uri => fs.promises.readFile(uri) } = {}) {
  const rel = 'src/api/crewTaskR4BundleStore.ts';
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, {
    module: mod,
    exports: mod.exports,
    Uint8Array,
    TextEncoder,
    Buffer,
    require: (name) => {
      imports.push(name);
      if (name === '../offline/database') {
        return {
          openDatabase: () => { throw new Error('use injected sqlite port in node tests'); },
          initDatabase: async () => {},
        };
      }
      if (name === 'expo-secure-store') return {
        getItemAsync: async key => secureStore.get(key) ?? null,
        setItemAsync: async (key, value) => { secureStore.set(key, value); },
      };
      if (name === './crewApi') return {
        isCrewResourceId: value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
          && value !== '00000000-0000-0000-0000-000000000000',
      };
      if (name === 'expo-file-system') return {
        File: class {
          constructor(uri) { this.uri = uri; }
          get exists() { return fs.statSync(this.uri, { throwIfNoEntry: false })?.isFile() ?? false; }
          bytes() { return readBytes(this.uri); }
        },
      };
      if (name === 'expo-crypto') return {
        CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
        digest: async (_algorithm, bytes) => Uint8Array.from(crypto.createHash('sha256').update(bytes).digest()).buffer,
      };
      throw new Error(`Unexpected import: ${name}`);
    },
  }, { filename: rel });
  return mod.exports;
}

const sha256Bytes = async (bytes) => crypto.createHash('sha256').update(Buffer.from(bytes)).digest('hex');

function makeM05Bundle(overrides = {}) {
  const { task: taskOverrides, ...restOverrides } = overrides;
  return {
    task: {
      taskId: TASK_ID,
      projectId: PROJECT_ID,
      routeId: ROUTE_ID,
      kind: 'NORMAL',
      state: 'ACCEPTED',
      assignmentId: ASSIGN_A,
      crewId: CREW_A,
      revisionId: REV_V1,
      assignedAt: '2026-12-13T00:00:00Z',
      endsAt: '2026-12-16T00:00:00Z',
      transferCount: 0,
      version: 'AAAAAAAAAAI=',
      actions: ['DOWNLOAD', 'WORK'],
      ...(taskOverrides || {}),
    },
    route: {
      routeId: ROUTE_ID,
      geometryVersion: 'g1',
      centerline: [[106.7, 10.77], [106.79145, 10.77]],
      sections: [{ sectionId: 'sec-1', fromM: 0, toM: 2600, widthM: 5, warrantyEndsAt: '2026-12-16T00:00:00Z' }],
      warrantyEndsAt: '2026-12-16T00:00:00Z',
    },
    policy: { revisionId: REV_V1, revisionNo: 1, effectiveAt: '2026-12-12T23:45:00Z', rules: [], methods: [], validUntil: null },
    defects: [{ defectId: 'def-1', code: 'POTHOLE', point: { latitude: 10.77, longitude: 106.7, accuracyMeters: 8 }, photoFileIds: [FILE_REF_1], severity: 'MEDIUM' }],
    verificationTargets: [{ pointId: 'pt-1', defectId: 'def-2', latitude: 10.771, longitude: 106.701 }],
    approvedItems: [{ defectId: 'def-1', method: 'DEMO-PATCH-01', checkIds: ['SAFE'] }],
    photoRules: { observationMin: 3, measurementMin: 3, repairBeforeMin: 3, repairAfterMin: 3, sameVisitBeforeReuse: true, allowPostSealAdditions: false },
    fastTrackWindows: [{ sectionId: 'sec-1', startBefore: '2026-12-16T00:00:00Z' }],
    evidenceRefs: [
      { fileId: FILE_REF_1, sourceId: 'src-1' },
      { fileId: FILE_REF_2, sourceId: 'src-2' },
    ],
    round: 1,
    roundDueAt: '2026-12-16T00:00:00Z',
    normalContinuation: true,
    snapshotId: '70000000-0000-4000-8000-000000000023',
    timeAnchorId: '70000000-0000-4000-8000-000000000073',
    deviceId: DEVICE_ID,
    serverTime: '2026-12-13T00:00:00Z',
    validUntil: '2026-12-16T00:00:00Z',
    ...restOverrides,
  };
}

test('P1-04: persists full M05 bundle, verifies real M06 SHA-256 checksums, survives SQLite close/reopen (restart) & offline read & re-login', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-r4-p104-'));
  const dbPath = path.join(tmpDir, 'roadguard.db');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const store = loadBundleStore();
  const scopeA = store.buildCrewR4AccountScope({ environment: 'http://sandbox.local', actorId: CREW_A, role: 'REPAIR_CREW' });
  const scopeB = store.buildCrewR4AccountScope({ environment: 'http://sandbox.local', actorId: CREW_B, role: 'REPAIR_CREW' });

  const img1 = Buffer.from('jpeg-binary-reference-photo-1');
  const img2 = Buffer.from('jpeg-binary-reference-photo-2');
  const hash1 = await sha256Bytes(img1);
  const hash2 = await sha256Bytes(img2);

  // 1. Open SQLite, save M05 bundle (before M06 -> must be INCOMPLETE)
  let port = createSqlitePort(dbPath);
  const bundleR1 = makeM05Bundle();
  const saved = await store.saveCrewR4FullBundle(port, scopeA, bundleR1, '"AAAAAAAAAAI="');
  assert.equal(saved.readinessStatus, 'INCOMPLETE');
  assert.equal(saved.offlineReady, false);

  // 2. Download M06 with MISMATCHED checksum on file 2 -> MUST stay INCOMPLETE
  const badResult = await store.downloadAndVerifyCrewR4EvidenceRefs(port, scopeA, PROJECT_ID, TASK_ID, {
    fetchEvidenceMeta: async (_p, _t, fileId) => ({
      contentUrl: `https://minio.local/${fileId}`,
      expiresAt: '2026-12-16T00:00:00Z',
      mediaType: 'image/jpeg',
      checksumSha256: fileId === FILE_REF_1 ? hash1 : hash2,
    }),
    downloadBytes: async (url) => (url.endsWith(FILE_REF_1) ? img1 : Buffer.from('corrupted-bytes')),
    writeLocalFile: async (fileId, bytes) => {
      const target = path.join(tmpDir, `${fileId}.jpg`);
      fs.writeFileSync(target, bytes);
      return target;
    },
    sha256Bytes,
  });
  assert.equal(badResult.offlineReady, false);
  assert.equal(badResult.readinessStatus, 'INCOMPLETE');
  assert.deepEqual(Array.from(badResult.mismatchedFileIds), [FILE_REF_2]);
  const invalidOnDisk = await loadBundleStore().readCrewR4OfflineBundle(port, scopeA, PROJECT_ID, TASK_ID);
  assert.deepEqual(Array.from(invalidOnDisk.mismatchedFileIds), [FILE_REF_2]);
  assert.equal(invalidOnDisk.verifiedEvidence[FILE_REF_1].checksumSha256, hash1);
  const retryPreparation = await store.saveCrewR4FullBundle(port, scopeA, bundleR1, '"AAAAAAAAAAI="');
  assert.deepEqual(Array.from(retryPreparation.mismatchedFileIds), [FILE_REF_2]);

  // 3. Retry M06 with valid bytes -> becomes OFFLINE_READY
  const okResult = await store.downloadAndVerifyCrewR4EvidenceRefs(port, scopeA, PROJECT_ID, TASK_ID, {
    fetchEvidenceMeta: async (_p, _t, fileId) => ({
      contentUrl: `https://minio.local/${fileId}`,
      expiresAt: '2026-12-16T00:00:00Z',
      mediaType: 'image/jpeg',
      checksumSha256: fileId === FILE_REF_1 ? hash1 : hash2,
    }),
    downloadBytes: async (url) => (url.endsWith(FILE_REF_1) ? img1 : img2),
    writeLocalFile: async (fileId, bytes) => {
      const target = path.join(tmpDir, `${fileId}.jpg`);
      fs.writeFileSync(target, bytes);
      return target;
    },
    sha256Bytes,
  });
  assert.equal(okResult.offlineReady, true);
  assert.equal(okResult.readinessStatus, 'OFFLINE_READY');
  assert.deepEqual(Array.from(okResult.missingFileIds), []);
  assert.deepEqual(Array.from(okResult.mismatchedFileIds), []);

  // 4. Simulate app restart: close SQLite and reopen from disk
  port.close();
  port = createSqlitePort(dbPath);

  // 5. Offline read (zero network) after restart + re-login as SAME Crew A
  const reopened = await store.readCrewR4OfflineBundle(port, scopeA, PROJECT_ID, TASK_ID, {
    fileExists: async (localPath) => fs.existsSync(localPath),
  });
  assert.ok(reopened);
  assert.equal(reopened.offlineReady, true);
  assert.equal(reopened.readinessStatus, 'OFFLINE_READY');
  assert.equal(reopened.bundle.snapshotId, bundleR1.snapshotId);
  assert.equal(reopened.bundle.timeAnchorId, bundleR1.timeAnchorId);
  assert.equal(reopened.bundle.round, 1);
  assert.equal(reopened.bundle.approvedItems.length, 1);
  assert.equal(reopened.bundle.verificationTargets.length, 1);
  assert.equal(reopened.bundle.fastTrackWindows.length, 1);
  assert.equal(reopened.verifiedEvidence[FILE_REF_1].checksumSha256, hash1);
  assert.equal(reopened.verifiedEvidence[FILE_REF_2].checksumSha256, hash2);

  // 6. Cross-account isolation: Crew B cannot see Crew A's offline bundle
  const foreignRead = await store.readCrewR4OfflineBundle(port, scopeB, PROJECT_ID, TASK_ID);
  const owner = { environment: 'http://sandbox.local', actorId: CREW_A, role: 'REPAIR_CREW' };
  const stored = await store.listStoredCrewR4Tasks(port, owner);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].taskId, TASK_ID);
  assert.equal((await store.listStoredCrewR4Tasks(port, { ...owner, actorId: CREW_B })).length, 0);
  assert.equal((await store.listStoredCrewR4Tasks(port, { ...owner, environment: 'http://another.local' })).length, 0);
  assert.equal(foreignRead, null);

  // 7. NORMAL round transition (round 1 -> round 2) with new snapshotId/timeAnchorId/version/roundDueAt
  const bundleR2 = makeM05Bundle({
    task: { version: 'AAAAAAAAAAM=' },
    round: 2,
    roundDueAt: '2026-12-18T00:00:00Z',
    snapshotId: '70000000-0000-4000-8000-000000002023',
    timeAnchorId: '70000000-0000-4000-8000-000000002073',
    evidenceRefs: [{ fileId: FILE_REF_1, sourceId: 'src-1' }], // already verified!
  });
  const transitioned = await store.applyNormalRoundTransition(port, scopeA, bundleR2, '"AAAAAAAAAAM="', {
    fileExists: async (localPath) => fs.existsSync(localPath),
  });
  assert.equal(transitioned.bundle.round, 2);
  assert.equal(transitioned.bundle.snapshotId, '70000000-0000-4000-8000-000000002023');
  assert.equal(transitioned.bundle.timeAnchorId, '70000000-0000-4000-8000-000000002073');
  assert.equal(transitioned.bundle.task.version, 'AAAAAAAAAAM=');
  assert.equal(transitioned.bundle.roundDueAt, '2026-12-18T00:00:00Z');
  assert.equal(transitioned.offlineReady, true);

  // Reopen again to confirm round 2 persisted durably
  port.close();
  port = createSqlitePort(dbPath);
  const afterR2Restart = await store.readCrewR4OfflineBundle(port, scopeA, PROJECT_ID, TASK_ID, {
    fileExists: async (localPath) => fs.existsSync(localPath),
  });
  assert.equal(afterR2Restart.bundle.round, 2);
  assert.equal(afterR2Restart.bundle.snapshotId, '70000000-0000-4000-8000-000000002023');
  assert.equal(afterR2Restart.offlineReady, true);
  port.close();
});

test('P0-02: stale M06 from round 1 completing after round 2 transition MUST NOT overwrite round 2', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-r4-p002-m06-'));
  const dbPath = path.join(tmpDir, 'roadguard.db');
  const store = loadBundleStore();
  const scope = store.buildCrewR4AccountScope({ environment: 'http://sandbox.local', actorId: CREW_A, role: 'REPAIR_CREW' });
  const port = createSqlitePort(dbPath);
  t.after(() => {
    try { port.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const oldBundle = makeM05Bundle({ round: 1, task: { version: 'AAAAAAAAAAM=' } });
  const nextBundle = makeM05Bundle({
    round: 2,
    task: { version: 'AAAAAAAAAAU=' },
    snapshotId: '70000000-0000-4000-8000-000000009001',
    timeAnchorId: '70000000-0000-4000-8000-000000009002',
    evidenceRefs: [],
  });

  await store.saveCrewR4FullBundle(port, scope, oldBundle);

  const bytes = Buffer.from('round-1-slow-m06-image');
  const hash = await sha256Bytes(bytes);
  let releaseDownload;
  let markStarted;
  const waitDownload = new Promise((resolve) => { releaseDownload = resolve; });
  const downloadStarted = new Promise((resolve) => { markStarted = resolve; });

  const staleM06Promise = store.downloadAndVerifyCrewR4EvidenceRefs(port, scope, PROJECT_ID, TASK_ID, {
    fetchEvidenceMeta: async () => ({
      contentUrl: 'https://minio.local/slow-ref',
      expiresAt: '2026-12-16T00:00:00Z',
      mediaType: 'image/jpeg',
      checksumSha256: hash,
    }),
    downloadBytes: async () => {
      markStarted();
      await waitDownload;
      return bytes;
    },
    writeLocalFile: async (fileId, data) => {
      const target = path.join(tmpDir, `${fileId}.jpg`);
      fs.writeFileSync(target, data);
      return target;
    },
    sha256Bytes,
  });

  await downloadStarted;
  await store.applyNormalRoundTransition(port, scope, nextBundle);
  releaseDownload();

  await assert.rejects(staleM06Promise, /crew_r4_evidence_stale_bundle/);

  const current = await store.readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID);
  assert.ok(current);
  assert.equal(current.round, 2);
  assert.equal(current.bundle.round, 2);
  assert.equal(current.bundle.task.version, 'AAAAAAAAAAU=');
  assert.equal(current.bundle.snapshotId, nextBundle.snapshotId);
  assert.equal(current.bundle.timeAnchorId, nextBundle.timeAnchorId);
  assert.equal(current.readinessStatus, 'OFFLINE_READY');
  assert.deepEqual(Object.keys(current.verifiedEvidence), []);
});

test('P0-02: stale M05 round/version, big-endian Int64 ordering, same-version conflict, and SUBMITTED->ACCEPTED regression are rejected atomically', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-r4-p002-m05-'));
  const dbPath = path.join(tmpDir, 'roadguard.db');
  const store = loadBundleStore();
  const scope = store.buildCrewR4AccountScope({ environment: 'http://sandbox.local', actorId: CREW_A, role: 'REPAIR_CREW' });
  const port = createSqlitePort(dbPath);
  t.after(() => {
    try { port.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // Int64 big-endian: 256 (0x0000000000000100) vs 255 (0x00000000000000ff)
  const v255 = Buffer.from([0, 0, 0, 0, 0, 0, 0, 255]).toString('base64');
  const v256 = Buffer.from([0, 0, 0, 0, 0, 0, 1, 0]).toString('base64');
  const v257 = Buffer.from([0, 0, 0, 0, 0, 0, 1, 1]).toString('base64');
  const v258 = Buffer.from([0, 0, 0, 0, 0, 0, 1, 2]).toString('base64');

  const r1v256 = makeM05Bundle({ round: 1, task: { version: v256, state: 'ACCEPTED' }, evidenceRefs: [] });
  await store.saveCrewR4FullBundle(port, scope, r1v256);

  // 1. Lower Int64 big-endian version in same round MUST fail
  const r1v255 = makeM05Bundle({ round: 1, task: { version: v255, state: 'ACCEPTED' }, evidenceRefs: [] });
  await assert.rejects(
    store.saveCrewR4FullBundle(port, scope, r1v255),
    /crew_r4_bundle_stale_version/,
  );

  // 2. Identical idempotent replay MUST succeed
  const replayed = await store.saveCrewR4FullBundle(port, scope, r1v256);
  assert.equal(replayed.bundle.task.version, v256);

  // 3. Same version with conflicting business payload MUST fail
  const conflictingSameVer = makeM05Bundle({
    round: 1,
    task: { version: v256, state: 'ACCEPTED' },
    snapshotId: '70000000-0000-4000-8000-000000009999',
    evidenceRefs: [],
  });
  await assert.rejects(
    store.saveCrewR4FullBundle(port, scope, conflictingSameVer),
    /crew_r4_bundle_version_conflict/,
  );

  // 4. Advance to SUBMITTED in same round (v257), then block SUBMITTED -> ACCEPTED regression (even at v258)
  const r1Submitted = makeM05Bundle({ round: 1, task: { version: v257, state: 'SUBMITTED' }, evidenceRefs: [] });
  await store.saveCrewR4FullBundle(port, scope, r1Submitted);

  const r1Regressed = makeM05Bundle({ round: 1, task: { version: v258, state: 'ACCEPTED' }, evidenceRefs: [] });
  await assert.rejects(
    store.saveCrewR4FullBundle(port, scope, r1Regressed),
    /crew_r4_bundle_state_regression/,
  );

  // 5. Advance to round 2 via applyNormalRoundTransition, then block stale M05 round 1
  const r2v258 = makeM05Bundle({
    round: 2,
    task: { version: v258, state: 'ACCEPTED' },
    snapshotId: '70000000-0000-4000-8000-000000008888',
    timeAnchorId: '70000000-0000-4000-8000-000000008889',
    evidenceRefs: [],
  });
  await store.applyNormalRoundTransition(port, scope, r2v258);

  await assert.rejects(
    store.saveCrewR4FullBundle(port, scope, r1v256),
    /crew_r4_bundle_stale_round/,
  );

  const current = await store.readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID);
  assert.equal(current.round, 2);
  assert.equal(current.bundle.task.version, v258);
  assert.equal(current.bundle.snapshotId, r2v258.snapshotId);
});

test('Metro-safe default file verification uses Expo after restart and fails closed on bad disk bytes', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-r4-p002-file-'));
  const dbPath = path.join(tmpDir, 'roadguard.db');
  const imports = [];
  let unreadable = false;
  const runtime = { imports, readBytes: async uri => {
    if (unreadable) throw Error('EACCES');
    return fs.promises.readFile(uri);
  } };
  const store = loadBundleStore(undefined, runtime);
  const scope = store.buildCrewR4AccountScope({ environment: 'http://sandbox.local', actorId: CREW_A, role: 'REPAIR_CREW' });
  let port = createSqlitePort(dbPath);
  t.after(() => {
    try { port.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const bundle = makeM05Bundle({ evidenceRefs: [{ fileId: FILE_REF_1, sourceId: 'src-1' }] });
  await store.saveCrewR4FullBundle(port, scope, bundle);

  const bytes = Buffer.from('authentic-reference-photo-bytes');
  const hash = await sha256Bytes(bytes);
  const realPath = path.join(tmpDir, `${FILE_REF_1}.jpg`);

  await store.downloadAndVerifyCrewR4EvidenceRefs(port, scope, PROJECT_ID, TASK_ID, {
    fetchEvidenceMeta: async () => ({
      contentUrl: 'https://minio.local/ref-1',
      expiresAt: '2026-12-16T00:00:00Z',
      mediaType: 'image/jpeg',
      checksumSha256: hash,
    }),
    downloadBytes: async () => bytes,
    writeLocalFile: async (_fileId, data) => {
      fs.writeFileSync(realPath, data);
      return realPath;
    },
    sha256Bytes,
  });

  port.close();
  port = createSqlitePort(dbPath);
  const restarted = loadBundleStore(undefined, runtime);
  const read = () => restarted.readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID);
  const intact = await read();
  assert.equal(intact.readinessStatus, 'OFFLINE_READY');
  assert.equal(intact.offlineReady, true);

  // 2. Tamper file on disk -> default read MUST detect checksum mismatch -> INCOMPLETE
  const changed = Buffer.from(bytes);
  changed[0] ^= 1;
  fs.writeFileSync(realPath, changed);
  const tampered = await read();
  assert.equal(tampered.readinessStatus, 'INCOMPLETE');
  assert.equal(tampered.offlineReady, false);
  assert.deepEqual(Array.from(tampered.mismatchedFileIds), [FILE_REF_1]);

  unreadable = true;
  const noAccess = await read();
  assert.equal(noAccess.offlineReady, false);
  assert.deepEqual(Array.from(noAccess.mismatchedFileIds), []);
  assert.deepEqual(Array.from(noAccess.missingFileIds), [FILE_REF_1]);
  unreadable = false;
  fs.unlinkSync(realPath);
  const deleted = await read();
  assert.equal(deleted.readinessStatus, 'INCOMPLETE');
  assert.equal(deleted.offlineReady, false);
  assert.ok(imports.includes('expo-file-system'));
  assert.ok(imports.includes('expo-crypto'));
  assert.deepEqual(imports.filter(name => /^(node:|fs$|crypto$)/.test(name)), []);
});

test('P0-02: concurrent valid M06 downloads do not clobber each other and assignment/environment isolation is preserved', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-r4-p002-conc-'));
  const dbPath = path.join(tmpDir, 'roadguard.db');
  const store = loadBundleStore();
  const scopeEnv1 = store.buildCrewR4AccountScope({ environment: 'http://env1.local', actorId: CREW_A, role: 'REPAIR_CREW' });
  const scopeEnv2 = store.buildCrewR4AccountScope({ environment: 'http://env2.local', actorId: CREW_A, role: 'REPAIR_CREW' });
  const port = createSqlitePort(dbPath);
  t.after(() => {
    try { port.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const img1 = Buffer.from('concurrent-img-1');
  const img2 = Buffer.from('concurrent-img-2');
  const hash1 = await sha256Bytes(img1);
  const hash2 = await sha256Bytes(img2);

  await store.saveCrewR4FullBundle(port, scopeEnv1, makeM05Bundle());

  // Run two concurrent M06 downloads where call 1 succeeds for FILE_REF_1 and call 2 succeeds for FILE_REF_2
  const [res1, res2] = await Promise.all([
    store.downloadAndVerifyCrewR4EvidenceRefs(port, scopeEnv1, PROJECT_ID, TASK_ID, {
      fetchEvidenceMeta: async (_p, _t, fileId) => {
        if (fileId !== FILE_REF_1) throw new Error('temporary_network_error');
        return { contentUrl: `https://minio.local/${fileId}`, expiresAt: '2026-12-16T00:00:00Z', mediaType: 'image/jpeg', checksumSha256: hash1 };
      },
      downloadBytes: async () => img1,
      writeLocalFile: async (fileId, data) => {
        const p = path.join(tmpDir, `${fileId}.jpg`);
        fs.writeFileSync(p, data);
        return p;
      },
      sha256Bytes,
    }),
    store.downloadAndVerifyCrewR4EvidenceRefs(port, scopeEnv1, PROJECT_ID, TASK_ID, {
      fetchEvidenceMeta: async (_p, _t, fileId) => {
        if (fileId !== FILE_REF_2) throw new Error('temporary_network_error');
        return { contentUrl: `https://minio.local/${fileId}`, expiresAt: '2026-12-16T00:00:00Z', mediaType: 'image/jpeg', checksumSha256: hash2 };
      },
      downloadBytes: async () => img2,
      writeLocalFile: async (fileId, data) => {
        const p = path.join(tmpDir, `${fileId}.jpg`);
        fs.writeFileSync(p, data);
        return p;
      },
      sha256Bytes,
    }),
  ]);
  assert.ok(res1 && res2);

  // Merged state in SQLite MUST have BOTH verified files and be OFFLINE_READY
  const merged = await store.readCrewR4OfflineBundle(port, scopeEnv1, PROJECT_ID, TASK_ID);
  assert.equal(merged.readinessStatus, 'OFFLINE_READY');
  assert.equal(merged.verifiedEvidence[FILE_REF_1].checksumSha256, hash1);
  assert.equal(merged.verifiedEvidence[FILE_REF_2].checksumSha256, hash2);

  // Environment switch isolation
  const otherEnv = await store.readCrewR4OfflineBundle(port, scopeEnv2, PROJECT_ID, TASK_ID);
  assert.equal(otherEnv, null);

  // Assignment change with higher version succeeds; lower version rejected
  const reassignedHigher = makeM05Bundle({
    task: { assignmentId: '70000000-0000-4000-8000-000000000099', version: 'AAAAAAAAAAY=' },
    evidenceRefs: [],
  });
  const savedReassigned = await store.saveCrewR4FullBundle(port, scopeEnv1, reassignedHigher);
  assert.equal(savedReassigned.assignmentId, '70000000-0000-4000-8000-000000000099');

  const staleOldAssignment = makeM05Bundle({ task: { version: 'AAAAAAAAAAI=' }, evidenceRefs: [] });
  await assert.rejects(
    store.saveCrewR4FullBundle(port, scopeEnv1, staleOldAssignment),
    /crew_r4_bundle_stale_version/,
  );
});

test('P0.2: sha256BytesStrict hashes raw bytes directly (abc -> ba7816bf...), detects same-size corruption, and isolates cache by assignment/round', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-r4-p02-strict-'));
  const dbPath = path.join(tmpDir, 'roadguard.db');
  const store = loadBundleStore();
  const scope = store.buildCrewR4AccountScope({ environment: 'http://sandbox.local', actorId: CREW_A, role: 'REPAIR_CREW' });
  const port = createSqlitePort(dbPath);
  t.after(() => {
    try { port.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Byte-level SHA-256 of "abc" MUST be FIPS-180-4 exact vector (NOT hash of hex string "616263")
  assert.equal(typeof store.sha256BytesStrict, 'function');
  const abcHash = await store.sha256BytesStrict(new Uint8Array([0x61, 0x62, 0x63]));
  assert.equal(abcHash, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

  // 2. Save M05 + download real file, then corrupt with SAME byte length -> MUST detect INCOMPLETE
  const originalBytes = Buffer.from('exact-length-image-payload-0001');
  const corruptedSameLen = Buffer.from('Xexact-length-image-payload-000'.slice(0, originalBytes.length));
  assert.equal(originalBytes.length, corruptedSameLen.length);
  const hashOrig = await store.sha256BytesStrict(originalBytes);
  const filePath = path.join(tmpDir, `${FILE_REF_1}.jpg`);

  await store.saveCrewR4FullBundle(port, scope, makeM05Bundle({
    evidenceRefs: [{ fileId: FILE_REF_1, sourceId: 'src-1' }],
  }));
  await store.downloadAndVerifyCrewR4EvidenceRefs(port, scope, PROJECT_ID, TASK_ID, {
    fetchEvidenceMeta: async () => ({
      contentUrl: 'https://minio.local/ref-1',
      expiresAt: '2026-12-16T00:00:00Z',
      mediaType: 'image/jpeg',
      checksumSha256: hashOrig,
    }),
    downloadBytes: async () => originalBytes,
    writeLocalFile: async (_id, data) => {
      fs.writeFileSync(filePath, data);
      return filePath;
    },
    sha256Bytes: store.sha256BytesStrict,
  });

  const okRead = await store.readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID);
  assert.equal(okRead.readinessStatus, 'OFFLINE_READY');
  assert.deepEqual(Array.from(okRead.missingFileIds ?? []), []);

  // Corrupt file with SAME byte length -> default read MUST return INCOMPLETE and name FILE_REF_1
  fs.writeFileSync(filePath, corruptedSameLen);
  const corruptRead = await store.readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID);
  assert.equal(corruptRead.readinessStatus, 'INCOMPLETE');
  assert.equal(corruptRead.offlineReady, false);
  assert.deepEqual(Array.from(corruptRead.missingFileIds ?? []), [FILE_REF_1]);

  // Restore valid file, then reassign to a NEW assignmentId -> cache MUST NOT carry over across assignments!
  fs.writeFileSync(filePath, originalBytes);
  const reassigned = makeM05Bundle({
    task: { assignmentId: '70000000-0000-4000-8000-000000000088', version: 'AAAAAAAAAAY=' },
    evidenceRefs: [{ fileId: FILE_REF_1, sourceId: 'src-1' }],
  });
  const savedReassigned = await store.saveCrewR4FullBundle(port, scope, reassigned);
  assert.equal(savedReassigned.readinessStatus, 'INCOMPLETE');
  assert.equal(savedReassigned.offlineReady, false);
});

test('Metro resolves the installed native file and digest modules for the default Crew bundle', () => {
  const source = fs.readFileSync('src/api/crewTaskR4BundleStore.ts', 'utf8');
  const code = ts.transpile(source, {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022});
  const ast = require('@babel/parser').parse(code, {sourceType:'script'});
  const {dependencies} = require('metro/private/ModuleGraph/worker/collectDependencies').default(ast, {
    inlineableCalls: [], dynamicRequires:'reject', asyncRequireModulePath:'metro-runtime/src/modules/asyncRequire',
  });
  const names = dependencies.map(d=>d.name);
  assert.ok(names.includes('expo-file-system'), 'Metro cannot resolve Expo File/Directory via aliased require');
  assert.ok(names.includes('expo-crypto'), 'Metro cannot resolve Expo digest via aliased require');
  assert.ok(!names.some(name=>name.startsWith('node:')), 'mobile bundle must not include Node built-ins');
});

test('cached bundle readers reject inconsistent assignment, round, version and account lineage without changing storage', async (t) => {
  const store = loadBundleStore();
  const port = createSqlitePort(':memory:');
  t.after(() => port.close());
  const identity = { environment: 'https://example.test', actorId: CREW_A, role: 'REPAIR_CREW' };
  const scope = store.buildCrewR4AccountScope(identity);
  const record = await store.saveCrewR4FullBundle(port, scope, makeM05Bundle({ evidenceRefs: [] }));
  const write = port.raw.prepare('UPDATE local_draft SET payload = ? WHERE kind = ?');
  const read = port.raw.prepare('SELECT payload FROM local_draft WHERE kind = ?');
  const open = (accountScope = scope) => store.readCrewR4OfflineBundle(port, accountScope, PROJECT_ID, TASK_ID);
  assert.equal((await open()).offlineReady, true);

  for (const inconsistent of [
    { ...record, assignmentId: CREW_B },
    { ...record, round: 2 },
    { ...record, bundle: { ...record.bundle, task: { ...record.bundle.task, version: 'invalid' } } },
    { ...record, bundle: { ...record.bundle, task: { ...record.bundle.task, version: 'AAAAAAAAAAM=' } } },
  ]) {
    const payload = JSON.stringify(inconsistent);
    write.run(payload, 'crew_r4_bundle');
    await assert.rejects(open(), /crew_r4_offline_storage_corrupted/);
    assert.equal((await store.listStoredCrewR4TaskBundles(port, identity)).length, 0);
    assert.equal(read.get('crew_r4_bundle').payload, payload);
  }

  for (const inconsistent of [
    { ...record, bundle: { ...record.bundle, task: { ...record.bundle.task, crewId: CREW_B } } },
    { ...record, accountScope: store.buildCrewR4AccountScope({ ...identity, environment: 'https://other.test' }) },
  ]) {
    const payload = JSON.stringify(inconsistent);
    write.run(payload, 'crew_r4_bundle');
    assert.equal(await open(), null);
    assert.equal((await store.listStoredCrewR4TaskBundles(port, identity)).length, 0);
    assert.equal(read.get('crew_r4_bundle').payload, payload);
  }
});

test('authoritative M02 changes suppress stale offline bundles without overwriting them', async (t) => {
  const store = loadBundleStore();
  const port = createSqlitePort(':memory:');
  t.after(() => port.close());
  const identity = { environment: 'https://example.test', actorId: CREW_A, role: 'REPAIR_CREW' };
  const scope = store.buildCrewR4AccountScope(identity);
  const bundle = makeM05Bundle({ evidenceRefs: [] });
  const otherScope = store.buildCrewR4AccountScope({ ...identity, environment: 'https://other.test' });
  await store.saveCrewR4FullBundle(port, scope, bundle);
  await store.saveCrewR4FullBundle(port, otherScope, bundle);
  const open = (accountScope = scope) => store.readCrewR4OfflineBundle(port, accountScope, PROJECT_ID, TASK_ID);
  const observe = detail => store.recordCrewR4BundleAuthority(async () => port, scope, PROJECT_ID, TASK_ID, detail);
  const original = port.raw.prepare('SELECT id, payload FROM local_draft WHERE kind = ? ORDER BY id').all('crew_r4_bundle');
  const unchanged = () => assert.deepEqual(port.raw.prepare('SELECT id, payload FROM local_draft WHERE kind = ? ORDER BY id').all('crew_r4_bundle'), original);
  const detail = { ...bundle.task, round: bundle.round };

  await observe(null);
  assert.equal(await open(), null);
  assert.equal((await store.listStoredCrewR4TaskBundles(port, identity)).length, 0);
  assert.equal((await open(otherScope)).offlineReady, true);
  unchanged();
  await observe(detail);
  assert.equal((await open()).offlineReady, true);

  for (const next of [
    { ...detail, actions: ['DOWNLOAD'] },
    { ...detail, round: 2 },
    { ...detail, assignmentId: CREW_B, version: 'AAAAAAAAAAM=' },
    { ...detail, version: 'AAAAAAAAAAM=' },
  ]) {
    await observe(next);
    assert.equal(await open(), null);
    unchanged();
  }
  await observe(detail);
  assert.equal(await open(), null);
  unchanged();

  await store.saveCrewR4FullBundle(port, scope, makeM05Bundle({
    task: { version: 'AAAAAAAAAAM=' }, evidenceRefs: [],
  }));
  assert.equal((await open()).offlineReady, true);
  assert.equal((await store.listStoredCrewR4TaskBundles(port, identity)).length, 1);
});

test('Offline authority survives failed SQLite persistence and cold restart, scoped to the affected crew task', async (t) => {
  const secureStore = new Map();
  const store = loadBundleStore(secureStore);
  const port = createSqlitePort(':memory:');
  t.after(() => port.close());
  const identity = { environment: 'https://example.test', actorId: CREW_A, role: 'REPAIR_CREW' };
  const scope = store.buildCrewR4AccountScope(identity);
  const otherIdentities = [
    { ...identity, actorId: CREW_B },
    { ...identity, environment: 'https://other.test' },
  ];
  const bundle = makeM05Bundle({ evidenceRefs: [] });
  await store.saveCrewR4FullBundle(port, scope, bundle);
  for (const other of otherIdentities) await store.saveCrewR4FullBundle(
    port, store.buildCrewR4AccountScope(other),
    makeM05Bundle({ task: { crewId: other.actorId }, evidenceRefs: [] }),
  );
  const original = port.raw.prepare('SELECT id, payload FROM local_draft WHERE kind = ? ORDER BY id').all('crew_r4_bundle');
  const open = (reader = store) => reader.readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID);
  const observe = (detail, openPort = async () => port) =>
    store.recordCrewR4BundleAuthority(openPort, scope, PROJECT_ID, TASK_ID, detail);
  const detail = { ...bundle.task, round: bundle.round };
  const writeFails = async () => ({ ...port, runAsync: async () => { throw Error('SQLite write failed'); } });
  assert.equal((await open()).offlineReady, true);

  let rejectSqlite;
  let notifySaved;
  const sqliteOpening = new Promise((_resolve, reject) => { rejectSqlite = reject; });
  const saved = new Promise(resolve => { notifySaved = resolve; });
  const originalSet = secureStore.set;
  secureStore.set = function (key, value) {
    originalSet.call(this, key, value);
    notifySaved();
  };
  const denial = observe(null, () => sqliteOpening);
  await saved;
  try {
    assert.equal(await open(), null);
    assert.equal(await open(loadBundleStore(secureStore)), null);
  } finally {
    rejectSqlite(Error('SQLite unavailable'));
    secureStore.set = originalSet;
  }
  assert.equal(await denial, 'PERSISTED');
  await observe(detail);

  for (const [changed, failingPort] of [
    [{ ...detail, assignmentId: ASSIGN_A.replace(/6$/, '9') }, writeFails],
    [{ ...detail, round: detail.round + 1 }, writeFails],
    [{ ...detail, revisionId: ASSIGN_A }, writeFails],
    [{ ...detail, version: 'AAAAAAAAAAM=' }, writeFails],
  ]) {
    await observe(changed, failingPort);
    assert.equal(await open(), null);
    const restarted = loadBundleStore(secureStore);
    assert.equal(await open(restarted), null);
    assert.equal((await restarted.listStoredCrewR4TaskBundles(port, identity)).length, 0);
    for (const other of otherIdentities) {
      assert.equal((await restarted.listStoredCrewR4TaskBundles(port, other)).length, 1);
    }
    await observe(detail);
    if (changed?.version === 'AAAAAAAAAAM=') {
      assert.equal(await open(), null, 'older M02 cannot restore a stale version');
    } else {
      assert.equal((await open()).offlineReady, true, 'matching online M02 can restore offline access');
    }
  }
  assert.deepEqual(port.raw.prepare('SELECT id, payload FROM local_draft WHERE kind = ? ORDER BY id').all('crew_r4_bundle'), original);
});

test('Corrupt SQLite and independent authority records fail closed until authenticated revalidation', async (t) => {
  const secureStore = new Map();
  const store = loadBundleStore(secureStore);
  const port = createSqlitePort(':memory:');
  t.after(() => port.close());
  const identity = { environment: 'https://example.test', actorId: CREW_A, role: 'REPAIR_CREW' };
  const scope = store.buildCrewR4AccountScope(identity);
  const bundle = makeM05Bundle({ evidenceRefs: [] });
  const open = () => store.readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID);
  const observe = (detail) => store.recordCrewR4BundleAuthority(async () => port, scope, PROJECT_ID, TASK_ID, detail);
  await store.saveCrewR4FullBundle(port, scope, bundle);
  await observe(null);
  const sql = port.raw.prepare('UPDATE local_draft SET payload = ? WHERE kind = ?');
  sql.run('', 'crew_r4_bundle_authority');
  await assert.rejects(open(), /crew_r4_offline_storage_corrupted/);
  assert.equal((await store.listStoredCrewR4TaskBundles(port, identity)).length, 0);

  await observe({ ...bundle.task, round: bundle.round });
  assert.equal((await open()).offlineReady, true);
  const [key] = secureStore.keys();
  for (const invalid of ['', 'null', '{"revoked":false,"version":"invalid"}']) {
    secureStore.set(key, invalid);
    await assert.rejects(open(), /crew_r4_offline_storage_corrupted/);
    assert.equal((await store.listStoredCrewR4TaskBundles(port, identity)).length, 0);
  }
  await observe({ ...bundle.task, round: bundle.round });
  assert.equal((await open()).offlineReady, true);
});

test('A total authority write outage blocks offline use in-process and is repaired by later authenticated M02', async (t) => {
  const secureStore = new Map();
  const store = loadBundleStore(secureStore);
  const port = createSqlitePort(':memory:');
  t.after(() => port.close());
  const identity = { environment: 'https://example.test', actorId: CREW_A, role: 'REPAIR_CREW' };
  const scope = store.buildCrewR4AccountScope(identity);
  const bundle = makeM05Bundle({ evidenceRefs: [] });
  const open = () => store.readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID);
  await store.saveCrewR4FullBundle(port, scope, bundle);
  const originalSet = secureStore.set;
  secureStore.set = () => { throw Error('SecureStore unavailable for writing'); };
  const noSqlite = async () => { throw Error('SQLite unavailable'); };
  assert.equal(await store.recordCrewR4BundleAuthority(noSqlite, scope, PROJECT_ID, TASK_ID, null), 'VOLATILE');
  assert.equal(await open(), null);
  assert.equal((await store.listStoredCrewR4TaskBundles(port, identity)).length, 0);
  secureStore.set = originalSet;

  const originalGet = secureStore.get;
  secureStore.get = () => { throw Error('SecureStore unavailable for reading'); };
  await assert.rejects(loadBundleStore(secureStore).readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID));
  secureStore.get = originalGet;
  await store.recordCrewR4BundleAuthority(async () => port, scope, PROJECT_ID, TASK_ID, { ...bundle.task, round: bundle.round });
  assert.equal((await open()).offlineReady, true);

  secureStore.set = () => { throw Error('SecureStore unavailable for writing'); };
  assert.equal(await store.recordCrewR4BundleAuthority(async () => port, scope, PROJECT_ID.toUpperCase(), TASK_ID, null), 'PERSISTED');
  assert.equal(await loadBundleStore(secureStore).readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID), null);
});

async function crewAuthoritySurfaceFixture(t) {
  const secureStore = new Map();
  const store = loadBundleStore(secureStore);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-r4-cp07-'));
  const dbPath = path.join(temp, 'roadguard.db');
  let port = createSqlitePort(dbPath);
  t.after(() => {
    try {
      port.close();
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
  const owner = { actor: CREW_A, environment: 'https://example.test', role: 'REPAIR_CREW', scope: 'first-session' };
  const account = { ...owner, actorId: owner.actor };
  const scope = store.buildCrewR4AccountScope(account);
  const bundle = makeM05Bundle({ evidenceRefs: [] });
  const detail = { ...bundle.task, round: bundle.round, defects: bundle.defects };
  let active = owner;
  let m02 = async () => ({ data: detail });
  let m05 = async () => ({ data: bundle });
  const queue = { currentQueueIdentity: () => active, sameQueueIdentity: value => value === active };
  const modules = new Map();
  const load = (file, exposed) => {
    if (modules.has(file)) return modules.get(file);
    const mod = { exports: {} };
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const js = ts.transpileModule(source + (exposed ? `\nexport { ${exposed} };` : ''), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    vm.runInNewContext(js, {
      module: mod, exports: mod.exports, require: name => {
        if (name === 'react-native') return { StyleSheet: { create: styles => styles } };
        if (name.endsWith('/design-tokens')) {
          const values = new Proxy({}, { get: () => 0 });
          return { colors: values, warmColors: values, warmTypography: values, radius: values, spacing: values };
        }
        if (name.endsWith('/crewTaskR4AuthorityRead')) return load('src/api/crewTaskR4AuthorityRead.ts');
        if (name.endsWith('/crewApi')) return { isCrewResourceId: id => [PROJECT_ID, TASK_ID, CREW_A, CREW_B].includes(id) };
        if (name.endsWith('/upload-queue')) return queue;
        if (name.endsWith('/crewTaskR4BundleStore')) return { ...store, openDefaultCrewR4SqlitePort: async () => port };
        if (name.endsWith('/crewTaskR4Api')) return {
          getCrewTaskDetailR4: (...args) => m02(...args),
          getCrewTaskBundleR4: (...args) => m05(...args),
          classifyCrewR4Error: error => ({ status: error.response?.status, code: error.response?.data?.code ?? error.message }),
        };
        if (name.endsWith('/crew-map-geometry')) return {
          crewDefectCoordinates: point => point,
          crewRouteCoordinates: ({ wgs84Geometry }) => wgs84Geometry.coordinates,
        };
        return {};
      },
    }, { filename: file });
    modules.set(file, mod.exports);
    return mod.exports;
  };
  const { readCrewR4TaskAuthority } = load('src/api/crewTaskR4AuthorityRead.ts');
  const { readMapFacts } = load('src/components/crew/CrewTaskMap.tsx', 'readMapFacts');
  await store.saveCrewR4FullBundle(port, scope, bundle);
  const readRow = kind => port.raw.prepare('SELECT payload FROM local_draft WHERE kind = ?').get(kind)?.payload;
  return {
    detail,
    authorityRead: () => readCrewR4TaskAuthority(owner, PROJECT_ID, TASK_ID),
    map: () => readMapFacts(owner, PROJECT_ID, TASK_ID, true),
    reopen: () => {
      port.close();
      port = createSqlitePort(dbPath);
      return loadBundleStore(secureStore).readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID);
    },
    offlineTasks: () => loadBundleStore(secureStore).listStoredCrewR4TaskBundles(port, account),
    storedBundle: () => readRow('crew_r4_bundle'),
    authority: () => readRow('crew_r4_bundle_authority'),
    m02: handler => { m02 = handler; },
    m05: handler => { m05 = handler; },
    signOut: () => { active = null; },
    switchSession: () => { active = { ...owner, scope: 'second-session' }; },
  };
}

const crewAuthorityFailure = (status, code) => ({ response: { status, data: { code } } });

for (const [surface, status, code] of [['authorityRead', 409, 'assignment_revoked'], ['map', 403, 'access_forbidden']]) {
  test(`CP07 ${surface}: M02 denial blocks the cold offline reader and preserves the stored bundle`, async (t) => {
    const h = await crewAuthoritySurfaceFixture(t);
    const stored = h.storedBundle();
    assert.ok(await h.reopen());
    h.m02(async () => { throw crewAuthorityFailure(status, code); });
    await assert.rejects(h[surface]());
    assert.equal(await h.reopen(), null);
    assert.equal((await h.offlineTasks()).length, 0);
    assert.equal(h.storedBundle(), stored);
  });
}

test('CP07 valid M02 allows R4 recovery and M05 403 leaves M02 geometry and offline authority intact', async (t) => {
  const h = await crewAuthoritySurfaceFixture(t);
  await h.authorityRead();
  assert.equal((await h.map()).coordinates.length, 2);
  h.m05(async () => { throw crewAuthorityFailure(403, 'access_forbidden'); });
  const map = await h.map();
  assert.equal(map.coordinates.length, 0);
  assert.equal(map.markers.length, 1);
  assert.ok(await h.reopen());
  h.m05(async () => { throw crewAuthorityFailure(409, 'assignment_revoked'); });
  await assert.rejects(h.map());
  assert.ok(await h.reopen());
});

for (const [surface, update] of [
  ['authorityRead', { assignmentId: '70000000-0000-4000-8000-000000000072' }],
  ['map', { version: 'AAAAAAAAAAM=' }],
  ['map', { round: 2 }],
]) {
  test(`CP07 ${surface}: M02 records new ${Object.keys(update)[0]} before using any offline bundle`, async (t) => {
    const h = await crewAuthoritySurfaceFixture(t);
    h.m02(async () => ({ data: { ...h.detail, ...update } }));
    const result = await h[surface]();
    if (surface === 'map') assert.equal(result.coordinates.length, 0);
    assert.equal(await h.reopen(), null);
  });
}

test('CP07 401 requires fresh M02 without marking assignment revoked, and network cannot lift the block', async (t) => {
  const h = await crewAuthoritySurfaceFixture(t);
  h.m02(async () => { throw crewAuthorityFailure(401, 'unauthenticated'); });
  await assert.rejects(h.authorityRead(), error => error.response?.status === 401);
  assert.equal(await h.reopen(), null);
  assert.notEqual(JSON.parse(h.authority()).revoked, true);
  h.m02(async () => { throw Error('network_error'); });
  await assert.rejects(h.map(), /network_error/);
  h.m02(async () => ({ data: h.detail }));
  await h.authorityRead();
  assert.ok(await h.reopen());
});

test('CP07 a raw M02 401 after auth signs out still requires revalidation on cold reopen', async (t) => {
  const h = await crewAuthoritySurfaceFixture(t);
  h.m02(async () => {
    h.signOut();
    throw crewAuthorityFailure(401, 'unauthenticated');
  });
  await assert.rejects(h.authorityRead(), error => error.response?.status === 401);
  assert.equal(await h.reopen(), null);
  assert.equal(JSON.parse(h.authority()).revalidationRequired, true);
});

test('CP07 network, wrong resource and late responses after switching session do not write authority', async (t) => {
  const h = await crewAuthoritySurfaceFixture(t);
  h.m02(async () => { throw Error('network_error'); });
  assert.equal((await h.map()).coordinates.length, 2);
  h.m02(async () => ({ data: { ...h.detail, projectId: ROUTE_ID } }));
  await assert.rejects(h.authorityRead());
  let reject;
  h.m02(() => new Promise((_resolve, fail) => { reject = fail; }));
  const load = h.map();
  h.switchSession();
  reject(crewAuthorityFailure(409, 'assignment_revoked'));
  await assert.rejects(load, /session_changed/);
  assert.equal(h.authority(), undefined);
  assert.ok(await h.reopen());
});

test('CP07 a matching resource assigned to another actor blocks the R4 map and cold offline reader', async (t) => {
  const h = await crewAuthoritySurfaceFixture(t);
  h.m02(async () => ({ data: { ...h.detail, crewId: CREW_B } }));
  await assert.rejects(h.authorityRead(), /assignment_revoked/);
  await assert.rejects(h.map(), /assignment_revoked/);
  assert.equal(await h.reopen(), null);
});

test('An offline read in flight cannot return authority from before a concurrent revocation', async (t) => {
  const store = loadBundleStore();
  const port = createSqlitePort(':memory:');
  t.after(() => port.close());
  const scope = store.buildCrewR4AccountScope({ environment: 'https://example.test', actorId: CREW_A, role: 'REPAIR_CREW' });
  await store.saveCrewR4FullBundle(port, scope, makeM05Bundle({ evidenceRefs: [] }));
  let releaseRead;
  let notifyStarted;
  const gate = new Promise(resolve => { releaseRead = resolve; });
  const started = new Promise(resolve => { notifyStarted = resolve; });
  const delayed = {
    ...port,
    getFirstAsync: async (sql, key) => {
      const result = await port.getFirstAsync(sql, key);
      if (key.startsWith('crew-r4-bundle-authority:')) {
        notifyStarted();
        await gate;
      }
      return result;
    },
  };
  const opening = store.readCrewR4OfflineBundle(delayed, scope, PROJECT_ID, TASK_ID);
  await started;
  try {
    assert.equal(await store.recordCrewR4BundleAuthority(async () => port, scope, PROJECT_ID, TASK_ID, null), 'PERSISTED');
  } finally {
    releaseRead();
  }
  assert.equal(await opening, null);
});

test('M05 preparation stops before M06 if a newer round supersedes the bundle during save', async (t) => {
  const store = loadBundleStore();
  const port = createSqlitePort(':memory:');
  t.after(() => port.close());
  const scope = store.buildCrewR4AccountScope({ environment: 'https://example.test', actorId: CREW_A, role: 'REPAIR_CREW' });
  const next = makeM05Bundle({ round: 2, task: { version: 'AAAAAAAAAAM=' }, evidenceRefs: [] });
  const supersededAfterCommit = { ...port, execAsync: async sql => {
    await port.execAsync(sql);
    if (sql === 'COMMIT') await store.saveCrewR4FullBundle(port, scope, next);
  } };
  const unexpectedTransfer = async () => assert.fail('Checked generation must match before transfer');
  await assert.rejects(store.saveAndPrepareCrewR4Bundle(supersededAfterCommit, scope, makeM05Bundle(), null, {
    fetchEvidenceMeta: unexpectedTransfer, downloadBytes: unexpectedTransfer,
    writeLocalFile: unexpectedTransfer, sha256Bytes,
  }), /crew_r4_evidence_stale_bundle/);
  assert.equal((await store.readCrewR4OfflineBundle(port, scope, PROJECT_ID, TASK_ID)).round, 2);
});

test('M06 rolls back final readiness if the session changes during the durable write', async (t) => {
  const store = loadBundleStore();
  const port = createSqlitePort(':memory:');
  t.after(() => port.close());
  const scope = store.buildCrewR4AccountScope({ environment: 'https://example.test', actorId: CREW_A, role: 'REPAIR_CREW' });
  const initial = await store.saveCrewR4FullBundle(port, scope, makeM05Bundle({ evidenceRefs: [{ fileId: FILE_REF_1 }] }));
  assert.equal(initial.offlineReady, false);
  let current = true;
  const switchDuringFinalWrite = { ...port, runAsync: async (sql, ...args) => {
    const result = await port.runAsync(sql, ...args);
    if (args[1] === 'crew_r4_bundle' && JSON.parse(args[2]).offlineReady) current = false;
    return result;
  } };
  const bytes = Buffer.from('reference photo');
  await assert.rejects(store.downloadAndVerifyCrewR4EvidenceRefs(switchDuringFinalWrite, scope, PROJECT_ID, TASK_ID, {
    fetchEvidenceMeta: async () => ({ contentUrl: 'fixture', mediaType: 'image/jpeg', checksumSha256: await sha256Bytes(bytes), expiresAt: '2099-01-01T00:00:00Z' }),
    downloadBytes: async () => bytes,
    writeLocalFile: async () => 'fixture-reference',
    verifyFile: async () => true,
    sha256Bytes,
    assertCurrent: () => { if (!current) throw Error('session_changed'); },
  }), /session_changed/);
  const saved = await port.getFirstAsync('SELECT payload FROM local_draft WHERE kind = ?', 'crew_r4_bundle');
  assert.equal(JSON.parse(saved.payload).offlineReady, false);
  assert.ok(await port.getFirstAsync('SELECT payload FROM local_draft WHERE kind = ?', 'crew_r4_evidence'));
});

test('M06 partial progress survives stop, retry skips intact bytes and renews expired proof once', async (t)=>{
 const store=loadBundleStore(), port=createSqlitePort(':memory:');
 t.after(()=>port.close());
 const scope=store.buildCrewR4AccountScope({environment:'https://example.test', actorId:CREW_A,role:'REPAIR_CREW'});
 await store.saveCrewR4FullBundle(port,scope,makeM05Bundle());
 const saved=new Map(), log=[], progress=[];
 let stop=true, expired=true;
 const deps={
   fetchEvidenceMeta:async (p,t,id)=>{
     log.push(id);
     if(id===FILE_REF_2 && stop) throw Error('offline');
     const stale=id===FILE_REF_2 && expired;
     if(stale) expired=false;
     return {contentUrl:id,mediaType:'image/jpeg',checksumSha256:await sha256Bytes(Buffer.from(id)),expiresAt:stale?'2000-01-01T00:00:00Z':'2099-01-01T00:00:00Z'};
   },
   downloadBytes:async (id,context)=>{assert.equal(id,context.fileId);return Buffer.from(id);},
   sha256Bytes, writeLocalFile:async (id,b)=>{saved.set(id,b);return id;},
   verifyFile:async (id,hash)=>saved.has(id) && await sha256Bytes(saved.get(id))===hash,
   onProgress:(done,total)=>progress.push([done,total]),
 };
 const run=()=>store.downloadAndVerifyCrewR4EvidenceRefs(port,scope,PROJECT_ID,TASK_ID,deps);
 assert.equal((await run()).offlineReady,false);
 assert.deepEqual(progress.at(-1),[1,2]);
 stop=false;
 assert.equal((await run()).offlineReady,true);
 assert.deepEqual(log,[FILE_REF_1,FILE_REF_2,FILE_REF_2,FILE_REF_2]);
 assert.deepEqual(progress.at(-1),[2,2]);
 saved.clear();
 let attempts=0;
 for(const status of [401,404]){
   let calls=0;
   await assert.rejects(store.downloadAndVerifyCrewR4EvidenceRefs(port,scope,PROJECT_ID,TASK_ID,{
     ...deps,downloadBytes:async()=>{calls++;throw {response:{status}}}
   }),error=>error.response?.status===status);
   assert.equal(calls,status===404?2:1);
 }
 await assert.rejects(runWithRevocation(),/assignment_revoked/);
 function runWithRevocation(){return store.downloadAndVerifyCrewR4EvidenceRefs(port,scope,PROJECT_ID,TASK_ID,{...deps,downloadBytes:async()=>{attempts++;throw {response:{status:403}}}})}
 assert.equal(attempts,1);
 attempts=0;
 await assert.rejects(store.downloadAndVerifyCrewR4EvidenceRefs(port,scope,PROJECT_ID,TASK_ID,{
   ...deps,
   fetchEvidenceMeta:async()=>{attempts++;throw {response:{status:409,data:{code:'assignment_revoked'}}};},
 }), /assignment_revoked/);
 assert.equal(attempts,1);
});
test('M06 binary GET stays on configured API, bound to these IDs, and preserves proof bytes',async()=>{
 const calls=[], api={get:async (...args)=>{calls.push(args);return {data:Uint8Array.of(7,8).buffer}}};
 const js=ts.transpileModule(fs.readFileSync('src/api/crewTaskR4Api.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const mod={exports:{}};
 vm.runInNewContext(js,{module:mod,exports:mod.exports,URL,ArrayBuffer,Uint8Array,require:n=>n==='./client'?{apiClient:api,API_BASE_URL:'https://api.test/api/v1'}:{}});
 const {downloadCrewR4EvidenceContent:download}=mod.exports;
 const ctx={projectId:PROJECT_ID,taskId:TASK_ID,fileId:FILE_REF_1};
 const route='/projects/'+PROJECT_ID+'/crew-tasks/'+TASK_ID+'/evidence/'+FILE_REF_1+'/content?proof=abc%2B%3D';
 const url='/api/v1'+route;
 for(const ok of [url,'https://api.test'+url]){
  assert.deepEqual([...await download(ok,ctx)],[7,8]);
  assert.equal(calls.at(-1)[0],route);
  assert.equal(calls.at(-1)[1].responseType,'arraybuffer');
 }
 for(const bad of ['https://evil.test'+url,'//evil.test'+url,'https://user@api.test'+url,url.replace(FILE_REF_1,FILE_REF_2),url.split('?')[0],url+'#x','http://api.test'+url]){
   await assert.rejects(download(bad,ctx),/evidence_url_invalid/);
 }
 assert.equal(calls.length,2);
});
