const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {randomUUID}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
function load(file,deps={}) {const module={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{module,exports:module.exports,console,require:n=>deps[n]??(n==='axios'?require('axios'): {})});return module.exports;}
function harness(){
 const identity={actor:randomUUID(),scope:'',environment:'http://fixture/api/v1',projectId:randomUUID()};identity.scope=JSON.stringify([identity.actor,'A']);let current=identity,posts=0,timeout=false;
 const raw=new DatabaseSync(':memory:');raw.exec('CREATE TABLE local_draft(id TEXT PRIMARY KEY,kind TEXT,payload TEXT,created_at TEXT,updated_at TEXT)');
 const port={getAllAsync:async(s,...a)=>raw.prepare(s).all(...a),runAsync:async(s,...a)=>raw.prepare(s).run(...a),withExclusiveTransactionAsync:async f=>{raw.exec('BEGIN');try{await f(port);raw.exec('COMMIT');}catch(e){raw.exec('ROLLBACK');throw e;}}};
 const api=load('src/api/crewApi.ts');
 const journal=load('src/api/crewReceivingDraft.ts',{'./crewApi':api,'../offline/database':{openDatabase:()=>port,initDatabase:async()=>{}}});
 const views = new Map();
 const view = () => {
   const sourceId = randomUUID();
   const request = {
     id: randomUUID(), projectId: identity.projectId, responsibleActorId: identity.actor, responsibleRole: 'RepairCrew',
     kind: 'CrewSupplement', sourceKind: 'RepairReview', sourceId, sourceVersion: sourceId.replaceAll('-', ''), scopeId: randomUUID(),
     requestedAt: '2026-12-18T08:59:00+00:00', waitingSeconds: 60, receivingState: 'Chưa xác nhận nhận',
     version: 'AAAAAAAAB9E=', acknowledgmentId: null, acknowledgedBy: null, acknowledgedAt: null,
     claimedDeviceAt: null, completedAt: null,
   };
   views.set(request.id, request);
   return request;
 };
 const receive = request => Object.assign(request, {
   acknowledgmentId: randomUUID(), acknowledgedBy: request.responsibleActorId, acknowledgedAt: '2026-12-18T09:00:00Z',
   receivingState: 'Đã nhận yêu cầu', waitingSeconds: 60, version: 'AAAAAAAAB9I=',
 });
 const calls = [];
 const runtime = {
   current: () => current, uuid: randomUUID, journal: i => journal.openReceivingJournal(i, () => current),
   http: {
     get: async path => {
       const request = views.get(path.split('/').at(-1));
       return { data: structuredClone(request), headers: { etag: `"${request.version}"` } };
     },
     post: async (...args) => {
       posts++;
       calls.push(structuredClone(args));
       if (timeout) throw Error('timeout');
       const request = views.get(args[0].split('/').at(-2));
       const row = JSON.parse(raw.prepare('SELECT payload FROM local_draft WHERE id LIKE ?').get(`%${request.id}%`).payload);
       assert.equal(row.key, args[2].headers['Idempotency-Key']);
       assert.equal(row.source.sourceId, request.sourceId);
       receive(request);
       return { data: structuredClone(request) };
     },
   },
 };
 const restart = () => load('src/api/crewReceivingWorkflow.ts', {
   './crewApi': api, './crewReceivingDraft': journal, 'expo-crypto': { randomUUID },
 });
 return { identity, view, views, raw, journal, runtime, workflow: restart(), restart, receive, calls, posts: () => posts,
   timeout: value => timeout = value, switch: (actor = identity.actor) => current = { ...identity, actor, scope: JSON.stringify([actor, 'B']) } };
}
test('H01A two requests have distinct durable keys and strong If-Match',async()=>{const h=harness();for(let i=0;i<2;i++){const v=h.view();await h.workflow.acknowledgeReceiving(h.identity,v.id,h.runtime);}assert.equal(h.posts(),2);assert.notEqual(h.calls[0][2].headers['Idempotency-Key'],h.calls[1][2].headers['Idempotency-Key']);assert.equal(h.calls[0][2].headers['If-Match'],'"AAAAAAAAB9E="');});
test('H01A timeout restart exact replay preserves body, key and version', async () => {
  const h = harness(), v = h.view();
  h.timeout(true);
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unknown_outcome/);
  assert.equal(stored(h).phase, 'PENDING');
  const restarted = h.restart();
  assert.equal((await restarted.readReceivingForAck(h.identity, v.id, h.runtime)).action, 'retry');
  assert.equal(h.posts(), 1);
  h.timeout(false);
  await restarted.acknowledgeReceiving(h.identity, v.id, h.runtime);
  assert.deepEqual(h.calls[0], h.calls[1]);
});
test('H01A timeout after commit readback confirms without second POST', async () => {
  const h = harness(), v = h.view(), post = h.runtime.http.post;
  h.runtime.http.post = async (...args) => { await post(...args); throw Error('timeout'); };
  await h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime);
  await h.restart().acknowledgeReceiving(h.identity, v.id, h.runtime);
  assert.equal(h.posts(), 1);
  assert.equal(stored(h).phase, 'CONFIRMED');
});
for(const field of ['projectId','responsibleActorId','responsibleRole'])test('H01A rejects wrong '+field,async()=>{const h=harness(),v=h.view();v[field]=randomUUID();await assert.rejects(h.workflow.acknowledgeReceiving(h.identity,v.id,h.runtime));assert.equal(h.posts(),0);});
test('H01A session change during read never posts',async()=>{const h=harness(),v=h.view(),get=h.runtime.http.get;h.runtime.http.get=async p=>{const r=await get(p);h.switch();return r;};await assert.rejects(h.workflow.acknowledgeReceiving(h.identity,v.id,h.runtime));assert.equal(h.posts(),0);});
test('H01A same actor relogin explicitly replays immutable old intent under guarded current session',async()=>{const h=harness(),v=h.view();h.timeout(true);await assert.rejects(h.workflow.acknowledgeReceiving(h.identity,v.id,h.runtime));h.switch();h.timeout(false);const i=h.runtime.current();await h.workflow.acknowledgeReceiving(i,v.id,h.runtime);assert.deepEqual(h.calls[0],h.calls[1]);assert.equal(h.raw.prepare('SELECT COUNT(*) n FROM local_draft').get().n,1);assert.equal(JSON.parse(h.raw.prepare('SELECT payload FROM local_draft').get().payload).identity.scope,h.identity.scope);});
function stored(h) { return JSON.parse(h.raw.prepare('SELECT payload FROM local_draft').get().payload); }

