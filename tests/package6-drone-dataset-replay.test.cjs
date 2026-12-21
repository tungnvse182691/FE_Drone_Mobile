const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const id = n => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const clone = value => JSON.parse(JSON.stringify(value));
const taskId = id(2);
const payload = (overrides = {}) => ({
  videoFileIds: [id(10)],
  telemetryFileIds: [id(11)],
  recordedAt: '2026-11-06T00:00:00Z',
  deviceId: id(12),
  scope: [{ routeVersionId: id(4), segmentSetId: id(5), segmentIds: [id(6)], targetBand: 'SURFACE' }],
  ...overrides,
});
const plan = (overrides = {}) => ({ taskId, projectId: id(3), ifMatch: '"AAAAAAAAAAE="', payload: payload(), ...overrides });

function loadWorkflow(journalFactory, suppliedAuth) {
  const auth = { getState: () => ({ token: 'sid', status: 'AUTHENTICATED', user: { id: id(1), role_code: 'DRONE_OPERATOR' } }), subscribe: () => () => {} };
  const deps = {
    '../store/auth': { useAuthStore: suppliedAuth ?? auth },
    './authApi': { passwordSessionIdentity: token => token ? JSON.stringify([id(1), token]) : null },
    './client': { apiClient: { defaults: { baseURL: 'https://fixture.test' } } },
    './droneTaskJournal': { openDroneUploadJournal: journalFactory },
    './uploadPartUrlRenewal': require('./helpers/upload-part-url-renewal.cjs'),
    './droneApi': {
      createOperatorUploadSessionReal: () => {}, getOperatorUploadSessionReal: () => {}, getOperatorUploadPartUrlsReal: () => {},
      putUploadPartBytesDirect: () => {}, completeOperatorUploadReal: () => {}, getOperatorFileMetadataReal: () => {},
      getOperatorDatasetReal: () => {}, getOperatorDatasetCoverageReal: () => {}, getOperatorSurveyTaskDetailReal: () => {},
      submitOperatorDatasetReal: () => {},
    },
  };
  const mod = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/droneDatasetWorkflow.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    module: mod, exports: mod.exports, require: name => { if (!deps[name]) throw Error(name); return deps[name]; },
    Date, Set, Map, JSON,
  });
  return mod.exports;
}

function journalRuntime(initialStatus = 'PREPARED', initialBody = payload(), initialKey = id(40), initialTaskId = taskId, history = []) {
  let intent = {
    schema: 1, key: initialKey, kind: 'DRONE_DATASET_INTENT', actor: id(1), environment: 'https://fixture.test', session: JSON.stringify([id(1), 'sid']),
    projectId: id(3), taskId: initialTaskId, body: clone(initialBody), uploadId: null, fileId: null, version: 'AAAAAAAAAAE=', ifMatch: '"AAAAAAAAAAE="',
    parts: [], status: initialStatus, updatedAt: '2026-11-06T00:00:00.000Z', receipt: null, error: null,
  };
  const updates = [];
  return {
    updates,
    get intent() { return clone(intent); },
    factory: async () => ({
      prepare: async () => clone(intent),
      read: async () => [clone(intent), ...clone(history)],
      update: async (key, patch) => { assert.equal(key, intent.key); intent = { ...intent, ...clone(patch) }; updates.push(clone(patch)); return clone(intent); },
      close() {},
    }),
  };
}

test('Drone dataset lost ACK replays exact key/body/original If-Match and confirms the same dataset', async () => {
  const runtime = journalRuntime();
  const workflow = loadWorkflow(runtime.factory);
  let firstArgs;
  const firstTransport = { submitDataset: async (...args) => { firstArgs = args; throw Error('timeout'); }, readTask: async () => { throw Error('must not read'); } };
  await assert.rejects(workflow.submitDroneDataset(plan(), firstTransport));
  assert.equal(runtime.intent.status, 'DATASET_UNKNOWN');
  let replayArgs;
  const replayTransport = { submitDataset: async (...args) => { replayArgs = args; return { data: { id: id(90), surveyTaskId: taskId, dataVersionId: id(90), integrityStatus: 'PASSED', telemetryStatus: 'PRESENT', version: 'dataset-v1' }, etag: '"dataset-v1"' }; }, readTask: async () => { throw Error('must not read'); } };
  const result = await workflow.replayDroneDataset(plan(), replayTransport);
  assert.deepEqual(replayArgs, firstArgs);
  assert.equal(result.status, 'DATASET_CONFIRMED');
  assert.equal(result.receipt.datasetId, id(90));
  assert.equal(result.receipt.replayed, true);
});

test('Drone dataset replay with changed body surfaces 409 and never creates a new key or POST', async () => {
  const runtime = journalRuntime('DATASET_UNKNOWN');
  const workflow = loadWorkflow(runtime.factory);
  let posts = 0;
  const changed = plan({ payload: payload({ telemetryFileIds: [id(13)] }) });
  await assert.rejects(workflow.replayDroneDataset(changed, { submitDataset: async () => { posts++; }, readTask: async () => { throw Error('must not read'); } }), error => error.response?.status === 409);
  assert.equal(posts, 0);
  assert.equal(runtime.intent.key, id(40));
  assert.equal(runtime.intent.status, 'DATASET_UNKNOWN');
});

