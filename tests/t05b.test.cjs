const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {randomUUID}=require('node:crypto');
function load(file, deps={}) { const module={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{module,exports:module.exports,setTimeout,clearTimeout,Uint8Array,URL,AbortController,require:n=>deps[n]??(n==='axios'?require('axios'):n==='./uploadPartUrlRenewal'?load('src/api/uploadPartUrlRenewal.ts'):n==='./crewEvidenceCoordinates'?load('src/api/crewEvidenceCoordinates.ts'):n==='./crewFieldReadback'?load('src/api/crewFieldReadback.ts'):new Proxy({},{get:()=>()=>{}}))});return module.exports; }
const actor=randomUUID(),project=randomUUID(),taskId=randomUUID(),assignment=randomUUID(),start=randomUUID();
const task=()=>({id:taskId,projectId:project,assignedToUserId:actor,assignmentId:assignment,version:'AAAAAAAAB9E=',firstStartOriginId:start,status:'InProgress',purpose:'DefectVerification',requiredMeasurementType:1});
function api(){return load('src/api/crewApi.ts',{'./client':{apiClient:{}},'./problemDetails':{parseProblemDetails:()=>({})}});}
test('T05B FIELD capture does not require GPS, WO or repair context',()=>{assert.equal(api().fieldCapabilityBlock(task(),'"AAAAAAAAB9E="',actor,'capture'),null);});
for(const [name,change] of [['assignment',{assignmentId:null}],['first-start',{firstStartOriginId:null}],['owner',{assignedToUserId:project}],['state',{status:'Accepted'}]])test('T05B FIELD rejects missing '+name,()=>{assert.ok(api().fieldCapabilityBlock({...task(),...change},'"AAAAAAAAB9E="',actor,'capture'));});
test('T05B Submitted can review but cannot create another submission',()=>{const a=api(),t={...task(),status:'Submitted'};assert.equal(a.fieldCapabilityBlock(t,'"AAAAAAAAB9E="',actor,'review'),null);assert.ok(a.fieldCapabilityBlock(t,'"AAAAAAAAB9E="',actor,'submit'));});
function camera(){return load('src/components/ViewFinder.tsx',{'react-native':{StyleSheet:{create:x=>x}},'../design-tokens':require('./helpers/design-tokens.cjs')});}
test('T05B GPS denied returns null without reading GPS',async()=>{let reads=0,values=[];camera().watchCaptureLocation(v=>values.push(v),{getForegroundPermissionsAsync:async()=>({status:'denied'}),requestForegroundPermissionsAsync:async()=>({status:'denied'}),getCurrentPositionAsync:async()=>reads++});await new Promise(r=>setTimeout(r,10));assert.equal(reads,0);assert.deepEqual(values,[null]);});
test('T05B GPS timeout returns null',async()=>{let values=[];camera().watchCaptureLocation(v=>values.push(v),{getForegroundPermissionsAsync:()=>new Promise(()=>{})},2);await new Promise(r=>setTimeout(r,10));assert.deepEqual(values,[null]);});
test('T05B GPS unmount suppresses callback and later GPS request',async()=>{let done,reads=0,values=[];const stop=camera().watchCaptureLocation(v=>values.push(v),{getForegroundPermissionsAsync:()=>new Promise(r=>done=r),getCurrentPositionAsync:async()=>reads++});stop();done({status:'granted'});await new Promise(r=>setTimeout(r,10));assert.equal(reads,0);assert.deepEqual(values,[]);});
function fieldHarness(extra={}){
 const crew=api(),calls=[];let current='sid-A',stored=null,posted=null,complete=false;
 const ctx={actor,scope:'sid-A',environment:'test',projectId:project,taskId};
 const runtime={current:()=>({...ctx,scope:current}),read:async()=>stored&&structuredClone(stored),write:async d=>{stored=structuredClone(d);calls.push('persist');},uuid:randomUUID,
  bytes:async()=>new Uint8Array([1,2,3]),hash:async()=> 'a'.repeat(64),wait:async()=>{},
  api:{...crew,getFieldInspectionTaskDetailReal:async()=>({data:task(),etag:'"AAAAAAAAB9E="'}),getFieldTaskStartOriginReal:async()=>({id:start,taskId,assignmentId:assignment}),
   createCrewUploadSession:async(...a)=>{calls.push('create');assert.ok(stored.captures[0].createKey);return {id:randomUUID(),fileId:randomUUID(),status:'UPLOADING',version:'AAAAAAAAB9E=',partSizeBytes:2};},
   requestCrewUploadPartUrls:async(_,ns)=>({parts:ns.map(partNumber=>({partNumber,url:'signed-private'}))}),putCrewUploadPartBytes:async()=>({etag:'part-etag'}),
   getCrewUploadSession:async id=>({...stored.captures[0].upload,id,status:complete?'VERIFIED':'UPLOADING'}),completeCrewUpload:async()=>{complete=true;return {};},
   getCrewFileMetadata:async id=>({id,status:'VERIFIED',checksumSha256:'a'.repeat(64),mediaType:'image/jpeg',sizeBytes:3}),
   submitFieldTaskReal:async(p,t,b,e,k)=>{calls.push('submit');assert.equal(JSON.stringify(stored.command.body),JSON.stringify(b));posted={...b};return {data:{id:start,taskId,contentHash:'server-hash'},etag:''};},
   getFieldSubmissionDetailReal:async()=>({data:{id:start,taskId,contentHash:'server-hash',parentId:posted?.parentSubmissionId??null,measurements:posted?.measurements,evidence:posted?.evidence,readiness:'INCOMPLETE'},etag:'server-hash'}),
   getFieldEvidenceReal:async()=>({fileId:stored.captures[0].upload.fileId,state:'VERIFIED',checksum:'a'.repeat(64),mediaType:'image/jpeg',sizeBytes:3})}};
 const m=load('src/api/crewFieldDraft.ts',{'./crewApi':crew,...extra});
 const draft=()=>m.newFieldDraft(ctx);
 return {m,ctx,runtime,draft,calls,stored:()=>stored,switch:()=>current='sid-B'};
}
test('T05B upload verifies hash, splits real parts and checks actual VERIFIED metadata',async()=>{const h=fieldHarness(),d=h.draft();d.captures=[{id:randomUUID(),uri:'file://real',purpose:'BEFORE',mediaType:'image/jpeg',checksum:'a'.repeat(64),size:3,capturedAt:null,coordinates:null,createKey:'create',completeKey:'complete',parts:[]}];const r=await h.m.uploadFieldCapture(d,0,h.runtime);assert.ok(r.captures[0].verified);assert.equal(r.captures[0].parts.length,2);assert.ok(h.calls.indexOf('persist')<h.calls.indexOf('create'));});
test('T05B create-session timeout durably marks capture ambiguous before HTTP and blocks local deletion',async()=>{const h=fieldHarness(),d=h.draft();d.captures=[{id:randomUUID(),uri:'file://real',purpose:'BEFORE',mediaType:'image/jpeg',checksum:'a'.repeat(64),size:3,capturedAt:null,coordinates:null,createKey:'create',completeKey:'complete',parts:[],localOnly:true}];h.runtime.api.createCrewUploadSession=async()=>{throw {code:'ERR_NETWORK'};};await assert.rejects(()=>h.m.uploadFieldCapture(d,0,h.runtime));const saved=h.stored().captures[0];assert.equal(saved.localOnly,false);assert.equal(saved.uploadAttempt.stage,'CREATE_UNKNOWN');assert.equal(saved.uploadAttempt.key,'create');});
test('T05B checksum mismatch sends no POST',async()=>{const h=fieldHarness(),d=h.draft();d.captures=[{checksum:'b'.repeat(64),size:3,uri:'file://real'}];await assert.rejects(()=>h.m.uploadFieldCapture(d,0,h.runtime));assert.ok(!h.calls.includes('create'));});
test('T05B unverified metadata never supplies a submission file',async()=>{const h=fieldHarness(),d=h.draft();d.captures=[{id:randomUUID(),uri:'file://real',purpose:'BEFORE',mediaType:'image/jpeg',checksum:'a'.repeat(64),size:3,createKey:'c',completeKey:'f',parts:[]}];h.runtime.api.getCrewFileMetadata=async()=>({status:'VERIFYING'});await assert.rejects(()=>h.m.uploadFieldCapture(d,0,h.runtime));assert.ok(!h.stored().captures[0].verified);});
test('T05B actor/session changes stop upload before any write request',async()=>{const h=fieldHarness();h.switch();await assert.rejects(()=>h.m.uploadFieldCapture(h.draft(),0,h.runtime));assert.ok(!h.calls.includes('create'));});
function measured(h){const d=h.draft();d.measurements=[{sampleId:'actual',type:'DepressionDepth',value:0,state:'KNOWN',dimension:'LENGTH',unit:'cm',instrument:'ruler',method:'manual',locationReason:'GPS unavailable'}];d.captures=[{id:randomUUID(),uri:'file://real',purpose:'BEFORE',checksum:'a'.repeat(64),mediaType:'image/jpeg',size:3,capturedAt:null,coordinates:null,upload:{fileId:randomUUID()},verified:true}];return d;}

