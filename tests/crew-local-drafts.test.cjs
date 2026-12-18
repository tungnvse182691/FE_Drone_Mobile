const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function harness(rows,afterRead=()=>{},detailRead=async()=>{throw Error('offline');},journalRows=[],snapshotRows=[]) {
 const identity={actor:'actor',environment:'https://sandbox',scope:'session',role:'REPAIR_CREW',partition:'partition'};
 let current=identity,writes=0;
 const db={getAllAsync:async(sql,...args)=>{afterRead(()=>current=null);return args[0]==='C10BC_IMMUTABLE_COMMAND_V1'?snapshotRows:rows;},getFirstAsync:async(...args)=>{const result=await detailRead(...args);afterRead(()=>current=null);return result;},runAsync:async()=>writes++};
 const comparator={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/crewRepairDraft.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:comparator,exports:comparator.exports,require:()=>({})});
 const module={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/crewLocalDrafts.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,require:n=>({
  '../offline/database':{openDatabase:()=>db,initDatabase:async()=>{}},
  '../offline/upload-queue':{sameQueueIdentity:i=>i===current},
  '../utils/display-code':require('./helpers/roadfe-screen.cjs').harness().load('src/utils/display-code.ts'),
  './crewRepairDraft':comparator.exports,
  './crewOfflineJournal':{decodeOfflineJournalRecord:JSON.parse,openOfflineJournal:async()=>({list:async()=>journalRows}),sameOfflinePartition:(a,b)=>a.actor===b.actor&&a.role===b.role&&a.environment===b.environment&&a.partition===b.partition},
  './crewApi':{isCrewResourceId:v=>['project','task'].includes(v),validateCrewTaskDetail:(d,e,p,t,a)=>{if(d.id!==t||d.projectId!==p||d.assignedToUserId!==a||e!=='version')throw Error('invalid_detail');},searchCrewTaskIdentityPage:()=>{throw Error('HTTP must not run');}},
 }[n]),AbortController});
 return {identity,m:module.exports,writes:()=>writes};
}
const draft={actor:'actor',environment:'https://sandbox',scope:'session',projectId:'project',taskId:'task',measurements:[{}],captures:[{uri:'private-file',verified:false},{uri:'private-file-2',verified:true}]};
test('Crew local draft index exposes counts, never private paths or command payloads and never writes',async()=>{
 const h=harness([{id:'row',payload:JSON.stringify(draft)}]),rows=await h.m.readCrewLocalDrafts(h.identity);
 assert.equal(rows[0].photos,2);assert.equal(rows[0].verifiedPhotos,1);assert.equal(rows[0].measurements,1);assert.equal(rows[0].currentSession,true);
 assert.ok(!JSON.stringify(rows).includes('private-file'));assert.equal(h.writes(),0);
});
test('task metadata is read locally from exact retained identity/project/task, never HTTP or instructions',async()=>{
 let saved,requested=[];
 const h=harness([],undefined,async(...args)=>{requested.push(args);return saved&&{payload:JSON.stringify(saved)};});
 h.identity.partition='h01:'+JSON.stringify([h.identity.environment,h.identity.actor,h.identity.role]);
 saved={identity:{...h.identity},task:{id:'task',projectId:'project',wo_code:'A5QPM',etag:'version',detail:{id:'task',projectId:'project',assignedToUserId:'actor',taskCode:'46HZQ',mode:'MEASURE_ONLY',instructions:'REPAIR-guessed'}}};
 assert.equal(await h.m.readCrewLocalTaskCode(h.identity,draft),'46HZQ');
 assert.equal((await h.m.readRetainedCrewTaskPresentation(h.identity,draft,()=>true)).taskKind,'Chỉ đo kiểm');
 assert.equal(requested[0][1],'crew-editor:'+JSON.stringify([h.identity.environment,h.identity.actor,h.identity.scope,'project','task']));
 for(const [mode,label] of [['NORMAL','Sửa chữa theo kế hoạch'],['CONDITIONAL_FT','Sửa chữa nhanh'],['UNKNOWN',null]]){
  saved.task.detail.mode=mode;assert.equal((await h.m.readRetainedCrewTaskPresentation(h.identity,draft,()=>true)).taskKind,label);
 }
 for(const [key,value] of [['actor','other'],['environment','other'],['scope','other'],['partition','wrong'],['role','REPORTER']]){
  const previous=saved.identity[key];saved.identity[key]=value;assert.equal(await h.m.readCrewLocalTaskCode(h.identity,draft),null);saved.identity[key]=previous;
 }
 for(const key of ['id','projectId']){const previous=saved.task[key];saved.task[key]='wrong';assert.equal(await h.m.readCrewLocalTaskCode(h.identity,draft),null);saved.task[key]=previous;}
 saved.task.detail.assignedToUserId='other';assert.equal(await h.m.readCrewLocalTaskCode(h.identity,draft),null);saved.task.detail.assignedToUserId='actor';
 saved.task.detail.taskCode=null;assert.equal(await h.m.readCrewLocalTaskCode(h.identity,draft),'A5QPM');
 saved.task.wo_code='';
 for(const code of ['89e9b452-1111-4111-8111-123456789abc','IO1AB','FIELD-real',null]){
  saved.task.detail.taskCode=code;assert.equal(await h.m.readCrewLocalTaskCode(h.identity,draft),null);
 }
 saved=null;assert.equal(await h.m.readCrewLocalTaskCode(h.identity,draft),null);
 const aborted=new AbortController();aborted.abort();assert.equal(await h.m.readCrewLocalTaskCode(h.identity,draft,aborted.signal),null);assert.equal(h.writes(),0);
});

