const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const id = n => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;

function loadDroneApi(getResponse) {
  const calls = [];
  const module = { exports: {} };
  const apiClient = {
    get: async (...args) => { calls.push(['get', ...args]); return getResponse ?? { data: { items: [{ id: id(2), serialNo: 'DRONE-002' }], nextCursor: 'opaque-next' } }; },
    post: async (...args) => { calls.push(['post', ...args]); return { data: { id: id(5), fileId: id(4), status: 'FAILED', failureCode: 'upload_cancelled', version: 'v2' } }; },
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/droneApi.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    module,
    exports: module.exports,
    require: name => name === './client' ? { apiClient } : name === './problemDetails' ? { parseProblemDetails: () => ({ code: null }) } : {},
  });
  return { api: module.exports, calls };
}

test('eligible drone GET preserves opaque cursor and bounded limit', async () => {
  const h = loadDroneApi();
  const result = await h.api.listEligibleOperatorDronesReal(id(1), 'cursor%2Ftwo', 25);
  assert.equal(result.items[0].serialNo, 'DRONE-002');
  assert.equal(h.calls[0][0], 'get');
  assert.equal(h.calls[0][1], `/survey-tasks/${id(1)}/eligible-drones`);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0][2])), { params: { limit: 25, cursor: 'cursor%2Ftwo' } });
});

test('operator upload cancel uses shared upload route with no body or mutation headers', async () => {
  const h = loadDroneApi();
  const result = await h.api.cancelOperatorUploadReal(id(5));
  assert.equal(result.status, 'FAILED');
  assert.deepEqual(h.calls[0], ['post', `/uploads/${id(5)}/cancel`]);
});

test('eligible drone GET rejects invalid task ids and unsafe limits before HTTP', async () => {
  const h = loadDroneApi();
  await assert.rejects(h.api.listEligibleOperatorDronesReal('not-a-uuid'), /invalid_task_id/);
  await assert.rejects(h.api.listEligibleOperatorDronesReal(id(1), null, 101), /invalid_limit/);
  assert.equal(h.calls.length, 0);
});

function loadCancelWorkflow({ cancel, getSession, intent, onUpdate, onRead }) {
  let updated;
  const module = { exports: {} };
  const actor = id(10);
  const taskId = id(11);
  const journal = {
    read: async () => { onRead?.(); return intent ? [intent] : []; },
    update: async (_key, patch) => { updated = patch; Object.assign(intent, patch); onUpdate?.(patch); return { ...intent }; },
    close: () => {},
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/droneDatasetWorkflow.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    module,
    exports: module.exports,
    Error,
    JSON,
    Set,
    Map,
    Date,
    require: name => {
      if (name === '../store/auth') return { useAuthStore: { getState: () => ({ token: 'sid', status: 'AUTHENTICATED', user: { id: actor, role_code: 'DRONE_OPERATOR' } }), subscribe: () => () => {} } };
      if (name === './authApi') return { passwordSessionIdentity: token => token ? JSON.stringify([actor, token]) : null };
      if (name === './client') return { apiClient: { defaults: { baseURL: 'https://fixture.test' } } };
      if (name === './droneTaskJournal') return { openDroneUploadJournal: async () => journal };
      if (name === './uploadPartUrlRenewal') return require('./helpers/upload-part-url-renewal.cjs');
      if (name === './droneApi') return {
        cancelOperatorUploadReal: cancel,
        getOperatorUploadSessionReal: getSession,
        getOperatorSurveyTaskDetailReal: async () => ({ data: { id: taskId, operatorId: actor, projectId: id(12), version: 'v1' }, etag: '"v1"' }),
      };
      throw Error(`unexpected ${name}`);
    },
  });
  return { api: module.exports, actor, taskId, journal, getUpdated: () => updated };
}

test('operator cancel marks only the matching upload journal as cancelled', async () => {
  const h = loadCancelWorkflow({
    cancel: async uploadId => ({ id: uploadId, status: 'FAILED', failureCode: 'upload_cancelled' }),
    getSession: async uploadId => ({ id: uploadId, status: 'FAILED' }),
    intent: { key: id(20), kind: 'DRONE_UPLOAD_INTENT', taskId: id(11), uploadId: id(5), status: 'PARTS_IN_PROGRESS' },
  });
  const result = await h.api.cancelOperatorUploadSession(h.taskId, id(5));
  assert.equal(result.status, 'FAILED');
  assert.equal(h.getUpdated().error.code, 'upload_cancelled');
  assert.equal(h.getUpdated().cancelRequest.phase, 'CONFIRMED');
});

