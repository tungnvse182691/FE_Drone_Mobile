const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { randomUUID, createHash } = require('node:crypto');
const ts = require('typescript');
const { harness } = require('./helpers/roadfe-screen.cjs');
const hash = b => createHash('sha256').update(b).digest('hex');
const bytes = Uint8Array.from([0, 171, 205, 255, 0, 1, 250]);
function fixture(t) {
  const initialVersion = 'AAAAAAAAAAE=';
  const state = { current: true, events: [], requests: [], completions: [], parts: [], stage: 'PENDING', version: initialVersion };
  const sqlite = new DatabaseSync(':memory:');
  t?.after(() => sqlite.close());
  sqlite.exec('CREATE TABLE local_draft(id TEXT PRIMARY KEY,kind TEXT,payload TEXT,created_at TEXT,updated_at TEXT)');
  const db = {
    runAsync: async (sql,...args) => sqlite.prepare(sql).run(...args),
    getFirstAsync: async (sql,...args) => sqlite.prepare(sql).get(...args),
  };
  const environment = 'https://r4-fixture.invalid/api/v1';
  const input = { identity:{ role:'REPAIR_CREW', partition:'user1', environment }, projectId:randomUUID(),
    admissionId:randomUUID(), captureOriginId:randomUUID(), uploadTargetId:randomUUID(), purpose:'BEFORE',
    mediaType:'image/jpeg', checksumSha256:hash(bytes), bytes, assertCurrent:()=>{ if (!state.current) throw Error('changed'); } };
  const session = {id:randomUUID(),fileId:randomUUID(),partSizeBytes:3,status:'PENDING',version:'create',expiresAt:'2099-01-01T00:00:00Z'};
  const meta = {id:session.fileId,mediaType:input.mediaType,sizeBytes:bytes.length,status:'VERIFIED',checksumSha256:input.checksumSha256,version:'file-v'};
  const crew = {
    isCrewResourceId:s=>/^[a-f0-9-]{36}$/i.test(s),
    getCrewUploadSession:async id=>{
      const active = state.replacement ?? session;
      assert.ok([session.id, active.id].includes(id));state.events.push('GET');
      if(state.readError)throw Error('read unavailable');
      const selected = id === session.id ? session : active;
      return {...selected,id:state.otherUploadId??selected.id,fileId:state.otherFileId??selected.fileId,
        status:id === active.id ? state.stage : 'FAILED',version:state.version};},
    cancelCrewUpload:async (...args)=>{
      assert.deepEqual(args,[session.id]);
      state.events.push('POST cancel');
      const record=JSON.parse(sqlite.prepare('SELECT payload FROM local_draft').get().payload);
      assert.deepEqual(record.cancelIntent,{id:session.id,fileId:session.fileId});
      if (state.onCancel) return state.onCancel();
      if (!['PENDING','UPLOADING'].includes(state.stage) &&
          !(state.stage==='FAILED' && state.failureCode==='upload_cancelled')) {
        throw Object.assign(Error('upload_not_cancellable'),{response:{status:409}});
      }
      return commitCancellation();
    },
    requestCrewUploadPartUrls:async (id,[n],key)=>{
      state.events.push('URL'); assert.equal(id,(state.replacement ?? session).id); assert.match(key,/^[a-f0-9-]{36}$/i);
      state.onPartUrl?.(n, key);
      return {parts:[{partNumber:n,url:'https://storage.invalid/'+n,expiresAt:session.expiresAt}]};},
    putCrewUploadPartBytes:async (url,b,mime,_signal,progress)=>{
      state.events.push('PUT');assert.equal(mime,input.mediaType);state.parts.push(...b);state.stage='UPLOADING';
      state.onPut?.(b, progress);
      if(state.swap)state.current=false; return {etag:'part-'+url.slice(-1)};},
    completeCrewUpload:async (id,parts,checksum,version,key)=>{
      state.events.push('POST complete');assert.equal(id,(state.replacement ?? session).id);assert.equal(checksum,hash(bytes));
      const numbers = Array.from({ length: Math.ceil(bytes.length / session.partSizeBytes) }, (_, index) => index + 1);
      assert.deepEqual(parts,numbers.map(n=>({partNumber:n,etag:'part-'+n})));
      assert.match(key,/^[a-f0-9-]{36}$/i);
      state.completions.push({id,parts,checksum,version,key});
      if(state.beforeComplete)state.beforeComplete();
      if(version!==state.version)throw Object.assign(Error('precondition failed'),{response:{status:412}});
      state.stage=state.pending?'VERIFYING':'VERIFIED';
      if(state.timeout)throw Error('lost response');return {...session,status:state.stage};},
    getCrewFileMetadata:async id=>{assert.equal(id,session.fileId);state.events.push('M29');return meta;},
  };
  function commitCancellation() {
    state.stage='FAILED';
    state.failureCode='upload_cancelled';
    state.version='AAAAAAAAAAI=';
    return {id:session.id,status:state.stage,failureCode:state.failureCode};
  }
  const mocks = {
    './crewApi':crew, '../utils/uuid':{uuidv4:randomUUID}, './crewTaskR4BundleStore':{sha256BytesStrict:async b=>hash(b)},
    './uploadPartUrlRenewal': (() => {
      const code = ts.transpile(readFileSync('src/api/uploadPartUrlRenewal.ts', 'utf8'), { module: ts.ModuleKind.CommonJS });
      const exports = {};
      new Function('exports', code)(exports);
      return exports;
    })(),
    '../offline/database':{openDatabase:()=>db,initDatabase:async()=>{}},
    '../offline/upload-queue':{sameQueueIdentity:()=>state.current},
    './client':{apiClient:{post:async (path,body,config)=>{
      assert.equal(path,'/offline/uploads');state.events.push('M30');
      const request = { body, key: config.headers['Idempotency-Key'] };
      state.requests.push(request);
      if (body.restartUploadId) return { data: await state.restart(request) };
      if(state.lostCreate)throw Error('lost create');return {data:session};}}},
  };
  function load() {
    const source=readFileSync('src/api/crewR4EvidenceUpload.ts','utf8');
    const code=ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});
    const out={};new Function('exports','require','setTimeout',code)(out,name=>{
      if(!mocks[name]) throw Error(name);return mocks[name];
    }, (callback, delay) => { state.onDelay?.(delay); callback(); });return Object.assign(out.uploadCrewR4Evidence,out);
  }
  const missing=(cancel=true)=>({...input,bytes:null,lostBefore:{sizeBytes:bytes.length,cancel}});
  return {state,input,meta,load,sqlite,session,missing,commitCancellation};
}

