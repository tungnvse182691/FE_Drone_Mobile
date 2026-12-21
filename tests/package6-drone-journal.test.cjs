const { withTestFixture } = require('./helpers/test-fixture.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {randomUUID}=require('node:crypto');
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
function fixture(temp){
 const dir=temp.directory(),file=dir+'/journal.db';let disk;
 const open=()=>{disk=temp.openDatabase(file);disk.exec('CREATE TABLE IF NOT EXISTS local_draft(id TEXT PRIMARY KEY,kind TEXT,payload TEXT,created_at TEXT,updated_at TEXT)');};open();
 const db={getAllAsync:async(sql,...args)=>disk.prepare(sql).all(...args),runAsync:async(sql,...args)=>disk.prepare(sql).run(...args),withExclusiveTransactionAsync:async fn=>{disk.exec('BEGIN');try{await fn(db);disk.exec('COMMIT');}catch(e){disk.exec('ROLLBACK');throw e;}}};
 let state={user:{id:id(1),role_code:'DRONE_OPERATOR'},status:'AUTHENTICATED',token:'sid-A'},env='https://fixture.test';const listeners=[];
 let task={id:id(2),projectId:id(3),operatorId:id(1),scope:[{routeVersionId:id(4),segmentSetId:id(5),segmentIds:[id(6)],targetBand:'SURFACE'}],status:'NEW_ASSIGNED',version:'AAAAAAAAAAE='};
 let send=async()=>({data:{...task,status:'ACCEPTED',version:'AAAAAAAAAAI='},headers:{etag:'"AAAAAAAAAAI="'}}),reads=0;const posts=[];
 const client={defaults:{get baseURL(){return env;}},post:async(path,body,config)=>{const saved=disk.prepare("SELECT payload FROM local_draft WHERE kind='DRONE_TASK_COMMAND'").all();assert.equal(saved.length,1,'command saved before POST');posts.push({path,body,config});return send();}};
 const deps={'../offline/database':{openDatabase:()=>db,initDatabase:async()=>{}},'../store/auth':{useAuthStore:{getState:()=>state,subscribe:f=>{listeners.push(f);return()=>listeners.splice(listeners.indexOf(f),1);}}},'./authApi':{passwordSessionIdentity:token=>token?JSON.stringify([state.user?.id,token]):null},'./client':{apiClient:client},'expo-crypto':{randomUUID},'./droneApi':{getOperatorSurveyTaskDetailReal:async(taskId,signal,options)=>{assert.equal(options?.requireFreshEtag,true);reads++;return {data:task,etag:`"${task.version}"`};}}};
 const mod={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/droneTaskJournal.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:mod,exports:mod.exports,require:n=>{if(!deps[n])throw Error(n);return deps[n];},Date});
 return {api:mod.exports,posts,db,file,task,send:f=>send=f,change:patch=>{state={...state,...patch};listeners.slice().forEach(f=>f());},env:v=>env=v,reopen:()=>{disk.close();open();},rows:()=>disk.prepare('SELECT * FROM local_draft ORDER BY id').all()};
}
test('Drone task command is durable before POST, exact on explicit replay after reopen/relogin',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneTaskJournal(id(2));const c=await r.prepare('accept');
 f.send(async()=>{throw Error('timeout');});await assert.rejects(r.dispatch(c.key,true));const original=f.rows().find(x=>x.kind==='DRONE_TASK_COMMAND').payload;r.close();f.reopen();f.change({token:'sid-B'});
 const next=await f.api.openDroneTaskJournal(id(2));assert.equal((await next.read()).phase,'UNKNOWN_OUTCOME');
 f.send(async()=>({data:{...f.task,status:'ACCEPTED',version:'AAAAAAAAAAI='},headers:{etag:'"AAAAAAAAAAI="'}}));
 await next.dispatch(c.key,true);assert.deepEqual(f.posts[0],f.posts[1]);assert.equal(f.rows().find(x=>x.kind==='DRONE_TASK_COMMAND').payload,original);assert.equal((await next.read()).phase,'RECEIPT');next.close();
}));
test('Drone requires explicit confirmation and blocks new key or changed intent while pending',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneTaskJournal(id(2)),c=await r.prepare('decline','Cannot access');await assert.rejects(r.dispatch(c.key,false));assert.equal(f.posts.length,0);await assert.rejects(r.prepare('accept'));await assert.rejects(r.prepare('decline','Different'));r.close();
}));
test('Drone account/environment change and late response cannot acknowledge a command',withTestFixture('drone-journal', async temp => {
 for(const change of [f=>f.change({token:'sid-B'}),f=>f.env('https://other.test'),f=>f.change({user:{id:id(8),role_code:'DRONE_OPERATOR'}})]){
  const f=fixture(temp),r=await f.api.openDroneTaskJournal(id(2)),c=await r.prepare('accept');f.send(async()=>{change(f);return {data:{...f.task,status:'ACCEPTED',version:'AAAAAAAAAAI='},headers:{etag:'"AAAAAAAAAAI="'}};});await assert.rejects(r.dispatch(c.key,true));assert.ok(!f.rows().some(x=>x.payload.includes('RECEIPT')));r.close();
 }
}));
test('Drone wrong owner, stale/malformed version, invalid scope and non-new task cannot prepare',withTestFixture('drone-journal', async temp => {
 for(const patch of [{operatorId:id(7)},{version:'fake'}, {scope:[]},{status:'SUBMITTED'}]){const f=fixture(temp);Object.assign(f.task,patch);const r=await f.api.openDroneTaskJournal(id(2));await assert.rejects(r.prepare('accept'));assert.equal(f.posts.length,0);r.close();}
}));
test('Drone mismatched receipt and HTTP conflict stay unresolved and retain command',withTestFixture('drone-journal', async temp => {
 for(const result of [async()=>({data:{id:id(8)},headers:{etag:'"AAAAAAAAAAI="'}}),async()=>{throw {response:{status:412}};}]){const f=fixture(temp),r=await f.api.openDroneTaskJournal(id(2)),c=await r.prepare('accept');f.send(result);await assert.rejects(r.dispatch(c.key,true));assert.equal((await r.read()).phase,'UNKNOWN_OUTCOME');await assert.rejects(r.prepare('accept'));r.close();}
}));
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const capture=()=>()=>true;
test('Upload recovery inventory is scoped, durable and read only, with no local paths exposed',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneUploadJournal(id(2));
 const item=await r.prepare({kind:'dataset',projectId:id(3),body:{videoFileId:id(9)}});
 await r.update(item.key,{status:'DATASET_UNKNOWN'});r.close();f.reopen();
 const before=JSON.stringify(f.rows());
 const rows=await f.api.listDroneUploadRecovery();
 assert.equal(rows.length,1);assert.equal(rows[0].taskId,id(2));assert.equal(rows[0].status,'DATASET_UNKNOWN');
 assert.equal(rows[0].kind,'DRONE_DATASET_INTENT');assert.equal(rows[0].localUri,undefined);
 assert.equal(JSON.stringify(f.rows()),before);assert.equal(f.posts.length,0);
 f.env('https://other.test');assert.equal((await f.api.listDroneUploadRecovery()).length,0);f.env('https://fixture.test');
 f.change({user:{id:id(8),role_code:'DRONE_OPERATOR'}});assert.equal((await f.api.listDroneUploadRecovery()).length,0);
 f.change({user:{id:id(1),role_code:'DRONE_OPERATOR'},token:'sid-B'});
 assert.equal((await f.api.listDroneUploadRecovery()).length,1);
 await f.db.runAsync('UPDATE local_draft SET payload = ?',JSON.stringify({...item,status:'invented'}));
 await assert.rejects(f.api.listDroneUploadRecovery());assert.equal(f.rows().length,1);
}));

