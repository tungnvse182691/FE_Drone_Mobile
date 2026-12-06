const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const prefix=fs.readFileSync('tests/t06b.test.cjs','utf8').split("test('T06B journal")[0];
const {harness,ids}=new Function('require',prefix+';return {harness,ids}')(require);
const closeout=new Function('require','__dirname',fs.readFileSync('tests/t06c.test.cjs','utf8')+';return {claimHarness,finishedForIntake};')(
  name=>name==='node:test'?{test:()=>{}}:require(name),__dirname);

function fixture(){
  const h=harness();
  h.task.mode='CONDITIONAL_FT';h.task.repairContext.mode='FAST_TRACK';
  let eligible=true,reads=0;
  h.runtime.api.getRepairEligibilityReal=async()=>{
    reads++;
    return {etag:'"h4-eligibility-v1-'+ 'a'.repeat(64)+'"',data:{
      itemId:ids.itemId,bindingId:ids.bindingId,assessmentId:ids.assessment,
      eligible,activation:eligible?'ELIGIBLE':'INELIGIBLE',missingReasons:eligible?[]:['POLICY_UNAVAILABLE'],
      policyRevisionId:ids.first,policyContentHash:'b'.repeat(64),policyState:'CONFIGURED',
      version:'h4-eligibility-v1-'+ 'a'.repeat(64),
      originalVerifiedStart:new Date(Date.now()-60000).toISOString(),executionExpiresAt:new Date(Date.now()+3600000).toISOString(),
    }};
  };
  return {...h,eligibilityReads:()=>reads,deny:()=>eligible=false};
}
function signedAssessment(h){
 const uuid=require('node:crypto').randomUUID,registrationId=uuid(),deviceId=uuid(),snapshotId=uuid(),sourceBatchId=uuid(),batchId=uuid(),originId=uuid();
 const identity={...h.identity,role:'REPAIR_CREW'},prefix='c10bc:'+JSON.stringify([identity.environment,identity.actor,identity.role])+':';
 const put=(id,row)=>h.raw.prepare("INSERT INTO local_draft VALUES (?,?,?,'now','now')").run(prefix+id,'C10BC_IMMUTABLE_COMMAND_V1',JSON.stringify({projectId:identity.projectId,identity,phase:'RECONCILED',...row}));
 const repair={schemaVersion:1,executeAuthority:'REVALIDATE_CURRENT_SOURCE_AT_ADMISSION',mode:'FastTrack',taskId:ids.taskId,
  assignmentId:ids.assignmentId,crewId:ids.actor,packageId:ids.packageId,itemId:ids.itemId,bindingId:ids.bindingId};
 put('enrollment',{proof:{kind:'enrollment'},receipt:{id:registrationId,deviceId,actorId:ids.actor,revokedAt:null}});
 put('snapshot',{proof:{kind:'snapshot'},receipt:{id:snapshotId,taskVersion:h.task.version,taskId:ids.taskId,assignmentId:ids.assignmentId,
  originalActorId:ids.actor,deviceRegistrationId:registrationId,snapshot:{repair}}});
 const row={proof:{kind:'signed-field-batch',registrationId,deviceId,sourceBatchId},
  body:JSON.stringify({batchId:sourceBatchId,sourceDeviceRegistrationId:registrationId,operations:[{kind:'REPAIR_ASSESSMENT',originId,effectId:ids.assessment,
   taskId:ids.taskId,assignmentId:ids.assignmentId,originalActorId:ids.actor,sourceDeviceId:deviceId,snapshotId,taskVersion:h.task.version,repair:{resourceId:ids.itemId}}]}),
  verifiedItems:[{originId,effectId:ids.assessment,canonicalOriginId:originId,serverBatchId:batchId,kind:'REPAIR_ASSESSMENT',state:'COMMITTED'}],
  receipt:{batchId,items:[{originId,effectId:ids.assessment,canonicalOriginId:originId,kind:'REPAIR_ASSESSMENT',state:'COMMITTED',durableAcknowledgment:true,
   outcome:{id:ids.assessment,itemId:ids.itemId,taskId:ids.taskId,firstStartId:ids.first,readiness:'READY',stage:'PRE_EXECUTION'}}]}};
 put('assessment',row);
 const start=h.runtime.api.startRepairExecutionReal;
 h.runtime.api.startRepairExecutionReal=async(...args)=>{const r=await start(...args);h.task.repairContext.itemVersion=r.data?JSON.parse(r.etag):h.task.repairContext.itemVersion;return r;};
 h.runtime.signedAssessment=async()=>({identity:{...h.identity,packageId:ids.packageId,itemId:ids.itemId,bindingId:ids.bindingId,assignmentId:ids.assignmentId},
  assessmentId:ids.assessment,firstStartId:ids.first,itemVersion:h.task.repairContext.itemVersion});
 return {row,save:()=>h.raw.prepare('UPDATE local_draft SET payload=? WHERE id=?').run(JSON.stringify({projectId:identity.projectId,identity,phase:'RECONCILED',...row}),prefix+'assessment')};
}
async function assess(h){
  const c=await h.workflow.prepareRepairAssessment(h.identity,h.draft(),h.runtime);
  return h.workflow.dispatchRepair(h.identity,c.key,h.runtime);
}

