const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const scope={require:n=>n==='node:test'?{test(){}}:require(n),structuredClone,setTimeout,clearTimeout,Uint8Array,AbortController,URL};
vm.runInNewContext(fs.readFileSync('tests/t05b.test.cjs','utf8').split("test('T05B initial submission")[0]+';globalThis.fixtures={fieldHarness,measured};',scope);
const {fieldHarness,measured}=scope.fixtures;
function visitHarness(outcome='DEFECT_NOT_OBSERVED'){
 const h=fieldHarness(),d=h.draft();let posted;
 d.visitObservation={outcome,occurredAt:'2026-11-28T01:02:03.1234567Z',detail:'Đã kiểm tra thực tế',...(outcome==='DEFECT_NOT_OBSERVED'?{inspectedArea:'Hai bên cầu'}:{})};
 const getTask=h.runtime.api.getFieldInspectionTaskDetailReal,submit=h.runtime.api.submitFieldTaskReal,read=h.runtime.api.getFieldSubmissionDetailReal;
 h.runtime.api.getFieldInspectionTaskDetailReal=async()=>{const r=await getTask();return {...r,data:{...r.data,mode:'MEASURE_ONLY',purpose:'Verification',...(posted?{status:'Submitted',latestSubmissionId:r.data.firstStartOriginId}:{})}};};
 h.runtime.api.submitFieldTaskReal=async(...args)=>{posted=structuredClone(args[2]);return submit(...args);};
 h.runtime.api.getFieldSubmissionDetailReal=async(...args)=>{const r=await read(...args);return {...r,data:{...r.data,visitObservation:posted?.visitObservation,captureType:'MEASUREMENT',repaired:null,unrepairedReason:null,missingReasons:[outcome,'MEASUREMENT_MISSING']}};};
 return {h,d};
}

for(const outcome of ['DEFECT_NOT_OBSERVED','SITE_INACCESSIBLE'])test('FIELD visit submits incomplete without invented measurements, photo or GPS: '+outcome,async()=>{
 const {h,d}=visitHarness(outcome),result=await h.m.uploadAndSubmitFieldDraft(d,h.runtime);
 assert.equal(result.command.phase,'confirmed');assert.equal(result.result.readiness,'INCOMPLETE');
 assert.deepEqual(JSON.parse(JSON.stringify(result.command.body.visitObservation)),d.visitObservation);
 assert.equal(result.command.body.measurements.length,0);assert.equal(result.command.body.evidence.length,0);assert.equal(result.command.body.locationProof,null);
 assert.equal(h.calls.filter(c=>c==='submit').length,1);assert.ok(!h.calls.includes('create'));
});

for(const fault of ['detail','area','time','ticks','outcome','missing','ready','measurement','captureType','repaired','extra-photo','stale-task'])test('FIELD visit refuses readback drift: '+fault,async()=>{
 const {h,d}=visitHarness(),get=h.runtime.api.getFieldSubmissionDetailReal;
 h.runtime.api.getFieldSubmissionDetailReal=async(...args)=>{const r=await get(...args),v=r.data.visitObservation;
  if(fault==='detail')v.detail='Changed';if(fault==='area')v.inspectedArea='Other';if(fault==='time')v.occurredAt='2026-11-28T01:02:04Z';
  if(fault==='ticks')v.occurredAt='2026-11-28T01:02:03.1234568Z';if(fault==='outcome')v.outcome='SITE_INACCESSIBLE';if(fault==='missing')delete r.data.visitObservation;
  if(fault==='ready')r.data.readiness='READY';if(fault==='measurement')r.data.measurements=[{sampleId:'invented'}];
  if(fault==='captureType')r.data.captureType='REPAIR_CLAIM';if(fault==='repaired')r.data.repaired=true;if(fault==='extra-photo')r.data.evidence=[{captureOriginId:'invented'}];
  return r;
 };
 if(fault==='stale-task'){const task=h.runtime.api.getFieldInspectionTaskDetailReal;h.runtime.api.getFieldInspectionTaskDetailReal=async()=>{const r=await task();r.data.latestSubmissionId=null;return r;};}
 await assert.rejects(h.m.uploadAndSubmitFieldDraft(d,h.runtime),/field_readback_mismatch/);assert.equal(h.stored().command.phase,'acknowledged');
});

