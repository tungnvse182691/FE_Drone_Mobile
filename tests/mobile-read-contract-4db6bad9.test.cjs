const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');

const actor = '11111111-1111-4111-8111-111111111111';
const project = '22222222-2222-4222-8222-222222222222';
const task = '33333333-3333-4333-8333-333333333333';
const assignment = '44444444-4444-4444-8444-444444444444';
const report = '55555555-5555-4555-8555-555555555555';
const version = 'AAAAAAAAAAE=';
const etag = '"AAAAAAAAAAE="';
const asOf = '2026-12-20T10:00:00Z';

function readOnlyTransport(routes) {
  const calls = [];
  const get = async (url, config) => {
    calls.push({ method: 'GET', url, config });
    assert.ok(routes.has(url), `GET outside the pinned read contract: ${url}`);
    return routes.get(url)(config ?? {});
  };
  const apiClient = new Proxy({ get }, {
    get(target, method) {
      if (method === 'get') return target.get;
      return (...args) => {
        calls.push({ method, url: args[0] });
        assert.fail(`Unexpected transport operation: ${String(method)}`);
      };
    },
  });
  return { apiClient, calls };
}

function readModules(apiClient, queue, extra = []) {
  const allowed = new Set([
    'src/api/crewApi.ts', 'src/api/reporterApi.ts', 'src/api/droneApi.ts',
    'src/api/reporterR4Api.ts', 'src/api/reporterProgress.ts', 'src/api/reporterValidation.ts',
    'src/api/problemDetails.ts', 'src/utils/crew-chainage.ts', 'src/utils/uuid.ts',
    'src/api/droneSurveyResponse.ts', 'src/api/droneSurveyResources.ts',
    'src/api/droneSurveyDataset.ts', 'src/api/droneSha256.ts', 'src/api/uploadPartUrlRenewal.ts',
  ]);
  const cache = new Map();
  const boundary = new Map([
    ['src/api/client.ts', { apiClient, bareClient: apiClient }],
    ['src/offline/upload-queue.ts', queue],
    ['src/api/operatorOfflineCache.ts', { rememberSurveyWork: async () => {} }],
    ['src/api/crewAssignmentAuthority.ts', { crewAssignmentEndRevision: () => 0, isCrewAssignmentEnded: () => false }],
    ['src/api/authRateLimit.ts', {}], ['src/api/reporterOtp.ts', {}],
    ['src/api/evidencePreviewTransport.ts', {}], ['src/api/evidencePreviewFiles.ts', {}],
    ['axios', { create: () => apiClient }], ['expo-crypto', {}], ['expo-file-system', {}],
    ...extra,
  ]);
  function load(source) {
    if (boundary.has(source)) return boundary.get(source);
    assert.ok(allowed.has(source), `Unmapped fixture dependency: ${source}`);
    if (cache.has(source)) return cache.get(source).exports;
    const module = { exports: {} };
    cache.set(source, module);
    const contents = fs.readFileSync(path.join(__dirname, '..', source), 'utf8');
    const code = ts.transpileModule(contents, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    }).outputText;
    vm.runInNewContext(code, {
      module, exports: module.exports,
      require: id => load(id.startsWith('.') ? path.posix.join(path.posix.dirname(source), `${id}.ts`) : id),
    }, { filename: source });
    return module.exports;
  }
  return load;
}

function surveyResponseFixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE local_draft(id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
  const baseURL = 'https://example.test/api/v1';
  const owner = { actorId: actor, projectId: project, taskId: task };
  const scope = sid => JSON.stringify([baseURL, JSON.stringify([actor, sid]), `survey-v2:${project}:${task}`]);
  let current = true;
  const input = { ...owner, scopeKey: scope('session-1'), isCurrent: () => current };
  const row = { id: task, projectId: project, operatorId: actor, status: 'REASSIGNED', version };
  const calls = [];
  const fixture = {
    input, scope, calls, db, current: value => { current = value; },
    get: async () => ({ data: row, headers: { etag } }),
    post: async () => ({
      status: 200, data: { ...row, status: 'ACCEPTED', version: 'AAAAAAAAAAI=' }, headers: { etag: '"AAAAAAAAAAI="' },
    }),
    storageFailure: false,
  };
  let keys = 0;
  const client = {
    defaults: { baseURL },
    get: async (...args) => { calls.push(['get', ...args]); return fixture.get(...args); },
    post: async (...args) => {
      const persisted = db.prepare('SELECT payload FROM local_draft ORDER BY rowid DESC LIMIT 1').get();
      assert.equal(JSON.parse(persisted.payload).phase, 'UNKNOWN_OUTCOME');
      calls.push(['post', ...args]);
      return fixture.post(...args);
    },
  };
  fixture.load = () => readModules(client, undefined, [
    ['react-native', { Platform: { OS: 'android' } }],
    ['expo-crypto', { randomUUID: () => `11111111-1111-4111-8111-${String(++keys).padStart(12, '0')}` }],
    ['src/offline/database.ts', {
      initDatabase: async () => {},
      openDatabase: () => ({
        getAllAsync: async (sql, ...args) => db.prepare(sql).all(...args),
        runAsync: async (sql, ...args) => {
          if (fixture.storageFailure) throw new Error('storage unavailable');
          return db.prepare(sql).run(...args);
        },
      }),
    }],
  ])('src/api/droneSurveyResponse.ts');
  return fixture;
}

