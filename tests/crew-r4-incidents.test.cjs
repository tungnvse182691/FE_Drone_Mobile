const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const ts = require('typescript');

const id = (number) => `00000000-0000-0000-0000-${String(number).padStart(12, '0')}`;
const sha = (value) => createHash('sha256').update(value).digest('hex');
const set = [31, 32, 33].map(number => ({ fileId: id(number + 10), captureOriginId: id(number), fileVersion: 'local-only' }));
const bundle = {
  task: { projectId: id(1), taskId: id(2), assignmentId: id(3), crewId: id(4), revisionId: id(8), kind: 'FIELD' },
  deviceId: id(6), snapshotId: id(7), timeAnchorId: id(9), round: 2, verificationTargets: [{ pointId: id(12) }],
};
const identity = { actor: id(4), environment: 'test', role: 'REPAIR_CREW', scope: 'session-1', partition: 'crew/test' };
const entry = { clientResultId: id(10), localDefectId: id(11), verificationTargetId: id(12), kind: 'FAST_TRACK', code: 'POTHOLE', before: set };
const report = {
  operation: 'REPORT', entry,
  request: { assignmentId: id(3), deviceId: id(6), round: 2, batchId: id(13), clientResultId: id(10),
    reason: 'BEFORE_FILE_LOST', beforeCaptureOriginIds: set.map(photo => photo.captureOriginId) },
};
const batchRequest = {
  assignmentId: id(3), deviceId: id(6), snapshotId: id(7), revisionId: id(8), timeAnchorId: id(9), batchId: id(13), entries: [entry],
};
const incident = {
  incidentId: id(14), clientResultId: id(10), localDefectId: id(11), verificationTargetId: id(12),
  state: 'OPEN', code: 'POTHOLE', reason: 'BEFORE_FILE_LOST', beforeLockProven: true,
  rejectionCode: 'photo_set_incomplete', actions: [], version: 'incident-v1', conditionEvidence: [],
};
const verification = {
  ...incident, state: 'VERIFY_REQUIRED', version: 'incident-v2', verificationAttemptId: id(15),
  requestedAt: '2026-12-17T01:30:00.0000001Z', point: { latitude: 0, longitude: 0 }, actions: ['SUBMIT_VERIFICATION'],
};
const photos = [61, 62, 63].map(number => ({
  fileId: id(number), captureOriginId: id(number + 10), checksumSha256: sha(String(number)), fileVersion: 'local-m29',
}));
const submit = { operation: 'VERIFY', request: { assignmentId: id(3), deviceId: id(6), verificationAttemptId: id(15), photos } };
const acceptedVerification = {
  ...verification, state: 'REVIEW_REQUIRED', actions: [], version: 'incident-v3',
  conditionEvidence: photos.map((photo, index) => ({ fileId: photo.fileId, originId: id(80 + index) })),
};
const rejected = { clientResultId: id(10), status: 'REJECTED', code: 'photo_set_incomplete', recoveryAction: 'CHECK_BEFORE_SOURCE' };
const makeProgress = (incidents = []) => ({
  taskId: id(2), assignmentId: id(3), round: 2, submitted: false, receivedIds: [], pendingDefectIds: [],
  pendingVerificationTargetIds: [], requiredResultIds: [], history: [], version: 'task-v1', incidents,
  batches: [{ batchId: id(13), receipts: [rejected] }],
});

