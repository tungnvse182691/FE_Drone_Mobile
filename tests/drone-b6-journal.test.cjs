const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { harness } = require('./helpers/roadfe-screen.cjs');
const { withTestFixture } = require('./helpers/test-fixture.cjs');

const actor = '10000000-0000-4000-8000-000000000002';
const projectId = '20000000-0000-4000-8000-000000000002';
const missionId = '30000000-0000-4000-8000-000000000002';
const legId = '40000000-0000-4000-8000-000000000002';
const uploadTargetId = '50000000-0000-4000-8000-000000000002';
const videoFileId = '60000000-0000-4000-8000-000000000002';
const uploadId = '70000000-0000-4000-8000-000000000002';
const uploadKey = '80000000-0000-4000-8000-000000000002';
const attachKey = '90000000-0000-4000-8000-000000000002';
const geometryVersion = 'g-1';
const scope = { projectId, missionId, legId, uploadTargetId, geometryVersion, replacesClipId: null };
const file = { purpose: 'SURVEY_VIDEO', checksumSha256: 'a'.repeat(64), sizeBytes: 7, mediaType: 'video/mp4' };

test('B6 protected journal keeps selected byte progress and immutable pending attach through restart', withTestFixture('drone-b6-journal', async fixture => {
  const dbPath = path.join(fixture.directory(), 'b6-drafts.db');
  function start(override = {}) {
    const disk = fixture.openDatabase(dbPath);
    disk.exec('CREATE TABLE IF NOT EXISTS local_draft(id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
    const db = {
      getAllAsync: async (sql, ...args) => disk.prepare(sql).all(...args),
      runAsync: async (sql, ...args) => disk.prepare(sql).run(...args),
    };
    const h = harness({ modules: {
      'expo-constants': { __esModule: true, default: { executionEnvironment: 'bare' }, ExecutionEnvironment: { StoreClient: 'storeClient' } },
      'react-native': { Platform: { OS: 'android', select: choices => choices.android } },
      '../offline/database': { openDatabase: () => db, initDatabase: async () => {} },
      ...override,
    } });
    h.login('DRONE_OPERATOR', actor);
    return { disk, db, h, api: h.load('src/api/droneB6Journal.ts') };
  }
  const first = start();
  const journal = first.api.openDroneB6Journal(scope, () => {});
  await journal.saveTransfer(scope, file, {
    fileName: 'clip.mp4', idempotencyKey: uploadKey,
    progress: { session: { id: uploadId, fileId: videoFileId, status: 'UPLOADING', partSizeBytes: 4, version: 'AAAAAAA/AQM=' }, parts: [{ partNumber: 1, etag: '"aabb"' }] },
  });
  assert.deepEqual(await first.api.listDroneB6RecoveryItems(first.db), [{
    projectId, missionId, legId, state: 'TRANSFER_SAVED', fileName: 'clip.mp4', parts: 1,
  }]);
  const request = { videoFileId, telemetryFileId: null, replacesClipId: null, geometryVersion, ifMatch: '"e1"', idempotencyKey: attachKey };
  await journal.saveAttach({ state: 'PENDING', request });
  assert.deepEqual(await first.api.listDroneB6RecoveryItems(first.db), [{ projectId, missionId, legId, state: 'ATTACH_PENDING' }]);
  const payload = first.disk.prepare('SELECT payload FROM local_draft').all().map(row => row.payload).join('');
  assert.doesNotMatch(payload, /https:\/\/s3|content:\/\/|file:\/\/|signedUrl/i);


  const restarted = start();
  const restored = restarted.api.openDroneB6Journal(scope, () => {});
  assert.deepEqual((await restored.readTransfer(scope, file)).progress.parts, [{ partNumber: 1, etag: '"aabb"' }]);
  assert.equal((await restored.readTransfer(scope, file)).progress.session.version, 'AAAAAAA/AQM=');
  assert.equal((await restored.readTransfer(scope, file)).idempotencyKey, uploadKey);
  assert.equal(await restored.readTransfer(scope, { ...file, checksumSha256: 'b'.repeat(64) }), null);
  const transfer = await restored.readTransfer(scope, file);
  const legacyCompletion = { key: '91000000-0000-4000-8000-000000000002', version: transfer.progress.session.version };
  transfer.progress.parts.push({ partNumber: 2, etag: '"ccdd"' });
  transfer.progress.completion = legacyCompletion;
  await restored.saveTransfer(scope, file, transfer);
  const afterLegacyRestart = start().api.openDroneB6Journal(scope, () => {});
  assert.deepEqual((await afterLegacyRestart.readTransfer(scope, file)).progress.completion, legacyCompletion);
  const rejectedCompletion = { ...legacyCompletion, rejectedByPrecondition: true };
  transfer.progress.completion = rejectedCompletion;
  await afterLegacyRestart.saveTransfer(scope, file, transfer);
  assert.deepEqual(await restored.readAttach(), { state: 'PENDING', request });
  const release = restored.acquire();
  assert.throws(() => restarted.api.openDroneB6Journal(scope, () => {}).acquire(), /b6_journal_busy/);
  release();
  await assert.rejects(restored.saveAttach({ state: 'PENDING', request: { ...request, ifMatch: '"new"' } }), /b6_journal_attach_changed/);
  const session = restarted.h.getAuth();
  restarted.h.client.defaults.baseURL = 'other-env';
  assert.deepEqual(await restarted.api.listDroneB6RecoveryItems(restarted.db), []);
  await assert.rejects(restored.readAttach(), /b6_journal_scope_changed/);
  assert.equal(await restarted.api.openDroneB6Journal(scope, () => {}).readAttach(), null);
  restarted.h.client.defaults.baseURL = 'fixture-env';
  restarted.h.changeAuth({ ...session, token: restarted.h.jwt(actor, 'other-password-session') });
  await assert.rejects(restored.readAttach(), /b6_journal_scope_changed/);
  const relogged = restarted.api.openDroneB6Journal(scope, () => {});
  assert.equal((await restarted.api.listDroneB6RecoveryItems(restarted.db))[0]?.state, 'ATTACH_PENDING');
  assert.deepEqual(await relogged.readAttach(), { state: 'PENDING', request });
  const resumedTransfer = await relogged.readTransfer(scope, file);
  assert.equal(resumedTransfer.idempotencyKey, uploadKey);
  assert.deepEqual(resumedTransfer.progress.completion, rejectedCompletion);
  assert.deepEqual(resumedTransfer.progress.parts, transfer.progress.parts);
  await relogged.saveAttach({ state: 'ACCEPTED', request });
  assert.deepEqual(await restarted.api.listDroneB6RecoveryItems(restarted.db), []);
  const originalRows = restarted.disk.prepare('SELECT id FROM local_draft').all();
  assert.equal(originalRows.length, 2);
  assert.ok(originalRows.every(row => !row.id.includes('other-password-session')));
  restarted.h.logout();
  await assert.rejects(restored.readAttach(), /b6_journal_scope_changed/);
  restarted.h.login('DRONE_OPERATOR', '10000000-0000-4000-8000-000000000003');
  const other = restarted.api.openDroneB6Journal(scope, () => {});
  assert.deepEqual(await restarted.api.listDroneB6RecoveryItems(restarted.db), []);
  assert.equal(await other.readAttach(), null);
  assert.equal(await other.readTransfer(scope, file), null);

  const expoGo = start({ 'expo-constants': { __esModule: true, default: { executionEnvironment: 'storeClient' }, ExecutionEnvironment: { StoreClient: 'storeClient' } } });
  await assert.rejects(expoGo.api.openDroneB6Journal(scope, () => {}).readAttach(), /b6_journal_unavailable/);
  const browser = start({ 'react-native': { Platform: { OS: 'web' } } });
  const webJournal = browser.api.openDroneB6Journal(scope, () => {});
  assert.equal(webJournal.persistent, false);
  assert.equal(await webJournal.readAttach(), null);
}));

test('B6 M17 response journal persists immutable PENDING response across restart and reconciles cleanly', withTestFixture('drone-b6-response-journal', async fixture => {
  const dbPath = path.join(fixture.directory(), 'm17-journal.db');
  function start() {
    const disk = fixture.openDatabase(dbPath);
    disk.exec('CREATE TABLE IF NOT EXISTS local_draft(id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
    const db = {
      getAllAsync: async (sql, ...args) => disk.prepare(sql).all(...args),
      runAsync: async (sql, ...args) => disk.prepare(sql).run(...args),
    };
    const h = harness({
      modules: {
        'expo-constants': { __esModule: true, default: { executionEnvironment: 'bare' }, ExecutionEnvironment: { StoreClient: 'storeClient' } },
        'react-native': { Platform: { OS: 'android', select: choices => choices.android } },
        '../offline/database': { openDatabase: () => db, initDatabase: async () => {} },
      },
    });
    h.client.defaults.baseURL = 'fixture-env';
    h.login('DRONE_OPERATOR', actor);
    return { disk, db, h, api: h.load('src/api/droneB6Journal.ts') };
  }
  const missionScope = { projectId, missionId };
  const req = {
    decision: 'ACCEPT',
    droneId: '70000000-0000-4000-8000-000000000051',
    reason: null,
    ifMatch: '"v1"',
    idempotencyKey: '50000000-0000-4000-8000-000000000099',
  };
  const first = start();
  const j1 = first.api.openDroneB6ResponseJournal(missionScope, () => {});
  const release1 = j1.acquire();
  assert.equal(await j1.readResponse(), null);
  await j1.saveResponse({ state: 'PENDING', request: req });
  release1();
  first.disk.close();

  const restarted = start();
  const j2 = restarted.api.openDroneB6ResponseJournal(missionScope, () => {});
  assert.deepEqual(await j2.readResponse(), { state: 'PENDING', request: req });
  await assert.rejects(
    j2.saveResponse({ state: 'PENDING', request: { ...req, idempotencyKey: '50000000-0000-4000-8000-000000000098' } }),
    /b6_journal_response_changed/,
  );
  await j2.saveResponse({ state: 'ACCEPTED', request: req });
  assert.deepEqual(await j2.readResponse(), { state: 'ACCEPTED', request: req });
  restarted.disk.close();
}));
