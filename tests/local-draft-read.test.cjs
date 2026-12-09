const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {DatabaseSync}=require('node:sqlite');
const {harness:loadSource}=require('./helpers/roadfe-screen.cjs');
const {signedFieldTaskSource}=loadSource().load('src/api/crewFieldTaskRecovery.ts');
const identity={environment:'https://fixture.test',actor:'A',scope:JSON.stringify(['A','sid']),role:'REPAIR_CREW'};
const field={environment:identity.environment,actor:'A',scope:identity.scope,projectId:'project',taskId:'task',captures:[{uri:'private'}],measurements:[{}],command:{key:'not-for-view'}};
const fieldKey=d=>'t05b:'+JSON.stringify([d.environment,d.actor,d.projectId,d.taskId])+':'+JSON.stringify(d.scope);
const report={id:'report-local',ownerId:'A',provenance:{environment:identity.environment,session:identity.scope},description:'Saved description',photos:[{uri:'private'}],coords:null,submitRequested:true};
const reporterKey=d=>'reporter-pending-v3:reporter-v2:'+JSON.stringify([d.provenance.environment,d.ownerId,d.provenance.session]);
function harness(){
 const disk=new DatabaseSync(':memory:');disk.exec('CREATE TABLE local_draft(id TEXT PRIMARY KEY,kind TEXT,payload TEXT,updated_at TEXT)');let during=()=>{};
 const mod={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/offline/localDraftRead.ts','utf8'),{compilerOptions:{module:1}}).outputText,
 {module:mod,exports:mod.exports,require:name=>{
  if(name==='../api/crewOfflineJournal'){
   const journal={exports:{}};
   vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/crewOfflineJournal.ts','utf8'),{compilerOptions:{module:1}}).outputText,
    {module:journal,exports:journal.exports,require:()=>({}),Date});
   return journal.exports;
  }
  if(name==='../api/crewLocalDrafts')return {readRetainedCrewTaskPresentation:async()=>({taskCode:null,taskKind:null})};
  if(name==='../api/crewApi')return {validateCrewTaskDetail:(d,e,p,t,a)=>{if(d.id!==t||d.projectId!==p||d.assignedToUserId!==a||e!=='"'+d.version+'"')throw Error('bad_source');}};
  if(name==='../api/crewFieldTaskRecovery')return {signedFieldTaskSource};
  if(name==='../api/crewFieldDraft')return {decodeFieldDraft:JSON.parse};
  const db={getAllAsync:async(sql,...args)=>{during();return disk.prepare(sql).all(...args);},
   getFirstAsync:async(sql,...args)=>{during();return disk.prepare(sql).get(...args);},
   runAsync:async(sql,...args)=>{during();return disk.prepare(sql).run(...args);},
   withExclusiveTransactionAsync:async fn=>{disk.exec('BEGIN');try{await fn(db);disk.exec('COMMIT');}catch(e){disk.exec('ROLLBACK');throw e;}}};
  return {openDatabase:()=>db,initDatabase:async()=>{}};
 },Date});
 return {disk,load:mod.exports.loadLocalDraftSummaries,edit:mod.exports.openLocalCrewMeasurementDraft,save:mod.exports.saveLocalCrewMeasurementDraft,view:mod.exports.openLocalCrewSavedDraft,during:fn=>during=fn,
 put:(id,kind,d)=>disk.prepare('INSERT OR REPLACE INTO local_draft VALUES(?,?,?,?)').run(id,kind,JSON.stringify(d),'2026-11-24T00:00:00Z')};
}
test('cold Crew reads only exact-owned field drafts and exposes no dispatch payload or private file URI',async()=>{
 const h=harness();h.put(fieldKey(field),'T05B_FIELD',field);
 for(const bad of [{...field,actor:'B'},{...field,environment:'other'},{...field,scope:JSON.stringify(['A','old'])}])h.put(fieldKey(bad),'T05B_FIELD',bad);
 h.put('forged','T05B_FIELD',{...field,taskId:'forged'});h.put('corrupt','T05B_FIELD',null);
 const before=h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all();
 const rows=await h.load(identity,()=>true);assert.equal(rows.length,1);
 assert.equal(rows[0].reference,'task');assert.equal(rows[0].photoCount,1);assert.equal(rows[0].measurementCount,1);assert.equal(rows[0].hasCommand,true);
 assert.equal(rows[0].command,undefined);assert.equal(rows[0].scope,undefined);assert.equal(rows[0].uri,undefined);
 assert.deepEqual(h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all(),before);
});

