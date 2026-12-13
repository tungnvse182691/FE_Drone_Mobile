const { p1Dependency } = require('./helpers/fast-track-p1.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const source = readFileSync('src/api/crewLateClaim.ts', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const plain = value => JSON.parse(JSON.stringify(value));
const flags = { originalTimeVerified: false, executionAuthorizationCreated: false, formalRepairResolved: false };
const expired = 'fast_track_offline_authority_not_activated';
const accessError = (status, code) => Object.assign(Error(code), { response: { status, data: { code } } });

function fixture(t) {
  const identity = { actor: randomUUID(), scope: 'login', partition: 'crew@fixture', environment: 'fixture' };
  const scope = Object.fromEntries(['projectId', 'taskId', 'packageId', 'itemId', 'bindingId', 'assignmentId'].map(key => [key, randomUUID()]));
  const detail = { ...scope, status: 'InProgress', purpose: 'PostRepair', mode: 'CONDITIONAL_FT',
    repairContext: { ...scope, status: 'Assigned', mode: 'FastTrack' } };
  const startId=randomUUID(),finishId=randomUUID(),snapshotId=randomUUID(),registrationId=randomUUID(),sourceBatchId=randomUUID(),batchId=randomUUID();
  const start = { originId: startId, effectId: startId, kind: 'REPAIR_EXECUTION_START', originalActorId: identity.actor,
    taskId: scope.taskId, assignmentId: scope.assignmentId, snapshotId, taskVersion:'task-v1', sourceDeviceId: randomUUID(), dependencies: [], repair: { resourceId: scope.itemId } };
  const finish = { ...start, originId: finishId, effectId: finishId, kind: 'REPAIR_EXECUTION_FINISH', dependencies: [start.originId],
    repair: { resourceId: scope.itemId, finish: { executionStartId: start.effectId } } };
  const admission = { ...scope, originalActorId: identity.actor, currentImporterId: identity.actor, grantId: null,
    snapshotId,sourceDeviceRegistrationId:registrationId,sourceBatchId,batchId };
  const now = '2026-12-07T03:00:00Z';
  const origins = [
    { originId: start.originId, kind: start.kind, state: 'CONFLICT', code: expired, durableAcknowledgment: false, admission:{...admission,originId:startId},effectId:null,canonicalOriginId:null },
    { originId: finish.originId, kind: finish.kind, state: 'PENDING_DEPENDENCY', code: 'dependency_not_committed', durableAcknowledgment: false, admission:{...admission,originId:finishId},effectId:null,canonicalOriginId:null },
  ];
  const row = { identity, projectId: scope.projectId, proof: { kind: 'signed-field-batch', registrationId, sourceBatchId, deviceId:start.sourceDeviceId },
    body: JSON.stringify({ operations: [start, finish] }), receipt: { batchId, items: origins },
    terminalItems:[{originId:startId,kind:start.kind,serverBatchId:batchId,state:'CONFLICT',code:expired,serverReceivedAt:now}] };
  const snapshot={identity,projectId:scope.projectId,phase:'RECONCILED',proof:{kind:'snapshot'},
    receipt:{id:snapshotId,taskVersion:'task-v1',deviceRegistrationId:registrationId,originalActorId:identity.actor,
      taskId:scope.taskId,assignmentId:scope.assignmentId,snapshot:{repair:{...scope,mode:'FastTrack',crewId:identity.actor,
        schemaVersion:1,executeAuthority:'REVALIDATE_CURRENT_SOURCE_AT_ADMISSION'}}}};
  const claim = { ...scope, ...flags, id: randomUUID(), crewId: identity.actor, version: 'AAAAAAAAAAE=', revision: 1, state: 'DRAFT',
    startOriginId: start.originId, history: [{ ...flags, id: randomUUID(), previousEntryId: null, kind: 'CREATED', reason: 'Lý do',
      recordedAt: now, missingReasons: [], source: { startOriginId: start.originId, claimedStartAt: now }, evidence: [] }] };
  const response = (value = claim, status = 200) => ({ status, data: value, headers: { etag: `"${value.version}"` } });
  const state = { identity, claim, posts: [], getError: null, post: async () => response(), files: new Map() };
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec('CREATE TABLE local_draft(id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
  const db = {
    getFirstAsync: async (sql, ...args) => sqlite.prepare(sql).get(...args),
    runAsync: async (sql, ...args) => sqlite.prepare(sql).run(...args),
  };
  const deps = {
    './client': { apiClient: {
      get: async (path, options) => {
        if (state.getError) throw state.getError;
        return options?.params ? { data: { items: [state.claim], nextAfterId: null } } : response(state.claim);
      },
      post: async (path, body, options) => { state.posts.push(plain({ path, body, options })); return state.post(); },
    } },
    './crewApi': {
      isCrewResourceId: value => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value),
      isRepairItemVersion: value => typeof value === 'string' && /^[A-Za-z0-9+/]{11}=$/.test(value),
      getFieldInspectionTaskDetailReal: async () => ({ data: detail, etag: 'task' }),
      getCrewFileMetadata: async id => state.files.get(id),
      validateCrewTaskDetail: () => {},
    },
    './crewOfflineJournal': { openOfflineJournal: async () => ({ list: async () => [row,snapshot] }), fastTrackExpiryCode:expired,
      assertNormalOfflineBatch: (record, draft) => { assert.equal(record,row); return draft.offlineRepair; },
      sameOfflinePartition:(a,b)=>a.actor===b.actor&&a.environment===b.environment&&a.partition===b.partition },
    './crewOfflineProtocol': { signedRepairSnapshotMatches:(s,op,reg,b)=>s?.id===op.snapshotId&&s.deviceRegistrationId===reg&&
      s.snapshot.repair.bindingId===b.bindingId&&s.snapshot.repair.packageId===b.packageId },
    './crewSafetyWorkflow': { crewReadGuard: actual => { if (state.identity !== actual) throw Error('session_changed'); } },
    './crewOfflineWorkflow': { validateBatch: () => {}, readOfflineResource: async (_identity, _project, _kind, origin) => origins.find(o => o.originId === origin) },
    '../offline/database': { openDatabase: () => db, initDatabase: async () => {},
      saveDraft:async (_db,id,kind,payload)=>db.runAsync('INSERT OR REPLACE INTO local_draft VALUES (?,?,?,?,?)',id,kind,JSON.stringify(payload),now,now) },
    '../utils/uuid': { uuidv4: randomUUID },
    './crewFieldDraft': {
      openFieldRuntime: async () => ({ readSealedPhoto: async photo => {
        if (hash(state.photoBytes) !== photo.checksum) throw Error('late_claim_evidence_invalid');
        return state.photoBytes;
      } }),
      newFieldDraft: context => ({ ...context, captures: [] }),
      decodeFieldDraft: JSON.parse, signedCaptureReady: photo => !!photo.vault,
      readHistoricalFieldDraft: async () => state.original,
    },
  };
  const module = { exports: {} };
  runInNewContext(compiled, { module, exports: module.exports, require: key => {
    if (p1Dependency(key)) return p1Dependency(key);
      assert.ok(key in deps, key);
    return deps[key];
  } });
  return { api: module.exports, identity, scope, start, finish, row, snapshot, origins, claim, detail, response, state, now, sqlite };
}

const incomplete = { finishOriginId: null, claimedCompleted: false, explanation: 'Thiếu nguồn kết thúc', evidence: [] };
const create = f => f.api.createLateClaim(f.identity, f.scope, f.start.originId, 'Đồng bộ sau hạn');
const pending = f => f.api.pendingLateClaimCommand(f.identity, f.scope);
const replay = f => f.api.replayLateClaim(f.identity, f.scope);

function revise(f, from, state, kind) {
  const version = Buffer.alloc(8);
  version.writeBigUInt64BE(BigInt(from.revision + 1));
  return { ...from, state, version: version.toString('base64'), revision: from.revision + 1,
    history: [...from.history, { ...from.history[0], id: randomUUID(), kind, previousEntryId: from.history.at(-1).id }] };
}

test('retains only the original late START and its matching uncommitted FINISH', t => {
  const f = fixture(t);
  const select = () => plain(f.api.retainedLateClaimSources([f.row,f.snapshot], f.scope, f.identity.actor));
  assert.deepEqual(select(), [{ startOriginId: f.start.originId, finishOriginId: f.finish.originId }]);
  f.origins[1].durableAcknowledgment = true;
  assert.deepEqual(select(), [{ startOriginId: f.start.originId, finishOriginId: null }]);
  f.origins[0].durableAcknowledgment = true;
  assert.deepEqual(select(), []);
  assert.equal(f.row.body, JSON.stringify({ operations: [f.start, f.finish] }));
});

test('requires the confirmed expiry checkpoint and exact admission before offering late claim', async t=>{
  const f=fixture(t);
  assert.equal((await f.api.confirmLateClaimSources(f.identity,f.scope)).length,1);
  f.origins[0].admission.snapshotId=randomUUID();
  assert.equal((await f.api.confirmLateClaimSources(f.identity,f.scope)).length,0);
  f.origins[0].admission.snapshotId=f.snapshot.receipt.id;
  f.row.terminalItems=[];
  assert.equal((await f.api.readLateClaimSources(f.identity,f.scope)).length,0);
  await assert.rejects(create(f),/source_invalid/);
  assert.equal(f.state.posts.length,0);
});

test('records bounded diagnostics on a refused source while retaining the original signed packet', async t=>{
  const f=fixture(t), body=f.row.body;
  f.state.post=async()=>{const error=accessError(409,'late_claim_source_invalid');
    error.response.data.correlationId='qa-source-123';throw error;};
  await assert.rejects(create(f),/late_claim_source_invalid/);
  const diagnostic=JSON.parse(f.sqlite.prepare('SELECT payload FROM local_draft WHERE kind=?').get('CREW_LATE_CLAIM_DIAGNOSTIC').payload);
  assert.equal(diagnostic.correlationId,'qa-source-123');
  assert.match(diagnostic.endpoint,/late-claims$/);
  assert.ok(Number.isFinite(Date.parse(diagnostic.recordedAt)));
  assert.equal(f.row.body,body);
});

test('validates strong claim ETag, history and all three exception flags', t => {
  const f = fixture(t);
  const accepted = revise(f, f.claim, 'ACCEPTED_RESULT_ONLY', 'ACCEPT_RESULT');
  const validate = (claim, etag = `"${claim.version}"`) => f.api.validateLateClaim(claim, etag, f.scope, f.identity.actor);
  assert.equal(validate(accepted).formalRepairResolved, false);
  for (const flag of Object.keys(flags)) assert.throws(() => validate({ ...accepted, [flag]: true }), /readback_invalid/);
  assert.throws(() => validate(accepted, `W/"${accepted.version}"`), /readback_invalid/);
  assert.throws(() => validate({ ...accepted, history: [...accepted.history].reverse() }), /readback_invalid/);
  assert.equal(f.api.lateClaimEditable('ACCEPTED_RESULT_ONLY'), false);
  assert.equal(f.api.lateClaimEditable('REJECTED'), false);
});

test('stores before POST and replays an identical command after lost response or readback', async t => {
  const f = fixture(t);
  f.state.post = async () => {
    assert.equal((await pending(f)).body.startOriginId, f.start.originId);
    throw Error('lost response');
  };
  await assert.rejects(create(f), /lost response/);
  f.state.post = async () => f.response(f.claim, 200);
  f.state.getError = accessError(403, 'forbidden');
  await assert.rejects(replay(f), /forbidden/);
  assert.ok(await pending(f));
  f.state.getError = null;
  assert.equal((await replay(f)).id, f.claim.id);
  assert.deepEqual(f.state.posts, Array(3).fill(f.state.posts[0]));
  assert.equal(await pending(f), null);
});

test('duplicate create resolves the existing claim, and 201 is accepted on initial create', async t => {
  const f = fixture(t);
  f.state.post = async () => { throw accessError(409, 'late_claim_exists'); };
  assert.equal((await create(f)).id, f.claim.id);
  assert.equal(await pending(f), null);
  f.state.post = async () => f.response(f.claim, 201);
  assert.equal((await create(f)).state, 'DRAFT');
});

test('submits incomplete and supplementary reports with current claim revision and blocks terminal writes', async t => {
  const f = fixture(t);
  const submit = (claim, input = incomplete) => f.api.submitLateClaim(f.identity, f.scope, claim, input);
  await assert.rejects(submit(f.claim, { ...incomplete, claimedCompleted: true }), /evidence_invalid/);
  await assert.rejects(submit(f.claim, { ...incomplete, evidence: [{ fileId: randomUUID(), checksumSha256: 'a'.repeat(64), capturedAt: f.now }] }), /evidence_invalid/);
  f.state.post = async () => f.response(f.state.claim = revise(f, f.state.claim, 'PENDING_PM', 'SUBMITTED'), 201);
  assert.equal((await submit(f.claim)).state, 'PENDING_PM');
  assert.deepEqual(JSON.parse(f.state.posts[0].body), incomplete);
  assert.equal(f.state.posts[0].options.headers['If-Match'], `"${f.claim.version}"`);
  const supplement = f.state.claim = revise(f, f.state.claim, 'SUPPLEMENT_REQUIRED', 'REQUEST_SUPPLEMENT');
  await assert.rejects(submit(f.claim), /concurrency_conflict/);
  assert.equal((await submit(supplement)).state, 'PENDING_PM');
  assert.equal(f.state.posts[1].options.headers['If-Match'], `"${supplement.version}"`);
  const rejected = f.state.claim = revise(f, f.state.claim, 'REJECTED', 'REJECT');
  await assert.rejects(submit(rejected), /concurrency_conflict/);
  assert.equal(f.state.posts.length, 2);
});

test('assignment, delegated origin and session checks prevent commands from crossing scope', async t => {
  const f = fixture(t);
  f.origins[0].admission.grantId = randomUUID();
  await assert.rejects(create(f), /source_invalid/);
  f.origins[0].admission.grantId = null;
  f.detail.assignmentId = randomUUID();
  await assert.rejects(create(f), /assignment_changed/);
  f.detail.assignmentId = f.scope.assignmentId;
  f.state.post = async () => { f.state.identity = { ...f.identity, scope: 'other-login' }; throw Error('lost response'); };
  await assert.rejects(create(f), /session_changed/);
  assert.equal(await f.api.pendingLateClaimCommand(f.state.identity, f.scope), null);
  f.state.identity = f.identity;
  assert.ok(await pending(f));
});

test('restores the same sealed AFTER into a claim across reopen, with independent transport keys', async t => {
  const f = fixture(t), bytes = Buffer.from('test photo bytes');
  f.row.proof.fastTrackDossier = true;
  f.start.corePayloadHash = 'a'.repeat(64);
  f.row.body = JSON.stringify({operations:[f.start,f.finish]});
  const fastTrack = { authorizationId: randomUUID(), assessmentId: randomUUID() };
  Object.assign(f.claim.history[0].source, fastTrack, {
    startEffectId:f.start.effectId, startContentHash:f.start.corePayloadHash, deviceRegistrationId:f.row.proof.registrationId,
  });
  const photo = { id:randomUUID(), purpose:'AFTER', postRepairCapture:true, localOnly:true,
    capturedAt:f.now, mediaType:'image/jpeg', size:bytes.length, vault:{id:randomUUID()},
    checksum:createHash('sha256').update(bytes).digest('hex'), createKey:randomUUID(), completeKey:randomUUID() };
  f.state.original = { captures:[photo], offlineRepair:{...f.scope,fastTrack,operations:[f.start,f.finish]},
    repairClaim:{ signedFinishOriginId:f.finish.originId,executionStartId:f.start.effectId,finishAt:f.now } };
  f.state.photoBytes = Buffer.alloc(bytes.length);
  await assert.rejects(f.api.reuseLateClaimAfter(f.identity,f.scope,f.claim), /evidence_invalid/);
  f.state.photoBytes = bytes;
  const before = plain(f.state.original);
  const restored = await f.api.reuseLateClaimAfter(f.identity,f.scope,f.claim);
  const repeated = await f.api.reuseLateClaimAfter(f.identity,f.scope,f.claim);
  assert.deepEqual(plain(repeated.captures), plain(restored.captures));
  assert.equal(restored.captures.length,1);
  assert.equal(restored.captures[0].id,photo.id);
  assert.equal(restored.captures[0].checksum,photo.checksum);
  assert.notEqual(restored.captures[0].createKey,photo.createKey);
  assert.deepEqual(plain(f.state.original),before);
});

test('supplement keeps previously submitted verified evidence after local draft is unavailable', async t => {
  const f = fixture(t);
  const photo = {fileId:randomUUID(),checksumSha256:'a'.repeat(64),claimedCapturedAt:f.now};
  const submitted=revise(f,f.claim,'PENDING_PM','SUBMITTED');
  submitted.history.at(-1).evidence=[photo];
  const supplement=f.state.claim=revise(f,submitted,'SUPPLEMENT_REQUIRED','REQUEST_SUPPLEMENT');
  f.state.files.set(photo.fileId,{id:photo.fileId,status:'VERIFIED',checksumSha256:photo.checksumSha256});
  f.state.post=async()=>f.response(f.state.claim=revise(f,supplement,'PENDING_PM','SUBMITTED'),201);
  await f.api.submitLateClaim(f.identity,f.scope,supplement,incomplete);
  assert.deepEqual(JSON.parse(f.state.posts[0].body).evidence,
    [{fileId:photo.fileId,checksumSha256:photo.checksumSha256,capturedAt:f.now}]);
  assert.equal(f.state.posts[0].options.headers['If-Match'],`"${supplement.version}"`);
});

test('G07 Late Claim entry loads once, gates creation on confirmed sources and keeps them across pagination', async () => {
  const { screen, deferred } = require('./helpers/roadfe-screen.cjs');
  const identity = { actor: 'crew', role: 'REPAIR_CREW', environment: 'fixture', scope: 'session' };
  const scope = { projectId: 'project', taskId: 'task' };
  const source = { startOriginId: 'start', finishOriginId: 'finish' };
  const confirmation = deferred(), pages = [], created = [];
  let confirmations = 0;
  const ui = screen('src/components/crew/CrewLateClaimPanel.tsx', {
    exportName: 'CrewLateClaimPanel', props: { scope, openOnEntry: true },
    modules: {
      '../Button': { Button: 'Button' }, '../Card': { Card: 'Card' }, '../ViewFinder': { ViewFinder: 'ViewFinder' },
      '../../offline/upload-queue': { currentQueueIdentity: () => identity, sameQueueIdentity: value => value === identity },
      '../../api/crewFieldDraft': {},
      '../../api/crewLateClaim': {
        pendingLateClaimCommand: async () => null,
        readLateClaimSources: async () => [source],
        confirmLateClaimSources: () => { confirmations++; return confirmation.promise; },
        listLateClaims: async (owner, target, cursor) => {
          assert.equal(owner, identity);assert.equal(target, scope);pages.push(cursor);
          return { items: [], nextAfterId: cursor ? null : 'next-page' };
        },
        createLateClaim: async (...args) => {
          created.push(args);
          return { id:'claim',startOriginId:source.startOriginId,state:'DRAFT',revision:1,
            history:[{kind:'CREATED',reason:args[3],missingReasons:[]}] };
        },
        lateClaimEditable: state => state === 'DRAFT',
        lateClaimLabels: { DRAFT:'Bản nháp khai báo muộn' },
        lateClaimPhotoRuntime: async () => ({ read:async () => null }),
      },
    },
  });
  const button = title => ui.nodes().find(node => node.props.title === title);
  ui.render();await ui.flush();
  assert.deepEqual(pages,[null]);
  assert.equal(button('Dùng bản ký đã lưu'),undefined);
  assert.equal(button('Tạo nháp khai báo muộn'),undefined);
  confirmation.resolve([source]);await ui.flush();
  ui.press('Dùng bản ký đã lưu');await ui.flush();
  ui.nodes().find(node=>node.type==='TextInput').props.onChangeText('Mô tả hiện trạng');await ui.flush();
  ui.press('Tải thêm hồ sơ');await ui.flush();
  assert.deepEqual(pages,[null,'next-page']);
  assert.equal(confirmations,1);
  assert.equal(button('Tạo nháp khai báo muộn').props.disabled,false);
  ui.press('Tạo nháp khai báo muộn');await ui.flush();
  assert.deepEqual(created,[[identity,scope,source.startOriginId,'Mô tả hiện trạng']]);
  assert.equal(ui.nodes().find(node=>node.type==='TextInput').props.value,'Mô tả hiện trạng');
  ui.unmount();
});
