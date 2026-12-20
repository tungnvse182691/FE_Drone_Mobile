const { p1Dependency } = require('./helpers/fast-track-p1.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),crypto=require('node:crypto');
function load(file,deps={}){if(!fs.existsSync(file))return {};const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:m,exports:m.exports,Date,require:n=>{if(n==='./crewApi'&&!(n in deps))return {isCrewResourceId};if(n==='./crewOfflineField'&&n in deps)return {discoveryRequiresOnlineStart,...deps[n]};if(n==='./crewEvidenceCoordinates')return load('src/api/crewEvidenceCoordinates.ts');if(n in deps)return deps[n];const fallback=p1Dependency(n);if(fallback)return fallback;throw Error('unmocked '+n);}});return m.exports;}
const isCrewResourceId = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const { discoveryRequiresOnlineStart } = load('src/api/crewOfflineField.ts', new Proxy({}, {has:()=>true,get:()=>({isCrewResourceId})}));
const sha=async s=>crypto.createHash('sha256').update(s).digest('hex'),id=crypto.randomUUID;

test('offline task separates a pending snapshot read from a failed read without enabling signed actions',async()=>{
 const {screen,deferred}=require('./helpers/roadfe-screen.cjs'),h=fixture(),wait=deferred();
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:h.identity,projectId:h.project,taskId:h.task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{currentQueueIdentity:()=>h.identity,sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:()=>wait.promise},'../../api/crewOfflineJournal':{},'../../api/crewOfflinePreparation':{},'../../api/crewFieldDraft':{}
 }});
 ui.render();await ui.flush();assert.match(JSON.stringify(ui.nodes()),/Đang đọc bản lưu nhiệm vụ/);
 assert.doesNotMatch(JSON.stringify(ui.nodes()),/Chưa đọc được bản lưu nhiệm vụ/);
 assert.doesNotMatch(JSON.stringify(ui.nodes()),/Chưa đọc được điều kiện dừng theo chính sách/);
 wait.reject(Error('BLOCKED_NATIVE'));await ui.flush();
 assert.match(JSON.stringify(ui.nodes()),/Chưa đọc được bản lưu nhiệm vụ/);
 assert.doesNotMatch(JSON.stringify(ui.nodes()),/Đang đọc bản lưu nhiệm vụ/);
 assert.equal(ui.nodes().some(n=>n.type==='Button'&&/^Ký |^Nhận |^Bắt đầu/.test(n.props.title)),false);ui.unmount();
});

for(const status of ['NewAssigned','Accepted'])test('FastTrack '+status+' snapshot stays readable before repair observation is available',async()=>{
 const {screen}=require('./helpers/roadfe-screen.cjs'),h=fixture();let observationReads=0,downloads=0;
 const source={snapshot:h.snapshot,facts:{status,instructions:'Hướng dẫn QA hợp lệ',repair:{mode:'FastTrack',state:'Assigned',currentAssessmentId:null,currentExecutionFinishId:null,policy:{stopConditions:[]}}}};
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:h.identity,projectId:h.project,taskId:h.task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{sameQueueIdentity:()=>true},'../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>source},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[]})},
  '../../api/crewOfflinePreparation':{recoverAndDownloadCrewOfflineTask:async()=>{downloads++;},readOfflineFastTrackEligibility:async()=>{throw Error('offline_fasttrack_authority_source_required');}},
  '../../api/crewOfflineRepair':{offlineRepairStopConditionsBinding:()=> 'source-bound',readOfflineRepairStopConditions:async()=>{observationReads++;throw Error('offline_repair_not_available');}},
  '../../api/crewFieldDraft':{currentFieldContext:()=>null},
 }});
 ui.render();await ui.flush();
 assert.match(JSON.stringify(ui.nodes()),/Hướng dẫn QA hợp lệ/);
 assert.doesNotMatch(JSON.stringify(ui.nodes()),/Chưa đọc được bản lưu nhiệm vụ/);
 assert.doesNotMatch(JSON.stringify(ui.nodes()),/Chưa đọc được điều kiện dừng theo chính sách/);
 await ui.press('Tải phiên bản mới');await ui.flush();
 assert.equal(downloads,1);assert.equal(observationReads,0);
 assert.match(JSON.stringify(ui.nodes()),/Đã tải và đối soát bản dữ liệu mới/);
 assert.equal(ui.nodes().some(n=>n.type==='Button'&&/^Ký /.test(n.props.title)),false);ui.unmount();
});

function repairFixture(readCrewTimeObservation = async () => null){
 const h=submissionFixture(),ctx={schemaVersion:1,packageId:id(),itemId:id(),bindingId:id(),itemVersion:'AAAAAAAAB9E=',taskId:h.h.task,assignmentId:h.h.snapshot.assignmentId,crewId:h.h.identity.actor,mode:'Normal',state:'Assigned',approvedBy:id(),approvedPlanHash:'a'.repeat(64),proposalPlanHash:'a'.repeat(64),originalCrewFirstStartId:h.origin,currentAssessmentId:null,currentExecutionStartId:null,currentExecutionFinishId:null,executeAuthority:'REVALIDATE_CURRENT_SOURCE_AT_ADMISSION'};
 h.h.snapshot.snapshot.repair=ctx;
 h.draft.measurements[0].sampleId=id();let saved,active=true,onList,onHistory;
 const validator=load('src/api/crewRepairWorkflow.ts',new Proxy({'./crewFastTrackFeedback':load('src/api/crewFastTrackFeedback.ts',new Proxy({},{has:()=>true,get:()=>({})})),'./crewApi':{isCrewResourceId:v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v)},'./crewRepairHistory':{timestamp:v=>typeof v==='string'&&Number.isFinite(Date.parse(v))}},{has:()=>true,get:(o,k)=>o[k]??{}}));
 const deps={'./crewOfflinePreparation':{readOfflineFastTrackEligibility:async()=>{throw Error('offline_fasttrack_authority_source_required');}},'./crewFieldDraft':{...load('src/api/crewFieldDraft.ts',new Proxy({},{has:()=>true,get:()=>({})})),currentFieldContext:()=>({...h.h.identity,projectId:h.h.project,taskId:h.h.task}),readHistoricalFieldDraft:async(_context,scope)=>{onHistory?.();if(h.draft.scope!==scope)throw Error('field_draft_invalid');return h.draft;}},'./crewOfflineField':{readOfflineCrewTask:async()=>({snapshot:h.h.snapshot,facts:{status:'InProgress',repair:ctx},registrationId:h.h.registration,deviceId:h.h.device})},'./crewOfflineWorkflow':{validateRepairSnapshot:()=>ctx,readOfflineResource:async(_i,_p,_k,origin)=>{const r=h.h.rows.find(r=>r.receipt?.items?.some(i=>i.originId===origin));return structuredClone(r?.receipt.items.find(i=>i.originId===origin));}},'./crewSafetyWorkflow':{crewReadGuard:()=>{if(!active)throw Error('session_changed');}},'./crewApi':{isCrewResourceId:v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v)},'./crewRepairWorkflow':validator,'./crewRepairDraft':load('src/api/crewRepairDraft.ts',new Proxy({},{has:()=>true,get:()=>({})})),'./crewOfflineJournal':{sameOfflinePartition:(a,b)=>a.actor===b.actor&&a.role===b.role&&a.environment===b.environment&&a.partition===b.partition,openOfflineJournal:async()=>({list:async()=>{onList?.();return h.h.rows;}})},'./crewOfflineProtocol':load('src/api/crewOfflineProtocol.ts'),'../offline/crewSignedSync':{prepareSignedRepairBatch:async(...args)=>{saved=args[3];return {phase:'PREPARED'};}},'../offline/checksum':{generateChecksum:sha},'../utils/uuid':{uuidv4:id}};
 const claims=load('src/api/crewSignedRepairClaim.ts',deps);const m={...load('src/api/crewOfflineRepair.ts',{...deps,'../offline/database':{},'./crewSignedRepairClaim':claims,'./crewNormalOfflineSource':{},'./crewNormalOfflineState':{},'./crewOfflineTimeAnchor':{readCrewTimeObservation}}),...claims};
 return {...h,ctx,m,validator,switch:()=>active=false,onList:f=>onList=f,onHistory:f=>onHistory=f,get saved(){return saved;}};
}
test('signed REPAIR assessment freezes VERIFIED draft and preserves item identity',async()=>{
 const f=repairFixture();assert.equal(typeof f.m.prepareOfflineRepairAssessment,'function');
 const coords={longitude:106.25,latitude:10.5,accuracyMeters:null,source:'EXIF',acquiredAt:null};
 f.draft.captures[0].coordinates=coords;
 const pending=f.m.prepareOfflineRepairAssessment(f.h.identity,f.h.project,f.h.task,f.draft);f.draft.measurements[0].value=99;
 await pending;const op=f.saved[0];assert.equal(op.kind,'REPAIR_ASSESSMENT');assert.equal(op.repair.resourceId,f.ctx.itemId);assert.equal(op.repair.assessment.measurements[0].value.decimal,'1.25');assert.equal(op.repair.assessment.fieldFirstStartId,f.origin);assert.equal(op.taskVersion,f.h.snapshot.taskVersion);
 assert.deepEqual(JSON.parse(JSON.stringify(op.repair.assessment.evidence[0].coordinates)),coords);
 assert.equal(op.corePayloadHash,await load('src/api/crewOfflineProtocol.ts').repairCoreHash(op,sha));
});
for(const fault of ['unverified','foreign','finish-exists'])test('signed REPAIR assessment rejects '+fault,async()=>{
 const f=repairFixture();assert.equal(typeof f.m.prepareOfflineRepairAssessment,'function');
 if(fault==='unverified')f.draft.captures[0].verified=false;
 if(fault==='foreign')f.draft.actor=id();
 if(fault==='finish-exists')f.ctx.currentExecutionFinishId=id();
 await assert.rejects(f.m.prepareOfflineRepairAssessment(f.h.identity,f.h.project,f.h.task,f.draft));assert.equal(f.saved,undefined);
});
test('signed REPAIR assessment refuses stale assessment and unresolved repair batch',async()=>{
 const stale=repairFixture();stale.ctx.currentAssessmentId=id();
 await assert.rejects(stale.m.prepareOfflineRepairAssessment(stale.h.identity,stale.h.project,stale.h.task,stale.draft));assert.equal(stale.saved,undefined);
 const pending=repairFixture();pending.h.rows.push({identity:pending.h.identity,projectId:pending.h.project,phase:'PREPARED',proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{kind:'REPAIR_ASSESSMENT',taskId:pending.h.task,assignmentId:pending.h.snapshot.assignmentId,repair:{resourceId:pending.ctx.itemId}}]})});
 await assert.rejects(pending.m.prepareOfflineRepairAssessment(pending.h.identity,pending.h.project,pending.h.task,pending.draft));assert.equal(pending.saved,undefined);
});
test('signed REPAIR assessment does not sign twice from the same reconciled snapshot',async()=>{
 const f=repairFixture();
 f.h.rows.push({identity:f.h.identity,projectId:f.h.project,phase:'RECONCILED',proof:{kind:'signed-field-batch'},
  body:JSON.stringify({operations:[{kind:'REPAIR_ASSESSMENT',snapshotId:f.h.snapshot.id,taskId:f.h.task,
   assignmentId:f.h.snapshot.assignmentId,repair:{resourceId:f.ctx.itemId}}]})});
 await assert.rejects(f.m.prepareOfflineRepairAssessment(f.h.identity,f.h.project,f.h.task,f.draft),/snapshot_refresh_required/);
 assert.equal(f.saved,undefined);
});
for(const operation of ['start','finish'])test('signed REPAIR '+operation+' refuses absent canonical predecessor',async()=>{
 const f=repairFixture(),fn=operation==='start'?f.m.prepareOfflineRepairStart:f.m.prepareOfflineRepairFinish;assert.equal(typeof fn,'function');
 await assert.rejects(fn(f.h.identity,f.h.project,f.h.task,f.draft));assert.equal(f.saved,undefined);
});
function addReconciledRepair(f,kind,effectId,body,outcome){
 const origin=id(),op={schemaVersion:1,originId:origin,effectId,kind,taskId:f.h.task,assignmentId:f.h.snapshot.assignmentId,originalActorId:f.h.identity.actor,sourceDeviceId:f.h.device,snapshotId:f.h.snapshot.id,taskVersion:f.h.snapshot.taskVersion,repair:{resourceId:f.ctx.itemId,...body}};
 f.h.rows.push({identity:f.h.identity,projectId:f.h.project,phase:'RECONCILED',proof:{kind:'signed-field-batch',registrationId:f.h.registration,deviceId:f.h.device},body:JSON.stringify({operations:[op]}),verifiedItems:[{originId:origin,effectId,canonicalOriginId:origin,kind,state:'COMMITTED'}],receipt:{items:[{originId:origin,effectId,canonicalOriginId:origin,kind,state:'COMMITTED',durableAcknowledgment:true,outcome:{id:effectId,itemId:f.ctx.itemId,taskId:f.h.task,...outcome}}]}});
}