test('admitted capture sends nested M30 then exact binary parts, fresh version and verified M29',async()=>{
  const {load,state,input,meta,sqlite}=fixture();
  assert.deepEqual(await load()(input),{fileId:meta.id,fileVersion:'file-v'});
  const {body,key}=state.requests[0];
  assert.match(key,/^[a-f0-9-]{36}$/i);
  assert.deepEqual(body.upload,{fileName:input.captureOriginId+'.jpg',sizeBytes:7,mediaType:'image/jpeg',
    checksumSha256:hash(bytes),purpose:'BEFORE',projectId:input.projectId,targetId:input.uploadTargetId});
  assert.equal(body.captureOriginId,input.captureOriginId);assert.equal(body.admissionId,input.admissionId);
  assert.deepEqual(state.parts,[...bytes]);assert.equal(state.events.at(-1),'M29');
  assert.equal(state.completions[0].version,state.version);
  assert.doesNotMatch(sqlite.prepare('SELECT payload FROM local_draft').get().payload,/storage.invalid/);
});
test('Crew preview base64 matches binary input, padding and views across block boundaries', () => {
  const source = ts.transpile(readFileSync('src/utils/base64.ts', 'utf8'), { module: ts.ModuleKind.CommonJS });
  const base64 = {};
  new Function('exports', source)(base64);
  const input = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 43 + (i >> 8)) & 255);
  for (const length of [0, 1, 2, 3, 24575, 24576, 24577, 69996]) {
    const view = input.subarray(2, 2 + length);
    assert.equal(base64.bytesToBase64ForMedia(view), Buffer.from(view).toString('base64'));
  }
});