test('Crew local draft index excludes other actors/environments and marks historical session',async()=>{
 const h=harness([draft,{...draft,actor:'other'},{...draft,environment:'other'},{...draft,scope:'old'}].map((d,i)=>({id:String(i),payload:JSON.stringify(d)})));
 const rows=await h.m.readCrewLocalDrafts(h.identity);assert.equal(rows.length,2);assert.equal(rows[1].currentSession,false);
});
test('Crew local draft index rejects results after session changes across SQLite await',async()=>{
 const h=harness([{id:'row',payload:JSON.stringify(draft)}],switchSession=>switchSession());
 await assert.rejects(()=>h.m.readCrewLocalDrafts(h.identity),/crew_session_changed/);
});
test('Crew local index groups retained generations by project and task without treating command history as sent',async()=>{
 const h=harness([
  {id:'new',updated_at:'2026-11-13T10:00:00.000Z',payload:JSON.stringify(draft)},
  {id:'old',payload:JSON.stringify({...draft,scope:'old',command:{phase:'acknowledged',body:{private:'secret'}}})},
 ]);
 const rows=await h.m.readCrewLocalDrafts(h.identity),groups=h.m.groupCrewLocalDrafts(rows);
 assert.equal(rows.length,2);assert.equal(groups.length,1);assert.equal(groups[0].versions,2);
 assert.equal(groups[0].latest.id,'new');assert.equal(groups[0].latest.updatedAt,'2026-11-13T10:00:00.000Z');
 assert.equal(groups[0].hasCommand,true);assert.equal(groups[0].latest.hasCommand,false);
 assert.ok(!JSON.stringify(groups).includes('secret'));assert.equal(h.writes(),0);
 assert.equal(h.m.groupCrewLocalDrafts([...rows,{...rows[0],projectId:'another'}]).length,2);
});

function assessmentFixture(change){
 const d={...draft,captures:[{id:'capture',uri:'private',verified:true,upload:{fileId:'file',status:'VERIFIED'},purpose:'BEFORE',checksum:'a'.repeat(64),mediaType:'image/jpeg',capturedAt:'2026-11-26T00:00:00Z'}],measurements:[{sampleId:'sample',kind:'DEPTH',value:3.5}],locationProof:{chainageMeters:50}},i={actor:d.actor,environment:d.environment,scope:d.scope,role:'REPAIR_CREW',partition:'partition'};
 const op={kind:'REPAIR_ASSESSMENT',originId:'origin',effectId:'effect',taskId:d.taskId,assignmentId:'assignment',snapshotId:'snapshot',taskVersion:'version',originalActorId:d.actor,sourceDeviceId:'device',repair:{resourceId:'item',assessment:{originId:'origin',fieldFirstStartId:'first',deviceId:'device',measurements:[{...d.measurements[0],value:{decimal:'3.5'}}],locationProof:d.locationProof,evidence:d.captures.map(c=>({captureOriginId:c.id,fileId:'file',purpose:c.purpose,checksumSha256:c.checksum,mediaType:c.mediaType,capturedAt:c.capturedAt}))}}};
 const item={originId:'origin',effectId:'effect',canonicalOriginId:'origin',kind:op.kind,state:'COMMITTED',durableAcknowledgment:true,outcome:{id:'effect',taskId:d.taskId,itemId:'item',stage:'PRE_EXECUTION',firstStartId:'first'}};
 const batch={id:'batch',identity:i,projectId:d.projectId,phase:'RECONCILED',proof:{kind:'signed-field-batch',registrationId:'registration',deviceId:'device'},body:JSON.stringify({operations:[op]}),verifiedItems:[{...item}],receipt:{items:[item]}};
 const snapshot={identity:i,projectId:d.projectId,phase:'RECONCILED',proof:{kind:'snapshot',assignmentId:'assignment'},body:JSON.stringify({taskId:d.taskId,deviceRegistrationId:'registration'}),receipt:{id:'snapshot',taskVersion:'version',taskId:d.taskId,assignmentId:'assignment',originalActorId:d.actor,deviceRegistrationId:'registration',snapshot:{repair:{itemId:'item'}}}};
 const h={d,batch,snapshot,op,item};change?.(h);batch.body=JSON.stringify({operations:[op]});
 return {h,api:harness([{id:'exact',payload:JSON.stringify(d)}],undefined,undefined,[batch,snapshot])};
}