for(const fault of ['none','empty-policy','empty-policy-extra-stop','source','receipt','binding','version','actor','revocation','session'])test('hybrid assessment validates signed custody and current source: '+fault,async()=>{
 const f=repairFixture(),assessmentId=id();Object.assign(f.ctx,{mode:'FastTrack',currentAssessmentId:assessmentId,policy:{stopConditions:['UNSAFE']}});
 const assessment={originId:id(),fieldFirstStartId:f.origin,measurements:f.draft.measurements.map(m=>({...m,value:{decimal:String(m.value)}})),evidence:f.draft.captures.map(c=>({captureOriginId:c.id,fileId:c.upload.fileId,purpose:c.purpose,checksumSha256:c.checksum,mediaType:c.mediaType,capturedAt:c.capturedAt})),locationProof:f.draft.locationProof,stopConditions:{UNSAFE:false}};
 if(fault.startsWith('empty-policy')){f.ctx.policy.stopConditions=[];if(fault==='empty-policy')delete assessment.stopConditions;}
 addReconciledRepair(f,'REPAIR_ASSESSMENT',assessmentId,{assessment},{readiness:'READY',stage:'PRE_EXECUTION',firstStartId:f.origin});
 const task={id:f.h.task,projectId:f.h.project,assignedToUserId:f.h.identity.actor,assignmentId:f.h.snapshot.assignmentId,firstStartOriginId:f.origin,purpose:'PostRepair',mode:'CONDITIONAL_FT',repairContext:{packageId:f.ctx.packageId,itemId:f.ctx.itemId,bindingId:f.ctx.bindingId,itemVersion:f.ctx.itemVersion,mode:'FAST_TRACK',status:'Assigned'}};
 if(fault==='source')f.draft.measurements[0].value=99;
 if(fault==='receipt')f.h.rows.at(-1).receipt.items[0].durableAcknowledgment=false;
 if(fault==='binding')task.repairContext.bindingId=id();
 if(fault==='version')task.repairContext.itemVersion='AAAAAAAAB9I=';
 if(fault==='actor')task.assignedToUserId=id();
 if(fault==='revocation')f.h.rows.push({projectId:f.h.project,proof:{kind:'revocation',registrationId:f.h.registration}});
 if(fault==='session')f.onHistory(()=>f.switch());
 assert.equal(typeof f.m.readSignedRepairAssessment,'function');
 if(['none','empty-policy'].includes(fault)){const source=await f.m.readSignedRepairAssessment(f.h.identity,f.h.project,f.h.task,task);assert.equal(source.assessmentId,assessmentId);assert.equal(source.itemVersion,f.ctx.itemVersion);}
 else await assert.rejects(f.m.readSignedRepairAssessment(f.h.identity,f.h.project,f.h.task,task));
});
test('signed REPAIR start uses reconciled assessment and current approved source',async()=>{
 const f=repairFixture(),assessmentId=id();f.ctx.currentAssessmentId=assessmentId;
 addReconciledRepair(f,'REPAIR_ASSESSMENT',assessmentId,{assessment:{originId:id(),fieldFirstStartId:f.origin,measurements:f.draft.measurements.map(m=>({...m,value:{decimal:String(m.value)}})),evidence:f.draft.captures.map(c=>({captureOriginId:c.id,fileId:c.upload.fileId,purpose:c.purpose,checksumSha256:c.checksum,mediaType:c.mediaType,capturedAt:c.capturedAt})),locationProof:f.draft.locationProof,deviceId:f.h.device}},{readiness:'READY',stage:'PRE_EXECUTION',firstStartId:f.origin});
 await f.m.prepareOfflineRepairStart(f.h.identity,f.h.project,f.h.task,f.draft);
 assert.equal(f.saved[0].kind,'REPAIR_EXECUTION_START');assert.equal(f.saved[0].repair.start.assessmentId,assessmentId);
});
test('signed REPAIR start matches actual serialized offline assessment with null optional fields, normalized UTC offset and admission fileId mapping',async()=>{
 const proto={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/api/crewOfflineProtocol.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:proto,exports:proto.exports,require:()=>({})});
 const f=repairFixture(),assessmentId=id();f.ctx.currentAssessmentId=assessmentId;
 f.draft.measurements=[{sampleId:id(),type:'DepressionDepth',value:14,state:'KNOWN',dimension:'DEPTH',unit:'cm',instrument:'RULER',method:'DIRECT'}];
 f.draft.locationProof={kind:'ROUTE_CHAINAGE',observedChainageMeters:150};
 f.draft.captures[0].capturedAt='2026-11-26T14:56:40.120Z';
 f.draft.captures[0].size=31300;
 f.draft.captures[0].offlineUpload={originId:assessmentId};
 const rawOp={schemaVersion:1,originId:assessmentId,effectId:assessmentId,kind:'REPAIR_ASSESSMENT',originalActorId:f.h.identity.actor,sourceDeviceId:f.h.device,
  snapshotId:f.h.snapshot.id,taskId:f.h.task,assignmentId:f.h.snapshot.assignmentId,taskVersion:f.h.snapshot.taskVersion,corePayloadHash:'b'.repeat(64),dependencies:[],claimedFinishedAt:null,
  fieldAction:null,fieldStart:null,fieldSubmission:null,
  repair:{resourceId:f.ctx.itemId,action:'assessment',start:null,finish:null,assessment:{originId:assessmentId,fieldFirstStartId:f.origin,deviceId:f.h.device,
   measurements:f.draft.measurements.map(m=>({...m,value:{decimal:String(m.value)}})),
   evidence:f.draft.captures.map(c=>({captureOriginId:c.id,fileId:null,purpose:c.purpose,sizeBytes:c.size,checksumSha256:c.checksum,mediaType:c.mediaType,capturedAt:c.capturedAt})),
   locationProof:f.draft.locationProof}}};
 const serializedOp=JSON.parse(proto.exports.serializeOfflineOperation(rawOp));
 f.h.rows.push({identity:f.h.identity,projectId:f.h.project,phase:'RECONCILED',proof:{kind:'signed-field-batch',registrationId:f.h.registration,deviceId:f.h.device},body:JSON.stringify({operations:[serializedOp]}),verifiedItems:[{originId:assessmentId,effectId:assessmentId,canonicalOriginId:assessmentId,kind:'REPAIR_ASSESSMENT',state:'COMMITTED'}],receipt:{items:[{originId:assessmentId,effectId:assessmentId,canonicalOriginId:assessmentId,kind:'REPAIR_ASSESSMENT',state:'COMMITTED',durableAcknowledgment:true,outcome:{id:assessmentId,itemId:f.ctx.itemId,taskId:f.h.task,readiness:'READY',stage:'PRE_EXECUTION',firstStartId:f.origin}}]}});
 await f.m.prepareOfflineRepairStart(f.h.identity,f.h.project,f.h.task,f.draft);
 assert.equal(f.saved[0].kind,'REPAIR_EXECUTION_START');assert.equal(f.saved[0].repair.start.assessmentId,assessmentId);
 f.saved=undefined;
 await assert.rejects(f.m.prepareOfflineRepairStart(f.h.identity,f.h.project,f.h.task,{...f.draft,measurements:[{...f.draft.measurements[0],value:15}]}),/repair_assessment_source_changed/);
});
test('signed REPAIR finish uses reconciled execution start',async()=>{
 const f=repairFixture(),startId=id();f.ctx.state='InProgress';f.ctx.currentExecutionStartId=startId;
 addReconciledRepair(f,'REPAIR_EXECUTION_START',startId,{start:{originId:id(),fieldFirstStartId:f.origin,assessmentId:id(),claimedAt:'2026-11-25T00:00:00Z',deviceId:f.h.device}},{firstStartId:f.origin});
 await f.m.prepareOfflineRepairFinish(f.h.identity,f.h.project,f.h.task);
 assert.equal(f.saved[0].kind,'REPAIR_EXECUTION_FINISH');assert.equal(f.saved[0].repair.finish.executionStartId,startId);
 assert.equal(f.saved[0].schemaVersion,1);assert.equal(f.saved[0].timeObservation,undefined);
});