test('Warranty correction keeps the original dataset body, key and version across reopen', withTestFixture('drone-journal', async temp => {
 const f=fixture(temp);
 const plan={kind:'dataset',projectId:id(3),ifMatch:'"AAAAAAAAAAE="',body:{videoFileIds:[id(9)],recordedAt:'2026-11-06T00:00:00.000Z'}};
 let journal=await f.api.openDroneUploadJournal(id(2));
 const rejected=await journal.prepare(plan);
 const warranty={status:422,code:'survey_outside_warranty',field:'recordedAt'};
 await journal.update(rejected.key,{status:'FAILED',error:warranty});
 const corrected={...plan,body:{...plan.body,recordedAt:'2026-11-07T00:00:00.000Z'}};
 await assert.rejects(journal.prepare(corrected), /drone_upload_intent_pending/);
 await journal.update(rejected.key,{error:{...warranty,reconciled:true}});
 journal.close();
 f.reopen();
 journal=await f.api.openDroneUploadJournal(id(2));
 const equivalent = {...plan,body:{...plan.body,recordedAt:'2026-11-06T07:00:00+07:00'}};
 await assert.rejects(journal.prepare(equivalent), /drone_upload_intent_pending/);
 const next=await journal.prepare(corrected);
 assert.notEqual(next.key,rejected.key);
 const prior=(await journal.read('dataset')).find(item=>item.key===rejected.key);
 assert.equal(prior.body.recordedAt,plan.body.recordedAt);
 assert.equal(prior.ifMatch,plan.ifMatch);
 await assert.rejects(journal.update(prior.key,{ifMatch:'"AAAAAAAAAAI="'}), /drone_dataset_intent_immutable/);
 await assert.rejects(journal.prepare({...corrected,body:{...corrected.body,recordedAt:'2026-11-08T00:00:00.000Z'}}), /drone_upload_intent_pending/);
 journal.close();
}));
function panel(runtime){return screen('src/components/drone/DroneTaskCommandPanel.tsx',{exportName:'DroneTaskCommandPanel',props:{taskId:id(2),operation:'accept'},modules:{'../../api/droneTaskJournal':{openDroneTaskJournal:async()=>runtime},'../../hooks/useOperatorReadScope':{useOperatorReadScope:()=>({key:'scope',capture})},'../Button':{Button:'Button'},'../Card':{Card:'Card'}}});}
test('Recovery distinguishes interrupted part transport from a frozen completion command',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneUploadJournal(id(2));
 const item=await r.prepare({kind:'upload',projectId:id(3),localFileId:id(8),localUri:'file:///private.mp4',sizeBytes:4,checksumSha256:'a'.repeat(64),purpose:'SURVEY_VIDEO',mimeType:'video/mp4',body:{fileName:'private.mp4'}});
 await r.update(item.key,{status:'COMPLETE_UNKNOWN',error:{code:'part_transport_unknown'}});
 assert.equal((await f.api.listDroneUploadRecovery())[0].transportInterrupted,true);
 await r.update(item.key,{parts:[{partNumber:1,sizeBytes:4,etag:'"part"'}],completeRequest:{version:'AAAAAAAAAAE=',parts:[{partNumber:1,etag:'"part"'}],checksumSha256:'a'.repeat(64)}});
 assert.equal((await f.api.listDroneUploadRecovery())[0].transportInterrupted,false);
 r.close();assert.equal(f.posts.length,0);
}));
test('Upload recovery opens UNKNOWN for review without dispatch and collapses confirmed history',async()=>{
 let reads=0;
 const s=screen('src/components/drone/DroneUploadRecoveryList.tsx',{exportName:'DroneUploadRecoveryList',modules:{
  '../../api/droneTaskJournal':{listDroneUploadRecovery:async()=>{reads++;return [
   {taskId:id(2),key:id(7),kind:'DRONE_DATASET_INTENT',status:'DATASET_UNKNOWN',partCount:0},
   {taskId:id(3),key:id(8),kind:'DRONE_DATASET_INTENT',status:'DATASET_CONFIRMED',partCount:0}];}},
  '../../hooks/useOperatorReadScope':{useOperatorReadScope:()=>({key:'scope',capture})},'../Card':{Card:'Card'},
 }});
 s.render();await s.flush();assert.equal(reads,1);
 const row=s.nodes().find(n=>n.props.testID===`upload-recovery-${id(7)}`);assert.ok(row);
 assert.ok(!s.nodes().some(n=>n.props.testID===`upload-recovery-${id(8)}`));
 row.props.onPress();assert.deepEqual(s.nav,[`/(drone)/upload?taskId=${id(2)}`]);
 await s.tap('upload-history-toggle');await s.flush();assert.ok(s.nodes().some(n=>n.props.testID===`upload-recovery-${id(8)}`));
 s.unmount();
});
test('Recovery moves only verified files explicitly linked to a confirmed dataset into history',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneUploadJournal(id(2));
 const upload=await r.prepare({kind:'upload',projectId:id(3),localFileId:id(8),localUri:'file:///private.mp4',sizeBytes:4,checksumSha256:'a'.repeat(64),purpose:'SURVEY_VIDEO',mimeType:'video/mp4',body:{fileName:'private.mp4'}});
 await r.update(upload.key,{status:'VERIFIED',fileId:id(9)});
 const dataset=await r.prepare({kind:'dataset',projectId:id(3),body:{videoFileIds:[id(10)]}});
 await r.update(dataset.key,{status:'DATASET_CONFIRMED',receipt:{datasetId:id(11),surveyTaskId:id(2)}});
 assert.equal((await f.api.listDroneUploadRecovery()).find(row=>row.key===upload.key).includedInDataset,false);
 // Correct the isolated fixture payload to exercise matching membership without a new command.
 const row=f.rows().find(row=>row.kind==='DRONE_DATASET_INTENT');const value=JSON.parse(row.payload);value.body.videoFileIds=[id(9)];
 await f.db.runAsync('UPDATE local_draft SET payload = ? WHERE id = ?',JSON.stringify(value),row.id);
 assert.equal((await f.api.listDroneUploadRecovery()).find(row=>row.key===upload.key).includedInDataset,true);
 r.close();assert.equal(f.posts.length,0);
}));
test('Drone command panel saves intent first, sends only after explicit confirmation',async()=>{
 let sends=0,saved=null;const runtime={close(){},read:async()=>saved,prepare:async()=>{saved={command:{key:id(9),operation:'accept',payload:{}},phase:'PREPARED'};return saved.command;},dispatch:async(key,confirmed)=>{assert.equal(key,id(9));assert.equal(confirmed,true);sends++;saved={...saved,phase:'UNKNOWN_OUTCOME'};},readCurrent:async()=>({status:'NEW_ASSIGNED'})};
 const s=panel(runtime);s.render();await s.flush();await s.press('Chuẩn bị tiếp nhận nhiệm vụ');await s.flush();assert.equal(sends,0);
 await s.press('Xác nhận gửi');await s.flush();assert.equal(sends,1);s.unmount();
});

test('Drone PREPARED survives crash/reopen without automatic dispatch; read is not receipt',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneTaskJournal(id(2)),c=await r.prepare('decline','Weather');r.close();f.reopen();
 const next=await f.api.openDroneTaskJournal(id(2));assert.equal((await next.read()).phase,'PREPARED');
 await next.readCurrent();assert.equal((await next.read()).phase,'PREPARED');assert.equal(f.posts.length,0);
 f.send(async()=>({data:{...f.task,status:'REJECTED',version:'AAAAAAAAAAI='},headers:{etag:'"AAAAAAAAAAI="'}}));
 await next.dispatch(c.key,true);const original=f.rows().find(x=>x.kind==='DRONE_TASK_COMMAND').payload;
 await assert.rejects(next.dispatch(c.key,true));assert.equal(f.posts.length,1);next.close();f.reopen();
 const last=await f.api.openDroneTaskJournal(id(2));assert.equal((await last.read()).phase,'RECEIPT');assert.equal(f.rows().find(x=>x.kind==='DRONE_TASK_COMMAND').payload,original);last.close();
}));

test('Drone recovery discovery isolates actor/environment and validates retained outcomes',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneTaskJournal(id(2));await r.prepare('accept');r.close();
 let rows=await f.api.listDroneTaskCommands();assert.equal(rows.length,1);assert.equal(rows[0].taskId,id(2));
 f.env('https://other.test');assert.equal((await f.api.listDroneTaskCommands()).length,0);f.env('https://fixture.test');
 f.change({user:{id:id(8),role_code:'DRONE_OPERATOR'}});assert.equal((await f.api.listDroneTaskCommands()).length,0);
 f.change({user:{id:id(1),role_code:'DRONE_OPERATOR'},token:'sid-B'});assert.equal((await f.api.listDroneTaskCommands()).length,1);
 await f.db.runAsync("UPDATE local_draft SET payload = ? WHERE kind='DRONE_TASK_OUTCOME'",JSON.stringify({phase:'RECEIPT'}));
 await assert.rejects(f.api.listDroneTaskCommands());assert.equal(f.rows().length,2,'corrupt state is retained, not deleted');
}));

test('Drone runtime rejects closed/actor-bounced instances and simultaneous changed intents',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneTaskJournal(id(2));
 const pending=r.prepare('accept');await assert.rejects(r.prepare('decline','Reason'));await pending;
 f.change({user:{id:id(8),role_code:'DRONE_OPERATOR'}});f.change({user:{id:id(1),role_code:'DRONE_OPERATOR'}});
 await assert.rejects(r.read());r.close();await assert.rejects(r.read());assert.equal(f.posts.length,0);
}));

test('Drone panel drops a late journal read on unmount and never sends on mount',async()=>{
 const d=deferred();let closed=0,sends=0;
 const runtime={close(){closed++;},read:()=>d.promise,dispatch:()=>{sends++;}};
 const s=panel(runtime);s.render();await new Promise(r=>setImmediate(r));s.unmount();
 d.resolve({command:{key:id(9),payload:{reason:'private'},operation:'decline'},phase:'UNKNOWN_OUTCOME'});
 await new Promise(r=>setImmediate(r));assert.ok(closed>=1);assert.equal(sends,0);
});

test('Drone journal and shared panel runtime import graph has no cycle',()=>{
 const path=require('node:path'),edges=new Map();
 function visit(file){
  if(edges.has(file))return;
  const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
  const deps=[...js.matchAll(/require\(["']([^"']+)["']\)/g)].map(m=>m[1]).filter(p=>p.startsWith('.')).map(p=>{
   const base=path.resolve(path.dirname(file),p);return [base+'.ts',base+'.tsx',path.join(base,'index.ts')].find(p=>fs.existsSync(p));
  }).filter(Boolean);edges.set(file,deps);deps.forEach(visit);
 }
 visit(path.resolve('src/components/drone/DroneTaskCommandPanel.tsx'));
  for (const file of ['app/(drone)/log.tsx','app/(drone)/sync.tsx','app/(drone)/upload.tsx','src/components/drone/DroneDatasetReadbackPanel.tsx']) visit(path.resolve(file));
 const done=new Set(),stack=new Set();
 function dfs(file){assert.ok(!stack.has(file),'runtime cycle at '+file);if(done.has(file))return;stack.add(file);(edges.get(file)||[]).forEach(dfs);stack.delete(file);done.add(file);}
 edges.forEach((_,file)=>dfs(file));
});

test('Drone command panel can reopen failed storage without dispatch or losing saved command',async()=>{
 let opens=0,sends=0;
 const s=screen('src/components/drone/DroneTaskCommandPanel.tsx',{exportName:'DroneTaskCommandPanel',props:{taskId:id(2),operation:'accept'},modules:{
 '../../api/droneTaskJournal':{openDroneTaskJournal:async()=>{if(++opens===1)throw Error('storage');return {close(){},read:async()=>({command:{key:id(9),operation:'accept',payload:{}},phase:'UNKNOWN_OUTCOME'}),dispatch:async()=>sends++};}},
 '../../hooks/useOperatorReadScope':{useOperatorReadScope:()=>({key:'scope',capture})},'../Button':{Button:'Button'},'../Card':{Card:'Card'}
 }});
 s.render();await s.flush();await s.press('Thử mở lại lịch sử yêu cầu');await s.flush();assert.equal(opens,2);assert.equal(sends,0);assert.ok(s.nodes().some(n=>n.type==='Button'&&n.props.title==='Xác nhận gửi'));s.unmount();
});

test('Drone HTTP failures never issue a new key or infer success from a task GET',withTestFixture('drone-journal', async temp => {
 for(const status of [400,401,403,404,409,412,422,428,429,500,503]) {
  const f=fixture(temp),r=await f.api.openDroneTaskJournal(id(2)),c=await r.prepare('accept');
  const before=f.rows().find(row=>row.kind==='DRONE_TASK_COMMAND').payload;
  f.send(async()=>{throw {response:{status}};});await assert.rejects(r.dispatch(c.key,true));
  await r.readCurrent();assert.equal((await r.read()).phase,'UNKNOWN_OUTCOME');await assert.rejects(r.prepare('accept'));
  assert.equal(f.rows().find(row=>row.kind==='DRONE_TASK_COMMAND').payload,before);assert.equal(f.posts.length,1);r.close();
 }
}));

test('Drone recovery list links owned stored tasks without UUID input or dispatch',async()=>{
 let calls=0;
 const s=screen('src/components/drone/DroneTaskCommandPanel.tsx',{exportName:'DroneTaskRecoveryList',modules:{
  '../../api/droneTaskJournal':{listDroneTaskCommands:async()=>{calls++;return [{taskId:id(2),operation:'decline',phase:'UNKNOWN_OUTCOME'}];}},
  '../../hooks/useOperatorReadScope':{useOperatorReadScope:()=>({key:'scope',capture})},'../Button':{Button:'Button'},'../Card':{Card:'Card'}
 }});
 s.render();await s.flush();assert.equal(calls,1);
 const link=s.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityLabel?.includes('Chưa rõ kết quả'));assert.ok(link);
 link.props.onPress();assert.deepEqual(s.nav,[`/(drone)/request-detail?taskId=${id(2)}`]);
 assert.ok(!s.nodes().some(n=>n.type==='TextInput'));s.unmount();
});

