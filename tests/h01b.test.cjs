const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {randomUUID,createHash}=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
function load(deps,file='src/offline/upload-queue.ts'){const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{module:m,exports:m.exports,require:n=>n==='../../src/components/drone/appearance'?{operatorAppearance:{card:{borderColor:'#E8D9A8'}}}:deps[n]??{}});return m.exports;}
function harness(nativeSchema=false){const actor=randomUUID(),other=randomUUID();let state={token:'A',status:'AUTHENTICATED',user:{id:actor,role_code:'REPAIR_CREW'}};const raw=new DatabaseSync(':memory:');
raw.exec(nativeSchema?fs.readFileSync('src/offline/database.ts','utf8').match(/const DDL = `([\s\S]*?)`;/)[1]:`CREATE TABLE offline_outbox(id TEXT PRIMARY KEY,partition_id TEXT,kind TEXT,payload_b64 TEXT,checksum_sha256 TEXT,idempotency_key TEXT UNIQUE,task_id TEXT,expected_version TEXT,local_state TEXT,attempt INTEGER,next_attempt_at TEXT,last_error TEXT,created_at TEXT,updated_at TEXT); CREATE TABLE idempotency_keys(key TEXT PRIMARY KEY,operation_id TEXT,request_hash TEXT,response_status INTEGER,created_at TEXT,updated_at TEXT);CREATE TABLE wire_command(operation_id TEXT,partition_id TEXT,envelope_key TEXT,local_state TEXT,resource_id TEXT,resource_version TEXT,error_code TEXT,error_message TEXT,trace_id TEXT);`);
const db={getAllAsync:async(s,...a)=>raw.prepare(s).all(...a),runAsync:async(s,...a)=>raw.prepare(s).run(...a),withExclusiveTransactionAsync:async f=>{raw.exec('BEGIN');try{await f(db);raw.exec('COMMIT');}catch(e){raw.exec('ROLLBACK');throw e;}}};
let checksum=async s=>createHash('sha256').update(s).digest('hex');
const q=load({'../store/auth':{useAuthStore:{getState:()=>state}},'../api/authApi':{passwordSessionIdentity:t=>t?JSON.stringify([state.user.id,t]):null},'../api/client':{apiClient:{defaults:{baseURL:'http://fixture/api/v1'}}},'./checksum':{generateChecksum:s=>checksum(s)},'../utils/uuid':{uuidv4:randomUUID},'../utils/base64':{encodeBase64Utf8:s=>Buffer.from(s).toString('base64'),decodeBase64Utf8:s=>Buffer.from(s,'base64').toString()},'../types/enums':{LocalState:{READY:'READY',PAUSED_RETRY:'PAUSED_RETRY',ACKED:'ACKED',CONFLICT:'CONFLICT',REJECTED:'REJECTED',BLOCKED_CONTRACT:'BLOCKED_CONTRACT',IN_FLIGHT:'IN_FLIGHT',UNKNOWN_OUTCOME:'UNKNOWN_OUTCOME'}}});
return {q,db,raw,actor,other,set:s=>state=s,state:()=>state,checksum:f=>checksum=f,login:id=>state={token:randomUUID(),status:'AUTHENTICATED',user:{id,role_code:'REPAIR_CREW'}}};}
test('H01B no dispatchable local default or manual adoption',()=>{const h=harness();assert.notEqual(h.q.getActivePartition(),'local');assert.throws(()=>h.q.setActivePartition('local'));h.set({token:null,user:null,status:'SIGNED_OUT'});assert.throws(()=>h.q.getActivePartition());});
test('H01B A rows hidden from B, A relogin recovers unchanged payload',async()=>{const h=harness(),id=await h.q.enqueue(h.db,'FIELD_SUBMISSION','{"real":true}');const partition=h.q.getActivePartition();h.login(h.other);assert.equal((await h.q.readQueue(h.db)).length,0);await h.q.retry(h.db,id);assert.equal((await h.q.getReceipts(h.db,id)).length,0);h.login(h.actor);assert.equal(h.q.getActivePartition(),partition);assert.equal((await h.q.readQueue(h.db))[0].id,id);assert.equal(h.raw.prepare('SELECT payload_b64 FROM offline_outbox WHERE id=?').get(id).payload_b64,Buffer.from('{"real":true}').toString('base64'));});
test('H01B legacy local row stays untouched and invisible',async()=>{const h=harness();h.raw.prepare('INSERT INTO offline_outbox(id,partition_id,local_state) VALUES(?,?,?)').run('old','local','READY');assert.equal((await h.q.readQueue(h.db)).length,0);let sent=0;await h.q.processQueue(h.db,async()=>sent++);assert.equal(sent,0);assert.equal(h.raw.prepare('SELECT local_state FROM offline_outbox').get().local_state,'READY');});
test('H01B switch while hashing never writes a row for B',async()=>{const h=harness();h.checksum(async()=>{h.login(h.other);return 'a'.repeat(64);});await assert.rejects(h.q.enqueue(h.db,'FIELD_SUBMISSION','{}'));assert.equal(h.raw.prepare('SELECT COUNT(*) n FROM offline_outbox').get().n,0);});
test('H01B queue worker cannot invoke uploader or manufacture ACK/receipt',async()=>{const h=harness();await h.q.enqueue(h.db,'INSPECTION_SUBMIT','{}');let sent=0;await h.q.processQueue(h.db,async()=>{sent++;return [{localState:'ACKED'}];});assert.equal(sent,0);assert.equal(h.raw.prepare('SELECT local_state FROM offline_outbox').get().local_state,'BLOCKED_CONTRACT');assert.equal(h.raw.prepare('SELECT COUNT(*) n FROM wire_command').get().n,0);await assert.rejects(h.q.updateOutboxState(h.db,'unknown','ACKED'));});
test('H01B session switch during select rejects old result',async()=>{const h=harness();await h.q.enqueue(h.db,'x','{}');const get=h.db.getAllAsync;h.db.getAllAsync=async(...a)=>{const rows=await get(...a);h.login(h.other);return rows;};await assert.rejects(h.q.readQueue(h.db));});
test('H01B null/corrupt checksum formats safely',()=>{const h=harness();for(const value of [null,undefined,{},42,'bad'])assert.equal(h.q.queueChecksumLabel(value),'SHA-256 chưa hợp lệ');assert.match(h.q.queueChecksumLabel('a'.repeat(64)),/aaaaaaaaaaaa/);});
test('H01B count/recovery reject arbitrary partition override',async()=>{const h=harness();await assert.rejects(h.q.countByState(h.db,'local'));await assert.rejects(h.q.recoverInFlight(h.db,'local'));});
test('H01B latest reload wins and unmount cancel suppresses result',async()=>{const h=harness();await h.q.enqueue(h.db,'x','{}');const reader=h.q.createQueueReader(h.q.currentQueueIdentity());let release,held=false;const get=h.db.getAllAsync;h.db.getAllAsync=async(...a)=>{const rows=await get(...a);if(a[0].startsWith('SELECT id,kind')&&!held){held=true;await new Promise(r=>release=r);}return rows;};const old=reader.read(h.db);while(!release)await new Promise(r=>setImmediate(r));assert.equal((await reader.read(h.db)).length,1);release();assert.equal(await old,null);held=false;release=null;const cancelled=reader.read(h.db);while(!release)await new Promise(r=>setImmediate(r));reader.cancel();release();assert.equal(await cancelled,null);});
test('H01B same actor role switch cannot see former role partition',async()=>{const h=harness();await h.q.enqueue(h.db,'x','{}');h.set({...h.state(),user:{...h.state().user,role_code:'DRONE_OPERATOR'}});assert.equal((await h.q.readQueue(h.db)).length,0);});
test('H01B enqueue switch during transaction rolls back intent and idempotency row',async()=>{const h=harness(),run=h.db.runAsync;h.db.runAsync=async(...a)=>{const result=await run(...a);h.login(h.other);return result;};await assert.rejects(h.q.enqueue(h.db,'x','{}'));assert.equal(h.raw.prepare('SELECT COUNT(*) n FROM offline_outbox').get().n,0);assert.equal(h.raw.prepare('SELECT COUNT(*) n FROM idempotency_keys').get().n,0);});
test('C10A historical states survive all read/blocked-dispatch calls byte-for-byte',async()=>{const h=harness();for(const state of ['ACKED','UNKNOWN_OUTCOME','IN_FLIGHT','CONFLICT','REJECTED','READY','WAITING_DEPENDENCIES','PAUSED_RETRY','BLOCKED_CONTRACT']){const id=await h.q.enqueue(h.db,'FIELD_START','{}');h.raw.prepare('UPDATE offline_outbox SET local_state=?,last_error=?,updated_at=? WHERE id=?').run(state,'original error','historical',id);}const before=h.raw.prepare('SELECT * FROM offline_outbox ORDER BY id').all();const rows=await h.q.readQueue(h.db);const ack=rows.find(r=>r.stored_status==='ACKED');assert.ok(ack);assert.equal(ack.status,'UNKNOWN_OUTCOME');assert.equal(ack.ack_verification,'UNVERIFIED_LEGACY');let sent=0;await h.q.processQueue(h.db,async()=>sent++);await h.q.retry(h.db,before[0].id);await h.q.quarantineQueue(h.db);await h.q.updateOutboxState(h.db,before[0].id,'BLOCKED_CONTRACT');assert.equal(await h.q.dequeue(h.db),null);assert.deepEqual(h.raw.prepare('SELECT * FROM offline_outbox ORDER BY id').all(),before);assert.equal(sent,0);assert.equal(h.raw.prepare('SELECT COUNT(*) n FROM wire_command').get().n,0);});
test('H01B counts and historical receipt reads are scoped on A/B/relogin',async()=>{const h=harness(),id=await h.q.enqueue(h.db,'x','{}'),partition=h.q.getActivePartition();h.raw.prepare('INSERT INTO wire_command(operation_id,partition_id,envelope_key,local_state) VALUES(?,?,?,?)').run(randomUUID(),partition,id,'UNKNOWN_OUTCOME');assert.equal((await h.q.getReceipts(h.db,id)).length,1);assert.equal((await h.q.countByState(h.db)).BLOCKED_CONTRACT,1);h.login(h.other);assert.equal(Object.keys(await h.q.countByState(h.db)).length,0);assert.equal((await h.q.getReceipts(h.db,id)).length,0);h.login(h.actor);assert.equal((await h.q.getReceipts(h.db,id)).length,1);});
test('H01B duplicate idempotency key cannot replace an earlier payload',async()=>{const h=harness(),key=randomUUID();await h.q.enqueue(h.db,'x','{"value":1}',{idempotencyKey:key});await assert.rejects(h.q.enqueue(h.db,'x','{"value":2}',{idempotencyKey:key}));assert.equal(h.raw.prepare('SELECT COUNT(*) n FROM offline_outbox').get().n,1);});
test('H01B signed-out, restored user without token, wrong role cannot read or write',async()=>{const h=harness();for(const s of [{token:null,status:'SIGNED_OUT',user:null},{...h.state(),token:null},{...h.state(),user:{id:h.actor,role_code:'REPORTER'}},{...h.state(),user:{id:h.actor,role_code:'REPAIR_CREW',must_change_password:true}}]){h.set(s);await assert.rejects(h.q.readQueue(h.db));await assert.rejects(h.q.enqueue(h.db,'x','{}'));}});