test('exact assessment receipt marks only original draft source as confirmed, read-only',async()=>{
 const {api}=assessmentFixture();const rows=await api.m.readCrewLocalDrafts(api.identity);
 assert.equal(rows[0].assessmentConfirmed,true);assert.equal(api.writes(),0);
});
for(const [name,change] of Object.entries({
 actor:h=>h.batch.identity={...h.batch.identity,actor:'other'},environment:h=>h.batch.identity={...h.batch.identity,environment:'other'},partition:h=>h.batch.identity={...h.batch.identity,partition:'other'},
 project:h=>h.batch.projectId='other',task:h=>h.op.taskId='other',scope:h=>h.d.scope='new-draft',kind:h=>h.op.kind='FIELD_SUBMISSION',
 origin:h=>h.item.originId='other',effect:h=>h.item.effectId='other',canonical:h=>h.item.canonicalOriginId='other',durable:h=>h.item.durableAcknowledgment=false,
 checkpoint:h=>h.batch.verifiedItems=[],outcome:h=>h.item.outcome.itemId='other',assignment:h=>h.op.assignmentId='other',snapshot:h=>h.snapshot.receipt.id='other',taskVersion:h=>h.op.taskVersion='other',
 measurement:h=>h.d.measurements=[{...h.d.measurements[0],value:4}],capture:h=>h.d.captures=[{...h.d.captures[0],id:'new-capture'}],location:h=>h.d.locationProof={chainageMeters:51},
 incomplete:h=>h.batch.phase='RECEIVED',after:h=>h.d.captures.push({...h.d.captures[0],id:'after',purpose:'AFTER'}),
}))test('assessment draft status rejects unrelated or changed source '+name,async()=>{
 const {api}=assessmentFixture(change);const rows=await api.m.readCrewLocalDrafts(api.identity);assert.equal(rows[0].assessmentConfirmed,false);
});

test('assessment confirmed snapshot may be retained from an earlier session; draft still matches original signed scope',async()=>{
 const {api}=assessmentFixture(h=>h.snapshot.identity={...h.snapshot.identity,scope:'earlier'});
 assert.equal((await api.m.readCrewLocalDrafts(api.identity))[0].assessmentConfirmed,true);
});

test('local assessment status supports original local-media origin binding after verified admission mapping',async()=>{
 const {api}=assessmentFixture(h=>{
  h.op.repair.assessment.evidence[0].fileId=null;
  h.d.captures[0].offlineUpload={originId:h.op.originId};
 });
 assert.equal((await api.m.readCrewLocalDrafts(api.identity))[0].assessmentConfirmed,true);
 const wrong=assessmentFixture(h=>{h.op.repair.assessment.evidence[0].fileId=null;h.d.captures[0].offlineUpload={originId:'other'};});
 assert.equal((await wrong.api.m.readCrewLocalDrafts(wrong.api.identity))[0].assessmentConfirmed,false);
});