for (const code of ['concurrency_conflict', 'idempotency_key_reused', 'request_source_stale']) {
  test(`H01A 409/${code} blocks redispatch and preserves the first definitive rejection`, async () => {
    const h = harness(), v = h.view();
    const rejection = { response: { status: 409, data: { code } } };
    h.runtime.http.post = async (...args) => { h.calls.push(structuredClone(args)); throw rejection; };
    await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), error => error === rejection);
    const row = stored(h);
    assert.equal(row.phase, 'PENDING');
    assert.deepEqual(row.rejection, { status: 409, code, outcome: 'REJECTED' });
    for (const version of [v.version, 'AAAAAAAAB9I=']) {
      v.version = version;
      const restarted = h.restart();
      assert.equal((await restarted.readReceivingForAck(h.identity, v.id, h.runtime)).action, null);
      await assert.rejects(restarted.acknowledgeReceiving(h.identity, v.id, h.runtime),
        error => error.response?.data?.code === code);
      assert.deepEqual(stored(h), row);
    }
    assert.equal(h.calls.length, 1);
  });
}

test('H01A definitive rejection of an exact replay does not settle the previous timeout', async () => {
  const h = harness(), v = h.view();
  h.timeout(true);
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unknown_outcome/);
  h.runtime.http.post = async (...args) => {
    h.calls.push(structuredClone(args));
    throw { response: { status: 409, data: { code: 'request_source_stale' } } };
  };
  const restarted = h.restart();
  await assert.rejects(restarted.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unknown_outcome/);
  assert.equal(stored(h).phase, 'PENDING');
  assert.deepEqual(stored(h).rejection, { status: 409, code: 'request_source_stale', outcome: 'UNKNOWN_OUTCOME' });
  assert.deepEqual(h.calls[0], h.calls[1]);
  await assert.rejects(h.restart().acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unknown_outcome/);
  assert.equal(h.calls.length, 2);
  h.receive(v);
  v.completedAt = '2026-12-18T09:01:00Z';
  await h.restart().acknowledgeReceiving(h.identity, v.id, h.runtime);
  assert.equal(stored(h).phase, 'CONFIRMED');
  assert.deepEqual(stored(h).rejection, { status: 409, code: 'request_source_stale', outcome: 'UNKNOWN_OUTCOME' });
  assert.equal(h.calls.length, 2);
});

