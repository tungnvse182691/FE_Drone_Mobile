const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const ts = require('typescript');
const { readFileSync } = require('node:fs');
function load(name, deps = {}) {
  const js = ts.transpileModule(readFileSync(`src/api/${name}.ts`, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const output = {};
  new Function('exports', 'require', js)(output, key => deps[key] ?? {});
  return output;
}
const id = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const version = 'AAAAAAAAB9E=', now = '2026-12-20T00:00:00Z', later = '2026-12-20T02:00:00Z';
const sha = async text => createHash('sha256').update(text).digest('hex');
const crew = load('crewApi', { axios: require('axios') }), protocol = load('crewOfflineProtocol');
function setup() {
  const calls = [], identity = { actor: id(1), role: 'REPAIR_CREW', scope: 'test', environment: 'qa', partition: 'crew' };
  const taskId = id(2), assignmentId = id(3), projectId = id(4), deviceRegistrationId = id(5);
  const auth = { schemaVersion: 3, projectId, snapshotId: id(6), taskId, assignmentId, actorId: identity.actor,
    deviceRegistrationId, issuedAt: now, executionTimeProvenance: 'UNCERTAIN', executionPermission: 'REQUIRES_PINNED_GRANT_AND_ORIGINAL_WINDOW',
    points: [], grants: [{ grant: { id: id(10), policyRevisionId: id(11), parentAssignmentId: assignmentId, crewId: id(1),
      segmentId: id(12), version, startsAt: now, endsAt: later, revokedAt: null, checklistVersion: 'v1', defectTypeCode: 'EDGE_BRK',
      measurements: [], stopConditions: [] }, parentStartOriginId: id(13), originalWindowStartedAt: now, windowExpiresAt: later, reasonCode: null }] };
  const snapshot = { id: auth.snapshotId, taskId, assignmentId, originalActorId: identity.actor, deviceRegistrationId,
    taskVersion: version, assignmentHash: 'a'.repeat(64), contentHash: 'b'.repeat(64), downloadedAt: now,
    snapshot: { id: taskId, assignmentId, projectId, status: 'InProgress', originalActorId: identity.actor, fieldPointAuthority: auth } };
  const source = { identity, projectId, registrationId: deviceRegistrationId, deviceId: id(7), sourceBatchId: id(9), snapshot };
  const safety = { crewReadGuard: i => { if (i.scope !== identity.scope) throw Error('session_changed'); } };
  const apiClient = { get: async path => { calls.push(path); return { data: apiClient.answer(path) }; } };
  const deps = { './crewApi': crew, './crewSafetyWorkflow': safety, './client': { apiClient }, './crewOfflineProtocol': protocol };
  const workflow = load('crewOfflineWorkflow', deps);
  deps['./crewOfflineWorkflow'] = workflow;
  const api = load('crewOfflinePoints', deps);
  return { auth, source, calls, deps, apiClient, run: intents => api.buildPointManifest(source, intents, sha) };
}
function chain() {
  const pointId = id(8), capture = { captureOriginId: id(20), mediaType: 'image/jpeg', checksumSha256: 'd'.repeat(64), purpose: 'BEFORE', sizeBytes: 53, capturedAt: now };
  const source = { originId: id(14), evidence: [], grantId: id(10), checklistVersion: 'v1', defectTypeCode: 'EDGE_BRK', observedAt: now, description: 'Mép tấm' };
  return [
    { pointId, action: 'record', body: { clientObservationId: pointId, assignmentId: id(3) }, captures: [] },
    { pointId, action: 'source', body: source, captures: [capture] },
    { pointId, action: 'assess', body: { originId: id(15), source: { ...source, originId: id(15) }, photos: [] }, captures: [{ ...capture }] },
    { pointId, action: 'start', body: { originId: id(16), dependencyId: id(15) }, occurredAt: now, captures: [] },
    { pointId, action: 'finish', body: { originId: id(17), dependencyId: id(16) }, occurredAt: '2026-12-20T01:00:00.100Z', captures: [] },
    { pointId, action: 'submit', body: { originId: id(18), assessmentId: id(15), startOriginId: id(16), finishOriginId: id(17), photos: [] }, captures: [] },
  ];
}
test('POINT V3 uses System.Text.Json Web record hash, typed UTC and immutable envelope bytes', async () => {
  const h = setup(), intents = chain(), pending = h.run(intents);
  intents[1].body.description = 'edited';
  const result = await pending;
  assert.equal(result.descriptors[0].corePayloadHash, '9ad79425dbca21124bc9a08de04612c69c8c2b3ff8ec0b4ccd0e60422fdd1b19');
  assert.throws(() => result.operations.pop());
  assert.equal(result.descriptors.every(x => x.pointResourceId === id(8) && x.repairResourceId === null), true);
  const ops = JSON.parse(result.attach('dummy')).operations;
  assert.equal(ops[1].point.body.description, 'Mép tấm');
  assert.deepEqual(ops[4].dependencies, [id(16)]);
  assert.equal(ops[4].point.occurredAt, '2026-12-20T01:00:00.1+00:00');
  assert.equal(ops[4].claimedFinishedAt, null);
  const incident = [...chain().slice(0, 4), { pointId: id(8), action: 'incident', body: { originId: id(19), startOriginId: id(16), reason: 'unsafe', photos: [] }, captures: [] }];
  assert.equal((await h.run(incident)).descriptors.at(-1).kind, 'POINT_INCIDENT');
});
test('POINT V3 denies foreign, ambiguous or revoked authority and needs a pin for existing points', async () => {
  for (const change of [h => h.auth.actorId = id(99), h => h.auth.deviceRegistrationId = id(99), h => h.auth.snapshotId = id(99),
    h => h.source.identity.role = 'REPORTER', h => h.source.snapshot.snapshot.fastTrackOfflineAuthority = {},
    h => h.auth.grants[0].grant.revokedAt = now, h => h.auth.grants.push(h.auth.grants[0])]) {
    const h = setup(); change(h); await assert.rejects(h.run(chain()), /authority/);
  }
  const h = setup(); await assert.rejects(h.run(chain().slice(1)), /protocol/);
  h.auth.points.push({ id: id(8), version, sourceVersion: version, state: 'RECORDED' });
  await h.run(chain().slice(1)); await assert.rejects(h.run(chain()), /protocol/);
});
test('POINT V3 refuses changed captures, foreign origins, legacy fields and invalid execution dependencies', async () => {
  for (const change of [x => x[0].body.originId = id(8), x => x[1].captures[0].purpose = 'AFTER', x => x[1].captures[0].sizeBytes++,
    x => x[2].body.source.originId = id(99), x => x[2].body.source.grantId = id(21), x => x[2].body.photos.push({}),
    x => x[2].body.source.scope = { Foo: 1, foo: 2 }, x => x[3].occurredAt = later, x => x[3].occurredAt = '2026-12-20T01:00:00+01:00',
    x => x[4].body.dependencyId = id(14), x => x[5].body.finishOriginId = id(99), x => x[5].pointId = id(99), x => delete x[1].captures[0]]) {
    const intents = chain(); change(intents); await assert.rejects(setup().run(intents), /protocol/);
  }
});
function receipt(ops) {
  return { batchId: id(30), localQueueInstruction: 'KEEP_UNACKNOWLEDGED_OR_CONFLICTED_ITEMS', items: ops.map((op, i) => ({
    originId: op.originId, kind: op.kind, effectId: op.originId, canonicalOriginId: op.originId, state: 'COMMITTED', code: null,
    serverReceivedAt: later, durableAcknowledgment: true, outcome: { point: { id: id(8), flowVersion: 2, parentTaskId: id(2),
      projectId: id(4), crewId: id(1), assignmentId: id(3), version, sourceVersion: version } },
    admission: { id: id(40 + i), projectId: id(4), batchId: id(30), sourceBatchId: id(9), sourceDeviceRegistrationId: id(5),
      originId: op.originId, taskId: id(2), assignmentId: id(3), snapshotId: id(6), originalActorId: id(1), currentImporterId: id(1),
      grantId: null, status: 'COMMITTED', captures: op.point.captures.map(c => ({ ...c, declaredSizeBytes: c.sizeBytes, fileId: id(51), uploadId: id(52), uploadStatus: 'VERIFIED' })) },
  })) };
}
test('POINT readback retains POST canonical ID and verifies direct batch + every origin, including captures', async () => {
  const h = setup(), result = await h.run(chain().slice(0, 2));
  const post = receipt(result.operations.map(JSON.parse));
  const get = structuredClone(post); get.items.forEach(x => x.canonicalOriginId = null);
  h.apiClient.answer = path => path.includes('/batches/') ? get : get.items.find(x => path.endsWith(x.originId));
  const proof = await result.readback(post);
  assert.deepEqual(proof.map(x => x.canonicalOriginId), [id(8), id(14)]);
  assert.equal(h.calls.length, 3);
  for (const change of [x => x.canonicalOriginId = id(99), x => x.effectId = id(99), x => x.durableAcknowledgment = false,
    x => x.admission.currentImporterId = id(99), x => x.admission.sourceBatchId = id(99), x => x.admission.grantId = id(99),
    x => x.admission.captures[0].uploadStatus = 'FAILED', x => x.admission.captures[0].fileId = id(99), x => x.outcome.point.sourceVersion = 'invalid']) {
    const forged = structuredClone(get.items[1]); change(forged);
    h.apiClient.answer = path => path.includes('/batches/') ? get : path.endsWith(id(8)) ? get.items[0] : forged;
    await assert.rejects(result.readback(post), /protocol/);
  }
  await assert.rejects(result.readback(get), /protocol/);
  h.apiClient.answer = () => { h.source.identity.scope = 'other'; return get; };
  await assert.rejects(result.readback(post), /session_changed/);
});
test('POINT download switches mode only after the previous task snapshot is reconciled', async () => {
  const h = setup(), { identity, projectId, snapshot, registrationId } = h.source;
  const registration = { identity, projectId, phase: 'RECONCILED', proof: { kind: 'enrollment' }, receipt: { id: registrationId } };
  const old = { identity, projectId, id: id(50), proof: { kind: 'snapshot' }, phase: 'UNKNOWN_OUTCOME',
    body: JSON.stringify({ taskId: snapshot.taskId, deviceRegistrationId: registrationId }) };
  let count = 0;
  const rows = [registration, old];
  const detail = { id: snapshot.taskId, projectId, assignmentId: snapshot.assignmentId, assignedToUserId: identity.actor,
    version, mode: 'NORMAL', status: 'InProgress', firstStartOriginId: id(13) };
  const saved = [];
  const api = load('crewOfflinePreparation', { ...h.deps,
    './crewApi': { ...crew, getFieldInspectionTaskDetailReal: async () => ({data:detail,etag:`"${detail.version}"`}) },
    './crewPointHistoryCache': { downloadPointHistoryCache: async (owner,scope,data,current) => {
      assert.equal(owner,identity); assert.equal(scope.assignmentId,snapshot.assignmentId);
      assert.equal(data,detail); assert.equal(current,snapshot); saved.push('history');
    } },
    './crewOfflineEditorSource': { retainCrewPointTaskSource: async (owner,task,current) => {
      assert.equal(owner,identity); assert.equal(task.detail,detail); assert.equal(current,snapshot.id); saved.push('point');
    } },
    './crewOfflineJournal': { openOfflineJournal: async () => ({ list: async () => rows }), sameOfflinePartition: () => true },
    './crewOfflineWorkflow': { ...h.deps['./crewOfflineWorkflow'], requireOfflineNativeAcceptance: () => {} },
    './crewOfflineDevice': { prepareDeviceSnapshot: async (...args) => {
      count++; assert.deepEqual(args.slice(4), [old.id, true]);
      return { ...old, phase: 'RECONCILED', body: JSON.stringify({ prepareFieldPoints: true }), receipt: snapshot };
    } },
  });
  const run = () => api.downloadCrewOfflineTaskDetailed(identity, projectId, snapshot.taskId, false, 'field-points');
  await assert.rejects(run(), /reconciliation_required/); assert.equal(count, 0);
  old.phase = 'RECONCILED'; assert.deepEqual(await run(), { snapshot, editorReady: false }); assert.equal(count, 1);
  assert.deepEqual(saved,['history','point']);
  detail.version='AAAAAAAAB9I=';
  await assert.rejects(run(), /offline_point_source_mismatch/);
  assert.deepEqual(saved,['history','point']);
  rows.push({projectId,identity,phase:'RECEIVED',proof:{kind:'signed-point-v3-batch', taskId:snapshot.taskId}});
  await assert.rejects(api.downloadCrewOfflineTask(identity, projectId, snapshot.taskId), /pending_batch/);
  await assert.rejects(api.downloadCrewOfflineTaskDetailed(identity, projectId, snapshot.taskId, true, 'field-points'), /pending_batch/);
  assert.equal(count,2);
});
test('POINT device snapshot must match authenticated GET and never mix Fast Track authority', async () => {
  const h = setup(), { identity, projectId, registrationId, snapshot } = h.source;
  let transitions = 0;
  const device = load('crewOfflineDevice', { ...h.deps, './crewOfflineJournal': {
    openOfflineJournal: async () => ({ transition: async (_, phase) => { transitions++; return phase; } }),
  } });
  const row = { identity, projectId, phase: 'RECEIVED', path: `/projects/${projectId}/offline/snapshots`,
    body: JSON.stringify({ taskId: snapshot.taskId, deviceRegistrationId: registrationId, prepareFieldPoints: true }),
    proof: { kind: 'snapshot', assignmentId: snapshot.assignmentId, taskVersion: version }, receipt: snapshot };
  h.apiClient.answer = () => ({ ...snapshot, contentHash: 'c'.repeat(64) });
  await assert.rejects(device.reconcileDeviceIntent(row), /readback_mismatch/);
  h.apiClient.answer = () => ({ ...snapshot, snapshot: { ...snapshot.snapshot, fastTrackOfflineAuthority: {} } });
  await assert.rejects(device.reconcileDeviceIntent(row), /authority_invalid/);
  assert.equal(transitions, 0);
  h.apiClient.answer = () => snapshot;
  assert.equal(await device.reconcileDeviceIntent(row), 'RECONCILED'); assert.equal(transitions, 1);
});

// Exercise the real journal decoder, CAS, manifest, admission, transport and per-origin readback.
// SQLite, network and the native key provider are deterministic test doubles.
async function syncFixture() {
  const h = setup(), { source, deps, apiClient } = h, { identity, snapshot, projectId, registrationId } = source;
  identity.environment = 'https://fixture.invalid';
  const state = { signed: 0, online: [], photos: [], posts: [], rows: new Map(), current: true };
  const db = {
    withExclusiveTransactionAsync: async run => run(db),
    getAllAsync: async (_, kind) => kind === 'crew_field_point_online_command' ? state.online :
      [...state.rows].map(([id,payload]) => ({id,payload})),
    getFirstAsync: async (_, id) => state.rows.has(id) ? {payload:state.rows.get(id)} : null,
    runAsync: async (sql, a, b, c, _, old) => {
      if (sql.startsWith('INSERT')) state.rows.set(a,c);
      else {
        if (state.rows.get(c) !== old) return { changes: 0 };
        state.rows.set(c,a);
      }
      return { changes: 1 };
    },
  };
  let counter = 80;
  const keys = { signingPublicKey: 'sign', encryptionPublicKey: 'enc' };
  const signature = Buffer.alloc(64, 11).toString('base64');
  const native = { installationId: async () => source.deviceId, capability: async () => ({ available: !state.blocked, apiLevel: 31,
    securityProfile: 'HARDWARE_PROTECTED', keysetStatus: 'READY', existingKeysUsable: true, signingUsable: true,
    storageUsable: true, agreementUsable: true, securityLevel: { signing: 'STRONGBOX', agreement: 'STRONGBOX' } }),
    publicKeys: async () => keys, signManifest: async (_, manifest) => { state.signed++; state.manifest = manifest; return signature; },
    verifyManifest: async (key, manifest, sig) => key === keys.signingPublicKey && manifest === state.manifest && sig === signature };
  Object.assign(deps, {
    '../utils/uuid': { uuidv4: () => counter === 80 ? (counter++, source.sourceBatchId) : id(counter++) },
    '../offline/checksum': { generateChecksum: sha }, '../offline/database': { openDatabase: () => db, initDatabase: async () => {} },
    '../offline/upload-queue': { currentQueueIdentity: () => state.current ? identity : null,
      sameQueueIdentity: (a,b=identity) => !!b && a.scope === b.scope && a.actor === b.actor },
    './crewApi': { ...crew, getFieldInspectionTaskDetailReal: async () => ({data:{ assignmentId: snapshot.assignmentId,
      assignedToUserId: identity.actor, status: 'InProgress' }}), validateCrewTaskDetail: () => {} },
    './crewAssignmentAuthority': { crewAssignmentEndRevision: () => 0, hasCrewAssignmentEnded: async () => !!state.ended },
    '../../modules/roadguard-offline-crypto': { offlineNative: native, offlineQaNativeFor: () => undefined },
    './crewFieldPointPhotos': { readFieldPointCaptures: async () => state.photos },
    './crewMediaVault': { readCrewPhotoBytes: async () => state.bytes },
    './uploads': { MAX_PHOTO_BYTES: 1024, sha256HexOfBytes: sha,
      planUploadParts: size => [{partNumber:1,start:0,end:size}] },
    './uploadPartUrlRenewal': load('uploadPartUrlRenewal'), './crewOfflineCrypto': load('crewOfflineCrypto'),
  });
  for (const file of ['crewOfflineJournal','crewOfflineWorkflow','crewOfflinePoints','crewOfflineAdmission','crewOfflinePointMedia'])
    deps['./'+file] = load(file, deps);
  const journal = await deps['./crewOfflineJournal'].openOfflineJournal(identity);
  const workflow = deps['./crewOfflineWorkflow'];
  deps['./crewOfflineDevice'] = { ...workflow, readLocalOfflineSources: async () => ({ device: keys, snapshots: [snapshot] }) };
  const api = load('crewOfflinePointSync', deps);
  const scope = { projectId, taskId:snapshot.taskId, assignmentId:snapshot.assignmentId, snapshotId:snapshot.id, registrationId };
  const saved = await journal.prepare({ identity, projectId, id:id(75), key:id(76), path:`/projects/${projectId}/offline/snapshots`,
    body:JSON.stringify({ taskId:snapshot.taskId, deviceRegistrationId:registrationId, prepareFieldPoints:true }), proof:{ kind:'snapshot' } });
  await journal.transition(await journal.transition(await journal.transition(saved, 'IN_FLIGHT'), 'RECEIVED', snapshot), 'RECONCILED');
  apiClient.post = async (path, body, config) => {
    const key = config.headers['Idempotency-Key'];
    assert.ok((await journal.list()).some(r => r.phase === 'IN_FLIGHT' && r.body === body && r.key === key && r.path === path));
    state.posts.push({path, body, key});
    if (state.respond) return {data:await state.respond(path, JSON.parse(body))};
    state.post = receipt(JSON.parse(body).operations);
    if (state.lose) { state.lose = false; throw Error('timeout'); }
    return {data:state.post};
  };
  apiClient.answer = path => path.includes('/batches/') ? state.post : state.post.items.find(x=>path.endsWith(x.originId));
  return Object.assign(state, { identity, scope, journal, deps, api, prepare: (input=chain().slice(0,1)) => api.prepareSignedPointBatch(identity, scope, input),
    send: (row,recover=false) => api.sendSignedPointBatch(identity, row.id, recover) });
}
test('POINT V3 persists before POST and reuses the exact signed bytes and key after uncertain transport', async () => {
  const h = await syncFixture(), row = await h.prepare();
  assert.equal(row.phase, 'PREPARED'); assert.equal(h.posts.length, 0);
  h.lose = true; await assert.rejects(h.send(row), /timeout/);
  assert.equal((await h.journal.list()).at(-1).phase,'UNKNOWN_OUTCOME');
  const done = await h.send(row);
  assert.equal(done.phase, 'RECONCILED'); assert.equal(done.verifiedItems.length,1);
  assert.equal(h.signed,1); assert.deepEqual(h.posts[0],h.posts[1]);
  await h.send(row); assert.equal(h.posts.length,2);
  const decode = patch => h.deps['./crewOfflineJournal'].decodeOfflineJournalRecord(JSON.stringify({...done,...patch}));
  assert.throws(()=>decode({verifiedItems:[]}), /ack_missing/);
  assert.throws(()=>decode({verifiedItems:[{...done.verifiedItems[0],serverBatchId:id(99)}]}),/checkpoint_invalid/);
});
test('POINT V3 rejects missing capability, edited manifests, reassignment, foreign sessions and online overlap', async () => {
  const h = await syncFixture(); h.blocked = true;
  await assert.rejects(h.prepare(), /BLOCKED_NATIVE/); h.blocked = false;
  h.online.push({id:JSON.stringify([h.identity.partition,'older',id(4),id(2),id(3),'crew_field_point_online_command',id(8)]),
    payload:JSON.stringify({command:{pointId:id(93),action:'record'},phase:'UNKNOWN_OUTCOME'})});
  await assert.rejects(h.prepare(),/online_command/); h.online=[];
  const row = await h.prepare();
  await assert.rejects(h.prepare([{pointId:id(97),action:'record',body:{clientObservationId:id(97),assignmentId:id(3)},captures:[]}]),/command_retained/);
  await assert.rejects(h.journal.prepare({identity:h.identity,projectId:id(4),id:id(66),key:id(67),
    path:`/projects/${id(4)}/offline/snapshots`,body:JSON.stringify({taskId:id(2),deviceRegistrationId:id(5)}),
    proof:{kind:'snapshot',previousSnapshotIntentId:id(75),taskVersion:version}}),/pending_batch/);
  await assert.rejects(h.api.sendSignedPointBatch({...h.identity,scope:'other'},row.id),/session_changed/);
  h.ended=true; await assert.rejects(h.send(row),/reassigned/); h.ended=false;
  h.manifest += 'x'; await assert.rejects(h.send(row), /source_mismatch/);
  assert.equal(h.posts.length,0);
});
test('POINT V3 authenticated terminal results retain every signed byte without acknowledging or replaying', async () => {
  const h = await syncFixture(), row = await h.prepare();
  h.respond = (_,body) => {
    h.post = receipt(body.operations); const item = h.post.items[0];
    Object.assign(item,{durableAcknowledgment:false,state:'CONFLICT',code:'point_admission_denied',effectId:null,canonicalOriginId:null});
    item.admission.status = item.state; return h.post;
  };
  const retained = await h.send(row);
  assert.equal(retained.phase,'RECEIVED'); assert.equal(retained.terminalItems[0].state,'CONFLICT');
  assert.equal(retained.body,row.body); await h.send(row); assert.equal(h.posts.length,1);
});
test('POINT V3 interrupted send requires explicit recovery and refuses replay after a terminal GET', async () => {
  const h = await syncFixture(), row = await h.prepare();
  await h.journal.transition(row, 'IN_FLIGHT');
  await assert.rejects(h.send(row),/sync_busy/);
  h.post = receipt(JSON.parse(row.body).operations);
  const item = h.post.items[0];
  Object.assign(item,{durableAcknowledgment:false,state:'REJECTED',code:'validation_error',effectId:null,canonicalOriginId:null});
  item.admission.status = item.state;
  const retained = await h.send(row,true);
  assert.equal(retained.terminalItems[0].state,'REJECTED');
  assert.equal(h.posts.length,0);
});
test('POINT V3 binds vault bytes, journals each multipart step, then replays after verified admission', async () => {
  const h = await syncFixture(), input = chain().slice(0,2), c = input[1].captures[0];
  h.bytes=Buffer.alloc(c.sizeBytes,8); c.checksumSha256 = await sha(h.bytes);
  h.photos=[{id:c.captureOriginId,purpose:c.purpose,mediaType:c.mediaType,checksum:c.checksumSha256,size:c.sizeBytes,
    capturedAt:c.capturedAt,coordinates:null,vault:{assetId:id(95)}}];
  h.bytes[0]++; await assert.rejects(h.prepare(input),/media_mismatch/); h.bytes[0]--;
  const row=await h.prepare(input);
  const session={id:id(52),fileId:id(51),status:'PENDING',expiresAt:'2099-01-01',partSizeBytes:1000,version};
  let mapped, uploaded = false;
  h.respond = (path,body) => {
    if (path==='/offline/uploads') {
      assert.equal(body.upload.targetId,id(2)); assert.equal(body.upload.purpose,'BEFORE');
      Object.assign(mapped,{uploadId:session.id,fileId:session.fileId,uploadStatus:'PENDING'}); throw Error('lost create');
    }
    h.post=receipt(body.operations);
    for (const item of h.post.items) item.admission.sourceBatchId=body.batchId;
    if (!uploaded) {
      const item=h.post.items[1];
      Object.assign(item,{state:'PENDING_DEPENDENCY',code:'evidence_upload_required',durableAcknowledgment:false,effectId:null,canonicalOriginId:null});
      item.admission.status='WAITING_UPLOAD'; mapped=item.admission.captures[0];
      Object.assign(mapped,{fileId:null,uploadId:null,uploadStatus:'NOT_CREATED'});
    }
    return h.post;
  };
  Object.assign(h.deps['./crewApi'], {
    getCrewUploadSession:async()=>({...session}),
    requestCrewUploadPartUrls:async(_,parts,key)=>{
      assert.ok((await h.journal.list()).some(r=>r.key===key&&r.phase==='IN_FLIGHT'));
      return {parts:[{url:'https://storage.invalid/temporary',partNumber:parts[0]}]};
    },
    putCrewUploadPartBytes:async(_,bytes)=>{assert.deepEqual(bytes,h.bytes);return {etag:'part-1'};},
    completeCrewUpload:async(_,parts,hash,etag,key)=>{
      assert.equal(hash,c.checksumSha256);assert.equal(etag,version);assert.equal(parts[0].etag,'part-1');
      assert.ok((await h.journal.list()).some(r=>r.key===key&&r.phase==='IN_FLIGHT'));
      session.status=mapped.uploadStatus='VERIFYING'; throw Error('lost complete');
    },
  });
  await assert.rejects(h.send(row),/lost create/);
  await assert.rejects(h.send(row),/lost complete/);
  const waiting=await h.send(row);assert.equal(waiting.phase,'RECEIVED');assert.equal(waiting.verifiedItems.length,1);
  assert.equal((await h.journal.list()).some(r=>r.phase==='UNKNOWN_OUTCOME'),false);
  uploaded=true;session.status=mapped.uploadStatus='VERIFIED';
  const done=await h.send(row);assert.equal(done.phase,'RECONCILED');assert.equal(done.verifiedItems.length,2);
  assert.deepEqual(h.posts[0],h.posts[2]);assert.ok(!JSON.stringify(await h.journal.list()).includes('storage.invalid'));
});