test('Drone old-version replay returns the retained dataset while a new stale mutation gets 412', async () => {
  const replayRuntime = journalRuntime('DATASET_UNKNOWN');
  const workflow = loadWorkflow(replayRuntime.factory);
  const replayed = await workflow.replayDroneDataset(plan({ ifMatch: '"AAAAAAAAAAI="' }), { submitDataset: async () => ({ data: { id: id(90), surveyTaskId: taskId, dataVersionId: id(90), integrityStatus: 'PASSED', telemetryStatus: 'PRESENT', version: 'dataset-v1' }, etag: '"dataset-v1"' }), readTask: async () => ({ data: {}, etag: '"AAAAAAAAAAI="' }) });
  assert.equal(replayed.receipt.datasetId, id(90));
  const freshRuntime = journalRuntime('PREPARED', payload(), id(40), id(7));
  const freshWorkflow = loadWorkflow(freshRuntime.factory);
  let reads = 0;
  await assert.rejects(freshWorkflow.submitDroneDataset(plan({ taskId: id(7) }), { submitDataset: async () => { throw { response: { status: 412 } }; }, readTask: async () => { reads++; return { data: {}, etag: '"AAAAAAAAAAI="' }; } }), error => error.response?.status === 412);
  assert.equal(reads, 1);
  assert.equal(freshRuntime.intent.status, 'CONFLICT');
});

test('Drone dataset submission rejects missing or invalid deviceId before network or journal', async () => {
  const workflow = loadWorkflow(async () => { throw Error('journal must not open'); });
  for (const deviceId of [null, 'not-a-uuid', '00000000-0000-0000-0000-000000000000']) {
    await assert.rejects(workflow.prepareDroneDatasetIntent(plan({ payload: payload({ deviceId }) })), /drone_dataset_plan_invalid/);
  }
});


test('Operator dataset persists unknown before POST and ignores a response after session bounce', async () => {
  const runtime=journalRuntime(),listeners=new Set();
  const state={token:'sid',status:'AUTHENTICATED',user:{id:id(1),role_code:'DRONE_OPERATOR'}};
  const auth={getState:()=>state,subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);}};
  const workflow=loadWorkflow(runtime.factory,auth);
  await assert.rejects(workflow.submitDroneDataset(plan(),{submitDataset:async()=>{
    assert.equal(runtime.intent.status,'DATASET_UNKNOWN');
    state.status='ANONYMOUS';listeners.forEach(f=>f());state.status='AUTHENTICATED';listeners.forEach(f=>f());
    return {data:{id:id(90),surveyTaskId:taskId},etag:'"version"'};
  },readTask:async()=>{throw Error('must not read');}}),/operator_session_changed/);
  assert.equal(runtime.intent.status,'DATASET_UNKNOWN');assert.equal(listeners.size,0);
});

test('Operator initial send never implicitly replays an unknown dataset command',async()=>{
  const runtime=journalRuntime('DATASET_UNKNOWN'),workflow=loadWorkflow(runtime.factory);let sends=0;
  await assert.rejects(workflow.submitDroneDataset(plan(),{submitDataset:async()=>sends++,readTask:async()=>{}}),/not_dispatchable/);
  assert.equal(sends,0);assert.equal(runtime.intent.status,'DATASET_UNKNOWN');
});

test('Operator keeps a 401 dataset command for exact replay after a valid session is available', async () => {
  const runtime = journalRuntime(), workflow = loadWorkflow(runtime.factory);
  const requests = [];
  const transport = {
    submitDataset: async (...args) => {
      requests.push(args);
      if (requests.length === 1) throw { response: { status: 401 } };
      return { data: { id: id(90), surveyTaskId: taskId, dataVersionId: id(90), integrityStatus: 'PASSED', telemetryStatus: 'PRESENT', version: 'version' }, etag: '"version"' };
    },
    readTask: async () => { throw Error('authentication must be restored first'); },
  };
  await assert.rejects(workflow.submitDroneDataset(plan(), transport));
  assert.equal(runtime.intent.status, 'DATASET_UNKNOWN');
  await workflow.replayDroneDataset(plan(), transport);
  assert.deepEqual(requests[0], requests[1]);
});

test('Operator exact replay also recovers a legacy 401 journal row previously marked failed', async () => {
  const runtime = journalRuntime('FAILED'), workflow = loadWorkflow(runtime.factory);
  const journal = await runtime.factory();
  await journal.update(id(40), { error: { status: 401, code: 'dataset_submission_rejected' } });
  const receipt = await workflow.replayDroneDataset(plan(), {
    submitDataset: async (_taskId, body, ifMatch, key) => {
      assert.deepEqual(body, payload());
      assert.equal(ifMatch, '"AAAAAAAAAAE="');
      assert.equal(key, id(40));
      return { data: { id: id(90), surveyTaskId: taskId, dataVersionId: id(90), integrityStatus: 'PASSED', telemetryStatus: 'PRESENT', version: 'version' }, etag: '"version"' };
    },
    readTask: async () => { throw Error('the journal already contains the request'); },
  });
  assert.equal(receipt.status, 'DATASET_CONFIRMED');
});