for (const [status, code] of [[412, 'precondition_failed'], [409, 'unknown_conflict'], [503, 'unavailable']]) {
  test(`H01A unrecognized ${status}/${code} remains unknown; changed ETag blocks replay`, async () => {
    const h = harness(), v = h.view();
    h.runtime.http.post = async (...args) => {
      h.calls.push(structuredClone(args));
      throw { response: { status, data: { code } } };
    };
    await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unknown_outcome/);
    assert.equal(stored(h).phase, 'PENDING');
    assert.equal(stored(h).rejection, undefined);
    v.version = 'AAAAAAAAB9I=';
    const restarted = h.restart();
    assert.equal((await restarted.readReceivingForAck(h.identity, v.id, h.runtime)).action, null);
    await assert.rejects(restarted.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_intent_version_changed/);
    assert.equal(h.calls.length, 1);
  });
}
test('H01A forged acknowledgment never confirms',async()=>{const h=harness(),v=h.view();v.acknowledgmentId=randomUUID();v.acknowledgedBy=randomUUID();await assert.rejects(h.workflow.acknowledgeReceiving(h.identity,v.id,h.runtime));assert.equal(h.posts(),0);});
test('H01A list validates cursor and project-owner data',async()=>{const h=harness(),v=h.view();let params;h.runtime.http.get=async(p,c)=>{params=c.params;return {data:{items:[v],continuation:v.id}};};const page=await h.workflow.listReceiving(h.identity,{after:v.id,limit:1},h.runtime);assert.equal(params.after,v.id);assert.equal(page.continuation,v.id);v.projectId=randomUUID();await assert.rejects(h.workflow.listReceiving(h.identity,{},h.runtime));assert.equal(h.posts(),0);});
test('H01A list rejects invalid query before HTTP and accepts genuine empty',async()=>{const h=harness();let reads=0;h.runtime.http.get=async()=>{reads++;return {data:{items:[],continuation:null}};};for(const params of [{limit:0},{limit:101},{after:'fake'},{scopeId:'fake'}])await assert.rejects(h.workflow.listReceiving(h.identity,params,h.runtime));assert.equal(reads,0);assert.equal((await h.workflow.listReceiving(h.identity,{},h.runtime)).items.length,0);});
test('H01A expired membership has no fallback or POST',async()=>{const h=harness();h.runtime.http.get=async()=>{throw {response:{status:403}};};await assert.rejects(h.workflow.listReceiving(h.identity,{},h.runtime));await assert.rejects(h.workflow.acknowledgeReceiving(h.identity,randomUUID(),h.runtime));assert.equal(h.posts(),0);});

