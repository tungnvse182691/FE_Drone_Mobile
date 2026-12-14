const { p1Dependency } = require('./helpers/fast-track-p1.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),crypto=require('node:crypto');
const {withTestFixture}=require('./helpers/test-fixture.cjs');
const path=require('node:path');
const id=crypto.randomUUID,copy=v=>JSON.parse(JSON.stringify(v)),sha=async v=>crypto.createHash('sha256').update(v).digest('hex');
const compiled=new Map();
function load(file,deps={}){
 if(!compiled.has(file))compiled.set(file,ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
 const m={exports:{}};vm.runInNewContext(compiled.get(file),{module:m,exports:m.exports,Date,require:n=>{if(n in deps)return deps[n];const fallback=p1Dependency(n);if(fallback)return fallback;throw Error('unmocked '+n);}});return m.exports;
}
const protocol=load('src/api/crewOfflineProtocol.ts'),state=load('src/api/crewNormalOfflineState.ts');
const batchValidation=load('src/api/crewOfflineJournal.ts',{'../offline/database':{},'../offline/upload-queue':{},'./crewRepairDraft':{},'./crewOfflineProtocol':protocol,'./crewNormalOfflineState':state});
const api={isCrewResourceId:v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)};
const validators=load('src/api/crewRepairWorkflow.ts',new Proxy({'./crewFastTrackFeedback':load('src/api/crewFastTrackFeedback.ts',new Proxy({},{has:()=>true,get:()=>({})})),'./crewApi':api,'./crewRepairHistory':{timestamp:v=>typeof v==='string'&&Number.isFinite(Date.parse(v))}},{has:()=>true,get:(o,k)=>o[k]??{}}));
const field=load('src/api/crewFieldDraft.ts',new Proxy({'./crewFieldReadback':load('src/api/crewFieldReadback.ts',new Proxy({},{has:()=>true,get:()=>({})}))},{has:()=>true,get:(o,k)=>o[k]??{}}));
function harness(){
 const identity={actor:id(),scope:'session',environment:'https://test.invalid',partition:'crew',role:'REPAIR_CREW'},project=id(),taskId=id(),device=id(),registration=id(),first=id();
 const context={actor:identity.actor,scope:identity.scope,environment:identity.environment,projectId:project,taskId};
 const liveContext=()=>({...context,scope:identity.scope});
 const repair={mode:'Normal',state:'Assigned',packageId:id(),itemId:id(),bindingId:id(),itemVersion:'AAAAAAAAB9E=',originalCrewFirstStartId:first,approvedBy:id(),approvedPlanHash:'a'.repeat(64),proposalPlanHash:'a'.repeat(64),currentAssessmentId:null,currentExecutionStartId:null,currentExecutionFinishId:null};
 const snapshot={id:id(),contentHash:'b'.repeat(64),assignmentId:id(),taskVersion:'AAAAAAAAB9E=',taskId};
 const source={snapshot,repair,facts:{status:'InProgress',repair},deviceId:device,registrationId:registration};
 let stored={...context,measurements:[{sampleId:id(),type:'DEPTH',value:1,state:'KNOWN',dimension:'LENGTH',unit:'cm',instrument:'Thước',method:'Đo trực tiếp',locationReason:'Trong tấm đã giao'}],locationProof:null,captures:[]};
 const capture=purpose=>({id:id(),purpose,uri:'file:///sealed',checksum:'c'.repeat(64),mediaType:'image/jpeg',size:100,capturedAt:new Date().toISOString(),coordinates:null,createKey:id(),completeKey:id(),parts:[],localOnly:true,vault:{id:id()},...(purpose==='AFTER'?{postRepairCapture:true}:{})});
 stored.captures.push(capture('BEFORE'));
 let active=true,signs=0,network=0,partial=false,failUpload=false,attempts=[],onSource=null;
 const rows=[],revisions=new WeakMap();
 const guard=()=>{if(!active)throw Error('field_session_changed');};
 const runtime={current:()=>active?context:null,read:async()=>{const d=copy(stored);revisions.set(d,JSON.stringify(stored));return d;},write:async d=>{guard();const revision=revisions.get(d);if(revision&&revision!==JSON.stringify(stored))throw Error('offline_journal_cas_failed');state.assertNormalOfflineTransition(stored,d);stored=copy(d);revisions.set(d,JSON.stringify(stored));}};
 const loadDraft=async()=>field.loadFieldDraft(context,runtime);
 const deps={
  './crewSafetyWorkflow':{crewReadGuard:guard},
  './crewOfflineField':{discoveryRequiresOnlineStart:f=>!!f.delegated,readOfflineCrewTask:async()=>{onSource?.();guard();return source;}},
  './crewOfflineWorkflow':{validateRepairSnapshot:()=>repair},
  './crewFieldDraft':{signedCaptureReady:field.signedCaptureReady,currentFieldContext:liveContext,openFieldRuntime:async()=>runtime,loadFieldDraft:loadDraft,
   readHistoricalFieldDraft:async(_ctx,scope)=>{assert.equal(stored.scope,scope);return copy(stored);},
   prepareFieldRepairClaim:async()=>{network++;const d=await runtime.read();d.repairClaim={...d.repairClaim,timeBasis:'SIGNED_CLAIMED'};await runtime.write(d);return d;},
   uploadAndSubmitFieldDraft:async d=>{network++;if(failUpload==='verify'){failUpload=false;throw Error('field_verification_pending');}d.command={key:id(),phase:'pending',body:{visitObservation:null}};await runtime.write(d);if(failUpload){failUpload=false;throw Error('network_lost');}d.command.phase='confirmed';d.command.responseId=id();d.result={id:d.command.responseId,contentHash:'e'.repeat(64)};await runtime.write(d);return d;},
   submitFieldDraft:async(d,_runtime,replay)=>{network++;assert.equal(replay,true);assert.equal(d.command.key,stored.command.key);d.command.phase='confirmed';d.command.responseId=id();d.result={id:d.command.responseId,contentHash:'e'.repeat(64)};await runtime.write(d);return d;}},
  './crewOfflineJournal':{...batchValidation,openOfflineJournal:async()=>({list:async()=>rows})},
  './crewRepairWorkflow':{...validators,repairRuntime:()=>({journal:async()=>({history:async()=>attempts})}),prepareRepairAttempt:async(i)=>{network++;const claim=stored.repairClaim;const r={operation:'attempt',key:id(),phase:'PREPARED',
    identity:{...i,assignmentId:claim.assignmentId},payload:{fieldSubmissionId:stored.result.id,expectedContentHash:stored.result.contentHash,executionFinishId:claim.finishId}};attempts.push(r);return r;},dispatchRepair:async(_identity,key)=>{network++;assert.equal(key,attempts[0].key);attempts[0].phase='CONFIRMED';return attempts[0];}},
  './crewRepairDraft':{currentRepairIdentity:()=>({...liveContext(),...repair}),openRepairJournal:async()=>({history:async()=>attempts})},
  './crewApi':api,'./crewEvidenceCoordinates':load('src/api/crewEvidenceCoordinates.ts'),
  './crewOfflineProtocol':protocol,'../offline/checksum':{generateChecksum:sha},'../utils/uuid':{uuidv4:id},
  './crewNormalOfflineState':state,
  './crewNormalOfflineReadback':{},
  './crewOfflinePreparation':{reconcileDeviceSessionForProject:async(owner,p,t,reg)=>{network++;assert.equal(p,project);assert.equal(t,taskId);assert.equal(reg,registration);
    rows.push({identity:copy(owner),projectId:project,phase:'RECONCILED',proof:{kind:'session-confirm',confirmedScope:owner.scope,registrationId:reg}});}},
  '../offline/crewSignedSync':{prepareSignedRepairBatch:async(_i,_p,_r,ops,_sha,_before,_server,check)=>{
    for(const op of ops){protocol.validateNewOfflineOperation(op);await protocol.describeOfflineOperation(op,sha);}
    const commit=await check({getAllAsync:async()=>[{payload:JSON.stringify(stored)}]});commit();
    const body=await protocol.canonicalOfflineAttached(id(),registration,ops,'signature',sha);
    const row={id:id(),identity:copy(identity),projectId:project,phase:'PREPARED',key:id(),body,proof:{kind:'signed-field-batch',registrationId:registration,deviceId:device,sourceBatchId:JSON.parse(body).batchId}};rows.push(row);signs++;return row;
   },sendSignedFieldIntent:async row=>{network++;row.phase=partial?'RECEIVED':'RECONCILED';return row;}},
 };
 deps['./crewNormalOfflineSource']=load('src/api/crewNormalOfflineSource.ts',deps);
 const module=()=>load('src/api/crewNormalOffline.ts',deps);
 const step=kind=>module().recordNormalOfflineStep(identity,project,taskId,kind);
 const finish=async()=>{await step('assessment');await step('start');await step('finish');stored.captures.push(capture('AFTER'));};
 const seal=()=>module().sealNormalOfflineRepair(identity,project,taskId),sync=()=>module().syncNormalOfflineDossier(identity,project,taskId);
 const task=()=>({id:taskId,projectId:project,assignedToUserId:identity.actor,assignmentId:snapshot.assignmentId,version:snapshot.taskVersion,firstStartOriginId:first,mode:'NORMAL',repairContext:repair});
 return {identity,project,taskId,repair,snapshot,source,rows,step,finish,seal,sync,module,task,runtime,capture,get draft(){return stored;},get signs(){return signs;},get network(){return network;},get attempts(){return attempts;},set partial(v){partial=v;},set failUpload(v){failUpload=v;},set active(v){active=v;},set onSource(v){onSource=v;}};
}
test('NORMAL physical events survive module restart without HTTP/signing, then seal one canonical dependency batch',async()=>{
 const h=harness();await h.step('assessment');const a=h.draft.offlineRepair.operations[0];
 assert.equal(a.repair.assessment.evidence[0].fileId,null);assert.equal(a.repair.assessment.evidence[0].captureOriginId,h.draft.captures[0].id);
 await h.step('start');await h.step('finish');assert.equal(h.network,0);assert.equal(h.signs,0);
 assert.equal(h.draft.repairClaim.timeBasis,'LOCAL_CLAIMED');
 await h.module().verifyNormalOfflineCapture(h.identity,h.draft,h.task());assert.equal(h.network,0);
 await assert.rejects(h.seal(),/normal_offline_after_required/);
 h.draft.captures.push(h.capture('AFTER'));const row=await h.seal(),original=copy(row),retry=await h.seal();
 assert.equal(retry.id,row.id);assert.equal(h.signs,1);assert.equal(row.body,original.body);assert.equal(row.key,original.key);
 const ops=JSON.parse(row.body).operations;assert.equal(ops.length,3);assert.equal(ops[0].originId,a.originId);
 assert.deepEqual(ops[1].dependencies,[ops[0].originId]);assert.deepEqual(ops[2].dependencies,[ops[1].originId]);
});
for(const fault of ['legacy-packet','fasttrack','delegated','unapproved','stale-source','session','foreign-draft','wrong-step'])test('NORMAL refuses '+fault+' without altering preserved journal',async()=>{
 const h=harness();
 if(fault==='legacy-packet')h.rows.push({identity:h.identity,projectId:h.project,phase:'PREPARED',key:'9D874588',body:JSON.stringify({operations:[{kind:'REPAIR_ASSESSMENT',taskId:h.taskId}]}),proof:{kind:'signed-field-batch'}});
 if(fault==='fasttrack')h.repair.mode='FastTrack';if(fault==='delegated')h.source.facts.delegated=true;if(fault==='unapproved')h.repair.approvedBy=null;
 if(fault==='session')h.onSource=()=>h.active=false;if(fault==='foreign-draft')h.draft.actor=id();
 if(fault==='stale-source'){await h.step('assessment');h.snapshot.contentHash='other';}
 const before=JSON.stringify(h.rows);await assert.rejects(h.step(fault==='wrong-step'?'finish':fault==='stale-source'?'start':'assessment'));
 assert.equal(JSON.stringify(h.rows),before);assert.equal(h.network,0);assert.equal(h.signs,0);
});
test('NORMAL step double tap commits only one assessment and preserves its origin',async()=>{
 const h=harness(),result=await Promise.allSettled([h.step('assessment'),h.step('assessment')]);
 assert.equal(result.filter(v=>v.status==='fulfilled').length,1);assert.equal(h.draft.offlineRepair.operations.length,1);
 await assert.rejects(h.step('assessment'));assert.equal(h.signs,0);
});

test('NORMAL draft transactions survive SQLite reopen with frozen events, photos and session isolation',withTestFixture('normal-continuity',async temp=>{
 const h=harness(),file=path.join(temp.directory(),'continuity.db');let db=temp.openDatabase(file),current=h.identity;
 db.exec('CREATE TABLE local_draft(id TEXT PRIMARY KEY,kind TEXT,payload TEXT,created_at TEXT,updated_at TEXT)');
 const port={getAllAsync:async(s,...a)=>db.prepare(s).all(...a),getFirstAsync:async(s,...a)=>db.prepare(s).get(...a),runAsync:async(s,...a)=>db.prepare(s).run(...a),withExclusiveTransactionAsync:async f=>{db.exec('BEGIN IMMEDIATE');try{await f(port);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 const storage={openDatabase:()=>port,initDatabase:async()=>{},saveDraft:async(_,key,kind,draft)=>{db.prepare('INSERT INTO local_draft(id,kind,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(key,kind,JSON.stringify(draft));}};
 const repairJournal=load('src/api/crewRepairDraft.ts',new Proxy({'./crewOfflineProtocol':protocol,'./crewApi':api},{has:()=>true,get:(o,k)=>o[k]??{}}));
 const journal=load('src/api/crewOfflineJournal.ts',{'../offline/database':storage,'../offline/upload-queue':{currentQueueIdentity:()=>current,sameQueueIdentity:(a,b=current)=>JSON.stringify(a)===JSON.stringify(b)},'./crewRepairDraft':repairJournal,'./crewOfflineProtocol':protocol,'./crewNormalOfflineState':state});
 const key='t05b:'+JSON.stringify([h.identity.environment,h.identity.actor,h.project,h.taskId]);
 const read=()=>JSON.parse(db.prepare('SELECT payload FROM local_draft WHERE id=?').get(key).payload);
 const write=d=>journal.writeProtectedFieldDraft(port,key,'T05B_FIELD',d,d);
 await write(copy(h.draft));
 for(const step of ['assessment','start','finish']){
  await h.step(step);await write(copy(h.draft));db.close();db=temp.openDatabase(file);
  assert.equal(JSON.stringify(read()),JSON.stringify(h.draft));
 }
 const before=JSON.stringify(read());
 const rewritten=read();rewritten.offlineRepair.operations[1].repair.start.claimedAt='2026-11-01T00:00:00Z';
 await assert.rejects(write(rewritten),/normal_offline_source_changed/);assert.equal(JSON.stringify(read()),before);
 const after=read();after.captures.push(h.capture('AFTER'));await write(after);db.close();db=temp.openDatabase(file);
 assert.equal(read().captures.length,2);assert.equal(read().repairClaim.timeBasis,'LOCAL_CLAIMED');
 const other=read();other.actor=id();await assert.rejects(write(other));
 current={...current,scope:'other-session'};const changed=read();changed.measurements=[];await assert.rejects(write(changed));
 assert.equal(JSON.stringify(read()),JSON.stringify(after));
}));

for(const fastTrack of [false,true])test(`${fastTrack?'FastTrack FINISH received late':'NORMAL FINISH'} requires canonical events and durable ACKs with unverified original time`,async()=>{
 const h=harness();
 await h.finish();
 const record=await h.seal();
 const p=h.draft.offlineRepair,[assessment,start,finish]=p.operations;
 if(fastTrack){
  p.fastTrack={assessmentId:assessment.effectId,authorizationId:id(),policyRevisionId:id(),policyContentHash:'b'.repeat(64)};
  p.operations=p.operations.slice(1);
  record.proof.fastTrackDossier=true;
 }
 const forRepair={schemaVersion:1,executeAuthority:'REVALIDATE_CURRENT_SOURCE_AT_ADMISSION',mode:fastTrack?'FastTrack':'Normal',
  ...(fastTrack?{currentAssessmentId:p.fastTrack.assessmentId,...p.fastTrack}:{}),
  crewId:h.identity.actor,taskId:h.taskId,assignmentId:h.snapshot.assignmentId,packageId:p.packageId,itemId:p.itemId,bindingId:p.bindingId};
 const snapshot={...h.snapshot,originalActorId:h.identity.actor,deviceRegistrationId:p.registrationId,snapshot:{repair:forRepair}};
 h.rows.push({identity:copy(h.identity),projectId:h.project,phase:'RECONCILED',proof:{kind:'snapshot'},receipt:snapshot});
 const serverReceivedAt=new Date(Date.now()+1000).toISOString(),batchId=id();
 const lateFinishReceivedAt=new Date(Date.now()+3600000).toISOString();
 const receivedAt=index=>fastTrack&&index===2?lateFinishReceivedAt:serverReceivedAt;
 const outcomes=[
  {readiness:'READY',stage:'PRE_EXECUTION',firstStartId:p.firstStartId},
  {assessmentId:assessment.effectId,firstStartId:p.firstStartId,claimedAt:start.repair.start.claimedAt},
  {executionStartId:start.effectId,claimedAt:finish.repair.finish.claimedAt},
 ];
 record.phase='RECONCILED';
 record.receipt={batchId,items:p.operations.map((op,position)=>{
  const index=position+(fastTrack?1:0);return {
  originId:op.originId,effectId:op.effectId,canonicalOriginId:op.originId,kind:op.kind,state:'COMMITTED',
  durableAcknowledgment:true,serverReceivedAt:receivedAt(index),
  outcome:{...outcomes[index],id:op.effectId,taskId:h.taskId,itemId:p.itemId,serverReceivedAt:receivedAt(index),verifiedOriginalAt:null,timeProvenance:'UNKNOWN'},
 };})};
 record.verifiedItems=record.receipt.items.map(({originId,effectId,canonicalOriginId,kind,state,serverReceivedAt})=>
  ({originId,effectId,canonicalOriginId,kind,state,serverReceivedAt,serverBatchId:batchId}));
 const event=(op,index)=>({effectId:op.effectId,originId:op.originId,originalActorId:h.identity.actor,contentHash:op.corePayloadHash,
  claimedAt:outcomes[index].claimedAt,serverReceivedAt:receivedAt(index),verifiedOriginalAt:null,timeProvenance:'UNCERTAIN',
  sync:{state:'COMMITTED',durableAcknowledgment:true}});
 const task={...h.task(),mode:fastTrack?'CONDITIONAL_FT':'NORMAL',purpose:'PostRepair',repairContext:{...h.repair,mode:fastTrack?'FAST_TRACK':'NORMAL',itemVersion:'AAAAAAAAB9I=',
  executionTime:{assignmentId:h.snapshot.assignmentId,taskId:h.taskId,bindingId:p.bindingId,start:event(start,1),finish:event(finish,2),
   missingReasons:['START_ORIGINAL_TIME_UNVERIFIED','FINISH_ORIGINAL_TIME_UNVERIFIED']}}};
 const readback=load('src/api/crewNormalOfflineReadback.ts',{
  './crewApi':api,'./crewOfflineProtocol':protocol,
  './crewNormalOfflineSource':{normalOfflineLocalClaim:()=>copy(h.draft.repairClaim)},
  './crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>h.rows}),sameOfflinePartition:(a,b)=>a.actor===b.actor&&a.environment===b.environment},
  './crewOfflineWorkflow':{readOfflineResource:async(_owner,project,kind,origin)=>{
   assert.equal(project,h.project);assert.equal(kind,'origins');assert.equal(origin,finish.originId);
   return record.receipt.items.at(-1);
  }},'./crewSafetyWorkflow':{crewReadGuard:()=>{}},
 });
 assert.equal(readback.normalExecutionFinished(task,h.identity.actor,fastTrack),true);
 const claim=await readback.readNormalOfflineFinishClaim(h.identity,record,h.draft,task);
 assert.equal(claim.timeBasis,'SIGNED_CLAIMED');
 assert.equal(claim.finishAt,finish.repair.finish.claimedAt);
 assert.equal(claim.itemVersion,task.repairContext.itemVersion);
 for(const invalid of [
  {...task,assignmentId:id()},
  {...task,repairContext:{...task.repairContext,bindingId:id()}},
 ])await assert.rejects(readback.readNormalOfflineFinishClaim(h.identity,record,h.draft,invalid),/repair_finish_required/);
 const partial={...record,verifiedItems:record.verifiedItems.filter(item=>item.originId!==start.originId)};
 await assert.rejects(readback.readNormalOfflineFinishClaim(h.identity,partial,h.draft,task),/repair_finish_required/);
});

test('NORMAL closeout draft uses CAS and recovers ACK after SQLite reopen without rewriting the command',withTestFixture('normal-closeout',async temp=>{
 const h=harness();
 await h.finish();
 const record={...await h.seal(),schema:1,phase:'RECONCILED',path:`/projects/${h.project}/offline/sync`,receipt:{}};
 const oldContext={...h.draft};
 const file=path.join(temp.directory(),'closeout.db');
 let db=temp.openDatabase(file);
 db.exec('CREATE TABLE local_draft(id TEXT PRIMARY KEY,kind TEXT,payload TEXT,created_at TEXT,updated_at TEXT)');
 const port={getAllAsync:async(sql,...args)=>db.prepare(sql).all(...args),getFirstAsync:async(sql,...args)=>db.prepare(sql).get(...args),
  withExclusiveTransactionAsync:async f=>{db.exec('BEGIN IMMEDIATE');try{await f(port);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 const saveDraft=async(_,key,kind,draft)=>db.prepare('INSERT INTO local_draft(id,kind,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(key,kind,JSON.stringify(draft));
 const storage={openDatabase:()=>port,initDatabase:async()=>{},saveDraft};
 const owner={...h.identity,scope:JSON.stringify([h.identity.actor,'new-session'])};
 const queue={'currentQueueIdentity':()=>owner,sameQueueIdentity:(a,b=owner)=>JSON.stringify(a)===JSON.stringify(b)};
 const journal=load('src/api/crewOfflineJournal.ts',{'../offline/database':storage,'../offline/upload-queue':queue,
  './crewRepairDraft':{},'./crewOfflineProtocol':protocol,'./crewNormalOfflineState':state});
 const runtimeModule=load('src/api/crewFieldDraft.ts',new Proxy({
  '../offline/database':storage,'../offline/upload-queue':queue,'./crewApi':api,'./crewOfflineJournal':journal,
  '../store/auth':{useAuthStore:{getState:()=>({status:'AUTHENTICATED',user:{id:owner.actor,role_code:owner.role}})}},
  './authApi':{passwordSessionIdentity:()=>owner.scope},'./client':{apiClient:{defaults:{baseURL:owner.environment}}},
  './crewFieldReadback':load('src/api/crewFieldReadback.ts',new Proxy({},{has:()=>true,get:()=>({})})),
 },{has:()=>true,get:(o,k)=>o[k]??{}}));
 const prefix='c10bc:'+JSON.stringify([owner.environment,owner.actor,owner.role])+':',kind='C10BC_IMMUTABLE_COMMAND_V1';
 const key='t05b:'+JSON.stringify([owner.environment,owner.actor,h.project,h.taskId]);
 await saveDraft(port,key,'T05B_FIELD',h.draft);
 await saveDraft(port,prefix+record.id,kind,record);
 const registrationId=record.proof.registrationId;
 const confirm={schema:1,id:id(),identity:owner,projectId:h.project,key:id(),body:'{}',phase:'RECONCILED',receipt:{},
  path:`/projects/${h.project}/offline/devices/${registrationId}`,proof:{kind:'session-confirm',registrationId,confirmedScope:owner.scope,snapshotIds:[]}};
 const open=()=>runtimeModule.openFieldRuntime(oldContext,owner,record);
 const runtime=await open(),stale=await runtime.read(),draft=await runtime.read();
 draft.repairClaim.timeBasis='SIGNED_CLAIMED';
 await assert.rejects(runtime.write(draft),/offline_session_changed/);
 await saveDraft(port,prefix+confirm.id,kind,confirm);
 await runtime.write(draft);
 stale.repairClaim.timeBasis='SIGNED_CLAIMED';
 await assert.rejects(runtime.write(stale),/offline_journal_cas_failed/);
 draft.command={key:id(),phase:'pending',assignmentId:h.snapshot.assignmentId,ifMatch:'"AAAAAAAAB9E="',
  body:{captureType:'REPAIR_CLAIM',startOriginId:draft.offlineRepair.firstStartId,parentSubmissionId:null}};
 await runtime.write(draft);
 const bytes=()=>db.prepare('SELECT payload FROM local_draft WHERE id=?').get(key).payload;
 const original=bytes(),racing=await runtime.read();
 draft.command.phase='acknowledged';draft.command.responseId=id();
 await runtime.write(draft);
 racing.command.phase='acknowledged';racing.command.responseId=id();
 await assert.rejects(runtime.write(racing),/offline_journal_cas_failed/);
 db.close();db=temp.openDatabase(file);
 const restarted=await open(),recovered=await restarted.read();
 assert.deepEqual(copy(recovered.command),copy(draft.command));
 recovered.command.phase='confirmed';recovered.result={id:recovered.command.responseId};
 await restarted.write(recovered);
 assert.equal((await (await open()).read()).command.phase,'confirmed');
 assert.equal(bytes(),original);
 assert.equal(db.prepare('SELECT payload FROM local_draft WHERE id=?').get(prefix+record.id).payload,JSON.stringify(record));
}));
test('NORMAL partial ACK stops BEFORE any AFTER submission or intake, retry reuses the immutable batch',async()=>{
 const h=harness();await h.finish();h.partial=true;const first=await h.sync(),body=first.record.body,key=first.record.key;
 assert.equal(first.submitted,false);assert.equal(h.draft.command,undefined);assert.equal(h.attempts.length,0);
 h.partial=false;const result=await h.sync();assert.equal(result.submitted,true);assert.equal(result.record.body,body);assert.equal(result.record.key,key);assert.equal(h.signs,1);assert.equal(h.attempts.length,1);
 await h.sync();assert.equal(h.attempts.length,1);assert.equal(h.signs,1);
});
test('NORMAL interrupted AFTER submission resumes its exact command and does not sign or create intake twice',async()=>{
 const h=harness();await h.finish();h.failUpload=true;await assert.rejects(h.sync(),/network_lost/);
 const key=h.draft.command.key,body=h.rows[0].body;assert.equal(h.attempts.length,0);
 assert.equal((await h.sync()).submitted,true);assert.equal(h.draft.command.key,key);assert.equal(h.rows[0].body,body);assert.equal(h.signs,1);assert.equal(h.attempts.length,1);
});

test('NORMAL queue recognizes an ACKed full chain after restart and resumes closeout without re-signing',async()=>{
 const h=harness();await h.finish();const row=await h.seal();row.phase='RECONCILED';
 const baseline=JSON.stringify(row);
 assert.equal(state.normalOfflineBatchTaskId(row),h.taskId);
 assert.equal(await h.module().normalOfflineCloseoutConfirmed(h.identity,row),false);
 assert.equal((await h.module().syncNormalOfflineDossier(h.identity,h.project,h.taskId,row)).submitted,true);
 assert.equal(await h.module().normalOfflineCloseoutConfirmed(h.identity,row),true);
 assert.equal(JSON.stringify(row),baseline);
 assert.equal(h.signs,1);assert.equal(h.attempts.length,1);
});
test('NORMAL queue excludes an assessment-only legacy packet',async()=>{
 const h=harness();await h.finish();const row=await h.seal();
 const body=JSON.parse(row.body);body.operations=body.operations.slice(0,1);
 assert.equal(state.normalOfflineBatchTaskId({...row,body:JSON.stringify(body)}),null);
});

test('NORMAL restores the original batch scope across sessions, persists closeout and never re-signs',async()=>{
 const h=harness();await h.finish();const row=await h.seal();row.phase='RECONCILED';
 const baseline=JSON.stringify(row);
 h.identity.scope='new-session';
 h.failUpload='verify';
 await assert.rejects(h.sync(),/field_verification_pending/);
 assert.equal(h.draft.command,undefined);
 assert.equal(h.rows.filter(r=>r.proof.kind==='session-confirm').length,1);
 assert.equal(await h.module().normalOfflineCloseoutConfirmed(h.identity,row),false);
 assert.equal((await h.sync()).submitted,true);
 assert.equal(await h.module().normalOfflineCloseoutConfirmed(h.identity,row),true);
 assert.equal(h.attempts.length,1);assert.equal(h.signs,1);
 assert.equal(h.draft.scope,'session');assert.equal(JSON.stringify(row),baseline);
});
test('NORMAL refuses to reuse an attempt bound to another submission',async()=>{
 const h=harness();await h.finish();assert.equal((await h.sync()).submitted,true);
 h.attempts[0].payload.fieldSubmissionId=id();
 assert.equal(await h.module().normalOfflineCloseoutConfirmed(h.identity,h.rows[0]),false);
 await assert.rejects(h.sync(),/repair_claim_source_changed/);
 assert.equal(h.attempts.length,1);assert.equal(h.signs,1);
});
