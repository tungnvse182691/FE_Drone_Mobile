const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),{randomUUID}=require('node:crypto');
function load(file,deps={}){const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:m,exports:m.exports,require:n=>deps[n]??(n==='axios'?require('axios'):{}),Date});return m.exports;}
const project=randomUUID(),task=randomUUID(),actor=randomUUID(),pkg=randomUUID(),item=randomUUID(),measure=randomUUID(),version='AAAAAAAAB9E=';
const identity={actor,role:'REPAIR_CREW'},resource={projectId:project,packageId:pkg,itemId:item};
function harness(readMeasure){let active=true,body={measureIds:[measure]},tag=`"${version}"`,requests=[];
 const detail={assignmentId:randomUUID(),repairContext:{...resource,packageId:pkg,itemId:item,bindingId:randomUUID(),itemVersion:version,finalDecision:null,reviewRequests:[]}};
 const view={id:measure,projectId:project,responsibleActorId:actor,version,checks:[],warnings:[],acknowledgements:[],eligibleEvidenceLinks:[{fileId:randomUUID(),evidenceLinkId:randomUUID()}]};
 const api={isCrewResourceId:x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x),isRepairItemVersion:x=>x===version,validateCrewTaskDetail:()=>{},getFieldInspectionTaskDetailReal:async()=>({data:detail,etag:tag})};
 const client={get:async path=>{requests.push(path);return {data:path.endsWith('/safety-measures')?body:readMeasure?await readMeasure(path.split('/').at(-1),view):view,headers:{etag:tag}};}};
 const a=load('src/api/crewSafetyWorkflow.ts',{'./crewApi':api,'./client':{apiClient:client},'../offline/upload-queue':{sameQueueIdentity:()=>active}});
 return {a,view,detail,requests,setBody:v=>body=v,setActive:v=>active=v};
}
test('Crew safety reads at most two measures at once, with stable list order',async()=>{
 const ids=Array.from({length:5},randomUUID),started=[];let inFlight=0,peak=0;
 const h=harness(async(id,view)=>{
  started.push(id);peak=Math.max(peak,++inFlight);
  await new Promise(resolve=>setTimeout(resolve,ids.indexOf(id)%2?1:8));
  inFlight--;return {...view,id};
 });
 h.setBody({measureIds:ids});
 const result=await h.a.readAssignedRepairFacts(identity,project,task);
 assert.equal(peak,2);assert.deepEqual(started,ids);
 assert.deepEqual(Array.from(result.measures,row=>row.data.id),ids);
});
test('Crew discovery uses assigned item list and returns verified link/file mapping',async()=>{const h=harness();const r=await h.a.readAssignedRepairFacts(identity,project,task);assert.equal(r.measures[0].data.id,measure);assert.equal(r.measures[0].data.eligibleEvidenceLinks[0].fileId,h.view.eligibleEvidenceLinks[0].fileId);assert.equal(h.requests[0],`/projects/${project}/repair-packages/${pkg}/items/${item}/safety-measures`);});
test('Crew discovery accepts empty measure list, rejects duplicate or invalid IDs',async()=>{const h=harness();h.setBody({measureIds:[]});assert.equal((await h.a.readAssignedRepairFacts(identity,project,task)).measures.length,0);h.setBody({measureIds:[measure,measure]});await assert.rejects(h.a.readAssignedRepairFacts(identity,project,task),/safety_list_invalid/);h.setBody({measureIds:['fake']});await assert.rejects(h.a.readAssignedRepairFacts(identity,project,task),/safety_list_invalid/);});
test('Crew safety accepts multiple eligible links for a file but rejects duplicate/invalid link IDs',async()=>{const h=harness();h.view.eligibleEvidenceLinks.push({...h.view.eligibleEvidenceLinks[0],evidenceLinkId:randomUUID()});await h.a.readSafetyMeasure(identity,{...resource,measureId:measure});h.view.eligibleEvidenceLinks.push({...h.view.eligibleEvidenceLinks[0]});await assert.rejects(h.a.readSafetyMeasure(identity,{...resource,measureId:measure}),/safety_readback_invalid/);h.view.eligibleEvidenceLinks=[{fileId:randomUUID(),evidenceLinkId:'fake'}];await assert.rejects(h.a.readSafetyMeasure(identity,{...resource,measureId:measure}),/safety_readback_invalid/);});
test('Crew discovery fails closed on task binding change during read and account switch',async()=>{const h=harness();let n=0;Object.defineProperty(h.detail.repairContext,'bindingId',{get:()=>++n<3?item:pkg});await assert.rejects(h.a.readAssignedRepairFacts(identity,project,task),/crew_repair_source_changed/);h.setActive(false);await assert.rejects(h.a.readAssignedRepairFacts(identity,project,task),/session_changed/);});
test('Crew task validation separates current final decision from attempt review',()=>{const a=load('src/api/crewApi.ts');const d={id:task,projectId:project,assignedToUserId:actor,version,repairContext:{finalDecision:{decisionId:randomUUID(),result:'CONFIRMED',at:'2026-11-14T00:00:00Z'},reviewRequests:[]}};a.validateCrewTaskDetail(d,`"${version}"`,project,task,actor);d.repairContext.finalDecision.decisionId='fake';assert.throws(()=>a.validateCrewTaskDetail(d,`"${version}"`,project,task,actor),/crew_repair_decision_invalid/);});