const surveyId = n => `77777777-7777-4777-8777-${String(n).padStart(12, '0')}`;
const band = { routeVersionId: surveyId(1), segmentSetId: surveyId(2), segmentIds: [surveyId(3)], targetBand: 'SURFACE' };
const surveyResource = () => ({ actorId: actor, projectId: project, taskId: task,
  signal: new AbortController().signal, isCurrent: () => true });

test('Survey V2 geometry renders only assigned WGS84 and drops superseded work', async () => {
  const workUrl = `/survey-tasks/${task}/work-package`;
  const mapUrl = `/projects/${project}/geometry-package`;
  const coordinates = [[106.6, 10.7], [106.7, 10.8]];
  const work = { schemaVersion: 'anh01.survey-work.v1', task: { id: task, projectId: project, operatorId: actor,
    version, scope: [band] }, scopeVersion: version, geometryRefs: [band],
    accessPoint: { point: { longitude: 106.6, latitude: 10.7 } } };
  const geometry = { projectId: project, route: { routeVersionId: band.routeVersionId, projectId: project },
    segmentSet: { id: band.segmentSetId, routeVersionId: band.routeVersionId, segments: [
      { id: band.segmentIds[0], sequence: 1, wgs84Geometry: { type: 'LineString', coordinates } },
      { id: surveyId(4), sequence: 2, wgs84Geometry: { type: 'LineString', coordinates } },
    ] } };
  const routes = new Map([[workUrl, () => ({ data: work })], [mapUrl, ({ params }) => {
    assert.equal(params.routeVersionId, band.routeVersionId);
    assert.equal(params.segmentSetId, band.segmentSetId);
    return { data: geometry };
  }]]);
  const transport = readOnlyTransport(routes);
  const api = readModules(transport.apiClient)('src/api/droneSurveyResources.ts');
  const map = await api.readSurveyMap(surveyResource());
  assert.equal(map.segments.length, 1);
  assert.deepEqual(map.segments[0].coordinates, coordinates);
  assert.equal(map.accessPoint.join(','), '106.6,10.7');
  geometry.segmentSet.segments[0].wgs84Geometry.coordinates = [[10.7, 106.6], [10.8, 106.7]];
  assert.equal((await api.readSurveyMap(surveyResource())).missingGeometry, true);
  work.geometryRefs = [{ ...band, segmentIds: [surveyId(4)] }];
  await assert.rejects(api.readSurveyMap(surveyResource()), /geometry_scope/);
  assert.equal(transport.calls.at(-1).url, workUrl);
  let current = true;
  routes.set(workUrl, () => { current = false; return { data: work }; });
  await assert.rejects(api.readSurveyMap({ ...surveyResource(), isCurrent: () => current }), /superseded/);
});

test('Survey V2 coverage uses datasetId and validates dataset/task/project and processing scope', async () => {
  const datasetId = surveyId(11);
  const datasetUrl = `/datasets/${datasetId}`;
  const detail = { id: datasetId, surveyTaskId: task, projectId: project, dataVersionId: surveyId(12),
    version, submittedAt: asOf, scope: [band] };
  const coverage = { datasetId, items: [{ scope: band, overallCoverage: 'UNKNOWN' }] };
  const routes = new Map([[datasetUrl, () => ({ data: detail })], [datasetUrl + '/coverage', () => ({ data: coverage })],
    [`/survey-tasks/${task}/eligible-drones`, ({ params }) => {
      assert.equal(params.cursor, 'opaque');
      return { data: { items: [{ id: surveyId(13), serialNo: 'Fixture Drone' }], nextCursor: null } };
    }]]);
  const transport = readOnlyTransport(routes);
  const api = readModules(transport.apiClient)('src/api/droneSurveyResources.ts');
  const result = await api.readSurveyDatasetCoverage(surveyResource(), datasetId);
  assert.equal(result.dataset.dataVersionId, surveyId(12));
  assert.equal(result.coverage.items[0].overallCoverage, 'UNKNOWN');
  coverage.items[0].scope = { ...band, segmentIds: [surveyId(99)] };
  await assert.rejects(api.readSurveyDatasetCoverage(surveyResource(), datasetId), /coverage_scope/);
  detail.surveyTaskId = surveyId(14);
  await assert.rejects(api.readSurveyDatasetCoverage(surveyResource(), datasetId), /dataset_scope/);
  assert.equal(transport.calls.at(-1).url, datasetUrl);
  assert.equal((await api.readEligibleSurveyDrones(surveyResource(), 'opaque')).items[0].id, surveyId(13));
});

function surveyDatasetFixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE local_draft(id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
  const baseURL = 'https://example.test/api/v1';
  const scoped = session => ({ ...surveyResource(), scopeKey: JSON.stringify([baseURL,
    JSON.stringify([actor, session]), `survey-v2:${project}:${task}`]) });
  const input = scoped('session-1');
  let keys = 100;
  const uploads = new Map(), files = new Map(), calls = [];
  const fixture = { db, scoped, input, uploads, files, calls, loss: new Set(), writesBlocked: false, taskStatus: 'ACCEPTED' };
  const client = {
    defaults: { baseURL },
    get: async url => {
      calls.push(['get', url]);
      if (url === `/survey-tasks/${task}`) return {
        data: { id: task, projectId: project, operatorId: actor, status: fixture.taskStatus, version }, headers: { etag },
      };
      if (url === `/survey-tasks/${task}/work-package`) return { data: { schemaVersion: 'anh01.survey-work.v1',
        task: { id: task, projectId: project, operatorId: actor, version, scope: [band] },
        scopeVersion: version, geometryRefs: [band] } };
      const [, type, id] = url.split('/');
      const row = type === 'uploads' ? uploads.get(id) : files.get(id);
      assert.ok(row, url);
      return { data: { ...row } };
    },
    post: async (url, body, { headers }) => {
      const rows = db.prepare('SELECT payload FROM local_draft').all().map(row => JSON.parse(row.payload).command);
      const key = headers['Idempotency-Key'];
      assert.ok(rows.some(row => row.key === key || row.pendingPart?.key === key || row.complete?.key === key), 'durable before POST');
      calls.push(['post', url, JSON.parse(JSON.stringify(body)), { ...headers }]);
      if (url === '/uploads') {
        assert.equal(body.targetId, task);
        assert.equal(body.projectId, project);
        const upload = [...uploads.values()].find(row => row.key === key) ?? (() => {
          const row = { key, id: surveyId(++keys), fileId: surveyId(++keys), partSizeBytes: 5,
            status: 'PENDING', version, expiresAt: '2099-01-01T00:00:00Z' };
          uploads.set(row.id, row);
          files.set(row.fileId, { id: row.fileId, status: 'VERIFYING', sizeBytes: body.sizeBytes,
            mediaType: body.mediaType, checksumSha256: body.checksumSha256, version });
          return row;
        })();
        if (fixture.loss.delete('create')) throw new Error('lost create');
        return { status: 201, data: { ...upload } };
      }
      if (url === `/survey-tasks/${task}/datasets`) {
        fixture.taskStatus = 'SUBMITTED';
        if (fixture.loss.delete('submit')) throw new Error('lost submit');
        return { status: 201, headers: { etag }, data: { id: surveyId(99), surveyTaskId: task, dataVersionId: surveyId(98),
          telemetryStatus: body.telemetryFileIds.length ? 'PRESENT' : 'MISSING', version } };
      }
      const [, , id, action] = url.split('/');
      const row = uploads.get(id);
      assert.ok(row, url);
      if (action === 'part-urls') {
        row.status = 'UPLOADING';
        if (fixture.loss.delete('urls')) throw new Error('lost URLs');
        return { data: { parts: body.partNumbers.map(partNumber =>
          ({ partNumber, expiresAt: row.expiresAt, url: 'https://storage.example.test/part-fixture' })) } };
      }
      assert.equal(action, 'complete');
      assert.equal(headers['If-Match'], etag);
      row.status = 'VERIFYING';
      if (fixture.loss.delete('complete')) throw new Error('lost complete');
      return { status: 202, data: { ...row } };
    },
  };
  fixture.verified = () => {
    for (const session of uploads.values()) {
      session.status = 'VERIFIED';
      files.get(session.fileId).status = 'VERIFIED';
    }
  };
  fixture.load = () => readModules(client, undefined, [
    ['react-native', { Platform: { OS: 'android' } }],
    ['expo-crypto', { randomUUID: () => surveyId(++keys) }],
    ['src/api/droneStorageTransfer.ts', { putDroneStorageBytes: async () => '"part-fixture"' }],
    ['src/offline/database.ts', { initDatabase: async () => {}, openDatabase: () => ({
      getAllAsync: async (sql, ...args) => db.prepare(sql).all(...args),
      runAsync: async (sql, ...args) => {
        if (fixture.writesBlocked) throw new Error('storage unavailable');
        return db.prepare(sql).run(...args);
      },
    }) }],
  ])('src/api/droneSurveyDataset.ts');
  return fixture;
}

const surveyFile = (purpose, name, value) => ({ purpose, fileName: name, sizeBytes: 8,
  readRange: async (start, end) => new Uint8Array(end - start).fill(value) });