test('cold Crew inventories signed journals with exact ownership, without leaking or replaying commands',async()=>{
 const h=harness(),actor='11111111-1111-4111-8111-111111111111';
 const owner={...identity,actor,scope:JSON.stringify([actor,'sid'])};
 const i={...owner,partition:'h01:'+JSON.stringify([owner.environment,actor,owner.role])};
 const record={schema:1,id:'22222222-2222-4222-8222-222222222222',identity:i,
  projectId:'33333333-3333-4333-8333-333333333333',path:'/projects/fixture/offline/sync',
  key:'private-command-key',body:JSON.stringify({privateEvidence:'not-for-view'}),proof:{kind:'signed-batch'},phase:'UNKNOWN_OUTCOME'};
 const key=d=>'c10bc:'+JSON.stringify([d.identity.environment,d.identity.actor,d.identity.role])+':'+d.id;
 h.put(key(record),'C10BC_IMMUTABLE_COMMAND_V1',record);
 for(const [n,change] of [{actor:'44444444-4444-4444-8444-444444444444'},{environment:'https://other.test'},{scope:'old'},{role:'DRONE_OPERATOR'}].entries()){
  const d={...record,id:`55555555-5555-4555-8555-55555555555${n}`,identity:{...i,...change}};
  h.put(key(d),'C10BC_IMMUTABLE_COMMAND_V1',d);
 }
 for(const [n,change] of [{phase:'ACKED'},{phase:'RECONCILED'},{schema:2},{body:'not-json'},{body:JSON.stringify({password:'forbidden'})}].entries()){
  const d={...record,id:`66666666-6666-4666-8666-66666666666${n}`,...change};h.put(key(d),'C10BC_IMMUTABLE_COMMAND_V1',d);
 }
 h.put('forged','C10BC_IMMUTABLE_COMMAND_V1',record);
 // Legacy online commands have no environment provenance: preserve, never adopt.
 h.put('t05a-field:'+actor+':project:task','T05A_FIELD_COMMAND',{actorId:actor,scope:owner.scope,projectId:'project',taskId:'task',phase:'pending'});
 const before=h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all();
 const rows=await h.load(owner,()=>true);assert.equal(rows.length,1);
 assert.equal(rows[0].reference,record.id);assert.equal(rows[0].referenceLabel,'Lệnh đồng bộ');
 assert.equal(rows[0].hasCommand,true);assert.equal(rows[0].photoCount,0);
 const exposed=JSON.stringify(rows);for(const secret of ['private-command-key','privateEvidence','UNKNOWN_OUTCOME','/projects/fixture','proof','receipt'])assert.ok(!exposed.includes(secret));
 assert.deepEqual(h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all(),before);
 assert.equal((await h.load({...owner,role:'REPORTER'},()=>true)).length,0);
});
test('cold Crew reads a saved FIELD accept/start/submission chain without touching the signed journal',async()=>{
 const h=harness(), guid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const actor=guid(1),projectId=guid(2),taskId=guid(3),assignmentId=guid(4),snapshotId=guid(5),deviceId=guid(6);
 const owner={...identity,actor,scope:JSON.stringify([actor,'sid'])};
 const record={schema:1,id:guid(7),identity:{...owner,partition:'h01:'+JSON.stringify([owner.environment,actor,owner.role])},
  projectId,path:`/projects/${projectId}/offline/sync`,key:'private-command-key',phase:'PREPARED',
  proof:{kind:'signed-field-batch',deviceId,registrationId:guid(8)},
  body:JSON.stringify({operations:['FIELD_ACCEPT','FIELD_START','FIELD_SUBMISSION'].map((kind,index)=>({
   kind,taskId,assignmentId,snapshotId,taskVersion:'fixture-version',originalActorId:actor,sourceDeviceId:deviceId,
   originId:guid(10+index),effectId:guid(10+index),dependencies:index?[guid(9+index)]:[],
  }))})};
 const key='c10bc:'+JSON.stringify([owner.environment,actor,owner.role])+':'+record.id;
 h.put(key,'C10BC_IMMUTABLE_COMMAND_V1',record);
 const before=h.disk.prepare('SELECT * FROM local_draft').all();
 const rows=await h.load(owner,()=>true);
 assert.equal(rows.length,1);
 assert.equal(rows[0].description,'Đã nhận và bắt đầu trên thiết bị. Chờ đồng bộ với máy chủ.');
 assert.equal(rows[0].reference,record.id);
 assert.doesNotMatch(JSON.stringify(rows),/private-command-key|FIELD_SUBMISSION|fixture-version/);
 assert.equal((await h.load({...owner,scope:JSON.stringify([actor,'other'])},()=>true)).length,0);
 assert.deepEqual(h.disk.prepare('SELECT * FROM local_draft').all(),before);
});
test('cold Reporter reads its pending and archived command keys but never guests or a different session',async()=>{
 const h=harness();h.put(reporterKey(report),'reporter_pending_v1',report);
 h.put('reporter-command-v1:'+reporterKey(report).slice('reporter-pending-v3:'.length)+':generation','reporter_pending_v1',{...report,id:'command'});
 for(const bad of [{...report,ownerId:null},{...report,ownerId:'B'},{...report,provenance:{...report.provenance,session:'old'}}])h.put(reporterKey(bad),'reporter_pending_v1',bad);
 h.put('forged','reporter_pending_v1',report);
 const rows=await h.load({...identity,role:'REPORTER'},()=>true);assert.equal(rows.length,2);assert.equal(rows[0].description,'Saved description');
 assert.equal(rows[0].photoCount,1);assert.equal(rows[0].hasCommand,true);assert.equal(rows[0].provenance,undefined);
});
test('local draft inspection fails on storage error or identity change during an await',async()=>{
 const h=harness();let active=true;h.during(()=>active=false);await assert.rejects(h.load(identity,()=>active),/local_session_changed/);
 const j=harness();j.disk.close();await assert.rejects(j.load(identity,()=>true));
 await assert.rejects(h.load({...identity,scope:JSON.stringify(['B','sid'])},()=>true),/local_identity_invalid/);
});