test('Drone recovery separates pending actions from collapsed history and opens rows without replay',async()=>{
 const rows=[{taskId:id(2),operation:'accept',phase:'UNKNOWN_OUTCOME'},{taskId:id(3),operation:'decline',phase:'RECEIPT'}];
 const s=screen('src/components/drone/DroneTaskCommandPanel.tsx',{exportName:'DroneTaskRecoveryList',modules:{
  '../../api/droneTaskJournal':{listDroneTaskCommands:async()=>rows},
  '../../hooks/useOperatorReadScope':{useOperatorReadScope:()=>({key:'scope',capture})},'../Button':{Button:'Button'},'../Card':{Card:'Card'}
 }});
 s.render();await s.flush();
 assert.ok(s.nodes().some(n=>n.props.testID===`saved-task-${id(2)}`));
 assert.ok(!s.nodes().some(n=>n.props.testID===`saved-task-${id(3)}`));
 assert.ok(!s.nodes().some(n=>n.type==='Button'),'history uses list rows, not long outlined buttons');
 await s.tap('task-history-toggle');await s.flush();
 const row=s.nodes().find(n=>n.props.testID===`saved-task-${id(3)}`);assert.ok(row);
 assert.ok(row.props.style({pressed:false})[0].minHeight>=64);
 row.props.onPress();assert.deepEqual(s.nav,[`/(drone)/request-detail?taskId=${id(3)}`]);
 await s.tap('task-history-toggle');await s.flush();assert.ok(!s.nodes().some(n=>n.props.testID===`saved-task-${id(3)}`));s.unmount();
});

test('Drone panel locks double confirmation while original POST is unresolved',async()=>{
 const d=deferred();let sends=0;
 const saved={command:{key:id(9),operation:'accept',payload:{}},phase:'UNKNOWN_OUTCOME'};
 const s=panel({close(){},read:async()=>saved,dispatch:async()=>{sends++;await d.promise;}});
 s.render();await s.flush();const first=s.press('Xác nhận gửi');await s.press('Xác nhận gửi');assert.equal(sends,1);
 d.resolve();await first;await s.flush();s.unmount();
});

test('Drone separate runtimes cannot replay while the original transport is still running',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),first=await f.api.openDroneTaskJournal(id(2)),c=await first.prepare('accept');
 const second=await f.api.openDroneTaskJournal(id(2)),d=deferred();let started;
 const sending=new Promise(resolve=>{started=resolve;});
 f.send(async()=>{if(f.posts.length > 1) throw Error('duplicate_transport');started();return d.promise;});
 const pending=first.dispatch(c.key,true);await sending;
 // Closing a screen must not release a still-running transport lock.
 first.close();
 await assert.rejects(second.dispatch(c.key,true),/drone_command_busy/);
 assert.equal(f.posts.length,1);
 d.resolve({data:{...f.task,status:'ACCEPTED',version:'AAAAAAAAAAI='},headers:{etag:'"AAAAAAAAAAI="'}});
 await assert.rejects(pending,/drone_session_changed/);
 assert.equal((await second.read()).phase,'UNKNOWN_OUTCOME');
 f.send(async()=>({data:{...f.task,status:'ACCEPTED',version:'AAAAAAAAAAI='},headers:{etag:'"AAAAAAAAAAI="'}}));
 await second.dispatch(c.key,true);assert.equal(f.posts.length,2);assert.deepEqual(f.posts[0],f.posts[1]);second.close();
}));

test('Reassigned task readback cannot supersede PREPARED, UNKNOWN or RECEIPT after disk reopen and relogin',withTestFixture('drone-journal', async temp => {
 for(const phase of ['PREPARED','UNKNOWN_OUTCOME','RECEIPT']){
  const f=fixture(temp),first=await f.api.openDroneTaskJournal(id(2)),command=await first.prepare('accept');
  if(phase==='UNKNOWN_OUTCOME'){
   f.send(async()=>{throw Error('timeout after possible commit');});
   await assert.rejects(first.dispatch(command.key,true));
  }else if(phase==='RECEIPT')await first.dispatch(command.key,true);
  assert.equal((await first.read()).phase,phase);
  const retained=f.rows();first.close();f.reopen();f.change({token:'sid-new'});
  Object.assign(f.task,{status:'REASSIGNED',version:'AAAAAAAAAAM='});
  const next=await f.api.openDroneTaskJournal(id(2)),postCount=f.posts.length;
  assert.equal((await next.readCurrent()).status,'REASSIGNED');
  assert.equal((await next.read()).phase,phase,'latest GET is not an outcome proof');
  await assert.rejects(next.prepare('accept'),/drone_previous_command_requires_review/);
  await assert.rejects(next.prepare('decline','New assignment'),/drone_previous_command_requires_review/);
  assert.deepEqual(f.rows(),retained,'original command, session, version and receipt remain intact');
  assert.equal(f.posts.length,postCount,'read/reopen/prepare never dispatches');next.close();
 }
}));

test('Assignment to another operator cannot transfer or acknowledge the original command',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),first=await f.api.openDroneTaskJournal(id(2)),command=await first.prepare('accept');
 f.send(async()=>{throw Error('timeout');});await assert.rejects(first.dispatch(command.key,true));
 const retained=f.rows();Object.assign(f.task,{operatorId:id(8),status:'REASSIGNED',version:'AAAAAAAAAAM='});
 await assert.rejects(first.readCurrent(),/drone_task_source_invalid/);
 assert.equal((await first.read()).phase,'UNKNOWN_OUTCOME');first.close();f.reopen();
 f.change({user:{id:id(8),role_code:'DRONE_OPERATOR'},token:'sid-operator-B'});
 const other=await f.api.openDroneTaskJournal(id(2));
 assert.equal(await other.read(),null);assert.equal((await f.api.listDroneTaskCommands()).length,0);
 await assert.rejects(other.dispatch(command.key,true),/drone_command_not_dispatchable/);
 assert.deepEqual(f.rows(),retained);assert.equal(f.posts.length,1);other.close();
 f.change({user:{id:id(1),role_code:'DRONE_OPERATOR'},token:'sid-operator-A-new'});
 const original=await f.api.openDroneTaskJournal(id(2));assert.equal((await original.read()).command.key,command.key);
 assert.equal((await original.read()).phase,'UNKNOWN_OUTCOME');assert.deepEqual(f.rows(),retained);original.close();
}));

