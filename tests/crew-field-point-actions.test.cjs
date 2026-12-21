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
    './crewFieldRepairPoints': new Proxy({}, { get: (_, key) => (...args) => open('crewFieldRepairPoints')[key](...args) }),
    './defectGroups': { readForCrew: (_, signal, run) => run() },
    './crewApi': { validateCrewTaskDetail: () => {}, getFieldInspectionTaskDetailReal: async () => ({data: {
      id:scope.taskId, projectId:scope.projectId, assignmentId:scope.assignmentId, assignedToUserId:owner.actor,
      mode:'CONDITIONAL_FT', dueAt:'2099-01-01', routeVersionId:uuid(91), firstStartOriginId:uuid(99), status:'InProgress' }}), isCrewResourceId: value => typeof value === 'string' && /^[\da-f-]{36}$/i.test(value),
      isRepairItemVersion: value => typeof value === 'string' && /^[\w+/]{11}=$/.test(value) },
    '../utils/uuid': { uuidv4: () => uuid(counter++) },
    '../offline/upload-queue': { sameQueueIdentity: () => current },
    './crewOfflineJournal': { openOfflineJournal: async () => ({ list: async () => [] }) },
    '../offline/database': { openDatabase: () => ({ withExclusiveTransactionAsync: run => run({}) }), initDatabase: async () => {},
      getDraftsByKind: async (_, kind) => [...rows].filter(([id]) => JSON.parse(id)[5] === kind)
        .map(([id, value]) => ({ id, payload: structuredClone(value) })),
      getDraft: async (_, id) => rows.has(id) ? structuredClone(rows.get(id)) : null,
      saveDraft: async (_, id, _kind, data) => { rows.set(id, structuredClone(data)); } },
    './crewFieldDiscovery': { activeDiscoveryGrant: (grant, now) => Date.parse(grant.endsAt) > now },
  };
  function open(file = 'crewFieldRepairPointActions') {
    const source = fs.readFileSync(path.join(__dirname, '../src/api', file + '.ts'), 'utf8');
    const mod = { exports: {} };
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    new Function('module', 'exports', 'require', code)(mod, mod.exports, id => {
      if (id === './crewFieldRepairPointActions') return open();
      assert.ok(dependencies[id], `Unmapped dependency ${id}`);
      return dependencies[id];
    });
    return mod.exports;
  }
  return { scope, owner, calls, rows, open, point, uuid, version, dependencies,
    setServer: fn => { server = fn; }, endSession: () => { current = false; } };
}

test('re-login checks prior session outcomes with current assignment and never resends the old POST', async () => {
  const f = fixture(), api = f.open();
  let created;
  f.setServer((method, url, body) => {
    created = f.point(body.clientObservationId);
    throw Error('lost');
  });
  await assert.rejects(api.recordFieldPoint(f.owner, f.scope, `"${f.version}"`), /lost/);
  const session = { ...f.owner, scope:'another-session' };
  assert.equal(await api.fieldPointPending(session, f.scope, 'record'), true);
  assert.equal(await api.fieldPointPending({...session, partition:'another-account'}, f.scope, 'record'), false);
  await assert.rejects(api.recordFieldPoint(session, f.scope, `"${f.version}"`), /pending/);
  f.setServer(() => { throw httpError(404); });
  await assert.rejects(api.recoverFieldPointCommand(session, f.scope, 'record', true), /pending/);
  f.setServer(() => withEtag(created));
  await api.recoverFieldPointCommand(session, f.scope, 'record');
  assert.equal(await api.fieldPointPending(session, f.scope, 'record'), false);
  assert.deepEqual(f.calls.map(c => c[0]), ['POST', 'GET', 'GET']);
});