test('Crew inventories owned repair and receiving commands without exposing payloads or changing originals',async()=>{
 const h=harness();
 const repair={schema:1,identity:{...identity,projectId:'project',taskId:'repair-task',itemId:'item'},operation:'supplement',key:'command-key',phase:'PENDING',payload:{evidence:[{uri:'private'}],measurements:[{}]}};
 const repairKey=d=>'t06a:'+JSON.stringify([d.identity.environment,d.identity.actor,d.identity.projectId,d.identity.taskId])+':'+JSON.stringify([d.identity.scope,d.identity.itemId,d.key]);
 const receiving={identity:{...identity,projectId:'project'},requestId:'receiving-request',phase:'PENDING',body:{claimedDeviceAt:null}};
 const receivingKey=d=>'h01ack:'+JSON.stringify([d.identity.environment,d.identity.actor,d.identity.projectId,d.requestId]);
 h.put(repairKey(repair),'T06A_REPAIR_COMMAND',repair);h.put(receivingKey(receiving),'H01_RECEIVING_ACK',receiving);
 h.put(repairKey(repair)+':recovery','HARDEN02_REPAIR_RECOVERY',{record:repair});
 for(const change of [{actor:'B'},{environment:'other'},{scope:'old'}]){
  const bad={...repair,identity:{...repair.identity,...change}};h.put(repairKey(bad),'T06A_REPAIR_COMMAND',bad);
  const ack={...receiving,requestId:'other-'+Object.keys(change)[0],identity:{...receiving.identity,...change}};h.put(receivingKey(ack),'H01_RECEIVING_ACK',ack);
 }
 h.put('forged','T06A_REPAIR_COMMAND',repair);h.put('forged-ack','H01_RECEIVING_ACK',receiving);
 const before=h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all();
 const rows=await h.load(identity,()=>true);assert.equal(rows.length,2);
 assert.ok(rows.some(r=>r.reference==='repair-task'&&r.hasCommand&&r.photoCount===1));
 assert.ok(rows.some(r=>r.reference==='receiving-request'&&r.referenceLabel==='Yêu cầu tiếp nhận'&&r.hasCommand));
 for(const r of rows){assert.equal(r.payload,undefined);assert.equal(r.identity,undefined);assert.equal(r.command,undefined);}
 assert.deepEqual(h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all(),before);
});