test('part progress stays provisional, drops on failure and resumes from durable ACK without duplicate bytes', async (t) => {
  const { load, input, state } = fixture(t);
  const upload = load();
  const events = [];
  const measures = [];
  const command = { ...input, onAcknowledged: n => events.push(['ack', n]),
    onInFlight: n => events.push(['in-flight', n]), measure: stage => measures.push(stage) };
  let put = 0;
  let lateProgress;
  state.onPut = (part, progress) => {
    put++;
    assert.equal(typeof progress, 'function');
    progress(part.length);
    progress(1);
    if (put === 2) {
      lateProgress = progress;
      throw Error('put lost');
    }
  };
  await assert.rejects(upload(command), /put lost/);
  lateProgress(3);
  assert.deepEqual(events, [['ack', 0], ['in-flight', 3], ['in-flight', 0], ['ack', 3], ['in-flight', 3], ['in-flight', 0]]);
  events.length = 0;
  await upload(command);
  assert.deepEqual(events, [['ack', 3], ['in-flight', 3], ['in-flight', 0], ['ack', 6],
    ['in-flight', 1], ['in-flight', 0], ['ack', 7]]);
  assert.ok(['snapshot', 'hash', 'sessionSetup', 'partUrl', 'firstPut', 'put'].every(stage => measures.includes(stage)));
});

test('work photo progress follows capture IDs across concurrent parts, verification and retry', async (t) => {
  const { runCrewR4Transfers } = fixture(t).load();
  const loadWork = (transport) => {
    const source = readFileSync('src/api/crewR4WorkDraft.ts', 'utf8') + '\nexport { uploadCrewR4StoredPhotos };';
    const code = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
    const out = {};
    new Function('exports', 'require', '__DEV__', code)(out, name => name === './crewR4EvidenceUpload' ? transport : {}, false);
    return out.uploadCrewR4StoredPhotos;
  };
  const photos = ['before', 'after'].map(phase => ({ phase, evidence: { captureOriginId: phase }, vault: { sizeBytes: 100 } }));
  const start = () => {
    const snapshots = [];
    const started = new Map(photos.map(photo => [photo.phase, Promise.withResolvers()]));
    const releaseVerification = Promise.withResolvers();
    const verifying = Promise.withResolvers();
    const upload = loadWork({
      runCrewR4Transfers,
      transferCrewR4Evidence: input => {
        const part = Promise.withResolvers();
        input.onPartStarted();
        started.get(input.captureOriginId).resolve({ ...input, ...part });
        return part.promise;
      },
      verifyCrewR4Transfers: async tickets => { verifying.resolve(); await releaseVerification.promise; return tickets; },
    });
    const result = upload(photos, () => {}, snapshot => snapshots.push(snapshot), async photo => ({
      captureOriginId: photo.evidence.captureOriginId, bytes: new Uint8Array(100),
    }));
    return { result, started, verifying, releaseVerification, snapshot: () => snapshots.at(-1) };
  };

  const failed = start();
  const failure = assert.rejects(failed.result, /put lost/);
  const [before, after] = await Promise.all([...failed.started.values()].map(part => part.promise));
  assert.deepEqual(failed.snapshot().photoProgress, { before: { phase: 'transferring' }, after: { phase: 'transferring' } });
  before.onAcknowledged(30);
  before.onInFlight(15);
  after.onInFlight(100);
  assert.deepEqual(failed.snapshot().photoProgress, { before: { phase: 'transferring', percent: 45 }, after: { phase: 'verifying' } });
  assert.equal(failed.snapshot().acknowledgedBytes, 30);
  before.onInFlight(0);
  assert.deepEqual(failed.snapshot().photoProgress.before, { phase: 'transferring', percent: 45 });
  assert.equal(failed.snapshot().acknowledgedBytes, 30, 'Provisional bytes do not count as an ACK');
  before.reject(Error('put lost'));
  after.resolve({ status: 'VERIFYING', fileId: 'file-after' });
  await failure;
  assert.equal(failed.snapshot().photoProgress.before, undefined);

  const retry = start();
  const [retryBefore, retryAfter] = await Promise.all([...retry.started.values()].map(part => part.promise));
  retryBefore.onAcknowledged(30);
  assert.deepEqual(retry.snapshot().photoProgress, { before: { phase: 'transferring', percent: 30 }, after: { phase: 'transferring' } });
  for (const part of [retryBefore, retryAfter]) {
    part.onAcknowledged(100);
    part.resolve({ status: 'VERIFYING', fileId: `file-${part.captureOriginId}` });
  }
  await retry.verifying.promise;
  assert.deepEqual(retry.snapshot().photoProgress, { before: { phase: 'verifying' }, after: { phase: 'verifying' } });
  retry.releaseVerification.resolve();
  assert.deepEqual((await retry.result).map(photo => photo.fileId), ['file-before', 'file-after']);
});