test('H01A list checks saved source after restart using only one GET and preserves other receipts', async () => {
  const h = harness();
  const changed = h.view();
  const original = h.view();
  await h.workflow.acknowledgeReceiving(h.identity, changed.id, h.runtime);
  await h.workflow.acknowledgeReceiving(h.identity, original.id, h.runtime);
  changed.scopeId = randomUUID();
  let reads = 0;
  h.runtime.http.get = async () => {
    reads++;
    return { data: { items: [changed, original], continuation: null } };
  };
  const page = await h.restart().listReceiving(h.identity, {}, h.runtime);
  assert.equal(reads, 1);
  assert.equal(h.posts(), 2);
  assert.deepEqual(Array.from(page.needsReviewIds), [changed.id]);
});
test('H01A journal rejects changed body, version, key or source for the same intent', async () => {
  const h = harness(), v = h.view(), j = await h.runtime.journal(h.identity);
  const { kind, sourceKind, sourceId, sourceVersion, scopeId, requestedAt } = v;
  const c = { identity: h.identity, requestId: v.id, key: randomUUID(), version: v.version,
    body: { claimedDeviceAt: null }, phase: 'PENDING', source: { kind, sourceKind, sourceId, sourceVersion, scopeId, requestedAt } };
  await j.prepare(c);
  for (const changed of [{ ...c, key: randomUUID() }, { ...c, version: 'AAAAAAAAB9I=' },
    { ...c, body: { claimedDeviceAt: new Date().toISOString() } },
    { ...c, source: { ...c.source, scopeId: randomUUID() } }]) {
    await assert.rejects(j.prepare(changed));
  }
  assert.deepEqual(stored(h), c);
});
test('H01A no automatic POST on runtime creation/list/detail',async()=>{const h=harness(),v=h.view();await h.runtime.journal(h.identity);await h.workflow.readReceiving(h.identity,v.id,h.runtime);assert.equal(h.posts(),0);assert.equal(h.raw.prepare('SELECT COUNT(*) n FROM local_draft').get().n,0);});
test('H01A does not confirm a readback without the server ACK timestamp', async () => {
  const h = harness(), v = h.view();
  v.acknowledgmentId = randomUUID();
  v.acknowledgedBy = h.identity.actor;
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unconfirmed/);
  assert.equal(h.posts(), 0);
});
test('H01A does not replay an exact pending command after the request has closed', async () => {
  const h = harness(), v = h.view();
  h.timeout(true);
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime));
  v.completedAt = '2026-12-18T09:00:00Z';
  h.timeout(false);
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_request_closed/);
  assert.equal(h.posts(), 1);
  assert.equal(stored(h).phase, 'PENDING');
});
test('H01A does not acknowledge a partial server receipt containing only the timestamp', async () => {
  const h = harness(), v = h.view();
  v.acknowledgedAt = '2026-12-18T09:00:00Z';
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unconfirmed/);
  assert.equal(h.posts(), 0);
});
test('H01A preserves the POST failure when the independent readback is unavailable', async () => {
  const h = harness(), v = h.view();
  const originalGet = h.runtime.http.get;
  const postError = { response: { status: 409, data: { code: 'request_source_stale' } } };
  let posted = false;
  h.runtime.http.post = async () => { posted = true; throw postError; };
  h.runtime.http.get = async (...args) => {
    if (posted) throw Error('readback unavailable');
    return originalGet(...args);
  };
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), error => error === postError);
  assert.equal(stored(h).rejection.outcome, 'REJECTED');
});
test('H01A real discovery wrapper passes opaque cursor, handles zero/multiple projects',async()=>{let result={items:[],nextCursor:null,asOf:new Date().toISOString()},calls=[];const api=load('src/api/crewApi.ts',{'./client':{apiClient:{get:async(...a)=>{calls.push(a);return {data:result};}}}});assert.equal((await api.listCrewProjectsReal()).items.length,0);result={...result,items:[{projectId:randomUUID()},{projectId:randomUUID()}],nextCursor:'opaque'};assert.equal((await api.listCrewProjectsReal({cursor:'opaque',limit:1})).items.length,2);assert.equal(calls[1][0],'/projects');assert.equal(calls[1][1].params.cursor,'opaque');});
test('H01A two concurrent confirmations dispatch only once',async()=>{const h=harness(),v=h.view();let release;const original=h.runtime.http.get;h.runtime.http.get=async(...a)=>{await new Promise(r=>release=r);return original(...a);};const first=h.workflow.acknowledgeReceiving(h.identity,v.id,h.runtime);await new Promise(r=>setImmediate(r));await assert.rejects(h.workflow.acknowledgeReceiving(h.identity,v.id,h.runtime),/receiving_busy/);h.runtime.http.get=original;release();await first;assert.equal(h.posts(),1);});