test('Survey V2 upload resumes exact persisted requests, checks file readback and submits the exact dataset after restart', async t => {
  const f = surveyDatasetFixture(t);
  const video = surveyFile('SURVEY_VIDEO', 'video.mp4', 1);
  const telemetry = surveyFile('TELEMETRY', 'video.srt', 2);
  f.loss.add('create');
  f.loss.add('urls');
  f.loss.add('complete');
  await assert.rejects(f.load().uploadSurveyFile(f.input, video), /lost create/);
  await assert.rejects(f.load().uploadSurveyFile(f.scoped('other-session'), video), /dataset_session/);
  await assert.rejects(f.load().uploadSurveyFile(f.input, video), /lost URLs/);
  await assert.rejects(f.load().uploadSurveyFile(f.input, video), /lost complete/);
  const videoState = await f.load().uploadSurveyFile(f.input, video);
  const telemetryState = await f.load().uploadSurveyFile(f.input, telemetry);
  assert.equal(videoState.fileId, null);
  assert.equal(telemetryState.fileId, null);
  const posts = route => f.calls.filter(([method, url]) => method === 'post' && route.test(url));
  assert.deepEqual(posts(/^\/uploads$/)[0], posts(/^\/uploads$/)[1]);
  assert.deepEqual(posts(/\/part-urls$/)[0], posts(/\/part-urls$/)[1]);
  assert.equal(posts(/\/complete$/).length, 2);
  assert.deepEqual([...f.files.values()].map(file => file.mediaType), ['video/mp4', 'application/x-subrip']);
  const payload = { files: [videoState.ref, telemetryState.ref], recordedAt: asOf, deviceId: surveyId(13), etag };
  await assert.rejects(f.load().submitSurveyDataset(f.input, payload), /not_verified/);
  assert.equal(posts(/\/datasets$/).length, 0);
  f.verified();
  const [videoFileId, telemetryFileId] = [...f.files.keys()];
  f.files.get(videoFileId).sizeBytes++;
  await assert.rejects(f.load().submitSurveyDataset(f.input, payload), /file_receipt/);
  assert.equal(posts(/\/datasets$/).length, 0);
  f.files.get(videoFileId).sizeBytes--;
  payload.pairs = [{ videoFileId, telemetryFileId, timeOffsetMilliseconds: -20 }];
  f.loss.add('submit');
  await assert.rejects(f.load().submitSurveyDataset(f.input, payload), /lost submit/);
  const receipt = await f.load().submitSurveyDataset(f.input);
  assert.equal(receipt.id, surveyId(99));
  assert.equal(receipt.surveyTaskId, task);
  assert.equal(receipt.dataVersionId, surveyId(98));
  assert.deepEqual(posts(/\/datasets$/)[0], posts(/\/datasets$/)[1]);
  assert.deepEqual(posts(/\/datasets$/)[0][2], { videoFileIds: [videoFileId], telemetryFileIds: [telemetryFileId],
    deviceId: payload.deviceId, recordedAt: new Date(asOf).toISOString(), scope: [band], pairs: payload.pairs });
  await f.load().submitSurveyDataset(f.input);
  assert.equal(posts(/\/datasets$/).length, 2);
});

test('Survey V2 upload sends no POST after failed storage or a lost session', async t => {
  const f = surveyDatasetFixture(t);
  const file = surveyFile('SURVEY_VIDEO', 'video.mp4', 1);
  f.writesBlocked = true;
  await assert.rejects(f.load().uploadSurveyFile(f.input, file), /storage unavailable/);
  f.writesBlocked = false;
  await assert.rejects(f.load().uploadSurveyFile({ ...f.input, isCurrent: () => false }, file), /dataset_session/);
  assert.equal(f.calls.filter(call => call[0] === 'post').length, 0);
});

test('Survey V2 submits one VERIFIED MP4 without SRT and replays the exact command after restart', async t => {
  const f = surveyDatasetFixture(t);
  const { ref } = await f.load().uploadSurveyFile(f.input, surveyFile('SURVEY_VIDEO', 'video.mp4', 1));
  const input = { files: [ref], recordedAt: asOf, deviceId: surveyId(13), etag };
  const posts = () => f.calls.filter(([method, url]) => method === 'post' && url === `/survey-tasks/${task}/datasets`);
  await assert.rejects(f.load().submitSurveyDataset(f.input, input), /not_verified/);
  assert.equal(posts().length, 0);
  f.verified();
  f.loss.add('submit');
  await assert.rejects(f.load().submitSurveyDataset(f.input, input), /lost submit/);
  const draft = await f.load().readSurveyDatasetDraft(f.input);
  assert.equal(draft.pending, 'current');
  assert.equal(draft.files.length, 1);
  const receipt = await f.load().submitSurveyDataset(f.input);
  assert.equal(receipt.telemetryStatus, 'MISSING');
  assert.equal(receipt.surveyTaskId, task);
  assert.equal(posts().length, 2);
  assert.deepEqual(posts()[0], posts()[1]);
  assert.deepEqual(posts()[0][2], { videoFileIds: [...f.files.keys()], telemetryFileIds: [],
    deviceId: input.deviceId, recordedAt: new Date(asOf).toISOString(), scope: [band] });
  assert.equal(posts()[0][3]['If-Match'], etag);
  assert.equal((await f.load().readSurveyDatasetDraft(f.input)).pending, null);
});