function setup(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec('CREATE TABLE local_draft (id TEXT PRIMARY KEY, kind TEXT, payload TEXT, created_at TEXT, updated_at TEXT)');
  const port = {
    getFirstAsync: async (sql, ...params) => sqlite.prepare(sql).get(...params),
    runAsync: async (sql, ...params) => sqlite.prepare(sql).run(...params),
  };
  const server = { progress: makeProgress(), post: async () => assert.fail('unexpected POST'), getFailure: null };
  let live = identity.scope;
  let key = 100;
  const rows = () => sqlite.prepare('SELECT payload FROM local_draft').all().map(({ payload }) => JSON.parse(payload));
  const calls = [];
  const apiClient = {
    async get(path, config) {
      calls.push({ method: 'GET', path, params: config.params });
      if (server.getFailure) throw server.getFailure;
      const progress = structuredClone(server.progress);
      if (config.params.batchId) progress.batches = progress.batches.filter(batch => batch.batchId === config.params.batchId);
      return { data: progress, headers: { etag: `"${progress.version}"` } };
    },
    async post(path, data, config) {
      const call = { method: 'POST', path, body: JSON.parse(JSON.stringify(data)), headers: config.headers };
      calls.push(call);
      return server.post(call);
    },
  };
  const awaitGuard = (current) => { if (live !== current.scope) throw Error('offline_session_changed'); };
  const imports = {
    './client': { apiClient },
    '../utils/uuid': { uuidv4: () => id(key++) },
    './crewTaskR4BundleStore': { openDefaultCrewR4SqlitePort: async () => port },
    './crewSafetyWorkflow': { crewReadGuard: awaitGuard },
  };
  const modules = new Map();
  function load(name) {
    if (name in imports) return imports[name];
    if (modules.has(name)) return modules.get(name);
    const filename = `src/api/${name.slice(2)}.ts`;
    const code = ts.transpile(readFileSync(filename, 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS });
    const exports = {};
    modules.set(name, exports);
    new Function('exports', 'require', code)(exports, load);
    return exports;
  }
  function run(intent, prepare = () => intent, current = identity, resource = bundle) {
    const { runCrewR4IncidentCommand } = load('./crewR4IncidentJournal');
    const selection = intent.operation === 'REPORT' ? { operation: 'REPORT', clientResultId: intent.request.clientResultId }
      : { operation: 'VERIFY', incidentId: id(14), verificationAttemptId: intent.request.verificationAttemptId };
    return runCrewR4IncidentCommand({ identity: current, bundle: resource, assertCurrent: () => awaitGuard(current), selection, prepare });
  }
  return { calls, load, run, rows, server, switchSession: (session) => { live = session; } };
}

test('BE canonical BEFORE lock claim matches the pinned cross-platform SHA-256 vector', (t) => {
  const { canonicalCrewR4BeforeLock } = setup(t).load('./crewR4Incidents');
  const scope = { ...bundle.task, deviceRegistrationId: id(5), deviceId: bundle.deviceId, snapshotId: bundle.snapshotId,
    timeAnchorId: bundle.timeAnchorId, round: 2, clientResultId: id(10), localDefectId: id(11) };
  const captures = [3, 2, 1].map(i => ({ originId: id(20 + i), captureOriginId: id(30 + i), signedPayloadSha256: String(i).repeat(64) }));
  const claim = canonicalCrewR4BeforeLock(scope, '2026-12-17T08:30:00+07:00', captures);
  assert.equal(sha(claim), 'c168b774fed02608ae85553fc667d3e7cd0ec71f8e1e34a3db592da30097140f');
  assert.equal(claim, canonicalCrewR4BeforeLock(scope, '2026-12-17T01:30:00Z', captures.toReversed()));
  assert.throws(() => canonicalCrewR4BeforeLock(scope, '2026-12-17T01:30:00Z', [captures[0], captures[1], captures[1]]), /incident_lock_invalid/);
});

test('only exactly scoped PM11 rejection enables the report candidate and legacy M08 keeps it closed', (t) => {
  const { findCrewR4IncidentCandidate } = setup(t).load('./crewR4Incidents');
  const submission = { attempts: [{ request: batchRequest }], receipts: [rejected] };
  const input = { bundle, submission, progress: makeProgress(), lockedBeforeCaptureIds: report.request.beforeCaptureOriginIds,
    repairCompletedAt: '2026-12-17T01:30:00Z' };
  assert.deepEqual(findCrewR4IncidentCandidate(input), { batchId: id(13), entry });
  for (const change of [
    { repairCompletedAt: null }, { lockedBeforeCaptureIds: [id(31), id(31), id(33)] },
    { progress: makeProgress([incident]) }, { progress: { ...input.progress, incidents: undefined } },
    { progress: { ...input.progress, round: 1 } }, { progress: { ...input.progress, assignmentId: id(20) } },
    { progress: { ...input.progress, batches: [{ batchId: id(20), receipts: [rejected] }] } },
    { progress: { ...input.progress, batches: [{ batchId: id(13), receipts: [{ ...rejected, recoveryAction: 'REBUILD' }] }] } },
    { progress: { ...input.progress, batches: [...input.progress.batches,
      { batchId: id(20), receipts: [{ ...rejected, status: 'ACCEPTED' }] }] } },
    { submission: { ...submission, attempts: [{ request: { ...batchRequest, timeAnchorId: id(20) } }] } },
    { submission: { ...submission, receipts: [{ ...rejected, status: 'ACCEPTED' }] } },
  ]) assert.equal(findCrewR4IncidentCandidate({ ...input, ...change }), null);
});