function priorSessionRepairDraft() {
 const h=fieldHarness(), source=measured(h);
 const detail=task();
 const claim={signedFinishOriginId:randomUUID(),timeBasis:'SERVER_RECEIVED',finishId:randomUUID(),
  executionStartId:randomUUID(),firstStartId:start,finishAt:'2026-11-20T01:00:00Z',packageId:randomUUID(),
  itemId:randomUUID(),bindingId:randomUUID(),assignmentId:assignment,itemVersion:'AAAAAAAAC9E='};
 Object.assign(detail,{mode:'NORMAL',purpose:'PostRepair',repairContext:{...claim,mode:'NORMAL',status:'InProgress'}});
 Object.assign(source,{scope:JSON.stringify([actor,'old-login']),repairClaim:{...claim},
  locationProof:{kind:'GPS_CAPTURE',latitude:10.7,longitude:106.6}});
 source.captures=[{id:randomUUID(),uri:'file:///saved.jpg',purpose:'AFTER',size:3,mediaType:'image/jpeg',
  checksum:'a'.repeat(64),capturedAt:'2026-11-20T01:05:00Z',coordinates:{latitude:10.7,longitude:106.6,source:'CAPTURE'},
  vault:{id:randomUUID()},localOnly:true,postRepairCapture:true,createKey:randomUUID(),completeKey:randomUUID(),parts:[]}];
 const calls=[];
 h.runtime.read=async()=>structuredClone(source);
 h.runtime.api.getFieldInspectionTaskDetailReal=async()=>({data:detail,etag:`"${detail.version}"`});
 h.runtime.repairHistory=async()=>[];
 h.runtime.confirmSignedRepairSession=async()=>{calls.push('session');};
 h.runtime.signedRepairClaim=async()=>claim;
 h.runtime.checkUnsentRecovery=async()=>{};
 h.runtime.readSealedPhoto=async()=>new Uint8Array([1,2,3]);
 h.runtime.recoverUnsent=async (historical,next)=>{
  assert.deepEqual(structuredClone(historical),structuredClone(source));
  calls.push('append');
  h.runtime.read=async()=>next;
 };
 return {h,source,detail,calls,resume:()=>h.m.resumeUnsentFieldDraft(h.ctx,source.scope,h.runtime)};
}

test('T05B same Crew resumes an unsigned AFTER draft once, preserving its original custody',async()=>{
 const f=priorSessionRepairDraft(), original=structuredClone(f.source);
 const recovered=await f.resume();
 assert.equal(recovered.scope,f.h.ctx.scope);
 assert.equal(recovered.recoveredFrom.scope,original.scope);
 assert.deepEqual(recovered.captures,original.captures);
 assert.deepEqual(recovered.measurements,original.measurements);
 assert.deepEqual(recovered.locationProof,original.locationProof);
 assert.deepEqual(recovered.repairClaim,original.repairClaim);
 assert.deepEqual(structuredClone(f.source),original);
 assert.deepEqual(f.calls,['session','append']);
 await assert.rejects(f.resume,/field_prior_draft_ineligible/);
 assert.deepEqual(f.h.calls,[]);
});

for (const [label,change] of [
 ['other Crew',f=>{f.source.actor=randomUUID();}],
 ['other environment',f=>{f.source.environment='another-sandbox';}],
 ['revoked server assignment',f=>{f.detail.assignedToUserId=randomUUID();}],
 ['reassignment to the same Crew',f=>{f.detail.assignmentId=randomUUID();}],
 ['changed binding',f=>{f.detail.repairContext.bindingId=randomUUID();}],
 ['prepared command',f=>{f.source.command={phase:'pending'};}],
 ['signed reservation',f=>{f.h.runtime.checkUnsentRecovery=async()=>{throw Error('field_signed_capture_locked');};}],
 ['unknown upload',f=>{f.source.captures[0].uploadAttempt={stage:'CREATE_UNKNOWN'};}],
 ['unknown cancel',f=>{f.source.captures[0].cancelState='UNKNOWN';}],
 ['missing Vault bytes',f=>{f.h.runtime.readSealedPhoto=async()=>new Uint8Array();}],
 ['login change while reading media',f=>{f.h.runtime.readSealedPhoto=async()=>{f.h.switch();return new Uint8Array([1,2,3]);};}],
]) test(`T05B prior-session recovery blocks ${label}`, async()=>{
 const f=priorSessionRepairDraft();
 change(f);
 await assert.rejects(f.resume);
 assert.equal(f.calls.includes('append'),false);
 assert.deepEqual(f.h.calls,[]);
});

test('IOS FIELD failed storage PUT preserves upload identity across reopen and never submits',async()=>{
 const h=fieldHarness(),d=measured(h);
 d.captures[0]={...d.captures[0],upload:undefined,verified:false,createKey:'original-create',completeKey:'original-complete',parts:[]};
 const failure={code:'ERR_NETWORK'};
 h.runtime.api.putCrewUploadPartBytes=async()=>{throw failure;};
 await assert.rejects(()=>h.m.uploadFieldCapture(d,0,h.runtime),error=>error===failure&&error.uploadStage==='upload_put');
 assert.match(h.m.fieldErrorMessage(failure),/dịch vụ lưu ảnh/);
 const reopened=h.stored(),saved=structuredClone(reopened.captures[0]);
 assert.equal(saved.verified,false);assert.equal(saved.parts.length,0);assert.equal(saved.createKey,'original-create');
 assert.equal(saved.completeKey,'original-complete');assert.ok(saved.partCommands[1].key);
 assert.equal(h.calls.includes('submit'),false);
 const createCount=h.calls.filter(x=>x==='create').length;
 h.runtime.api.putCrewUploadPartBytes=async()=>({etag:'part-etag'});
 await h.m.uploadFieldCapture(reopened,0,h.runtime);
 const result=h.stored().captures[0];
 assert.equal(result.upload.id,saved.upload.id);assert.equal(result.partCommands[1].key,saved.partCommands[1].key);
 assert.equal(h.calls.filter(x=>x==='create').length,createCount);assert.equal(result.verified,true);
 assert.equal(h.calls.includes('submit'),false);
});