test('Survey V2 rejects SRT alone and refuses a video journal with mismatched purpose or task', async t => {
  const f = surveyDatasetFixture(t);
  const video = await f.load().uploadSurveyFile(f.input, surveyFile('SURVEY_VIDEO', 'video.mp4', 1));
  const telemetry = await f.load().uploadSurveyFile(f.input, surveyFile('TELEMETRY', 'video.srt', 2));
  f.verified();
  const input = { recordedAt: asOf, deviceId: surveyId(13), etag };
  await assert.rejects(f.load().submitSurveyDataset(f.input, { ...input, files: [telemetry.ref] }), /survey_dataset_files/);
  const row = f.db.prepare("SELECT id, payload FROM local_draft WHERE id LIKE '%:SURVEY_VIDEO:%'").get();
  for (const mismatch of [{ targetId: surveyId(88) }, { purpose: 'TELEMETRY' }]) {
    const journal = JSON.parse(row.payload);
    Object.assign(journal.command.body, mismatch);
    f.db.prepare('UPDATE local_draft SET payload = ? WHERE id = ?').run(JSON.stringify(journal), row.id);
    await assert.rejects(f.load().submitSurveyDataset(f.input, { ...input, files: [video.ref] }), /survey_file_scope/);
  }
  assert.equal(f.calls.some(([method, url]) => method === 'post' && url.endsWith('/datasets')), false);
});

test('Survey V2 sends no response until durable, rejects stale ETags, and blocks duplicate taps', async t => {
  const f = surveyResponseFixture(t);
  const api = f.load();
  f.storageFailure = true;
  await assert.rejects(api.respondToSurveyTask(f.input, { operation: 'accept', etag }));
  assert.equal(f.calls.filter(([m]) => m === 'post').length, 0);
  f.storageFailure = false;
  await assert.rejects(api.respondToSurveyTask(f.input, { operation: 'accept', etag: '"AAAAAAAAAAI="' }), /survey_response_stale/);
  const submit = api.respondToSurveyTask(f.input, { operation: 'accept', etag });
  await assert.rejects(api.respondToSurveyTask(f.input, { operation: 'accept', etag }), /survey_response_busy/);
  assert.equal((await submit).data.status, 'ACCEPTED');
  const [post] = f.calls.filter(([method]) => method === 'post');
  assert.equal(post[1], `/survey-tasks/${task}/accept`);
  assert.equal(post[2], undefined);
  assert.equal(post[3].headers['If-Match'], etag);
});

test('Survey V2 restores a decline after reload and requires an exact POST receipt even when GET is forbidden', async t => {
  const f = surveyResponseFixture(t);
  const api = f.load();
  const receipt = { status: 200, data: { id: task, projectId: project, operatorId: actor, status: 'REJECTED',
    version: 'AAAAAAAAAAI=' }, headers: { etag: '"AAAAAAAAAAI="' } };
  f.post = async () => { throw new Error('lost response'); };
  await assert.rejects(api.respondToSurveyTask(f.input, { operation: 'decline', etag, reason: '  Gió mạnh  ' }));
  const reopened = f.load();
  assert.equal((await reopened.readPendingSurveyResponse(f.input)).operation, 'decline');
  assert.equal((await reopened.readPendingSurveyResponse({ ...f.input, scopeKey: f.scope('session-2') })).replayEtag, null);
  await assert.rejects(reopened.respondToSurveyTask({ ...f.input, scopeKey: f.scope('session-2') }), /survey_response_session/);
  f.get = async () => { throw Object.assign(new Error('ended assignment'), { response: { status: 403 } }); };
  f.post = async () => { throw Object.assign(new Error('scope revoked'), { response: { status: 403 } }); };
  await assert.rejects(reopened.respondToSurveyTask(f.input), e => e.response?.status === 403);
  assert.equal(f.calls.filter(([method]) => method === 'post').length, 2);
  assert.equal((await reopened.readPendingSurveyResponse(f.input)).operation, 'decline');
  f.post = async () => receipt;
  assert.equal((await reopened.respondToSurveyTask(f.input)).data.status, 'REJECTED');
  const [first, ...replays] = f.calls.filter(([method]) => method === 'post');
  assert.equal(JSON.stringify(first[2]), '{"reason":"Gió mạnh"}');
  for (const replay of replays) assert.equal(JSON.stringify(first), JSON.stringify(replay));
  assert.equal(await reopened.readPendingSurveyResponse(f.input), null);
});

test('Survey V2 reconciles a lost accept from authoritative readback without another POST', async t => {
  const f = surveyResponseFixture(t);
  const receipt = await f.post();
  f.post = async () => { throw new Error('lost response'); };
  await assert.rejects(f.load().respondToSurveyTask(f.input, { operation: 'accept', etag }), /lost response/);
  const reopened = f.load();
  for (const field of ['id', 'operatorId', 'projectId', 'version']) {
    f.get = async () => ({ ...receipt, data: { ...receipt.data, [field]: project === receipt.data[field] ? task : project } });
    await assert.rejects(reopened.respondToSurveyTask(f.input));
    assert.equal((await reopened.readPendingSurveyResponse(f.input)).operation, 'accept');
  }
  f.get = async () => { throw Object.assign(new Error('forbidden'), { response: { status: 403 } }); };
  await assert.rejects(reopened.respondToSurveyTask(f.input), e => e.response?.status === 403);
  f.get = async () => receipt;
  assert.equal((await reopened.respondToSurveyTask(f.input)).data.status, 'ACCEPTED');
  assert.equal(f.calls.filter(([method]) => method === 'post').length, 1);
  assert.equal(await reopened.readPendingSurveyResponse(f.input), null);
});

