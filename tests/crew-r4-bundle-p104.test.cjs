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
    runAsync: async (sql, ...params) => { db.prepare(sql).run(...params); },
    getFirstAsync: async (sql, ...params) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql, ...params) => db.prepare(sql).all(...params),
  };
}

function loadBundleStore() {
  const rel = 'src/api/crewTaskR4BundleStore.ts';
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, {
    module: mod,
    exports: mod.exports,
    Uint8Array,
    Buffer,
    require: (name) => {
      if (name === '../offline/database') {
        return {
          openDatabase: () => { throw new Error('use injected sqlite port in node tests'); },
          initDatabase: async () => {},
        };
      }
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