test('IOS FIELD server FAILED is retained as failed, never VERIFIED or submitted',async()=>{
 const h=fieldHarness(),d=measured(h);
 d.captures[0]={...d.captures[0],upload:{id:randomUUID(),fileId:randomUUID()},verified:false,parts:[]};
 h.runtime.api.getCrewUploadSession=async()=>({...d.captures[0].upload,status:'FAILED'});
 await assert.rejects(()=>h.m.uploadFieldCapture(d,0,h.runtime),/field_upload_failed/);
 assert.equal(h.stored().captures[0].upload.status,'FAILED');
 assert.equal(h.stored().captures[0].verified,false);assert.equal(h.calls.includes('submit'),false);
});
test('T05B initial submission uses real first-start and GET096 before confirmation',async()=>{const h=fieldHarness(),d=measured(h);const r=await h.m.submitFieldDraft(d,h.runtime);assert.equal(r.command.phase,'confirmed');assert.equal(r.command.body.startOriginId,start);assert.equal(r.command.body.parentSubmissionId,null);assert.equal(r.command.body.measurements[0].value,0);});
test('T05B supplement retains latest server lineage',async()=>{const h=fieldHarness(),d=measured(h),parent=randomUUID();h.runtime.api.getFieldInspectionTaskDetailReal=async()=>({data:{...task(),status:'SupplementRequired',latestSubmissionId:parent},etag:'"AAAAAAAAB9E="'});const read=h.runtime.api.getFieldSubmissionDetailReal;h.runtime.api.getFieldSubmissionDetailReal=async(p,t,id)=>id===parent?{data:{id:parent,taskId,evidence:[]}}:read();const r=await h.m.submitFieldDraft(d,h.runtime);assert.equal(r.command.body.parentSubmissionId,parent);});
test('T05B timeout preserves immutable payload/key across restart and explicit replay',async()=>{const h=fieldHarness(),d=measured(h);let first;const submit=h.runtime.api.submitFieldTaskReal;h.runtime.api.submitFieldTaskReal=async(...args)=>{first=args;throw Error('timeout');};await assert.rejects(()=>h.m.submitFieldDraft(d,h.runtime));const saved=h.stored();assert.equal(saved.command.phase,'pending');saved.measurements[0].value=100;h.runtime.api.submitFieldTaskReal=async(...args)=>{assert.equal(JSON.stringify(args),JSON.stringify(first));return submit(...args);};const r=await h.m.submitFieldDraft(saved,h.runtime,true);assert.equal(r.command.body.measurements[0].value,0);assert.equal(r.command.phase,'confirmed');});
test('T05B failed GET readback keeps acknowledged command, never success',async()=>{const h=fieldHarness();h.runtime.api.getFieldSubmissionDetailReal=async()=>{throw Error('offline');};await assert.rejects(()=>h.m.submitFieldDraft(measured(h),h.runtime));assert.equal(h.stored().command.phase,'acknowledged');});
for(const [name,port] of [
 ['services off',{getForegroundPermissionsAsync:async()=>({status:'granted'}),getCurrentPositionAsync:async()=>{throw Error('services off');}}],
 ['permission exception',{getForegroundPermissionsAsync:async()=>{throw Error('native');}}]
])test('T05B GPS '+name+' returns null',async()=>{let values=[];camera().watchCaptureLocation(v=>values.push(v),port);await new Promise(r=>setTimeout(r,10));assert.deepEqual(values,[null]);});
test('T05B GPS unmount during acquisition suppresses late coordinates',async()=>{let resolve,values=[];const stop=camera().watchCaptureLocation(v=>values.push(v),{getForegroundPermissionsAsync:async()=>({status:'granted'}),getCurrentPositionAsync:()=>new Promise(r=>resolve=r)});await new Promise(r=>setTimeout(r,1));stop();resolve({coords:{latitude:10,longitude:106,accuracy:3}});await new Promise(r=>setTimeout(r,1));assert.deepEqual(values,[]);});
test('T05B part URL intent is durable and stable across timeout/restart',async()=>{const h=fieldHarness(),d=measured(h);d.captures[0]={...d.captures[0],upload:undefined,verified:false,createKey:'create',completeKey:'complete',parts:[]};let first;h.runtime.api.requestCrewUploadPartUrls=async(id,parts,key)=>{assert.equal(h.stored().captures[0].partCommands[1].key,key);first={id,parts,key};throw Error('timeout');};await assert.rejects(()=>h.m.uploadFieldCapture(d,0,h.runtime));let calls=0;h.runtime.api.requestCrewUploadPartUrls=async(id,parts,key)=>{if(calls++===0)assert.equal(JSON.stringify({id,parts,key}),JSON.stringify(first));return {parts:parts.map(partNumber=>({partNumber,url:'signed-private'}))};};await h.m.uploadFieldCapture(h.stored(),0,h.runtime);});

