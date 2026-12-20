const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');
const id = n => String(n).padStart(8, '0') + '-1111-4111-8111-111111111111';
const actor = id(1), project = id(2), taskId = id(3);
const owner = (user = actor, session = 'session', env = 'https://fixture.invalid') =>
  JSON.stringify([env, JSON.stringify([user, session]), '']);
const list = 'survey-list:all', detail = 'survey-detail:' + project + ':' + taskId;
const band = { routeVersionId: id(4), segmentSetId: id(5), segmentIds: [id(6), id(7)], targetBand: 'SURFACE' };
const task = { id: taskId, projectId: project, operatorId: actor, status: 'ACCEPTED', version: 'AAAAAAAAAAE=', scope: [band] };
const work = { schemaVersion: 'anh01.survey-work.v1', task, scopeVersion: task.version,
  geometryRefs: [{ ...band, segmentIds: [id(6)] }], accessPoint: { point: { longitude: 106.6, latitude: 10.8 } } };
function fixture(t) {
  const disk = new DatabaseSync(':memory:');
  t.after(() => disk.close());
  disk.exec('CREATE TABLE task_cache(id TEXT PRIMARY KEY, kind TEXT, data TEXT, cached_at TEXT)');
  let scope = owner(), during = () => {};
  const listeners = new Set();
  const db = {
    runAsync: async (sql,...args) => disk.prepare(sql).run(...args),
    getFirstAsync: async (sql,...args) => { during(); return disk.prepare(sql).get(...args); },
    getAllAsync: async (sql,...args) => { during(); return disk.prepare(sql).all(...args); },
  };
  const change = next => { scope = next; listeners.forEach(fn => fn()); };
  const deps = {
    '../store/auth': { useAuthStore: { subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); } } },
    '../offline/database': { openDatabase: () => db, initDatabase: async () => {} },
    '../hooks/useOperatorReadScope': { operatorReadScope: () => scope },
    './client': { apiClient: {} },
  };
  function load(file) {
    const module = { exports: {} };
    vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/' + file + '.ts','utf8'),
      { compilerOptions: { module: 1, target: ts.ScriptTarget.ES2022 } }).outputText,
      { module, exports: module.exports, require: name => deps[name], Date });
    return module.exports;
  }
  deps['./droneApi'] = load('droneApi');
  const api = load('operatorOfflineCache');
  deps['./operatorOfflineCache'] = api;
  const resources = load('droneSurveyResources');
  const save = (key, value) => api.readOperatorSnapshot(key, async () => value);
  const offline = key => load('operatorOfflineCache').readOperatorSnapshot(key, async () => { throw { code: 'ERR_NETWORK' }; });
  const readWork = async (data, resource = taskId) => {
    deps['./client'].apiClient.get = async url => {
      assert.equal(url, '/survey-tasks/' + resource + '/work-package');
      if (data.denied) throw { response: { status: 403 } };
      return { data };
    };
    return resources.readSurveyWorkPackage({ actorId: actor, taskId: resource, projectId: project,
      signal: new AbortController().signal, isCurrent: () => scope === owner() });
  };
  return { disk, save, offline, change, during: fn => { during = fn; }, readWork, resources, api };
}

test('List, detail and work preserve raw survey types without inferring missing fields', async t => {
  const f = fixture(t);
  for (const surveyType of ['PERIODIC','AD_HOC','BASELINE','UNKNOWN','FUTURE_TYPE',null,undefined]) {
    const source = { ...task, surveyType };
    await f.save(list, { items: [source] });
    await f.save(detail, { data: source });
    assert.equal((await f.offline(list)).items[0].surveyType, surveyType);
    assert.equal((await f.offline(detail)).data.surveyType, surveyType);
    assert.equal((await f.readWork({ ...work, task: source })).task.surveyType, surveyType);
  }
});

test('Cold Survey list reconciles the latest exact detail without exposing write versions', async t => {
  const f = fixture(t);
  await f.save(list, { items: [task, task] });
  f.disk.exec("UPDATE task_cache SET cached_at='2020-01-01T00:00:00Z'");
  await f.save(detail, { data: { ...task, status: 'SUBMITTED' }, etag: '"AAAAAAAAAAE="' });
  const page = await f.offline(list);
  assert.equal(page.items.length, 1);
  const [row] = page.items;
  assert.equal(row.status, 'SUBMITTED');
  assert.equal(row.segmentCount, 2);
  assert.equal(row.operatorId, undefined);
  assert.equal(row.version, undefined);
  assert.equal((await f.offline(detail)).data.version, undefined);
  assert.equal(page.etag, null);
});