test('a full first part reuses the private hashed snapshot while a view still sends exact bytes', async (t) => {
  const { load, input, state, session } = fixture(t);
  session.partSizeBytes = 7;
  const padded = Uint8Array.from([222, ...bytes, 223]);
  const events = [];
  state.onPut = (part) => events.push(part);
  await load().transferCrewR4Evidence({ ...input, bytes: padded.subarray(1, -1),
    measure: (stage, _ms, length) => { if (stage === 'partCopy') events.push(length); } });
  assert.deepEqual(events.map(event => typeof event === 'number' ? event : Array.from(event)), [Array(7).fill(0)]);
  assert.deepEqual(state.parts, [...bytes]);
  assert.deepEqual([...padded], [222, ...bytes, 223]);
});
test('lost create survives reload with same UUID and body, changed capture cannot be replayed',async()=>{
  const {load,input,state}=fixture(); state.lostCreate=true;
  await assert.rejects(load()(input),/lost create/);state.lostCreate=false;
  await assert.rejects(load()({...input,purpose:'AFTER'}));assert.equal(state.requests.length,1);
  await load()(input);assert.deepEqual(state.requests[0],state.requests[1]);
});

test('a lost part-URL response renews only the same part when the server proves its original receipt expired', async (t) => {
  const { load, input, state, session, sqlite } = fixture(t);
  let originalKey;
  state.onPartUrl = (part, key) => {
    assert.equal(part, 1);
    originalKey = key;
    state.stage = 'UPLOADING';
    throw Error('lost URL response');
  };
  await assert.rejects(load()(input), /lost URL response/);
  assert.deepEqual(state.parts, []);
  const proof = {
    code: 'upload_part_urls_expired', reason: 'receipt_expired', renewalAllowed: true,
    uploadId: session.id, partNumbers: [1], sessionStatus: 'UPLOADING',
    expiresAt: '2026-12-17T01:00:00Z', serverTime: '2026-12-17T01:01:00Z',
  };
  const expire = data => Object.assign(Error('expired URL receipt'), { response: { status: 409, data } });
  const attempts = [];
  state.onPartUrl = (part, key) => {
    attempts.push({ part, key });
    assert.equal(key, originalKey);
    throw expire({ ...proof, partNumbers: [2] });
  };
  await assert.rejects(load()(input), /expired URL receipt/);
  assert.deepEqual(attempts, [{ part: 1, key: originalKey }]);
  const deadline = session.expiresAt;
  session.expiresAt = proof.serverTime;
  state.onPartUrl = (part, key) => {
    assert.deepEqual({ part, key }, { part: 1, key: originalKey });
    throw expire(proof);
  };
  await assert.rejects(load()(input), /expired URL receipt/);
  assert.equal(state.requests.length, 1);
  assert.deepEqual(state.parts, []);
  session.expiresAt = deadline;
  state.onPartUrl = (part, key) => {
    attempts.push({ part, key });
    if (key === originalKey) throw expire(proof);
    const record = JSON.parse(sqlite.prepare('SELECT payload FROM local_draft').get().payload);
    assert.equal(record.issuance.key, key);
    assert.equal(record.retiredIssuances[0].key, originalKey);
    assert.deepEqual(record.retiredIssuances[0].proof.partNumbers, [1]);
  };
  await load()(input);
  assert.deepEqual(attempts.map(call => call.part), [1, 1, 1, 2, 3]);
  assert.notEqual(attempts[2].key, originalKey);
  assert.equal(state.requests.length, 1);
  assert.deepEqual(state.parts, [...bytes]);
});