test('a concluded local defect resolves only its original entry and respects M08 completion IDs', (t) => {
  const { crewR4IncidentResolvesEntry, readCrewR4ReportedIncident } = setup(t).load('./crewR4Incidents');
  const concluded = { ...incident, state: 'CONCLUDED', defectId: id(16) };
  const progress = { ...makeProgress([concluded]), receivedIds: [incident.incidentId] };
  assert.equal(crewR4IncidentResolvesEntry(progress, entry, 'FIELD'), true);
  assert.deepEqual(readCrewR4ReportedIncident(progress, report.request, entry), concluded);
  assert.equal(crewR4IncidentResolvesEntry({ ...progress, receivedIds: [] }, entry, 'FIELD'), false);
  assert.equal(crewR4IncidentResolvesEntry({ ...progress, receivedIds: [] }, entry, 'NORMAL'), true);
  for (const unrelated of [
    { ...entry, clientResultId: id(90) }, { ...entry, localDefectId: id(90) }, { ...entry, code: 'CRACK' },
    { ...entry, verificationTargetId: id(90) }, { ...entry, defectId: id(90) }, { ...entry, kind: 'OBSERVATION' },
  ]) assert.equal(crewR4IncidentResolvesEntry(progress, unrelated, 'FIELD'), false);
  assert.equal(readCrewR4ReportedIncident(makeProgress([{ ...concluded, state: 'OPEN' }]), report.request, entry), null);
  assert.equal(crewR4IncidentResolvesEntry(makeProgress([{ ...incident, state: 'RECOVERED' }]), entry, 'NORMAL'), false);
  assert.equal(crewR4IncidentResolvesEntry(makeProgress([concluded, concluded]), entry, 'NORMAL'), false);
});

test('verification draft detects only the durable intent for its scoped attempt', async (t) => {
  const { load, run, server, switchSession, calls } = setup(t);
  const { hasCrewR4IncidentCommand } = load('./crewR4IncidentJournal');
  const selection = { operation: 'VERIFY', incidentId: incident.incidentId, verificationAttemptId: verification.verificationAttemptId };
  assert.equal(await hasCrewR4IncidentCommand(identity, bundle, selection), false);
  assert.equal(calls.length, 0);
  server.progress = makeProgress([verification]);
  server.post = async () => { throw Error('response unavailable'); };
  await assert.rejects(run(submit), /response unavailable/);
  const before = calls.length;
  assert.equal(await hasCrewR4IncidentCommand(identity, bundle, selection), true);
  assert.equal(await hasCrewR4IncidentCommand(identity, bundle, { ...selection, verificationAttemptId: id(90) }), false);
  assert.equal(await hasCrewR4IncidentCommand(identity, { ...bundle, round: 3 }, selection), false);
  assert.equal(calls.length, before);
  switchSession('session-2');
  await assert.rejects(hasCrewR4IncidentCommand(identity, bundle, selection), /offline_session_changed/);
});

test('CURRENT_CONDITION requires active authority, post-request time, and both GPS limits', async (t) => {
  const { crewR4CurrentConditionError } = setup(t).load('./crewR4Incidents');
  const now = Date.parse('2026-12-17T02:30:00Z');
  const exact = { latitude: 0, longitude: 60 / 111195.0802335329, accuracyMeters: 60, capturedAt: '2026-12-17T01:30:00.0000001Z' };
  assert.equal(crewR4CurrentConditionError(verification, exact, now), null);
  assert.equal(crewR4CurrentConditionError({ ...verification, actions: [] }, exact, now), 'incident_state_conflict');
  assert.equal(crewR4CurrentConditionError(verification, { ...exact, capturedAt: '2026-12-17T01:30:00Z' }, now), 'crew_capture_time_invalid');
  assert.equal(crewR4CurrentConditionError(verification, { ...exact, capturedAt: '2026-12-17T02:30:00.0000001Z' }, now), 'crew_capture_time_invalid');
  assert.equal(crewR4CurrentConditionError(verification, { ...exact, longitude: 60.001 / 111195.0802335329 }, now), 'gps_invalid');
  assert.equal(crewR4CurrentConditionError(verification, { ...exact, accuracyMeters: 60.001 }, now), 'gps_invalid');
});