test('local assessment status matches actual serialized offline protocol operation with null optional fields and normalized UTC offset',async()=>{
 const proto={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/crewOfflineProtocol.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:proto,exports:proto.exports,require:()=>({})});
 const gid=(n)=>`00000000-0000-4000-8000-00000000000${n}`;
 const d={actor:gid(1),environment:'https://sandbox',scope:'session',projectId:gid(2),taskId:gid(3),
  measurements:[{sampleId:gid(4),type:'DepressionDepth',value:14,state:'KNOWN',dimension:'DEPTH',unit:'cm',instrument:'RULER',method:'DIRECT'}],
  captures:[{id:gid(5),uri:'private',verified:true,size:31300,upload:{fileId:gid(6),status:'VERIFIED'},offlineUpload:{originId:gid(7)},purpose:'BEFORE',checksum:'a'.repeat(64),mediaType:'image/jpeg',capturedAt:'2026-11-26T14:56:40.120Z'}],
  locationProof:{kind:'ROUTE_CHAINAGE',observedChainageMeters:150}};
 const i={actor:d.actor,environment:d.environment,scope:d.scope,role:'REPAIR_CREW',partition:'partition'};
 const rawOp={schemaVersion:1,originId:gid(7),effectId:gid(7),kind:'REPAIR_ASSESSMENT',originalActorId:d.actor,sourceDeviceId:gid(8),
  snapshotId:gid(9),taskId:d.taskId,assignmentId:gid(2),taskVersion:'AAAAAAACfKE=',corePayloadHash:'b'.repeat(64),dependencies:[],claimedFinishedAt:null,
  fieldAction:null,fieldStart:null,fieldSubmission:null,
  repair:{resourceId:gid(3),action:'assessment',start:null,finish:null,assessment:{originId:gid(7),fieldFirstStartId:gid(4),deviceId:gid(8),
   measurements:d.measurements.map(m=>({...m,value:{decimal:String(m.value)}})),
   evidence:d.captures.map(c=>({captureOriginId:c.id,fileId:null,purpose:c.purpose,sizeBytes:c.size,checksumSha256:c.checksum,mediaType:c.mediaType,capturedAt:c.capturedAt})),
   locationProof:d.locationProof}}};
 const serializedOp=JSON.parse(proto.exports.serializeOfflineOperation(rawOp));
 const item={originId:gid(7),effectId:gid(7),canonicalOriginId:gid(7),kind:'REPAIR_ASSESSMENT',state:'COMMITTED',durableAcknowledgment:true,outcome:{id:gid(7),taskId:d.taskId,itemId:gid(3),stage:'PRE_EXECUTION',readiness:'READY',firstStartId:gid(4)}};
 const batch={id:'batch',identity:i,projectId:d.projectId,phase:'RECONCILED',proof:{kind:'signed-field-batch',registrationId:gid(5),deviceId:gid(8)},body:JSON.stringify({operations:[serializedOp]}),verifiedItems:[{...item}],receipt:{items:[item]}};
 const snapshot={identity:i,projectId:d.projectId,phase:'RECONCILED',proof:{kind:'snapshot',assignmentId:gid(2)},body:JSON.stringify({taskId:d.taskId,deviceRegistrationId:gid(5)}),receipt:{id:gid(9),taskVersion:'AAAAAAACfKE=',taskId:d.taskId,assignmentId:gid(2),originalActorId:d.actor,deviceRegistrationId:gid(5),snapshot:{originalActorId:d.actor,repair:{itemId:gid(3)}}}};
 const module={exports:{}};
 const comparator={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/crewRepairDraft.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:comparator,exports:comparator.exports,require:()=>({})});
 const db={getAllAsync:async()=>[{id:'exact',payload:JSON.stringify(d)}],runAsync:async()=>{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/crewLocalDrafts.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,require:n=>({
  '../offline/database':{openDatabase:()=>db,initDatabase:async()=>{}},
  '../offline/upload-queue':{sameQueueIdentity:x=>x===i},
  './crewRepairDraft':comparator.exports,
  './crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[batch,snapshot]}),sameOfflinePartition:(a,b)=>a.actor===b.actor&&a.role===b.role&&a.environment===b.environment&&a.partition===b.partition},
  './crewApi':{isCrewResourceId:v=>/^[0-9a-f-]{36}$/i.test(v),searchCrewTaskIdentityPage:async()=>{throw Error('offline');}},
 }[n]),AbortController});
 const rows=await module.exports.readCrewLocalDrafts(i);
 assert.equal(rows[0].assessmentConfirmed,true);
 // Mutating capturedAt by 1ms must reject
 const drifted={...d,captures:[{...d.captures[0],capturedAt:'2026-11-26T14:56:40.121Z'}]};
 db.getAllAsync=async()=>[{id:'exact',payload:JSON.stringify(drifted)}];
 assert.equal((await module.exports.readCrewLocalDrafts(i))[0].assessmentConfirmed,false);
});