test('operator cancel 409 reads the session and never claims cancellation', async () => {
  let cancelCalls = 0, readCalls = 0;
  const h = loadCancelWorkflow({
    cancel: async () => { cancelCalls++; const error = new Error('race'); error.response = { status: 409 }; throw error; },
    getSession: async uploadId => { readCalls++; return { id: uploadId, status: 'VERIFYING' }; },
    intent: { key: id(20), kind: 'DRONE_UPLOAD_INTENT', taskId: id(11), uploadId: id(5), status: 'PARTS_IN_PROGRESS' },
  });
  await assert.rejects(h.api.cancelOperatorUploadSession(h.taskId, id(5)), /upload_not_cancellable/);
  assert.equal(cancelCalls, 1); assert.equal(readCalls, 1);
  assert.equal(h.getUpdated().status, 'VERIFY_PENDING');
  assert.equal(h.getUpdated().error.code, 'upload_not_cancellable');
});

test('cancel persists unknown outcome before POST and requires authorized readback', async () => {
  let durable = false, reads = 0;
  const h = loadCancelWorkflow({
    onUpdate: patch => { if (patch.cancelRequest?.phase === 'UNKNOWN') durable = true; },
    cancel: async uploadId => { assert.equal(durable, true); return {id:uploadId,status:'FAILED',failureCode:'upload_cancelled'}; },
    getSession: async uploadId => { reads++; return {id:uploadId,status:'UPLOADING'}; },
    intent: {key:id(20),kind:'DRONE_UPLOAD_INTENT',taskId:id(11),uploadId:id(5),status:'PARTS_IN_PROGRESS'},
  });
  await assert.rejects(h.api.cancelOperatorUploadSession(h.taskId,id(5)), /cancel_readback_pending/);
  assert.equal(reads,1);
  assert.equal(h.getUpdated().cancelRequest.phase,'UNKNOWN');
  assert.notEqual(h.getUpdated().error?.code,'upload_cancelled');
});

test('cancel timeout preserves request and must not mark upload failed', async () => {
  const h = loadCancelWorkflow({
    cancel: async () => { throw Error('timeout'); }, getSession: async () => { throw Error('not called'); },
    intent:{key:id(20),kind:'DRONE_UPLOAD_INTENT',taskId:id(11),uploadId:id(5),status:'PARTS_IN_PROGRESS'},
  });
  await assert.rejects(h.api.cancelOperatorUploadSession(h.taskId,id(5)), /timeout/);
  assert.equal(h.getUpdated().cancelRequest.phase,'UNKNOWN');
  assert.equal(h.getUpdated().error.code,'cancel_unknown');
});

for (const status of ['VERIFYING', 'VERIFIED']) test(`cancel replay with conflict reads back ${status}`, async () => {
  const calls = [];
  const intent = {key:id(20),kind:'DRONE_UPLOAD_INTENT',taskId:id(11),uploadId:id(5),status:'PARTS_IN_PROGRESS',cancelRequest:{requestedAt:'2026-11-15T01:00:00Z',phase:'UNKNOWN'}};
  const h = loadCancelWorkflow({intent,
    cancel:async uploadId=>{calls.push(['post',uploadId]);throw {response:{status:409}};},
    getSession:async uploadId=>{calls.push(['get',uploadId]);return {id:uploadId,status};},
  });
  await assert.rejects(h.api.cancelOperatorUploadSession(h.taskId,id(5)), /upload_not_cancellable/);
  assert.deepEqual(calls,[['post',id(5)],['get',id(5)]]);
  assert.equal(intent.cancelRequest.requestedAt,'2026-11-15T01:00:00Z');
  assert.notEqual(intent.error?.code,'upload_cancelled');
  assert.equal(intent.cancelRequest.phase,'REJECTED');
  assert.equal(intent.status,'VERIFY_PENDING');
});