test('FT hybrid starts online from a committed signed assessment without inventing an online assessment row',async()=>{
 const h=fixture();try{
  signedAssessment(h);
  h.runtime.signedAssessment=async()=>({identity:{...h.identity,packageId:ids.packageId,itemId:ids.itemId,bindingId:ids.bindingId,assignmentId:ids.assignmentId},
   assessmentId:ids.assessment,firstStartId:ids.first,itemVersion:h.task.repairContext.itemVersion});
  const c=await h.workflow.prepareRepairStart(h.identity,h.runtime);
  assert.equal(c.payload.assessmentId,ids.assessment);assert.equal(c.payload.deviceId,null);
  assert.equal((await (await h.runtime.journal()).history()).length,1);
  assert.equal((await h.workflow.dispatchRepair(h.identity,c.key,h.runtime)).phase,'CONFIRMED');
  assert.equal(h.posts(),1);assert.equal(h.calls[0][4].assessmentId,ids.assessment);
 }finally{h.raw.close();}
});

test('FT hybrid revalidates source before first dispatch and keeps unknown command bytes for replay',async()=>{
 const h=fixture();try{
  signedAssessment(h);
  let changed=false;
  h.runtime.signedAssessment=async()=>{if(changed)throw Error('repair_assessment_source_changed');return {
   identity:{...h.identity,packageId:ids.packageId,itemId:ids.itemId,bindingId:ids.bindingId,assignmentId:ids.assignmentId},
   assessmentId:ids.assessment,firstStartId:ids.first,itemVersion:h.task.repairContext.itemVersion};};
  const c=await h.workflow.prepareRepairStart(h.identity,h.runtime);
  changed=true;await assert.rejects(h.workflow.dispatchRepair(h.identity,c.key,h.runtime),/source_changed/);assert.equal(h.posts(),0);
  changed=false;h.fail(Error('timeout'));await assert.rejects(h.workflow.dispatchRepair(h.identity,c.key,h.runtime));
  changed=true;h.deny();h.fail(null);
  assert.equal((await h.workflow.dispatchRepair(h.identity,c.key,h.runtime)).phase,'CONFIRMED');
  assert.deepEqual(h.calls[0],h.calls[1]);
 }finally{h.raw.close();}
});