function renewalFixture(){const h=fieldHarness(),d=measured(h);d.captures[0]={...d.captures[0],verified:false,upload:{id:randomUUID(),fileId:randomUUID(),partSizeBytes:2,expiresAt:'2099-01-01T00:00:00Z'},createKey:'create',completeKey:'complete',parts:[{partNumber:1,etag:'confirmed'}],partCommands:{2:{key:'old-issuance',partNumbers:[2],expiresAt:'2020-01-01T00:00:00Z'}}};return {h,d};}
test('T05B part URL wrapper validates BE expiry and exact part set',async()=>{
 let data;const a=load('src/api/crewApi.ts',{'./client':{apiClient:{post:async()=>({data})}}});
 for(const parts of [[],[{partNumber:1,url:'https://storage.test/p',expiresAt:'bad'}],[{partNumber:2,url:'https://storage.test/p',expiresAt:'2098-01-01T00:00:00Z'}]]){data={parts};await assert.rejects(a.requestCrewUploadPartUrls('upload',[1],'key'),/invalid/);}
 data={parts:[{partNumber:1,url:'https://storage.test/p',expiresAt:'2098-01-01T00:00:00Z'}]};assert.equal((await a.requestCrewUploadPartUrls('upload',[1],'key')).parts[0].expiresAt,data.parts[0].expiresAt);
});
test('T05B upload reports real stages without persisting progress or capabilities',async()=>{
 const h=fieldHarness(),d=measured(h);d.captures[0]={...d.captures[0],upload:undefined,verified:false,createKey:'create',completeKey:'complete',parts:[]};const stages=[];
 await h.m.uploadFieldCapture(d,0,h.runtime,undefined,s=>stages.push(s));assert.deepEqual([...new Set(stages)],['upload_urls','upload_put','upload_complete','upload_verify']);assert.equal(JSON.stringify(h.stored()).includes('upload_urls'),false);
});
test('G05C submission feedback starts after real upload verification and before the submission request',async()=>{
 const h=fieldHarness(),d=measured(h),stages=[];
 d.captures[0]={...d.captures[0],upload:undefined,verified:false,createKey:'create',completeKey:'complete',parts:[]};
 const submit=h.runtime.api.submitFieldTaskReal;
 h.runtime.api.submitFieldTaskReal=async(...args)=>{assert.equal(stages.at(-1),'closeout');return submit(...args);};
 await h.m.uploadAndSubmitFieldDraft(d,h.runtime,undefined,s=>stages.push(s),()=>{
  assert.equal(h.stored().captures[0].verified,true);assert.ok(!h.calls.includes('submit'));stages.push('closeout');
 });
 assert.ok(stages.indexOf('upload_verify')<stages.indexOf('closeout'));assert.ok(h.calls.includes('submit'));
 assert.equal(JSON.stringify(h.stored()).includes('closeout'),false);
});
const expiredPartReceipt=(uploadId,partNumbers,patch={})=>({response:{status:409,data:{code:'upload_part_urls_expired',uploadId,partNumbers,expiresAt:'2020-01-01T00:00:00.0000001+00:00',serverTime:'2020-01-01T00:00:00.0000002+00:00',renewalAllowed:true,sessionStatus:'UPLOADING',reason:'receipt_expired',...patch}}});
test('T05B exact legacy issuance renews once, persists before POST and retains part/create/complete identities',async()=>{
 const {h,d}=renewalFixture(),keys=[];delete d.captures[0].partCommands[2].expiresAt;await h.runtime.write(d);
 h.runtime.api.requestCrewUploadPartUrls=async(id,parts,key)=>{keys.push(key);assert.equal(h.stored().captures[0].partCommands[2].key,key);if(keys.length===1)throw expiredPartReceipt(id,parts);return {parts:[{partNumber:2,url:'signed-private',expiresAt:'2098-01-01T00:00:00Z'}]};};
 await h.m.uploadFieldCapture(d,0,h.runtime);const c=h.stored().captures[0];assert.equal(keys.length,2);assert.equal(keys[0],'old-issuance');assert.notEqual(keys[1],keys[0]);assert.equal(c.parts[0].etag,'confirmed');assert.equal(c.createKey,'create');assert.equal(c.completeKey,'complete');assert.equal(c.retiredPartCommands[0].key,'old-issuance');assert.equal(c.verified,true);assert.equal(JSON.stringify(c).includes('signed-private'),false);
});
for(const fault of ['unknown-expiry','live-issuance','other-code','expired-session','wrong-file','auth','timeout','twice','wrong-upload','wrong-parts','not-allowed','bad-time','submillisecond-future','bad-date','terminal','wrong-reason','fingerprint','multipart','503'])test('T05B renewal fails closed and bounded: '+fault,async()=>{
 const {h,d}=renewalFixture();let calls=0;
 if(fault==='unknown-expiry')delete d.captures[0].partCommands[2].expiresAt;
 if(fault==='live-issuance')d.captures[0].partCommands[2].expiresAt='2098-01-01T00:00:00Z';
 if(fault==='expired-session')d.captures[0].upload.expiresAt='2020-01-01T00:00:00Z';
 await h.runtime.write(d);const read=h.runtime.api.getCrewUploadSession;h.runtime.api.getCrewUploadSession=async id=>({...await read(id),...(fault==='wrong-file'?{fileId:randomUUID()}:{})});
 h.runtime.api.requestCrewUploadPartUrls=async(id,parts)=>{calls++;
  const patches={'wrong-upload':{uploadId:randomUUID()},'wrong-parts':{partNumbers:[1]},'not-allowed':{renewalAllowed:false},'bad-time':{serverTime:'2020'},'submillisecond-future':{serverTime:'2020-01-01T00:00:00.0000000Z'},'bad-date':{expiresAt:'2019-02-30T00:00:00Z'},terminal:{sessionStatus:'VERIFYING'},'wrong-reason':{reason:'session_expired'},fingerprint:{code:'idempotency_key_reused'},multipart:{code:'upload_part_urls_multipart_conflict'}};
  if(fault==='timeout')throw Error('timeout');
  if(fault==='unknown-expiry'||fault==='other-code'||fault==='auth'||fault==='503')throw {response:{status:fault==='auth'?403:fault==='503'?503:409,data:{code:fault==='other-code'?'concurrency_conflict':'duplicate_request'}}};
  throw expiredPartReceipt(id,parts,patches[fault]);
 };
 await assert.rejects(()=>h.m.uploadFieldCapture(d,0,h.runtime));const c=h.stored().captures[0];assert.ok(c.parts.some(p=>p.etag==='confirmed'));assert.equal(c.createKey,'create');assert.equal(c.completeKey,'complete');assert.ok(calls<=(fault==='twice'?2:1));if(fault!=='twice')assert.equal(c.partCommands[2].key,'old-issuance');
});
test('T05B a lost renewal response replays the persisted key and body after reopening',async()=>{
 const {h,d}=renewalFixture(),calls=[];delete d.captures[0].partCommands[2].expiresAt;await h.runtime.write(d);
 h.runtime.api.requestCrewUploadPartUrls=async(id,parts,key)=>{calls.push({id,parts,key});if(calls.length===1)throw expiredPartReceipt(id,parts);if(calls.length===2)throw Error('lost renewal response');return {parts:[{partNumber:2,url:'signed',expiresAt:'2098-01-01T00:00:00Z'}]};};
 await assert.rejects(()=>h.m.uploadFieldCapture(d,0,h.runtime),/lost renewal response/);
 await h.m.uploadFieldCapture(h.stored(),0,h.runtime);
 assert.deepEqual(JSON.parse(JSON.stringify(calls[1])),JSON.parse(JSON.stringify(calls[2])));assert.notEqual(calls[0].key,calls[1].key);
 assert.equal(h.stored().captures[0].parts[0].etag,'confirmed');
});
for(const status of [401,403,412])test('T05B submission '+status+' retains exact command with conservative outcome classification',async()=>{const h=fieldHarness();h.runtime.api.submitFieldTaskReal=async()=>{throw {response:{status}};};await assert.rejects(()=>h.m.submitFieldDraft(measured(h),h.runtime));assert.equal(h.stored().command.phase,status===403?'rejected':'pending');assert.ok(h.stored().command.key);});
test('T05B ambiguous 409 retains pending command and blocks new payload',async()=>{const h=fieldHarness();h.runtime.api.submitFieldTaskReal=async()=>{throw {response:{status:409}};};await assert.rejects(()=>h.m.submitFieldDraft(measured(h),h.runtime));assert.equal(h.stored().command.phase,'pending');await assert.rejects(()=>h.m.submitFieldDraft(h.stored(),h.runtime));});
test('T05B session switch after POST cannot confirm or read with another actor',async()=>{const h=fieldHarness();let reads=0;h.runtime.api.submitFieldTaskReal=async()=>{h.switch();return {data:{id:start,taskId}};};h.runtime.api.getFieldSubmissionDetailReal=async()=>{reads++;};await assert.rejects(()=>h.m.submitFieldDraft(measured(h),h.runtime));assert.equal(reads,0);assert.equal(h.stored().command.phase,'pending');});
test('T05B previous session draft never becomes current session data',async()=>{const h=fieldHarness();await h.runtime.write({...measured(h),scope:'old'});await assert.rejects(()=>h.m.loadFieldDraft(h.ctx,h.runtime),/previous_session/);});
test('T05B mismatched GET readback cannot confirm submission',async()=>{const h=fieldHarness();h.runtime.api.getFieldSubmissionDetailReal=async()=>({data:{id:randomUUID(),taskId,contentHash:'server'}});await assert.rejects(()=>h.m.submitFieldDraft(measured(h),h.runtime));assert.equal(h.stored().command.phase,'acknowledged');});
test('T05B corrupt persisted JSON fails closed instead of becoming a new draft',()=>{const h=fieldHarness();for(const value of ['{','null','{}'])assert.throws(()=>h.m.decodeFieldDraft(value),/field_draft_invalid/);assert.equal(h.m.decodeFieldDraft(JSON.stringify(measured(h))).scope,'sid-A');});
const currentDetail = Symbol('current task has finished its journal read');
function ui(file,expose,states,extra={},canGoBack=true,routeParams={mode:'AFTER'},detail=task()){
 const pushed=[],dismissed=[],replaced=[],backs=[],scope=JSON.stringify([actor,'sid']);let slot=0;
 const screenTask={...detail,detail,etag:'"AAAAAAAAB9E="',task_mode:'MEASURE_ONLY',coordinates:null,wo_code:null,defect_type_code:null};
 const stateValues=states.map(value=>value===currentDetail?screenTask:value);
 const React={createElement:(type,props,...children)=>({type,props:{...props,children}}),useState:initial=>[slot<stateValues.length?stateValues[slot++]:typeof initial==='function'?initial():initial,()=>{}],useRef:v=>({current:v}),useEffect:()=>{},useCallback:f=>f,useMemo:f=>f()};
 const module={exports:{}},crew=api();
 const loader=require('./helpers/roadfe-screen.cjs').harness();
 extra={'../../src/utils/display-code':loader.load('src/utils/display-code.ts'),
  '../../src/utils/crew-chainage':loader.load('src/utils/crew-chainage.ts'),
  '../../src/utils/crew-task-location':loader.load('src/utils/crew-task-location.ts'),
  '../../src/api/crewFieldDiscovery':loader.load('src/api/crewFieldDiscovery.ts'),
  '../../src/api/crewLateClaim':loader.load('src/api/crewLateClaim.ts'),...extra};
 const deps={'react':{...React,default:React},'react-native':{StyleSheet:{create:x=>x},Platform:{select:o=>o.default??{}}},'expo-status-bar':{StatusBar:'StatusBar'},'expo-router':{useRouter:()=>({push:v=>pushed.push(v),dismissTo:v=>dismissed.push(v),replace:v=>replaced.push(v),back:()=>backs.push(true),canGoBack:()=>canGoBack}),useFocusEffect:()=>{},useIsFocused:()=>true,useLocalSearchParams:()=>routeParams},'expo-crypto':{randomUUID},'./tasks':{...require('./helpers/crew-ui-labels.cjs'),useCrewIdentity:()=>({user:{id:actor},scope}),TASK_MODE_CHIP:{MEASURE_ONLY:{label:'Đo kiểm',variant:'neutral'}}},'../../src/api/crewFieldDraft':{currentFieldContext:()=>({actor,scope,environment:'test',projectId:project,taskId})},'../../src/api/crewApi':{...crew,getFieldInspectionTaskDetailReal:async()=>({data:task(),etag:'"AAAAAAAAB9E="'}),getFieldTaskStartOriginReal:async()=>({id:start,taskId})},'../../src/store/auth':{useAuthStore:{getState:()=>({user:{id:actor,role_code:'REPAIR_CREW'},token:'token',status:'AUTHENTICATED'})}},'../../src/api/authApi':{passwordSessionIdentity:()=>scope},'../../src/design-tokens':require('./helpers/design-tokens.cjs'),
  '../../src/hooks/useCrewFieldTaskRecovery':{useCrewFieldTaskRecovery:()=>({items:[],failed:false})},
  '../../src/api/crewFieldTaskRecovery':loader.load('src/api/crewFieldTaskRecovery.ts'),...extra};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8')+'\nexport { '+expose+' };',{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{module,exports:module.exports,require:n=>deps[n]??new Proxy({},{get:(_,p)=>String(p)})});
 const rendered=module.exports[expose]({task:screenTask});
 const nodes=[];function visit(x){if(Array.isArray(x))return x.forEach(visit);if(x&&typeof x==='object'){nodes.push(x);visit(x.props?.children);}}visit(rendered);
 return {nodes,pushed,dismissed,replaced,backs};
}
test('T05B detail actual FIELD handler reads first-start and navigates with true task/project despite missing GPS/WO',async()=>{const h=ui('app/(crew)/wo-detail.tsx','CrewFieldActions',[null,null,currentDetail]);const b=h.nodes.find(n=>n.props.title==='Tác nghiệp hiện trường');assert.equal(b.props.disabled,false);b.props.onPress();await new Promise(r=>setTimeout(r,10));assert.equal(h.pushed[0].pathname,'/(crew)/field-review');assert.equal(h.pushed[0].params.projectId,project);assert.equal(h.pushed[0].params.id,taskId);});
test('T05B detail FIELD entry stays locked for missing first-start',()=>{const t={...task(),firstStartOriginId:null};const h=ui('app/(crew)/wo-detail.tsx','CrewFieldActions',[null,null,currentDetail],{},true,{},t);assert.equal(h.nodes.some(n=>n.props.title==='Tác nghiệp hiện trường'),false);assert.equal(h.pushed.length,0);});
test('T05B AFTER capture confirmation dismisses to FIELD review instead of pushing duplicate',()=>{const h=ui('app/(crew)/viewfinder.tsx','CrewViewfinderScreenContent',['after',false,'back',null,{captures:[]},false,'',true]);h.nodes.find(n=>n.props.title==='Quay về hồ sơ hiện trường').props.onPress();assert.equal(h.dismissed[0].pathname,'/(crew)/field-review');assert.equal(h.dismissed[0].params.projectId,project);assert.equal(h.pushed.length,0);});
test('T05B supplement camera confirmation preserves FIELD mode and returns to correction on Back',()=>{
 const h=ui('app/(crew)/viewfinder.tsx','CrewViewfinderScreenContent',['after',false,'back',null,{captures:[]},false,'',true],{},true,{mode:'AFTER',supplement:'1'});
 h.nodes.find(n=>n.props.title==='Quay về hồ sơ hiện trường').props.onPress();
 assert.equal(h.dismissed[0].params.supplement,'1');
 const {StackRouter,StackActions}=require('../node_modules/expo-router/build/react-navigation/routers/StackRouter.js');
 const router=StackRouter({});const opts={routeGetIdList:{'field-review':crewFieldId()}};
 let s={stale:false,type:'stack',key:'crew-stack',index:2,routeNames:['repair-correction','field-review','viewfinder'],routeKeySeq:10,routes:[{name:'repair-correction',key:'correction',params:{id:taskId,projectId:project}},{name:'field-review',key:'field-supplement',params:{id:taskId,projectId:project,supplement:'1'}},{name:'viewfinder',key:'camera',params:{id:taskId,projectId:project,supplement:'1'}}]};
 s=router.getStateForAction(s,StackActions.popTo('field-review',h.dismissed[0].params),opts).state;
 assert.deepEqual(s.routes.map(r=>r.name),['repair-correction','field-review']);assert.equal(s.routes[1].params.supplement,'1');
 s=router.getStateForAction(s,StackActions.pop(),opts).state;assert.equal(s.routes[s.index].name,'repair-correction');
});
test('T05B direct supplement camera fallback keeps mode for X and draft recovery',()=>{
 for(const label of ['Đóng máy ảnh','Quay lại hồ sơ để tải lại nháp']){
  const h=ui('app/(crew)/viewfinder.tsx','CrewViewfinderScreenContent',['after',false,'back',null,{captures:[]},false,'',false],{},false,{mode:'AFTER',supplement:'1'});
  const node=h.nodes.find(n=>n.props.accessibilityLabel===label||n.props.title===label);node.props.onPress();
  assert.equal(h.dismissed[0].params.supplement,'1');assert.equal(h.dismissed[0].params.id,taskId);
 }
});
test('T05B camera X backs to its FIELD or Detail predecessor, with a FIELD fallback if history is absent',()=>{for(const predecessor of ['FIELD','Detail']){const h=ui('app/(crew)/viewfinder.tsx','CrewViewfinderScreenContent',['after',false,'back',null,{captures:[]},false,'',true]);h.nodes.find(n=>n.props.accessibilityLabel==='Đóng máy ảnh').props.onPress();assert.equal(h.backs.length,1,predecessor);assert.equal(h.dismissed.length,0);}const direct=ui('app/(crew)/viewfinder.tsx','CrewViewfinderScreenContent',['after',false,'back',null,{captures:[]},false,'',true],{},false);direct.nodes.find(n=>n.props.accessibilityLabel==='Đóng máy ảnh').props.onPress();assert.equal(direct.dismissed[0].pathname,'/(crew)/field-review');assert.equal(direct.dismissed[0].params.id,taskId);});
test('T05B camera loading return uses stack dismissal, never replaces an existing FIELD',()=>{const h=ui('app/(crew)/viewfinder.tsx','CrewViewfinderScreenContent',['after',false,'back',null,{captures:[]},false,'',false]);h.nodes.find(n=>n.props.title==='Quay lại hồ sơ để tải lại nháp').props.onPress();assert.equal(h.dismissed[0].pathname,'/(crew)/field-review');assert.equal(h.replaced.length,0);});
test('T05B SDK stack returns Detail after FIELD → Camera → FIELD and isolates task identities across repeated captures',()=>{const {StackRouter,StackActions}=require('../node_modules/expo-router/build/react-navigation/routers/StackRouter.js');const id=crewFieldId();const router=StackRouter({});const opts={routeGetIdList:{'field-review':id}};const detail={name:'wo-detail',key:'detail',params:{id:taskId,projectId:project}};let s={stale:false,type:'stack',key:'crew-stack',index:2,routeNames:['wo-detail','field-review','viewfinder'],routeKeySeq:10,routes:[detail,{name:'field-review',key:'field-a',params:{id:taskId,projectId:project}},{name:'viewfinder',key:'camera-a',params:{id:taskId,projectId:project}}]};for(let n=0;n<2;n++){s=router.getStateForAction(s,StackActions.popTo('field-review',{id:taskId,projectId:project}),opts).state;assert.deepEqual(s.routes.map(r=>r.name),['wo-detail','field-review']);if(n===0){s=router.getStateForAction(s,StackActions.push('viewfinder',{id:taskId,projectId:project}),opts).state;}}s=router.getStateForAction(s,StackActions.pop(),opts).state;assert.deepEqual(s.routes.map(r=>r.name),['wo-detail']);const other='other-task';s={...s,index:3,routes:[detail,{name:'field-review',key:'field-a',params:{id:taskId,projectId:project}},{name:'wo-detail',key:'detail-b',params:{id:other,projectId:project}},{name:'viewfinder',key:'camera-b',params:{id:other,projectId:project}}]};s=router.getStateForAction(s,StackActions.popTo('field-review',{id:other,projectId:project}),opts).state;assert.equal(s.routes[3].params.id,other);assert.equal(s.routes[2].name,'wo-detail');assert.equal(s.routes[1].params.id,taskId);});
function crewFieldId(){const source=fs.readFileSync('app/(crew)/_layout.tsx','utf8');const Screen=()=>null,Stack=()=>null;Stack.Screen=Screen;const React={createElement:(type,props,...children)=>({type,props:{...props,children}})};const module={exports:{}};const deps={'react':{...React,default:React},'expo-router':{Stack,usePathname:()=>'/field-review'},'react-native':{StyleSheet:{create:x=>x},View:()=>null},'react-native-safe-area-context':{SafeAreaView:()=>null},'expo-status-bar':{StatusBar:()=>null},'../../src/hooks/useFastTrackP1AutoSync':{useFastTrackP1AutoSync:()=>{}},'../../src/components/BottomNav':{BottomNav:()=>null},'../../src/components/SafeAreaScreen':{ProviderInsetScreens:()=>null},'../../src/constants/routes':{CREW_SYNC:'/(crew)/sync',CREW_SYNC_DETAILS:'/(crew)/sync-details'},'../../src/design-tokens':load('src/design-tokens.ts')};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{module,exports:module.exports,React,require:name=>deps[name]});const tree=module.exports.default();const nodes=[];function visit(node){if(!node||typeof node!=='object')return;nodes.push(node);for(const child of node.props?.children??[])visit(child);}visit(tree);const config=nodes.find(node=>node.type===Screen&&node.props.name==='field-review');assert.ok(config);
 assert.equal(config.props.getId,undefined,'layout must stop using deprecated getId');
 assert.equal(typeof config.props.dangerouslySingular,'function');
 // Execute the installed adapter unchanged; expose its private sorter only in this VM.
 const adapter={exports:{}},warnings=[];
 vm.runInNewContext(fs.readFileSync('node_modules/expo-router/build/useScreens.js','utf8')+'\nmodule.exports.testSortedChildren=getSortedChildren;',{
  module:adapter,exports:adapter.exports,
  // All children are explicitly ordered, so the filesystem remainder is empty.
  require:n=>n==='./Route'?{sortRoutesWithInitial:()=>undefined}:{},console:{warn:m=>warnings.push(m)}
 });
 const [screen]=adapter.exports.testSortedChildren([{route:'field-review'}],[config.props]);
 assert.equal(warnings.length,0,'installed adapter must emit no deprecation warning');
 return screen.props.getId;
}
function crewRouter(){
 const {createRequire}=require('node:module');
 const filename=require.resolve('../node_modules/expo-router/build/layouts/stack-router.js');
 const localRequire=createRequire(filename),module={exports:{}};
 // Native UI exports are not used by the action override under test.
 vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module,exports:module.exports,require:n=>n==='../react-navigation/native'?{extendRouter:()=>null}:localRequire(n)});
 const {StackRouter,StackActions}=require('../node_modules/expo-router/build/react-navigation/routers/StackRouter.js');
 return {router:module.exports.stackRouterOverride(StackRouter({})),actions:StackActions,opts:{routeGetIdList:{'field-review':crewFieldId()}}};
}
function crewStack(predecessor='wo-detail'){
 return {stale:false,type:'stack',key:'crew-stack',index:0,routeNames:['wo-detail','repair-correction','field-review','viewfinder'],routeKeySeq:10,routes:[{name:predecessor,key:'predecessor',params:{id:taskId,projectId:project}}]};
}
test('T05B installed singular adapter preserves project/task/mode and missing-param semantics',()=>{
 const id=crewFieldId(),normal={projectId:project,id:taskId};
 assert.equal(id({params:normal}),`${project}:${taskId}:normal`);
 for(const params of [{...normal,id:'other-task'},{...normal,projectId:'other-project'},{...normal,supplement:'1'}])assert.notEqual(id({params}),id({params:normal}));
 for(const supplement of [undefined,'0','true',1])assert.equal(id({params:{...normal,supplement}}),id({params:normal}));
 for(const params of [undefined,{}, {projectId:project},{id:taskId}])assert.equal(id({params}),undefined);
});
test('T05B installed Expo router reuses normal identity for PUSH/NAVIGATE and isolates project/task/mode',()=>{
 const {router,actions,opts}=crewRouter();let state=crewStack();
 const act=a=>{const result=router.getStateForAction(state,a,opts);assert.ok(result.state);state=result.state;};
 const normal={id:taskId,projectId:project};
 act(actions.push('field-review',normal));const key=state.routes[state.index].key;
 act(actions.push('field-review',normal));
 act({type:'NAVIGATE',payload:{name:'field-review',params:normal}});
 assert.equal(state.routes.length,2);assert.equal(state.routes[state.index].key,key);
 for(const params of [{...normal,id:'other-task'},{...normal,projectId:'other-project'},{...normal,supplement:'1'}])act(actions.push('field-review',params));
 assert.equal(state.routes.length,5);assert.equal(new Set(state.routes.map(r=>r.key)).size,5);
});
test('T05B installed Expo router repeated camera dismissTo preserves normal/supplement and Back predecessor',()=>{
 for(const supplement of [undefined,'1']){
  const {router,actions,opts}=crewRouter();let state=crewStack(supplement?'repair-correction':'wo-detail');
  const params={id:taskId,projectId:project,...(supplement?{supplement}:{})};
  const act=a=>{state=router.getStateForAction(state,a,opts).state;assert.ok(state);};
  act(actions.push('field-review',params));const fieldKey=state.routes[state.index].key;
  for(let n=0;n<4;n++){
   act(actions.push('viewfinder',params));
   const h=ui('app/(crew)/viewfinder.tsx','CrewViewfinderScreenContent',['after',false,'back',null,{captures:[]},false,'',true],{},true,{mode:'AFTER',...params});
   h.nodes.find(node=>node.props.title==='Quay về hồ sơ hiện trường').props.onPress();
   act(actions.popTo('field-review',h.dismissed[0].params));
   assert.equal(state.routes.length,2);assert.equal(state.routes[state.index].key,fieldKey);
   assert.equal(state.routes[state.index].params.supplement,supplement);
  }
  act(actions.pop());assert.equal(state.routes.length,1);assert.equal(state.routes[0].name,supplement?'repair-correction':'wo-detail');
 }
});
test('T05B complete FIELD link resolves params with the same configured identity',()=>{
 const {getStateFromPath}=require('../node_modules/expo-router/build/fork/getStateFromPath.js');
 const {router,opts}=crewRouter(),params={id:taskId,projectId:project,supplement:'1'};
 // Use the grouped linking config; OS URL dispatch and native mount still need device acceptance.
 const linked=getStateFromPath(`/field-review?id=${taskId}&projectId=${project}&supplement=1`,{screens:{'(crew)':{path:'',screens:{'field-review':'field-review'}}}});
 assert.equal(linked.routes[0].name,'(crew)');
 const route=linked.routes[0].state.routes[0];
 assert.equal(route.name,'field-review');assert.deepEqual(route.params,params);
 const state=router.getStateForAction(crewStack(),{type:'NAVIGATE',payload:route},opts).state;
 assert.equal(opts.routeGetIdList['field-review']({params:state.routes[state.index].params}),`${project}:${taskId}:supplement`);
});

