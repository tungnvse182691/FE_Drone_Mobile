const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const ts = require('typescript');

function fixture() {
  const rows = new Map(), calls = [];
  const uuid = value => `10000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
  const version = 'AAAAAAAAAAE=';
  let server, counter = 10, current = true;
  const owner = { role: 'REPAIR_CREW', actor: uuid(1), scope: 'session', partition: 'account', environment: 'https://example.test' };
  const scope = { projectId: uuid(2), taskId: uuid(3), assignmentId: uuid(4) };
  const point = id => ({ id, projectId: scope.projectId, parentTaskId: scope.taskId, assignmentId: scope.assignmentId,
    crewId: owner.actor, flowVersion: 2, state: 'RECORDED', sourceState: 'DRAFT', version, sourceVersion: 'AAAAAAAAAAI=',
    executionTimeBasis: 'NOT_STARTED' });
  const get = async (url, config) => { calls.push(['GET', url, config?.params]); return server('GET', url, config?.params); };
  const post = async (url, body, config) => {
    calls.push(['POST', url, body, config.headers]);
    return server('POST', url, body, config.headers);
  };
  const dependencies = {
    './client': { apiClient: { get, post } },
    './crewApi': { isCrewResourceId: value => typeof value === 'string' && /^[\da-f-]{36}$/i.test(value),
      isRepairItemVersion: value => typeof value === 'string' && /^[\w+/]{11}=$/.test(value) },
    '../utils/uuid': { uuidv4: () => uuid(counter++) },
    '../offline/upload-queue': { sameQueueIdentity: () => current },
    '../offline/database': { openDatabase: () => ({}), initDatabase: async () => {},
      getDraft: async (_, id) => rows.has(id) ? structuredClone(rows.get(id)) : null,
      saveDraft: async (_, id, _kind, data) => { rows.set(id, structuredClone(data)); } },
    './crewFieldDiscovery': { activeDiscoveryGrant: (grant, now) => Date.parse(grant.endsAt) > now },
  };
  function open(file = 'crewFieldPointOnline') {
    const source = fs.readFileSync(path.join(__dirname, '../src/api', file + '.ts'), 'utf8');
    const mod = { exports: {} };
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    new Function('module', 'exports', 'require', code)(mod, mod.exports, id => {
      if (id === './crewFieldPointOnline') return open();
      assert.ok(dependencies[id], `Unmapped dependency ${id}`);
      return dependencies[id];
    });
    return mod.exports;
  }
  return { scope, owner, calls, rows, open, point, uuid, version, dependencies,
    setServer: fn => { server = fn; }, endSession: () => { current = false; } };
}

test('record journals before POST, reconciles an exact point after restart and isolates another point', async () => {
  const f = fixture();
  const committed = new Map();
  let lost = true;
  f.setServer((method, url, body) => {
    if (method === 'GET') {
      const point = committed.get(url.split('/').at(-1));
      if (point) return { data: point, headers: { etag: `"${point.version}"` } };
      throw Object.assign(Error('offline'), { response: { status: 503 } });
    }
    assert.match(url, /\/field-inspection-tasks\/[^/]+\/repair-points$/);
    assert.equal(body.assignmentId, f.scope.assignmentId);
    assert.ok([...f.rows.values()].some(row => row.command?.body.clientObservationId === body.clientObservationId));
    const point = f.point(body.clientObservationId);
    committed.set(point.id, point);
    if (lost) throw Error('response lost');
    return { data: point, headers: { etag: `"${point.version}"` } };
  });
  let api = f.open();
  await assert.rejects(api.recordFieldPoint(f.owner, f.scope, `"${f.version}"`), /response lost/);
  const original = [...committed.keys()][0];
  api = f.open();
  const recovered = await api.recoverFieldPointCommand(f.owner, f.scope, 'record');
  assert.equal(recovered.pointId, original);
  assert.equal(f.calls.filter(call => call[0] === 'POST').length, 1);
  lost = false;
  const next = await api.recordFieldPoint(f.owner, f.scope, `"${f.version}"`);
  assert.notEqual(next.pointId, original);
});

test('the pinned PRE_MEASUREMENT point fixture is an online FIELD parent', () => {
  const f = fixture();
  f.dependencies['./crewInspectionTaskRead'] = {};
  const api = f.open('crewFieldPointParent');
  const task = { purpose: 'PreMeasurement', mode: 'MEASURE_ONLY', repairContext: null, fieldDiscoveryId: null };
  assert.equal(api.isFieldPointParent(task), true);
  assert.equal(api.isFieldPointParent({ ...task, mode: 'NORMAL' }), false);
  assert.equal(api.isFieldPointParent({ ...task, fieldDiscoveryId: f.uuid(6) }), false);
  assert.equal(api.isFieldPointParent({ ...task, purpose: 'PostRepair' }), false);
});

test('operational measurements require matching source, assignment and start, never repair authority', () => {
  const f = fixture();
  f.dependencies['./crewInspectionTaskRead'] = {};
  const api = f.open('crewFieldPointParent');
  const task = { purpose: 'PostRepair', mode: 'MEASURE_ONLY', requiredMeasurementType: 4,
    assignmentId: f.uuid(8), firstStartOriginId: f.uuid(9), sourceKind: 'REPORTER' };
  for (const source of [{}, { sourceKind: 'SURVEY', surveyId: f.uuid(4) },
    { sourceKind: 'FIELD_OBSERVATION', fieldDiscoveryId: f.uuid(5), purpose: 'Verification' }]) {
    const detail = { ...task, ...source };
    assert.equal(api.isFieldPointParent(detail), true);
    assert.equal(api.isTaskMeasurement(detail), true);
    for (const change of [{ mode: 'NORMAL' }, { mode: 'CONDITIONAL_FT' }, { repairContext: {} },
      { sourceKind: 'OTHER' }, { requiredMeasurementType: 7 }])
      assert.equal(api.isFieldPointParent({ ...detail, ...change }), false);
    for (const change of [{ assignmentId: f.uuid(1) }, { firstStartOriginId: f.uuid(2) }])
      assert.throws(() => api.assertMeasurementBinding(detail, { ...detail, ...change }), /assignment_changed/);
  }
  for (const change of [{ sourceKind: 'SURVEY' }, { sourceKind: 'FIELD_OBSERVATION' },
    { fieldDiscoveryId: f.uuid(3) }, { surveyId: f.uuid(3) }])
    assert.equal(api.isFieldPointParent({ ...task, ...change }), false);
});

test('measurement keeps pending intent isolated across restarts, reassignments and receipt mismatches', async () => {
  const f = fixture();
  const task = { ...f.scope, id: f.scope.taskId, purpose: 'PostRepair', sourceKind: 'FIELD_OBSERVATION',
    fieldDiscoveryId: f.uuid(5), firstStartOriginId: f.uuid(6), requiredMeasurementType: 2, mode: 'MEASURE_ONLY' };
  let saved = null, current = task;
  f.dependencies['./crewInspectionTaskRead'] = { readAssignedCrewInspectionTask: async () => ({ data: current }) };
  f.dependencies['./crewFieldPointParent'] = f.open('crewFieldPointParent');
  f.dependencies['./crewFieldDraft'] = {
    openFieldRuntime: async () => ({ read: async () => structuredClone(saved), write: async row => { saved = structuredClone(row); }, api: {} }),
    loadFieldDraft: async (_, runtime) => await runtime.read() ?? { captures: [], measurements: [] },
  };
  const open = detail => f.open('crewTaskMeasurement').openTaskMeasurement(f.owner, detail);
  const session = await open(task);
  const command = { key: f.uuid(7), assignmentId: task.assignmentId, ifMatch: f.version, phase: 'pending',
    body: { startOriginId: task.firstStartOriginId, captureType: 'MEASUREMENT' } };
  await session.runtime.write({ ...session.draft, command });
  assert.deepEqual((await open(task)).draft.command, command);
  current = { ...task, assignmentId: f.uuid(8) };
  await assert.rejects(open(current), /assignment_changed/);
  await assert.rejects(session.fresh(), /assignment_changed/);
  current = { ...task, status: 'Submitted', latestSubmissionId: f.uuid(9) };
  await assert.rejects(session.runtime.write({ ...saved, command: { ...command, phase: 'confirmed', responseId: f.uuid(10) } }), /readback_mismatch/);
  assert.deepEqual(saved.command, command);
  await assert.rejects(session.runtime.write({ ...saved, repairClaim: {} }), /assignment_changed/);
});

test('point source recovery rejects another actor’s history and keeps exact replay intent', async () => {
  const f = fixture();
  const api = f.open();
  const point = f.point(f.uuid(6));
  let actorId = f.uuid(8);
  let submitted;
  f.setServer((method) => {
    if (method === 'POST') throw Error('lost');
    return { data: { ...point, version: point.sourceVersion, parentAssignmentId: f.scope.assignmentId,
      history: [{ id: f.uuid(7), actorId, kind: 'SUBMISSION', payload: submitted, reasonCodes: [] }] },
    headers: { etag: `"${point.sourceVersion}"` } };
  });
  await assert.rejects(api.sendFieldPointAction(f.owner, f.scope, point, 'source-submissions',
    () => ({ description: 'Quan sát' })), /lost/);
  submitted = f.calls[0][2];
  await assert.rejects(api.recoverFieldPointCommand(f.owner, f.scope, point.id), /field_point_pending/);
  actorId = f.owner.actor;
  await api.recoverFieldPointCommand(f.owner, f.scope, point.id);
  assert.equal(f.calls.filter(call => call[0] === 'POST').length, 1);
  assert.equal(f.calls[0][3]['If-Match'], `"${point.sourceVersion}"`);
});

test('source supplement on another device keeps same-actor BEFORE evidence without mixing actors or replacing fresh photos', async () => {
  const f = fixture();
  const id = f.uuid(11);
  const point = f.point(id);
  const evidence = { fileId: f.uuid(21), checksumSha256: 'a'.repeat(64),
    capturedAt: '2026-02-01T10:00:00Z', longitude: null, latitude: null };
  const other = { ...evidence, fileId: f.uuid(22) };
  const added = { ...evidence, fileId: f.uuid(23), checksumSha256: 'b'.repeat(64) };
  f.setServer(() => ({ data: { id, projectId: f.scope.projectId, parentTaskId: f.scope.taskId,
    parentAssignmentId: f.scope.assignmentId, crewId: f.owner.actor, version: point.sourceVersion,
    state: 'SUPPLEMENT_REQUIRED', history: [
      { kind: 'SUBMISSION', actorId: f.owner.actor, payload: { evidence: [evidence] } },
      { kind: 'SUBMISSION', actorId: f.uuid(99), payload: { evidence: [other] } },
      { kind: 'DECISION', actorId: f.uuid(99), payload: { reason: 'Bổ sung mô tả' } },
    ] }, headers: { etag: `"${point.sourceVersion}"` } }));
  const api = f.open();
  const source = await api.readFieldPointSource(f.owner, f.scope, id);
  assert.deepEqual(api.fieldPointSourceEvidence(source, f.owner.actor, [], new Set()), [evidence]);
  assert.deepEqual(api.fieldPointSourceEvidence(source, f.owner.actor, [added, evidence], new Set()), [added, evidence]);
  assert.deepEqual(api.fieldPointSourceEvidence(source, f.owner.actor, [added], new Set([evidence.fileId])), [added]);
  assert.deepEqual(api.fieldPointSourceEvidence({ ...source, state: 'DRAFT' }, f.owner.actor, [added], new Set()), [added]);
});

test('point list checks task and actor, deduplicates and refuses a repeated cursor', async () => {
  const f = fixture();
  const api = f.open();
  f.setServer((_method, url, params) => {
    assert.match(url, /\/field-repair-points$/);
    assert.equal(params.parentTaskId, f.scope.taskId);
    return { data: { items: [f.point(f.uuid(6))], nextCursor: 'repeat' } };
  });
  await assert.rejects(api.listFieldPoints(f.owner, f.scope), /field_point_cursor_invalid/);
  f.setServer(() => ({ data: { items: [{ ...f.point(f.uuid(6)), crewId: f.uuid(7) }], nextCursor: null } }));
  await assert.rejects(api.listFieldPoints(f.owner, f.scope), /field_point_lineage_invalid/);
});

const httpError = (status, data = {}) => Object.assign(Error(`HTTP ${status}`), { response: { status, data } });
const withEtag = data => ({ data, headers: { etag: `"${data.version}"` } });

function parentFixture(f, status) {
  let task = { id: f.scope.taskId, projectId: f.scope.projectId, assignmentId: f.scope.assignmentId,
    assignedToUserId: f.owner.actor, purpose: 'PreMeasurement', mode: 'MEASURE_ONLY', status, version: f.version };
  let history = [], rejected = [], origin;
  f.dependencies['./crewInspectionTaskRead'] = {
    readAssignedCrewInspectionTask: async () => {
      if (task.status === 'Rejected') throw httpError(403);
      return { data: task, etag: `"${task.version}"`, assignmentId: task.assignmentId };
    },
  };
  Object.assign(f.dependencies['./crewApi'], {
    createFieldCommand: ({ task, etag, actorId, scope, action, key, originId, claimedAt, reason }) => ({
      actorId, scope, taskId: task.id, projectId: task.projectId, assignmentId: task.assignmentId, action,
      key, ifMatch: etag, body: action === 'start' ? { originId, claimedAt } : { reason },
    }),
    validateCrewAssignment: (item, actor) => assert.equal(item.crewId, actor),
    validateCrewTaskDetail: (item, etag, project, id, actor) => {
      assert.equal(item.projectId, project);
      assert.equal(item.id, id);
      assert.equal(item.assignedToUserId, actor);
      assert.equal(etag, `"${item.version}"`);
    },
    listCrewInspectionTasksReal: async (_cursor, _limit, _signal, query) => {
      assert.deepEqual(query, { acceptance: 'REJECTED' });
      return { items: rejected, nextCursor: null };
    },
    getFieldTaskHistoryReal: async () => ({ events: history }),
    getFieldTaskStartOriginReal: async () => origin,
  });
  return {
    accept(body) {
      task = { ...task, status: 'Accepted', version: 'AAAAAAAAAAI=' };
      history = [{ assignmentId: f.scope.assignmentId, actorId: f.owner.actor, kind: 'ACCEPTED', reason: body.reason }];
    },
    start(body) {
      origin = { id: f.uuid(100), taskId: f.scope.taskId, assignmentId: f.scope.assignmentId, originId: body.originId };
      task = { ...task, status: 'InProgress', version: 'AAAAAAAAAAM=', firstStartOriginId: origin.id };
    },
    reject(includeReceipt) {
      task = { ...task, status: 'Rejected' };
      if (includeReceipt) rejected = [{ id: task.id, projectId: task.projectId, assignmentId: task.assignmentId,
        crewId: f.owner.actor, isHistory: true, assignmentStatus: 'REJECTED', acceptanceOutcome: 'REJECTED',
        rejectedAt: '2026-11-01T00:00:00Z' }];
    },
  };
}

test('accept and start lost responses reconcile against exact assignment history and origin', async () => {
  const f = fixture();
  const parent = parentFixture(f, 'NewAssigned');
  let api = f.open('crewFieldPointParent');
  f.setServer((method, url, body, headers) => {
    assert.equal(method, 'POST');
    const action = url.split('/').at(-1);
    const journal = [...f.rows.values()][0];
    assert.equal(journal.phase, 'UNKNOWN_OUTCOME');
    assert.deepEqual(journal.command.body, body);
    assert.equal(journal.command.key, headers['Idempotency-Key']);
    assert.equal(journal.command.ifMatch, headers['If-Match']);
    parent[action](body);
    throw Error('connection lost after server commit');
  });
  for (const action of ['accept', 'start']) {
    await assert.rejects(api.actOnFieldPointParent(f.owner, f.scope, { action, reason: 'Nhận nhiệm vụ' }), /connection lost/);
    api = f.open('crewFieldPointParent');
    assert.equal(await api.pointParentPending(f.owner, f.scope), action);
    assert.equal(await api.actOnFieldPointParent(f.owner, f.scope), action);
    assert.equal(await api.pointParentPending(f.owner, f.scope), null);
  }
  assert.equal(f.calls.length, 2);
});

test('rejection restart locates the durable record without task detail; 403 alone cannot acknowledge it', async () => {
  const f = fixture();
  const parent = parentFixture(f, 'NewAssigned');
  f.setServer(() => { parent.reject(false); throw Error('canceled after dispatch'); });
  let api = f.open('crewFieldPointParent');
  await assert.rejects(api.actOnFieldPointParent(f.owner, f.scope, { action: 'reject', reason: 'Lý do từ chối' }), /canceled/);
  api = f.open('crewFieldPointParent');
  const { projectId, taskId } = f.scope;
  assert.deepEqual(await api.pendingFieldParentRejection(f.owner, { projectId, taskId }), f.scope);
  await assert.rejects(api.actOnFieldPointParent(f.owner, f.scope, undefined, true), error => error.response?.status === 403);
  parent.reject(true);
  assert.equal(await api.actOnFieldPointParent(f.owner, f.scope), 'reject');
  assert.equal(await api.pendingFieldParentRejection(f.owner, { projectId, taskId }), null);
  assert.equal(f.calls.length, 1);
});

test('record rejects a second tap, retains unknown on recovery 403, then replays exact body/key/ETag', async () => {
  const f = fixture();
  const api = f.open();
  let release, entered;
  const posted = new Promise(resolve => { entered = resolve; });
  f.setServer(() => new Promise((_, reject) => { release = reject; entered(); }));
  const first = api.recordFieldPoint(f.owner, f.scope, `"${f.version}"`);
  await posted;
  await assert.rejects(api.recordFieldPoint(f.owner, f.scope, `"${f.version}"`), /field_point_busy/);
  release(Error('timeout'));
  await assert.rejects(first, /timeout/);
  f.setServer(() => { throw httpError(403); });
  await assert.rejects(api.recoverFieldPointCommand(f.owner, f.scope, 'record', true), error => error.response?.status === 403);
  assert.equal(await api.fieldPointPending(f.owner, f.scope, 'record'), true);
  f.setServer((method, _url, body) => {
    if (method === 'GET') throw httpError(404);
    return withEtag(f.point(body.clientObservationId));
  });
  await api.recoverFieldPointCommand(f.owner, f.scope, 'record', true);
  const [original, replay] = f.calls.filter(call => call[0] === 'POST');
  assert.deepEqual(replay, original);
});

test('point precondition denial releases only a known first request and session change preserves UNKNOWN_OUTCOME', async () => {
  for (const status of [403, 409, 412]) {
    const f = fixture();
    const api = f.open();
    f.setServer(() => { throw httpError(status, { code: 'concurrency_conflict' }); });
    await assert.rejects(api.recordFieldPoint(f.owner, f.scope, `"${f.version}"`), error => error.response?.status === status);
    assert.equal(await api.fieldPointPending(f.owner, f.scope, 'record'), false);
  }
  const f = fixture();
  const api = f.open();
  await assert.rejects(api.recordFieldPoint({ ...f.owner, role: 'PROJECT_MANAGER' }, f.scope, `"${f.version}"`), /session_changed/);
  assert.equal(f.calls.length, 0);
  f.setServer((_method, _url, body) => {
    f.endSession();
    return withEtag(f.point(body.clientObservationId));
  });
  await assert.rejects(api.recordFieldPoint(f.owner, f.scope, `"${f.version}"`), /session_changed/);
  assert.equal([...f.rows.values()][0].phase, 'UNKNOWN_OUTCOME');
});

test('point state uses separate snapshot and history ETags, and PM ACCEPT stays pending until CONFIRMED', async () => {
  const f = fixture();
  const api = f.open();
  const point = { ...f.point(f.uuid(6)), state: 'PENDING_REVIEW', latestSubmissionId: f.uuid(9) };
  const review = { id: f.uuid(17), originId: f.uuid(18), kind: 'REVIEWED', actorId: f.uuid(19),
    payload: { decision: 'ACCEPT', submissionId: point.latestSubmissionId }, photos: [], reasonCodes: [] };
  f.setServer((_method, url) => url.endsWith('/history')
    ? { data: { point, entries: [review], nextAfterEntryId: null }, headers: { etag: '"history-hash"' } }
    : withEtag(point));
  const history = await api.readFieldPointHistory(f.owner, f.scope, point.id);
  assert.match(api.fieldPointResultLabel(history.point, history.entries), /chờ nghiệm thu/);
  assert.equal(api.fieldPointResultLabel({ ...point, state: 'CONFIRMED' }, history.entries), 'Đã nghiệm thu');
  assert.throws(() => api.validateFieldPoint({ ...point, assignmentId: f.uuid(99) }, f.owner, f.scope, point.id), /lineage_invalid/);
  assert.equal(api.fieldPointWindowOpen({ windowExpiresAt: '2026-01-01T00:00:00.000Z' }, Date.parse('2026-01-01T00:00:00.000Z')), false);
});

test('FIELD finish remains available after the original execution window expires', () => {
  const f = fixture();
  const api = f.open();
  const expired = { state: 'IN_PROGRESS', startedAt: '2026-02-01T10:00:00Z', windowExpiresAt: '2026-02-01T11:00:00Z' };
  assert.equal(api.fieldPointFinishAllowed(expired, { originId: f.uuid(7) }), true);
  assert.equal(api.fieldPointFinishAllowed({ ...expired, state: 'FINISHED' }, { originId: f.uuid(7) }), false);
  assert.equal(api.fieldPointFinishAllowed(expired, undefined), false);
});

test('point assessment, START, FINISH and submission keep entry/origin dependencies and pinned photos', async () => {
  const f = fixture();
  const api = f.open();
  const photos = (purpose, base) => [0, 1, 2].map(offset => ({
    purpose, fileId: f.uuid(base + offset), captureOriginId: f.uuid(base + offset + 10),
    checksumSha256: (base + offset).toString(16).padStart(64, '0'), fileVersion: f.version, capturedAt: null,
  }));
  const pinned = [...photos('BEFORE', 100), ...photos('MEASUREMENT', 120)];
  const after = photos('AFTER', 140);
  const assessmentId = f.uuid(150), submissionId = f.uuid(151);
  let point = { ...f.point(f.uuid(6)), sourceState: 'PENDING_PM' };
  let startOriginId, finishOriginId;
  f.setServer((method, url, body, headers) => {
    assert.equal(method, 'POST');
    assert.ok(url.includes(`/field-repair-points/${point.id}/`));
    assert.equal(headers['If-Match'], `"${point.version}"`);
    let entryId;
    switch (url.split('/').at(-1)) {
      case 'assessments':
        assert.equal(point.state, 'RECORDED');
        assert.equal(body.source.originId, body.originId);
        assert.equal(body.source.evidence, undefined);
        assert.deepEqual(body.photos, pinned);
        entryId = assessmentId;
        point = { ...point, state: 'ASSESSED', latestAssessmentId: assessmentId, version: 'AAAAAAAAAAI=' };
        break;
      case 'starts':
        assert.equal(body.dependencyId, assessmentId);
        startOriginId = body.originId;
        entryId = f.uuid(152);
        point = { ...point, state: 'IN_PROGRESS', executionTimeBasis: 'ONLINE_SERVER_OBSERVED', version: 'AAAAAAAAAAM=' };
        break;
      case 'finishes':
        assert.equal(body.dependencyId, startOriginId);
        finishOriginId = body.originId;
        entryId = f.uuid(153);
        point = { ...point, state: 'FINISHED', version: 'AAAAAAAAAAQ=' };
        break;
      case 'submissions':
        assert.equal(point.state, 'FINISHED');
        assert.equal(body.assessmentId, assessmentId);
        assert.equal(body.startOriginId, startOriginId);
        assert.equal(body.finishOriginId, finishOriginId);
        assert.deepEqual(body.photos, [...pinned, ...after]);
        entryId = submissionId;
        point = { ...point, state: 'PENDING_REVIEW', latestSubmissionId: submissionId, version: 'AAAAAAAAAAU=' };
        break;
      default: assert.fail(url);
    }
    return { data: { point, entryId, reasonCodes: [] }, headers: { etag: `"${point.version}"` } };
  });
  assert.throws(() => api.pointEvidenceSet(addInvalidVersion(pinned), ['BEFORE', 'MEASUREMENT']), /evidence_incomplete/);
  await api.sendFieldPointAction(f.owner, f.scope, point, 'assessments', originId => ({
    source: { originId }, photos: api.pointEvidenceSet(pinned, ['BEFORE', 'MEASUREMENT']),
  }));
  await api.sendFieldPointAction(f.owner, f.scope, point, 'starts', () => ({ dependencyId: assessmentId }));
  await api.sendFieldPointAction(f.owner, f.scope, point, 'finishes', () => ({ dependencyId: startOriginId }));
  await api.sendFieldPointAction(f.owner, f.scope, point, 'submissions', () => ({
    assessmentId, startOriginId, finishOriginId, photos: api.pointEvidenceSet([...pinned, ...after], ['BEFORE', 'MEASUREMENT', 'AFTER']),
  }));
  assert.equal(f.calls.length, 4);
  assert.equal(point.state, 'PENDING_REVIEW');

  function addInvalidVersion(evidence) {
    return evidence.map((photo, index) => index === 0 ? { ...photo, fileVersion: '"history-etag"' } : photo);
  }
});

test('FIELD position checklist needs explicit confirmation and accepts both chainage boundaries', () => {
  const f = fixture();
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/api/crewFieldDiscovery.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  const measurementFile = path.join(__dirname, '../src/utils/measurementInput.ts');
  const measurement = { exports: {} };
  new Function('exports', ts.transpileModule(fs.readFileSync(measurementFile, 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(measurement.exports);
  new Function('module', 'exports', 'require', code)(mod, mod.exports, name => {
    if (name === '../utils/measurementInput') return measurement.exports;
    if (name === '../constants/defect-types') return { DEFECT_TYPE_OPTIONS: [{ code: 'TEST' }] };
    return f.dependencies[name] ?? {};
  });
  const { buildDiscoveryBody, newDiscoveryForm } = mod.exports;
  const grant = { id: f.uuid(30), version: f.version, startsAt: '2020-01-01', endsAt: '2099-01-01', revokedAt: null,
    checklistVersion: 'checklist-1', defectTypeCode: 'TEST', segmentId: f.uuid(31), measurements: [], stopConditions: [],
    scope: { routeVersionId: f.uuid(32), slabId: null, fromMeters: 12, toMeters: 18, offsetFromMeters: 1, offsetToMeters: 2 } };
  const form = { ...newDiscoveryForm(), description: 'Quan sát', defectTypeCode: 'TEST', severity: 1,
    grantId: grant.id, grantVersion: grant.version, scope: { fromMeters: '12', toMeters: '18', offsetFromMeters: '1', offsetToMeters: '2' } };
  assert.throws(() => buildDiscoveryBody({ ...form, chainage: '12', segmentConfirmed: false }, grant), /scope_invalid/);
  for (const boundary of ['12', '18']) {
    assert.deepEqual(buildDiscoveryBody({ ...form, chainage: boundary, segmentConfirmed: true }, grant).locationProof,
      { kind: 'POSITION_CHECKLIST', checklist: 'SEGMENT_MARKINGS_CONFIRMED', observedSegmentId: grant.segmentId,
        observedRouteVersionId: grant.scope.routeVersionId, observedChainageMeters: Number(boundary),
        longitude: null, latitude: null, observedSlabId: null });
  }
  assert.throws(() => buildDiscoveryBody({ ...form, chainage: '18.01', segmentConfirmed: true }, grant), /scope_invalid/);
});

test('GPS-denied photo survives restart, reuses create and complete intent, and requires exact VERIFIED file readback', async () => {
  const f = fixture();
  const point = f.point(f.uuid(6));
  const files = new Map();
  const uploadId = f.uuid(70), fileId = f.uuid(71);
  const checksum = bytes => createHash('sha256').update(bytes).digest('hex');
  const cameraBytes = new Uint8Array([255, 216, 255, 1, 2, 3]);
  files.set('file:///camera.jpg', cameraBytes);
  class Directory {
    constructor(base, name) { this.uri = base + name + '/'; }
    create() {}
  }
  class File {
    constructor(parent, name) { this.uri = name ? parent.uri + name : parent; }
    get size() { return files.get(this.uri)?.length; }
    async arrayBuffer() { return files.get(this.uri).buffer; }
    write(bytes) { files.set(this.uri, bytes); }
  }
  let status = 'UPLOADING', lostCreate = true, lostComplete = true, wrongFile = true;
  let partPuts = 0;
  f.dependencies['expo-file-system'] = { Directory, File, Paths: { document: 'file:///document/' } };
  f.dependencies['./crewMediaVault'] = { sealCrewPhoto: async () => undefined };
  f.dependencies['./uploads'] = {
    MAX_PHOTO_BYTES: 100, sha256HexOfBytes: async bytes => checksum(bytes),
    planUploadParts: size => [{ partNumber: 1, start: 0, end: size }],
  };
  f.dependencies['./uploadPartUrlRenewal'] = f.open('uploadPartUrlRenewal');
  Object.assign(f.dependencies['./crewApi'], {
    getCrewUploadSession: async () => ({ id: uploadId, fileId, status, partSizeBytes: 100,
      expiresAt: '2099-01-01T00:00:00Z', version: f.version }),
    requestCrewUploadPartUrls: async () => ({ parts: [{ partNumber: 1, url: 'https://example.test/part', expiresAt: '2099-01-01T00:00:00Z' }] }),
    putCrewUploadPartBytes: async (_url, bytes) => { partPuts++; assert.deepEqual(bytes, cameraBytes); return { etag: 'part1' }; },
  });
  f.setServer((method, url, body) => {
    if (method === 'POST' && url === '/uploads') {
      assert.equal(body.projectId, f.scope.projectId);
      assert.equal(body.targetId, point.id);
      assert.equal(body.purpose, 'FIELD_OBSERVATION_BEFORE');
      if (lostCreate) { lostCreate = false; throw Error('upload create response lost'); }
      return { data: { id: uploadId, fileId } };
    }
    if (method === 'POST' && url === `/uploads/${uploadId}/complete`) {
      assert.deepEqual(body, { parts: [{ partNumber: 1, eTag: 'part1' }], checksumSha256: checksum(cameraBytes) });
      if (lostComplete) { lostComplete = false; throw Error('upload complete response lost'); }
      status = 'VERIFIED';
      return {};
    }
    if (url === `/files/${fileId}`) {
      return withEtag({ id: wrongFile ? f.uuid(72) : fileId, status: 'VERIFIED', sizeBytes: cameraBytes.length,
        checksumSha256: checksum(cameraBytes), mediaType: 'image/jpeg', version: 'AAAAAAAAAAM=' });
    }
    assert.ok(url.endsWith(`/field-repair-points/${point.id}`));
    return withEtag(point);
  });
  let api = f.open('crewFieldPointPhotos');
  await api.captureFieldPointPhoto(f.owner, f.scope, point.id, 'BEFORE', 'file:///camera.jpg', {
    capturedAt: '2026-02-01T00:00:00Z', coordinates: null,
  });
  assert.deepEqual(await api.readFieldPointCaptures(f.owner, f.scope, f.uuid(7)), []);
  await assert.rejects(api.uploadFieldPointPhotos(f.owner, f.scope, point.id, ['BEFORE']), /create response lost/);
  api = f.open('crewFieldPointPhotos');
  await assert.rejects(api.uploadFieldPointPhotos(f.owner, f.scope, point.id, ['BEFORE']), /complete response lost/);
  api = f.open('crewFieldPointPhotos');
  await assert.rejects(api.uploadFieldPointPhotos(f.owner, f.scope, point.id, ['BEFORE']), /lineage_invalid/);
  wrongFile = false;
  const [photo] = await api.uploadFieldPointPhotos(f.owner, f.scope, point.id, ['BEFORE']);
  assert.equal(photo.fileId, fileId);
  assert.equal(photo.fileVersion, 'AAAAAAAAAAM=');
  assert.equal(photo.captureFacts, null);
  assert.equal(partPuts, 1);
  for (const endpoint of ['/uploads', `/uploads/${uploadId}/complete`]) {
    const [original, replay] = f.calls.filter(call => call[0] === 'POST' && call[1] === endpoint);
    assert.deepEqual(replay, original);
  }
  assert.equal(api.pointCaptureAllowed(point, 'AFTER'), false);
  assert.equal(api.pointCaptureAllowed({ ...point, state: 'FINISHED', executionTimeBasis: 'ONLINE_SERVER_OBSERVED', finishedAt: '2026-02-01' }, 'AFTER'), true);
});

test('normal detail has a guarded FIELD mount and the explicit recovery link selects the legacy reader', () => {
  const panel = fs.readFileSync(path.join(__dirname, '../src/components/crew/CrewInspectionTaskReadPanel.tsx'), 'utf8');
  const sheet = fs.readFileSync(path.join(__dirname, '../src/components/crew/CrewR4TaskWorkflowPanel.tsx'), 'utf8');
  const route = fs.readFileSync(path.join(__dirname, '../app/(crew)/wo-detail.tsx'), 'utf8');
  assert.match(panel, /fieldScope = detail && isFieldPointParent\(detail\) && isCrewResourceId\(detail.assignmentId\)/);
  assert.match(panel, /owner && detail && fieldScope \? <CrewFieldPointWorkflow/);
  assert.match(sheet, /fieldScope = detail && isFieldPointParent\(detail\) && isCrewResourceId\(detail.assignmentId\)/);
  assert.match(sheet, /owner && detail && fieldScope \? <CrewFieldPointWorkflow/);
  assert.match(panel, /failure.status === 403 \? <CrewFieldParentRejectionRecovery/);
  assert.match(route, /if \(recoveryScope\)[\s\S]*<CrewR4TaskWorkflowPanel[\s\S]*return <CrewInspectionTaskReadPanel/);
});

test('FIELD screen offers assignment recovery instead of a new accept and keeps record recovery available when the list fails', () => {
  const f = fixture();
  const source = fs.readFileSync(path.join(__dirname, '../src/components/crew/CrewFieldPointWorkflow.tsx'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React,
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  let parentPending;
  const react = { Fragment: 'Fragment', createElement: (type, props, ...children) => ({ type, props, children }),
    useRef: current => ({ current }), useState: value => [value, () => {}], useEffect: () => {} };
  const dependencies = {
    react,
    'react-native': { StyleSheet: { create: styles => styles }, Text: 'Text', View: 'View' },
    '@tanstack/react-query': { useQuery: ({ queryKey: [key] }) => ({
      'crew-field-parent-pending': { isSuccess: true, data: parentPending },
      'crew-field-points': { isError: true, error: { response: { status: 503 } } },
      'crew-field-record-pending': { isSuccess: true, data: true },
    })[key] },
    '../../design-tokens': { warmColors: {}, spacing: {}, warmTypography: {} },
    '../../api/crewApi': f.dependencies['./crewApi'],
    '../../api/crewFieldPointOnline': f.open(),
    './CrewTaskMeasurement': { CrewTaskMeasurement: 'Measurement' },
    '../../api/crewFieldDiscovery': { discoveryParentOpen: status => status === 'InProgress', discoveryError: () => 'Lỗi tải' },
  };
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, id => dependencies[id] ?? {});
  const { CrewFieldPointWorkflow } = mod.exports;
  const titles = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(titles) :
    [node.props?.title, ...titles(node.children)];
  const render = task => titles(CrewFieldPointWorkflow({ owner: f.owner, scope: f.scope, task }));

  assert.ok(render({ status: 'NewAssigned' }).includes('Nhận nhiệm vụ'));
  parentPending = 'accept';
  const awaitingReceipt = render({ status: 'NewAssigned' });
  assert.ok(awaitingReceipt.includes('Kiểm tra kết quả'));
  assert.ok(!awaitingReceipt.includes('Nhận nhiệm vụ'));
  parentPending = undefined;
  const unavailableList = render({ status: 'InProgress', firstStartOriginId: f.uuid(19) });
  assert.ok(unavailableList.includes('Kiểm tra điểm vừa ghi'));
  assert.ok(!unavailableList.includes('Ghi nhận điểm mới'));
  for (const source of [{ purpose: 'PostRepair', sourceKind: 'REPORTER' },
    { purpose: 'Verification', sourceKind: 'FIELD_OBSERVATION', fieldDiscoveryId: f.uuid(7) }]) {
    const task = { ...source, mode: 'MEASURE_ONLY', requiredMeasurementType: 1, status: 'InProgress', firstStartOriginId: f.uuid(19) };
    const tree = () => CrewFieldPointWorkflow({ owner: f.owner, scope: f.scope, task });
    const measurement = tree().children.find(child => child?.type === 'Measurement');
    assert.equal(measurement.props.task, task);
    assert.equal(measurement.props.scope, undefined);
    assert.ok(!render(task).includes('Ghi nhận điểm mới'));
    parentPending = 'start';
    assert.ok(!tree().children.some(child => child?.type === 'Measurement'));
    parentPending = undefined;
  }
});