test('Fresh task journal accepts only actionable assigned states with valid source',withTestFixture('drone-journal', async temp => {
 for(const status of ['NEW_ASSIGNED','REASSIGNED','ACCEPTED','REJECTED','CANCELLED']){
  const f=fixture(temp);f.task.status=status;const runtime=await f.api.openDroneTaskJournal(id(2));
  if(['NEW_ASSIGNED','REASSIGNED'].includes(status)){
   const command=await runtime.prepare('accept');assert.equal(command.source.status,status);
   assert.equal((await runtime.read()).phase,'PREPARED');
  }else{
   await assert.rejects(runtime.prepare('accept'),/drone_task_not_actionable/);assert.equal(f.rows().length,0);
  }
  assert.equal(f.posts.length,0);runtime.close();
 }
}));
test('Drone upload journal persists immutable upload intent before any dispatcher exists and reuses same body',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneUploadJournal(id(2));
 const input={kind:'upload',projectId:id(3),localFileId:id(7),localUri:'file:///private/video.mp4',sizeBytes:4,checksumSha256:'a'.repeat(64),purpose:'SURVEY_VIDEO',mimeType:'video/mp4',body:{projectId:id(3),targetId:id(2),fileName:'video.mp4',mediaType:'video/mp4',sizeBytes:4,checksumSha256:'a'.repeat(64)}};
 const first=await r.prepare(input);assert.equal(first.status,'PREPARED');assert.equal(f.rows().length,1);assert.equal(f.rows()[0].kind,'DRONE_UPLOAD_INTENT');
 const same=await r.prepare(input);assert.equal(same.key,first.key);assert.equal(f.rows().length,1);
 await assert.rejects(r.prepare({...input,body:{...input.body,fileName:'changed.mp4'}}),/drone_upload_intent_pending/);
 await r.update(first.key,{status:'SESSION_CREATED',uploadId:id(8),fileId:id(9),version:'AAAAAAAAAAE='});r.close();f.reopen();f.change({token:'sid-B'});
 const next=await f.api.openDroneUploadJournal(id(2));const restored=(await next.read())[0];assert.equal(restored.key,first.key);assert.equal(restored.uploadId,id(8));assert.equal(restored.body.fileName,'video.mp4');assert.doesNotMatch(JSON.stringify(f.rows()),/presigned|bearer|token/i);next.close();
}));
test('Drone upload and dataset journals are isolated and reject credential or URL fields',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneUploadJournal(id(2));
 await assert.rejects(r.prepare({kind:'dataset',projectId:id(3),body:{authorization:'Bearer secret'}}),/sensitive/);
 await assert.rejects(r.prepare({kind:'dataset',projectId:id(3),body:{url:'https://signed.example'}}),/sensitive/);
 const d=await r.prepare({kind:'dataset',projectId:id(3),version:'AAAAAAAAAAE=',ifMatch:'"AAAAAAAAAAE="',body:{videoFileId:id(9),telemetryFileId:id(10)}});assert.equal(d.kind,'DRONE_DATASET_INTENT');
 r.close();f.env('https://other.test');const other=await f.api.openDroneUploadJournal(id(2));assert.equal((await other.read()).length,0);other.close();
}));
// Keep URL/session expiry scenarios deterministic as the real calendar advances.
// Scope the clock to this VM; other tests and production keep their real Date.
class UploadFixtureDate extends Date {
 constructor(...args){super(...(args.length ? args : ['2026-11-05T00:00:00Z']));}
 static now(){return Date.parse('2026-11-05T00:00:00Z');}
}
function loadUploadWorkflow(journalFactory, api={}, auth, wait=(fn)=>queueMicrotask(fn), options={}){
 const deps={'../store/auth':{useAuthStore:auth??{getState:()=>({token:'sid',status:'AUTHENTICATED',user:{id:id(1),role_code:'DRONE_OPERATOR'}}),subscribe:()=>()=>{}}},'./authApi':{passwordSessionIdentity:token=>token?JSON.stringify([auth?.getState().user?.id??id(1),token]):null},'./client':{apiClient:{defaults:{baseURL:'https://fixture.test'}}},'./droneTaskJournal':{openDroneUploadJournal:journalFactory},'./droneApi':{createOperatorUploadSessionReal:()=>{},getOperatorUploadSessionReal:()=>{},getOperatorUploadPartUrlsReal:()=>{},putUploadPartBytesDirect:()=>{},completeOperatorUploadReal:()=>{},getOperatorFileMetadataReal:()=>{},getOperatorDatasetReal:()=>{},getOperatorDatasetCoverageReal:()=>{},getOperatorSurveyTaskDetailReal:()=>{},...api}};
 const renewal={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/uploadPartUrlRenewal.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:renewal,exports:renewal.exports,Date:UploadFixtureDate});
 deps['./uploadPartUrlRenewal']=renewal.exports;
 const mod={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/droneDatasetWorkflow.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:mod,exports:mod.exports,require:n=>{if(!deps[n])throw Error(n);return deps[n];},Date:options.clock??UploadFixtureDate,Set,Map,JSON,AbortController,setTimeout:wait,clearTimeout:options.clearTimeout??clearTimeout,process:{env:{EXPO_PUBLIC_OPERATOR_VIDEO_PART_WORKERS:options.workers}},__DEV__:options.dev??false,console:options.console??{info(){}}});return mod.exports;
}
test('Drone upload orchestration persists before transport and distinguishes complete from verified',async()=>{
 const updates=[],intent={key:id(20),status:'PREPARED',uploadId:null,fileId:null,version:null,ifMatch:null};let prepared=false;
 const journalFactory=async()=>({prepare:async()=>{prepared=true;return {...intent};},update:async(k,p)=>{Object.assign(intent,p);updates.push(p);return {...intent};},close(){}});
 let completed=false;const calls=[];const workflow=loadUploadWorkflow(journalFactory);
 const transport={readTask:async()=>({data:{id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',version:'AAAAAAAAAAE='},etag:'"AAAAAAAAAAE="'}),createSession:async(p,k)=>{assert.equal(prepared,true);calls.push(['create',k]);return {id:id(21),fileId:id(22),status:'CREATED',partSizeBytes:2,expiresAt:'2026-11-06T00:00:00Z',version:'AAAAAAAAAAI='};},getSession:async()=>({id:id(21),fileId:id(22),status:completed?'VERIFIED':'CREATED',partSizeBytes:2,expiresAt:'2026-11-06T00:00:00Z',version:'AAAAAAAAAAI='}),getPartUrls:async()=>({parts:[{partNumber:1,url:'https://storage.example/part',expiresAt:'2026-11-06T00:00:00Z'}]}),putPart:async(url,bytes)=>{calls.push(['put',bytes.byteLength]);return 'etag-1';},complete:async()=>{completed=true;return ({id:id(21),fileId:id(22),status:'ACCEPTED',partSizeBytes:2,expiresAt:'2026-11-06T00:00:00Z',version:'AAAAAAAAAAI='});},getMetadata:async()=>({id:id(22),status:'VERIFIED',checksumSha256:'a'.repeat(64),mediaType:'video/mp4',sizeBytes:2,version:'AAAAAAAAAAQ='})};
 const result=await workflow.orchestrateDroneUpload({taskId:id(2),projectId:id(3),targetId:id(2),file:{id:id(5),uri:'file:///video.mp4',name:'video.mp4',sizeBytes:2,checksumSha256:'a'.repeat(64),purpose:'SURVEY_VIDEO',mediaType:'video/mp4'},openReader:async()=>async()=>Uint8Array.from([1,2])},transport);
 assert.equal(result.status,'VERIFIED');assert.deepEqual(calls.map(c=>c[0]),['create','put']);assert.deepEqual(updates.map(p=>p.status).filter(Boolean),['SESSION_CREATED','PARTS_IN_PROGRESS','COMPLETE_UNKNOWN','VERIFY_PENDING','VERIFIED']);
});
test('Drone upload complete timeout remains UNKNOWN and never claims VERIFIED',async()=>{
 const updates=[],intent={key:id(30),status:'PREPARED',uploadId:null,fileId:null,version:null,ifMatch:null};
 const journalFactory=async()=>({prepare:async()=>({...intent}),update:async(k,p)=>{Object.assign(intent,p);updates.push(p);return {...intent};},close(){}});const workflow=loadUploadWorkflow(journalFactory);let metadataCalls=0;
 const transport={readTask:async()=>({data:{id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',version:'AAAAAAAAAAE='},etag:'"AAAAAAAAAAE="'}),createSession:async()=>({id:id(31),fileId:id(32),status:'CREATED',partSizeBytes:2,expiresAt:'2026-11-06T00:00:00Z',version:'AAAAAAAAAAI='}),getSession:async()=>({id:id(31),fileId:id(32),status:'CREATED',partSizeBytes:2,expiresAt:'2026-11-06T00:00:00Z',version:'AAAAAAAAAAI='}),getPartUrls:async()=>({parts:[{partNumber:1,url:'https://storage.example/part',expiresAt:'2026-11-06T00:00:00Z'}]}),putPart:async()=> 'etag-1',complete:async()=>{throw {response:{status:503}}},getMetadata:async()=>{metadataCalls++;throw Error('must not verify')}};
 await assert.rejects(workflow.orchestrateDroneUpload({taskId:id(2),projectId:id(3),targetId:id(2),file:{id:id(5),uri:'file:///video.mp4',name:'video.mp4',sizeBytes:2,checksumSha256:'a'.repeat(64),purpose:'SURVEY_VIDEO',mediaType:'video/mp4'},openReader:async()=>async()=>Uint8Array.from([1,2])},transport));assert.equal(intent.status,'COMPLETE_UNKNOWN');assert.equal(metadataCalls,0);assert.equal(updates.at(-1).status,'COMPLETE_UNKNOWN');
});
test('Drone upload orchestration stops on changed assignment before journal or session mutation',async()=>{
 const workflow=loadUploadWorkflow(async()=>{throw Error('journal must not open');});let sessionCalls=0;
 const transport={readTask:async()=>({data:{id:id(2),projectId:id(3),operatorId:id(99),version:'AAAAAAAAAAE='},etag:'"AAAAAAAAAAE="'}),createSession:async()=>{sessionCalls++;throw Error('must not create');},getSession:async()=>{throw Error('must not read');},getPartUrls:async()=>{throw Error('must not read');},putPart:async()=>{throw Error('must not put');},complete:async()=>{throw Error('must not complete');},getMetadata:async()=>{throw Error('must not read');}};
 await assert.rejects(workflow.orchestrateDroneUpload({taskId:id(2),projectId:id(3),targetId:id(2),file:{id:id(5),uri:'file:///video.mp4',name:'video.mp4',sizeBytes:2,checksumSha256:'a'.repeat(64),purpose:'SURVEY_VIDEO',mediaType:'video/mp4'},openReader:async()=>async()=>Uint8Array.from([1,2])},transport),/drone_upload_assignment_changed/);assert.equal(sessionCalls,0);
});

function uploadScenario(initial={}, options={}) {
 const intent={key:id(40),status:'PREPARED',uploadId:null,fileId:null,version:null,ifMatch:null,parts:[],...initial};
 const calls=[];let phase='CREATED',v='AAAAAAAAAAI=';
 const openJournal=async()=>({prepare:async()=>({...intent}),update:async(k,p)=>{
  await options.beforeUpdate?.(p);Object.assign(intent,p);return {...intent};
 },close(){options.onClose?.();}});
 const restart=()=>loadUploadWorkflow(openJournal,{},options.auth,options.setTimeout,options);
 const workflow=restart();
 const session=()=>({id:id(41),fileId:id(42),status:phase,partSizeBytes:2,version:v,expiresAt:'2026-11-20T00:00:00Z'});
 const transport={readTask:async()=>({data:{id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',version:'AAAAAAAAAAE='},etag:'"AAAAAAAAAAE="'}),
 createSession:async(body,key)=>{calls.push(['create',key,body]);return session();},getSession:async()=>{calls.push(['get']);return session();},
 getPartUrls:async(uploadId,numbers)=>{v='AAAAAAAAAAM=';phase='UPLOADING';calls.push(['urls',numbers]);return {parts:numbers.map(partNumber=>({partNumber,url:'https://storage.example/part'+partNumber,expiresAt:'2026-11-20T00:00:00Z'}))};},
 putPart:async(url,bytes)=>{calls.push(['put',Array.from(bytes)]);return 'etag-'+bytes[0];},
 complete:async(uploadId,body,version,key)=>{calls.push(['complete',body,version,key]);assert.equal(version,v);assert.ok(intent.completeRequest,'command durable before POST');phase='VERIFIED';return session();},
 getMetadata:async()=>({id:id(42),status:'VERIFIED',checksumSha256:'a'.repeat(64),mediaType:'video/mp4',sizeBytes:5,version:'AAAAAAAAAAQ='})};
 const plan={taskId:id(2),projectId:id(3),targetId:id(2),file:{id:id(5),uri:'file:///video.mp4',name:'video.mp4',sizeBytes:5,checksumSha256:'a'.repeat(64),purpose:'SURVEY_VIDEO',mediaType:'video/mp4'},openReader:async()=>async(offset,length)=>Uint8Array.from([1,2,3,4,5].slice(offset,offset+length))};
 return {workflow,restart,transport,plan,calls,intent,set:(status,version=v)=>{phase=status;v=version;}};
}

for(const purpose of ['SURVEY_VIDEO','TELEMETRY']) test(`Operator ${purpose} verification survives workflow restart without writes`,async()=>{
 const f=uploadScenario({uploadId:id(41),fileId:id(42),status:'VERIFY_PENDING'});
 if(purpose==='TELEMETRY')Object.assign(f.plan.file,{purpose,mediaType:'application/x-subrip',name:'qa.srt'});
  f.plan.openReader=async()=>{assert.fail('verification does not need the local video');};
 f.transport.getMetadata=async()=>({id:id(42),status:'VERIFIED',checksumSha256:'a'.repeat(64),mediaType:f.plan.file.mediaType,sizeBytes:5,version:'AAAAAAAAAAQ='});
 f.set('VERIFYING');
 await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport),/drone_upload_verify_pending/);
 Object.assign(f.intent,{projectId:f.plan.projectId,localFileId:f.plan.file.id,localUri:f.plan.file.uri,sizeBytes:f.plan.file.sizeBytes,
  checksumSha256:f.plan.file.checksumSha256,purpose,mimeType:f.plan.file.mediaType,body:{targetId:f.plan.targetId,projectId:f.plan.projectId,
   fileName:f.plan.file.name,sizeBytes:f.plan.file.sizeBytes,checksumSha256:f.plan.file.checksumSha256,mediaType:f.plan.file.mediaType}});
 const restarted=loadUploadWorkflow(async()=>({read:async()=>[f.intent],prepare:async()=>assert.fail('status-only resume'),update:async(k,p)=>{Object.assign(f.intent,p);return {...f.intent};},close(){}}));
 f.plan.resumeVerificationKey=f.intent.key;
 f.transport.readTask=async()=>assert.fail('upload session endpoint independently authorizes reads');
 await assert.rejects(restarted.orchestrateDroneUpload(f.plan,f.transport),/drone_upload_verify_pending/);
 f.set('VERIFIED');assert.equal((await restarted.orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.equal(f.calls.filter(c=>['create','urls','put','complete'].includes(c[0])).length,0);
 assert.equal(f.intent.uploadId,id(41));assert.equal(f.intent.key,id(40));
});

test('Slow Operator verification has bounded backoff, one open and one Complete',async()=>{
 const f=uploadScenario();
 const delays=[];
 let opens=0, prepares=0, waiting=0, taskReads=0, metadataReads=0;
 const workflow=loadUploadWorkflow(async()=>{
  opens++;
  return {prepare:async()=>{prepares++;return {...f.intent};},update:async(k,p)=>{Object.assign(f.intent,p);return {...f.intent};},close(){}};
 },{},undefined,(fn,delay)=>{delays.push(delay);queueMicrotask(fn);});
 const readTask=f.transport.readTask,metadata=f.transport.getMetadata,complete=f.transport.complete;
 f.transport.readTask=async()=>{taskReads++;return readTask();};
 f.transport.getMetadata=async()=>{metadataReads++;return metadata();};
 f.transport.complete=async(...args)=>{await complete(...args);f.set('VERIFYING');};
 f.plan.onVerificationPending=()=>{waiting++;};
 await assert.rejects(workflow.orchestrateDroneUpload(f.plan,f.transport),/drone_upload_verify_pending/);
 assert.equal(f.intent.status,'VERIFY_PENDING');
 assert.deepEqual([opens,prepares,waiting,taskReads,metadataReads],[1,1,1,4,0]);
 assert.deepEqual(delays,[1000,2000,4000,...Array(7).fill(8000)]);
 assert.equal(f.calls.filter(([operation])=>operation==='get').length,13);
 assert.equal(f.calls.filter(([operation])=>operation==='complete').length,1);
 assert.equal(f.calls.filter(([operation])=>operation==='put').length,3);
});

for(const stop of ['pause','logout','reassignment','terminal','unexpected']) test(`Operator stops status polling after ${stop} without replay`,async()=>{
 const f=uploadScenario({uploadId:id(41),fileId:id(42),status:'VERIFY_PENDING',completeRequest:{version:'AAAAAAAAAAI=',parts:[],checksumSha256:'a'.repeat(64)}});
 const listeners=new Set(),state={token:'sid',status:'AUTHENTICATED',user:{id:id(1),role_code:'DRONE_OPERATOR'}};
 const auth={getState:()=>state,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}};
 let paused=false,reads=0;
 const workflow=loadUploadWorkflow(async()=>({prepare:async()=>({...f.intent}),update:async(k,p)=>{Object.assign(f.intent,p);return {...f.intent};},close(){}}),
  {},auth,(fn)=>{if(stop==='pause')paused=true;queueMicrotask(fn);});
 f.set(stop==='terminal'?'FAILED':stop==='unexpected'?'UPLOADING':'VERIFYING');
 const get=f.transport.getSession;
 const forbidden={response:{status:403}};
 f.transport.getSession=async()=>{
  reads++;
  if(reads===2&&stop==='reassignment')throw forbidden;
  if(reads===2&&stop==='logout'){state.status='ANONYMOUS';listeners.forEach(fn=>fn());}
  return get();
 };
 f.transport.getMetadata=async()=>assert.fail('no verified file');
 const expected={pause:/drone_upload_paused/,logout:/operator_session_changed/,reassignment:error=>error===forbidden,
  terminal:/drone_upload_failed/,unexpected:/drone_upload_completion_requires_review/};
 await assert.rejects(workflow.orchestrateDroneUpload({...f.plan,shouldPause:()=>paused},f.transport),expected[stop]);
 assert.equal(reads,['logout','reassignment'].includes(stop)?2:1);
 assert.equal(f.calls.filter(([operation])=>operation!=='get').length,0);
 assert.equal(f.intent.status,stop==='terminal'?'FAILED':'VERIFY_PENDING');
 assert.equal(listeners.size,0);
});

for(const [field,value] of [['checksumSha256','b'.repeat(64)],['version','']])test('Operator refuses invalid verified file metadata '+field,async()=>{
 const f=uploadScenario({uploadId:id(41),fileId:id(42),status:'VERIFY_PENDING'});
 f.set('VERIFIED');
 const metadata=f.transport.getMetadata;
 f.transport.getMetadata=async()=>({...await metadata(),[field]:value});
 await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport),/drone_upload_metadata_mismatch/);
 assert.equal(f.intent.status,'VERIFY_PENDING');
 assert.equal(f.intent.receipt,undefined);
 assert.deepEqual(f.calls,[['get']]);
});

for(const status of [401,403,409,412])test(`Operator part HTTP ${status} retains identity and confirmed parts`,async()=>{
 const f=uploadScenario({uploadId:id(41),fileId:id(42),status:'PARTS_IN_PROGRESS',parts:[{partNumber:1,sizeBytes:2,etag:'first-part'}]});
 f.set('UPLOADING');f.transport.putPart=async()=>{throw {response:{status}};};
 await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport));
 assert.equal(f.intent.uploadId,id(41));assert.equal(f.intent.fileId,id(42));assert.equal(f.intent.key,id(40));
 assert.equal(f.intent.parts[0].etag,'first-part');assert.equal(f.intent.parts.length,1);
 assert.equal(f.intent.error.status,status);assert.equal(f.calls.filter(c=>['create','complete'].includes(c[0])).length,0);
});
test('Operator storage diagnostics persist safely without changing command or uploaded parts',async()=>{
 for(const [input,expected] of [['SignatureDoesNotMatch','SignatureDoesNotMatch'],['AccessDenied','AccessDenied'],['secret-url-token','UNKNOWN']]){
  const f=uploadScenario({uploadId:id(41),fileId:id(42),status:'PARTS_IN_PROGRESS',parts:[{partNumber:1,sizeBytes:2,etag:'first-part'}]});
  f.set('UPLOADING');f.transport.putPart=async()=>{throw {response:{status:403},storageCode:input,request:{url:'secret-url-token'}};};
  await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport));
  assert.equal(f.intent.error.storageCode,expected);assert.equal(f.intent.status,'COMPLETE_UNKNOWN');
  assert.equal(f.intent.key,id(40));assert.equal(f.intent.uploadId,id(41));assert.equal(f.intent.parts[0].etag,'first-part');
  assert.ok(!JSON.stringify(f.intent.error).includes('secret-url-token'));
 }
});

test('Operator transfer uses server part size and fresh version after URL admission',async()=>{
 const f=uploadScenario(),readTask=f.transport.readTask;
 f.transport.readTask=async()=>{f.calls.push(['task']);return readTask();};
 assert.equal((await f.workflow.orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.deepEqual(f.calls.filter(c=>c[0]==='put').map(c=>c[1]),[[1,2],[3,4],[5]]);
 assert.deepEqual(f.calls.filter(c=>['task','create','put'].includes(c[0])).map(c=>c[0]),['task','create','task','put','task','put','task','put']);
 assert.equal(f.calls.find(c=>c[0]==='complete')[2],'AAAAAAAAAAM=');
});

for (const etag of [null, 'W/"AAAAAAAAAAE="', '"AAAAAAAAAAI="']) {
 test(`Operator rejects missing, weak or stale initial task ETag (${etag})`,async()=>{
  const f=uploadScenario(),readTask=f.transport.readTask;
  const workflow=loadUploadWorkflow(async()=>assert.fail('journal must stay closed'));
  f.transport.readTask=async()=>({...await readTask(),etag});
  f.plan.openReader=async()=>assert.fail('reader must stay closed');
  await assert.rejects(workflow.orchestrateDroneUpload(f.plan,f.transport),/drone_upload_assignment_changed/);
  assert.deepEqual(f.calls,[]);
 });
}

test('Operator pins the online task version and rejects drift even when the new ETag is strong',async()=>{
 const f=uploadScenario(),readTask=f.transport.readTask;
 let reads=0,prepared;
 const workflow=loadUploadWorkflow(async()=>({
  prepare:async input=>{prepared=input;return {...f.intent};},
  update:async(_key,patch)=>{Object.assign(f.intent,patch);return {...f.intent};},close(){},
 }));
 f.transport.readTask=async()=>{
  const current=await readTask();
  return ++reads===1?current:{data:{...current.data,version:'AAAAAAAAAAI='},etag:'"AAAAAAAAAAI="'};
 };
 await assert.rejects(workflow.orchestrateDroneUpload(f.plan,f.transport),/drone_upload_assignment_changed/);
 assert.equal(prepared.version,'AAAAAAAAAAE=');assert.equal(prepared.ifMatch,'"AAAAAAAAAAE="');
 assert.equal(reads,2);assert.equal(f.calls.some(([operation])=>['put','complete'].includes(operation)),false);
});

test('Operator stops before the next storage PUT if the server revokes the assignment', async () => {
 const f = uploadScenario();
 const readTask = f.transport.readTask;
 const putPart = f.transport.putPart;
 let reassigned = false;
 f.transport.readTask = async () => {
  const current = await readTask();
  return reassigned ? { data: { ...current.data, operatorId: id(99), status: 'REASSIGNED' }, etag: current.etag } : current;
 };
 f.transport.putPart = async (...args) => {
  const etag = await putPart(...args);
  reassigned = true;
  return etag;
 };
 await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan, f.transport), /drone_upload_assignment_changed/);
 assert.deepEqual(f.calls.filter(call => call[0] === 'put').map(call => call[1]), [[1, 2]]);
 assert.equal(f.calls.some(call => call[0] === 'complete'), false);
 assert.equal(f.intent.key, id(40));
 assert.equal(f.intent.uploadId, id(41));
 assert.equal(f.intent.parts.length, 1);
 assert.equal(f.intent.parts[0].etag, 'etag-1');
});

test('Operator resumes storage 403 with the same upload and retained part receipts',async()=>{
 const f=uploadScenario({status:'FAILED',uploadId:id(41),fileId:id(42),error:{status:403,code:'part_transport_unknown'},parts:[{partNumber:1,sizeBytes:2,etag:'etag-1'}]});
 const readTask=f.transport.readTask;let reads=0;
 f.transport.readTask=async()=>{reads++;return readTask();};
 f.set('UPLOADING');
 assert.equal((await f.workflow.orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.equal(f.calls.filter(c=>c[0]==='create').length,0);
 assert.deepEqual(f.calls.filter(c=>c[0]==='put').map(c=>c[1]),[[3,4],[5]]);
 assert.equal(reads,3,'one initial authority read plus the two missing parts');
 assert.equal(f.calls.find(c=>c[0]==='complete')[1].parts.length,3);
});

test('Operator verifies the private source before resuming and reads only the missing parts',async()=>{
 const receipts=[{partNumber:1,sizeBytes:2,etag:'etag-1'}];
 const f=uploadScenario({status:'PARTS_IN_PROGRESS',uploadId:id(41),fileId:id(42),parts:receipts});
 f.set('UPLOADING');
 const openReader=f.plan.openReader;
 let valid=false,opened=0;
 const ranges=[];
 f.plan.openReader=async()=>{
  opened++;
  if(!valid)throw Error('drone_file_content_changed');
  const readRange=await openReader();
  return async(offset,length)=>{ranges.push([offset,length]);return readRange(offset,length);};
 };
 await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport),/content_changed/);
 assert.deepEqual(f.intent.parts,receipts);
 assert.equal(f.calls.filter(c=>['create','urls','put','complete'].includes(c[0])).length,0);
 valid=true;
 assert.equal((await f.workflow.orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.equal(opened,2);
 assert.deepEqual(ranges,[[2,2],[4,1]]);
 assert.equal(f.intent.parts[0].etag,'etag-1');
 assert.equal(f.intent.uploadId,id(41));
});

test('Operator persists URL admission before POST and renews an expired admission with a new key',async()=>{
 const f=uploadScenario({uploadId:id(41),fileId:id(42),status:'PARTS_IN_PROGRESS',partUrlRequest:{generation:0,expiresAt:'2020-01-01T00:00:00Z'}});
 f.set('UPLOADING');const issued=[];
 const original=f.transport.getPartUrls;
 f.transport.getPartUrls=async(uploadId,numbers,k)=>{
  assert.equal(f.intent.partUrlRequest.generation,issued.length);
  issued.push(k);
  if(issued.length===1)throw {response:{status:409,data:{code:'upload_part_urls_expired',uploadId,partNumbers:numbers,expiresAt:'2020-01-01T00:00:00Z',serverTime:'2026-11-05T00:00:00Z',renewalAllowed:true,sessionStatus:'UPLOADING',reason:'receipt_expired'}}};
  return original(uploadId,numbers,k);
 };
 await f.workflow.orchestrateDroneUpload(f.plan,f.transport);
 assert.deepEqual(issued,[id(40)+':parts:0',id(40)+':parts:1']);
 assert.equal(f.intent.partUrlRequest.history[0].key,issued[0]);
});
test('Operator completion timeout retries immutable completion after GET without rePUT',async()=>{
 const f=uploadScenario(),complete=f.transport.complete;let first=true;
 f.transport.complete=async(...args)=>{if(first){first=false;f.calls.push(['lost-complete',args]);throw {response:{status:503}};}return complete(...args);};
 await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport));
 const saved=JSON.stringify(f.intent.completeRequest),puts=f.calls.filter(c=>c[0]==='put').length;
 await f.workflow.orchestrateDroneUpload(f.plan,f.transport);
 assert.equal(f.calls.filter(c=>c[0]==='put').length,puts);assert.equal(JSON.stringify(f.intent.completeRequest),saved);
 const [uploadId,body,version,key,signal]=f.calls.find(c=>c[0]==='lost-complete')[1];
 assert.equal(uploadId,id(41));
 assert.ok(signal instanceof AbortSignal);
 assert.deepEqual([body,version,key],f.calls.find(c=>c[0]==='complete').slice(1));
});
test('Operator lost completion already verified is read back without another write',async()=>{
 const f=uploadScenario();f.transport.complete=async()=>{f.set('VERIFIED');throw Error('lost response');};
 await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport));
 const before=f.calls.filter(c=>['create','urls','put'].includes(c[0])).length;
 assert.equal((await f.workflow.orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.equal(f.calls.filter(c=>['create','urls','put'].includes(c[0])).length,before);
});
test('Lost Complete and a later GET network failure preserve the same verification session',async()=>{
 const f=uploadScenario(),get=f.transport.getSession;
 let completeCalls=0;
 f.transport.complete=async()=>{
  completeCalls++;f.set('VERIFYING');throw Error('lost response');
 };
 await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport),/lost response/);
 assert.equal(f.intent.status,'COMPLETE_UNKNOWN');
 const command=JSON.stringify(f.intent.completeRequest);
 let checks=0;
 f.transport.getSession=async()=>{if(++checks===2)throw Error('network');return get();};
 await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport),/network/);
 assert.equal(f.intent.status,'VERIFY_PENDING');
 assert.equal(f.intent.uploadId,id(41));
 f.set('VERIFIED');
 assert.equal((await f.workflow.orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.equal(completeCalls,1);
 assert.equal(JSON.stringify(f.intent.completeRequest),command);
 assert.equal(f.calls.filter(([operation])=>operation==='put').length,3);
});
test('Operator verified video does not block a different video or enable a new telemetry upload',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneUploadJournal(id(2));
 const input={kind:'upload',projectId:id(3),localFileId:id(7),localUri:'file:///private/video.mp4',sizeBytes:4,checksumSha256:'a'.repeat(64),purpose:'SURVEY_VIDEO',mimeType:'video/mp4',body:{targetId:id(2),fileName:'video.mp4'}};
 const nextVideo={...input,localFileId:id(8),localUri:'file:///private/next.mp4',body:{targetId:id(2),fileName:'next.mp4'}};
 const video=await r.prepare(input);await assert.rejects(r.prepare(nextVideo),/pending/);
 await r.update(video.key,{status:'VERIFIED'});
 await assert.rejects(r.prepare({...input,localFileId:id(9),localUri:'file:///private/gps.srt',purpose:'TELEMETRY',mimeType:'application/x-subrip',body:{fileName:'gps.srt'}}),/drone_telemetry_new_upload_disabled/);
 assert.equal((await r.read('upload')).length,1);
 assert.notEqual((await r.prepare(nextVideo)).key,video.key);assert.equal((await r.read('upload')).length,2);r.close();
}));