test('new NORMAL execution signs time metadata against its project and registration',async()=>{
 const observation={anchorId:id(),anchorVersion:'a'.repeat(64),unit:'MILLISECONDS',
  anchorReceivedMonotonicMilliseconds:100,eventMonotonicMilliseconds:200,
  continuityKind:'ANDROID_BOOT_COUNT',continuityValue:'7',originalExchangeObserved:true};
 let source;
 const f=repairFixture(async (...args)=>{source=args;return observation;});
 const startId=id();f.ctx.state='InProgress';f.ctx.currentExecutionStartId=startId;
 addReconciledRepair(f,'REPAIR_EXECUTION_START',startId,{start:{fieldFirstStartId:f.origin}},{firstStartId:f.origin});
 await f.m.prepareOfflineRepairFinish(f.h.identity,f.h.project,f.h.task);
 assert.deepEqual(source,[f.h.identity,f.h.project,f.h.registration,f.h.device]);
 assert.equal(f.saved[0].schemaVersion,2);
 assert.deepEqual(f.saved[0].timeObservation,observation);
});

function previousSessionStart(f){
 const startId=id();f.ctx.state='InProgress';f.ctx.currentExecutionStartId=startId;
 addReconciledRepair(f,'REPAIR_EXECUTION_START',startId,{start:{originId:id(),fieldFirstStartId:f.origin,assessmentId:id(),claimedAt:'2026-11-25T00:00:00Z',deviceId:f.h.device}},{firstStartId:f.origin});
 const old=f.h.rows.at(-1);old.identity={...f.h.identity,scope:'previous-session'};
 const confirm={identity:f.h.identity,projectId:f.h.project,phase:'RECONCILED',proof:{kind:'session-confirm',registrationId:f.h.registration,confirmedScope:f.h.identity.scope,snapshotIds:[]}};
 f.h.rows.push(confirm);return {old,confirm,startId};
}
test('takeover REPAIR finish accepts a confirmed predecessor from an earlier session without rewriting it',async()=>{
 const f=repairFixture(),{old,startId}=previousSessionStart(f),before=JSON.stringify(old);
 await f.m.prepareOfflineRepairFinish(f.h.identity,f.h.project,f.h.task);
 assert.equal(f.saved[0].repair.finish.executionStartId,startId);assert.equal(JSON.stringify(old),before);
});
for(const fault of ['confirmation','revocation','actor','environment','partition','role','registration','receipt','session-switch'])test('takeover REPAIR cross-session predecessor rejects '+fault,async()=>{
 const f=repairFixture(),{old}=previousSessionStart(f);
 if(fault==='confirmation')f.h.rows.pop();
 if(fault==='revocation')f.h.rows.push({projectId:f.h.project,proof:{kind:'revocation',registrationId:f.h.registration}});
 if(['actor','environment','partition','role'].includes(fault))old.identity[fault]='foreign';
 if(fault==='registration')old.proof.registrationId=id();
 if(fault==='receipt')old.receipt.items[0].durableAcknowledgment=false;
 if(fault==='session-switch')f.onList(()=>f.switch());
 await assert.rejects(f.m.prepareOfflineRepairFinish(f.h.identity,f.h.project,f.h.task));assert.equal(f.saved,undefined);
});


for(const fault of ['none','changed-measurement','unrelated-scope','missing-confirmation','session-during-read'])test('takeover REPAIR start reads original assessment draft without adopting it: '+fault,async()=>{
 const f=repairFixture(),assessmentId=id();f.ctx.currentAssessmentId=assessmentId;
 addReconciledRepair(f,'REPAIR_ASSESSMENT',assessmentId,{assessment:{originId:id(),fieldFirstStartId:f.origin,measurements:f.draft.measurements.map(m=>({...m,value:{decimal:String(m.value)}})),evidence:f.draft.captures.map(c=>({captureOriginId:c.id,fileId:c.upload.fileId,purpose:c.purpose,checksumSha256:c.checksum,mediaType:c.mediaType,capturedAt:c.capturedAt})),locationProof:f.draft.locationProof,deviceId:f.h.device}},{readiness:'READY',stage:'PRE_EXECUTION',firstStartId:f.origin});
 const old=f.h.rows.at(-1);old.identity={...f.h.identity,scope:'previous-session'};f.draft.scope=old.identity.scope;
 f.h.rows.push({identity:f.h.identity,projectId:f.h.project,phase:'RECONCILED',proof:{kind:'session-confirm',registrationId:f.h.registration,confirmedScope:f.h.identity.scope}});
 if(fault==='changed-measurement')f.draft.measurements[0].value++;
 if(fault==='unrelated-scope')f.draft.scope='unrelated-session';
 if(fault==='missing-confirmation')f.h.rows.pop();
 if(fault==='session-during-read')f.onHistory(()=>f.switch());
 const before=JSON.stringify({old,draft:f.draft});
 const pending=f.m.prepareOfflineRepairStart(f.h.identity,f.h.project,f.h.task);
 if(fault==='none'){await pending;assert.equal(f.saved[0].repair.start.assessmentId,assessmentId);}
 else {await assert.rejects(pending);assert.equal(f.saved,undefined);}
 assert.equal(JSON.stringify({old,draft:f.draft}),before);
});
for(const phase of ['RECEIVED','UNKNOWN_OUTCOME'])test('takeover REPAIR prevents a new command while earlier session is '+phase,async()=>{
 const f=repairFixture();f.h.rows.push({identity:{...f.h.identity,scope:'previous-session'},projectId:f.h.project,phase,proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{kind:'REPAIR_ASSESSMENT',taskId:f.h.task,assignmentId:f.h.snapshot.assignmentId,repair:{resourceId:f.ctx.itemId}}]})});
 await assert.rejects(f.m.prepareOfflineRepairAssessment(f.h.identity,f.h.project,f.h.task,f.draft),/pending_reconciliation/);assert.equal(f.saved,undefined);
});

function fixture(status='NewAssigned'){
 const identity={actor:id(),role:'REPAIR_CREW',environment:'http://fixture/api/v1',scope:'A',partition:'fixture'},project=id(),task=id(),device=id(),registration=id();
 const snapshot={id:id(),taskId:task,assignmentId:id(),originalActorId:identity.actor,deviceRegistrationId:registration,taskVersion:'AAAAAAAAB9E=',snapshot:{id:task,projectId:project,originalActorId:identity.actor,status,repair:null,location:{}}};snapshot.snapshot.assignmentId=snapshot.assignmentId;
 const protocol=load('src/api/crewOfflineProtocol.ts');let active=true,saved=null,calls=0,reads=0,probes=0;
 const rows=[{projectId:project,proof:{kind:'enrollment'},receipt:{id:registration}}];
 const snapshotRow={identity,projectId:project,phase:'RECONCILED',proof:{kind:'snapshot'},body:JSON.stringify({taskId:task}),receipt:snapshot};
 const guard=()=>{if(!active)throw Error('session_changed');};
 let editorSource=null;
 const source={identity,get rows(){return [...rows,snapshotRow];},body:r=>JSON.parse(r.body),assertCurrent:guard};
 const journal={openOfflineJournal:async()=>({list:async()=>rows,readSource:async()=>{reads++;return source;}}),
  assertOfflineSourceIdentity:(operation,owner)=>{assert.equal(operation,source);assert.equal(owner,identity);guard();},
  sameOfflinePartition:(a,b)=>!!(a&&b&&a.actor===b.actor&&a.environment===b.environment&&a.partition===b.partition&&a.role===b.role)};
 const module=load('src/api/crewOfflineField.ts',{'./crewFieldDraft':load('src/api/crewFieldDraft.ts',new Proxy({},{has:()=>true,get:()=>({})})),'./crewSafetyWorkflow':{crewReadGuard:guard},'./crewOfflineEditorStorage':{readValidatedCrewEditorTask:async(_i,_p,_t,snap)=>{if(!editorSource?.detail||editorSource.detail.version!==snap.taskVersion||editorSource.detail.assignmentId!==snap.assignmentId||editorSource.detail.assignedToUserId!==snap.originalActorId)throw Error('crew_editor_snapshot_changed');return editorSource;}},'./crewOfflineDevice':{inspectOfflineDevice:async()=>{probes++;return {deviceId:device};},readLocalOfflineSources:async(_i,_p,_r,_d,operation)=>{assert.equal(operation,source);return {device:{id:registration},snapshots:[snapshot]};}},'./crewOfflineWorkflow':{requireOfflineNativeAcceptance:guard},'./crewAssignmentAuthority':{hasCrewAssignmentEnded:async()=>false,crewAssignmentEndRevision:()=>0},'./crewOfflineJournal':journal,'./crewOfflineProtocol':protocol,'../offline/crewSignedSync':{prepareSignedFieldBatch:async(...args)=>{guard();calls++;saved=args;return {phase:'PREPARED',body:await protocol.canonicalOfflineAttached(id(),registration,args[3],'test-only',sha)};}},'../offline/checksum':{generateChecksum:sha},'../utils/uuid':{uuidv4:id}});
 return {module,identity,project,task,snapshot,device,registration,rows,source,setEditor:v=>{editorSource=v;},get saved(){return saved;},get calls(){return calls;},get reads(){return reads;},get probes(){return probes;},switch:()=>active=false};
}