const editableField={...field,command:undefined,captures:[],measurements:[{sampleId:'sample',type:'Area',value:2,state:'KNOWN',dimension:'AREA',unit:'m²',instrument:'Thước',method:'Đo trực tiếp',locationReason:'Không có GPS'}]};
function editableFixture(){
 const h=harness(),d=JSON.parse(JSON.stringify(editableField)),key=fieldKey(d);
 h.put(key,'T05B_FIELD',d);
 h.put('crew-editor:'+JSON.stringify([identity.environment,identity.actor,identity.scope,d.projectId,d.taskId]),'CREW_FIELD_EDITOR_SOURCE_V1',
 {identity:{...identity,partition:'h01:'+JSON.stringify([identity.environment,identity.actor,identity.role])},task:{id:d.taskId,projectId:d.projectId,etag:'"version"',detail:{id:d.taskId,projectId:d.projectId,assignedToUserId:d.actor,assignmentId:'assignment',version:'version',mode:'MEASURE_ONLY',status:'InProgress'}}});
 return {h,d,key};
}
test('cold Crew edits only numeric values locally, preserves media and metadata, and survives a reopened reader',async()=>{
 const {h,d,key}=editableFixture(),before=h.disk.prepare('SELECT * FROM local_draft WHERE id<>?').all(key);
 const edit=await h.edit(identity,key,()=>true);assert.equal(edit.measurements[0].value,2);assert.equal(edit.captures,undefined);
 await h.save(edit,['3,5'],()=>true);
 const saved=JSON.parse(h.disk.prepare('SELECT payload FROM local_draft WHERE id=?').get(key).payload);
 assert.equal(saved.measurements[0].value,3.5);saved.measurements[0].value=2;assert.deepEqual(saved,d);
 assert.deepEqual(h.disk.prepare('SELECT * FROM local_draft WHERE id<>?').all(key),before);
 assert.equal((await h.edit(identity,key,()=>true)).measurements[0].value,3.5);
});
test('cold local editor rejects signed/command sources, deny markers, other sessions, and stale revisions',async()=>{
 for(const patch of [{command:{key:'immutable'}},{offlineStart:{operations:[]}},{visitObservation:{}},{repairClaim:{}},{result:{id:'submitted'}}]){
  const {h,d,key}=editableFixture();h.put(key,'T05B_FIELD',{...d,...patch});await assert.rejects(h.edit(identity,key,()=>true));
 }
 const {h,d,key}=editableFixture(),edit=await h.edit(identity,key,()=>true);
 await assert.rejects(h.edit({...identity,scope:JSON.stringify(['A','other'])},key,()=>true));
 h.put(key,'T05B_FIELD',{...d,measurements:[{...d.measurements[0],value:9}]});await assert.rejects(h.save(edit,['4'],()=>true),/local_draft_changed/);
 const other=editableFixture();other.h.put('crew-assignment-ended:'+JSON.stringify([identity.environment,identity.actor,d.projectId,d.taskId]),'CREW_ASSIGNMENT_ENDED_V1',{});
 await assert.rejects(other.h.edit(identity,other.key,()=>true));
 const signed=editableFixture();signed.h.put('journal','C10BC_IMMUTABLE_COMMAND_V1',{identity,projectId:d.projectId,body:JSON.stringify({operations:[{taskId:d.taskId,kind:'REPAIR_ASSESSMENT'}]})});
 await assert.rejects(signed.h.edit(identity,signed.key,()=>true));
 for(const phase of ['pending','acknowledged','rejected']){
  const legacy=editableFixture();legacy.h.put('legacy','T05A_FIELD_COMMAND',{actorId:identity.actor,projectId:d.projectId,taskId:d.taskId,phase,action:'start'});
  await assert.rejects(legacy.h.edit(identity,legacy.key,()=>true));
 }
 const confirmed=editableFixture();confirmed.h.put('legacy','T05A_FIELD_COMMAND',{actorId:identity.actor,projectId:d.projectId,taskId:d.taskId,phase:'confirmed',action:'start'});
 assert.equal((await confirmed.h.edit(identity,confirmed.key,()=>true)).measurements[0].value,2);
});
test('cold local save rejects session changes and invalid values without partially updating SQLite',async()=>{
 for(const values of [['-1'],['Infinity'],['1.2.3'],[''],[],['4','5']]){const {h,key}=editableFixture(),edit=await h.edit(identity,key,()=>true),before=h.disk.prepare('SELECT * FROM local_draft').all();
  await assert.rejects(h.save(edit,values,()=>true));assert.deepEqual(h.disk.prepare('SELECT * FROM local_draft').all(),before);}
 const {h,key}=editableFixture(),edit=await h.edit(identity,key,()=>true);let active=true;h.during(()=>active=false);
 await assert.rejects(h.save(edit,['5'],()=>active),/local_session_changed/);
 assert.equal(JSON.parse(h.disk.prepare('SELECT payload FROM local_draft WHERE id=?').get(key).payload).measurements[0].value,2);
});


