const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { randomUUID, createHash } = require('node:crypto');
const ts = require('typescript');
const { harness } = require('./helpers/roadfe-screen.cjs');
const hash = b => createHash('sha256').update(b).digest('hex');
const bytes = Uint8Array.from([0, 171, 205, 255, 0, 1, 250]);
function fixture() {
  const initialVersion = 'AAAAAAAAAAE=';
  const state = { current: true, events: [], requests: [], completions: [], parts: [], stage: 'PENDING', version: initialVersion };
  const sqlite = new DatabaseSync(':memory:');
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
      assert.equal(id,session.id);state.events.push('GET');
      if(state.readError)throw Error('read unavailable');
      return {...session,fileId:state.otherFileId??session.fileId,status:state.stage,version:state.version};},
    requestCrewUploadPartUrls:async (id,[n],key)=>{
      state.events.push('URL'); assert.equal(id,session.id); assert.match(key,/^[a-f0-9-]{36}$/i);
      return {parts:[{partNumber:n,url:'https://storage.invalid/'+n,expiresAt:session.expiresAt}]};},
    putCrewUploadPartBytes:async (url,b,mime)=>{
      state.events.push('PUT');assert.equal(mime,input.mediaType);state.parts.push(...b);state.stage='UPLOADING';
      if(state.swap)state.current=false; return {etag:'part-'+url.slice(-1)};},
    completeCrewUpload:async (id,parts,checksum,version,key)=>{
      state.events.push('POST complete');assert.equal(id,session.id);assert.equal(checksum,hash(bytes));
      assert.deepEqual(parts,[1,2,3].map(n=>({partNumber:n,etag:'part-'+n})));
      assert.match(key,/^[a-f0-9-]{36}$/i);
      state.completions.push({id,parts,checksum,version,key});
      if(state.beforeComplete)state.beforeComplete();
      if(version!==state.version)throw Object.assign(Error('precondition failed'),{response:{status:412}});
      state.stage=state.pending?'VERIFYING':'VERIFIED';
      if(state.timeout)throw Error('lost response');return {...session,status:state.stage};},
    getCrewFileMetadata:async id=>{assert.equal(id,session.fileId);state.events.push('M29');return meta;},
  };
  const mocks = {
    './crewApi':crew, '../utils/uuid':{uuidv4:randomUUID}, './crewTaskR4BundleStore':{sha256BytesStrict:async b=>hash(b)},
    '../offline/database':{openDatabase:()=>db,initDatabase:async()=>{}},
    '../offline/upload-queue':{sameQueueIdentity:()=>state.current},
    './client':{apiClient:{post:async (path,body,config)=>{
      assert.equal(path,'/offline/uploads');state.events.push('M30');
      state.requests.push({body,key:config.headers['Idempotency-Key']});
      if(state.lostCreate)throw Error('lost create');return {data:session};}}},
  };
  function load() {
    const source=readFileSync('src/api/crewR4EvidenceUpload.ts','utf8');
    const code=ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});
    const out={};new Function('exports','require','setTimeout',code)(out,name=>{
      if(!mocks[name]) throw Error(name);return mocks[name];
    }, (callback, delay) => { state.onDelay?.(delay); callback(); });return Object.assign(out.uploadCrewR4Evidence,out);
  }
  return {state,input,meta,load,sqlite};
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
test('lost create survives reload with same UUID and body, changed capture cannot be replayed',async()=>{
  const {load,input,state}=fixture(); state.lostCreate=true;
  await assert.rejects(load()(input),/lost create/);state.lostCreate=false;
  await assert.rejects(load()({...input,purpose:'AFTER'}));assert.equal(state.requests.length,1);
  await load()(input);assert.deepEqual(state.requests[0],state.requests[1]);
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
test('R4 M30 VERIFYING frees the slot, then M28 and M29 run without repeating PUT',async()=>{
 const {load,input,state}=fixture(),api=load(),metrics=[];
 state.pending=true;
 const ticket=await api.transferCrewR4Evidence({...input,measure:m=>metrics.push(m)});
 assert.equal(ticket.status,'VERIFYING');
 assert.equal('bytes' in ticket,false);
 assert.equal(metrics.reduce((s,m)=>s+(m.putBytes||0),0),7);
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
