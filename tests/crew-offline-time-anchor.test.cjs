const { p1Dependency } = require('./helpers/fast-track-p1.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { randomUUID, createHash } = require('node:crypto');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

function loader(name) {
  const source = readFileSync(`src/api/${name}.ts`, 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  return (deps = {}) => {
    const module = { exports: {} };
    runInNewContext(code, { module, exports: module.exports, require: key => {
      if (p1Dependency(key)) return p1Dependency(key);
      assert.ok(key in deps, key);
      return deps[key];
    } });
    return module.exports;
  };
}

const loadAnchor = loader('crewOfflineTimeAnchor');
const protocol = loader('crewOfflineProtocol')();
const plain = value => JSON.parse(JSON.stringify(value));
const sha = async value => createHash('sha256').update(value).digest('hex');

function fixture() {
  const identity = { actor: randomUUID(), environment: 'http://fixture/api/v1', role: 'REPAIR_CREW', partition: 'qa', scope: 'session-1' };
  const project = randomUUID();
  const device = { id: randomUUID(), deviceId: randomUUID(), revision: 1, keyFingerprint: 'b'.repeat(64) };
  const rows = new Map();
  const posted = [];
  const receipts = new Map();
  let current = identity, milliseconds = 100, boot = '7', fault, clock;
  const db = {
    getFirstAsync: async (_sql, kind, length, prefix) =>
      [...rows.values()].reverse().find(row => row.kind === kind && row.id.slice(0, length) === prefix) ?? null,
    runAsync: async (_sql, value, _time, id, kind, expected) => {
      const row = rows.get(id);
      if (row?.kind !== kind || row.payload !== expected) return { changes: 0 };
      row.payload = value;
      return { changes: 1 };
    },
  };
  const deps = {
    '../../modules/roadguard-offline-crypto': { offlineNative: {
      monotonicClockSample: async () => { if (clock instanceof Error) throw clock; return clock ?? ({
        milliseconds: milliseconds += 100, continuityKind: boot === null ? 'UNAVAILABLE' : 'ANDROID_BOOT_COUNT', continuityValue: boot,
      }); },
    } },
    '../offline/database': { openDatabase: () => db, initDatabase: async () => {}, saveDraft: async (_db, id, kind, value) => {
      assert.ok(!rows.has(id));
      rows.set(id, { id, kind, payload: JSON.stringify(value) });
    } },
    '../utils/uuid': { uuidv4: randomUUID },
    './crewApi': { isCrewResourceId: value => /^[0-9a-f-]{36}$/.test(value) },
    './crewOfflineWorkflow': { offlineProjectPath: id => `/projects/${id}/offline` },
    './crewSafetyWorkflow': { crewReadGuard: value => assert.equal(value, current, 'session_changed') },
    './client': { apiClient: { post: async (path, body, options) => {
      assert.equal(path, `/projects/${project}/offline/time-anchors`);
      const key = options.headers['Idempotency-Key'];
      const row = [...rows.values()].find(value => value.id.endsWith(key));
      assert.deepEqual(JSON.parse(row.payload).body, plain(body), 'request must already be durable');
      posted.push({ key, body: plain(body) });
      if (fault === '400') throw Object.assign(Error('validation_error'), { response: { status: 400, data: { code: 'validation_error' } } });
      if (receipts.has(key)) return { status: 200, data: receipts.get(key) };
      const receipt = {
        ...body, id: randomUUID(), version: 'a'.repeat(64), schemaVersion: 1, projectId: project,
        actorId: current.actor, deviceId: device.deviceId, deviceRevision: device.revision,
        keyFingerprint: device.keyFingerprint, validity: 'CURRENT_DEVICE_REGISTRATION', expiresAt: null,
        serverObservedAt: '2026-11-30T00:00:00Z', serverIssuedAt: '2026-11-30T00:00:01Z',
      };
      receipts.set(key, receipt);
      if (fault === 'lost') throw Error('lost_response');
      if (fault === 'foreign') return { status: 201, data: { ...receipt, actorId: randomUUID() } };
      if (fault === 'session') current = { ...current, scope: 'replaced' };
      return { status: 201, data: receipt };
    } } },
  };
  return { identity, project, device, posted, rows, load: () => loadAnchor(deps),
    set boot(value) { boot = value; }, set fault(value) { fault = value; }, set current(value) { current = value; }, set clock(value) { clock = value; } };
}

const prepare = (app, f) => app.prepareCrewTimeAnchor(f.identity, f.project, f.device);
const observe = (app, f, registrationId = f.device.id, deviceId = f.device.deviceId, project = f.project, identity = f.identity) =>
  app.readCrewTimeObservation(identity, project, registrationId, deviceId);

test('G01 negative/unavailable clocks create no POST or synthetic counter; zero and positive are valid', async () => {
  for (const sample of [-1, NaN, Infinity, 1.5, null]) {
    const f = fixture();
    f.clock = sample === null ? Error('clock unavailable') : { milliseconds: sample, continuityKind: 'ANDROID_BOOT_COUNT', continuityValue: '7' };
    await prepare(f.load(), f);
    assert.equal(f.posted.length, 0); assert.equal(f.rows.size, 0);
  }
  for (const milliseconds of [0, 1, 10000]) {
    const f = fixture(); f.clock = { milliseconds, continuityKind: 'ANDROID_BOOT_COUNT', continuityValue: '7' };
    const app = f.load(); await prepare(app, f);
    assert.equal(f.posted.length, 1); assert.equal(f.posted[0].body.requestSentMonotonicMilliseconds, milliseconds);
    assert.equal((await observe(app, f)).anchorReceivedMonotonicMilliseconds, milliseconds);
  }
});

test('G01 HTTP400 has no automatic retry and explicit recovery keeps the durable historical body/key', async () => {
  const f = fixture(); f.fault = '400';
  await assert.rejects(prepare(f.load(), f), /validation_error/);
  assert.equal(f.posted.length, 1); assert.equal(f.rows.size, 1);
  const saved = [...f.rows.values()][0].payload;
  await assert.rejects(prepare(f.load(), f), /validation_error/);
  assert.equal(f.posted.length, 2); assert.deepEqual(f.posted[0], f.posted[1]);
  assert.equal([...f.rows.values()][0].payload, saved);
});

test('G01 NEW FIELD_ACCEPT reason uses trimmed 1..1000; old signed payload remains byte-readable through 2000', async () => {
  const operation = reason => {
    const originId=randomUUID();return {schemaVersion:1,originId,effectId:originId,kind:'FIELD_ACCEPT',originalActorId:randomUUID(),
      sourceDeviceId:randomUUID(),snapshotId:randomUUID(),taskId:randomUUID(),assignmentId:randomUUID(),taskVersion:'AAAAAAAAB9E=',
      dependencies:[],claimedFinishedAt:null,fieldStart:null,fieldSubmission:null,repair:null,
      fieldAction:{reason,assignedToUserId:null,handover:null}};
  };
  for(const n of [0,1,1000,1001]){
    const op=operation('  '+'x'.repeat(n)+'  '),before=JSON.stringify(op);
    if(n===0||n===1001)assert.throws(()=>protocol.validateNewOfflineOperation(op),/field_action_reason_invalid/);
    else protocol.validateNewOfflineOperation(op);
    assert.equal(JSON.stringify(op),before,'validation never trims or rewrites canonical input');
  }
  for(const length of [1001,2000]){
    const op=operation('x'.repeat(length));op.corePayloadHash=await protocol.fieldCoreHash(op,sha);
    const descriptor=await protocol.describeOfflineOperation(op,sha);
    const body=await protocol.canonicalOfflineAttached(randomUUID(),randomUUID(),[op],'historical-signature',sha);
    const recovered=protocol.parseOfflineAttachedPreservingDecimals(body);
    assert.equal(recovered.operations[0].fieldAction.reason.length,length);
    assert.equal((await protocol.describeOfflineOperation(recovered.operations[0],sha)).envelopeHash,descriptor.envelopeHash);
    assert.equal(await protocol.canonicalOfflineAttached(recovered.batchId,recovered.sourceDeviceRegistrationId,recovered.operations,recovered.signature,sha),body);
  }
});

test('anchor is durable, reused across process restart, and scoped to account, device, registration, project and environment', async () => {
  const f = fixture(), app = f.load();
  await Promise.all([prepare(app, f), prepare(app, f)]);
  const restarted = f.load();
  await prepare(restarted, f);
  assert.equal(f.posted.length, 1);
  const observation = await observe(restarted, f);
  assert.equal(observation.continuityValue, '7');
  assert.equal(observation.originalExchangeObserved, true);
  assert.ok(observation.eventMonotonicMilliseconds > observation.anchorReceivedMonotonicMilliseconds);
  assert.equal(await observe(restarted, f, randomUUID()), null);
  assert.equal(await observe(restarted, f, f.device.id, randomUUID()), null);
  assert.equal(await observe(restarted, f, f.device.id, f.device.deviceId, randomUUID()), null);
  for (const changed of [{ actor: randomUUID() }, { environment: 'http://other/api/v1' }, { partition: 'other' }]) {
    const other = { ...f.identity, ...changed };
    f.current = other;
    assert.equal(await observe(restarted, f, f.device.id, f.device.deviceId, f.project, other), null);
  }
  f.current = f.identity;
  f.boot = '8';
  assert.equal(await observe(restarted, f), null);
  await prepare(restarted, f);
  assert.equal((await observe(restarted, f)).continuityValue, '8');
  f.boot = null;
  assert.equal(await observe(restarted, f), null);
});

test('lost response replays immutable request, saves no synthetic receive counter, then creates a new exchange', async () => {
  const f = fixture();
  f.fault = 'lost';
  await assert.rejects(prepare(f.load(), f), /lost_response/);
  const restarted = f.load();
  assert.equal(await observe(restarted, f), null);
  f.fault = null;
  await prepare(restarted, f);
  assert.deepEqual(f.posted[0], f.posted[1]);
  assert.notEqual(f.posted[1].key, f.posted[2].key);
  const [recovered, fresh] = [...f.rows.values()].map(row => JSON.parse(row.payload));
  assert.ok(recovered.receipt.id);
  assert.equal(recovered.received, null);
  assert.equal((await observe(restarted, f)).anchorId, fresh.receipt.id);
});

test('anchor refuses a foreign receipt or a response that arrives after the session changed', async () => {
  for (const fault of ['foreign', 'session']) {
    const f = fixture();
    f.fault = fault;
    await assert.rejects(prepare(f.load(), f), /source_invalid|session_changed/);
    assert.equal(JSON.parse([...f.rows.values()][0].payload).receipt, null);
  }
});

test('signed mixed manifest keeps schema 1 bytes and binds schema 2 observation to the envelope', async () => {
  const base = kind => {
    const originId = randomUUID();
    return { schemaVersion: 1, originId, effectId: originId, kind, originalActorId: randomUUID(),
      sourceDeviceId: randomUUID(), snapshotId: randomUUID(), taskId: randomUUID(), assignmentId: randomUUID(),
      taskVersion: 'AAAAAAAAB9E=', dependencies: [], claimedFinishedAt: null, fieldAction: null, fieldStart: null, fieldSubmission: null };
  };
  const assessment = base('REPAIR_ASSESSMENT');
  assessment.repair = { resourceId: randomUUID(), action: 'assessment',
    assessment: { originId: assessment.originId, deviceId: assessment.sourceDeviceId, fieldFirstStartId: randomUUID() } };
  assessment.corePayloadHash = await protocol.repairCoreHash(assessment, sha);
  const legacy = protocol.serializeOfflineOperation(assessment);
  assert.equal(protocol.serializeOfflineOperation({ ...assessment, timeObservation: null }), legacy);
  assert.doesNotMatch(legacy, /timeObservation/);

  const finish = base('REPAIR_EXECUTION_FINISH');
  finish.repair = { resourceId: randomUUID(), action: 'execution-finish', finish: { originId: finish.originId,
    deviceId: finish.sourceDeviceId, executionStartId: randomUUID(), claimedAt: '2026-11-30T00:00:00Z' } };
  finish.corePayloadHash = await protocol.repairCoreHash(finish, sha);
  const attached = { ...finish, schemaVersion: 2, timeObservation: { anchorId: randomUUID(), anchorVersion: 'a'.repeat(64),
    unit: 'MILLISECONDS', anchorReceivedMonotonicMilliseconds: 10100, eventMonotonicMilliseconds: 11100,
    continuityKind: 'ANDROID_BOOT_COUNT', continuityValue: '7', originalExchangeObserved: true } };
  assert.equal(await protocol.repairCoreHash(attached, sha), finish.corePayloadHash);
  const descriptor = await protocol.describeOfflineOperation(attached, sha);
  const v1 = await protocol.describeOfflineOperation(finish, sha);
  assert.notEqual(descriptor.envelopeHash, v1.envelopeHash);
  const changed = { ...attached, timeObservation: { ...attached.timeObservation, eventMonotonicMilliseconds: 11101 } };
  assert.notEqual((await protocol.describeOfflineOperation(changed, sha)).envelopeHash, descriptor.envelopeHash);
  await assert.rejects(protocol.describeOfflineOperation({ ...assessment, schemaVersion: 2 }, sha));
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const legacyDescriptor = await protocol.describeOfflineOperation(assessment, sha);
  assert.equal(JSON.parse(protocol.canonicalOfflineManifest(...ids, [legacyDescriptor, descriptor])).schemaVersion, 1);
  const body = await protocol.canonicalOfflineAttached(ids[1], ids[2], [assessment, attached], 'signature', sha);
  const stored = protocol.parseOfflineAttachedPreservingDecimals(body);
  assert.deepEqual(plain(stored.operations.map(op => op.schemaVersion)), [1, 2]);
  assert.equal(await protocol.canonicalOfflineAttached(stored.batchId, stored.sourceDeviceRegistrationId,
    stored.operations, stored.signature, sha), body);
});