test('Operator replays a legacy telemetry Create with the same retained body and key after restart',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),scenario=uploadScenario();
 const checksumSha256='a'.repeat(64),purpose='TELEMETRY',mediaType='application/x-subrip';
 const body={projectId:id(3),targetId:id(2),fileName:'gps.srt',mediaType,sizeBytes:5,checksumSha256};
 const retained={schema:1,key:id(40),kind:'DRONE_UPLOAD_INTENT',actor:id(1),environment:'https://fixture.test',session:JSON.stringify([id(1),'old-session']),taskId:id(2),
  projectId:id(3),localFileId:id(5),localUri:'file:///gps.srt',sizeBytes:5,checksumSha256,purpose,mimeType:mediaType,body,
  uploadId:null,fileId:null,version:'AAAAAAAAAAE=',ifMatch:'"AAAAAAAAAAE="',parts:[],status:'PREPARED',updatedAt:new Date().toISOString(),receipt:null,error:null};
 const rowId='drone-upload-v1:'+JSON.stringify([retained.environment,retained.actor,retained.taskId])+':'+retained.key;
 await f.db.runAsync('INSERT INTO local_draft VALUES (?,?,?,?,?)',rowId,retained.kind,JSON.stringify(retained),retained.updatedAt,retained.updatedAt);
 Object.assign(scenario.plan.file,{name:body.fileName,uri:retained.localUri,purpose,mediaType});
 const sent=[];
 scenario.transport.createSession=async(body,key)=>{sent.push([{...body},key]);throw Error('lost Create response');};
 const workflow=loadUploadWorkflow(f.api.openDroneUploadJournal);
 await assert.rejects(workflow.orchestrateDroneUpload(scenario.plan,scenario.transport),/lost Create response/);
 f.reopen();f.change({token:'sid-B'});
 const restarted=loadUploadWorkflow(f.api.openDroneUploadJournal);
 await assert.rejects(restarted.orchestrateDroneUpload({...scenario.plan,file:{...scenario.plan.file,uri:'file:///other.srt'}},scenario.transport),/drone_telemetry_new_upload_disabled/);
 await assert.rejects(restarted.orchestrateDroneUpload(scenario.plan,scenario.transport),/lost Create response/);
 assert.equal(sent.length,2);assert.deepEqual(sent[0],[{purpose,...body},retained.key]);assert.deepEqual(sent[1],sent[0]);
 assert.equal(f.rows().length,1);assert.equal(JSON.parse(f.rows()[0].payload).status,'COMPLETE_UNKNOWN');
}));