test('T05B ambiguous legacy part URL conflict retains old intent without changing file/complete command',async()=>{const h=fieldHarness(),d=measured(h);d.captures[0]={...d.captures[0],upload:undefined,verified:false,createKey:'create',completeKey:'complete',parts:[]};let old;h.runtime.api.requestCrewUploadPartUrls=async(_,ns,key)=>{old=key;throw {response:{status:409}};};await assert.rejects(()=>h.m.uploadFieldCapture(d,0,h.runtime));const c=h.stored().captures[0];assert.equal(c.retiredPartCommands,undefined);assert.equal(c.partCommands[1].key,old);assert.equal(c.completeKey,'complete');assert.equal(c.createKey,'create');});


test('FIELD byte progress is transient and bounded to whole file',async()=>{
 const h=fieldHarness(),d=measured(h);d.captures[0]={...d.captures[0],upload:undefined,verified:false,createKey:'create',completeKey:'complete',parts:[]};
 const seen=[];
 h.runtime.api.putCrewUploadPartBytes=async(url,bytes,type,signal,onProgress)=>{assert.equal(typeof onProgress,'function');onProgress(bytes.length/2);onProgress(bytes.length);return {etag:'etag'};};
 await h.m.uploadFieldCapture(d,0,h.runtime,(updated,percent)=>{if(percent!==undefined)seen.push(percent);});
 assert.ok(seen.some(x=>x>0&&x<66));assert.ok(seen.includes(100));
 assert.equal(JSON.stringify(h.stored()).includes('transferPercent'),false);
});