for(const fault of ['mode','purpose','measurements','repair','detail','detail-length','area','area-length','unexpected-area','time','date','offset','default-time'])test('FIELD visit rejects invalid submission before upload: '+fault,async()=>{
 const {h,d}=visitHarness();
 if(fault==='mode'||fault==='purpose'){const task=h.runtime.api.getFieldInspectionTaskDetailReal;h.runtime.api.getFieldInspectionTaskDetailReal=async()=>{const r=await task();r.data[fault]=fault==='mode'?'NORMAL':'PostRepair';return r;};}
 if(fault==='measurements')d.measurements=measured(h).measurements;if(fault==='repair')d.repairClaim={};
 if(fault==='detail')d.visitObservation.detail=' ';if(fault==='detail-length')d.visitObservation.detail='x'.repeat(1001);
 if(fault==='area')d.visitObservation.inspectedArea=' ';if(fault==='area-length')d.visitObservation.inspectedArea='x'.repeat(501);
 if(fault==='unexpected-area')d.visitObservation.outcome='SITE_INACCESSIBLE';
 if(fault==='time')d.visitObservation.occurredAt='2026-11-28T01:02:03';if(fault==='date')d.visitObservation.occurredAt='2026-02-30T01:02:03Z';
 if(fault==='offset')d.visitObservation.occurredAt='2026-11-28T01:02:03+14:01';if(fault==='default-time')d.visitObservation.occurredAt='0001-01-01T00:00:00Z';
 await assert.rejects(h.m.uploadAndSubmitFieldDraft(d,h.runtime),/field_visit_observation/);assert.ok(!h.calls.includes('submit'));assert.ok(!h.calls.includes('create'));
});

test('FIELD unfinished visit persists shape through decode; malformed or repair drafts fail closed',()=>{
 const {h,d}=visitHarness();d.visitObservation.detail='';
 assert.equal(h.m.decodeFieldDraft(JSON.stringify(d)).visitObservation.detail,'');
 for(const change of [x=>x.visitObservation.outcome='UNKNOWN',x=>x.visitObservation.detail=1,x=>x.repairClaim={},x=>x.measurements=[{}],x=>x.visitObservation.inspectedArea='x'.repeat(501)]){
  const next=structuredClone(d);change(next);assert.throws(()=>h.m.decodeFieldDraft(JSON.stringify(next)),/field_draft_invalid/);
 }
});

test('FIELD visit exact replay retains saved body/key and stops on session change',async()=>{
 const {h,d}=visitHarness(),submit=h.runtime.api.submitFieldTaskReal;
 h.runtime.api.submitFieldTaskReal=async()=>{throw Error('lost response');};
 await assert.rejects(h.m.uploadAndSubmitFieldDraft(d,h.runtime),/lost response/);const saved=h.stored(),before=JSON.stringify(saved.command);
 h.runtime.api.submitFieldTaskReal=submit;h.switch();
 await assert.rejects(h.m.submitFieldDraft(saved,h.runtime,true),/field_session_changed/);
 assert.equal(JSON.stringify(saved.command),before);assert.equal(h.stored().command.phase,'pending');
});
function photo(h){const d=measured(h);d.captures[0]={...d.captures[0],upload:undefined,verified:false,parts:[],createKey:'create',completeKey:'complete'};return d;}