test('Survey V2 missing version and stale session stop dispatch without losing the previous command', async t => {
  const f = surveyResponseFixture(t);
  const api = f.load();
  const get = f.get;
  f.get = async () => {
    const result = await get();
    return { ...result, data: { ...result.data, version: undefined } };
  };
  await assert.rejects(api.respondToSurveyTask(f.input, { operation: 'accept', etag }), /survey_response_stale/);
  f.get = async () => {
    f.current(false);
    return get();
  };
  await assert.rejects(api.respondToSurveyTask(f.input, { operation: 'accept', etag }), /superseded|session/);
  assert.equal(f.calls.filter(([method]) => method === 'post').length, 0);
  f.current(true);
  f.get = get;
  const post = f.post;
  f.post = async () => {
    f.current(false);
    return post();
  };
  await assert.rejects(api.respondToSurveyTask(f.input, { operation: 'accept', etag }), /survey_response_session/);
  f.current(true);
  assert.equal((await f.load().readPendingSurveyResponse(f.input)).operation, 'accept');
  for (const changed of [{ actorId: task }, { projectId: task }, { taskId: actor }]) {
    await assert.rejects(api.respondToSurveyTask({ ...f.input, ...changed }), /survey_response_scope_invalid/);
  }
  assert.equal(f.calls.filter(([method]) => method === 'post').length, 1);
});

test('Survey V2 cancellation during a response keeps the original decline command after reload', async t => {
  const f = surveyResponseFixture(t);
  const controller = new AbortController();
  const receipt = { status: 200, data: { id: task, projectId: project, operatorId: actor, status: 'REJECTED',
    version: 'AAAAAAAAAAI=' }, headers: { etag: '"AAAAAAAAAAI="' } };
  f.post = async () => {
    controller.abort();
    return receipt;
  };
  await assert.rejects(f.load().respondToSurveyTask({ ...f.input, signal: controller.signal },
    { operation: 'decline', etag, reason: 'Cần đổi lịch khảo sát' }), /survey_response_session/);
  const saved = await f.load().readPendingSurveyResponse(f.input);
  assert.equal(saved.operation, 'decline');
  assert.equal(saved.replayEtag, etag);
  f.get = async () => { throw Object.assign(new Error('ended assignment'), { response: { status: 403 } }); };
  f.post = async () => receipt;
  await f.load().respondToSurveyTask(f.input);
  const posts = f.calls.filter(([method]) => method === 'post');
  assert.equal(posts.length, 2);
  const wire = ([method, url, body, { headers }]) => JSON.stringify([method, url, body, headers]);
  assert.equal(wire(posts[0]), wire(posts[1]));
  assert.equal(await f.load().readPendingSurveyResponse(f.input), null);
});

test('Survey V2 only releases first-attempt definitive rejections and preserves an unknown replay', async t => {
  const f = surveyResponseFixture(t);
  const api = f.load();
  for (const status of [401, 403, 404, 409, 412, 428]) {
    f.post = async () => { throw Object.assign(new Error('rejected'), { response: { status } }); };
    await assert.rejects(api.respondToSurveyTask(f.input, { operation: 'accept', etag }), e => e.response?.status === status);
    assert.equal(await api.readPendingSurveyResponse(f.input), null);
  }
  f.post = async () => ({ status: 200, data: { id: task, projectId: task }, headers: { etag } });
  await assert.rejects(api.respondToSurveyTask(f.input, { operation: 'accept', etag }), /survey_response_receipt_invalid/);
  f.post = async () => { throw Object.assign(new Error('rejected'), { response: { status: 412 } }); };
  await assert.rejects(api.respondToSurveyTask(f.input), e => e.response?.status === 412);
  assert.equal((await api.readPendingSurveyResponse(f.input)).operation, 'accept');
});