test('FIELD suppresses late transport progress after session switch and preserves upload identity',async()=>{
 const h=fieldHarness(),d=measured(h);d.captures[0]={...d.captures[0],upload:undefined,verified:false,createKey:'create',completeKey:'complete',parts:[]};
 const seen=[];
 h.runtime.api.putCrewUploadPartBytes=async(url,bytes,type,signal,onProgress)=>{onProgress(1);h.switch();onProgress(bytes.length);return {etag:'etag'};};
 await assert.rejects(()=>h.m.uploadFieldCapture(d,0,h.runtime,(updated,percent)=>{if(percent!==undefined)seen.push(percent);}));
 assert.deepEqual(seen,[33]);
 const saved=h.stored().captures[0];assert.equal(saved.createKey,'create');assert.equal(saved.completeKey,'complete');
 assert.equal(saved.parts.length,0);assert.equal(saved.verified,false);assert.equal(h.calls.includes('submit'),false);
});

test('admission uses the shipped multipart uploader and resumes an interrupted part without normal create',async()=>{
 const admissionModule={},h=fieldHarness({'./crewOfflineAdmission':admissionModule}),d=measured(h),c=d.captures[0];
 Object.assign(c,{upload:undefined,verified:false,localOnly:true,createKey:randomUUID(),completeKey:randomUUID(),parts:[]});
 const i={...h.ctx,role:'REPAIR_CREW'},origin=randomUUID(),registration=randomUUID(),source=randomUUID(),server=randomUUID();
 const op={originId:origin,kind:'FIELD_SUBMISSION',taskId,assignmentId:assignment,snapshotId:randomUUID(),originalActorId:actor,fieldSubmission:{evidence:[{captureOriginId:c.id,fileId:null,purpose:c.purpose,mediaType:c.mediaType,checksumSha256:c.checksum,sizeBytes:c.size}]}};
 const batch={id:randomUUID(),identity:i,projectId:project,phase:'RECEIVED',proof:{kind:'signed-field-batch',sourceBatchId:source,registrationId:registration},body:JSON.stringify({batchId:source,sourceDeviceRegistrationId:registration,operations:[op]}),receipt:{batchId:server}};
 const a={id:randomUUID(),projectId:project,batchId:server,sourceBatchId:source,sourceDeviceRegistrationId:registration,originId:origin,taskId,assignmentId:assignment,snapshotId:op.snapshotId,originalActorId:actor,currentImporterId:actor,grantId:null,status:'WAITING_UPLOAD',captures:[{captureOriginId:c.id,fileId:null,uploadId:null,purpose:c.purpose,mediaType:c.mediaType,checksumSha256:c.checksum,declaredSizeBytes:c.size,sizeBytes:null}]};
 const receipt={originId:origin,kind:op.kind,state:'PENDING_DEPENDENCY',code:'evidence_upload_required',durableAcknowledgment:false,admission:a};
 c.offlineUpload={batchIntentId:batch.id,originId:origin,admissionId:a.id,createIntentId:randomUUID()};
 let intent,creates=0,complete=false,fail=true;const upload={id:randomUUID(),fileId:randomUUID(),status:'UPLOADING',partSizeBytes:2,version:'AAAAAAAAB9E='};
 const journal={list:async()=>[batch],prepare:async r=>intent??=(r),transition:async(r,phase)=>({...r,phase})};
 Object.assign(admissionModule,load('src/api/crewOfflineAdmission.ts',{'./crewOfflineJournal':{openOfflineJournal:async()=>journal},'./crewSafetyWorkflow':{crewReadGuard:()=>h.m.assertFieldContext(d,h.runtime)},'../offline/upload-queue':{currentQueueIdentity:()=>i},'./crewFieldDraft':h.m,'../utils/uuid':{uuidv4:randomUUID},'./crewOfflineWorkflow':{readOfflineResource:async()=>receipt,dispatchOfflineIntent:async r=>{creates++;assert.equal(r.body,intent.body);assert.equal(r.key,c.createKey);a.captures[0].uploadId=upload.id;a.captures[0].fileId=upload.fileId;return {...r,phase:'RECEIVED',receipt:upload};}}}));
 h.runtime.api.createCrewUploadSession=async()=>{assert.fail('normal create forbidden');};
 h.runtime.api.getCrewUploadSession=async()=>({...upload,status:complete?'VERIFIED':'UPLOADING'});
 h.runtime.api.completeCrewUpload=async(id,parts,hash,version,key)=>{assert.equal(id,upload.id);assert.equal(parts.length,2);assert.equal(hash,c.checksum);assert.equal(version,upload.version);assert.equal(key,c.completeKey);complete=true;};
 h.runtime.api.putCrewUploadPartBytes=async()=>{if(fail){fail=false;throw Error('lost part');}return {etag:'real-part-etag'};};
 const signed=batch.body;await assert.rejects(h.m.uploadFieldCapture(d,0,h.runtime),/lost part/);
 const reopened=h.stored();assert.equal(reopened.captures[0].upload.id,upload.id);assert.equal(creates,1);
 const readMetadata=h.runtime.api.getCrewFileMetadata;
 h.runtime.api.getCrewFileMetadata=async()=>{throw Error('lost metadata response');};
 await assert.rejects(h.m.uploadFieldCapture(reopened,0,h.runtime),/lost metadata response/);
 const interrupted=h.stored();
 assert.equal(interrupted.captures[0].upload.status,'UPLOADING','do not checkpoint VERIFIED without file facts');
 assert.equal(interrupted.captures[0].verified,false);
 // Simulate an old journal after a restart: session was persisted separately.
 const legacy={...upload,status:'VERIFIED'};
 interrupted.captures[0].upload=legacy;
 const writes=h.runtime.write;
 h.runtime.write=async next=>{
  const capture=next.captures[0];
  assert.equal(capture.verified,true,'signed recovery guard forbids writing a second intermediate checkpoint');
  assert.deepEqual(capture.upload,legacy,'keep original verified transport facts');
  return writes(next);
 };
 h.runtime.api.getCrewFileMetadata=readMetadata;
 h.runtime.api.getCrewUploadSession=async()=>({...legacy,version:'new-readback-version'});
 await h.m.uploadFieldCapture(interrupted,0,h.runtime);
 assert.equal(creates,1);assert.equal(h.stored().captures[0].verified,true);
 assert.equal(batch.body,signed);assert.equal(JSON.parse(signed).operations[0].fieldSubmission.evidence[0].fileId,null);
});