test('offline v3 canonical descriptors accept CURRENT_CONDITION only with valid GPS', async (t) => {
  const { describeOfflineOperation, crewCaptureCoreHash } = setup(t).load('./crewOfflineProtocol');
  const operation = {
    schemaVersion: 3, kind: 'CREW_TASK_CAPTURE', originId: id(81), effectId: id(81), originalActorId: id(4),
    sourceDeviceId: id(6), snapshotId: id(7), taskId: id(2), assignmentId: id(3), taskVersion: 'AQAAAAAAAAA=', dependencies: [],
    crewCapture: { revisionId: id(8), timeAnchorId: id(9), round: 2, clientResultId: id(15), captureOriginId: id(82),
      purpose: 'CURRENT_CONDITION', capturedAt: '2026-12-17T01:31:00Z', latitude: 10, longitude: 106, accuracyMeters: 60,
      mediaType: 'image/png', sizeBytes: 1024, checksumSha256: 'a'.repeat(64) },
  };
  const digest = async value => sha(value);
  operation.corePayloadHash = await crewCaptureCoreHash(operation, digest);
  assert.equal((await describeOfflineOperation(operation, digest)).kind, 'CREW_TASK_CAPTURE');
  operation.crewCapture.accuracyMeters = null;
  operation.corePayloadHash = await crewCaptureCoreHash(operation, digest);
  await assert.rejects(describeOfflineOperation(operation, digest), /offline_protocol_invalid_or_unproved/);
});

test('report writes exact durable intent before POST and replays after scoped M08 with the same task version and key', async (t) => {
  const h = setup(t);
  let dispatches = 0;
  h.server.post = async call => {
    ++dispatches;
    const [saved] = h.rows();
    assert.deepEqual(saved.command.request, report.request);
    assert.equal(saved.command.originalSession, identity.scope);
    assert.equal(call.headers['Idempotency-Key'], saved.command.idempotencyKey);
    if (dispatches === 1) throw Object.assign(Error('Network Error'), { code: 'ERR_NETWORK' });
    h.server.progress.incidents = [incident];
    return { data: incident, headers: {} };
  };
  await assert.rejects(h.run(report), /Network Error/);
  assert.deepEqual((await h.run(report, () => assert.fail('durable intent must bypass preparation'))).incident, incident);
  const posts = h.calls.filter(call => call.method === 'POST');
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[0], posts[1]);
  assert.equal(posts[0].path, `/projects/${id(1)}/crew-tasks/${id(2)}/incidents`);
  assert.equal(posts[0].headers['If-Match'], '"task-v1"');
  assert.ok(h.calls.some(call => call.params?.batchId === id(13) && call.params.assignmentId === id(3) && call.params.round === 2));
});

test('lost committed response is read back without reposting and is isolated across actors and sessions', async (t) => {
  const h = setup(t);
  h.server.post = async () => {
    h.server.progress.incidents = [incident];
    h.server.getFailure = Error('Network Error');
    h.switchSession('session-2');
    throw Error('Network Error');
  };
  await assert.rejects(h.run(report), /offline_session_changed/);
  assert.equal(h.rows().length, 1);
  h.server.getFailure = null;
  const session = { ...identity, scope: 'session-2' };
  await assert.rejects(h.run(report, undefined, { ...session, actor: id(90) }), /assignment_revoked/);
  assert.deepEqual((await h.run(report, () => assert.fail('existing intent needs no media'), session)).incident, incident);
  assert.equal(h.calls.filter(call => call.method === 'POST').length, 1);
});

test('report verifies the rejected batch and retains M08 receipts for other rows', async (t) => {
  const h = setup(t);
  const unrelated = { batchId: id(20), receipts: [{ clientResultId: id(21), status: 'ACCEPTED' }] };
  h.server.progress.batches.push(unrelated);
  h.server.post = async () => {
    h.server.progress.incidents = [incident];
    return { data: incident, headers: {} };
  };
  const { progress } = await h.run(report);
  assert.ok(h.calls.slice(h.calls.findIndex(call => call.method === 'POST') + 1)
    .some(call => call.params?.batchId === report.request.batchId));
  assert.deepEqual(progress.batches, [...makeProgress().batches, unrelated]);
});

test('a report candidate accepted in another M08 batch cannot create or replay an incident POST', async (t) => {
  const h = setup(t);
  h.server.post = async () => { throw Error('Network Error'); };
  await assert.rejects(h.run(report), /Network Error/);
  h.server.progress.batches.push({ batchId: id(20), receipts: [{ ...rejected, status: 'ACCEPTED' }] });
  await assert.rejects(h.run(report), /incident_source_unavailable/);
  assert.equal(h.calls.filter(call => call.method === 'POST').length, 1);
});