test('FT hybrid confirmed online START permits FINISH and exact replay after a lost finish response',async()=>{
 const h=fixture();try{
  signedAssessment(h);
  const start=await h.workflow.prepareRepairStart(h.identity,h.runtime);
  await h.workflow.dispatchRepair(h.identity,start.key,h.runtime);
  h.task.purpose='PostRepair';
  const finishCalls=[],finishId=require('node:crypto').randomUUID();let lost=true;
  h.runtime.api.finishRepairExecutionReal=async(...args)=>{
   finishCalls.push(structuredClone(args));
   h.task.repairContext.itemVersion='AAAAAAAAAAM=';
   if(lost)throw Error('timeout after commit');
   return {etag:'"AAAAAAAAAAM="',data:{id:finishId,itemId:ids.itemId,taskId:ids.taskId,
    executionStartId:ids.start,claimedAt:args[4].claimedAt,serverReceivedAt:new Date().toISOString(),
    verifiedOriginalAt:new Date().toISOString(),timeProvenance:'SERVER_ONLINE',syncClockId:ids.first,
    originalSyncDueAt:new Date().toISOString()}};
  };
  const finish=await h.workflow.prepareRepairFinish(h.identity,h.runtime),j=await h.runtime.journal();
  assert.equal(finish.payload.executionStartId,ids.start);
  await assert.rejects(h.workflow.dispatchRepair(h.identity,finish.key,h.runtime),/timeout/);
  assert.equal((await j.read(finish.key)).phase,'PENDING');
  await assert.rejects(h.workflow.prepareRepairFinish(h.identity,h.runtime));
  lost=false;
  const done=await h.workflow.dispatchRepair(h.identity,finish.key,h.runtime);
  assert.equal(done.phase,'CONFIRMED');assert.equal(done.receipt.data.id,finishId);
  assert.deepEqual(finishCalls[0],finishCalls[1]);
  const history=await j.history();assert.deepEqual(Array.from(history,r=>r.operation),['start','finish']);
  assert.equal(history.some(r=>r.operation==='assessment'),false);
 }finally{h.raw.close();}
});

for(const fault of ['missing','pending','ack','batch','actor','execution'])test('FT hybrid SQLite guard rejects invalid signed root: '+fault,async()=>{
 const h=fixture();try{
  const s=signedAssessment(h);
  if(fault==='missing')h.raw.prepare('DELETE FROM local_draft WHERE id LIKE ?').run('%assessment');
  if(fault==='pending'){s.row.phase='PENDING';s.save();}
  if(fault==='ack'){s.row.receipt.items[0].durableAcknowledgment=false;s.save();}
  if(fault==='batch'){s.row.verifiedItems[0].serverBatchId=require('node:crypto').randomUUID();s.save();}
  if(fault==='actor'){const b=JSON.parse(s.row.body);b.operations[0].originalActorId=ids.first;s.row.body=JSON.stringify(b);s.save();}
  if(fault==='execution'){const b=JSON.parse(s.row.body);b.operations[0].kind='REPAIR_EXECUTION_START';s.row.body=JSON.stringify(b);s.save();}
  await assert.rejects(h.workflow.prepareRepairStart(h.identity,h.runtime));assert.equal(h.posts(),0);
 }finally{h.raw.close();}
});

test('FT missing handover and coverage explains the server block without preparing or posting a start',async()=>{
 const h=fixture();try{
  await assess(h);
  const read=h.runtime.api.getRepairEligibilityReal;
  const reasons=['COVERAGE_MAPPING_UNKNOWN','EXECUTION_ROADNOTHANDEDOVER','ROAD_HANDOVER_MAPPING_UNKNOWN'];
  h.runtime.api.getRepairEligibilityReal=async()=>{const r=await read();Object.assign(r.data,{eligible:false,activation:'INELIGIBLE',missingReasons:reasons});return r;};
  const before=JSON.stringify(await (await h.runtime.journal()).list());
  await assert.rejects(h.workflow.prepareRepairStart(h.identity,h.runtime),e=>{
   assert.deepEqual(Array.from(e.missingReasons??[]),reasons);
   const message=h.workflow.repairErrorMessage(e);
   assert.match(message,/bàn giao tuyến/);assert.match(message,/bảo hành hoặc bảo trì/);assert.match(message,/Giám sát/);
   assert.doesNotMatch(message,/MAPPING_UNKNOWN|ROADNOTHANDEDOVER/);
   return true;
  });
  assert.equal(h.posts(),1);assert.equal(JSON.stringify(await (await h.runtime.journal()).list()),before);
 }finally{h.raw.close();}
});