test('R4 multipart restart replays the bound M30 request and verifies the replacement for the original file', async (t) => {
  const { load, input, state, session, sqlite } = fixture(t);
  state.onPartUrl = part => {
    if (part === 2) {
      state.stage = 'FAILED';
      throw Error('multipart failed');
    }
  };
  await assert.rejects(load()(input), /multipart failed/);
  assert.deepEqual(state.parts, [...bytes.slice(0, 3)]);
  state.onPartUrl = undefined;
  state.restart = request => {
    const record = JSON.parse(sqlite.prepare('SELECT payload FROM local_draft').get().payload);
    assert.equal(record.restartIntent.key, request.key);
    assert.equal(record.restartIntent.request, JSON.stringify(request.body));
    state.replacement = { ...session, id: randomUUID() };
    state.stage = 'PENDING';
    throw Error('lost restart receipt');
  };
  const started = { ...input, purpose: 'BEFORE' };
  await assert.rejects(load()(started), /lost restart receipt/);
  assert.notEqual(state.requests[1].key, state.requests[0].key);
  assert.deepEqual(state.requests[1].body, { ...state.requests[0].body, restartUploadId: session.id });
  state.restart = () => ({ ...state.replacement, fileId: randomUUID() });
  await assert.rejects(load()(started), /crew_r4_upload_mismatch/);
  assert.deepEqual(state.parts, [...bytes.slice(0, 3)]);
  state.restart = () => state.replacement;
  assert.deepEqual(await load()(started), { fileId: session.fileId, fileVersion: 'file-v' });
  assert.deepEqual(state.requests[2], state.requests[1]);
  assert.deepEqual(state.requests[3], state.requests[1]);
  assert.deepEqual(state.parts, [...bytes.slice(0, 3), ...bytes]);
  const record = JSON.parse(sqlite.prepare('SELECT payload FROM local_draft').get().payload);
  assert.equal(record.session.id, state.replacement.id);
  assert.deepEqual(record.retiredTransfers[0].parts, [{ partNumber: 1, etag: 'part-1' }]);
  assert.equal(record.retiredTransfers[0].session.id, session.id);
});

test('a terminal bound session past its M30 deadline never allocates another file', async (t) => {
  const { load, input, state, session } = fixture(t);
  state.stage = 'FAILED';
  session.expiresAt = '2000-01-01T00:00:00Z';
  await assert.rejects(load()(input), /crew_r4_upload_failed/);
  assert.equal(state.requests.length, 1);
  assert.deepEqual(state.parts, []);
});
test('lost completion and delayed verification recover by status without uploading twice',async()=>{
  const {load,input,state}=fixture();state.timeout=true;state.pending=true;
  await assert.rejects(load()(input));
  const ticket=await load().transferCrewR4Evidence(input);
  assert.equal(ticket.status,'VERIFYING');state.stage='VERIFIED';
  await load()(input);assert.equal(state.requests.length,1);assert.deepEqual(state.parts,[...bytes]);
  assert.equal(state.events.filter(x=>x==='POST complete').length,1);
});
test('explicit 412 rotates the command after a matching M28 without repeating parts',async()=>{
  const {load,input,state}=fixture();
  state.beforeComplete=()=>{state.version='AAAAAAAAAAI=';};
  await load()(input);
  const [old,next]=state.completions;
  assert.notEqual(old.key,next.key);
  assert.equal(next.version,'AAAAAAAAAAI=');
  assert.deepEqual(next,{...old,version:next.version,key:next.key});
  assert.deepEqual(state.parts,[...bytes]);
});
test('explicit rejection survives a failed read and reload without replaying the rejected key',async()=>{
  const {load,input,state}=fixture();
  state.beforeComplete=()=>{state.version='AAAAAAAAAAI=';state.readError=true;};
  await assert.rejects(load()(input),/read unavailable/);
  state.readError=false;state.beforeComplete=undefined;
  state.otherFileId=randomUUID();
  await assert.rejects(load()(input),/crew_r4_upload_mismatch/);
  assert.equal(state.completions.length,1);
  state.otherFileId=undefined;
  await load()(input);
  assert.equal(state.completions.length,2);
  assert.notEqual(state.completions[1].key,state.completions[0].key);
  assert.deepEqual(state.parts,[...bytes]);
});
test('unknown completion outcome replays the exact command even when M28 version changed',async()=>{
  const {load,input,state}=fixture();
  state.beforeComplete=()=>{throw Error('lost response');};
  await assert.rejects(load()(input),/lost response/);
  state.version='AAAAAAAAAAI=';state.beforeComplete=undefined;
  await load()(input);
  assert.deepEqual(state.completions[1],state.completions[0]);
  assert.notEqual(state.completions[2].key,state.completions[0].key);
  assert.deepEqual(state.parts,[...bytes]);
});
test('bad bytes, wrong M29, or account change cannot yield a file receipt',async()=>{
  const {load,input,state,meta}=fixture();
  await assert.rejects(load()({...input,bytes:bytes.slice(1)}));assert.equal(state.events.length,0);
  meta.checksumSha256='0'.repeat(64);await assert.rejects(load()(input));assert.equal(state.events.at(-1),'M29');
  const other=fixture();other.state.swap=true;await assert.rejects(other.load()(other.input));
  assert.equal(other.state.events.at(-1),'PUT');
});