for (const role of ['crew', 'drone']) {
  test(`H01B ${role} Sync actual component guards role and renders corrupt checksum without dispatch`, async t => {
    const { screen } = require('./helpers/roadfe-screen.cjs');
    const h = harness();
    t.after(() => h.raw.close());
    const crew = role === 'crew';
    h.set({ ...h.state(), user: { id: h.actor, role_code: crew ? 'REPAIR_CREW' : 'DRONE_OPERATOR' } });
    const identity = h.q.currentQueueIdentity();
    const id = await h.q.enqueue(h.db, 'FIELD_SUBMISSION', '{"name":{}}');
    h.raw.prepare('UPDATE offline_outbox SET checksum_sha256=NULL WHERE id=?').run(id);
    const before = h.raw.prepare('SELECT * FROM offline_outbox').all();
    const calls = [];
    const unexpected = label => () => { calls.push(label); throw Error(`Unexpected ${label}`); };
    const readScope = { key: identity.scope, capture: () => () => h.q.sameQueueIdentity(identity) };
    const enums = load({}, 'src/types/enums.ts');
    let opens = 0;
    const modules = {
      '../../src/store/auth': { useAuthStore: select => select(h.state()) },
      '../../src/offline/database': { openDatabase: () => { opens++; return h.db; }, initDatabase: async () => {} },
      '../../src/offline/upload-queue': { ...h.q, processQueue: unexpected('dispatch'), retry: unexpected('retry') },
      '../../src/types/enums': enums,
      '../../src/constants/routes': load({ '../types/enums': enums }, 'src/constants/routes.ts'),
      '../../src/components/AppHeader': { AppHeader: 'AppHeader' },
      '../../src/components/Card': { Card: 'Card' },
      '../../src/components/crew/CrewLocalDraftPanel': { CrewLocalDraftPanel: 'CrewLocalDraftPanel' },
      '../../src/api/crewApi': load({
        './client': { apiClient: { get: unexpected('Crew GET'), post: unexpected('Crew POST') } },
        axios: { create: () => ({ put: unexpected('storage PUT') }) },
      }, 'src/api/crewApi.ts'),
      '../../src/api/crewOfflineJournal': { openOfflineJournal: async () => ({ list: async () => [] }) },
      '../../src/api/crewTaskR4BundleStore': { listStoredCrewR4TaskBundles: async () => [] },
      '../../src/api/crewR4WorkDraft': { listCrewR4WorkDraftRows: unexpected('bundle drafts') },
      '../../src/hooks/useCrewR4TaskFlow': { crewTaskFromR4Summary: unexpected('bundle mapping') },
      '../../src/hooks/useOperatorReadScope': { useOperatorReadScope: () => readScope },
    };
    const file = `app/(${role})/sync.tsx`;
    const wrapper = screen(file, { modules });
    t.after(wrapper.unmount);
    h.set({ ...h.state(), user: { id: h.actor, role_code: 'REPORTER' } });
    wrapper.render();
    assert.match(JSON.stringify(wrapper.nodes()), /Cần phiên/);
    assert.equal(opens, 0);
    h.set({ ...h.state(), user: { id: h.actor, role_code: identity.role } });
    wrapper.render();
    const name = crew ? 'CrewSyncContent' : 'DroneSyncContent';
    const content = wrapper.nodes().find(node => node.type?.name === name);
    assert.equal(content?.props.identity.partition, identity.partition);
    const props = { ...content.props };
    const view = screen(file, { modules, expose: name, exportName: name, props });
    t.after(view.unmount);
    const checksumWarning = crew ? /Cần kiểm tra tính toàn vẹn của hồ sơ/ : /SHA-256 chưa hợp lệ/;
    view.render();
    await view.flush();
    assert.doesNotMatch(JSON.stringify(view.nodes()), checksumWarning);
    const openHistory = view.nodes().find(node => crew
      ? node.props?.accessibilityLabel === 'Hồ sơ cũ cần đối soát'
      : node.props?.accessibilityState?.expanded === false);
    assert.ok(openHistory, 'retained history is available');
    openHistory.props.onPress();
    if (crew) {
      assert.deepEqual(JSON.parse(JSON.stringify(view.nav)), [{ pathname: '/(crew)/sync-details', params: { section: 'legacy' } }]);
      const route = screen('app/(crew)/sync-details.tsx', {
        params: view.nav[0].params, modules: { './sync': { default: 'CrewSyncScreen', __esModule: true } },
      });
      t.after(route.unmount);
      route.render();
      props.section = route.nodes().find(node => node.type === 'CrewSyncScreen')?.props.section;
      assert.equal(props.section, 'legacy');
    }
    view.render();
    await view.flush();
    assert.match(JSON.stringify(view.nodes()), checksumWarning);
    assert.ok(!fs.readFileSync(file, 'utf8').includes('/sync/batches'));
    assert.deepEqual(calls, []);
    assert.deepEqual(h.raw.prepare('SELECT * FROM offline_outbox').all(), before);
    assert.equal(h.raw.prepare('SELECT COUNT(*) n FROM wire_command').get().n, 0);
  });
}