test('POINT restart opens downloaded points in signed-only mode without normal draft or task authority',async()=>{
 const {screen}=require('./helpers/roadfe-screen.cjs'),h=fixture('InProgress');
 h.snapshot.snapshot.fieldPointAuthority={schemaVersion:3};
 const args=[h.identity,h.project,h.task];
 await assert.rejects(h.module.readOfflineCrewTask(...args,undefined,undefined,'display'),/task_snapshot_required/);
 h.source.rows.at(-1).body=JSON.stringify({taskId:h.task,prepareFieldPoints:true});
 await assert.rejects(h.module.readOfflineCrewTask(...args),/task_snapshot_required/);
 const task={id:h.task,projectId:h.project,detail:{taskCode:'QA'}};
 let available=false,requested;
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:h.identity,projectId:h.project,taskId:h.task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{sameQueueIdentity:()=>true},'../../api/crewOfflineField':h.module,
  '../../api/crewOfflineEditorStorage':{readValidatedCrewEditorTask:async(...args)=>{assert.equal(args.at(-1),'field-points');if(!available)throw Error('missing');return task;}},
  '../../api/crewOfflinePreparation':{recoverAndDownloadCrewOfflineTask:async(...args)=>{requested=args;available=true;}},
  '../../api/crewOfflineJournal':{},'../../api/crewFieldDraft':{}
 }});
 ui.render();await ui.flush();
 assert.equal(ui.nodes().some(n=>n.type==='CrewFieldPointWorkflow'),false);
 assert.equal(ui.nodes().find(n=>n.type==='CrewOfflinePointPanel').props.scope.assignmentId,h.snapshot.assignmentId);
 await ui.press('Tải lại dữ liệu điểm');await ui.flush();
 assert.deepEqual(requested,[...args,undefined,true,'field-points']);
 const workflow=ui.nodes().find(n=>n.type==='CrewFieldPointWorkflow');
 assert.equal(workflow.props.offlineOnly,true);assert.equal(workflow.props.task,task);
 assert.equal(ui.nodes().some(n=>n.type==='CrewLateClaimPanel'||n.type==='Button'),false);
 ui.unmount();
});

test('snapshot validation reuses a journal read and a native probe only when supplied for the same operation',async()=>{
 const h=fixture();
 assert.equal((await h.module.readOfflineCrewTask(h.identity,h.project,h.task)).snapshot,h.snapshot);
 assert.equal(h.reads,1);assert.equal(h.probes,1);
 assert.equal((await h.module.readOfflineCrewTask(h.identity,h.project,h.task,{source:h.source,probe:{deviceId:h.device}})).snapshot,h.snapshot);
 assert.equal(h.reads,1);assert.equal(h.probes,1);
 await h.module.readOfflineCrewTask(h.identity,h.project,h.task);
 assert.equal(h.reads,2);assert.equal(h.probes,2);
});

function submissionFixture(){
 const h=fixture('InProgress'),origin=id();
 const start={originId:origin,effectId:origin,kind:'FIELD_START',taskId:h.task,assignmentId:h.snapshot.assignmentId,originalActorId:h.identity.actor,sourceDeviceId:h.device};
 h.rows.push({identity:h.identity,projectId:h.project,phase:'RECONCILED',proof:{kind:'signed-field-batch',registrationId:h.registration,deviceId:h.device},body:JSON.stringify({operations:[start]}),verifiedItems:[{originId:origin,effectId:origin,canonicalOriginId:origin,kind:'FIELD_START',state:'COMMITTED',serverReceivedAt:'2026-11-25T00:00:00Z'}]});
 const draft={actor:h.identity.actor,scope:h.identity.scope,environment:h.identity.environment,projectId:h.project,taskId:h.task,locationProof:{kind:'GPS',longitude:106.5,latitude:10.5},measurements:[{sampleId:'depth',type:'DepressionDepth',value:1.25,state:'KNOWN',dimension:'LENGTH',unit:'cm',instrument:'ruler',method:'manual',longitude:106.5,latitude:10.5}],captures:[{id:id(),purpose:'BEFORE',checksum:'a'.repeat(64),mediaType:'image/jpeg',verified:true,upload:{id:id(),fileId:id(),status:'VERIFIED'},capturedAt:'2026-11-25T00:00:00Z'}]};
 return {h,draft,origin};
}

for(const purpose of ['Verification','PreMeasurement'])test('signed visit includes real observation without measurement/evidence/GPS: '+purpose,async()=>{
 const {h,draft}=submissionFixture();Object.assign(h.snapshot.snapshot,{taskMode:'MEASURE_ONLY',purpose});
 draft.measurements=[];draft.captures=[];draft.locationProof=null;
 draft.visitObservation={outcome:'DEFECT_NOT_OBSERVED',occurredAt:'2026-11-28T01:02:03Z',detail:'Walked both verges',inspectedArea:'Bridge entrance'};
 const pending=h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,draft);draft.visitObservation.detail='Edited after tap';
 const result=await pending,op=h.saved[3].at(-1),submission=JSON.parse(result.body).operations.at(-1).fieldSubmission;
 assert.equal(submission.visitObservation.detail,'Walked both verges');assert.equal(submission.visitObservation.occurredAt,'2026-11-28T01:02:03+00:00');
 assert.equal(submission.measurements.length,0);assert.equal(submission.evidence.length,0);assert.equal(submission.locationProof,null);
 assert.equal(op.corePayloadHash,await load('src/api/crewOfflineProtocol.ts').fieldCoreHash(op,sha));
});

for(const fault of ['mode','missing-mode','wrong-mode-with-editor-alias','purpose','measurements','area','unexpected-area','time','session'])test('signed visit fails closed for '+fault,async()=>{
 const {h,draft}=submissionFixture();Object.assign(h.snapshot.snapshot,{taskMode:'MEASURE_ONLY',purpose:'Verification'});
 if(fault!=='measurements')draft.measurements=[];draft.captures=[];draft.locationProof=null;
 draft.visitObservation={outcome:'DEFECT_NOT_OBSERVED',occurredAt:'2026-11-28T01:02:03Z',detail:'Walked both verges',inspectedArea:'Bridge entrance'};
 if(fault==='mode')h.snapshot.snapshot.taskMode='NORMAL';if(fault==='purpose')h.snapshot.snapshot.purpose='PostRepair';
 if(fault==='missing-mode')delete h.snapshot.snapshot.taskMode;
 if(fault==='wrong-mode-with-editor-alias')Object.assign(h.snapshot.snapshot,{taskMode:'NORMAL',mode:'MEASURE_ONLY'});
 if(fault==='area')draft.visitObservation.inspectedArea='';if(fault==='unexpected-area')draft.visitObservation.outcome='SITE_INACCESSIBLE';
 if(fault==='time')draft.visitObservation.occurredAt='invalid';
 const pending=h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,draft);if(fault==='session')h.switch();
 await assert.rejects(pending);assert.equal(h.calls,0);
});