function delayedVerification(h,readyAfter){
 const read=h.runtime.api.getCrewUploadSession;let waits=0;
 h.runtime.wait=async()=>{waits++;};
 h.runtime.api.getCrewUploadSession=async id=>{const s=await read(id);return s.status==='VERIFIED'&&waits<readyAfter?{...s,status:'VERIFYING'}:s;};
 return ()=>waits;
}
test('FIELD one send survives two 30-second server verification rounds without reuploading',async()=>{
 const h=fieldHarness(),d=photo(h),waits=delayedVerification(h,60);let puts=0,completes=0;
 const put=h.runtime.api.putCrewUploadPartBytes,complete=h.runtime.api.completeCrewUpload;
 h.runtime.api.putCrewUploadPartBytes=async(...args)=>{puts++;return put(...args);};
 h.runtime.api.completeCrewUpload=async(...args)=>{completes++;return complete(...args);};
 const result=await h.m.uploadAndSubmitFieldDraft(d,h.runtime);
 assert.equal(waits(),60);assert.equal(result.command.phase,'confirmed');
 assert.equal(h.calls.filter(c=>c==='submit').length,1);assert.equal(h.calls.filter(c=>c==='create').length,1);
 assert.equal(puts,2);assert.equal(completes,1);assert.equal(h.stored().captures[0].completeKey,'complete');
});
test('FIELD verification remains bounded and preserves pending upload without submitting',async()=>{
 const h=fieldHarness(),d=photo(h),waits=delayedVerification(h,Infinity);
 await assert.rejects(()=>h.m.uploadAndSubmitFieldDraft(d,h.runtime),/field_verification_pending/);
 assert.ok(waits()>=60&&waits()<120);assert.ok(!h.calls.includes('submit'));
 assert.equal(h.stored().captures[0].upload.status,'VERIFYING');assert.equal(h.stored().captures[0].verified,false);
 assert.equal(h.stored().captures[0].completeKey,'complete');
});
test('FIELD session change while waiting for verification stops without submitting',async()=>{
 const h=fieldHarness(),d=photo(h);delayedVerification(h,Infinity);
 h.runtime.wait=async()=>{h.switch();};
 await assert.rejects(()=>h.m.uploadAndSubmitFieldDraft(d,h.runtime),/field_session_changed/);
 assert.ok(!h.calls.includes('submit'));
});
test('FIELD one send uploads, verifies then submits and reads back the real receipt',async()=>{
 const h=fieldHarness(),d=photo(h),states=[];
 const result=await h.m.uploadAndSubmitFieldDraft(d,h.runtime,(updated,id)=>states.push({id,parts:updated.captures[0].parts.length,verified:updated.captures[0].verified}));
 assert.equal(result.command.phase,'confirmed');assert.equal(h.calls.filter(c=>c==='submit').length,1);
 assert.ok(states.some(s=>s.parts===1));assert.ok(states.some(s=>s.verified));
});
test('FIELD invalid measurements do not start uploads',async()=>{
 const h=fieldHarness(),d=photo(h);d.measurements[0].instrument='';
 await assert.rejects(()=>h.m.uploadAndSubmitFieldDraft(d,h.runtime),/field_measurements_required/);
 assert.ok(!h.calls.includes('create'));assert.ok(!h.calls.includes('submit'));
});
test('FIELD failed upload never submits and preserves the upload intent for recovery',async()=>{
 const h=fieldHarness(),d=photo(h);h.runtime.api.putCrewUploadPartBytes=async()=>{throw Error('offline');};
 await assert.rejects(()=>h.m.uploadAndSubmitFieldDraft(d,h.runtime),/offline/);
 assert.ok(h.stored().captures[0].upload.id);assert.equal(h.stored().captures[0].createKey,'create');assert.ok(!h.calls.includes('submit'));
});
test('FIELD one-send action cannot replay an unresolved command',async()=>{
 const h=fieldHarness(),d=photo(h);d.command={phase:'pending',key:'original'};
 await assert.rejects(()=>h.m.uploadAndSubmitFieldDraft(d,h.runtime),/field_command_pending/);
 assert.ok(!h.calls.includes('create'));assert.ok(!h.calls.includes('submit'));
});
test('FIELD supplement replaces an unlinked declaration with verified photos and preserves parent lineage',async()=>{
 const h=fieldHarness(),d=photo(h),parent='11111111-1111-4111-8111-111111111111';
 const getTask=h.runtime.api.getFieldInspectionTaskDetailReal,getSubmission=h.runtime.api.getFieldSubmissionDetailReal;
 const placeholder={captureOriginId:'22222222-2222-4222-8222-222222222222',fileId:null};
 h.runtime.api.getFieldInspectionTaskDetailReal=async()=>{const r=await getTask();return {...r,data:{...r.data,status:'SupplementRequired',latestSubmissionId:parent}};};
 h.runtime.api.getFieldSubmissionDetailReal=async(p,t,id)=>id===parent?{data:{id:parent,taskId:d.taskId,evidence:[placeholder]}}:getSubmission(p,t,id);
 const result=await h.m.uploadAndSubmitFieldDraft(d,h.runtime);
 assert.equal(result.command.phase,'confirmed');assert.equal(result.command.body.parentSubmissionId,parent);
 assert.equal(result.command.body.evidence.length,1);assert.ok(result.command.body.evidence[0].fileId);
 assert.equal(placeholder.fileId,null);assert.equal(h.calls.filter(c=>c==='submit').length,1);
});