test('Work package checks BE task, project, session and actor before read-only projection', async t => {
  const f = fixture(t);
  const verified = await f.readWork(work);
  const view = f.resources.projectSurveyWork(verified);
  assert.equal(view.taskId, taskId);
  assert.equal(view.segmentCount, 1);
  assert.deepEqual(Array.from(view.access), [106.6, 10.8]);
  assert.equal(view.version, undefined);
  assert.equal(view.scopeVersion, undefined);
  assert.equal(view.operatorId, undefined);
  await assert.rejects(f.readWork(work, id(9)), /survey_work_scope/);
  for (const patch of [{ operatorId: id(8) }, { projectId: id(9) }, { version: 'different' }])
    await assert.rejects(f.readWork({ ...work, task: { ...task, ...patch } }), /survey_work_scope/);
  f.change(owner(actor, 'different'));
  await assert.rejects(f.readWork(work), /superseded/);
});

test('Local reads reject actor, environment, session, corrupt payload and resource substitution', async t => {
  const f = fixture(t);
  await f.save(detail, { data: task });
  for (const foreign of [owner(id(8)), owner(actor,'other'), owner(actor,'session','https://elsewhere.invalid')]) {
    f.change(foreign);
    await assert.rejects(f.offline(detail));
  }
  f.change(owner());
  const original = JSON.parse(f.disk.prepare('SELECT data FROM task_cache').get().data);
  for (const patch of [{ id: id(8) }, { projectId: id(9) }, { operatorId: id(7) }]) {
    f.disk.prepare('UPDATE task_cache SET data=?').run(JSON.stringify({ ...original, value: { data: { ...task, ...patch } } }));
    await assert.rejects(f.offline(detail));
  }
  for (const data of ['broken', JSON.stringify({ ...original, resource: list }), JSON.stringify({ ...original, scope: owner(id(8)) })]) {
    f.disk.prepare('UPDATE task_cache SET data=?').run(data);
    await assert.rejects(f.offline(detail));
  }
});

test('Local read stops after session change during SQLite await even if the account returns', async t => {
  const f = fixture(t);
  await f.save(list, { items: [task] });
  f.during(() => { f.change(owner(actor,'other')); f.change(owner()); });
  await assert.rejects(f.offline(list), /operator_cache_session_changed/);
});

test('Cold offline list finds later pages and detail-only tasks; denial revokes task and work together', async t => {
  const f = fixture(t);
  await f.save(list, { items: [{ ...task, id: id(9) }], nextCursor: 'opaque-private' });
  await f.save('survey-list:more', { items: [task], nextCursor: null });
  await f.save('survey-detail:' + project + ':' + id(8), { data: { ...task, id: id(8) } });
  await f.readWork({ ...work, signedUrl: 'https://private.invalid', token: 'secret' });
  const stored = f.disk.prepare('SELECT data FROM task_cache').all();
  assert.doesNotMatch(JSON.stringify(stored), /opaque-private|private.invalid|secret|AAAAAAAAAAE=/);
  const page = await f.offline(list);
  assert.equal(page.items.length, 3);
  assert.equal(page.nextCursor, null);
  const cached = await f.offline(detail);
  assert.equal(cached.data.id, taskId);
  assert.equal(cached.work.segmentCount, 1);
  assert.deepEqual(Array.from(cached.work.access), [106.6, 10.8]);
  assert.equal(cached.work.bands[0], 'SURFACE');
  assert.equal(cached.etag, null);
  await assert.rejects(f.api.readOperatorSnapshot(detail, async () => { throw { response: { status: 403 } }; }));
  await assert.rejects(f.offline(detail));
  assert.equal((await f.offline(list)).items.some(row => row.id === taskId), false);
  await f.save(detail, { data: task });
  assert.equal((await f.offline(detail)).work, null);
});

test('Unassigned geometry is rejected before caching; corrupt work and revoked scope grant no offline access', async t => {
  const f = fixture(t);
  await f.save(detail, { data: task });
  await assert.rejects(f.readWork({ ...work, geometryRefs: [{ ...band, segmentIds: [id(99)] }] }), /geometry_scope/);
  assert.equal((await f.offline(detail)).work, null);
  await f.readWork(work);
  f.disk.exec("UPDATE task_cache SET data='broken' WHERE id LIKE '%survey-work:%'");
  assert.equal((await f.offline(detail)).work, null);
  await f.readWork(work);
  await assert.rejects(f.readWork({ denied: true }));
  await assert.rejects(f.offline(detail));
  await assert.rejects(f.offline(list));
});