test('C10A explicit crash recovery changes only own IN_FLIGHT, never ACK or unknown',async()=>{const h=harness();for(const state of ['IN_FLIGHT','UNKNOWN_OUTCOME','ACKED','CONFLICT']){const id=await h.q.enqueue(h.db,'FIELD_START','{}');h.raw.prepare('UPDATE offline_outbox SET local_state=?,updated_at=? WHERE id=?').run(state,'old',id);}const before=h.raw.prepare('SELECT * FROM offline_outbox').all();assert.equal(await h.q.recoverInFlight(h.db),1);for(const row of before){const after=h.raw.prepare('SELECT * FROM offline_outbox WHERE id=?').get(row.id);if(row.local_state==='IN_FLIGHT'){assert.equal(after.local_state,'UNKNOWN_OUTCOME');assert.equal(after.payload_b64,row.payload_b64);assert.equal(after.idempotency_key,row.idempotency_key);}else assert.deepEqual(after,row);}});
test('C10A local wire ACK without authenticated batch provenance never proves success',async()=>{const h=harness(),id=await h.q.enqueue(h.db,'FIELD_START','{}');h.raw.prepare('UPDATE offline_outbox SET local_state=? WHERE id=?').run('ACKED',id);h.raw.prepare('INSERT INTO wire_command(operation_id,partition_id,envelope_key,local_state,resource_id,resource_version) VALUES(?,?,?,?,?,?)').run(randomUUID(),h.q.getActivePartition(),id,'ACKED',randomUUID(),'AAAAAAAAB9E=');const row=(await h.q.readQueue(h.db))[0];assert.equal(row.stored_status,'ACKED');assert.equal(row.ack_verification,'UNVERIFIED_LEGACY');assert.equal(row.status,'UNKNOWN_OUTCOME');assert.equal((await h.q.getReceipts(h.db,id))[0].localState,'ACKED');assert.equal(h.raw.prepare('SELECT local_state FROM offline_outbox').get().local_state,'ACKED');});
test('C10A production SQLite DDL preserves lifecycle and unrelated journals/media',async()=>{const h=harness(true);h.raw.prepare('INSERT INTO local_draft VALUES(?,?,?,?,?)').run('repair-journal','T06','{"immutable":true}','old','old');h.raw.prepare('INSERT INTO media_assets(id,partition_id,uri_local,kind,size_bytes,bytes_uploaded,checksum_sha256,media_state,captured_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('photo',h.q.getActivePartition(),'file:///photo.jpg','BEFORE',1,0,'a'.repeat(64),'LOCAL_READY','old','old','old');for(const state of ['ACKED','UNKNOWN_OUTCOME','IN_FLIGHT','CONFLICT','REJECTED','READY']){const id=await h.q.enqueue(h.db,'FIELD_START','{"fixture":true}',{taskId:randomUUID(),expectedVersion:'AAAAAAAAB9E='});h.raw.prepare('UPDATE offline_outbox SET local_state=?,updated_at=? WHERE id=?').run(state,'old',id);}const before=h.raw.prepare('SELECT * FROM offline_outbox ORDER BY id').all(),journals=h.raw.prepare('SELECT * FROM local_draft').all(),media=h.raw.prepare('SELECT * FROM media_assets').all();await h.q.readQueue(h.db);await h.q.processQueue(h.db,()=>{throw Error('must not send');});await h.q.retry(h.db,before[0].id);assert.deepEqual(h.raw.prepare('SELECT * FROM offline_outbox ORDER BY id').all(),before);assert.deepEqual(h.raw.prepare('SELECT * FROM local_draft').all(),journals);assert.deepEqual(h.raw.prepare('SELECT * FROM media_assets').all(),media);});