function discoveryHarness() {
 const scope={projectId:project,taskId:task,assignmentId:randomUUID()};
 const owner={actor,role:'REPAIR_CREW',partition:randomUUID(),scope:randomUUID(),environment:'fixture'};
 const rows=new Map(),posts=[]; let fault,active=true,uploads=0;
 let remote={id:randomUUID(),projectId:project,parentTaskId:task,parentAssignmentId:scope.assignmentId,crewId:actor,
  state:'DRAFT',defectId:null,createdAt:'2026-12-01T00:00:00Z',version,reasonCodes:[],repair:null,history:[]};
 const copy=v=>JSON.parse(JSON.stringify(v));
 const db={getFirstAsync:async(_sql,id,kind)=>{const row=rows.get(id);return row?.kind===kind?row:null;},
  runAsync:async(sql,...args)=>{const [id,kind,payload]=args;
   if(sql.startsWith('INSERT')){if(rows.has(id))return {changes:0};rows.set(id,{kind,payload});return {changes:1};}
   if(sql.startsWith('DELETE')){const row=rows.get(id);if(row?.kind!==kind||row.payload!==payload)return {changes:0};rows.delete(id);return {changes:1};}
   throw Error('unexpected SQL');}};
 const guard=()=>{if(!active)throw Error('session_changed');};
 const api={isCrewResourceId:x=>typeof x==='string'&&/^[0-9a-f-]{36}$/i.test(x),isRepairItemVersion:x=>x===version,
  validateCrewTaskDetail:()=>{},getFieldInspectionTaskDetailReal:async()=>({data:{assignmentId:scope.assignmentId,status:'InProgress'},etag:`"${version}"`}),
  getFieldTaskHistoryReal:async()=>({assignments:[{id:scope.assignmentId,assignedToUserId:actor,assignedAt:'2026-12-01T00:00:00Z'}]}),
  getCrewFileMetadata:async fileId=>({id:fileId,status:fault==='unverified'?'UPLOADED':'VERIFIED',checksumSha256:'a'.repeat(64),mediaType:'image/jpeg'})};
 const a=load('src/api/crewFieldDiscovery.ts',{'./crewApi':api,'./crewSafetyWorkflow':{crewReadGuard:guard},
  './client':{apiClient:{get:async()=>({data:copy(remote),headers:{etag:`"${version}"`}}),post:async(path,body,config)=>{
   guard();const command=[...rows.values()].find(row=>row.kind==='CREW_DISCOVERY_COMMAND');
   assert.equal(JSON.parse(command.payload).key,config.headers['Idempotency-Key']);
   assert.deepEqual(JSON.parse(command.payload).body,JSON.parse(body),'intent durable before POST');
   posts.push({path,body,headers:copy(config.headers)});
   if(path.endsWith('/submissions')){
    assert.equal(config.headers['If-Match'],`"${version}"`);
    if(fault==='timeout')throw Error('timeout');
    if(['400','observed400','defect400'].includes(fault))throw {response:{status:400,data:{code:fault==='400'?'validation_error':fault==='defect400'?'defect_type_invalid':'field_observed_at_invalid'}}};
    remote={...remote,state:'PENDING_PM',reasonCodes:['FIELD_BEFORE_EVIDENCE_REQUIRED'],history:[{id:randomUUID(),kind:'SUBMISSION',payload:JSON.parse(body)}]};
   }
   return {status:201,data:copy(remote),headers:{etag:`"${version}"`}};
  }}},
  '../offline/database':{openDatabase:()=>db,initDatabase:async()=>{},saveDraft:async(_db,id,kind,value)=>rows.set(id,{kind,payload:JSON.stringify(value)})},
  '../offline/upload-queue':{currentQueueIdentity:()=>active?owner:null},'../utils/uuid':{uuidv4:randomUUID},
  '../constants/defect-types':load('src/constants/defect-types.ts'),'../utils/measurementInput':load('src/utils/measurementInput.ts'),
  './crewFieldDraft':{newFieldDraft:ctx=>({...ctx,captures:[]}),decodeFieldDraft:JSON.parse,openFieldRuntime:async()=>({}),
   uploadFieldCapture:async()=>{uploads++;throw Error('field_upload_failed');}}});
 return {a,owner,scope,rows,posts,get uploads(){return uploads;},set fault(v){fault=v;},set active(v){active=v;},
  get remote(){return remote;},set remote(v){remote=v;},async open(){return a.openDiscovery(owner,scope);},
  async draft(store){const local=await store.load();return {...local,form:{...local.form,description:'Hư hỏng mới',defectTypeCode:'POTHOLE',severity:2,observedAt:'2026-12-02T00:00:00Z'}};}};
}