test('Operator keeps the warranty rejection and its range, then verifies task authority before marking it correctable', async () => {
  const runtime = journalRuntime(), workflow = loadWorkflow(runtime.factory);
  const problem = { code: 'survey_outside_warranty', field: 'recordedAt', warrantyStartDate: '2026-11-07', warrantyEndDate: '2026-11-27' };
  let reads = 0;
  const transport = {
    submitDataset: async () => { throw { response: { status: 422, data: problem } }; },
    readTask: async () => {
      reads++;
      const version = 'AAAAAAAAAAI=';
      return { data: { id: taskId, projectId: id(3), operatorId: id(1), status: 'ACCEPTED', version, scope: payload().scope }, etag: `"${version}"` };
    },
  };
  await assert.rejects(workflow.submitDroneDataset(plan(), transport), error => error.response.data === problem);
  assert.equal(reads, 1);
  assert.equal(runtime.intent.status, 'FAILED');
  assert.deepEqual(runtime.intent.error, { status: 422, ...problem, reconciled: true });
  assert.deepEqual(runtime.intent.body, payload());
  assert.equal(runtime.intent.ifMatch, '"AAAAAAAAAAE="');
  await assert.rejects(workflow.replayDroneDataset(plan(), transport));
});

test('Operator replays only the active dataset command when immutable warranty history also exists', async () => {
  const runtime = journalRuntime('DATASET_UNKNOWN', payload(), id(40), taskId, [{ status: 'FAILED', key: id(39) }]);
  const workflow = loadWorkflow(runtime.factory);
  const location = `/api/v1/datasets/${id(90)}`;
  const result = await workflow.replayDroneDataset(plan(), {
    submitDataset: async (_taskId, _body, _version, key) => {
      assert.equal(key, id(40));
      return { data: { id: id(90), surveyTaskId: taskId, dataVersionId: id(90), integrityStatus: 'PASSED', telemetryStatus: 'PRESENT', version: 'version' }, etag: '"version"', location };
    },
    readTask: async () => { throw Error('must not read'); },
  });
  assert.equal(result.receipt.location, location);
});

test('dataset rejects duplicate files, invalid video pairs and split bands before journal', async () => {
  const workflow = loadWorkflow(async () => { throw Error('must not open'); });
  const band = payload().scope[0];
  for (const change of [
    { telemetryFileIds: [id(10)] }, { videoFileIds: [id(10), id(10)] },
    { pairs: [] }, { pairs: [{ videoFileId:id(10), telemetryFileId:id(77), timeOffsetMilliseconds:0 }] },
    { pairs: [{ videoFileId:id(12), timeOffsetMilliseconds:0 }] },
    { scope: [band, { ...band, segmentIds: [id(77)] }] },
  ]) await assert.rejects(workflow.prepareDroneDatasetIntent(plan({ payload:payload(change) })), /drone_dataset_plan_invalid/);
});

test('invalid dataset ACK retains the same pending command for reconciliation', async () => {
  for (const change of [{version:'wrong'}, {telemetryStatus:'MISSING'}, {dataVersionId:id(91)}, {integrityStatus:null}]) {
    const runtime = journalRuntime(), workflow = loadWorkflow(runtime.factory);
    const data = {id:id(90), surveyTaskId:taskId, dataVersionId:id(90), integrityStatus:'PASSED', telemetryStatus:'PRESENT', version:'v1', ...change};
    await assert.rejects(workflow.submitDroneDataset(plan(), { submitDataset: async () => ({data,etag:'"v1"'}) }), /drone_dataset_receipt_invalid/);
    assert.equal(runtime.intent.status, 'DATASET_UNKNOWN');
    assert.equal(runtime.intent.key, id(40));
    assert.equal(runtime.intent.receipt, null);
  }
});

test('Operator reads the task after 428 and retains the original dataset without replay', async () => {
  const runtime = journalRuntime(), workflow = loadWorkflow(runtime.factory);
  let sends = 0;
  const transport = {
    submitDataset: async () => { sends++; throw { response: { status: 428 } }; },
    readTask: async () => ({ data: { id: taskId, projectId: id(3), operatorId: id(1), version: 'AAAAAAAAAAI=' }, etag: '"AAAAAAAAAAI="' }),
  };
  await assert.rejects(workflow.submitDroneDataset(plan(), transport), e => e.response.status === 428);
  assert.equal(runtime.intent.error.reconciled, true);
  assert.equal(runtime.intent.status, 'FAILED');
  assert.deepEqual(runtime.intent.body, payload());
  await assert.rejects(workflow.replayDroneDataset(plan(), transport));
  assert.equal(sends, 1);
});