test('H01A will not confirm an ACK against a different source', async () => {
  const h = harness(), v = h.view();
  const post = h.runtime.http.post;
  h.runtime.http.post = async (...args) => {
    const result = await post(...args);
    v.sourceKind = 'FieldReview';
    return result;
  };
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unknown_outcome/);
  await assert.rejects(h.restart().acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_intent_source_changed/);
  assert.equal(h.posts(), 1);
  assert.equal(JSON.parse(h.raw.prepare('SELECT payload FROM local_draft').get().payload).phase, 'PENDING');
});
test('H01A will not confirm a readback that arrives after a session switch', async () => {
  const h = harness(), v = h.view();
  const get = h.runtime.http.get;
  h.runtime.http.get = async (...args) => {
    const result = await get(...args);
    if (h.posts()) h.switch();
    return result;
  };
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_session_changed/);
  assert.equal(JSON.parse(h.raw.prepare('SELECT payload FROM local_draft').get().payload).phase, 'PENDING');
});

test('H01A readback after restart resolves a commit whose original readback was unavailable', async () => {
  const h = harness(), v = h.view(), get = h.runtime.http.get, post = h.runtime.http.post;
  h.runtime.http.post = async (...args) => { await post(...args); throw Error('timeout'); };
  h.runtime.http.get = async (...args) => {
    if (h.posts()) throw Error('offline');
    return get(...args);
  };
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unknown_outcome/);
  assert.equal(stored(h).phase, 'PENDING');
  h.runtime.http.get = get;
  const reconciled = await h.restart().readReceivingForAck(h.identity, v.id, h.runtime);
  assert.equal(reconciled.action, null);
  assert.equal(reconciled.view.acknowledgedBy, h.identity.actor);
  assert.equal(stored(h).phase, 'CONFIRMED');
  assert.equal(h.posts(), 1);
});

test('H01A no POST or mutation of a legacy pending journal without a verified source', async () => {
  const h = harness(), v = h.view();
  const command = { identity: h.identity, requestId: v.id, key: randomUUID(), version: v.version,
    body: { claimedDeviceAt: null }, phase: 'PENDING' };
  const rowId = `h01ack:${JSON.stringify([h.identity.environment, h.identity.actor, h.identity.projectId, v.id])}`;
  h.raw.prepare('INSERT INTO local_draft VALUES (?,?,?,?,?)').run(rowId, 'H01_RECEIVING_ACK', JSON.stringify(command), '', '');
  assert.deepEqual(stored(h), command);
  const restarted = h.restart();
  assert.equal((await restarted.readReceivingForAck(h.identity, v.id, h.runtime)).action, null);
  await assert.rejects(restarted.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_intent_source_missing/);
  assert.equal(h.posts(), 0);
  assert.deepEqual(stored(h), command);
});

test('H01A a different Crew account cannot read or replay the first actor’s pending intent', async () => {
  const h = harness(), v = h.view();
  h.timeout(true);
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unknown_outcome/);
  const row = stored(h);
  h.switch(randomUUID());
  const current = h.runtime.current();
  const journal = await h.runtime.journal(current);
  assert.equal(await journal.read(v.id), null);
  await assert.rejects(h.restart().acknowledgeReceiving(current, v.id, h.runtime), /receiving_owner_or_version_invalid/);
  assert.equal(h.posts(), 1);
  assert.deepEqual(stored(h), row);
});