test('missing BEFORE without consent only reads an existing exact transfer', async (t) => {
  const { load, input, state, missing, meta, sqlite } = fixture(t);
  await assert.rejects(load()(missing(false)), /crew_r4_locked_before_unreadable/);
  assert.deepEqual(state.events, []);
  assert.equal(sqlite.prepare('SELECT count(*) AS total FROM local_draft').get().total, 0);

  state.readError = true;
  await assert.rejects(load()(input), /read unavailable/);
  state.readError = false;
  await assert.rejects(load()(missing(false)), /crew_r4_locked_before_unreadable/);
  state.stage = 'VERIFIED';
  assert.deepEqual(await load()(missing(false)), { fileId: meta.id, fileVersion: meta.version });
  assert.deepEqual(state.events, ['M30', 'GET', 'GET', 'GET', 'M29']);
});

test('confirmed loss opens the original signed M30 and keeps its cancelled file identity without PUT', async (t) => {
  const { load, state, input, session, missing } = fixture(t);
  state.lostCreate = true;
  await assert.rejects(load()(missing()), /lost create/);
  state.lostCreate = false;
  const result = await load()(missing());
  assert.deepEqual(state.requests[0], state.requests[1]);
  assert.deepEqual(state.requests[1].body, {
    admissionId: input.admissionId, captureOriginId: input.captureOriginId,
    upload: { projectId: input.projectId, targetId: input.uploadTargetId, purpose: 'BEFORE', mediaType: input.mediaType,
      sizeBytes: bytes.length, checksumSha256: input.checksumSha256, fileName: input.captureOriginId + '.jpg' },
  });
  assert.deepEqual(state.events, ['M30', 'M30', 'GET', 'POST cancel', 'GET']);
  assert.deepEqual(result, { fileId: session.fileId, fileVersion: state.version, lostBefore: true });
});

test('unknown cancel result survives restart and reconciles the exact upload before any retry', async (t) => {
  const { load, state, missing, session, commitCancellation } = fixture(t);
  state.onCancel = () => {
    commitCancellation();
    state.readError = true;
    throw Error('lost cancel response');
  };
  await assert.rejects(load()(missing()), /read unavailable/);
  state.readError = false;
  state.onCancel = undefined;
  assert.deepEqual(await load()(missing()), { fileId: session.fileId, fileVersion: state.version, lostBefore: true });
  assert.deepEqual(state.events, ['M30', 'GET', 'POST cancel', 'GET', 'GET', 'POST cancel', 'GET']);

  const uncommitted = fixture(t);
  uncommitted.state.onCancel = () => { throw Error('offline before commit'); };
  await assert.rejects(uncommitted.load()(uncommitted.missing()), /offline before commit/);
  uncommitted.state.onCancel = undefined;
  await uncommitted.load()(uncommitted.missing());
  assert.deepEqual(uncommitted.state.events, ['M30', 'GET', 'POST cancel', 'GET', 'GET', 'POST cancel', 'GET']);
});

