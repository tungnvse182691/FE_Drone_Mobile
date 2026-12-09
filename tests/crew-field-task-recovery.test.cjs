const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const ts = require('typescript');

const actor = randomUUID(), projectId = randomUUID(), taskId = randomUUID(), assignmentId = randomUUID();
const deviceId = randomUUID(), registrationId = randomUUID(), snapshotId = randomUUID();
const owner = { actor, environment: 'https://fixture.invalid', role: 'REPAIR_CREW', scope: 'current', partition: 'crew' };
const samePartition = (a, b) => ['actor', 'environment', 'role', 'partition'].every(key => a[key] === b[key]);
let current = owner;
const sameSession = (a, b = current) => samePartition(a, b) && a.scope === b.scope;
let rows = [], drafts = [], ended = false, onDraftRead = () => {};
const db = { getAllAsync: async () => { onDraftRead(); return drafts; } };
const deps = {
  '../offline/database': { openDatabase: () => db, initDatabase: async () => {} },
  '../offline/upload-queue': { sameQueueIdentity: sameSession },
  './crewOfflineJournal': { openOfflineJournal: async () => ({ list: async () => rows }), sameOfflinePartition: samePartition },
  './crewSafetyWorkflow': { crewReadGuard: identity => { if (!sameSession(identity)) throw Error('crew_session_changed'); } },
  './crewAssignmentAuthority': { hasCrewAssignmentEnded: async () => ended },
  './crewApi': { isCrewResourceId: value => typeof value === 'string' && /^[a-f\d-]{36}$/i.test(value) },
  './crewFieldDraft': { decodeFieldDraft: JSON.parse },
};
function load() {
  const module = { exports: {} };
  const source = fs.readFileSync('src/api/crewFieldTaskRecovery.ts', 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', js)(name => {
    assert.ok(deps[name], name);
    return deps[name];
  }, module, module.exports);
  return module.exports;
}
const op = (kind, dependencies = []) => {
  const originId = randomUUID();
  return { kind, originId, effectId: originId, taskId, assignmentId, snapshotId, taskVersion: 'AAAAAAAAAAE=',
    sourceDeviceId: deviceId, originalActorId: actor, repair: null, dependencies };
};
const accept = op('FIELD_ACCEPT');
const start = op('FIELD_START', [accept.originId]);
const submit = { ...op('FIELD_SUBMISSION', [start.originId]), fieldSubmission: { startOriginId: start.originId } };
const packet = (operations = [accept, start, submit], extra = {}) => ({
  id: randomUUID(), projectId, identity: owner, phase: 'PREPARED', path: `/projects/${projectId}/offline/sync`,
  proof: { kind: 'signed-field-batch', deviceId, registrationId, descriptors: operations },
  body: JSON.stringify({ operations }), ...extra,
});
const snapshot = {
  id: randomUUID(), projectId, identity: owner, phase: 'RECONCILED', path: `/projects/${projectId}/offline/snapshots`,
  proof: { kind: 'snapshot', assignmentId, taskVersion: start.taskVersion },
  body: JSON.stringify({ taskId, deviceRegistrationId: registrationId }),
  receipt: { id: snapshotId, taskId, assignmentId, originalActorId: actor, deviceRegistrationId: registrationId,
    taskVersion: start.taskVersion, snapshot: { id: taskId, projectId, assignmentId, originalActorId: actor, status: 'NewAssigned' } },
};
const draftKey = `t05b:${JSON.stringify([owner.environment, actor, projectId, taskId])}:${JSON.stringify(owner.scope)}`;
const draft = { actor, scope: owner.scope, environment: owner.environment, projectId, taskId,
  offlineStart: { snapshotId, deviceId, registrationId, operations: [accept, { ...start, fieldStart: { originId: start.originId, deviceId, claimedAt: '2026-12-10T01:00:00Z' } }] } };

test('FIELD cold start reads an unsigned local accept/start without HTTP', async () => {
  const api = load();
  rows = [snapshot]; drafts = [{ id: draftKey, payload: JSON.stringify(draft) }];
  const progress = await api.readCrewFieldTaskRecovery(owner);
  assert.equal(progress.length, 1);
  assert.equal(progress[0].state, 'draft');
  assert.equal(progress[0].acceptedLocally, true);
  assert.equal(api.fieldRecoveryForTask(progress, { projectId, id: taskId, assignmentId, status: 'NewAssigned' }).state, 'draft');
  assert.equal(api.fieldRecoveryForTask(progress, { projectId, id: taskId, assignmentId, status: 'InProgress' }), undefined);
});

test('FIELD previous session packet keeps exact task/assignment and journal correlation during network recovery', async () => {
  const api = load();
  const row = packet(undefined, { identity: { ...owner, scope: 'previous' } });
  rows = [row]; drafts = [];
  const progress = await api.readCrewFieldTaskRecovery(owner);
  assert.deepEqual(progress.map(item => [item.taskId, item.assignmentId, item.recordId, item.state, item.acceptedLocally]),
    [[taskId, assignmentId, row.id, 'pending', true]]);
  for (const mismatch of [{ projectId: randomUUID() }, { assignmentId: randomUUID() }, { id: randomUUID() }, { rawMode: 'NORMAL' }, { rawMode: 'CONDITIONAL_FT' }])
    assert.equal(api.fieldRecoveryForTask(progress, { projectId, id: taskId, assignmentId, status: 'NewAssigned', ...mismatch }), undefined);
});

test('FIELD ignores a signed draft after durable start readback and lets refreshed server status take over', async () => {
  const api = load();
  const verifiedItems = [accept, start, submit].map(item => ({ ...item, canonicalOriginId: item.originId, state: 'COMMITTED', serverReceivedAt: '2026-12-10T02:00:00Z' }));
  rows = [snapshot, packet(undefined, { phase: 'RECONCILED', verifiedItems })];
  drafts = [{ id: draftKey, payload: JSON.stringify(draft) }];
  const progress = await api.readCrewFieldTaskRecovery(owner);
  assert.equal(progress[0].state, 'acknowledged');
  assert.equal(api.fieldRecoveryForTask(progress, { projectId, id: taskId, assignmentId, status: 'NewAssigned' }).state, 'acknowledged');
  assert.equal(api.fieldRecoveryForTask(progress, { projectId, id: taskId, assignmentId, status: 'Submitted' }), undefined);
});

test('FIELD recovery fails closed on foreign sources and a session switch during SQLite read', async () => {
  const api = load();
  drafts = [];
  rows = ['actor', 'environment', 'partition'].map(key => packet(undefined, { identity: { ...owner, [key]: 'foreign' } }));
  assert.deepEqual(await api.readCrewFieldTaskRecovery(owner), []);
  rows = [snapshot]; drafts = [{ id: draftKey, payload: JSON.stringify({ ...draft, scope: 'other' }) }];
  assert.deepEqual(await api.readCrewFieldTaskRecovery(owner), []);
  ended = true; rows = [packet()];
  assert.deepEqual(await api.readCrewFieldTaskRecovery(owner), []);
  ended = false; rows = [snapshot];
  onDraftRead = () => { current = { ...owner, scope: 'switch' }; };
  try { await assert.rejects(api.readCrewFieldTaskRecovery(owner), /crew_session_changed/); }
  finally { current = owner; onDraftRead = () => {}; }
});