test('ambiguous cancel replays the same id and confirms via readback', async () => {
  const calls = [];
  const requestedAt = '2026-11-15T01:00:00Z';
  const parts = [{partNumber:1,etag:'"durable-etag"',sizeBytes:32}];
  const intent = {key:id(20),kind:'DRONE_UPLOAD_INTENT',taskId:id(11),uploadId:id(5),status:'PARTS_IN_PROGRESS',parts,cancelRequest:{requestedAt,phase:'UNKNOWN'}};
  const h = loadCancelWorkflow({intent,
    cancel:async (...args)=>{
      calls.push(['post',...args]);
      assert.equal(intent.cancelRequest.phase,'UNKNOWN');
      return {id:args[0],status:'FAILED',failureCode:'upload_cancelled'};
    },
    getSession:async uploadId=>{calls.push(['get',uploadId]);return {id:uploadId,status:'FAILED'};},
  });
  await h.api.cancelOperatorUploadSession(h.taskId,id(5));
  assert.deepEqual(calls,[['post',id(5)],['get',id(5)]]);
  assert.equal(intent.cancelRequest.requestedAt,requestedAt);
  assert.equal(intent.cancelRequest.phase,'CONFIRMED');
  assert.equal(intent.error.code,'upload_cancelled');
  assert.equal(intent.parts,parts);
});

test('overlapping cancel actions share the upload lock and send only one POST',async()=>{
  let release, writes=0;
  const wait=new Promise(resolve=>{release=resolve;});
  const h=loadCancelWorkflow({intent:{key:id(20),kind:'DRONE_UPLOAD_INTENT',taskId:id(11),uploadId:id(5),status:'PARTS_IN_PROGRESS'},
    cancel:async uploadId=>{writes++;await wait;return {id:uploadId,status:'FAILED',failureCode:'upload_cancelled'};},
    getSession:async uploadId=>({id:uploadId,status:'FAILED'}),
  });
  const first=h.api.cancelOperatorUploadSession(h.taskId,id(5));
  await assert.rejects(h.api.cancelOperatorUploadSession(h.taskId,id(5)),/drone_upload_busy/);
  release();await first;assert.equal(writes,1);
});

test('work package validates task, scope version, ETag and per-route union of segments across bands', async () => {
  const ref={routeVersionId:id(4),segmentSetId:id(5),segmentIds:[id(6),id(7)]};
  const task={id:id(1),projectId:id(2),operatorId:id(3),version:'AAAAAAAAAAE=',scope:[{...ref,targetBand:'SURFACE'},{...ref,targetBand:'LEFT_EDGE',segmentIds:[id(6)]}]};
  const work={schemaVersion:'anh01.survey-work.v1',task,geometryRefs:[{...ref,segmentIds:[id(7),id(6)]}],scopeVersion:task.version,accessPoint:null};
  const read=(patch,headers={etag:`"${task.version}"`})=>loadDroneApi({data:{...work,...patch},headers}).api.getOperatorWorkPackageReal(task.id);
  assert.equal((await read({})).data.task.id,task.id);
  await assert.rejects(read({},{}),/operator_work_package_invalid/);
  for(const patch of [{scopeVersion:'different'},{task:{...task,id:id(9)}},{geometryRefs:[]},{geometryRefs:[ref,ref]},
    {geometryRefs:[{...ref,segmentIds:[id(6),id(6)]}]},{geometryRefs:[{...ref,segmentIds:[id(6),id(8)]}]},{geometryRefs:[{...ref,routeVersionId:id(8)}]}]) {
    await assert.rejects(read(patch),/operator_work_package_invalid/);
  }
});
test('eligible drones reject malformed cursor, looping page and duplicate IDs',async()=>{
 const row={id:id(2),serialNo:'Drone'};
 for(const cursor of ['', 'x'.repeat(4097)]) await assert.rejects(loadDroneApi().api.listEligibleOperatorDronesReal(id(1),cursor),/invalid_cursor/);
 for(const data of [{items:[row],nextCursor:'same'},{items:[row,row],nextCursor:null}])
   await assert.rejects(loadDroneApi({data}).api.listEligibleOperatorDronesReal(id(1),'same'),/eligible_drone_response_invalid/);
});

test('dataset read and submission never manufacture an ETag from the body version', async () => {
  const h = loadDroneApi({data:{version:'v2'},headers:{}});
  assert.equal((await h.api.getOperatorDatasetReal(id(1))).etag, '""');
  assert.equal((await h.api.submitOperatorDatasetReal(id(1), {}, '"AAAAAAAAAAE="', id(2))).etag, '""');
});
