const { p1Dependency } = require('./helpers/fast-track-p1.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),axios=require('axios'),{randomUUID}=require('node:crypto');
const {ready,missing,bridge}=require('./helpers/crew-native-capability.cjs');
test('admission continuation binds every source identity and signed capture without rewriting the batch',()=>{
 const a=load('src/api/crewOfflineAdmission.ts',new Proxy({},{has:()=>true,get:()=>({})}));
 const identity={actor:randomUUID()},origin=randomUUID(),capture=randomUUID(),source=randomUUID(),registration=randomUUID();
 const op={originId:origin,kind:'FIELD_SUBMISSION',taskId:randomUUID(),assignmentId:randomUUID(),snapshotId:randomUUID(),originalActorId:identity.actor,
  fieldSubmission:{evidence:[{captureOriginId:capture,fileId:null,purpose:'BEFORE',mediaType:'image/jpeg',checksumSha256:'a'.repeat(64),sizeBytes:99}]}};
 const record={identity,projectId:randomUUID(),proof:{sourceBatchId:source,registrationId:registration},body:JSON.stringify({batchId:source,sourceDeviceRegistrationId:registration,operations:[op]}),receipt:{batchId:randomUUID()}};
 const admission={id:randomUUID(),projectId:record.projectId,batchId:record.receipt.batchId,sourceBatchId:source,sourceDeviceRegistrationId:registration,originId:origin,taskId:op.taskId,assignmentId:op.assignmentId,snapshotId:op.snapshotId,originalActorId:identity.actor,currentImporterId:identity.actor,grantId:null,status:'WAITING_UPLOAD',captures:[{captureOriginId:capture,fileId:null,uploadId:null,uploadStatus:'NOT_CREATED',purpose:'BEFORE',mediaType:'image/jpeg',checksumSha256:'a'.repeat(64),declaredSizeBytes:99,sizeBytes:null}]};
 const item={originId:origin,kind:op.kind,admission},before=record.body;
 assert.equal(a.validateAdmissionSource(record,item).operation.originId,origin);
 for(const field of ['projectId','batchId','sourceBatchId','sourceDeviceRegistrationId','originId','taskId','assignmentId','snapshotId','originalActorId','currentImporterId'])assert.throws(()=>a.validateAdmissionSource(record,{...item,admission:{...admission,[field]:randomUUID()}}),/admission/);
 for(const change of [{checksumSha256:'b'.repeat(64)},{declaredSizeBytes:100},{mediaType:'image/png'},{purpose:'AFTER'},{captureOriginId:randomUUID()},{fileId:randomUUID(),uploadId:null}])assert.throws(()=>a.validateAdmissionSource(record,{...item,admission:{...admission,captures:[{...admission.captures[0],...change}]}}),/admission/);
 for(const status of ['CONFLICT','REJECTED','STALE_SNAPSHOT','invented'])assert.throws(()=>a.validateAdmissionSource(record,{...item,admission:{...admission,status}}),/admission/);
 assert.equal(record.body,before);
});
test('signed NORMAL checks failed evidence by origin without POST, even when another photo is not uploaded',async()=>{
 const identity={actor:randomUUID()},projectId=randomUUID(),sourceBatchId=randomUUID(),reg=randomUUID(),originId=randomUUID();
 const uploadId=randomUUID(),batchId=randomUUID(),kind='REPAIR_ASSESSMENT';
 const evidence=Array.from({length:2},()=>({captureOriginId:randomUUID(),fileId:null,purpose:'BEFORE',mediaType:'image/jpeg',checksumSha256:'a'.repeat(64),sizeBytes:99}));
 const op={originId,kind,taskId:randomUUID(),assignmentId:randomUUID(),snapshotId:randomUUID(),originalActorId:identity.actor,repair:{assessment:{evidence}}};
 const item={originId,kind,state:'PENDING_DEPENDENCY',code:'evidence_upload_required',durableAcknowledgment:false};
 const record={phase:'RECEIVED',identity,projectId,key:randomUUID(),proof:{kind:'signed-field-batch',sourceBatchId,registrationId:reg},
  body:JSON.stringify({batchId:sourceBatchId,sourceDeviceRegistrationId:reg,operations:[op]}),receipt:{batchId,items:[item]}};
 const captures=evidence.map(({sizeBytes,...e},i)=>({...e,declaredSizeBytes:sizeBytes,
  sizeBytes:i===0?sizeBytes:null,fileId:i===0?randomUUID():null,uploadId:i===0?uploadId:null,uploadStatus:i===0?'FAILED':'NOT_CREATED'}));
 const admission={...op,id:randomUUID(),projectId,batchId,sourceBatchId,sourceDeviceRegistrationId:reg,currentImporterId:identity.actor,grantId:null,status:'WAITING_UPLOAD',captures};
 const calls=[],original=JSON.stringify(record);
 const api=load('src/api/crewOfflineAdmission.ts',{
  './crewOfflineJournal':{sameOfflinePartition:(a,b)=>a===b},'./crewSafetyWorkflow':{crewReadGuard:()=>{}},
  '../offline/upload-queue':{},'./crewApi':{},'./crewFieldDraft':{},'../utils/uuid':{},
  './crewOfflineWorkflow':{readOfflineResource:async(...args)=>{calls.push(args);return {...item,admission};}},
 });
 const isFailure=e=>e.message==='offline_evidence_upload_failed'&&e.uploadIds.length===1&&e.uploadIds[0]===uploadId;
 await assert.rejects(api.checkSignedEvidenceUploads(record,{}),/source_mismatch/);
 assert.equal(calls.length,0);
 await assert.rejects(api.checkSignedEvidenceUploads(record,identity),isFailure);
 await assert.rejects(api.resumeSignedEvidence(record,identity),isFailure);
 captures[0].uploadFailureCode='multipart_restart_required';
 await api.checkSignedEvidenceUploads(record,identity);
 captures[0].uploadStatus='VERIFIED';
 await api.checkSignedEvidenceUploads(record,identity);
 assert.deepEqual(calls,Array.from({length:4},()=>[identity,projectId,'origins',originId]));
 assert.equal(JSON.stringify(record),original);
});
function load(file,deps){const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,{module:m,exports:m.exports,require:n=>{if(n==='../api/crewFieldReadback'&&file==='src/offline/crewSignedSync.ts')return load('src/api/crewFieldReadback.ts',{});if(n==='../utils/crew-chainage')return load('src/utils/crew-chainage.ts',{});if(n in deps)return deps[n];const fallback=p1Dependency(n);if(fallback)return fallback;throw Error('unmocked '+n);},Date,URL,process:{env:{}}});return m.exports;}
const {isCrewResourceId}=load('src/api/crewApi.ts',{'axios':axios,'./client':{},'./problemDetails':{},'../offline/upload-queue':{},'./crewAssignmentAuthority':{}});
const {discoveryRequiresOnlineStart}=load('src/api/crewOfflineField.ts',{
 './crewApi':{isCrewResourceId},'./crewEvidenceCoordinates':{},'./crewOfflineEditorStorage':{},'./crewSafetyWorkflow':{},
 './crewOfflineDevice':{},'./crewOfflineWorkflow':{},'./crewOfflineJournal':{},'./crewOfflineProtocol':{},
 '../offline/crewSignedSync':{},'../offline/checksum':{},'../utils/uuid':{},'./crewFieldDraft':{},'./crewAssignmentAuthority':{},
});
function setup(native=true){const project=randomUUID(),actor=randomUUID(),scope='session-A',device=randomUUID();const i={actor,role:'REPAIR_CREW',scope,environment:'http://fixture/api/v1',partition:'fixture'};let current=i,calls=[],error=null,switchDuring=false;
 const guard=x=>{if(x.actor!==current.actor||x.scope!==current.scope||x.role!=='REPAIR_CREW'||x.environment!==current.environment)throw Error('crew_session_changed');};
 const client=axios.create({baseURL:i.environment,adapter:async c=>{calls.push(c);if(switchDuring)current={...i,actor:randomUUID(),scope:'session-B'};if(error)throw error;return {status:200,data:{id:randomUUID()},headers:{},config:c};}});
 const phases=[];const journal={transition:async(r,p,receipt)=>{guard(r.identity);phases.push(p);return {...r,phase:p,...(receipt?{receipt}:{})};}};
 const api={isCrewResourceId:x=>typeof x==='string'&&/^[a-f0-9-]{36}$/i.test(x)&&!/^0+-0+-0+-0+-0+$/.test(x),isRepairItemVersion:x=>['AAAAAAAAB9E=','AAAAAAAAB9I='].includes(x)};
 const provider=bridge(device);
 if(!native)provider.offlineNative=null;
 const deps={'./client':{apiClient:client},'./crewSafetyWorkflow':{crewReadGuard:guard},'./crewApi':api,'./crewOfflineJournal':{openOfflineJournal:async()=>journal},'../../modules/roadguard-offline-crypto':provider};
 const w=load('src/api/crewOfflineWorkflow.ts',deps);
 const record={schema:1,phase:'PREPARED',id:randomUUID(),identity:i,projectId:project,path:`/projects/${project}/offline/devices`,key:randomUUID(),body:'{"deviceId":"synthetic-only"}',proof:{kind:'enrollment'}};
 return {w,i,project,record,phases,calls,deps,setError:e=>error=e,switchDuring:()=>switchDuring=true,switch:()=>current={...i,scope:'B'}};
}
test('C10BC native acceptance gate denies every POST before journal/network',async()=>{const h=setup(false);await assert.rejects(h.w.dispatchOfflineIntent(h.record),/BLOCKED_NATIVE/);assert.equal(h.calls.length,0);assert.equal(h.phases.length,0);});
test('both enrollment variants send the original journal body and key through the configured API', async () => {
 const h = setup();
 const r4 = { ...h.record, proof: { ...h.record.proof, r4: true } };
 assert.equal((await h.w.dispatchOfflineIntent(r4)).phase, 'RECEIVED');
 const legacy = { ...h.record, phase: 'UNKNOWN_OUTCOME' };
 assert.equal((await h.w.dispatchOfflineIntent(legacy)).phase, 'RECEIVED');
 assert.equal(h.calls.length, 2);
 for (const call of h.calls) {
  assert.equal(call.data, h.record.body);
  assert.equal(call.headers.get('Idempotency-Key'), h.record.key);
 }
});
test('Android 9 admits only reported Keystore custody, permits fresh provisioning and blocks lost keys before POST',async()=>{
 const h=setup(), provider=h.deps['../../modules/roadguard-offline-crypto'].offlineNative;
 assert.equal(h.w.offlineNativeBlock(h.i,ready),null);
 assert.equal(h.w.offlineNativeBlock(h.i,missing,true),null);
 assert.equal(h.w.offlineNativeBlock(h.i,missing),'KEY_UNAVAILABLE');
 assert.equal(h.w.offlineNativeBlock(h.i,{...ready,securityProfile:'WRAPPED_SOFTWARE'}),'NATIVE_ACCEPTANCE_PENDING');
 assert.equal(h.w.offlineNativeBlock(h.i,{...ready,securityProfile:'HARDWARE_PROTECTED',apiLevel:34,
  securityLevel:{signing:'STRONGBOX',agreement:'TRUSTED_ENVIRONMENT'}}),null);
 for(const cap of [{...ready,keysetStatus:'PARTIAL_OR_LOST'},{...ready,securityLevel:{...ready.securityLevel,wrapping:'EXPORTABLE_INVALID'}},missing]){
  provider.capability=async()=>cap;
  await assert.rejects(h.w.dispatchOfflineIntent(h.record),/KEY_LOSS_RECOVERY_REQUIRED|BLOCKED_NATIVE/);
 }
 assert.deepEqual(h.calls,[]);assert.deepEqual(h.phases,[]);
 provider.capability=async()=>{h.switch();return ready;};
 await assert.rejects(h.w.dispatchOfflineIntent(h.record),/session_changed/);
 assert.deepEqual(h.calls,[]);assert.deepEqual(h.phases,[]);
});
test('C10BC offline transport preserves exact bytes and key after UNKNOWN_OUTCOME',async()=>{const h=setup();h.setError(Error('timeout'));await assert.rejects(h.w.dispatchOfflineIntent(h.record),/timeout/);assert.deepEqual(h.phases,['IN_FLIGHT','UNKNOWN_OUTCOME']);h.setError(null);const r=await h.w.dispatchOfflineIntent({...h.record,phase:'UNKNOWN_OUTCOME'});assert.equal(r.phase,'RECEIVED');assert.equal(h.calls[0].data,h.calls[1].data);assert.equal(h.calls[0].headers.get('Idempotency-Key'),h.record.key);assert.equal(h.calls[1].headers.get('Idempotency-Key'),h.record.key);});