test('recorded cancel receipt survives restart even if its original M28 read failed', async (t) => {
  const { load, state, missing, session, commitCancellation } = fixture(t);
  state.onCancel = () => {
    state.readError = true;
    return commitCancellation();
  };
  await assert.rejects(load()(missing()), /read unavailable/);
  state.readError = false;
  assert.deepEqual(await load()(missing()), { fileId: session.fileId, fileVersion: state.version, lostBefore: true });
  assert.deepEqual(state.events, ['M30', 'GET', 'POST cancel', 'GET', 'GET']);
});

test('cancel conflict waits for verification and keeps only an exact verified M29 file', async (t) => {
  const { load, state, missing, meta } = fixture(t);
  state.onCancel = () => {
    state.stage = 'VERIFYING';
    throw Object.assign(Error('upload_not_cancellable'), { response: { status: 409 } });
  };
  state.onDelay = () => { state.stage = 'VERIFIED'; };
  assert.deepEqual(await load()(missing()), { fileId: meta.id, fileVersion: meta.version });
  assert.deepEqual(state.events, ['M30', 'GET', 'POST cancel', 'GET', 'GET', 'M29']);
  meta.sizeBytes++;
  await assert.rejects(load()(missing()), /crew_r4_file_not_verified/);
  assert.equal(state.events.filter(event => event === 'POST cancel').length, 1);
});

test('an unknown or mismatched cancellation cannot release evidence', async (t) => {
  for (const mismatch of ['otherFileId', 'otherUploadId']) {
    const { load, state, missing } = fixture(t);
    state[mismatch] = randomUUID();
    await assert.rejects(load()(missing()), /crew_r4_upload_mismatch/);
    assert.deepEqual(state.events, ['M30', 'GET']);
  }
  const wrongReceipt = fixture(t);
  wrongReceipt.state.onCancel = () => ({ ...wrongReceipt.commitCancellation(), id: randomUUID() });
  await assert.rejects(wrongReceipt.load()(wrongReceipt.missing()), /crew_r4_upload_mismatch/);
  assert.deepEqual(wrongReceipt.state.events, ['M30', 'GET', 'POST cancel']);

  for (const failureCode of ['upload_cancelled', 'multipart_restart_required']) {
    const { load, state, missing } = fixture(t);
    state.stage = 'FAILED';
    state.failureCode = failureCode;
    await assert.rejects(load()(missing()), /crew_r4_locked_before_unreadable/);
    assert.deepEqual(state.events, ['M30', 'GET']);
  }
  const unrelatedFailure = fixture(t);
  unrelatedFailure.state.onCancel = () => {
    unrelatedFailure.state.stage = 'FAILED';
    unrelatedFailure.state.failureCode = 'multipart_restart_required';
    throw Error('lost response to terminal failure');
  };
  await assert.rejects(unrelatedFailure.load()(unrelatedFailure.missing()), /crew_r4_locked_before_unreadable/);
  unrelatedFailure.state.onCancel = undefined;
  await assert.rejects(unrelatedFailure.load()(unrelatedFailure.missing()), /crew_r4_locked_before_unreadable/);
  assert.deepEqual(unrelatedFailure.state.events, ['M30', 'GET', 'POST cancel', 'GET', 'GET', 'POST cancel', 'GET']);
});

test('cancel response cannot authorize follow-up reads after account change or denial', async (t) => {
  const denied = fixture(t);
  denied.state.onCancel = () => { throw Object.assign(Error('forbidden'), { response: { status: 403 } }); };
  await assert.rejects(denied.load()(denied.missing()), /forbidden/);
  assert.deepEqual(denied.state.events, ['M30', 'GET', 'POST cancel']);

  const switched = fixture(t);
  switched.state.onCancel = () => {
    switched.state.current = false;
    return switched.commitCancellation();
  };
  await assert.rejects(switched.load()(switched.missing()), /changed/);
  assert.deepEqual(switched.state.events, ['M30', 'GET', 'POST cancel']);
});