test('visit canonical field omits old nulls and participates in core and envelope hashes',async()=>{
 const {h,draft}=submissionFixture(),protocol=load('src/api/crewOfflineProtocol.ts');await h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,draft);
 const op=h.saved[3].at(-1),legacy=protocol.serializeOfflineOperation(op),hash=await protocol.fieldCoreHash(op,sha);
 assert.doesNotMatch(legacy,/visitObservation/);op.fieldSubmission.visitObservation=null;
 assert.equal(protocol.serializeOfflineOperation(op),legacy);assert.equal(await protocol.fieldCoreHash(op,sha),hash);
 op.fieldSubmission.visitObservation={outcome:'SITE_INACCESSIBLE',occurredAt:'2026-11-28T01:02:03Z',detail:'Gate locked'};
 const current=protocol.serializeOfflineOperation(op);assert.notEqual(await protocol.fieldCoreHash(op,sha),hash);assert.notEqual(await sha(current),await sha(legacy));
 assert.match(current,/"visitObservation":\{"outcome":"SITE_INACCESSIBLE","occurredAt":"2026-11-28T01:02:03\u002B00:00","detail":"Gate locked","inspectedArea":null\}/);
});
test('signed FIELD submission freezes real draft evidence, decimals and verified start lineage',async()=>{
 const {h,draft,origin}=submissionFixture();assert.equal(typeof h.module.prepareOfflineFieldSubmission,'function');
 const coords={longitude:0,latitude:0,accuracyMeters:0,source:'CAPTURE',acquiredAt:'2026-11-25T00:00:00Z'};
 const missing={...draft.captures[0],id:id(),upload:{id:id(),fileId:id(),status:'VERIFIED'}};
 draft.captures[0].coordinates=coords;
 draft.captures.push(missing);
 const pending=h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,draft);draft.measurements[0].value=99;draft.captures[0].checksum='b'.repeat(64);
 draft.captures[0].coordinates={...coords,longitude:1};
 const saved=await pending,op=h.saved[3][0],body=JSON.parse(saved.body).operations[0];
 assert.equal(op.kind,'FIELD_SUBMISSION');assert.equal(op.fieldSubmission.startOriginId,origin);assert.equal(body.fieldSubmission.measurements[0].value,1.25);assert.equal(body.fieldSubmission.evidence[0].checksumSha256,'a'.repeat(64));assert.equal(body.fieldSubmission.evidence[0].fileId,draft.captures[0].upload.fileId);assert.equal(body.snapshotId,h.snapshot.id);assert.equal(body.fieldSubmission.captureType,'MEASUREMENT');
 assert.deepEqual(body.fieldSubmission.evidence[0].coordinates,{...coords,acquiredAt:'2026-11-25T00:00:00+00:00'});
 assert.equal(Object.hasOwn(body.fieldSubmission.evidence[1],'coordinates'),false);
});
for(const change of ['unverified','foreign-draft','online-command','missing-receipt','foreign-start','repair','supplement','nonfinite','session-switch'])test('signed FIELD submission refuses '+change,async()=>{
 const {h,draft}=submissionFixture();
 if(change==='unverified')draft.captures[0].verified=false;
 if(change==='foreign-draft')draft.scope='other';
 if(change==='online-command')draft.command={key:id()};
 if(change==='missing-receipt')h.rows[1].verifiedItems=[];
 if(change==='foreign-start')h.rows[1].identity={...h.identity,scope:'other'};
 if(change==='repair')draft.repairClaim={};
 if(change==='supplement')draft.supplement={};
 if(change==='nonfinite'){draft.measurements[0].value=NaN;draft.measurements[0].state='UNKNOWN';draft.measurements[0].unknownReason='Chưa đo';}
 if(change==='session-switch'){const pending=h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,draft);h.switch();await assert.rejects(pending,/session/);assert.equal(h.calls,0);return;}
 assert.equal(typeof h.module.prepareOfflineFieldSubmission,'function');await assert.rejects(h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,draft));assert.equal(h.calls,0);
});
test('FIELD offline exposes an explicit producer from reconciled local snapshots',async()=>{const h=fixture();assert.equal(typeof h.module.prepareOfflineFieldStart,'function');const r=await h.module.prepareOfflineFieldStart(h.identity,h.project,h.task);assert.equal(r.phase,'PREPARED');const ops=h.saved[3];assert.deepEqual(Array.from(ops,x=>x.kind),['FIELD_ACCEPT','FIELD_START']);assert.equal(ops[1].dependencies[0],ops[0].originId);assert.equal(ops[1].fieldStart.originId,ops[1].originId);assert.equal(ops[1].fieldStart.deviceId,h.device);for(const op of ops){assert.equal(op.snapshotId,h.snapshot.id);assert.equal(op.taskVersion,h.snapshot.taskVersion);assert.equal(op.originalActorId,h.identity.actor);assert.equal(op.corePayloadHash,await sha('{"id":"'+h.task+'","input":'+(op.kind==='FIELD_ACCEPT'?r.body.match(/"fieldAction":(\{[^}]+\})/)[1]:JSON.stringify(op.fieldStart)).replace(/\.(\d*?)0+Z"/g,(_,f)=>(f?'.'+f:'')+'Z"').replace(/Z"/g,'+00:00"')+',"originalActorId":"'+h.identity.actor+'"}'));}});
test('accepted snapshot produces only start; never accepts twice',async()=>{const h=fixture('Accepted');assert.equal(typeof h.module.prepareOfflineFieldStart,'function');await h.module.prepareOfflineFieldStart(h.identity,h.project,h.task);assert.equal(h.saved[3].length,1);assert.equal(h.saved[3][0].kind,'FIELD_START');assert.equal(h.saved[3][0].dependencies.length,0);});
for(const state of ['InProgress','Submitted','Completed','SupplementRequired','Cancelled',null,'UNKNOWN'])test('offline start denies unsupported source status '+state,async()=>{const h=fixture(state);assert.equal(typeof h.module.prepareOfflineFieldStart,'function');await assert.rejects(h.module.prepareOfflineFieldStart(h.identity,h.project,h.task));assert.equal(h.calls,0);});
test('offline start refuses changed session before local reads/signing',async()=>{const h=fixture();assert.equal(typeof h.module.prepareOfflineFieldStart,'function');h.switch();await assert.rejects(h.module.prepareOfflineFieldStart(h.identity,h.project,h.task),/session/);assert.equal(h.calls,0);});

test('snapshot screen only prepares after explicit tap and prevents duplicate taps',async()=>{
 const {screen,deferred}=require('./helpers/roadfe-screen.cjs'),h=fixture(),wait=deferred();let prepared=0;
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:h.identity,projectId:h.project,taskId:h.task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{currentQueueIdentity:()=>h.identity,sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>({snapshot:{...h.snapshot,downloadedAt:'2026-11-25T00:00:00Z'},facts:h.snapshot.snapshot}),recordOfflineFieldStart:async()=>{prepared++;return wait.promise;}},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[]})}
  ,'../../api/crewOfflinePreparation':{},'../../api/crewFieldDraft':{currentFieldContext:()=>null}
 }});ui.render();await ui.flush();assert.equal(prepared,0);
 const first=ui.press('Nhận và bắt đầu offline');ui.press('Nhận và bắt đầu offline');assert.equal(prepared,1);
 wait.resolve({phase:'PREPARED',body:JSON.stringify({operations:[{kind:'FIELD_START',taskId:h.task}]})});await first;await ui.flush();assert.match(JSON.stringify(ui.nodes()),/chưa gửi tới máy chủ/i);assert.ok(!ui.nodes().some(n=>n.type==='Button'&&n.props.title==='Nhận và bắt đầu offline'));ui.unmount();
});

test('offline snapshot can refresh an assigned task before any signed record exists',async()=>{
 const {screen}=require('./helpers/roadfe-screen.cjs'),h=fixture();let downloads=0;
 const source={snapshot:{...h.snapshot,downloadedAt:'2026-11-25T00:00:00Z'},facts:h.snapshot.snapshot};
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:h.identity,projectId:h.project,taskId:h.task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{currentQueueIdentity:()=>h.identity,sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>source},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[]})},
  '../../api/crewOfflinePreparation':{recoverAndDownloadCrewOfflineTask:async(...args)=>{downloads++;assert.deepEqual(args,[h.identity,h.project,h.task,undefined,true]);}}
 }});
 ui.render();await ui.flush();assert.equal(downloads,0);
 assert.ok(ui.nodes().some(n=>n.type==='Button'&&n.props.title==='Tải phiên bản mới'));
 await ui.press('Tải phiên bản mới');await ui.flush();assert.equal(downloads,1);
 assert.ok(JSON.stringify(ui.nodes()).includes('Đã tải và đối soát bản dữ liệu mới'));
 ui.unmount();
});

test('FastTrack stop observations require explicit choices and save before signing the displayed snapshot',async()=>{
 const {screen,deferred}=require('./helpers/roadfe-screen.cjs'),f=repairFixture(),signWait=deferred();let saves=0,signs=0;
 f.ctx.mode='FastTrack';f.ctx.policy={stopConditions:['DANGER','Không tiếp cận được']};
 const binding='displayed-snapshot-binding',source={snapshot:f.h.snapshot,facts:{status:'InProgress',repair:f.ctx}};
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:f.h.identity,projectId:f.h.project,taskId:f.h.task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{currentQueueIdentity:()=>f.h.identity,sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>source},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[]})},
  '../../api/crewOfflinePreparation':{readOfflineFastTrackEligibility:async()=>null},
  '../../api/crewFieldDraft':{currentFieldContext:()=>f.draft,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>f.draft,signedCaptureReady:load('src/api/crewFieldDraft.ts',new Proxy({},{has:()=>true,get:()=>({})})).signedCaptureReady},
  '../../api/crewOfflineRepair':{
   offlineRepairStopConditionsBinding:()=>binding,readOfflineRepairStopConditions:async(...args)=>{assert.equal(args[3],binding);return null;},
   saveOfflineRepairStopConditions:async(...args)=>{saves++;assert.equal(args[4],binding);assert.deepEqual(JSON.parse(JSON.stringify(args[3])),{'DANGER':false,'Không tiếp cận được':null});},
   prepareOfflineRepairAssessment:async(...args)=>{signs++;assert.equal(args[3],f.draft);assert.equal(args[5],binding);assert.deepEqual(JSON.parse(JSON.stringify(args[4])),{'DANGER':false,'Không tiếp cận được':null});return signWait.promise;}
  }
 }});
 ui.render();await ui.flush();
 const button=title=>ui.nodes().find(n=>n.type==='Button'&&n.props.title===title);
  const checkSignColors=(disabled,loading=false)=>{
   const control=screen('src/components/Button.tsx',{exportName:'Button',props:{...button('Ký đánh giá hiện trường').props,loading}});
   control.render();const tokens=control.h.load('src/design-tokens.ts').warmColors;
   const flatten=value=>Object.assign({},...[value].flat(Infinity).filter(Boolean));
   const pressable=control.nodes().find(n=>n.type==='Pressable');
   assert.equal(flatten(pressable.props.style({pressed:false})).backgroundColor,disabled&&!loading?tokens.disabledBg:tokens.primary);
   assert.equal(flatten(control.nodes().find(n=>n.type==='Text').props.style).color,disabled&&!loading?tokens.disabledText:tokens.onPrimary);
   assert.equal(pressable.props.disabled,disabled||loading);
   control.unmount();
  };
 assert.match(JSON.stringify(ui.nodes()),/Nguy hiểm tại hiện trường/);
 assert.equal(button('Lưu điều kiện dừng').props.disabled,true);assert.equal(button('Ký đánh giá hiện trường').props.disabled,true);
  checkSignColors(true);
 assert.equal(ui.nodes().filter(n=>n.type==='Button'&&['Có','Không','Chưa rõ'].includes(n.props.title)&&n.props.variant==='primary').length,0);
 await ui.press('Không');await ui.flush();assert.equal(button('Lưu điều kiện dừng').props.disabled,true);
 ui.nodes().filter(n=>n.type==='Button'&&n.props.title==='Chưa rõ')[1].props.onPress();await ui.flush();
 assert.equal(button('Lưu điều kiện dừng').props.disabled,false);assert.equal(button('Ký đánh giá hiện trường').props.disabled,true);
 await ui.press('Lưu điều kiện dừng');await ui.flush();assert.equal(saves,1);assert.equal(button('Ký đánh giá hiện trường').props.disabled,false);
  checkSignColors(false);
 assert.equal(button('Đã lưu điều kiện dừng'),undefined);assert.match(JSON.stringify(ui.nodes()),/Đã lưu điều kiện dừng/);
 await ui.press('Ký đánh giá hiện trường');await ui.flush();assert.equal(signs,1);
 assert.equal(button('Ký đánh giá hiện trường').props.loading,true);checkSignColors(true,true);
 signWait.resolve({phase:'PREPARED',proof:{kind:'signed-field-batch'},body:'{}'});await ui.flush();ui.unmount();
});