test('Operator keeps cancelled history and creates a new session only after confirmed cancellation',withTestFixture('drone-journal', async temp => {
 const f=fixture(temp),r=await f.api.openDroneUploadJournal(id(2));
 const input={kind:'upload',projectId:id(3),localFileId:id(7),localUri:'file:///private/video.mp4',sizeBytes:4,checksumSha256:'a'.repeat(64),purpose:'SURVEY_VIDEO',mimeType:'video/mp4',body:{targetId:id(2),fileName:'video.mp4'}};
 const first=await r.prepare(input);
 await r.update(first.key,{cancelRequest:{requestedAt:new Date().toISOString(),phase:'UNKNOWN'}});
 assert.equal((await r.prepare(input)).key,first.key);
 await r.update(first.key,{status:'FAILED',cancelRequest:{requestedAt:new Date().toISOString(),phase:'CONFIRMED'},error:{status:200,code:'upload_cancelled'}});
 const second=await r.prepare(input);
 assert.notEqual(second.key,first.key);assert.equal((await r.read('upload')).length,2);r.close();
}));

test('Operator pause retains uploaded part receipts and does not complete or create another session',async()=>{
 const f=uploadScenario();let pause=false;
 const put=f.transport.putPart;
 f.transport.putPart=async(...args)=>{const etag=await put(...args);pause=true;return etag;};
 f.plan.shouldPause=()=>pause;
 await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport),/drone_upload_paused/);
 assert.equal(f.intent.parts.length,1);assert.equal(f.calls.filter(c=>c[0]==='complete').length,0);
 pause=false;
 await f.workflow.orchestrateDroneUpload({...f.plan,shouldPause:()=>false},f.transport);
 assert.equal(f.calls.filter(c=>c[0]==='create').length,1);assert.equal(f.calls.filter(c=>c[0]==='put').length,3);
});

function parallelUpload(options={}) {
 const f=uploadScenario({}, {dev:true,...options});
 const open=f.plan.openReader;
 f.plan.openReader=async()=>Object.assign(await open(), {supportsParallelReads:true});
 return f;
}

function holdPartPuts(f) {
 const put=f.transport.putPart;
 const parts=[1,2,3].map(()=>({started:deferred(),response:deferred()}));
 const started=[];
 let active=0, peak=0;
 f.transport.putPart=async(url,...args)=>{
  const partNumber=Number(url.at(-1)), part=parts[partNumber-1];
  started.push(partNumber);
  active++;
  peak=Math.max(peak,active);
  part.started.resolve();
  try { await part.response.promise; return await put(url,...args); }
  finally { active--; }
 };
 return {parts,started,peak:()=>peak};
}