test('Crew API-037 → API-080 keeps task/project, opaque cursor and nullable mode; current session owns the read', async () => {
  const listUrl = '/me/inspection-tasks';
  const detailUrl = `/projects/${project}/field-inspection-tasks/${task}`;
  const summary = { id: task, projectId: project, crewId: actor, assignmentId: assignment, assignmentStatus: 'ACTIVE',
    acceptanceOutcome: 'PENDING', isHistory: false, mode: null, status: 'NEWASSIGNED', version, defectIds: [],
    policyVersionId: null, dueAt: null };
  const detail = { id: task, projectId: project, assignedToUserId: actor, assignmentId: assignment,
    mode: 'MEASURE_ONLY', status: 'NewAssigned', version, defectIds: [] };
  const routes = new Map([
    [listUrl, ({ params }) => ({ data: { items: params.cursor ? [] : [summary], nextCursor: params.cursor ? null : 'crew-next', asOf } })],
    [detailUrl, () => ({ data: detail, headers: { etag } })],
  ]);
  const { apiClient, calls } = readOnlyTransport(routes);
  const owner = { actor, role: 'REPAIR_CREW', scope: 'crew-fixture-current' };
  let active = owner;
  const api = readModules(apiClient, { currentQueueIdentity: () => active, sameQueueIdentity: identity => identity === active })('src/api/crewApi.ts');
  const signal = new AbortController().signal;
  const options = api.crewInboxOptions(owner.scope, { actorId: actor, assertCurrent() { assert.equal(active, owner); } }, { limit: 15 });
  const first = await options.queryFn({ pageParam: null, signal });
  const [row] = api.collectCrewAssignments([first], actor);
  assert.equal(row.task_mode, 'UNKNOWN');
  assert.equal(row.coordinates, null);
  assert.equal(row.status, 'NEWASSIGNED');
  assert.equal(api.crewAssignmentCanOpen(row), true);
  const cursor = options.getNextPageParam(first, [first], null, [null]);
  assert.equal(cursor, 'crew-next');
  const next = await options.queryFn({ pageParam: cursor, signal });
  assert.equal(next.items.length, 0);
  assert.equal(next.nextCursor, null);
  const opened = await api.getFieldInspectionTaskDetailReal(row.projectId, row.id, signal);
  api.validateCrewTaskDetail(opened.data, opened.etag, row.projectId, row.id, actor);
  assert.equal(opened.data.mode, 'MEASURE_ONLY');
  assert.equal(opened.etag, etag);
  assert.throws(() => api.collectCrewAssignments([first], project), /identity|actor|scope/);
  routes.set(detailUrl, () => { active = { ...owner }; return { data: detail, headers: { etag } }; });
  await assert.rejects(api.getFieldInspectionTaskDetailReal(row.projectId, row.id, signal), /crew_task_read_superseded/);
  assert.deepEqual(calls.map(({ method, url, config }) => [method, url, config?.params?.limit, config?.params?.cursor]), [
    ['GET', listUrl, 15, undefined], ['GET', listUrl, 15, 'crew-next'], ['GET', detailUrl, undefined, undefined],
    ['GET', detailUrl, undefined, undefined],
  ]);
  assert.ok(calls.every(call => call.config.signal === signal));
});

test('Operator Survey V2 keeps server filtering, cursor, actor, project and task identity', async () => {
  const summary = { id: task, projectId: project, operatorId: actor, status: 'REASSIGNED',
    scope: [], dueAt: null, projectName: 'Fixture', version, surveyType: 'UNKNOWN' };
  const listUrl = '/me/survey-tasks';
  const detailUrl = `/survey-tasks/${task}`;
  const routes = new Map([
    [listUrl, ({ params }) => ({ data: { items: params.cursor ? [] : [summary], nextCursor: params.cursor ? null : 'opaque', asOf } })],
    [detailUrl, () => ({ data: summary, headers: { etag } })],
  ]);
  const { apiClient, calls } = readOnlyTransport(routes);
  const api = readModules(apiClient)('src/api/droneApi.ts');
  let current = true;
  const authority = { actorId: actor, isCurrent: () => current };
  const signal = new AbortController().signal;
  const query = { limit: 20, search: ' Fixture ', statusGroup: 'WAITING', signal };
  const first = await api.listOperatorSurveyTasksReal(authority, query);
  assert.equal(first.items[0].status, 'REASSIGNED');
  assert.equal(first.items[0].dueAt, null);
  assert.equal(first.nextCursor, 'opaque');
  assert.equal((await api.listOperatorSurveyTasksReal(authority, { ...query, cursor: first.nextCursor })).items.length, 0);
  const detail = await api.getOperatorSurveyTaskDetailReal(authority, project, task, signal);
  assert.equal(detail.data.id, task);
  assert.equal(detail.data.projectId, project);
  assert.equal(detail.etag, etag);
  assert.deepEqual(calls.map(({ method, url, config }) =>
    [method, url, config?.params?.statusGroup, config?.params?.search, config?.params?.cursor]),
  [
    ['GET', listUrl, 'WAITING', 'Fixture', undefined], ['GET', listUrl, 'WAITING', 'Fixture', 'opaque'],
    ['GET', detailUrl, undefined, undefined, undefined],
  ]);
  assert.ok(calls.every(call => call.config.signal === signal));
  for (const changed of [{ operatorId: project }, { projectId: actor }, { id: project }]) {
    routes.set(detailUrl, () => ({ data: { ...summary, ...changed }, headers: { etag } }));
    await assert.rejects(api.getOperatorSurveyTaskDetailReal(authority, project, task, signal), /survey_task_scope_invalid/);
  }
  routes.set(detailUrl, () => ({ data: summary, headers: {} }));
  assert.equal((await api.getOperatorSurveyTaskDetailReal(authority, project, task, signal)).etag, null);
  for (const status of [401, 403, 404, 503]) {
    routes.set(detailUrl, () => { throw Object.assign(new Error('HTTP fixture'), { response: { status } }); });
    await assert.rejects(api.getOperatorSurveyTaskDetailReal(authority, project, task, signal),
      error => error.response?.status === status);
  }
  routes.set(listUrl, () => { current = false; return { data: { items: [summary], nextCursor: null, asOf } }; });
  await assert.rejects(api.listOperatorSurveyTasksReal(authority, query), /survey_task_read_superseded/);
  await assert.rejects(api.getOperatorSurveyTaskDetailReal(authority, project, task, signal), /survey_task_read_superseded/);
});