test('offline snapshot signs the persisted draft only after tap and retains one pending submission action',async()=>{
 const {screen,deferred}=require('./helpers/roadfe-screen.cjs'),{h,draft}=submissionFixture(),wait=deferred();let calls=0,read=0;
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:h.identity,projectId:h.project,taskId:h.task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{currentQueueIdentity:()=>h.identity,sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>({snapshot:{...h.snapshot,downloadedAt:'2026-11-25T00:00:00Z'},facts:h.snapshot.snapshot}),prepareOfflineFieldSubmission:async(...args)=>{calls++;assert.equal(args[3],draft);return wait.promise;}},
  '../../api/crewFieldDraft':{currentFieldContext:()=>draft,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>{read++;return draft;}},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>h.rows.slice(1)})},'../../api/crewOfflinePreparation':{}
 }});ui.render();await ui.flush();assert.equal(calls,0);assert.equal(read,1);
 const first=ui.press('Ký hồ sơ từ nháp đã lưu');ui.press('Ký hồ sơ từ nháp đã lưu');await ui.flush();assert.equal(calls,1);assert.equal(read,2);
 wait.resolve({phase:'PREPARED',proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{kind:'FIELD_SUBMISSION',taskId:h.task}]})});await first;await ui.flush();
 assert.ok(!ui.nodes().some(n=>n.type==='Button'&&n.props.title==='Ký hồ sơ từ nháp đã lưu'));
 assert.ok(!ui.nodes().some(n=>n.type==='Button'&&n.props.title==='Mở Đồng bộ'));ui.unmount();
});

test('persisted local FIELD start explains the next step without a contradictory unavailable warning',async()=>{
 const {screen}=require('./helpers/roadfe-screen.cjs'),{h,draft}=submissionFixture();
 draft.offlineStart={snapshotId:h.snapshot.id};
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:h.identity,projectId:h.project,taskId:h.task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{currentQueueIdentity:()=>h.identity,sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>({snapshot:{...h.snapshot,downloadedAt:'2026-11-25T00:00:00Z'},facts:{...h.snapshot.snapshot,status:'NewAssigned'}})},
  '../../api/crewFieldDraft':{currentFieldContext:()=>draft,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>draft},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[]})},'../../api/crewOfflinePreparation':{}
 }});ui.render();await ui.flush();
 const rendered=JSON.stringify(ui.nodes());
 assert.doesNotMatch(rendered,/Bản dữ liệu này không cho phép tạo thao tác nhận/);
 assert.match(rendered,/Đã bắt đầu trên thiết bị/);
 assert.ok(ui.nodes().some(n=>n.type==='Button'&&n.props.title==='Mở hồ sơ đo kiểm'));
 assert.ok(!ui.nodes().some(n=>n.type==='Button'&&n.props.title==='Nhận và bắt đầu offline'));
 ui.unmount();
});

test('NORMAL snapshot saves an unsigned assessment once and then exposes local START',async()=>{
 const {screen,deferred}=require('./helpers/roadfe-screen.cjs'),f=repairFixture(),wait=deferred();let calls=0;
 const source={snapshot:{...f.h.snapshot,downloadedAt:'2026-11-25T00:00:00Z'},facts:{...f.h.snapshot.snapshot,status:'InProgress',repair:f.ctx}};
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:f.h.identity,projectId:f.h.project,taskId:f.h.task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{currentQueueIdentity:()=>f.h.identity,sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>source},
  '../../api/crewNormalOffline':{recordNormalOfflineStep:async(...args)=>{calls++;assert.deepEqual(args,[f.h.identity,f.h.project,f.h.task,'assessment']);return wait.promise;}},
  '../../api/crewFieldDraft':{currentFieldContext:()=>f.draft,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>f.draft,signedCaptureReady:load('src/api/crewFieldDraft.ts',new Proxy({},{has:()=>true,get:()=>({})})).signedCaptureReady},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[]})},'../../api/crewOfflinePreparation':{}
 }});
 ui.render();await ui.flush();assert.equal(calls,0);
 const first=ui.press('Lưu đánh giá trên thiết bị');ui.press('Lưu đánh giá trên thiết bị');await ui.flush();assert.equal(calls,1);
 wait.resolve({...f.draft,offlineRepair:{operations:[{}]}});await first;await ui.flush();
 assert.ok(!ui.nodes().some(n=>n.type==='Button'&&n.props.title==='Lưu đánh giá trên thiết bị'));
 assert.ok(ui.nodes().some(n=>n.type==='Button'&&n.props.title==='Bắt đầu thi công'));
 assert.match(JSON.stringify(ui.nodes()),/chưa được máy chủ xác nhận/);ui.unmount();
});

for(const kind of ['FIELD','REPAIR'])test('signed '+kind+' preserves sealed local capture with null file and declared size',async()=>{
 const f=kind==='FIELD'?submissionFixture():repairFixture(),h=f.h,c=f.draft.captures[0];
 delete c.upload;c.verified=false;c.localOnly=true;c.size=68;c.uri='file:///original.png';
 c.createKey=id();c.parts=[];c.vault={id:id()};
 if(kind==='FIELD'){
  await h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,f.draft);
  const e=h.saved[3][0].fieldSubmission.evidence[0];assert.equal(e.fileId,null);assert.equal(e.sizeBytes,68);
 }else{
  await f.m.prepareOfflineRepairAssessment(h.identity,h.project,h.task,f.draft);
  const e=f.saved[0].repair.assessment.evidence[0];assert.equal(e.fileId,null);assert.equal(e.sizeBytes,68);
 }
});

for(const status of ['NewAssigned','Accepted'])test('same outage FIELD signs dependency chain from persisted physical start '+status,async()=>{
 const f=submissionFixture(),h=f.h;h.rows.pop();h.snapshot.snapshot.status=status;
 await h.module.prepareOfflineFieldStart(h.identity,h.project,h.task);
 const operations=h.saved[3],claimedAt=operations.at(-1).fieldStart.claimedAt;
 f.draft.offlineStart={snapshotId:h.snapshot.id,registrationId:h.registration,deviceId:h.device,operations};
 await h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,f.draft);
 const all=h.saved[3],submission=all.at(-1);
 assert.deepEqual(Array.from(all,o=>o.kind),status==='NewAssigned'?['FIELD_ACCEPT','FIELD_START','FIELD_SUBMISSION']:['FIELD_START','FIELD_SUBMISSION']);
 assert.equal(all.at(-2).fieldStart.claimedAt,claimedAt);
 assert.equal(submission.dependencies[0],all.at(-2).originId);
 assert.equal(submission.fieldSubmission.startOriginId,all.at(-2).originId);
 f.draft.offlineStart.operations.at(-1).taskVersion='changed';
 await assert.rejects(h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,f.draft),/source_mismatch/);
});

test('cross-session RECONCILED FIELD_START requires session-confirm for same registration',async()=>{
 const f=submissionFixture(),h=f.h,oldStart=h.rows.at(-1);
 oldStart.identity={...h.identity,scope:'sid:previous'};
 await assert.rejects(h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,f.draft),/offline_verified_field_start_required/);
 h.rows.push({id:id(),projectId:h.project,phase:'RECONCILED',identity:h.identity,path:`/projects/${h.project}/offline/devices/${h.registration}`,
  proof:{kind:'session-confirm',registrationId:h.registration,confirmedScope:h.identity.scope,snapshotIds:[h.snapshot.id]}});
 await h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,f.draft);
 assert.equal(h.saved[3].at(-1).fieldSubmission.startOriginId,f.origin);
});

test('InProgress FIELD signs from matching retained editor firstStartOriginId when journal lacks FIELD_START',async()=>{
 const f=submissionFixture(),h=f.h,editorStart=id();
 h.rows.pop();
 await assert.rejects(h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,f.draft),/offline_verified_field_start_required/);
 h.setEditor({detail:{version:'stale',assignmentId:h.snapshot.assignmentId,assignedToUserId:h.identity.actor,status:'InProgress',firstStartOriginId:editorStart}});
 await assert.rejects(h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,f.draft),/offline_verified_field_start_required/);
 h.setEditor({detail:{version:h.snapshot.taskVersion,assignmentId:h.snapshot.assignmentId,assignedToUserId:h.identity.actor,status:'InProgress',firstStartOriginId:editorStart}});
 await h.module.prepareOfflineFieldSubmission(h.identity,h.project,h.task,f.draft);
 assert.equal(h.saved[3].at(-1).fieldSubmission.startOriginId,editorStart);
});


test('takeover REPAIR screen reaches start without adopting an old FIELD draft and ignores double tap',async()=>{
 const {screen,deferred}=require('./helpers/roadfe-screen.cjs'),f=repairFixture(),wait=deferred();let starts=0,draftReads=0,args;
 f.ctx.currentAssessmentId=id();
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:f.h.identity,projectId:f.h.project,taskId:f.h.task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{currentQueueIdentity:()=>f.h.identity,sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>({snapshot:{...f.h.snapshot,downloadedAt:'2026-11-26T00:00:00Z'},facts:{status:'InProgress',repair:f.ctx}})},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[]})},
  '../../api/crewOfflinePreparation':{},'../../api/crewFieldDraft':{currentFieldContext:()=>({}),openFieldRuntime:async()=>({}),loadFieldDraft:async()=>{draftReads++;throw Error('field_previous_session_requires_reconciliation');}},
  '../../api/crewOfflineRepair':{prepareOfflineRepairStart:async(...input)=>{starts++;args=input;return wait.promise;}}
 }});
 ui.render();await ui.flush();assert.equal(draftReads,0);
 const pending=ui.press('Ký bắt đầu sửa chữa');ui.press('Ký bắt đầu sửa chữa');assert.equal(starts,1);assert.equal(args.length,3);
 wait.resolve({phase:'PREPARED',proof:{kind:'signed-field-batch'},body:'{}'});await pending;await ui.flush();assert.match(JSON.stringify(ui.nodes()),/Đã lưu gói ký/);ui.unmount();
});