test('signed capture rechecks route access after journaling and before POST', async () => {
  const h = setup();
  const record = { ...h.record, path: `/projects/${h.project}/offline/sync`, proof: { kind: 'signed-crew-capture-v3-batch' } };
  await assert.rejects(h.w.dispatchOfflineIntent(record, h.i, undefined, undefined, () => {
    assert.deepEqual(h.phases, ['IN_FLIGHT']);
    throw Error('route_changed');
  }), /route_changed/);
  assert.equal(h.calls.length, 0);
  assert.deepEqual(h.phases, ['IN_FLIGHT', 'UNKNOWN_OUTCOME']);
  const sent = await h.w.dispatchOfflineIntent({ ...record, phase: 'UNKNOWN_OUTCOME' }, h.i, undefined, undefined, () => {});
  assert.equal(sent.phase, 'RECEIVED');
  assert.equal(h.calls[0].data, record.body);
  assert.equal(h.calls[0].headers.get('Idempotency-Key'), record.key);
});

test('FIELD sender reads latest durable row and rejects changed bytes or foreign kind before HTTP',async()=>{
 const h=setup(),originId=randomUUID(),taskId=randomUUID(),assignmentId=randomUUID();let sent=0;
 const descriptor={originId,effectId:originId,taskId,assignmentId,snapshotId:randomUUID(),kind:'FIELD_SUBMISSION'};
 const row={...h.record,proof:{kind:'signed-field-batch',descriptors:[descriptor]},path:`/projects/${h.project}/offline/sync`,
  body:JSON.stringify({operations:[{...descriptor,originalActorId:h.i.actor,sourceDeviceId:randomUUID()}]})};
 const detail={id:taskId,projectId:h.project,assignmentId,assignedToUserId:h.i.actor},etag='"v1"';
 const api={
  getFieldInspectionTaskDetailReal:async(project,task)=>{assert.equal(project,h.project);assert.equal(task,taskId);return {data:detail,etag};},
  validateCrewTaskDetail:(data,tag,project,task,actor)=>{assert.equal(data,detail);assert.equal(tag,etag);assert.equal(project,h.project);assert.equal(task,taskId);assert.equal(actor,h.i.actor);},
 };
 const module=load('src/offline/crewSignedSync.ts',{'../api/crewOfflineWorkflow':{...h.w,dispatchOfflineIntent:async(record,identity,checkBeforeSend)=>{assert.equal(record,row);assert.equal(identity,h.i);await checkBeforeSend();sent++;throw Error('transport');}},'../api/crewApi':api,'../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[row]})},'../api/crewSafetyWorkflow':{crewReadGuard:()=>{}},'../api/crewOfflineProtocol':{},'../api/crewOfflineCrypto':{},'../api/crewOfflineDevice':{},'../../modules/roadguard-offline-crypto':{},'../utils/uuid':{}});
 assert.equal(typeof module.sendSignedFieldIntent,'function');
 await assert.rejects(module.sendSignedFieldIntent({...row,body:'altered'}),/source/);assert.equal(sent,0);
 await assert.rejects(module.sendSignedFieldIntent({...row,proof:{kind:'snapshot'}}),/source/);assert.equal(sent,0);
 await assert.rejects(module.sendSignedFieldIntent(row),/transport/);assert.equal(sent,1);
});
for(const status of [401,403,404,409,412,428,429,503])test(`C10BC HTTP ${status} retains uncertain intent without fake ACK`,async()=>{const h=setup();h.setError(Object.assign(Error('http failure'),{response:{status}}));await assert.rejects(h.w.dispatchOfflineIntent(h.record));assert.deepEqual(h.phases,['IN_FLIGHT','UNKNOWN_OUTCOME']);assert.equal(h.calls.length,1);});
test('C10BC actor switch after response cannot write receipt to old/new journal',async()=>{const h=setup();h.switchDuring();await assert.rejects(h.w.dispatchOfflineIntent(h.record),/session/);assert.deepEqual(h.phases,['IN_FLIGHT']);});
test('C10BC old session cannot dispatch or read authenticated resource',async()=>{const h=setup();h.switch();await assert.rejects(h.w.dispatchOfflineIntent(h.record),/session/);await assert.rejects(h.w.readOfflineResource(h.i,h.project,'devices',randomUUID()),/session/);assert.equal(h.calls.length,0);});
test('C10BC whitelist excludes privileged grants/prepare and encrypted handover writes',async()=>{const h=setup();for(const suffix of ['/grants','/packages/prepare','/artifacts','/import','/packages/export'])await assert.rejects(h.w.dispatchOfflineIntent({...h.record,path:`/projects/${h.project}/offline${suffix}`}),/not_admitted/);assert.equal(h.calls.length,0);});
test('C10BC all seven read routes use authenticated Axios instance',async()=>{const h=setup();for(const kind of ['artifacts','batches','devices','grants','origins','packages','snapshots']){const id=randomUUID();await h.w.readOfflineResource(h.i,h.project,kind,id);assert.equal(h.calls.at(-1).url,`/projects/${h.project}/offline/${kind}/${id}`);}assert.equal(h.phases.length,0);});
test('C10BC revoked device/wrong owner and stale snapshot fail closed',()=>{const h=setup(),id=randomUUID(),device={id,deviceId:randomUUID(),actorId:h.i.actor,role:'RepairCrew',revokedAt:null,signingPublicKey:'public',encryptionPublicKey:'public'};h.w.validateDevice(device,h.i,id);for(const change of [{revokedAt:'2026-10-28'}, {actorId:randomUUID()},{role:'Supervisor'}])assert.throws(()=>h.w.validateDevice({...device,...change},h.i,id));assert.throws(()=>h.w.validateSnapshot({},h.i,{id,taskId:randomUUID()}));});
test('C10BC signed receipts never blanket-ACK mixed results or source batch IDs',()=>{const h=setup();const s=load('src/offline/crewSignedSync.ts',{'../api/crewApi':{},'../api/crewOfflineWorkflow':h.w,'../api/crewOfflineJournal':{},'../api/crewSafetyWorkflow':{},'../api/crewOfflineProtocol':{},'../api/crewOfflineCrypto':{},'../api/crewOfflineDevice':{},'../../modules/roadguard-offline-crypto':{},'../utils/uuid':{}});
 const origin=randomUUID(),server=randomUUID(),item={originId:origin,effectId:origin,canonicalOriginId:origin,kind:'FIELD_START',state:'COMMITTED',durableAcknowledgment:true,serverReceivedAt:'2026-10-28T00:00:00Z'};
 const receipt={batchId:server,items:[item],localQueueInstruction:'KEEP_UNACKNOWLEDGED_OR_CONFLICTED_ITEMS'},record={receipt,proof:{descriptors:[{originId:origin,effectId:origin,kind:'FIELD_START'}]}};
 assert.equal(s.matchBatchReadback(record,receipt),true);
 for(const change of [{state:'PENDING_DEPENDENCY'},{state:'STALE_SNAPSHOT'},{state:'CONFLICT'},{durableAcknowledgment:false},{effectId:randomUUID()},{canonicalOriginId:randomUUID()}])assert.equal(s.matchBatchReadback(record,{...receipt,items:[{...item,...change}]}),false);
 assert.equal(s.matchBatchReadback(record,{...receipt,batchId:randomUUID()}),false);
});

test('C10BC signed FIELD preparation preserves negative zero, freezes source, journals exact signature before POST',async()=>{
 const h=setup(),crypto=require('node:crypto'),p=load('src/api/crewOfflineProtocol.ts',{}),sha=async s=>crypto.createHash('sha256').update(s).digest('hex');
 const device=randomUUID(),registration=randomUUID(),origin=randomUUID(),task=randomUUID(),assignment=randomUUID(),snapshot=randomUUID();let saved=null,signs=0;
 const op={schemaVersion:1,originId:origin,effectId:origin,kind:'FIELD_SUBMISSION',originalActorId:h.i.actor,sourceDeviceId:device,snapshotId:snapshot,taskId:task,assignmentId:assignment,taskVersion:'AAAAAAAAB9E=',corePayloadHash:'0'.repeat(64),dependencies:[],claimedFinishedAt:null,fieldStart:null,repair:null,fieldAction:null,
 fieldSubmission:{originId:origin,startOriginId:randomUUID(),deviceId:device,captureType:'BEFORE',locationProof:{kind:'GPS',longitude:-0,latitude:10}}};
 op.corePayloadHash=await p.fieldCoreHash(op,sha);
 const module=load('src/offline/crewSignedSync.ts',{'../api/crewApi':{},'./upload-queue':{},'../api/crewSafetyWorkflow':{crewReadGuard:()=>{}},'../api/crewOfflineProtocol':p,'../api/crewOfflineCrypto':{offlineP1363:()=>{}},'../api/crewOfflineDevice':{crewOfflineNative:()=>({publicKeys:async()=>({signingPublicKey:'sign',encryptionPublicKey:'enc'}),signManifest:async()=>{signs++;return 'synthetic-public-signature';},verifyManifest:async()=>true}),inspectOfflineDevice:async()=>{op.fieldSubmission.locationProof.latitude=99;return {deviceId:device,capability:ready};},deviceBinding:()=> 'bound',readLocalOfflineSources:async()=>({device:{id:registration,deviceId:device,actorId:h.i.actor,role:'RepairCrew',revokedAt:null,signingPublicKey:'sign',encryptionPublicKey:'enc'},snapshots:[{id:snapshot,taskId:task,assignmentId:assignment,originalActorId:h.i.actor,deviceRegistrationId:registration,taskVersion:'AAAAAAAAB9E=',assignmentHash:'a'.repeat(64),contentHash:'b'.repeat(64),snapshot:{source:'server'}}]})},
 '../api/crewOfflineWorkflow':{...h.w,readOfflineResource:async()=>{throw Error('API unreachable: preparation must remain local');}},
 '../../modules/roadguard-offline-crypto':{offlineNative:{publicKeys:async()=>({signingPublicKey:'sign',encryptionPublicKey:'enc'}),signManifest:async()=>{signs++;return 'synthetic-public-signature';},verifyManifest:async()=>true}},'../api/crewOfflineJournal':{openOfflineJournal:async()=>({prepare:async r=>{saved=r;return {...r,phase:'PREPARED'};}})},'../utils/uuid':{uuidv4:randomUUID}});
 const r=await module.prepareSignedFieldBatch(h.i,h.project,registration,[op],sha);assert.equal(r.phase,'PREPARED');assert.match(saved.body,/"longitude":-0/);assert.match(saved.body,/"latitude":10/);assert.equal(signs,1);assert.equal(h.calls.length,0);
 for(const reason of ['', '  ', 'x'.repeat(1001)]){
  const rejected={...op,kind:'FIELD_ACCEPT',fieldSubmission:null,fieldAction:{reason,assignedToUserId:null,handover:null}};
  await assert.rejects(module.prepareSignedFieldBatch(h.i,h.project,registration,[rejected],sha),/field_action_reason_invalid/);
  assert.equal(signs,1,'invalid NEW reason never reaches signer');
 }
 op.originalActorId=randomUUID();await assert.rejects(module.prepareSignedFieldBatch(h.i,h.project,registration,[op],sha),/source/);assert.equal(signs,1);
});

test('REPAIR signer requires actual item version and binding, preserves typed hash',async()=>{
 const h=setup(),crypto=require('node:crypto'),p=load('src/api/crewOfflineProtocol.ts',{}),sha=async s=>crypto.createHash('sha256').update(s).digest('hex');
 const device=randomUUID(),registration=randomUUID(),task=randomUUID(),assignment=randomUUID(),origin=randomUUID(),item=randomUUID();let saved,signs=0;
 const repair={schemaVersion:1,packageId:randomUUID(),itemId:item,bindingId:randomUUID(),itemVersion:'AAAAAAAAB9I=',taskId:task,assignmentId:assignment,crewId:h.i.actor,mode:'Normal',state:'Assigned',executeAuthority:'REVALIDATE_CURRENT_SOURCE_AT_ADMISSION'};
 const snapshot={id:randomUUID(),taskId:task,assignmentId:assignment,originalActorId:h.i.actor,deviceRegistrationId:registration,taskVersion:'AAAAAAAAB9E=',assignmentHash:'a'.repeat(64),contentHash:'b'.repeat(64),snapshot:{repair}};
 const op={schemaVersion:1,originId:origin,effectId:origin,kind:'REPAIR_ASSESSMENT',originalActorId:h.i.actor,sourceDeviceId:device,snapshotId:snapshot.id,taskId:task,assignmentId:assignment,taskVersion:snapshot.taskVersion,dependencies:[],claimedFinishedAt:null,fieldStart:null,fieldSubmission:null,fieldAction:null,repair:{resourceId:item,action:'assessment',assessment:{originId:origin,fieldFirstStartId:randomUUID(),deviceId:device,measurements:[],evidence:[],locationProof:null}}};
 op.corePayloadHash=await p.repairCoreHash(op,sha);
 const native={publicKeys:async()=>({signingPublicKey:'sign',encryptionPublicKey:'enc'}),signManifest:async()=>{signs++;return 'test-only';},verifyManifest:async()=>true};
 const s=load('src/offline/crewSignedSync.ts',{'../api/crewApi':{},'../api/crewOfflineWorkflow':{...h.w},'../api/crewOfflineProtocol':p,'../api/crewOfflineCrypto':{offlineP1363:()=>{}},'../api/crewSafetyWorkflow':{crewReadGuard:()=>{}},'../api/crewOfflineDevice':{crewOfflineNative:()=>native,inspectOfflineDevice:async()=>({deviceId:device,capability:ready}),deviceBinding:()=> 'binding',readLocalOfflineSources:async()=>({device:{id:registration,deviceId:device,actorId:h.i.actor,role:'RepairCrew',revokedAt:null,signingPublicKey:'sign',encryptionPublicKey:'enc'},snapshots:[snapshot]})},'../api/crewOfflineJournal':{openOfflineJournal:async()=>({prepare:async r=>{saved=r;return {...r,phase:'PREPARED'};}})},'../../modules/roadguard-offline-crypto':{},'../utils/uuid':{uuidv4:randomUUID}});
 assert.equal(typeof s.prepareSignedRepairBatch,'function');
 await s.prepareSignedRepairBatch(h.i,h.project,registration,[op],sha);assert.equal(signs,1);assert.equal(JSON.parse(saved.body).operations[0].repair.resourceId,item);
 for(const change of [{itemVersion:'task-etag'},{taskId:randomUUID()},{assignmentId:randomUUID()},{crewId:randomUUID()},{itemId:randomUUID()},{bindingId:null},{executeAuthority:null}]){
  snapshot.snapshot.repair={...repair,...change};await assert.rejects(s.prepareSignedRepairBatch(h.i,h.project,registration,[op],sha),/repair.*source/);
 }
 assert.equal(signs,1);snapshot.snapshot.repair=repair;
 const savedBefore=saved;
 await assert.rejects(s.prepareSignedRepairBatch(h.i,h.project,registration,[op],sha,async()=>{
  assert.equal(signs,2);throw Error('authority_expired_after_signing');
 }),/authority_expired_after_signing/);
 assert.equal(saved,savedBefore,'a failed final authority check must not persist signed bytes');
 await s.prepareSignedRepairBatch(h.i,h.project,registration,[op],sha,undefined,true);
 assert.equal(saved.proof.serverAssessmentOnly,true);
 assert.equal(Object.hasOwn(JSON.parse(saved.body),'serverAssessmentOnly'),false,'local admission guard must never change the signed wire contract');
 const startOrigin=randomUUID(),start={...op,originId:startOrigin,effectId:startOrigin,kind:'FIELD_START',repair:null,fieldStart:{originId:startOrigin,claimedAt:'2026-11-25T00:00:00Z',deviceId:device}};
 start.corePayloadHash=await p.fieldCoreHash(start,sha);
 await s.prepareSignedRepairBatch(h.i,h.project,registration,[start,op],sha);
 assert.equal(saved.proof.fieldStartTaskId,task);

 await assert.rejects(s.prepareSignedFieldBatch(h.i,h.project,registration,[op],sha),/source/);
});

function admissionHarness({purpose='BEFORE',restartDispatch}={}){
 const id=randomUUID,i={actor:id(),scope:'session-A',environment:'http://fixture/api/v1',role:'REPAIR_CREW',partition:'A'},project=id(),origin=id(),capture=id(),registration=id(),client=id(),server=id();let active=true,intent=null,sent=[],events=[];
 const op={originId:origin,kind:'FIELD_SUBMISSION',taskId:id(),assignmentId:id(),snapshotId:id(),originalActorId:i.actor,fieldSubmission:{evidence:[{captureOriginId:capture,fileId:null,purpose,mediaType:'image/png',checksumSha256:'a'.repeat(64),sizeBytes:68}]}};
 const batch={id:id(),identity:i,projectId:project,phase:'RECEIVED',proof:{kind:'signed-field-batch',sourceBatchId:client,registrationId:registration},body:JSON.stringify({batchId:client,sourceDeviceRegistrationId:registration,operations:[op]}),receipt:{batchId:server}};
 const admission={id:id(),projectId:project,batchId:server,sourceBatchId:client,sourceDeviceRegistrationId:registration,originId:origin,taskId:op.taskId,assignmentId:op.assignmentId,snapshotId:op.snapshotId,originalActorId:i.actor,currentImporterId:i.actor,grantId:null,status:'WAITING_UPLOAD',captures:[{captureOriginId:capture,fileId:null,uploadId:null,purpose,mediaType:'image/png',checksumSha256:'a'.repeat(64),declaredSizeBytes:68,sizeBytes:null}]};
 const item={originId:origin,kind:op.kind,state:'PENDING_DEPENDENCY',code:'evidence_upload_required',durableAcknowledgment:false,admission};
 const c={id:capture,purpose,mediaType:'image/png',checksum:'a'.repeat(64),size:68,localOnly:true,createKey:id(),offlineUpload:{batchIntentId:batch.id,originId:origin,admissionId:admission.id,createIntentId:id()}};
 const draft={actor:i.actor,scope:i.scope,environment:i.environment,projectId:project,taskId:op.taskId,captures:[c]};
 const guard=()=>{if(!active)throw Error('session_changed');},upload={id:id(),fileId:id(),status:'PENDING',partSizeBytes:100,version:'v1'};
 const runtime={api:{
  getCrewUploadSession:async uploadId=>{assert.equal(uploadId,upload.id);events.push('session-get');return upload;},
  getFieldInspectionTaskDetailReal:async(projectId,taskId)=>{assert.equal(projectId,project);assert.equal(taskId,op.taskId);return {data:{id:taskId,projectId,assignmentId:op.assignmentId,assignedToUserId:i.actor},etag:'"v1"'};},
  validateCrewTaskDetail:(data,etag,projectId,taskId,actor)=>{assert.equal(data.projectId,projectId);assert.equal(data.id,taskId);assert.equal(data.assignedToUserId,actor);assert.equal(etag,'"v1"');},
 },write:async()=>events.push('persist-mapping')};
 const restartRows=new Map(), revocations=[];
 const journal={
  list:async()=>[batch,...restartRows.values(),...revocations],
  prepare:async value=>{
   events.push('prepare');
   if(value.proof.restartUploadId){
    const old=restartRows.get(value.id);
    if(old){assert.equal(value.body,old.body);assert.equal(value.key,old.key);return old;}
    const row={...value,phase:'PREPARED'};restartRows.set(row.id,row);return row;
   }
   if(intent){assert.equal(value.body,intent.body);assert.equal(value.key,intent.key);return intent;}
   return intent={...value,phase:'PREPARED'};
  },
  transition:async(r,phase,receipt)=>{
   events.push(phase);const next={...r,phase,...(receipt===undefined?{}:{receipt})};
   if(r.proof.restartUploadId){restartRows.set(r.id,next);return next;}
   return intent=next;
  },
 };
 const reopen=()=>load('src/api/crewOfflineAdmission.ts',{'./crewApi':runtime.api,'./crewOfflineJournal':{openOfflineJournal:async()=>journal},'./crewSafetyWorkflow':{crewReadGuard:guard},'../offline/upload-queue':{currentQueueIdentity:()=>i},'./crewFieldDraft':{assertFieldContext:guard},'../utils/uuid':{uuidv4:id},'./crewOfflineWorkflow':{readOfflineResource:async()=>{guard();events.push('origin-get');return item;},dispatchOfflineIntent:async(r,identity,checkBeforeSend)=>{
  assert.equal(identity,i);await checkBeforeSend();events.push('dispatch');sent.push(r);
  if(r.proof.restartUploadId){
   assert.equal(restartRows.get(r.id),r,'restart must be durable before POST');
   const pending=await journal.transition(r,'IN_FLIGHT');
   try{return await journal.transition(pending,'RECEIVED',await restartDispatch(r));}
   catch(error){await journal.transition(pending,'UNKNOWN_OUTCOME');throw error;}
  }
  assert.ok(intent);assert.equal(r.body,intent.body);assert.equal(r.key,c.createKey);
  admission.captures[0].uploadId=upload.id;admission.captures[0].fileId=upload.fileId;return intent={...r,phase:'RECEIVED',receipt:upload};
 }}});
 return {module:reopen(),reopen,draft,c,runtime,upload,item,admission,batch,events,sent,restartRows,
  revoke:()=>revocations.push({projectId:project,proof:{kind:'revocation',registrationId:registration}}),
  get intent(){return intent;},uncertain:()=>intent={...intent,phase:'IN_FLIGHT'},switch:()=>active=false};
}

for(const purpose of ['BEFORE','AFTER'])test(`admission ${purpose} restart replays the durable command after a lost response`,async()=>{
 const id=randomUUID;let issued=0,lost=true,h,newSession,verifiedReads=0;
 h=admissionHarness({purpose,restartDispatch:async row=>{
  assert.equal(verifiedReads,h.sent.length,'each dispatched restart verifies local bytes first');
  const body=JSON.parse(row.body);
  assert.equal(body.restartUploadId,h.upload.id);
  assert.equal(body.upload.purpose,purpose);
  assert.equal(body.upload.checksumSha256,h.c.checksum);
  assert.equal(body.upload.sizeBytes,h.c.size);
  if(lost){
   lost=false;issued++;
   Object.assign(h.admission.captures[0],{uploadId:newSession.id,uploadStatus:'PENDING',uploadFailureCode:null});
   h.admission.status='WAITING_UPLOAD';
   throw Error('response_lost');
  }
  return newSession;
 }});
 Object.assign(h.upload,{status:'FAILED',expiresAt:new Date(Date.now()+60000).toISOString()});
 newSession={...h.upload,id:id(),version:'fresh-version',status:'PENDING'};
 const original=h.batch.body;
 h.c.upload={...h.upload};
 Object.assign(h.admission.captures[0],{fileId:h.upload.fileId,uploadId:h.upload.id,uploadStatus:'FAILED',uploadFailureCode:'multipart_restart_required'});
 h.admission.status='UPLOAD_FAILED';
 h.runtime.api.getCrewUploadSession=async sessionId=>sessionId===h.upload.id?h.upload:newSession;
 const verifyLocalBytes=async()=>{verifiedReads++;return new Uint8Array(h.c.size);};
 const recover=async api=>(await api.admissionCaptureTransport(h.draft,h.c,h.runtime)).recover(undefined,()=>{},()=>{},verifyLocalBytes);
 await assert.rejects(recover(h.module),/response_lost/);
 assert.equal(h.restartRows.size,1);
 assert.equal([...h.restartRows.values()][0].phase,'UNKNOWN_OUTCOME');
 const resume=()=>recover(h.reopen());
 assert.deepEqual(await resume(),newSession);
 assert.deepEqual(await resume(),newSession,'crash before rebinding the draft does not POST again');
 assert.equal(verifiedReads,2,'a received restart receipt does not read the local file again');
 assert.equal(issued,1);assert.equal(h.sent.length,2);
 assert.equal(h.sent[0].key,h.sent[1].key);assert.equal(h.sent[0].body,h.sent[1].body);
 assert.notEqual(h.sent[0].key,h.c.createKey);assert.equal(newSession.fileId,h.upload.fileId);
 assert.equal(h.batch.body,original);
});

test('admission does not restart expired or revoked uploads or generate a new key on a 404',async()=>{
 const h=admissionHarness({restartDispatch:async()=>{throw {response:{status:404,data:{code:'upload_session_not_found'}}};}});
 Object.assign(h.upload,{status:'FAILED',expiresAt:new Date(Date.now()-1000).toISOString()});
 h.c.upload=h.upload;
 Object.assign(h.admission.captures[0],{fileId:h.upload.fileId,uploadId:h.upload.id,uploadStatus:'FAILED',uploadFailureCode:'multipart_restart_required'});
 h.admission.status='UPLOAD_FAILED';
 const verifyLocalBytes=async()=>new Uint8Array(h.c.size);
 const recover=async()=>(await h.reopen().admissionCaptureTransport(h.draft,h.c,h.runtime)).recover(undefined,()=>{},()=>{},verifyLocalBytes);
 await assert.rejects(recover,/restart_expired/);assert.equal(h.sent.length,0);
 h.upload.expiresAt=new Date(Date.now()+60000).toISOString();
 await assert.rejects(recover,/restart_unavailable/);
 assert.ok(h.events.lastIndexOf('origin-get')>h.events.lastIndexOf('dispatch'),'404 requires fresh readback');
 await assert.rejects(recover,/restart_unavailable/);
 assert.equal(h.restartRows.size,1);assert.equal(h.sent.length,1);
 h.revoke();await assert.rejects(recover,/source_mismatch/);assert.equal(h.sent.length,1);
});
test('admission create persists exact body/key and replays uncertain create without changing signed null',async()=>{
 const h=admissionHarness(),bytes=h.batch.body;
 const transport=await h.module.admissionCaptureTransport(h.draft,h.c,h.runtime);
 assert.equal(h.sent.length,0);assert.ok(h.intent);assert.equal(JSON.parse(h.intent.body).admissionId,h.admission.id);
 const first=await transport.create();assert.equal(first.id,h.upload.id);h.uncertain();h.admission.captures[0].uploadId=null;h.admission.captures[0].fileId=null;
 const resumed=await h.module.admissionCaptureTransport(h.draft,h.c,h.runtime);await resumed.create();
 assert.equal(h.sent.length,2);assert.equal(h.sent[0].body,h.sent[1].body);assert.equal(h.sent[0].key,h.sent[1].key);
 assert.ok(h.events.includes('UNKNOWN_OUTCOME'));assert.equal(h.batch.body,bytes);assert.equal(JSON.parse(bytes).operations[0].fieldSubmission.evidence[0].fileId,null);
});
test('admission lost create response restores exact authenticated mapping without another POST',async()=>{
 const h=admissionHarness();h.admission.captures[0].uploadId=h.upload.id;h.admission.captures[0].fileId=h.upload.fileId;
 const transport=await h.module.admissionCaptureTransport(h.draft,h.c,h.runtime);await transport.create();
 assert.equal(h.sent.length,0);assert.equal(h.c.upload.id,h.upload.id);assert.ok(h.events.includes('persist-mapping'));
});
test('admission cached source cannot bypass fresh actor or stale mapping checks',async()=>{
 const h=admissionHarness(),t=await h.module.admissionCaptureTransport(h.draft,h.c,h.runtime);h.switch();
 await assert.rejects(t.create(),/session/);assert.equal(h.sent.length,0);
 const stale=admissionHarness();stale.c.upload={...stale.upload};
 await assert.rejects(stale.module.admissionCaptureTransport(stale.draft,stale.c,stale.runtime),/admission/);assert.equal(stale.sent.length,0);
 const wrongBinding=admissionHarness();wrongBinding.c.offlineUpload.admissionId=crypto.randomUUID();
 await assert.rejects(wrongBinding.module.admissionCaptureTransport(wrongBinding.draft,wrongBinding.c,wrongBinding.runtime),/admission/);assert.equal(wrongBinding.sent.length,0);
});

function fastTrackProofHarness(){
 const h=setup(),id=randomUUID,task=id(),registration=id();let active=true,detailReads=0,stored=null,alterDetail=null;
 const repair={schemaVersion:1,packageId:id(),itemId:id(),bindingId:id(),itemVersion:'AAAAAAAAB9I=',taskId:task,assignmentId:id(),crewId:h.i.actor,mode:'FastTrack',state:'Assigned',authorizationId:id(),policyRevisionId:id(),policyContentHash:'a'.repeat(64),originalCrewFirstStartId:id(),currentAssessmentId:id(),currentExecutionStartId:null,currentExecutionFinishId:null,executeAuthority:'REVALIDATE_CURRENT_SOURCE_AT_ADMISSION'};
 const snapshot={id:id(),taskId:task,assignmentId:repair.assignmentId,originalActorId:h.i.actor,deviceRegistrationId:registration,taskVersion:'AAAAAAAAB9E=',contentHash:'b'.repeat(64),snapshot:{repair}};
 const data={eligible:true,activation:'ELIGIBLE',itemId:repair.itemId,bindingId:repair.bindingId,assessmentId:repair.currentAssessmentId,policyRevisionId:repair.policyRevisionId,policyContentHash:repair.policyContentHash,policyState:'CONFIGURED',missingReasons:[],version:'h4-eligibility-v1-'+'c'.repeat(64),originalVerifiedStart:new Date(Date.now()-60000).toISOString(),executionExpiresAt:new Date(Date.now()+60000).toISOString()};
 const guard=()=>{if(!active)throw Error('session_changed');};
 const db={getFirstAsync:async(_sql,id,kind)=>stored?.id===id&&stored?.kind===kind?{payload:stored.payload}:null};
 const detail={id:task,projectId:h.project,version:snapshot.taskVersion,assignmentId:repair.assignmentId,assignedToUserId:h.i.actor,firstStartOriginId:repair.originalCrewFirstStartId,status:'InProgress',mode:'CONDITIONAL_FT',repairContext:{packageId:repair.packageId,itemId:repair.itemId,bindingId:repair.bindingId,itemVersion:repair.itemVersion,mode:'FAST_TRACK'}};
 const deps={'./crewSafetyWorkflow':{crewReadGuard:guard},'./crewOfflineJournal':{},'./crewOfflineDevice':{},'./crewOfflineWorkflow':{validateRepairSnapshot:()=>repair},'./crewApi':{isCrewResourceId:x=>typeof x==='string'&&/^[a-f0-9-]{36}$/i.test(x),getRepairEligibilityReal:async()=>({data,etag:'"'+data.version+'"'}),getFieldInspectionTaskDetailReal:async()=>{detailReads++;return {data:{...detail,...alterDetail},etag:'"'+snapshot.taskVersion+'"'};},validateCrewTaskDetail:()=>{}},'./crewOfflineEditorSource':{},'../utils/uuid':{},'./crewOfflineTimeAnchor':{},'../offline/database':{openDatabase:()=>db,initDatabase:async()=>{},saveDraft:async(_db,id,kind,payload)=>{guard();stored={id,kind,payload:JSON.stringify(payload)};}}};
 const app=load('src/api/crewOfflinePreparation.ts',deps);
 return {h,repair,snapshot,data,app,db,api:deps['./crewApi'],get stored(){return stored;},get detailReads(){return detailReads;},switch:()=>active=false,alterDetail:value=>alterDetail=value};
}
test('FastTrack eligibility preparation retains exact original window with snapshot/item/policy custody and no invented expiry',async()=>{
 const f=fastTrackProofHarness();
 assert.equal(typeof f.app.retainOfflineFastTrackEligibility,'function');
 await f.app.retainOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot);
 const proof=await f.app.readOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot);
 assert.equal(proof.eligibility.originalVerifiedStart,f.data.originalVerifiedStart);
 assert.equal(proof.eligibility.executionExpiresAt,f.data.executionExpiresAt);assert.equal(f.detailReads,1);
 for(const key of ['itemVersion','policyContentHash','originalCrewFirstStartId','currentAssessmentId','authorizationId']){
  const old=f.repair[key];f.repair[key]=key==='itemVersion'?'AAAAAAAAB9E=':randomUUID();
  await assert.rejects(f.app.readOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot),/fasttrack/);f.repair[key]=old;
 }
 f.switch();await assert.rejects(f.app.readOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot),/session/);
});
for(const fault of ['missing-first-start-time','missing-expiry','expired','policy','assessment','denied','changed-detail'])test('FastTrack proof refuses '+fault,async()=>{
 const f=fastTrackProofHarness();
 if(fault==='missing-first-start-time')f.data.originalVerifiedStart=null;
 if(fault==='missing-expiry')f.data.executionExpiresAt=null;
 if(fault==='expired')f.data.executionExpiresAt=new Date(Date.now()-1).toISOString();
 if(fault==='policy')f.data.policyContentHash='d'.repeat(64);
 if(fault==='assessment')f.data.assessmentId=randomUUID();
 if(fault==='denied'){f.data.eligible=false;f.data.activation='INELIGIBLE';f.data.missingReasons=['FIRST_START_NOT_VERIFIED'];}
 if(fault==='changed-detail')f.alterDetail({repairContext:{itemVersion:'AAAAAAAAB9E='}});
 await assert.rejects(f.app.retainOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot),/fasttrack/);
 assert.equal(JSON.parse(f.stored.payload).eligibility,null);
 await assert.rejects(f.app.readOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot),/fasttrack/);
});
test('FastTrack later denial invalidates a prior positive download without changing the original entitlement',async()=>{
 const f=fastTrackProofHarness();await f.app.retainOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot);
 const original=f.data.originalVerifiedStart,expiry=f.data.executionExpiresAt;
 f.data.eligible=false;f.data.activation='INELIGIBLE';f.data.missingReasons=['POLICY_UNAVAILABLE'];
 await assert.rejects(f.app.retainOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot),/fasttrack/);
 await assert.rejects(f.app.readOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot),/fasttrack/);
 assert.equal(f.data.originalVerifiedStart,original);assert.equal(f.data.executionExpiresAt,expiry);
});
test('FastTrack persistence guard rechecks exact durable proof and a concurrent refresh after INSERT',async()=>{
 const f=fastTrackProofHarness();await f.app.retainOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot);
 const guard=await f.app.offlineFastTrackPersistenceGuard(f.h.i,f.h.project,f.snapshot);
 const assertCurrent=await guard(f.db);assertCurrent();
 await assert.rejects(guard({getFirstAsync:async()=>({payload:'changed'})}),/fasttrack/);
 f.data.eligible=false;f.data.activation='INELIGIBLE';f.data.missingReasons=['POLICY_UNAVAILABLE'];
 const refresh=f.app.retainOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot);
 assert.throws(assertCurrent,/fasttrack/);await assert.rejects(refresh,/fasttrack/);await assert.rejects(guard(f.db),/fasttrack/);
});
test('FastTrack overlapping refreshes serialize reads and keep a later denial authoritative locally',async()=>{
 const f=fastTrackProofHarness();let calls=0,resolveFirst,started;
 const firstRead=new Promise(resolve=>{started=resolve;});
 f.api.getRepairEligibilityReal=async()=>{
  calls++;
  if(calls===1){started();return new Promise(resolve=>{resolveFirst=resolve;});}
  return {data:{...f.data,eligible:false,activation:'INELIGIBLE',missingReasons:['POLICY_UNAVAILABLE']},etag:'"'+f.data.version+'"'};
 };
 const first=f.app.retainOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot);await firstRead;
 const second=f.app.retainOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot);
 const denial=assert.rejects(second,/fasttrack/);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1);
 await assert.rejects(f.app.readOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot),/fasttrack/);
 resolveFirst({data:{...f.data},etag:'"'+f.data.version+'"'});await first;await denial;
 assert.equal(calls,2);await assert.rejects(f.app.readOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot),/fasttrack/);
});
test('FastTrack read cannot return an earlier positive row after a complete denying refresh during its DB await',async()=>{
 const f=fastTrackProofHarness();await f.app.retainOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot);
 let release,started;const reading=new Promise(resolve=>{started=resolve;});
 const oldPayload=f.stored.payload;
 f.db.getFirstAsync=async()=>{started();return new Promise(resolve=>{release=()=>resolve({payload:oldPayload});});};
 const pending=f.app.readOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot);
 const rejected=assert.rejects(pending,/fasttrack/);await reading;
 f.data.eligible=false;f.data.activation='INELIGIBLE';f.data.missingReasons=['POLICY_UNAVAILABLE'];
 await assert.rejects(f.app.retainOfflineFastTrackEligibility(f.h.i,f.h.project,f.snapshot),/fasttrack/);
 release();await rejected;
});
for(const ready of [true,false])test('FastTrack offers signed START only with current downloaded eligibility: '+ready,async()=>{
 const {screen}=require('./helpers/roadfe-screen.cjs'),f=fastTrackProofHarness();let calls=0;
 const source={snapshot:f.snapshot,facts:{status:'InProgress',repair:f.repair}};
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:f.h.i,projectId:f.h.project,taskId:f.snapshot.taskId},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{currentQueueIdentity:()=>f.h.i,sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>source},'../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[]})},
  '../../api/crewOfflinePreparation':{readOfflineFastTrackEligibility:async()=>{if(!ready)throw Error('offline_fasttrack_authority_source_required');return {eligibility:f.data};}},
  '../../api/crewFieldDraft':{currentFieldContext:()=>null},'../../api/crewOfflineRepair':{prepareOfflineRepairStart:async()=>{calls++;return {phase:'PREPARED'};}}
 }});
 ui.render();await ui.flush();
 const button=ui.nodes().find(n=>n.type==='Button'&&n.props.title==='Ký bắt đầu sửa chữa');
 assert.equal(!!button,ready);
 assert.doesNotMatch(JSON.stringify(ui.nodes()),/Chưa có phê duyệt phương án/);
 assert.equal(calls,0);
 for(const label of ['Đánh giá hiện trường','Đồng bộ đánh giá','Chọn cách bắt đầu thi công'])assert.ok(ui.nodes().some(n=>n.props?.accessibilityLabel?.startsWith(label)));
 await ui.press('Mở quy trình khi có mạng');
 assert.ok(ui.nav.some(n=>JSON.stringify(n).includes('/(crew)/progress')));
 if(ready){
  await ui.press('Ký bắt đầu sửa chữa');
  assert.equal(calls,1);
 }else{
  assert.match(JSON.stringify(ui.nodes()),/Cần cập nhật bản lưu/);
  assert.equal(calls,0);
 }
 ui.unmount();
});
test('offline refresh finishing while blurred releases busy controls on focus',async()=>{
 const {screen,deferred}=require('./helpers/roadfe-screen.cjs'),f=fastTrackProofHarness(),pending=deferred();let focus,cleanup;
 const source={snapshot:f.snapshot,facts:{status:'InProgress',repair:f.repair}};
 const ui=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity:f.h.i,projectId:f.h.project,taskId:f.snapshot.taskId},moduleFactories:{
  'expo-router':({react})=>({useRouter:()=>({push(){}}),useFocusEffect:fn=>{focus=fn;react.useEffect(()=>{cleanup=fn();return cleanup;},[fn]);}}),
 },modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{sameQueueIdentity:()=>true},'../../api/crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>source},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>[]})},
  '../../api/crewOfflinePreparation':{recoverAndDownloadCrewOfflineTask:()=>pending.promise,readOfflineFastTrackEligibility:async()=>({eligibility:f.data})},
  '../../api/crewFieldDraft':{currentFieldContext:()=>null},'../../api/crewOfflineRepair':{},
 }});
 ui.render();await ui.flush();await ui.press('Tải phiên bản mới');await ui.flush();
 const refresh=()=>ui.nodes().find(n=>n.type==='Button'&&n.props.title==='Tải phiên bản mới');
 assert.equal(refresh().props.loading,true);cleanup();pending.resolve();await ui.flush();
 cleanup=focus();await ui.flush();assert.equal(refresh().props.loading,false);
 assert.equal(ui.nodes().find(n=>n.type==='Button'&&n.props.title==='Mở quy trình khi có mạng').props.disabled,false);
 cleanup();ui.unmount();
});
function fastTrackStartHarness(options={}){
 const f=fastTrackProofHarness();let saved=null,reads=0,deniedAt=0,active=true;
 f.repair.policy={stopConditions:[]};
 const assessment={fieldFirstStartId:f.repair.originalCrewFirstStartId,evidence:[],measurements:[]};
 const draftModule=load('src/api/crewRepairDraft.ts',new Proxy({},{has:()=>true,get:()=>({})}));
 const draft={actor:f.h.i.actor,scope:f.h.i.scope,environment:f.h.i.environment,projectId:f.h.project,taskId:f.snapshot.taskId,captures:[],measurements:[]};
 const guard=()=>{if(!active)throw Error('session_changed');};
 const deps={'./crewEvidenceCoordinates':{},'./crewFieldDraft':{currentFieldContext:()=>draft,readHistoricalFieldDraft:async()=>draft},'./crewOfflineField':{discoveryRequiresOnlineStart,readOfflineCrewTask:async()=>({snapshot:f.snapshot,repair:f.repair,facts:{status:'InProgress'},registrationId:f.snapshot.deviceRegistrationId,deviceId:randomUUID()})},
  './crewOfflineWorkflow':{validateRepairSnapshot:()=>f.repair},'./crewSignedRepairClaim':{readSignedRepairPredecessor:async()=>{if(options.serverAssessment)throw Error('offline_repair_predecessor_required');return {scope:f.h.i.scope,op:{repair:{assessment}},outcome:{readiness:'READY',stage:'PRE_EXECUTION',firstStartId:f.repair.originalCrewFirstStartId}};}},
  './crewSafetyWorkflow':{crewReadGuard:guard},'./crewApi':{isCrewResourceId:x=>typeof x==='string'&&/^[a-f0-9-]{36}$/i.test(x)},'./crewRepairWorkflow':{validateRepairInput:()=>{},validateSignedRepairAssessment:()=>{}},'./crewRepairDraft':draftModule,
  './crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>options.serverAssessment&&!options.localHistory?[]:[{projectId:f.h.project,identity:f.h.i,phase:options.localHistory??'RECONCILED',proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{kind:'REPAIR_ASSESSMENT',taskId:f.snapshot.taskId}]})}]}),sameOfflinePartition:()=>true},'./crewOfflineProtocol':{repairCoreHash:async()=> 'a'.repeat(64)},'../offline/crewSignedSync':{prepareSignedRepairBatch:async(...args)=>{options.beforePersist?.();await args[5]?.();saved=args;return {phase:'PREPARED'};}},
  '../offline/checksum':{},'../utils/uuid':{uuidv4:randomUUID},'./crewOfflineTimeAnchor':{readCrewTimeObservation:async()=>{throw Error('FastTrack must not turn timing estimates into authority');}},
  './crewOfflinePreparation':{offlineFastTrackPersistenceGuard:async()=>async()=>()=>{},readOfflineFastTrackEligibility:async()=>{reads++;if(reads===deniedAt)throw Error('offline_fasttrack_authority_source_required');return {eligibility:f.data};}}
 };
 const state=load('src/api/crewNormalOfflineState.ts',{});
 deps['./crewNormalOfflineState']=state;
 deps['./crewNormalOfflineSource']=load('src/api/crewNormalOfflineSource.ts',deps);
 const deviceId=randomUUID();
 const read=deps['./crewOfflineField'].readOfflineCrewTask;
 deps['./crewOfflineField'].readOfflineCrewTask=async()=>({...await read(),deviceId});
 const fieldRuntime={write:async(next,guard)=>{
   const recheck=await guard?.({});recheck?.();
   state.assertNormalOfflineTransition(draft.offlineRepair?draft:null,next);
   Object.assign(draft,JSON.parse(JSON.stringify(next)));
 }};
 Object.assign(deps['./crewFieldDraft'],{signedCaptureReady:c=>c.verified,openFieldRuntime:async()=>fieldRuntime,
   loadFieldDraft:async()=>JSON.parse(JSON.stringify(draft))});
 let row=null,onTransaction=null,onWrite=null;
 const storage={getAllAsync:async()=>{await options.onDraftRead?.();return options.localDraft?[{payload:JSON.stringify(draft)}]:[];},getFirstAsync:async()=>row,withExclusiveTransactionAsync:async fn=>{
  const before=row;try{if(onTransaction)onTransaction();await fn({runAsync:async(_sql,id,kind,payload)=>{row={id,kind,payload};if(onWrite)onWrite();}});}catch(error){row=before;throw error;}
 }};
 deps['../offline/database']={openDatabase:()=>storage,initDatabase:async()=>{}};
 return {...f,draft,assessment,app:load('src/api/crewOfflineRepair.ts',deps),reload:()=>load('src/api/crewOfflineRepair.ts',deps),get row(){return row;},storage,onTransaction:fn=>onTransaction=fn,onWrite:fn=>onWrite=fn,get saved(){return saved;},get reads(){return reads;},denyAt:n=>deniedAt=n,switch:()=>active=false};
}
test('stop observations persist exact explicit values and missing storage returns null',async()=>{
 const f=fastTrackStartHarness();f.repair.policy={stopConditions:['UNSTABLE','FLOOD','UNKNOWN']};
 assert.equal(await f.app.readOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId),null);
 const values={UNSTABLE:true,FLOOD:false,UNKNOWN:null};
 const pending=f.app.saveOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId,values);values.FLOOD=true;await pending;
 assert.equal(JSON.stringify(await f.app.readOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId)),JSON.stringify({UNSTABLE:true,FLOOD:false,UNKNOWN:null}));
});
test('stop observation storage rejects changed snapshot and rolls back session switch after write',async()=>{
 const f=fastTrackStartHarness();f.repair.policy={stopConditions:['UNSTABLE']};
 f.onTransaction(()=>f.snapshot.contentHash='c'.repeat(64));
 await assert.rejects(f.app.saveOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId,{UNSTABLE:false}),/fasttrack/);assert.equal(f.row,null);
 f.onTransaction(null);f.onWrite(()=>f.switch());
 await assert.rejects(f.app.saveOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId,{UNSTABLE:false}),/session/);assert.equal(f.row,null);
});