test('G01 empty evidence reaches durable submission/readback PENDING_PM without opening FastTrack',async()=>{
 const h=discoveryHarness(),store=await h.open(),draft=await h.draft(store);
 const result=await store.submit(draft);
 assert.equal(result.remote.state,'PENDING_PM');assert.equal(result.remote.repair,null);
 assert.deepEqual(JSON.parse(h.posts.at(-1).body).evidence,[]);assert.equal(await store.pending(),null);
 assert.equal((await store.load()).form.description,draft.form.description);
 await assert.rejects(h.a.discoveryChild(h.owner,h.scope,result.remote.id),/discovery_binding_changed/);
});

test('G01 explicit validation rejection releases only the command; correction uses new intent and keeps draft/photos',async()=>{
 for(const fault of ['400','observed400','defect400']){
  const h=discoveryHarness(),store=await h.open(),draft=await h.draft(store);h.fault=fault;
  await assert.rejects(store.submit(draft));assert.equal(await store.pending(),null);
  const saved=await store.load();assert.equal(saved.form.description,draft.form.description);
  const rejected=h.posts.at(-1);h.fault=null;
  const corrected={...saved,form:{...saved.form,description:'Đã kiểm tra lại hư hỏng'}};
  const result=await store.submit(corrected);assert.equal(result.remote.state,'PENDING_PM');
  assert.notEqual(h.posts.at(-1).headers['Idempotency-Key'],rejected.headers['Idempotency-Key']);
  assert.notEqual(JSON.parse(h.posts.at(-1).body).originId,JSON.parse(rejected.body).originId);
 }
});

test('G01 timeout survives reopen, blocks edits and exact replay retains body/key/version/origin',async()=>{
 const h=discoveryHarness(),store=await h.open(),draft=await h.draft(store);h.fault='timeout';
 await assert.rejects(store.submit(draft),/timeout/);const pending=await store.pending(),sent=h.posts.at(-1);
 const reopened=await h.open();await assert.rejects(reopened.submit({...draft,form:{...draft.form,description:'changed'}}),/discovery_command_pending/);
 assert.deepEqual(JSON.parse(JSON.stringify(await reopened.pending())),JSON.parse(JSON.stringify(pending)));
 h.fault=null;const result=await reopened.retry();assert.equal(result.remote.state,'PENDING_PM');
 assert.deepEqual(h.posts.at(-1),sent);assert.equal(await reopened.pending(),null);
});

