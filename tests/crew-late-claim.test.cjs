const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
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
  const start = { originId: randomUUID(), effectId: randomUUID(), kind: 'REPAIR_EXECUTION_START', originalActorId: identity.actor,
    taskId: scope.taskId, assignmentId: scope.assignmentId, sourceDeviceId: randomUUID(), dependencies: [], repair: { resourceId: scope.itemId } };
  const finish = { ...start, originId: randomUUID(), effectId: randomUUID(), kind: 'REPAIR_EXECUTION_FINISH', dependencies: [start.originId],
    repair: { resourceId: scope.itemId, finish: { executionStartId: start.effectId } } };
  const admission = { ...scope, originalActorId: identity.actor, currentImporterId: identity.actor, grantId: null };
  const origins = [
    { originId: start.originId, kind: start.kind, state: 'CONFLICT', code: expired, durableAcknowledgment: false, admission },
    { originId: finish.originId, kind: finish.kind, state: 'PENDING_DEPENDENCY', code: 'dependency_not_committed', durableAcknowledgment: false, admission },
  ];
  const row = { identity, projectId: scope.projectId, proof: { kind: 'signed-field-batch', registrationId: randomUUID() },
    body: JSON.stringify({ operations: [start, finish] }), receipt: { batchId: randomUUID(), items: origins } };
  const now = '2026-12-07T03:00:00Z';
  const claim = { ...scope, ...flags, id: randomUUID(), crewId: identity.actor, version: 'AAAAAAAAAAE=', revision: 1, state: 'DRAFT',
    startOriginId: start.originId, history: [{ ...flags, id: randomUUID(), previousEntryId: null, kind: 'CREATED', reason: 'Lý do',
      recordedAt: now, missingReasons: [], source: { startOriginId: start.originId, claimedStartAt: now }, evidence: [] }] };
  const response = (value = claim, status = 200) => ({ status, data: value, headers: { etag: `"${value.version}"` } });
  const state = { identity, claim, posts: [], getError: null, post: async () => response() };
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec('CREATE TABLE local_draft(id TEXT, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT, PRIMARY KEY(id,kind))');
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
      validateCrewTaskDetail: () => {},
    },
    './crewOfflineJournal': { openOfflineJournal: async () => ({ list: async () => [row] }) },
    './crewSafetyWorkflow': { crewReadGuard: actual => { if (state.identity !== actual) throw Error('session_changed'); } },
    './crewOfflineWorkflow': { validateBatch: () => {}, readOfflineResource: async (_identity, _project, _kind, origin) => origins.find(o => o.originId === origin) },
    '../offline/database': { openDatabase: () => db, initDatabase: async () => {} },
    '../utils/uuid': { uuidv4: randomUUID },
    './crewFieldDraft': { openFieldRuntime: async () => ({}), newFieldDraft: context => ({ ...context, captures: [] }) },
  };
  const module = { exports: {} };
  runInNewContext(compiled, { module, exports: module.exports, require: key => {
    assert.ok(key in deps, key);
    return deps[key];
  } });
  return { api: module.exports, identity, scope, start, finish, row, origins, claim, detail, response, state, now };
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
  const select = () => plain(f.api.retainedLateClaimSources([f.row], f.scope, f.identity.actor));
  assert.deepEqual(select(), [{ startOriginId: f.start.originId, finishOriginId: f.finish.originId }]);
  f.origins[1].durableAcknowledgment = true;
  assert.deepEqual(select(), [{ startOriginId: f.start.originId, finishOriginId: null }]);
  f.origins[0].durableAcknowledgment = true;
  assert.deepEqual(select(), []);
  assert.equal(f.row.body, JSON.stringify({ operations: [f.start, f.finish] }));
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