test('online commands cannot overlap an unsettled signed point intent', async () => {
  const f = fixture();
  f.dependencies['./crewOfflineJournal'].openOfflineJournal = async () => ({ list: async () => [{
    projectId: f.scope.projectId, phase: 'UNKNOWN_OUTCOME',
    proof: { kind: 'signed-point-v3-batch', pointId: f.uuid(90), taskId: f.scope.taskId,
      assignmentId: f.scope.assignmentId, descriptors: [{ kind: 'POINT_RECORD' }] },
  }] });
  await assert.rejects(f.open().recordFieldPoint(f.owner, f.scope, `"${f.version}"`), /offline_point_command_retained/);
  assert.equal(f.calls.length, 0);
});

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
  let replayed;
  f.setServer((method, _url, body) => {
    if (method === 'GET' && !replayed) throw httpError(404);
    if (method === 'POST') replayed = f.point(body.clientObservationId);
    return withEtag(replayed);
  });
  await api.recoverFieldPointCommand(f.owner, f.scope, 'record', true);
  const [original, replay] = f.calls.filter(call => call[0] === 'POST');
  assert.deepEqual(replay, original);
});

test('point precondition denial releases only a known first request and session change preserves UNKNOWN_OUTCOME', async () => {
  for (const status of [403, 409, 412, 422, 428]) {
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
  const entries = [];
  let startOriginId, finishOriginId;
  f.setServer((method, url, body, headers) => {
    if (method === 'GET') {
      if (url.endsWith('/point-execution-grants')) return { data: [{ flowVersion: 2, executionMode: 'CONDITIONAL_FT', grant: {
        id:f.uuid(90), parentAssignmentId:f.scope.assignmentId, crewId:f.owner.actor, version:f.version, segmentId:f.uuid(92),
        scope:{routeVersionId:f.uuid(91)}, measurements:[], stopConditions:[], endsAt:'2099-01-01' } }] };
      if (url.endsWith('/history')) return {data:{point,entries,nextAfterEntryId:null}};
      return withEtag(point);
    }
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
    entries.push({ id:entryId, originId:body.originId, actorId:f.owner.actor, payload:structuredClone(body),
      kind:({assessments:'ASSESSMENT',starts:'START',finishes:'FINISH',submissions:'SUBMISSION'})[url.split('/').at(-1)],
      photos:body.photos ?? [], reasonCodes:[] });
    return { data: { point, entryId, reasonCodes: [] }, headers: { etag: `"${point.version}"` } };
  });
  assert.throws(() => api.pointEvidenceSet(addInvalidVersion(pinned), ['BEFORE', 'MEASUREMENT']), /evidence_incomplete/);
  await api.sendFieldPointAction(f.owner, f.scope, point, 'assessments', originId => ({
    source: { originId, grantId:f.uuid(90) }, photos: api.pointEvidenceSet(pinned, ['BEFORE', 'MEASUREMENT']),
  }));
  await api.sendFieldPointAction(f.owner, f.scope, point, 'starts', () => ({ dependencyId: assessmentId }));
  await api.sendFieldPointAction(f.owner, f.scope, point, 'finishes', () => ({ dependencyId: startOriginId }));
  await api.sendFieldPointAction(f.owner, f.scope, point, 'submissions', () => ({
    assessmentId, startOriginId, finishOriginId, photos: api.pointEvidenceSet([...pinned, ...after], ['BEFORE', 'MEASUREMENT', 'AFTER']),
  }));
  assert.equal(f.calls.filter(call => call[0] === 'POST').length, 4);
  assert.equal(point.state, 'PENDING_REVIEW');

  function addInvalidVersion(evidence) {
    return evidence.map((photo, index) => index === 0 ? { ...photo, fileVersion: '"history-etag"' } : photo);
  }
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
const httpError = (status, data = {}) => Object.assign(Error(`HTTP ${status}`), { response: { status, data } });
const withEtag = data => ({ data, headers: { etag: `"${data.version}"` } });

test('MEASURE_ONLY accepts independent observations only, never a grant or a repair command', async () => {
  const f = fixture(), api = f.open();
  const crew = f.dependencies['./crewApi'];
  const parent = { ...(await crew.getFieldInspectionTaskDetailReal()).data, mode: 'MEASURE_ONLY', purpose: 'Verification' };
  crew.getFieldInspectionTaskDetailReal = async () => ({ data: parent });
  assert.equal(api.pointParentAllowed(parent, f.owner, f.scope), true);
  for (const change of [{ assignmentId: f.uuid(98) }, { assignedToUserId: f.uuid(77) }, { status: 'Closed' },
    { firstStartOriginId: null }, { fieldDiscoveryId: f.uuid(7) }, { repairContext: {} }, { purpose: 'Repair' }]) {
    assert.equal(api.pointParentAllowed({ ...parent, ...change }, f.owner, f.scope), false);
  }
  const point = f.point(f.uuid(6));
  await assert.rejects(api.sendFieldPointAction(f.owner, f.scope, point, 'source-submissions', () => ({ grantId: f.uuid(8) })), /parent_locked/);
  for (const [action, state] of [['assessments','RECORDED'], ['starts','ASSESSED'], ['finishes','IN_PROGRESS'],
    ['submissions','FINISHED'], ['incidents','IN_PROGRESS']]) {
    await assert.rejects(api.sendFieldPointAction(f.owner, f.scope, { ...point, state, sourceState:'PENDING_PM', latestAssessmentId:f.uuid(99) },
      action, () => ({ dependencyId:f.uuid(99) })), /parent_locked/);
  }
  assert.equal(f.calls.length, 0);
  f.setServer((method, url, body) => withEtag(f.point(method === 'GET' ? url.split('/').at(-1) : body.clientObservationId)));
  await api.recordFieldPoint(f.owner, f.scope, `"${f.version}"`);
  assert.deepEqual(f.calls.map(c => c[0]), ['POST', 'GET']);
});

test('R2 flow 3 records an assigned defect with the explicit policy contract', async () => {
  const f = fixture(), api = f.open();
  const scope = { ...f.scope, flowVersion: 3, subjectKind: 'ASSIGNED_DEFECT' };
  let created;
  f.setServer((method, url, body) => {
    if (method === 'POST') {
      assert.match(url, /\/repair-points$/);
      assert.equal(body.flowVersion, 3);
      assert.equal(body.subjectKind, 'ASSIGNED_DEFECT');
      created = { ...f.point(body.clientObservationId), flowVersion: 3, subjectKind: 'ASSIGNED_DEFECT' };
      return withEtag(created);
    }
    return withEtag(created);
  });
  const result = await api.recordFieldPoint(f.owner, scope, `"${f.version}"`);
  assert.equal(result.pointId, created.id);
  assert.deepEqual(f.calls.filter(call => call[0] === 'POST')[0][2], {
    clientObservationId: created.id, assignmentId: f.scope.assignmentId, flowVersion: 3, subjectKind: 'ASSIGNED_DEFECT',
  });
});

test('reassignment blocks exact replay and preserves pending record', async () => {
  const f = fixture(), api = f.open(), crew = f.dependencies['./crewApi'];
  const parent = (await crew.getFieldInspectionTaskDetailReal()).data;
  f.setServer(method => { throw method === 'GET' ? httpError(404) : Error('lost'); });
  await assert.rejects(api.recordFieldPoint(f.owner, f.scope, `"${f.version}"`), /lost/);
  crew.getFieldInspectionTaskDetailReal = async () => ({ data: { ...parent, assignmentId: f.uuid(80) } });
  await assert.rejects(api.recoverFieldPointCommand(f.owner, f.scope, 'record', true), /parent_locked/);
  assert.equal(await api.fieldPointPending(f.owner, f.scope, 'record'), true);
  assert.equal(f.calls.filter(call => call[0] === 'POST').length, 1);
});

test('START rechecks the grant attached to the current assessment', async () => {
  const f = fixture(), api = f.open();
  const point = { ...f.point(f.uuid(6)), state: 'ASSESSED', sourceState:'PENDING_PM', latestAssessmentId:f.uuid(99) };
  f.setServer((method, url) => {
    if (url.endsWith('/point-execution-grants')) return { data: [] };
    if (url.endsWith('/history')) return { data: { point, entries: [{ id:point.latestAssessmentId, kind:'ASSESSMENT',
      originId:f.uuid(93), actorId:f.owner.actor, payload:{source:{grantId:f.uuid(90)}}, photos:[], reasonCodes:[] }], nextAfterEntryId:null } };
    return withEtag(point);
  });
  await assert.rejects(api.sendFieldPointAction(f.owner, f.scope, point, 'starts', () => ({ dependencyId:point.latestAssessmentId })), /window_closed/);
  assert.equal(f.calls.some(call => call[0] === 'POST'), false);
});

test('incident requires an actual reason and includes start identity and photos', async () => {
  const f = fixture(), api = f.open();
  const point = { ...f.point(f.uuid(6)), state: 'IN_PROGRESS', executionTimeBasis:'ONLINE_SERVER_OBSERVED' };
  const send = reason => api.sendFieldPointAction(f.owner, f.scope, point, 'incidents', () => ({ startOriginId:f.uuid(9), reason, photos:[] }));
  for (const invalid of ['  ', 'x'.repeat(1001)]) await assert.rejects(send(invalid), /lineage_invalid/);
  const updated = { ...point, state:'INCIDENT_REVIEW' };
  f.setServer((method, url) => {
    if (method === 'POST') return withEtag({ point:updated, entryId:f.uuid(88), reasonCodes:[], version:f.version });
    if (!url.endsWith('/history')) return withEtag(updated);
    const payload = f.calls[0][2];
    return {data:{point:updated, entries:[{id:f.uuid(88), actorId:f.owner.actor, kind:'INCIDENT',
      originId:payload.originId, payload, photos:[], reasonCodes:[]}], nextAfterEntryId:null}};
  });
  await send('Thiết bị hỏng');
  assert.deepEqual(f.calls.map(c => c[0]), ['POST', 'GET', 'GET']);
  assert.equal(f.calls[0][2].reason, 'Thiết bị hỏng');
  assert.deepEqual(f.calls[0][2].photos, []);
});

test('a pending signed RECORD blocks online creation and retry even with a different point id', async () => {
  const f = fixture(), api = f.open();
  const record = { projectId: f.scope.projectId, phase:'PREPARED', proof: { ...f.scope,
    pointId:f.uuid(890), kind:'signed-point-v3-batch', descriptors:[{kind:'POINT_RECORD'}] } };
  let journal = [record];
  f.dependencies['./crewOfflineJournal'].openOfflineJournal = async () => ({ list: async () => journal });
  const create = () => api.recordFieldPoint(f.owner, f.scope, `"${f.version}"`);
  await assert.rejects(create(), /offline_point_command_retained/);
  assert.equal(f.calls.length, 0);
  journal = [];
  f.setServer(method => { throw method === 'POST' ? Error('lost') : httpError(404); });
  await assert.rejects(create(), /lost/);
  journal = [record];
  await assert.rejects(api.recoverFieldPointCommand(f.owner,f.scope,'record',true), /offline_point_command_retained/);
  assert.equal(f.calls.filter(call => call[0] === 'POST').length, 1);
  assert.equal(await api.fieldPointPending(f.owner,f.scope,'record'),true);
});

test('point signing requires the current snapshot and preserves the same-device signed start', async () => {
  const f = fixture(), task = { ...(await f.dependencies['./crewApi'].getFieldInspectionTaskDetailReal()).data, version:f.version };
  const point = f.point(f.uuid(90));
  const pin = {id:point.id, state:point.state, sourceVersion:point.sourceVersion, version:point.version, parentStartOriginId:task.firstStartOriginId};
  const authority = { ...f.scope, actorId:f.owner.actor, points:[pin] };
  const registrationId = f.uuid(61), snapshot = {id:f.uuid(62), taskId:task.id, taskVersion:task.version};
  const rows = [{projectId:f.scope.projectId, proof:{ kind:'snapshot', assignmentId:f.scope.assignmentId },
    phase:'RECONCILED', receipt:snapshot}, {projectId:f.scope.projectId, phase:'RECONCILED', proof:{ ...f.scope,
    kind:'signed-point-v3-batch', pointId:point.id, registrationId, snapshotId:f.uuid(63), descriptors:[{kind:'POINT_START',originId:f.uuid(82)}] }}];
  f.dependencies['./crewOfflineJournal'].openOfflineJournal = async () => ({ readSource:async () => ({ rows, assertCurrent:()=>{},
    body:()=>({prepareFieldPoints:true,taskId:task.id,deviceRegistrationId:registrationId}) }) });
  f.dependencies['./crewOfflineDevice'] = { inspectOfflineDevice:async()=>({deviceId:f.uuid(42)}),readLocalOfflineSources:async()=>({snapshots:[snapshot]}) };
  f.dependencies['./crewOfflineWorkflow'] = { validatePointSnapshot:()=>authority };
  const api = f.open('crewPointSigningContext');
  const read = () => api.readPointSigningContext(f.owner,f.scope,task,point.id);
  assert.deepEqual((await read()).signedStarts,[f.uuid(82)]);
  assert.equal(api.matchingPointPin(authority,point,task),pin);
  for (const change of [{sourceVersion:'changed'},{version:'changed'},{state:'FINISHED'},{crewId:f.uuid(41)}])
    assert.equal(api.matchingPointPin(authority,{ ...point,...change },task),undefined);
  rows[1].proof.registrationId = f.uuid(80);
  assert.deepEqual((await read()).signedStarts,[]);
  rows[1].proof.snapshotId = snapshot.id;
  assert.equal((await read()).expected,undefined);
  rows[1].phase = 'IN_FLIGHT';
  assert.equal((await read()).pending,true);
});

test('signed declarations omit local paths and reject mixed online upload or incomplete photos', () => {
  const f = fixture();
  f.dependencies['./crewOfflineDevice'] = {};
  f.dependencies['./crewOfflineWorkflow'] = {};
  const api = f.open('crewPointSigningContext');
  const photo = {id:f.uuid(7),uri:'file:///internal',purpose:'BEFORE',mediaType:'image/jpeg',size:21,checksum:'a'.repeat(64),
    coordinates:{longitude:105,latitude:11},capturedAt:'2026-12-20T11:00:00Z'};
  const build = (p,min=1) => api.signedPointCaptures([p],new Set(),['BEFORE'],min);
  assert.deepEqual(build(photo), [{captureOriginId:photo.id,purpose:photo.purpose,checksumSha256:photo.checksum,
    mediaType:photo.mediaType,sizeBytes:photo.size,capturedAt:photo.capturedAt,facts:photo.coordinates}]);
  assert.throws(()=>build({...photo,upload:{}}),/media_mismatch/);
  assert.throws(()=>build({...photo,verified:{}}),/media_mismatch/);
  assert.throws(()=>build(photo,3),/evidence_incomplete/);
});

async function cacheFixture() {
  const f = fixture();
  const task = { ...(await f.dependencies['./crewApi'].getFieldInspectionTaskDetailReal()).data, version:f.version };
  const point = f.point(f.uuid(72));
  const snapshot = { id:f.uuid(73), deviceRegistrationId:f.uuid(74), taskVersion:f.version, originalActorId:f.owner.actor, ...f.scope };
  const authority = { ...f.scope, actorId:f.owner.actor, snapshotId:snapshot.id, deviceRegistrationId:snapshot.deviceRegistrationId,
    points:[{id:point.id, state:point.state, version:point.version, sourceVersion:point.sourceVersion}] };
  const source = { ...point, version:point.sourceVersion, state:point.sourceState, parentAssignmentId:f.scope.assignmentId,
    reasonCodes:[], history:[{id:f.uuid(77),actorId:f.owner.actor,kind:'SUBMISSION',reasonCodes:[],payload:{description:'Ghi nhận',url:'must-not-persist'}}] };
  const context = { authority, expected:{registrationId:snapshot.deviceRegistrationId,snapshotId:snapshot.id} };
  f.dependencies['./crewOfflineDevice'] = {};
  f.dependencies['./crewOfflineWorkflow'] = {};
  f.dependencies['./crewPointSigningContext'] = { ...f.open('crewPointSigningContext'), readPointSigningContext:async()=>context };
  f.dependencies['./crewAssignmentAuthority'] = { crewAssignmentEndRevision:()=>0, hasCrewAssignmentEnded:async()=>false };
  f.dependencies['../offline/checksum'] = { generateChecksum:async value=>createHash('sha256').update(value).digest('hex') };
  f.setServer((method,url) => {
    assert.equal(method,'GET');
    assert.ok(url.includes(point.id));
    if (url.endsWith('/history')) return {data:{point,entries:[{id:f.uuid(85),actorId:f.owner.actor,originId:f.uuid(86),
      kind:'ASSESSMENT',photos:[],reasonCodes:[],payload:{source:{grantId:f.uuid(87),url:'must-not-persist'}}}],nextAfterEntryId:null}};
    return withEtag(url.includes('/field-observations/') ? source : point);
  });
  const cache = () => f.open('crewPointHistoryCache');
  const download = () => cache().downloadPointHistoryCache(f.owner,f.scope,task,snapshot);
  const read = (id,owner=f.owner) => cache().readPointHistoryCache(owner,f.scope,task,id);
  return {f,point,snapshot,authority,source,context,download,read,task};
}

test('cold restart reads only downloaded point history from this session and snapshot, with no HTTP calls', async () => {
  const {f,point,download,read,context,task} = await cacheFixture();
  assert.equal((await read()).points.length,0);
  assert.equal(await download(),1);
  assert.equal(f.calls.length,3);
  f.setServer(()=>assert.fail('unexpected HTTP'));
  assert.equal((await read()).points[0].id,point.id);
  assert.deepEqual((await read(point.id)).detail.entries[0].payload.source,{grantId:f.uuid(87)});
  assert.equal((await read(point.id)).detail.source.history[0].payload.description,'Ghi nhận');
  assert.ok(!JSON.stringify([...f.rows.values()]).includes('must-not-persist'));
  assert.equal((await read(point.id,{...f.owner,scope:'different-session'})).detail,undefined);
  await assert.rejects(read(f.uuid(81)),/snapshot_changed/);
  context.pending = true;
  await assert.rejects(read(point.id),/snapshot_changed/);
  context.pending = false;
  task.version = 'AAAAAAAAAAQ=';
  assert.equal((await read(point.id)).detail,undefined);
  assert.equal(f.calls.length,3);
});

test('download rejects mismatched source or point versions and never publishes a partial index', async () => {
  for (const key of ['sourceVersion','version']) {
    const {authority,download,read} = await cacheFixture();
    authority.points[0][key] = 'AAAAAAAAAAQ=';
    await assert.rejects(download(),/snapshot_changed/);
    assert.equal((await read()).points.length,0);
  }
  const {authority,f,download,read} = await cacheFixture();
  authority.points.push({...authority.points[0],id:f.uuid(96)});
  await assert.rejects(download());
  assert.equal((await read()).points.length,0);
});

test('changed assignment, damaged cached history and revoked session cannot authorize offline reads', async () => {
  const {f,point,download,read,task} = await cacheFixture();
  await download();
  const detail = [...f.rows.values()].find(row=>row.detail).detail;
  detail.source.history[0].payload.description = 'changed';
  await assert.rejects(read(point.id),/snapshot_changed/);
  task.assignmentId = f.uuid(81);
  await assert.rejects(read(point.id),/snapshot_changed/);
  f.endSession();
  await assert.rejects(read(point.id),/session_changed/);
});

test('a valid POST response followed by a denied readback retains the intent until reconciliation', async () => {
  const f = fixture(), api = f.open();
  let created;
  f.setServer((method, url, body) => {
    if (method === 'GET') throw httpError(403);
    created = f.point(body.clientObservationId);
    return withEtag(created);
  });
  await assert.rejects(api.recordFieldPoint(f.owner, f.scope, `"${f.version}"`));
  assert.equal(await api.fieldPointPending(f.owner, f.scope, 'record'), true);
  f.setServer(() => withEtag(created));
  await api.recoverFieldPointCommand(f.owner, f.scope, 'record');
  assert.deepEqual(f.calls.map(c => c[0]), ['POST', 'GET', 'GET']);
  assert.equal(await api.fieldPointPending(f.owner, f.scope, 'record'), false);
});