for(const action of ['read','save','assessment'])test('displayed stop observations reject a snapshot replaced before the first read: '+action,async()=>{
 const f=fastTrackStartHarness();f.repair.currentAssessmentId=null;f.repair.policy={stopConditions:['UNSTABLE']};
 const expected=f.app.offlineRepairStopConditionsBinding(f.h.i,f.h.project,f.snapshot.taskId,f.snapshot);
 f.snapshot.contentHash='c'.repeat(64);
 const pending=action==='read'?f.app.readOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId,expected)
  :action==='save'?f.app.saveOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId,{UNSTABLE:false},expected)
  :f.app.prepareOfflineRepairAssessment(f.h.i,f.h.project,f.snapshot.taskId,f.draft,{UNSTABLE:false},expected);
 await assert.rejects(pending,/fasttrack/);assert.equal(f.row,null);assert.equal(f.saved,null);
});
test('stop observation read rejects changed policy binding rather than adopting stored answers',async()=>{
 const f=fastTrackStartHarness();f.repair.policy={stopConditions:['UNSTABLE']};
 await f.app.saveOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId,{UNSTABLE:false});
 f.repair.policyContentHash='e'.repeat(64);
 await assert.rejects(f.app.readOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId),/fasttrack/);
});
test('stop observation storage cannot be adopted by another identity, snapshot or item version',async()=>{
 const f=fastTrackStartHarness();f.repair.policy={stopConditions:['UNSTABLE']};
 await f.app.saveOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId,{UNSTABLE:null});
 for(const [object,key,value] of [[f.h.i,'scope','session-B'],[f.h.i,'partition','other'],[f.h.i,'environment','https://other/api/v1'],
  [f.snapshot,'id',randomUUID()],[f.snapshot,'taskVersion','AAAAAAAAB9I='],[f.snapshot,'assignmentId',randomUUID()],
  [f.repair,'itemId',randomUUID()],[f.repair,'bindingId',randomUUID()],[f.repair,'itemVersion','AAAAAAAAB9E='],
  [f.repair,'authorizationId',randomUUID()],[f.repair,'policyRevisionId',randomUUID()]]){
  const old=object[key];object[key]=value;
  await assert.rejects(f.app.readOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId),/fasttrack/,key);object[key]=old;
 }
 assert.equal((await f.app.readOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId)).UNSTABLE,null);
});
test('stop observation storage rejects invalid values without overwriting the saved observation',async()=>{
 const f=fastTrackStartHarness();f.repair.policy={stopConditions:['UNSTABLE']};
 await f.app.saveOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId,{UNSTABLE:true});const original=f.row.payload;
 for(const values of [undefined,null,[],{}, {UNSTABLE:'false'},{UNSTABLE:false,EXTRA:null}]){
  await assert.rejects(f.app.saveOfflineRepairStopConditions(f.h.i,f.h.project,f.snapshot.taskId,values),/fasttrack/);
  assert.equal(f.row.payload,original);
 }
});
for(const observed of [true,false,null])test('signed FastTrack assessment retains explicit stop observation '+observed+' without granting start authority',async()=>{
 const f=fastTrackStartHarness();f.repair.currentAssessmentId=null;f.repair.policy={stopConditions:['UNSTABLE']};
 const observations={UNSTABLE:observed};
 const pending=f.app.prepareOfflineRepairAssessment(f.h.i,f.h.project,f.snapshot.taskId,f.draft,observations);
 observations.UNSTABLE=observed===false?true:false;
 await pending;
 assert.equal(f.saved[3][0].repair.assessment.stopConditions.UNSTABLE,observed);
 assert.equal(f.saved[3][0].kind,'REPAIR_ASSESSMENT');assert.equal(f.reads,0);
});
for(const observations of [undefined,{}, {UNSTABLE:false,EXTRA:false},{UNSTABLE:'false'},{UNSTABLE:undefined}])test('signed FastTrack assessment rejects incomplete or foreign policy observations '+JSON.stringify(observations),async()=>{
 const f=fastTrackStartHarness();f.repair.currentAssessmentId=null;f.repair.policy={stopConditions:['UNSTABLE']};
 await assert.rejects(f.app.prepareOfflineRepairAssessment(f.h.i,f.h.project,f.snapshot.taskId,f.draft,observations),/fasttrack/);
 assert.equal(f.saved,null);
});
test('signed assessment with empty stop policy preserves omitted legacy field',async()=>{
 const f=fastTrackStartHarness();f.repair.currentAssessmentId=null;f.repair.policy={stopConditions:[]};
 await f.app.prepareOfflineRepairAssessment(f.h.i,f.h.project,f.snapshot.taskId,f.draft);
 assert.equal(Object.hasOwn(f.saved[3][0].repair.assessment,'stopConditions'),false);
});
test('FastTrack P0 restores local START and records FINISH without a server receipt',async()=>{
 const f=fastTrackStartHarness();
 f.repair.policy.isRevoked=false;
 f.draft.locationProof=null;f.assessment.locationProof=null;
 const before={id:randomUUID(),purpose:'BEFORE',size:100,checksum:'c'.repeat(64),mediaType:'image/jpeg',
   capturedAt:new Date().toISOString(),verified:true,upload:{fileId:randomUUID(),status:'VERIFIED'}};
 f.draft.captures.push(before);
 f.assessment.evidence.push({captureOriginId:before.id,fileId:before.upload.fileId,purpose:before.purpose,
   checksumSha256:before.checksum,mediaType:before.mediaType,capturedAt:before.capturedAt});
 const args=[f.h.i,f.h.project,f.snapshot.taskId];
 const a=await f.app.recordFastTrackOfflineStep(...args,'start');
 assert.equal(a.offlineRepair.operations[0].repair.start.assessmentId,f.repair.currentAssessmentId);
 assert.deepEqual(Array.from(a.offlineRepair.operations[0].dependencies),[]);
 await assert.rejects(f.reload().recordFastTrackOfflineStep(...args,'start'));
 const b=await f.reload().recordFastTrackOfflineStep(...args,'finish');
 const [start,finish]=b.offlineRepair.operations;
 assert.equal(start.originId,a.offlineRepair.operations[0].originId);
 assert.equal(finish.effectId,finish.originId);
 assert.equal(finish.repair.finish.executionStartId,start.effectId);
 assert.deepEqual(Array.from(finish.dependencies),[start.originId]);
 assert.equal(b.captures[0].id,before.id);
 assert.equal(b.repairClaim.timeBasis,'LOCAL_CLAIMED');
 assert.equal(f.saved,null);
});
test('signed FastTrack starts from exact eligible signed assessment without Normal approval or synthetic timing',async()=>{
 const f=fastTrackStartHarness();
 await f.app.prepareOfflineRepairStart(f.h.i,f.h.project,f.snapshot.taskId);
 assert.equal(f.reads,3);const op=f.saved[3][0];
 assert.equal(op.repair.start.fieldFirstStartId,f.repair.originalCrewFirstStartId);
 assert.equal(op.repair.start.assessmentId,f.repair.currentAssessmentId);
 assert.equal(op.schemaVersion,1);assert.equal(op.timeObservation,undefined);
 assert.equal(op.taskVersion,f.snapshot.taskVersion);assert.equal(op.repair.resourceId,f.repair.itemId);
});
test('signed FastTrack starts from an eligible server assessment without inventing a local predecessor',async()=>{
 const f=fastTrackStartHarness({serverAssessment:true});
 await f.app.prepareOfflineRepairStart(f.h.i,f.h.project,f.snapshot.taskId);
 assert.equal(f.reads,3);assert.equal(f.saved[3][0].repair.start.assessmentId,f.repair.currentAssessmentId);
 assert.equal(f.saved[3][0].repair.assessment,null);
 assert.equal(f.saved[6],true);
});
test('server assessment rechecks eligibility after final asynchronous local-source reads',async()=>{
 let invalidated=false,finalRead=false;
 const options={serverAssessment:true,beforePersist:()=>{finalRead=true;},onDraftRead:async()=>{if(finalRead)invalidated=true;}};
 const f=fastTrackStartHarness(options),read=f.storage.getAllAsync;
 f.storage.getAllAsync=async(...args)=>{const rows=await read(...args);if(invalidated)f.denyAt(f.reads+1);return rows;};
 await assert.rejects(f.app.prepareOfflineRepairStart(f.h.i,f.h.project,f.snapshot.taskId),/fasttrack/);
 assert.equal(f.saved,null);
});
for(const localHistory of ['RECONCILED','PREPARED','UNKNOWN_OUTCOME','REJECTED'])test('server assessment cannot bypass local signed lineage '+localHistory,async()=>{
 const f=fastTrackStartHarness({serverAssessment:true,localHistory});
 await assert.rejects(f.app.prepareOfflineRepairStart(f.h.i,f.h.project,f.snapshot.taskId),/predecessor|reconciliation/);assert.equal(f.saved,null);
});
test('server assessment bootstrap never silently adopts or ignores an editable local draft',async()=>{
 for(const localDraft of [false,true]){
  const f=fastTrackStartHarness({serverAssessment:true,localDraft});
  await assert.rejects(f.app.prepareOfflineRepairStart(f.h.i,f.h.project,f.snapshot.taskId,localDraft?undefined:f.draft),/assessment_source/);assert.equal(f.saved,null);
 }
});
for(const change of ['localDraft','localHistory'])test('server assessment bootstrap rechecks local source immediately before persistence: '+change,async()=>{
 const options={serverAssessment:true};options.beforePersist=()=>{options[change]=change==='localDraft'?true:'UNKNOWN_OUTCOME';};
 const f=fastTrackStartHarness(options);
 await assert.rejects(f.app.prepareOfflineRepairStart(f.h.i,f.h.project,f.snapshot.taskId),/assessment_source/);assert.equal(f.saved,null);
});
for(const read of [1,2])test('signed FastTrack refuses missing or expired eligibility before preparing immutable bytes at read '+read,async()=>{
 const f=fastTrackStartHarness();f.denyAt(read);
 await assert.rejects(f.app.prepareOfflineRepairStart(f.h.i,f.h.project,f.snapshot.taskId),/fasttrack/);
 assert.equal(f.saved,null);
});