test('CURRENT_CONDITION sends its own target and real bytes through M29', async (t) => {
  const { load, input, state, missing, meta } = fixture(t);
  const uploadTargetId = randomUUID();
  await assert.rejects(load()({ ...missing(), purpose: 'CURRENT_CONDITION' }), /crew_r4_capture_invalid/);
  await assert.rejects(load()({ ...missing(), lostBefore: { sizeBytes: 20 * 1024 * 1024 + 1, cancel: true } }),
    /crew_r4_capture_invalid/);
  assert.deepEqual(state.events, []);
  const result = await load()({ ...input, purpose: 'CURRENT_CONDITION', uploadTargetId });
  assert.equal(state.requests[0].body.upload.purpose, 'CURRENT_CONDITION');
  assert.equal(state.requests[0].body.upload.targetId, uploadTargetId);
  assert.deepEqual(state.parts, [...bytes]);
  assert.deepEqual(result, { fileId: meta.id, fileVersion: meta.version });
});

for(const count of [3,6,10]) test('R4 pool releases VERIFYING slots and preserves order for '+count+' photos',async()=>{
 const {runCrewR4Transfers:run}=fixture().load();
 const list=Array.from({length:count},(_,i)=>i),admissions=[],completed=[];
 let busy=0,peak=0,admitting=0,unblock;
 const waitForThird=new Promise(resolve=>{unblock=resolve;});
 const result=await run(list,async n=>{
  assert.equal(++admitting,1);admissions.push(n);await Promise.resolve();admitting--;
  return async()=>{ peak=Math.max(peak,++busy);if(n===0)await waitForThird;completed.push(n);if(n===2)unblock();busy--;return n; };
 },async records=>{assert.equal(completed.length,count);return records;});
 assert.deepEqual(admissions,list);assert.deepEqual(result,list);assert.equal(peak,2);
 assert.ok(completed.indexOf(2)<completed.indexOf(0));
});
test('separate Crew upload actions share two slots, including admission', async (t) => {
  const { runCrewR4Transfers: run } = fixture(t).load();
  const release = Array.from({ length: 3 }, () => Promise.withResolvers());
  const entered = Array.from({ length: 3 }, () => Promise.withResolvers());
  const admitted = [];
  const jobs = release.map((gate, index) => run([index], async value => {
    admitted.push(value);
    entered[value].resolve();
    return async () => { await gate.promise; return value; };
  }, async tickets => tickets[0]));
  try {
    await Promise.all(entered.slice(0, 2).map(gate => gate.promise));
    assert.deepEqual(admitted, [0, 1]);
    release[0].resolve();
    await entered[2].promise;
    assert.deepEqual(admitted, [0, 1, 2]);
  } finally {
    release.forEach(gate => gate.resolve());
    assert.deepEqual(await Promise.all(jobs), [0, 1, 2]);
  }
});

test('R4 M30 VERIFYING frees the slot, then M28 and M29 run without repeating PUT',async()=>{
 const {load,input,state}=fixture(),api=load(),metrics=[];
 state.pending=true;
 const ticket=await api.transferCrewR4Evidence({...input,measure:(stage,_ms,length)=>{if(stage==='put')metrics.push(length);}});
 assert.equal(ticket.status,'VERIFYING');
 assert.equal('bytes' in ticket,false);
 assert.deepEqual(metrics,[3,3,1]);
 state.stage='VERIFIED';
 const [result]=await api.verifyCrewR4Transfers([ticket],input.assertCurrent);
 assert.equal(result.fileVersion,'file-v');assert.deepEqual(state.parts,[...bytes]);
});

test('verification beyond the old limit stays bounded and resumes from acknowledged bytes',async()=>{
 const {load,input,state}=fixture(),api=load(),delays=[],acknowledged=[];
 state.pending=true;
 state.onDelay=delay=>delays.push(delay);
 const observed={...input,onAcknowledged:value=>acknowledged.push(value)};
 await assert.rejects(api(observed),/crew_r4_verification_pending/);
 assert.deepEqual(delays,[1000,2000,4000,6000,8000]);
 assert.deepEqual(acknowledged,[0,3,6,7]);
 assert.equal(state.events.includes('M29'),false);
 state.onDelay=()=>{state.stage='VERIFIED';};
 await load()(observed);
 assert.deepEqual(acknowledged,[0,3,6,7,7]);
 assert.deepEqual(state.parts,[...bytes]);
 assert.equal(state.completions.length,1);
 assert.equal(state.events.filter(event=>event==='M29').length,1);
});