test('FT malformed denial is not presented as a confirmed missing-source diagnosis',async()=>{
 for(const change of [r=>r.etag='wrong',r=>r.data.assessmentId=ids.first,r=>r.data.bindingId=ids.first,r=>r.data.missingReasons=[null]]){
  const h=fixture();try{
   await assess(h);const read=h.runtime.api.getRepairEligibilityReal;
   h.runtime.api.getRepairEligibilityReal=async()=>{const r=await read();Object.assign(r.data,{eligible:false,activation:'INELIGIBLE',missingReasons:['COVERAGE_MAPPING_UNKNOWN']});change(r);return r;};
   await assert.rejects(h.workflow.prepareRepairStart(h.identity,h.runtime),e=>{
    assert.equal(e.missingReasons,undefined);assert.doesNotMatch(h.workflow.repairErrorMessage(e),/Giám sát/);return true;
   });assert.equal(h.posts(),1);
  }finally{h.raw.close();}
 }
});
test('FT online assessment uses current FastTrack binding, immutable journal and item version',async()=>{
  const h=fixture();try{
    const c=await h.workflow.prepareRepairAssessment(h.identity,h.draft(),h.runtime);
    assert.equal(h.posts(),0);assert.equal(c.identity.bindingId,ids.bindingId);
    assert.equal((await h.workflow.dispatchRepair(h.identity,c.key,h.runtime)).phase,'CONFIRMED');
    assert.equal(h.eligibilityReads(),0); // Assessment must be possible before eligibility is satisfied.
  }finally{h.raw.close();}
});
test('FT start requires fresh API146 and retains item If-Match, never eligibility ETag',async()=>{
  const h=fixture();try{
    await assess(h);
    const start=await h.workflow.prepareRepairStart(h.identity,h.runtime);
    assert.equal(h.eligibilityReads(),1);assert.equal(start.ifMatch,'"'+h.task.repairContext.itemVersion+'"');
    assert.equal((await h.workflow.dispatchRepair(h.identity,start.key,h.runtime)).phase,'CONFIRMED');
    assert.equal(h.eligibilityReads(),2);
  }finally{h.raw.close();}
});
test('FT revoked eligibility blocks a prepared start before POST without changing its payload or key',async()=>{
  const h=fixture();try{
    await assess(h);const c=await h.workflow.prepareRepairStart(h.identity,h.runtime),before=JSON.stringify(c);
    h.deny();await assert.rejects(h.workflow.dispatchRepair(h.identity,c.key,h.runtime),/fasttrack/);
    assert.equal(h.posts(),1);assert.equal(JSON.stringify(await (await h.runtime.journal()).read(c.key)),before);
  }finally{h.raw.close();}
});
test('FT eligibility for another assessment or binding never prepares a start',async()=>{
  for(const field of ['assessmentId','bindingId']){
    const h=fixture();try{
      await assess(h);const read=h.runtime.api.getRepairEligibilityReal;
      h.runtime.api.getRepairEligibilityReal=async()=>{const v=await read();v.data[field]=ids.projectId;return v;};
      await assert.rejects(h.workflow.prepareRepairStart(h.identity,h.runtime),/fasttrack/);
      assert.equal((await (await h.runtime.journal()).list()).length,1);
    }finally{h.raw.close();}
  }
});
test('FT task authority cannot be constructed from a NORMAL context or another actor',async()=>{
  for(const change of [h=>h.task.repairContext.mode='NORMAL',h=>h.task.assignedToUserId=ids.projectId]){
    const h=fixture();try{change(h);await assert.rejects(h.workflow.prepareRepairAssessment(h.identity,h.draft(),h.runtime));assert.equal(h.posts(),0);}finally{h.raw.close();}
  }
});

test('FT unknown start replays its original command even if eligibility is revoked afterwards',async()=>{
  const h=fixture();try{
    await assess(h);const c=await h.workflow.prepareRepairStart(h.identity,h.runtime);
    h.fail(Error('timeout'));await assert.rejects(h.workflow.dispatchRepair(h.identity,c.key,h.runtime));
    assert.equal((await (await h.runtime.journal()).read(c.key)).phase,'PENDING');
    h.deny();h.fail(null);
    assert.equal((await h.workflow.dispatchRepair(h.identity,c.key,h.runtime)).phase,'CONFIRMED');
    assert.deepEqual(h.calls[1],h.calls[2]);assert.equal(h.eligibilityReads(),2);
  }finally{h.raw.close();}
});