for(const observed of [false,true,null])test('FastTrack start compares real draft helper and exact committed stop observations '+observed,async()=>{
 const f=fastTrackStartHarness();f.repair.policy={stopConditions:['UNSTABLE']};f.assessment.stopConditions={UNSTABLE:observed};
 if(observed===false){await f.app.prepareOfflineRepairStart(f.h.i,f.h.project,f.snapshot.taskId);assert.ok(f.saved);}
 else {await assert.rejects(f.app.prepareOfflineRepairStart(f.h.i,f.h.project,f.snapshot.taskId),/fasttrack|assessment/);assert.equal(f.saved,null);}
});
for(const stops of [{},{UNSTABLE:false,EXTRA:false}])test('FastTrack start rejects missing or foreign committed stop codes '+JSON.stringify(stops),async()=>{
 const f=fastTrackStartHarness();f.repair.policy={stopConditions:['UNSTABLE']};f.assessment.stopConditions=stops;
 await assert.rejects(f.app.prepareOfflineRepairStart(f.h.i,f.h.project,f.snapshot.taskId),/fasttrack|assessment/);assert.equal(f.saved,null);
});
test('FastTrack denial at final persistence boundary never saves a newly signed start',async()=>{
 const f=fastTrackStartHarness();f.denyAt(3);
 await assert.rejects(f.app.prepareOfflineRepairStart(f.h.i,f.h.project,f.snapshot.taskId),/fasttrack/);assert.equal(f.saved,null);
});