test('offline assessment reports the shared field validation and preserves the draft',async()=>{
 const {screen}=require('./helpers/roadfe-screen.cjs'),f=repairFixture(),{identity,project,task,snapshot}=f.h;
 Object.assign(f.ctx,{mode:'FastTrack',policy:{stopConditions:[]}});
 const measurements=[{...f.draft.measurements[0],type:'Area',dimension:'AREA',unit:'m²',method:'',instrument:''}];
 const draft={...f.draft,measurements};
 const originalDraft=structuredClone(draft);
 let failure;
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity,projectId:project,taskId:task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>({snapshot,facts:{status:'InProgress',repair:f.ctx}})},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[]})},
  '../../api/crewOfflinePreparation':{readOfflineFastTrackEligibility:async()=>null},
  '../../api/crewFieldDraft':{currentFieldContext:()=>draft,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>draft,signedCaptureReady:()=>true},
  '../../api/crewRepairWorkflow':f.validator,
  '../../api/crewOfflineRepair':{offlineRepairStopConditionsBinding:()=> 'local-binding',readOfflineRepairStopConditions:async()=>({}),
   prepareOfflineRepairAssessment:async(_identity,_project,_task,input)=>{
    assert.equal(input,draft);
    if(failure)throw Error(failure);
    f.validator.validateSignedRepairAssessment({originId:id(),fieldFirstStartId:id(),measurements:input.measurements});
   }}
 }});
 ui.render();await ui.flush();
 await ui.press('Ký đánh giá hiện trường');await ui.flush();
 const message=()=>ui.nodes().find(n=>n.props?.accessibilityLiveRegion==='polite'&&typeof n.props.children?.[0]==='string')?.props.children[0];
 assert.match(message()??'',/Diện tích hư hại: nhập phương pháp đo thực tế\./);
 assert.match(message(),/Diện tích hư hại: nhập dụng cụ đo thực tế\./);
 assert.match(message(),/Mở hồ sơ số đo để bổ sung\./);
 assert.deepEqual(draft,originalDraft);
 failure='repair_verified_evidence_required';
 await ui.press('Ký đánh giá hiện trường');await ui.flush();
 assert.match(message(),/Nháp chưa đủ số đo hoặc ảnh gốc hợp lệ/);
 failure='unexpected_internal_error';
 await ui.press('Ký đánh giá hiện trường');await ui.flush();
 const fallback=JSON.stringify(ui.nodes());
 assert.match(fallback,/Chưa tạo được lệnh sửa chữa/);
 assert.doesNotMatch(fallback,/unexpected_internal_error|Đã lưu gói ký trên thiết bị/);
 ui.unmount();
});

test('offline task displays the saved business code and drops it when refreshed cache cannot be validated',async()=>{
 const {screen}=require('./helpers/roadfe-screen.cjs'),f=repairFixture(),{identity,project,task,snapshot}=f.h;
 const taskCode='REPAIR-be28c19fca424a1cad990547b9acd2f3';
 const refreshed={...snapshot,taskVersion:'new-version'};
 let current=snapshot;
 Object.assign(f.ctx,{mode:'FastTrack',currentAssessmentId:id()});
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity,projectId:project,taskId:task},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>({snapshot:current,facts:{status:'InProgress',repair:f.ctx,instructions:'Hướng dẫn QA'}})},
  '../../api/crewOfflineEditorStorage':{readValidatedCrewEditorTask:async(owner,projectId,taskId,binding)=>{
   assert.deepEqual([owner,projectId,taskId,binding],[identity,project,task,current]);
   if(binding===refreshed)throw Error('crew_editor_snapshot_changed');
   return {detail:{taskCode}};
  }},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[]})},
  '../../api/crewOfflinePreparation':{readOfflineFastTrackEligibility:async()=>null,recoverAndDownloadCrewOfflineTask:async()=>{current=refreshed;}},
  '../../api/crewFieldDraft':{currentFieldContext:()=>null},
 }});
 ui.render();await ui.flush();
 const heading=()=>ui.nodes().find(n=>n.props?.label?.startsWith('REPAIR-'));
 assert.equal(heading()?.props.label,'REPAIR-BE28C19F');
 assert.equal(heading()?.props.value,taskCode);
 await ui.press('Tải phiên bản mới');await ui.flush();
 assert.equal(heading(),undefined);
 assert.match(JSON.stringify(ui.nodes()),/Hướng dẫn QA/);
 ui.unmount();
});

test('G07 FastTrack screen resumes local START and FINISH, then opens the saved packet in its queue', async () => {
 const {screen}=require('./helpers/roadfe-screen.cjs'), f=repairFixture(), {identity,project,task,snapshot}=f.h;
 const assessmentId=id(), startId=id(), finishId=id();
 Object.assign(f.ctx,{mode:'FastTrack',state:'Assigned',currentAssessmentId:assessmentId,currentExecutionStartId:null});
 const assessment={...snapshot, id:id()};
 const rows=[{identity,projectId:project,phase:'RECONCILED',proof:{kind:'signed-field-batch'},
  verifiedItems:[{kind:'REPAIR_ASSESSMENT',originId:assessmentId,effectId:assessmentId,state:'COMMITTED'}],
  body:JSON.stringify({operations:[{taskId:task,snapshotId:assessment.id,kind:'REPAIR_ASSESSMENT',originId:assessmentId}]})}];
 const operations=[{kind:'REPAIR_EXECUTION_START',taskId:task,originId:startId,effectId:startId},
  {kind:'REPAIR_EXECUTION_FINISH',taskId:task,originId:finishId,effectId:finishId,dependencies:[startId]}];
 const packet={id:id(),identity,projectId:project,phase:'PREPARED',proof:{kind:'signed-field-batch',fastTrackDossier:true},
  body:JSON.stringify({operations})};
 let draft={...f.draft,captures:[{purpose:'BEFORE',verified:true,upload:{status:'VERIFIED',fileId:'before'}}]};
 const calls=[],expiry=new Date(Date.now()+60_000).toISOString();
 const mount=()=>{
  const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',
   props:{identity,projectId:project,taskId:task},modules:{
    '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
    '../../offline/upload-queue':{sameQueueIdentity:()=>true},
    '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>({snapshot,facts:{status:'InProgress',repair:f.ctx}})},
    '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>rows})},
    '../../api/crewOfflinePreparation':{readOfflineFastTrackEligibility:async()=>({eligibility:{executionExpiresAt:expiry}})},
    '../../api/crewFieldDraft':{currentFieldContext:()=>draft,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>draft,
     signedCaptureReady:load('src/api/crewFieldDraft.ts',new Proxy({},{has:()=>true,get:()=>({})})).signedCaptureReady},
    '../../api/crewOfflineRepair':{recordFastTrackOfflineStep:async (owner,p,t,step)=>{
     calls.push([owner,p,t,step]);
     draft={...draft,offlineRepair:{fastTrack:{windowEnd:expiry},operations:operations.slice(0,step==='start'?1:2)}};
     return draft;
    }},
    '../../api/crewNormalOffline':{sealNormalOfflineRepair:async (...args)=>{calls.push([...args,'seal']);return packet;}},
   }});
  ui.render();return ui;
 };
 let ui=mount();await ui.flush();
 ui.press('Bắt đầu thi công');await ui.flush();
 assert.ok(ui.nodes().some(n=>n.props.title==='Kết thúc thi công'));ui.unmount();
 ui=mount();await ui.flush();
 ui.press('Kết thúc thi công');await ui.flush();
 ui.press('Mở ảnh sau sửa');
 assert.equal(ui.nav.at(-1).pathname,'/(crew)/field-review');
 assert.equal(ui.nav.at(-1).params.signed,'1');ui.unmount();
 draft={...draft,captures:[...draft.captures,{purpose:'AFTER',verified:true,upload:{status:'VERIFIED',fileId:'after'}}]};
 ui=mount();await ui.flush();
 ui.press('Ký và lưu hồ sơ');await ui.flush();ui.press('Mở hồ sơ trong Đồng bộ');
 assert.equal(ui.nav.at(-1).params.recordId,packet.id);
 assert.ok(!ui.nodes().some(n=>n.props.title==='Ký và lưu hồ sơ'));
 assert.deepEqual(calls,[[identity,project,task,'start'],[identity,project,task,'finish'],[identity,project,task,'seal']]);
 ui.unmount();
});

for(const fault of ['approval','already-signed','finished'])test('REPAIR screen explains locked lifecycle: '+fault,async()=>{
 const {screen}=require('./helpers/roadfe-screen.cjs'),f=repairFixture();f.ctx.currentAssessmentId=id();let rows=[];
 if(fault==='approval')f.ctx.approvedBy=null;
 if(fault==='finished'){f.ctx.state='InProgress';f.ctx.currentExecutionStartId=id();f.ctx.currentExecutionFinishId=id();}
 if(fault==='already-signed')rows=[{id:id(),identity:f.h.identity,projectId:f.h.project,phase:'RECONCILED',proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{taskId:f.h.task,snapshotId:f.h.snapshot.id,kind:'REPAIR_EXECUTION_START'}]})}];
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:f.h.identity,projectId:f.h.project,taskId:f.h.task},modules:{'../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},'../../offline/upload-queue':{currentQueueIdentity:()=>f.h.identity,sameQueueIdentity:()=>true},'../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>({snapshot:{...f.h.snapshot,downloadedAt:'2026-11-26T00:00:00Z'},facts:{status:'InProgress',repair:f.ctx}})},'../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>rows})},'../../api/crewOfflinePreparation':{},'../../api/crewFieldDraft':{currentFieldContext:()=>null},'../../api/crewOfflineRepair':{}}});
 ui.render();await ui.flush();assert.equal(ui.nodes().some(n=>['Ký bắt đầu sửa chữa','Ký kết thúc sửa chữa'].includes(n.props?.title)),false);assert.match(JSON.stringify(ui.nodes()),fault==='approval'?/phê duyệt/:fault==='finished'?/không phải nghiệm thu/:/Tải phiên bản mới/);ui.unmount();
});