test('FT session or binding change during eligibility cannot prepare a command',async()=>{
  for(const change of [h=>h.switch(),h=>h.task.repairContext.bindingId=ids.projectId]){
    const h=fixture();try{
      await assess(h);const read=h.runtime.api.getRepairEligibilityReal;
      h.runtime.api.getRepairEligibilityReal=async()=>{const v=await read();change(h);return v;};
      await assert.rejects(h.workflow.prepareRepairStart(h.identity,h.runtime));assert.equal(h.posts(),1);
    }finally{h.raw.close();}
  }
});

test('FT malformed policy or eligibility version fails closed',async()=>{
  for(const change of [r=>r.etag='"task-version"',r=>r.data.policyContentHash='bad',r=>r.data.policyState='UNKNOWN',r=>r.data.missingReasons=['STOP_CONDITION_OBSERVATION_UNKNOWN']]){
    const h=fixture();try{
      await assess(h);const read=h.runtime.api.getRepairEligibilityReal;
      h.runtime.api.getRepairEligibilityReal=async()=>{const v=await read();change(v);return v;};
      await assert.rejects(h.workflow.prepareRepairStart(h.identity,h.runtime),/fasttrack/);assert.equal(h.posts(),1);
    }finally{h.raw.close();}
  }
});

test('FT closeout requires a confirmed finish and preserves API095/096 claim readback',async()=>{
  const h=closeout.claimHarness();h.task.mode='CONDITIONAL_FT';h.task.repairContext.mode='FAST_TRACK';
  await h.runtime.write(h.d);
  const d=await h.m.prepareFieldRepairClaim(h.ctx,h.runtime);
  const sent=await h.m.submitFieldDraft(d,h.runtime);
  assert.equal(sent.command.phase,'confirmed');assert.equal(h.posted().captureType,'REPAIR_CLAIM');
  assert.equal(h.posted().evidence[0].attemptChecklist,'POST_REPAIR_CAPTURE');
});

test('FT closeout cannot submit without a new attested AFTER capture after confirmed finish',async()=>{
 for(const change of [d=>d.captures=[],d=>d.captures[0].purpose='BEFORE',d=>d.captures[0].postRepairCapture=false,d=>d.captures[0].capturedAt='2026-10-28T00:00:00Z']){
  const h=closeout.claimHarness();h.task.mode='CONDITIONAL_FT';h.task.repairContext.mode='FAST_TRACK';
  await h.runtime.write(h.d);const draft=await h.m.prepareFieldRepairClaim(h.ctx,h.runtime);change(draft);
  await assert.rejects(h.m.submitFieldDraft(draft,h.runtime),/repair_after_camera_required/);
  assert.equal(h.posted(),undefined);
 }
});

test('FT intake reuses confirmed finish and verified claim rather than a local completion flag',async()=>{
  const h=await closeout.finishedForIntake();try{
    h.task.mode='CONDITIONAL_FT';h.task.repairContext.mode='FAST_TRACK';
    const c=await h.workflow.prepareRepairAttempt(h.identity,h.runtime);
    const done=await h.workflow.dispatchRepair(h.identity,c.key,h.runtime);
    assert.equal(done.phase,'CONFIRMED');assert.equal(h.attemptCalls.length,1);
    assert.equal(c.payload.fieldSubmissionId,h.submissionId);
  }finally{h.raw.close();}
});

test('FT acknowledgement cannot confirm under a changed binding or owner',async()=>{
  for(const change of [h=>h.task.assignedToUserId=ids.projectId,h=>h.task.repairContext.bindingId=ids.projectId]){
    const h=fixture();try{
      const c=await h.workflow.prepareRepairAssessment(h.identity,h.draft(),h.runtime),send=h.runtime.api.submitRepairAssessmentReal;
      h.runtime.api.submitRepairAssessmentReal=async(...args)=>{const r=await send(...args);change(h);return r;};
      await assert.rejects(h.workflow.dispatchRepair(h.identity,c.key,h.runtime));
      assert.equal((await (await h.runtime.journal()).read(c.key)).phase,'ACKNOWLEDGED');
    }finally{h.raw.close();}
  }
});