test('H01A blocks changed source lineage before redispatch even when the ETag is unchanged', async () => {
  const h = harness(), v = h.view();
  h.timeout(true);
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unknown_outcome/);
  const row = stored(h);
  for (const change of [{ sourceKind: 'FieldReview' }, { scopeId: randomUUID() }, { requestedAt: '2026-12-18T08:58:00Z' },
    { sourceId: randomUUID(), sourceVersion: '541f050acd21436bab53891925bf2357' }]) {
    Object.assign(v, row.source, change);
    const detail = await h.restart().readReceivingForAck(h.identity, v.id, h.runtime);
    assert.equal(detail.action, null);
    assert.equal(detail.sourceChanged, true);
    assert.equal(detail.blocked.message, 'receiving_intent_source_changed');
    await assert.rejects(h.restart().acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_intent_source_changed/);
  }
  assert.equal(h.posts(), 1);
  assert.deepEqual(stored(h), row);
});

test('H01A requires correct read ETag even when the body looks valid', async () => {
  const h = harness(), v = h.view(), get = h.runtime.http.get;
  h.runtime.http.get = async (...args) => {
    const reply = await get(...args);
    reply.headers.etag = 'W/"AAAAAAAAB9E="';
    return reply;
  };
  await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_etag_invalid/);
  assert.equal(h.posts(), 0);
});

test('H01A closed requests can retain valid ACK evidence without admitting another POST', async () => {
  const h = harness(), v = h.view();
  assert.equal(h.workflow.assessReceivingAck(v, h.identity), 'PENDING');
  v.completedAt = '2026-12-18T09:01:00Z';
  assert.equal(h.workflow.assessReceivingAck(v, h.identity), 'CLOSED');
  h.receive(v);
  assert.equal(h.workflow.assessReceivingAck(v, h.identity), 'CLOSED_ACKNOWLEDGED');
  assert.equal((await h.workflow.readReceivingForAck(h.identity, v.id, h.runtime)).action, null);
  await h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime);
  assert.equal(h.posts(), 0);
});

test('H01A rejects malformed, foreign and contradictory server ACK fields', async () => {
  const h = harness(), v = h.view();
  h.receive(v);
  assert.equal(h.workflow.assessReceivingAck(v, h.identity), 'ACKNOWLEDGED');
  const accepted = { ...v };
  for (const change of [
    { acknowledgmentId: 'not-a-uuid' }, { acknowledgedAt: '2026-12-18' },
    { acknowledgedAt: '2026-02-30T09:00:00Z' }, { acknowledgedAt: '2026-12-18T08:58:59Z' },
    { acknowledgedAt: '2026-12-18T09:00:00' }, { acknowledgedBy: randomUUID() },
    { acknowledgedBy: null }, { acknowledgedBy: undefined }, { acknowledgmentId: null },
    { completedAt: '2026-12-18T08:59:59.9999999Z' }, { waitingSeconds: 600 },
    { sourceVersion: randomUUID().replaceAll('-', '') }, { sourceKind: 'ReviewBreach' },
    { kind: 'SupervisorEscalation' }, { scopeId: 'malformed' }, { receivingState: 'Chưa xác nhận nhận' },
  ]) {
    Object.assign(v, accepted, change);
    assert.equal(h.workflow.assessReceivingAck(v, h.identity), 'INCONSISTENT', JSON.stringify(change));
    assert.equal((await h.workflow.readReceivingForAck(h.identity, v.id, h.runtime)).action, null);
    await assert.rejects(h.workflow.acknowledgeReceiving(h.identity, v.id, h.runtime), /receiving_ack_unconfirmed/);
  }
  assert.equal(h.posts(), 0);
});