const drainMicrotasks=()=>new Promise(resolve=>setImmediate(resolve));
const receiptNumbers=parts=>Array.from(parts, part=>part.partNumber);

test('Two Operator PUTs merge out-of-order ACKs through one durable write queue',async()=>{
 const writing=deferred(), commit=deferred();
 const writes=[], progress=[], logs=[];
 let activeWrites=0;
 const f=parallelUpload({console:{info:(tag,line)=>logs.push([tag,JSON.parse(line)])},beforeUpdate:async patch=>{
  if(patch.status!=='PARTS_IN_PROGRESS')return;
  assert.equal(++activeWrites,1,'overlapping journal writes');
  writes.push(receiptNumbers(patch.parts));
  if(writes.length===1){writing.resolve();await commit.promise;}
  activeWrites--;
 }});
 f.plan.onProgress=bytes=>progress.push(bytes);
 const h=holdPartPuts(f);
 const upload=f.workflow.orchestrateDroneUpload(f.plan,f.transport);
 await Promise.all(h.parts.slice(0,2).map(part=>part.started.promise));
 assert.deepEqual(h.started,[1,2]);
 h.parts[1].response.resolve();
 await writing.promise;
 h.parts[0].response.resolve();
 await drainMicrotasks();
 assert.deepEqual(h.started,[1,2],'a worker slot opens only after durable ACK');
 assert.deepEqual(progress,[0]);
 assert.equal(f.calls.some(call=>call[0]==='complete'),false);
 commit.resolve();
 await h.parts[2].started.promise;
 h.parts[2].response.resolve();
 assert.equal((await upload).status,'VERIFIED');
 assert.equal(h.peak(),2);
 assert.deepEqual(writes,[[2],[1,2],[1,2,3]]);
 assert.deepEqual(progress,[0,2,4,5]);
 const completions=f.calls.filter(call=>call[0]==='complete');
 assert.equal(completions.length,1);
 assert.deepEqual(JSON.parse(JSON.stringify(completions[0][1].parts)),[
  {partNumber:1,etag:'etag-1'},{partNumber:2,etag:'etag-3'},{partNumber:3,etag:'etag-5'},
 ]);
 assert.equal(logs[0][0],'[OperatorTransfer]');
 assert.equal(logs[0][1].partNumber,2);
 assert.equal(logs[0][1].acknowledgedBytes,2);
 assert.equal(logs.at(-1)[1].peakInFlightPuts,2);
 assert.equal(logs.at(-1)[1].newAcknowledgedBytes,5);
 assert.ok(logs.at(-1)[1].uploadWallMs>=0);
 assert.doesNotMatch(JSON.stringify(logs),/storage\.example|etag-|sid/);
});

test('Operator flag admits three PUTs for one foreground video and completes once in part order',async()=>{
 const f=parallelUpload({workers:'3'}), h=holdPartPuts(f);
 const upload=f.workflow.orchestrateDroneUpload(f.plan,f.transport);
 await Promise.all(h.parts.map(part=>part.started.promise));
 assert.equal(h.peak(),3);
 const other={...f.plan,taskId:id(6),targetId:id(6)};
 await assert.rejects(f.workflow.orchestrateDroneUpload(other,{
  ...f.transport,readTask:async()=>assert.fail('second foreground must not dispatch'),
 }),/drone_upload_busy/);
 h.parts[2].response.resolve();
 h.parts[0].response.resolve();
 await drainMicrotasks();
 assert.deepEqual(receiptNumbers(f.intent.parts),[1,3]);
 assert.equal(f.calls.some(([operation])=>operation==='complete'),false);
 h.parts[1].response.resolve();
 assert.equal((await upload).status,'VERIFIED');
 const completions=f.calls.filter(([operation])=>operation==='complete');
 assert.equal(completions.length,1);
 assert.deepEqual(Array.from(completions[0][1].parts,part=>[part.partNumber,part.etag]),[
  [1,'etag-1'],[2,'etag-3'],[3,'etag-5'],
 ]);
});

for(const recover of [true,false]) test(`Operator retries HTTP 503 once for the same part (${recover?'success':'still unavailable'})`,async()=>{
 const delays=[], progress=[], attempts=[], reads=[];
 const f=parallelUpload({workers:'3',setTimeout:(fn,delay)=>{delays.push(delay);return setImmediate(fn);},clearTimeout:clearImmediate});
 const open=f.plan.openReader, send=f.transport.putPart;
 f.plan.openReader=async()=>{
  const read=await open();
  return Object.assign(async(offset,length)=>{reads.push([offset,length]);return read(offset,length);},{supportsParallelReads:true});
 };
 f.plan.onProgress=bytes=>progress.push(bytes);
 f.transport.putPart=async(url,bytes,...args)=>{
  const part=Number(url.at(-1));
  attempts.push({part,bytes});
  if(part===2 && (!recover || attempts.filter(attempt=>attempt.part===2).length===1)) throw {response:{status:503}};
  return send(url,bytes,...args);
 };
 const upload=f.workflow.orchestrateDroneUpload(f.plan,f.transport);
 if(recover) assert.equal((await upload).status,'VERIFIED');
 else await assert.rejects(upload,error=>error.response.status===503);
 assert.deepEqual(delays,[1000]);
 assert.deepEqual(reads,[[0,2],[2,2],[4,1]]);
 assert.deepEqual(attempts.map(attempt=>attempt.part),[1,2,3,2]);
 assert.equal(attempts[1].bytes,attempts[3].bytes);
 assert.deepEqual(progress,recover?[0,2,3,5]:[0,2,3]);
 assert.deepEqual(receiptNumbers(f.intent.parts),recover?[1,2,3]:[1,3]);
 assert.equal(f.calls.filter(([operation])=>operation==='complete').length,Number(recover));
});

test('Operator pause aborts an active PUT and a pending retry, then resume sends only missing parts',async()=>{
 const retryWaiting=deferred(), putWaiting=deferred(), durable=deferred();
 let retryCleared=false;
 const f=parallelUpload({workers:'3',setTimeout:(_fn,delay)=>{
  assert.equal(delay,1000);retryWaiting.resolve();return 'retry-timer';
 },clearTimeout:timer=>{assert.equal(timer,'retry-timer');retryCleared=true;},beforeUpdate:patch=>{
  if(patch.parts?.some(part=>part.partNumber===1))durable.resolve();
 }});
 const controller=new AbortController(), attempted=[];
 const send=f.transport.putPart;
 f.transport.putPart=async(url,bytes,type,signal)=>{
  const part=Number(url.at(-1));attempted.push(part);
  if(part===2)throw {response:{status:503}};
  if(part===3){
   putWaiting.resolve();
   await new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('transport aborted')),{once:true}));
  }
  return send(url,bytes,type,signal);
 };
 const paused=assert.rejects(f.workflow.orchestrateDroneUpload({...f.plan,signal:controller.signal},f.transport),/drone_upload_paused/);
 await Promise.all([retryWaiting.promise,putWaiting.promise,durable.promise]);
 controller.abort();
 await paused;
 assert.ok(retryCleared);
 assert.deepEqual(attempted,[1,2,3]);
 assert.deepEqual(receiptNumbers(f.intent.parts),[1]);
 assert.equal(f.calls.some(([operation])=>operation==='complete'),false);
 f.transport.putPart=async(url,...args)=>{attempted.push(Number(url.at(-1)));return send(url,...args);};
 assert.equal((await f.restart().orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.deepEqual(attempted,[1,2,3,2,3]);
 assert.equal(f.calls.filter(([operation])=>operation==='create').length,1);
 assert.equal(f.calls.filter(([operation])=>operation==='complete').length,1);
});