test('local panel separates assessment and unsent draft history and opens the exact retained draft read-only',async()=>{
 const {screen}=require('./helpers/roadfe-screen.cjs');
 const identity={actor:'actor',scope:'session',environment:'api'};
 const oldCode='89e9b452-1111-4111-8111-123456789abc';
 const grouped=[{latest:{id:'confirmed',projectId:'project',taskId:'full-task-identifier',photos:1,measurements:1,currentSession:true,hasCommand:false,assessmentConfirmed:true,taskCode:'46HZQ',taskKind:'Chỉ đo kiểm'},versions:1,hasCommand:false},
 {latest:{id:'new',projectId:'project',taskId:'new-task-identifier',photos:2,measurements:1,currentSession:true,hasCommand:false,assessmentConfirmed:false,taskCode:oldCode,taskKind:'Sửa chữa theo kế hoạch'},versions:2,hasCommand:true}];
 const s=screen('src/components/crew/CrewLocalDraftPanel.tsx',{exportName:'CrewLocalDraftPanel',props:{identity},modules:{'./CrewDraftPreview':{CrewDraftPreview:'CrewDraftPreview'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},'../../offline/upload-queue':{sameQueueIdentity:()=>true},'../../api/crewLocalDrafts':{readCrewLocalDrafts:async()=>grouped.map(g=>g.latest),readCrewLocalTaskCode:async()=>('LONG-'.repeat(15)),groupCrewLocalDrafts:rows=>grouped.filter(g=>rows.some(r=>r.id===g.latest.id)).map(g=>({...g,latest:rows.find(r=>r.id===g.latest.id)}))}}});
 s.render();await s.flush();
 const value=s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join('\n');
 assert.match(value,/Đánh giá trước sửa đã xác nhận/);assert.match(value,/Nháp chưa gửi/);assert.match(value,/Bản lưu cũ có lịch sử gửi/);assert.doesNotMatch(value,/Nhiệm vụ đã hoàn thành/);
 const codes=s.nodes().filter(n=>n.props.value==='46HZQ');assert.equal(codes.length,1);assert.match(value,/Chưa lưu mã nhiệm vụ/);assert.match(value,/Chỉ đo kiểm/);assert.match(value,/Sửa chữa theo kế hoạch/);
 assert.ok(!JSON.stringify(s.nodes()).includes(oldCode));
 assert.ok(!s.nodes().some(n=>n.props.title==='Mở hồ sơ'));
 s.press('Xem bản lưu gốc');s.render();
 const preview=s.nodes().find(n=>n.type==='CrewDraftPreview');
 assert.equal(preview.props.row.id,'confirmed');
 assert.equal(preview.props.row.taskId,'full-task-identifier');
 assert.equal(preview.props.identity,identity);
 assert.equal(s.nav.length,0);
 s.unmount();
});


test('snapshot-only local task labels require exact reconciled scope/project/task/device/assignment/version binding',async()=>{
 const base=harness([]).identity;
 const identity={...base,partition:'h01:'+JSON.stringify([base.environment,base.actor,base.role])};
 const record={schema:1,id:'snapshot-command',identity,projectId:'project',phase:'RECONCILED',proof:{kind:'snapshot',assignmentId:'assignment',taskVersion:'version'},body:JSON.stringify({taskId:'task',deviceRegistrationId:'registration'}),receipt:{id:'snapshot',taskId:'task',originalActorId:'actor',assignmentId:'assignment',taskVersion:'version',deviceRegistrationId:'registration',snapshot:{taskCode:'K7M3P',taskMode:'NORMAL'}}};
 const stored={id:'c10bc:'+JSON.stringify([identity.environment,identity.actor,identity.role])+':'+record.id,payload:JSON.stringify(record)};
 const sources=[stored],local=harness([],undefined,undefined,[],sources);
 local.identity.partition=identity.partition;
 const read=()=>local.m.readRetainedCrewTaskPresentation(local.identity,draft,()=>true);
 assert.equal((await read()).taskCode,'K7M3P');assert.equal((await read()).taskKind,'Sửa chữa theo kế hoạch');
 const legacy={...record,receipt:{...record.receipt,snapshot:{...record.receipt.snapshot,taskCode:'89e9b452-1111-4111-8111-123456789abc'}}};
 stored.payload=JSON.stringify(legacy);
 assert.equal((await read()).taskCode,null);assert.equal((await read()).taskKind,'Sửa chữa theo kế hoạch');
 assert.equal(stored.payload,JSON.stringify(legacy));assert.equal(local.writes(),0);
 for(const change of [r=>r.identity.actor='other',r=>r.identity.environment='other',r=>r.identity.scope='other',r=>r.identity.partition='other',r=>r.identity.role='REPORTER',r=>r.projectId='other',r=>r.receipt.taskId='other',r=>r.receipt.originalActorId='other',r=>r.receipt.assignmentId='other',r=>r.receipt.taskVersion='other',r=>r.receipt.deviceRegistrationId='other',r=>r.phase='RECEIVED']){
  const wrong=JSON.parse(JSON.stringify(record));change(wrong);stored.payload=JSON.stringify(wrong);assert.equal((await read()).taskCode,null);
 }
 stored.payload=JSON.stringify(record);stored.id='forged';assert.equal((await read()).taskCode,null);
});