test('verification uses the incident version and only acknowledges the same attempt and verified files', async (t) => {
  const h = setup(t);
  h.server.progress = makeProgress([verification]);
  h.server.post = async call => {
    assert.equal(call.headers['If-Match'], '"incident-v2"');
    assert.equal(call.path, `/projects/${id(1)}/crew-tasks/${id(2)}/incidents/${id(14)}/submit-verification`);
    assert.deepEqual(call.body.photos, photos.map(({ fileId, captureOriginId }) => ({ fileId, captureOriginId })));
    h.server.progress.incidents = [{ ...acceptedVerification, conditionEvidence: [{ fileId: id(90) }] }];
    return { data: acceptedVerification, headers: {} };
  };
  await assert.rejects(h.run(submit), /crew_incident_result_pending/);
  h.server.progress.incidents = [{ ...verification, verificationAttemptId: id(16), version: 'incident-v4' }];
  await assert.rejects(h.run(submit), /incident_state_conflict/);
  h.server.progress.incidents = [acceptedVerification];
  assert.deepEqual((await h.run(submit)).incident, acceptedVerification);
  assert.equal(h.calls.filter(call => call.method === 'POST').length, 1);
});

test('explicit task precondition rejection allows a new command and preserves the earlier immutable intent', async (t) => {
  const h = setup(t);
  h.server.post = async () => {
    h.server.progress.version = 'task-v2';
    throw { response: { status: 412, data: { code: 'concurrency_conflict' } } };
  };
  await assert.rejects(h.run(report), (error) => error.response.status === 412);
  const prior = h.rows()[0].command;
  h.server.post = async call => {
    assert.equal(call.headers['If-Match'], '"task-v2"');
    assert.notEqual(call.headers['Idempotency-Key'], prior.idempotencyKey);
    assert.deepEqual(h.rows()[0].staleCommands, [prior]);
    h.server.progress.incidents = [incident];
    return { data: incident, headers: {} };
  };
  await h.run(report);
});

test('M09 stops on open incidents and accepts the concluded incident ID from M08', async (t) => {
  const h = setup(t);
  const { finishCrewWorkR4 } = h.load('./crewR4SubmissionJournal');
  h.server.progress = makeProgress([incident]);
  const args = { bundle, drafts: [], assertCurrent() {}, journal: { read: async () => null, save: async () => {} } };
  await assert.rejects(finishCrewWorkR4(args), /crew_incident_open/);
  assert.equal(h.calls.filter(call => call.method === 'POST').length, 0);
  h.server.progress.incidents = [{ ...incident, state: 'CONCLUDED' }];
  h.server.progress.receivedIds = [incident.incidentId];
  h.server.post = async call => {
    assert.deepEqual(call.body.resultIds, [incident.incidentId]);
    return { data: { taskId: id(2), state: 'COMPLETED' }, headers: {} };
  };
  assert.equal((await finishCrewWorkR4(args)).completion.data.state, 'COMPLETED');
});

test('M10 holds an unknown or open incident and submits only required NORMAL results after conclusion', async (t) => {
  const h = setup(t);
  const { finishCrewWorkR4 } = h.load('./crewR4SubmissionJournal');
  const resultId = id(90);
  h.server.progress = {
    ...makeProgress([{ ...incident, state: 'UNKNOWN_STATE' }]), receivedIds: [resultId], requiredResultIds: [resultId],
  };
  const normal = { ...bundle, task: { ...bundle.task, kind: 'NORMAL' } };
  const args = { bundle: normal, drafts: [], assertCurrent() {}, journal: { read: async () => null, save: async () => {} } };
  await assert.rejects(finishCrewWorkR4(args), /crew_incident_open/);
  h.server.progress.incidents = [verification];
  await assert.rejects(finishCrewWorkR4(args), /crew_incident_open/);
  assert.equal(h.calls.filter(call => call.method === 'POST').length, 0);
  h.server.progress.incidents = [{ ...incident, state: 'CONCLUDED' }];
  h.server.post = async call => {
    assert.deepEqual(call.body.resultIds, [resultId]);
    assert.equal(call.body.round, normal.round);
    return { data: { taskId: id(2), state: 'SUBMITTED' }, headers: {} };
  };
  assert.equal((await finishCrewWorkR4(args)).completion.data.state, 'SUBMITTED');
});