test('Operator pause at the durable Complete boundary blocks POST until explicit resume',async()=>{
 const controller=new AbortController();
 const f=parallelUpload({workers:'3',beforeUpdate:patch=>{
  if(patch.completeRequest)controller.abort();
 }});
 await assert.rejects(f.workflow.orchestrateDroneUpload({...f.plan,signal:controller.signal},f.transport),/drone_upload_paused/);
 assert.ok(f.intent.completeRequest);
 assert.deepEqual(receiptNumbers(f.intent.parts),[1,2,3]);
 assert.equal(f.calls.some(([operation])=>operation==='complete'),false);
 assert.equal((await f.restart().orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.equal(f.calls.filter(([operation])=>operation==='put').length,3);
 assert.equal(f.calls.filter(([operation])=>operation==='complete').length,1);
});

for(const stop of ['timeout','pause','journal write']) test('Parallel Operator drains sibling PUT before '+stop+' recovery',async()=>{
 const writeFailed=deferred();
 let paused=false, closed=0, rejectAck=stop==='journal write';
 const f=parallelUpload({onClose:()=>closed++,beforeUpdate:async patch=>{
  if(rejectAck&&patch.status==='PARTS_IN_PROGRESS'&&patch.parts.some(part=>part.partNumber===2)){
   rejectAck=false;writeFailed.resolve();throw Error('fixture journal write failed');
  }
 }});
 f.plan.shouldPause=()=>paused;
 const originalPut=f.transport.putPart;
 const h=holdPartPuts(f);
 const upload=f.workflow.orchestrateDroneUpload(f.plan,f.transport);
 const expected=stop==='pause'?/drone_upload_paused/:stop==='timeout'?/fixture timeout/:/fixture journal write failed/;
 const rejected=assert.rejects(upload,expected);
 await Promise.all(h.parts.slice(0,2).map(part=>part.started.promise));
 if(stop==='pause'){
  paused=true;h.parts[1].response.resolve();
 }else if(stop==='timeout'){
  h.parts[1].response.reject(Error('fixture timeout'));
 }else{
  h.parts[1].response.resolve();
  await writeFailed.promise;
 }
 await drainMicrotasks();
 assert.equal(closed,0);
 assert.deepEqual(h.started,[1,2]);
 await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport),/drone_upload_busy/);
 h.parts[0].response.resolve();
 await rejected;
 assert.equal(closed,1);
 assert.equal(f.calls.some(call=>call[0]==='complete'),false);
 assert.deepEqual(receiptNumbers(f.intent.parts),stop==='pause'?[1,2]:[1]);
 if(stop==='timeout'){
  assert.equal(f.intent.status,'COMPLETE_UNKNOWN');
  assert.equal(f.intent.error.code,'part_transport_unknown');
 }
 const progress=[], sentAfterRestart=[];
 f.plan.onProgress=bytes=>progress.push(bytes);
 f.transport.putPart=async(url,...args)=>{sentAfterRestart.push(Number(url.at(-1)));return originalPut(url,...args);};
 paused=false;
 assert.equal((await f.restart().orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.equal(f.calls.filter(call=>call[0]==='create').length,1);
 assert.equal(f.calls.filter(call=>call[0]==='complete').length,1);
 assert.deepEqual(progress,stop==='pause'?[4,5]:[2,4,5]);
 assert.deepEqual(sentAfterRestart,stop==='pause'?[3]:[2,3]);
});

test('Parallel Operator expiry on both workers replays one URL issuance and renews once',async()=>{
 let now=UploadFixtureDate.now();
 class Clock extends UploadFixtureDate { static now(){return now;} }
 const expiresAt=new Date(now+1000).toISOString();
 const f=parallelUpload({clock:Clock});
 const open=f.plan.openReader;
 const firstReads=deferred();
 let reads=0;
 f.plan.openReader=async()=>{
  const read=await open();
  return Object.assign(async(...args)=>{
   if(++reads===2){now+=2000;firstReads.resolve();}
   await firstReads.promise;
   return read(...args);
  },{supportsParallelReads:true});
 };
 const getUrls=f.transport.getPartUrls, issued=[];
 f.transport.getPartUrls=async(uploadId,numbers,key)=>{
  issued.push([uploadId,[...numbers],key]);
  assert.equal(f.intent.partUrlRequest.key,key,'persist issuance before POST');
  if(issued.length===2)throw {response:{status:409,data:{code:'upload_part_urls_expired',uploadId,partNumbers:numbers,
   expiresAt,serverTime:new Date(now).toISOString(),renewalAllowed:true,sessionStatus:'UPLOADING',reason:'receipt_expired'}}};
  const result=await getUrls(uploadId,numbers,key);
  return issued.length===1?{parts:result.parts.map(part=>({...part,expiresAt}))}:result;
 };
 assert.equal((await f.workflow.orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.deepEqual(issued,[
  [id(41),[1,2,3],id(40)+':parts:0'],
  [id(41),[1,2,3],id(40)+':parts:0'],
  [id(41),[1,2,3],id(40)+':parts:1'],
 ]);
 assert.equal(f.intent.partUrlRequest.history.length,1);
});

for(const pause of [false,true]) test(`Parallel Operator rejects late ACKs after reassignment${pause?' while pausing':''}`,async()=>{
 const f=parallelUpload(), h=holdPartPuts(f);
 const controller=new AbortController();
 const readTask=f.transport.readTask, secondAuthority=deferred();
 let reads=0;
 f.transport.readTask=async()=>{
  const current=await readTask();
  if(++reads!==3)return current;
  await secondAuthority.promise;
  return {...current,data:{...current.data,operatorId:id(99)}};
 };
 const upload=assert.rejects(f.workflow.orchestrateDroneUpload({...f.plan,signal:controller.signal},f.transport),pause?/drone_upload_paused/:/drone_upload_assignment_changed/);
 await h.parts[0].started.promise;
 if(pause)controller.abort();
 secondAuthority.resolve();
 await drainMicrotasks();
 h.parts[0].response.resolve();
 await upload;
 assert.deepEqual(h.started,[1]);
 assert.equal(f.intent.parts.length,0);
 assert.equal(f.calls.some(call=>call[0]==='complete'),false);
});

for(const change of ['session','actor']) test('Parallel Operator drains after '+change+' changes without acknowledging into it',async()=>{
 const listeners=new Set();
 const state={token:'sid-A',status:'AUTHENTICATED',user:{id:id(1),role_code:'DRONE_OPERATOR'}};
 const auth={getState:()=>state,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}};
 const f=parallelUpload({auth}), h=holdPartPuts(f);
 const upload=assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport),/operator_session_changed/);
 await Promise.all(h.parts.slice(0,2).map(part=>part.started.promise));
 if(change==='actor')state.user={...state.user,id:id(99)};
 state.token='sid-B';
 listeners.forEach(fn=>fn());
 if(change==='session')await assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport),/drone_upload_busy/);
 h.parts[0].response.resolve();h.parts[1].response.resolve();
 await upload;
 assert.deepEqual(h.started,[1,2]);
 assert.equal(f.intent.parts.length,0);
 assert.equal(f.calls.some(call=>call[0]==='complete'),false);
 assert.equal(listeners.size,0);
});

for(const mode of ['production','legacy reader','telemetry','flag 1']) test('Operator uses sequential fallback for '+mode,async()=>{
 const f=parallelUpload({dev:mode!=='production',workers:mode==='flag 1'?'1':'3'}), h=holdPartPuts(f);
 if(mode==='legacy reader'){
  const open=f.plan.openReader;
  f.plan.openReader=async()=>Object.assign(await open(),{supportsParallelReads:false});
 }
 if(mode==='telemetry'){
  Object.assign(f.intent,{uploadId:id(41),fileId:id(42),status:'PARTS_IN_PROGRESS'});
  f.set('UPLOADING');
  Object.assign(f.plan.file,{name:'gps.srt',purpose:'TELEMETRY',mediaType:'application/x-subrip'});
  const metadata=f.transport.getMetadata;
  f.transport.getMetadata=async()=>({...await metadata(),mediaType:f.plan.file.mediaType});
 }
 const upload=f.workflow.orchestrateDroneUpload(f.plan,f.transport);
 for(let index=0;index<h.parts.length;index++){
  await h.parts[index].started.promise;
  await drainMicrotasks();
  assert.equal(h.started.length,index+1);
  h.parts[index].response.resolve();
 }
 assert.equal((await upload).status,'VERIFIED');
 assert.equal(h.peak(),1);
});

test('Parallel Operator reads VERIFIED after a lost Complete without re-sending any part',async()=>{
 const f=parallelUpload(), h=holdPartPuts(f);
 let completes=0;
 f.transport.complete=async()=>{
  assert.deepEqual(receiptNumbers(f.intent.completeRequest.parts),[1,2,3]);
  completes++;
  f.set('VERIFIED');
  throw Error('lost Complete response');
 };
 const upload=assert.rejects(f.workflow.orchestrateDroneUpload(f.plan,f.transport),/lost Complete response/);
 await Promise.all(h.parts.slice(0,2).map(part=>part.started.promise));
 h.parts[1].response.resolve();
 await h.parts[2].started.promise;
 h.parts[2].response.resolve();
 h.parts[0].response.resolve();
 await upload;
 const command=JSON.stringify(f.intent.completeRequest);
 assert.equal(f.intent.status,'COMPLETE_UNKNOWN');
 assert.equal((await f.restart().orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.equal(completes,1);
 assert.equal(JSON.stringify(f.intent.completeRequest),command);
 assert.deepEqual(h.started,[1,2,3]);
});

test('Operator persists a sparse ACK through SQLite reopen after a parallel PUT loses its response',withTestFixture('drone-journal',async temp=>{
 const db=fixture(temp),f=parallelUpload();
 const realWorkflow=()=>loadUploadWorkflow(db.api.openDroneUploadJournal,{},undefined,undefined,{dev:true});
 const open=f.transport.createSession, put=f.transport.putPart;
 let originalKey, completeCount=0;
 f.transport.createSession=async(body,key)=>{originalKey=key;return open(body,key);};
 const h=holdPartPuts(f);
 const interrupted=assert.rejects(realWorkflow().orchestrateDroneUpload(f.plan,f.transport),/connection reset/);
 await Promise.all(h.parts.slice(0,2).map(part=>part.started.promise));
 h.parts[0].response.reject(Error('connection reset'));
 await drainMicrotasks();
 h.parts[1].response.resolve();
 await interrupted;
 const diskIntent=()=>JSON.parse(db.rows().find(row=>row.kind==='DRONE_UPLOAD_INTENT').payload);
 assert.equal(diskIntent().status,'COMPLETE_UNKNOWN');
 assert.deepEqual(receiptNumbers(diskIntent().parts),[2]);
 db.reopen();
 const resumedParts=[];
 f.transport.putPart=async(url,...args)=>{
  resumedParts.push(Number(url.at(-1)));
  return put(url,...args);
 };
 f.transport.complete=async(uploadId,body,version,key)=>{
  const durable=diskIntent();
  assert.equal(uploadId,id(41));
  assert.equal(key,originalKey);
  assert.equal(durable.completeRequest.version,version);
  assert.deepEqual(receiptNumbers(body.parts),[1,2,3]);
  assert.equal(body.parts[1].etag,'etag-3');
  assert.equal(durable.parts.length,3);
  completeCount++;
  f.set('VERIFIED');
 };
 assert.equal((await realWorkflow().orchestrateDroneUpload(f.plan,f.transport)).status,'VERIFIED');
 assert.deepEqual(resumedParts,[1,3]);
 assert.equal(completeCount,1);
 assert.equal(db.rows().length,1);
}));

test('Operator transfer stops after session leaves and returns while task GET is pending',async()=>{
 const listeners=new Set(),state={token:'sid',status:'AUTHENTICATED',user:{id:id(1),role_code:'DRONE_OPERATOR'}};
 const auth={getState:()=>state,subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);}};
 let opened=0;
 const workflow=loadUploadWorkflow(async()=>{opened++;throw Error('must not open');},{},auth),f=uploadScenario();
 f.transport.readTask=async()=>{state.status='ANONYMOUS';listeners.forEach(f=>f());state.status='AUTHENTICATED';listeners.forEach(f=>f());return {data:{id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',version:'AAAAAAAAAAE='},etag:'"AAAAAAAAAAE="'};};
 await assert.rejects(workflow.orchestrateDroneUpload(f.plan,f.transport),/operator_session_changed/);assert.equal(opened,0);assert.equal(f.calls.length,0);assert.equal(listeners.size,0);
});

test('Operator accepts reordered GET scope in accept/decline receipts, never a changed or duplicate segment',withTestFixture('drone-journal',async temp=>{
 for(const operation of ['accept','decline']) for(const change of ['order','changed','duplicate']) {
  const f=fixture(temp), journal=await f.api.openDroneTaskJournal(id(2));
  const band=f.task.scope[0];band.segmentIds.push(id(7));f.task.scope.push({...band,targetBand:'LEFT_EDGE',segmentIds:[id(6)]});
  const command=await journal.prepare(operation,'Weather');
  const original=JSON.stringify(command);
  const scope=[f.task.scope[1],{...band,segmentIds:change==='order'?[id(7),id(6)]:change==='changed'?[id(8),id(6)]:[id(6),id(6)]}];
  f.send(async()=>({data:{...f.task,scope,status:operation==='accept'?'ACCEPTED':'REJECTED',version:'AAAAAAAAAAI='},headers:{etag:'"AAAAAAAAAAI="'}}));
  if(change==='order')await journal.dispatch(command.key,true);
  else await assert.rejects(journal.dispatch(command.key,true));
  const saved=await journal.read();assert.equal(saved.phase,change==='order'?'RECEIPT':'UNKNOWN_OUTCOME');
  assert.equal(JSON.stringify(saved.command),original);journal.close();
 }
}));