test('Reporter API-215 → API-217 projects only the current publication and propagates an ownership 404', async () => {
  const detailUrl = `/reports/${report}`;
  const item = { id: report, routingStatus: 'ASSIGNED', description: 'Fixture', version, createdAt: asOf,
    evidence: [], supplements: [], publicUpdates: [{ id: task, summary: 'Đã nghiệm thu', publishedAt: asOf, evidenceIds: [] }],
    repairProgress: null };
  const publication = { status: 'IN_PROGRESS', publishedAt: asOf };
  const notFound = { response: { status: 404 } };
  const routes = new Map([
    ['/reports', ({ params }) => ({ data: { items: params.cursor ? [] : [item], nextCursor: params.cursor ? null : 'report-next' } })],
    [detailUrl, () => ({ data: { ...item, repairProgress: publication }, headers: { etag } })],
  ]);
  const { apiClient, calls } = readOnlyTransport(routes);
  const load = readModules(apiClient);
  const api = load('src/api/reporterApi.ts');
  const { publishedRepairProgress } = load('src/api/reporterProgress.ts');
  const signal = new AbortController().signal;
  const first = await api.listMyReportsReal({ pageSize: 10, signal });
  assert.equal(first.nextCursor, 'report-next');
  assert.equal(first.items[0].id, report);
  assert.equal(first.items[0].repairProgress, null);
  assert.equal(publishedRepairProgress(first.items[0].repairProgress), null);
  assert.equal(first.items[0].publicUpdates[0].summary, 'Đã nghiệm thu');
  assert.equal((await api.listMyReportsReal({ pageSize: 10, cursor: first.nextCursor, signal })).nextCursor, null);
  const opened = await api.getOwnReportReal(first.items[0].id, signal);
  assert.equal(opened.report.id, report);
  assert.equal(opened.etag, etag);
  assert.equal(publishedRepairProgress(opened.report.repairProgress)?.label, 'Đang sửa');
  routes.set(detailUrl, () => { throw notFound; });
  await assert.rejects(api.getOwnReportReal(report, signal), error => error === notFound);
  assert.deepEqual(calls.map(({ method, url, config }) => [method, url, config?.params?.pageSize, config?.params?.cursor]), [
    ['GET', '/reports', 10, undefined], ['GET', '/reports', 10, 'report-next'],
    ['GET', detailUrl, undefined, undefined], ['GET', detailUrl, undefined, undefined],
  ]);
  assert.ok(calls.every(call => call.config.signal === signal));
});

test('Survey sync isolates recovery by session and retires the task only after a dataset receipt', async t => {
  const f = surveyDatasetFixture(t);
  const list = (scope = f.input) => f.load().listSurveyRecovery(scope.scopeKey, scope.isCurrent).then(structuredClone);
  const { ref } = await f.load().uploadSurveyFile(f.input, surveyFile('SURVEY_VIDEO', 'video.mp4', 1));
  // A selected but omitted SRT must not reopen a task with a valid MP4-only receipt.
  await f.load().uploadSurveyFile(f.input, surveyFile('TELEMETRY', 'optional.srt', 2));
  assert.deepEqual(await list(f.scoped('other')), []);
  assert.deepEqual(await list(), [{ projectId: project, taskId: task, state: 'UPLOAD' }]);
  f.verified();
  f.loss.add('submit');
  await assert.rejects(f.load().submitSurveyDataset(f.input, { files: [ref], recordedAt: asOf, deviceId: surveyId(13), etag }), /lost submit/);
  assert.deepEqual(await list(), [{ projectId: project, taskId: task, state: 'UNKNOWN_OUTCOME' }]);
  await f.load().submitSurveyDataset(f.input);
  assert.deepEqual(await list(), []);
  await assert.rejects(list({ ...f.input, isCurrent: () => false }), /session/);
});

test('Survey detail rejects a self-referencing supplement', async () => {
  const { apiClient } = readOnlyTransport(new Map([['/survey-tasks/' + task, () => ({
    data: { id: task, projectId: project, operatorId: actor, status: 'ACCEPTED', supplementTaskId: task }, headers: { etag },
  })]]));
  const api = readModules(apiClient)('src/api/droneApi.ts');
  await assert.rejects(api.getOperatorSurveyTaskDetailReal({ actorId: actor, isCurrent: () => true }, project, task), /scope/);
});