test('signed photo restart uses fresh part commands and verifies original bytes on the replacement',async()=>{
 const admissionModule={},h=fieldHarness({'./crewOfflineAdmission':admissionModule}),d=measured(h),c=d.captures[0];
 const prior={id:randomUUID(),fileId:randomUUID(),status:'UPLOADING',partSizeBytes:2,version:'old-version'};
 const next={...prior,id:randomUUID(),version:'new-version'};
 const conflict={response:{status:409,data:{reason:'multipart_restart_required'}}};
 Object.assign(c,{upload:prior,verified:false,localOnly:false,createKey:'old-create',completeKey:'old-complete',
  parts:[{partNumber:1,etag:'old-part'}],partCommands:{2:{key:'old-part-key',partNumbers:[2]}},
  complete:{version:'old-version',parts:[{partNumber:1,etag:'old-part'}]},completed:true,
  offlineUpload:{batchIntentId:randomUUID(),originId:randomUUID(),admissionId:randomUUID(),createIntentId:randomUUID()}});
 const mapping=JSON.stringify(c.offlineUpload),parts=[],uploaded=[],stages=[];
 let restarts=0,completed=false;
 admissionModule.admissionCaptureTransport=async()=>({
  create:async()=>assert.fail('must not run initial create'),
  recover:async(trigger,_check,onRecover)=>{
   if(trigger===undefined)return null;
   assert.equal(trigger,conflict);restarts++;onRecover();return next;
  },
 });
 h.runtime.api.getCrewUploadSession=async id=>{
  assert.ok([prior.id,next.id].includes(id));
  return id===prior.id?prior:{...next,status:completed?'VERIFIED':'UPLOADING'};
 };
 h.runtime.api.requestCrewUploadPartUrls=async(id,ns,key)=>{
  if(id===prior.id){assert.equal(key,'old-part-key');throw conflict;}
  assert.equal(id,next.id);
  assert.notEqual(key,'old-part-key');parts.push(...ns);
  assert.equal(h.stored().captures[0].upload.id,next.id,'new session is durable before use');
  return {parts:ns.map(partNumber=>({partNumber,url:'test'}))};
 };
 h.runtime.api.putCrewUploadPartBytes=async(_url,bytes)=>{uploaded.push(...bytes);return {etag:'new-part'};};
 h.runtime.api.completeCrewUpload=async(id,parts,checksum,version,key)=>{
  assert.equal(id,next.id);assert.equal(version,next.version);assert.equal(checksum,c.checksum);
  assert.notEqual(key,'old-complete');assert.deepEqual(Array.from(parts,p=>p.etag),['new-part','new-part']);completed=true;
 };
 h.runtime.hash=async()=> 'b'.repeat(64);
 await assert.rejects(h.m.uploadFieldCapture(d,0,h.runtime),/field_checksum_mismatch/);
 assert.equal(restarts,0);
 h.runtime.hash=async()=>c.checksum;
 await h.m.uploadFieldCapture(d,0,h.runtime,undefined,stage=>stages.push(stage));
 const saved=h.stored().captures[0];
 assert.equal(restarts,1);assert.equal(saved.upload.fileId,prior.fileId);
 assert.deepEqual(parts,[1,2]);assert.deepEqual(uploaded,[1,2,3]);assert.equal(saved.verified,true);
 assert.equal(JSON.stringify(saved.offlineUpload),mapping);assert.equal(saved.createKey,'old-create');
 assert.ok(stages.includes('upload_recover')&&stages.includes('upload_verify'));
 assert.equal(h.calls.includes('submit'),false);
});