for(const fault of ['none','missing-assessment-ack','bad-start-time','finish-before-start'])test('NORMAL complete signed chain retains claimed AFTER chronology only after durable per-item readback: '+fault,async()=>{
 const f=repairFixture(),assessmentId=id(),startId=id(),finishId=id();
 Object.assign(f.ctx,{state:'InProgress',currentAssessmentId:assessmentId,currentExecutionStartId:startId,currentExecutionFinishId:finishId});
 addReconciledRepair(f,'REPAIR_ASSESSMENT',assessmentId,{assessment:{fieldFirstStartId:f.origin}},{firstStartId:f.origin});
 addReconciledRepair(f,'REPAIR_EXECUTION_START',startId,{start:{fieldFirstStartId:f.origin,assessmentId,claimedAt:'2026-11-26T08:00:00Z'}},{firstStartId:f.origin,assessmentId});
 addReconciledRepair(f,'REPAIR_EXECUTION_FINISH',finishId,{finish:{executionStartId:startId,claimedAt:'2026-11-26T09:00:00Z'}},{executionStartId:startId,serverReceivedAt:'2026-11-26T10:00:00Z',verifiedOriginalAt:null,timeProvenance:'UNKNOWN'});
 const records=f.h.rows.splice(-3),ops=records.map(r=>JSON.parse(r.body).operations[0]);
 ops.forEach((op,i)=>{op.originId=op.effectId;op.dependencies=i?[ops[i-1].originId]:[];Object.assign(records[i].receipt.items[0],{originId:op.originId,canonicalOriginId:op.originId});Object.assign(records[i].verifiedItems[0],{originId:op.originId,canonicalOriginId:op.originId});});
 if(fault==='bad-start-time')ops[1].repair.start.claimedAt='invalid';
 if(fault==='finish-before-start')ops[2].repair.finish.claimedAt='2026-11-26T07:00:00Z';
 const row={...records[0],body:JSON.stringify({operations:ops}),receipt:{items:records.flatMap(r=>r.receipt.items)},verifiedItems:records.flatMap(r=>r.verifiedItems)};
 if(fault==='missing-assessment-ack')row.receipt.items[0].durableAcknowledgment=false;
 f.h.rows.push(row);
 const task={id:f.h.task,projectId:f.h.project,assignmentId:f.h.snapshot.assignmentId,assignedToUserId:f.h.identity.actor,firstStartOriginId:f.origin,purpose:'PostRepair',mode:'NORMAL',repairContext:{...f.ctx,mode:'NORMAL',status:'InProgress'}};
 const bytes=row.body,pending=f.m.readSignedRepairClaim(f.h.identity,f.h.project,f.h.task,task);
 if(fault==='none'){const claim=await pending;assert.equal(claim.finishAt,'2026-11-26T09:00:00Z');assert.equal(claim.timeBasis,'SIGNED_CLAIMED');assert.equal(claim.verifiedOriginalAt,undefined);}
 else await assert.rejects(pending);
 assert.equal(row.body,bytes);
});

test('signed finish continuation retains uncertain time and requires exact durable start/finish',async()=>{
 const f=repairFixture(),startId=id(),finishId=id();f.ctx.state='InProgress';f.ctx.currentExecutionStartId=startId;f.ctx.currentExecutionFinishId=finishId;
 addReconciledRepair(f,'REPAIR_EXECUTION_START',startId,{start:{fieldFirstStartId:f.origin}},{firstStartId:f.origin});
 addReconciledRepair(f,'REPAIR_EXECUTION_FINISH',finishId,{finish:{executionStartId:startId}},{executionStartId:startId,serverReceivedAt:'2026-11-26T10:00:00Z',verifiedOriginalAt:null,timeProvenance:'UNKNOWN'});
 const task={id:f.h.task,projectId:f.h.project,assignmentId:f.h.snapshot.assignmentId,assignedToUserId:f.h.identity.actor,firstStartOriginId:f.origin,purpose:'PostRepair',mode:'NORMAL',repairContext:{...f.ctx,mode:'NORMAL',status:'InProgress'}};
 const claim=await f.m.readSignedRepairClaim(f.h.identity,f.h.project,f.h.task,task);
 assert.equal(claim.finishId,finishId);assert.equal(claim.finishAt,'2026-11-26T10:00:00Z');assert.equal(claim.timeBasis,'SERVER_RECEIVED');assert.equal(claim.verifiedOriginalAt,undefined);
 f.h.rows.at(-1).verifiedItems=[];
 await assert.rejects(f.m.readSignedRepairClaim(f.h.identity,f.h.project,f.h.task,task));assert.equal(f.saved,undefined);
});

for(const fault of ['actor','binding','first-start','unacknowledged','wrong-start','wrong-time','old-session','revoked','session-switch'])test('signed AFTER source fails closed: '+fault,async()=>{
 const f=repairFixture(),startId=id(),finishId=id();f.ctx.state='InProgress';f.ctx.currentExecutionStartId=startId;f.ctx.currentExecutionFinishId=finishId;
 addReconciledRepair(f,'REPAIR_EXECUTION_START',startId,{start:{fieldFirstStartId:f.origin}},{firstStartId:f.origin});
 addReconciledRepair(f,'REPAIR_EXECUTION_FINISH',finishId,{finish:{executionStartId:startId}},{executionStartId:startId,serverReceivedAt:'2026-11-26T10:00:00Z',verifiedOriginalAt:null,timeProvenance:'UNKNOWN'});
 const task={id:f.h.task,projectId:f.h.project,assignmentId:f.h.snapshot.assignmentId,assignedToUserId:f.h.identity.actor,firstStartOriginId:f.origin,purpose:'PostRepair',mode:'NORMAL',repairContext:{...f.ctx,mode:'NORMAL',status:'InProgress'}};
 const finish=f.h.rows.at(-1),outcome=finish.receipt.items[0].outcome;
 if(fault==='actor')task.assignedToUserId=id();
 if(fault==='binding')task.repairContext.bindingId=id();
 if(fault==='first-start')task.firstStartOriginId=id();
 if(fault==='unacknowledged')finish.receipt.items[0].durableAcknowledgment=false;
 if(fault==='wrong-start')outcome.executionStartId=id();
 if(fault==='wrong-time')outcome.timeProvenance='SERVER_ONLINE';
 if(fault==='old-session')finish.identity={...finish.identity,scope:'sid:old'};
 if(fault==='revoked')f.h.rows.push({projectId:f.h.project,proof:{kind:'revocation',registrationId:f.h.registration}});
 if(fault==='session-switch')f.onList(()=>f.switch());
 await assert.rejects(f.m.readSignedRepairClaim(f.h.identity,f.h.project,f.h.task,task));assert.equal(f.saved,undefined);
});

test('offline task reacts to restored identity and keys session/resource state without adopting old handlers',async()=>{
 const {screen}=require('./helpers/roadfe-screen.cjs');let identity=null;const make=()=>screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTask',props:{projectId:'project',taskId:'task'},modules:{'../Card':{Card:'Card'},'../Button':{Button:'Button'},'../../api/crewOfflineRepair':{},'../../api/crewOfflineField':{},'../../api/crewOfflineJournal':{},'../../api/crewOfflinePreparation':{},'../../api/crewFieldDraft':{},'../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../../offline/upload-queue':{currentQueueIdentity:()=>identity,sameQueueIdentity:()=>true}}});
 const ui=make();ui.render();assert.ok(ui.nodes().length,'restoring state must not be a blank screen');
 identity={actor:'crew',scope:'session-A',environment:'api',role:'REPAIR_CREW',partition:'one'};ui.render();
 const first=ui.nodes().find(n=>typeof n.type==='function');assert.ok(first);assert.equal(first.props.identity.scope,'session-A');
 identity={...identity,scope:'session-B'};ui.render();const next=ui.nodes().find(n=>typeof n.type==='function');assert.notEqual(first.props.key,next.props.key);
 identity=null;ui.render();assert.ok(!ui.nodes().some(n=>typeof n.type==='function'));ui.unmount();
});


test('delegated Field Discovery requires an online start for the pinned repair snapshot', () => {
  const repairItemId = id();
  assert.equal(discoveryRequiresOnlineStart({sourceKind:'FIELD_OBSERVATION',repairItemId}), true);
  assert.equal(discoveryRequiresOnlineStart({sourceKind:'DEFECT',repairItemId}), false);
  assert.equal(discoveryRequiresOnlineStart({sourceKind:'FIELD_OBSERVATION'}), false);
});

test('HT06 keeps unknown measurements and unanswered stops distinct from negative observations', () => {
 const {buildDiscoveryBody,newDiscoveryForm,emptyDiscoveryMeasurement}=load('src/api/crewFieldDiscovery.ts',{
  './client':{}, './crewSafetyWorkflow':{}, './crewFieldDraft':{}, '../offline/database':{}, '../offline/upload-queue':{},
  '../utils/uuid':{uuidv4:id}, '../constants/defect-types':{DEFECT_TYPE_OPTIONS:[{code:'POTH_DEEP'}]},
  '../utils/measurementInput':load('src/utils/measurementInput.ts'),
 });
 const grant={id:id(),version:'v2',defectTypeCode:'POTH_DEEP',checklistVersion:'p1',segmentId:id(),
  startsAt:'2020-01-01',endsAt:'2099-01-01',scope:{routeVersionId:id(),fromMeters:0,toMeters:10,offsetFromMeters:0,offsetToMeters:3},
  measurements:[{code:'Area',unit:'m²'}],stopConditions:['DANGER','WATER','TRAFFIC']};
 const form={...newDiscoveryForm(),description:'Defect',defectTypeCode:'POTH_DEEP',severity:3,observedAt:'2020-01-01T00:00:00Z',
  grantId:grant.id,grantVersion:grant.version,scope:{fromMeters:'1',toMeters:'5',offsetFromMeters:'0',offsetToMeters:'2'},
  chainage:'2',segmentConfirmed:true,measurements:{Area:{...emptyDiscoveryMeasurement,dimension:'AREA',instrument:'Tape',method:'Manual',unknownReason:'Unavailable'}},
  stopConditions:{DANGER:false,WATER:true}};
 const body=buildDiscoveryBody(form,grant);
 assert.equal(body.measurements[0].state,'UNKNOWN');
 assert.equal(body.measurements[0].value,null);
 assert.equal(body.measurements[0].unit,'m²');
 assert.deepEqual({...body.stopConditions},{DANGER:false,WATER:true,TRAFFIC:null});
 assert.equal(body.locationProof.longitude,null);
 assert.throws(()=>buildDiscoveryBody(form,{...grant,version:'v3'}),/field_observation_grant_not_active/);
 assert.throws(()=>buildDiscoveryBody(form,{...grant,revokedAt:'2020-01-02'}),/field_observation_grant_not_active/);
 assert.throws(()=>buildDiscoveryBody({...form,segmentConfirmed:false},grant),/discovery_scope_invalid/);
});