test('inventory edit action uses all reader guards and never offers offline/signed/old generation edits',async()=>{
 const valid=editableFixture();assert.equal((await valid.h.load(identity,()=>true))[0].editable,true);
 for(const patch of [{offlineRepair:{}},{offlineStart:{}},{visitObservation:{}},{command:{key:'frozen'}},{supplement:{}},{result:{}}]){
  const {h,d,key}=editableFixture();h.put(key,'T05B_FIELD',{...d,...patch});
  const before=h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all();
  assert.equal((await h.load(identity,()=>true))[0].editable,false);
  assert.deepEqual(h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all(),before);
 }
 const {h,d,key}=editableFixture();h.put(key+':new','T05B_FIELD',d);
 const rows=await h.load(identity,()=>true);assert.equal(rows.find(r=>r.key===key).editable,false);assert.equal(rows.find(r=>r.key===key+':new').editable,true);
});

test('local repair status reflects saved assessment, execution start and finish without implying server confirmation',async()=>{
 const cases=[
  {operations:[],expected:'Bản nháp trên thiết bị · Chưa gửi'},
  {operations:[{kind:'UNKNOWN'}],expected:'Bản nháp trên thiết bị · Chưa gửi'},
  {operations:[{kind:'REPAIR_ASSESSMENT'}],expected:'Đã lưu đánh giá trên thiết bị · Chưa gửi'},
  {operations:[{kind:'REPAIR_ASSESSMENT'},{kind:'REPAIR_EXECUTION_START'}],expected:'Đã bắt đầu trên thiết bị · Chưa gửi'},
  {operations:[{kind:'REPAIR_ASSESSMENT'},{kind:'REPAIR_EXECUTION_START'},{kind:'REPAIR_EXECUTION_FINISH'}],expected:'Đã lưu kết thúc thi công trên thiết bị · Chưa gửi'},
 ];
 for(const {operations,expected} of cases){
  const {h,d,key}=editableFixture();h.put(key,'T05B_FIELD',{...d,offlineRepair:{operations}});
  const before=h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all(),rows=await h.load(identity,()=>true);
  assert.equal(rows[0].statusLabel,expected);assert.equal(rows[0].editable,false);
  assert.deepEqual(h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all(),before);
  h.disk.close();
 }
 for(const [patch,expected] of [
  [{offlineStart:{}},'Đã bắt đầu trên thiết bị · Chưa gửi'],
  [{offlineRepair:{operations:[{kind:'REPAIR_EXECUTION_FINISH'}]},command:{key:'saved'}},'Có lệnh đã lưu · Cần đối soát khi kết nối lại'],
  [{offlineRepair:{operations:[{kind:'REPAIR_EXECUTION_FINISH'}]},result:{}},'Có kết quả đã lưu · Xem hồ sơ để kiểm tra'],
 ]){
  const {h,d,key}=editableFixture();h.put(key,'T05B_FIELD',{...d,...patch});
  assert.equal((await h.load(identity,()=>true))[0].statusLabel,expected);h.disk.close();
 }
});

test('read-only viewer opens exact signed and old generation without exposing URI or crossing identity',async()=>{
 const {h,d,key}=editableFixture();h.put(key,'T05B_FIELD',{...d,command:{key:'private-signed'},captures:[{uri:'private-vault'}]});
 h.put(key+':new','T05B_FIELD',{...d,measurements:[{...d.measurements[0],value:9}]});
 const before=h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all(),view=await h.view(identity,key,()=>true);
 assert.equal(view.measurements[0].value,2);assert.equal(view.photoCount,1);
 assert.doesNotMatch(JSON.stringify(view),/private-vault|private-signed|command/);
 await assert.rejects(h.view({...identity,actor:'B'},key,()=>true));
 await assert.rejects(h.view({...identity,scope:JSON.stringify(['A','other'])},key,()=>true));
 let active=true;h.during(()=>active=false);await assert.rejects(h.view(identity,key,()=>active),/local_session_changed/);
 assert.deepEqual(h.disk.prepare('SELECT * FROM local_draft ORDER BY id').all(),before);
});