test('G01 catalog migration preserves old draft codes and replays historical pending bodies unchanged',async()=>{
 const h=discoveryHarness(),store=await h.open(),draft=await h.draft(store);
 const legacy={...draft,form:{...draft.form,defectTypeCode:'POTH_DEEP'}};
 await store.save(legacy);assert.equal((await store.load()).form.defectTypeCode,'POTH_DEEP');
 await assert.rejects(store.submit(legacy),/discovery_form_invalid/);assert.equal(h.posts.length,0);
 h.fault='timeout';await assert.rejects(store.submit(draft),/timeout/);
 // Fixture for a durable pre-migration command; production must not migrate it.
 const row=[...h.rows.values()].find(row=>row.kind==='CREW_DISCOVERY_COMMAND');
 const old=JSON.parse(row.payload);old.body.defectTypeCode='POTH_DEEP';row.payload=JSON.stringify(old);
 const reopened=await h.open();h.fault=null;await reopened.retry();
 const replay=h.posts.at(-1);assert.equal(replay.body,JSON.stringify(old.body));
 assert.equal(replay.headers['Idempotency-Key'],old.key);assert.equal(replay.headers['If-Match'],`"${old.version}"`);
});

test('G01 selected failed upload and future photo are preserved, never silently sent as empty evidence',async()=>{
 for(const future of [false,true]){
  const h=discoveryHarness(),store=await h.open(),draft=await h.draft(store),photos=await store.photos(draft);
  const saved=await photos.read();saved.captures=[{id:randomUUID(),uri:'file:///retained.jpg',capturedAt:future?'2099-01-01T00:00:00Z':null,verified:false}];
  await photos.write(saved);await assert.rejects(store.submit(draft));
  assert.equal((await photos.read()).captures[0].uri,'file:///retained.jpg');
  assert.equal(h.posts.filter(p=>p.path.endsWith('/submissions')).length,0);
  assert.equal(h.uploads,future?0:1);
 }
});

test('G01 observation before current assignment is blocked without POST',async()=>{
 const h=discoveryHarness(),store=await h.open(),draft=await h.draft(store);draft.form.observedAt='2026-11-30T00:00:00Z';
 await assert.rejects(store.submit(draft),/field_observed_at_invalid/);assert.equal(h.posts.length,0);
});

test('G01 inactive server defect catalog shows an actionable Vietnamese rejection, not a network error',()=>{
 const h=discoveryHarness();
 const failure={message:'Request failed with status code 400',response:{status:400,data:{code:'defect_type_invalid',detail:'private raw server detail'}}};
 const expected='Loại hư hỏng này không còn khả dụng. Vui lòng kiểm tra và chọn lại.';
 assert.equal(h.a.discoveryError(failure),expected);
 assert.deepEqual(JSON.parse(JSON.stringify(h.a.discoveryServerFieldErrors(failure))),{defectTypeCode:expected});
 assert.deepEqual(JSON.parse(JSON.stringify(h.a.discoveryServerFieldErrors({response:{status:400,data:{code:'validation_error'}}}))),{});
 assert.doesNotMatch(h.a.discoveryError(new Error('G01_SAFE_SUBMIT raw Axios stack')),/G01_SAFE|Axios|stack/);
});

test('G01 delegated FastTrack still requires bound authority and VERIFIED BEFORE files',async()=>{
 const h=discoveryHarness(),photo={fileId:randomUUID(),checksumSha256:'a'.repeat(64),capturedAt:null,longitude:null,latitude:null};
 const child={id:randomUUID(),projectId:project,assignmentId:randomUUID(),defectId:randomUUID(),fieldDiscoveryId:h.remote.id,
  repairContext:{mode:'FAST_TRACK',packageId:pkg,itemId:item,bindingId:randomUUID()}};
 h.remote={...h.remote,state:'FAST_TRACK_READY',defectId:child.defectId,
  repair:{taskId:child.id,assignmentId:child.assignmentId,packageId:pkg,itemId:item,version},
  history:[{kind:'SUBMISSION',id:randomUUID(),payload:{measurements:[],locationProof:{},stopConditions:{},evidence:[photo]}}]};
 const repairOwner={...h.owner,projectId:project,taskId:child.id};
 assert.equal((await h.a.readDiscoveryAssessmentSource(repairOwner,child)).evidence[0].purpose,'BEFORE');
 h.fault='unverified';await assert.rejects(h.a.readDiscoveryAssessmentSource(repairOwner,child),/repair_verified_evidence_required/);
 h.fault=null;h.remote.history[0].payload.evidence=[];
 await assert.rejects(h.a.readDiscoveryAssessmentSource(repairOwner,child),/discovery_readback_invalid/);
 h.remote.history[0].payload.evidence=[photo];child.repairContext.itemId=randomUUID();
 await assert.rejects(h.a.readDiscoveryAssessmentSource(repairOwner,child),/discovery_binding_changed/);
});
