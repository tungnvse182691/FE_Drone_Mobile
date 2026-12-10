const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID: id } = require('node:crypto');
const { load, contract } = require('./helpers/fast-track-p1.cjs');

const sha = async value => createHash('sha256').update(value).digest('hex');
const copy = structuredClone;
const issued = Date.parse('2026-12-10T08:00:00Z');
const at = minutes => new Date(issued + minutes * 60_000).toISOString();
const hex = 'a'.repeat(64);

function fixture() {
  const identity = { actor: id(), environment: 'fixture', scope: id() };
  const projectId = id(), taskId = id(), assignmentId = id(), registrationId = id(), deviceId = id(), route = id();
  const authority = { authorityId: id(), policyRevisionId: id(), coverageMappingId: id(),
    policyContentHash: hex, coverageSourceHash: hex, checklistVersion: 'v1', locationVersion: 'v2',
    issuedAt: at(0), executionExpiresAt: at(60), syncDueAt: at(60 + 72 * 60),
    projectId, snapshotId: id(), taskId, assignmentId, crewId: identity.actor, deviceRegistrationId: registrationId,
    itemId: id(), bindingId: id() };
  const repair = { mode:'FastTrack', state:'Assigned', taskId, assignmentId, crewId:identity.actor,
    packageId:id(), itemId:authority.itemId, bindingId:authority.bindingId, itemVersion:'AAAAAAAAB9E=',
    originalCrewFirstStartId:null, authorizationId:authority.authorityId, policyRevisionId:authority.policyRevisionId,
    policyContentHash:hex, coverageSourceHash:hex, checklistVersion:'v1', locationVersion:'v2',
    coverageMapping:{id:authority.coverageMappingId,locationVersion:'v2',applicableToUtc:at(90)},
    policy:{id:authority.policyRevisionId, checklistVersion:'v1', isRevoked:false, publishedAt:at(-60),
      measurements:[{code:'DepressionDepth',unit:'mm',minimum:1,maximum:10}], stopConditions:['unstable']} };
  const facts = { id:taskId, projectId, assignmentId, originalActorId:identity.actor, status:'NewAssigned',
    dueAt:at(60), taskMode:'CONDITIONAL_FT', roadSectionVersionId:route, repair, fastTrackOfflineAuthority:authority };
  const snapshot = { id:authority.snapshotId, taskId, assignmentId, originalActorId:identity.actor, deviceRegistrationId:registrationId,
    downloadedAt:at(0), taskVersion:'AAAAAAAAB9E=', contentHash:hex, snapshot:facts };
  const source = { snapshot, facts, registrationId, deviceId };
  const context = { ...identity, projectId, taskId };
  const observation = {anchorId:id(),anchorVersion:hex,unit:'MILLISECONDS',anchorReceivedMonotonicMilliseconds:0,
    eventMonotonicMilliseconds:0,continuityKind:'ANDROID_BOOT_COUNT',continuityValue:'2',originalExchangeObserved:true};
  const capture = (purpose, minute) => ({id:id(),uri:'fixture',purpose,size:4,checksum:hex,mediaType:'image/jpeg',
    capturedAt:at(minute),localOnly:true,postRepairCapture:purpose==='AFTER'});
  const deps = {};
  const mod = file => load(`src/api/${file}.ts`, name => {
    if (!(name in deps)) throw Error(`unmocked ${name}`);
    return deps[name];
  });
  const protocol = mod('crewOfflineProtocol');
  const fieldBase = {schemaVersion:1, originalActorId:identity.actor, sourceDeviceId:deviceId, snapshotId:snapshot.id,
    taskId, assignmentId, taskVersion:snapshot.taskVersion, claimedFinishedAt:null, fieldAction:null, fieldStart:null,
    fieldSubmission:null, repair:null};
  const accept = {...fieldBase, originId:id(), kind:'FIELD_ACCEPT', dependencies:[], fieldAction:{reason:'accept'}};
  accept.effectId=accept.originId;
  const start = {...fieldBase, originId:id(), kind:'FIELD_START', dependencies:[accept.originId]};
  start.effectId=start.originId;
  start.fieldStart={originId:start.originId,claimedAt:at(1),deviceId};
  return { identity, projectId, taskId, repair, authority, context, facts, snapshot, source, observation, capture,
    accept, start, deps, mod, protocol };
}

test('P1 resumes a persisted prefix and seals one complete chain, with no server receipt between steps', async () => {
  const h=fixture(), {deps, mod, protocol, context, source, observation, start, accept}=h;
  accept.corePayloadHash=await protocol.fieldCoreHash(accept,sha);
  start.corePayloadHash=await protocol.fieldCoreHash(start,sha);
  let stored={...context, measurements:[{sampleId:'depth',type:'DepressionDepth',dimension:'LENGTH',unit:'mm',value:1,
    state:'KNOWN',instrument:'gauge',method:'direct',locationReason:'road marking'}],
    locationProof:{kind:'POSITION_CHECKLIST',checklist:'ROUTE_CHAINAGE_MARKINGS_CONFIRMED',
      observedRouteVersionId:h.facts.roadSectionVersionId,observedChainageMeters:1},
    captures:[h.capture('BEFORE',2)], offlineStart:{p1AuthorityId:h.authority.authorityId,operations:[accept,start]}};
  let saved, seals=0, minute=3, boot='2', stops={unstable:false};
  Object.assign(deps,{
    './crewFastTrackP1Contract':contract, './crewOfflineProtocol':protocol,'./crewApi':{},'./crewSafetyWorkflow':{crewReadGuard:()=>{}},
    './crewOfflineAdmission':{},
    '../utils/uuid':{uuidv4:id}, '../offline/checksum':{generateChecksum:sha}, './crewEvidenceCoordinates':{crewEvidenceGpsFields:()=>({})},
    './crewOfflineWorkflow':{validateRepairSnapshot:()=>h.repair},
    './crewOfflineField':{readOfflineCrewTask:async()=>source, validateLocalStart:d=>d.offlineStart.operations},
    './crewFieldDraft':{currentFieldContext:()=>context, signedCaptureReady:()=>true, loadFieldDraft:async()=>copy(stored),
      openFieldRuntime:async()=>({write:async draft=>{
        deps['./crewNormalOfflineState'].assertNormalOfflineTransition(stored,draft);
        stored=copy(draft);
      }})},
    '../offline/database':{},'../offline/upload-queue':{},'./crewRepairDraft':{},
    './crewOfflineRepair':{readOfflineRepairStopConditions:async()=>stops},
    './crewOfflineTimeAnchor':{readFastTrackP1Time:async()=>({ms:Date.parse(at(minute)),claimedAt:at(minute),
      observation:{...observation,continuityValue:boot,eventMonotonicMilliseconds:minute*60_000}})},
    './crewRepairWorkflow':{validateRepairInput:()=>{}, validateSignedRepairAssessment:()=>{}},
    '../offline/crewSignedSync':{prepareSignedFastTrackP1Batch:async (identity,projectId,registrationId,ops,_sha,guard)=>{
      await guard({getAllAsync:async()=>[{payload:JSON.stringify(stored)}]});
      seals++;
      const sourceBatchId=id();
      return saved={identity,projectId,proof:{kind:'signed-field-batch',fastTrackP1:true,sourceBatchId,registrationId,deviceId:source.deviceId},
        body:await protocol.canonicalOfflineAttached(sourceBatchId,registrationId,ops,'fixture-only',sha)};
    }},
  });
  deps['./crewNormalOfflineState']=mod('crewNormalOfflineState');
  deps['./crewNormalOfflineSource']=mod('crewNormalOfflineSource');
  const journal=mod('crewOfflineJournal');
  deps['./crewOfflineJournal']={...journal,openOfflineJournal:async()=>({list:async()=>saved?[saved]:[]})};
  const args=[h.identity,h.projectId,h.taskId];
  stops={unstable:true};
  await assert.rejects(mod('crewFastTrackP1').recordFastTrackP1Step(...args,'assessment'),/stop_conditions/);
  stops={unstable:false};
  const valid=copy(stored);
  for(const [measurements,problem] of [
    [[], 'missing'],
    [[valid.measurements[0], {...valid.measurements[0],sampleId:'duplicate'}], 'duplicate'],
    [[{...valid.measurements[0],state:'UNKNOWN',value:null}], 'unknown'],
    [[{...valid.measurements[0],unit:'cm',value:3}], 'unit'],
    [[{...valid.measurements[0],value:30}], 'range'],
  ]){
    stored={...copy(valid),measurements};
    const before=copy(stored);
    await assert.rejects(mod('crewFastTrackP1').recordFastTrackP1Step(...args,'assessment'),error=>
      error instanceof contract.FastTrackP1MeasurementError && error.message==='fast_track_offline_measurement_policy' &&
      error.problem===problem && error.rule.code==='DepressionDepth' && error.rule.unit==='mm');
    assert.deepEqual(stored,before,'a rejected assessment must not write an operation or change the draft');
  }
  stored=valid;
  await mod('crewFastTrackP1').recordFastTrackP1Step(...args,'assessment');
  minute=4;
  await mod('crewFastTrackP1').recordFastTrackP1Step(...args,'start');
  minute=5;boot='3';
  await assert.rejects(mod('crewFastTrackP1').recordFastTrackP1Step(...args,'finish'),/source_changed/);
  assert.equal(stored.offlineRepair.operations.length,2);
  boot='2';
  await mod('crewFastTrackP1').recordFastTrackP1Step(...args,'finish');
  await assert.rejects(mod('crewFastTrackP1').sealFastTrackP1(...args),/after_required/);
  stored.captures.push(h.capture('AFTER',6));
  const record=await mod('crewFastTrackP1').sealFastTrackP1(...args);
  assert.equal(await mod('crewFastTrackP1').sealFastTrackP1(...args),record);
  assert.equal(seals,1);
  assert.equal(journal.assertNormalOfflineBatch(record,stored,h.identity),stored.offlineRepair);
  const changed=copy(stored);
  changed.captures.at(-1).capturedAt=at(7);
  assert.throws(()=>journal.assertNormalOfflineBatch(record,changed,h.identity),/source_changed/);
  const {operations}=JSON.parse(record.body);
  const parts=contract.p1BatchParts(operations);
  assert.deepEqual(operations.map(o=>o.kind),['FIELD_ACCEPT','FIELD_START','REPAIR_ASSESSMENT','REPAIR_EXECUTION_START',
    'REPAIR_EXECUTION_FINISH','FIELD_SUBMISSION']);
  assert.ok(parts);
  assert.equal(parts.measurement.evidence[0].attemptChecklist,'PRE_REPAIR_CAPTURE');
  assert.equal(parts.submission.evidence[0].attemptChecklist,'POST_REPAIR_CAPTURE');
  assert.equal(parts.submission.evidence[0].fileId,null);
  assert.equal(parts.submission.startOriginId,start.originId);
  assert.deepEqual(parts.submission.measurements,parts.measurement.measurements);

  const closeout=mod('crewFastTrackP1Closeout');
  const receiptItem={originId:parts.report.originId,canonicalOriginId:parts.report.originId,kind:parts.report.kind,effectId:parts.report.effectId,
    durableAcknowledgment:true,outcome:{id:parts.report.effectId,contentHash:hex}};
  record.proof.kind='signed-field-batch';record.phase='RECONCILED';record.receipt={items:[receiptItem]};
  record.verifiedItems=[{...receiptItem,state:'COMMITTED'}];
  assert.equal(closeout.fastTrackP1AttemptPayload(record),null,'partial ACK must not open API157');
  record.verifiedItems.push({originId:parts.finish.originId,kind:parts.finish.kind,effectId:parts.finish.effectId,state:'REPLAYED'});
  assert.deepEqual(copy(closeout.fastTrackP1AttemptPayload(record)),{fieldSubmissionId:parts.report.effectId,
    expectedContentHash:hex,executionFinishId:parts.finish.effectId});

  // API096 returns the original signed declaration and the resolved binding separately.
  const declaration=parts.submission.evidence[0];
  const fileId=id(), admissionId=id(), serverBatchId=id();
  record.receipt.batchId=serverBatchId;
  const origin={...receiptItem,canonicalOriginId:parts.report.originId,state:'COMMITTED',
    admission:{id:admissionId,projectId:h.projectId,batchId:serverBatchId,sourceBatchId:record.proof.sourceBatchId,
      sourceDeviceRegistrationId:source.registrationId,originId:parts.report.originId,taskId:h.taskId,
      assignmentId:h.authority.assignmentId,snapshotId:h.snapshot.id,originalActorId:h.identity.actor,
      currentImporterId:h.identity.actor,grantId:null,status:'COMMITTED',captures:[{...declaration,
        fileId,uploadId:id(),uploadStatus:'VERIFIED',declaredSizeBytes:declaration.sizeBytes}]}};
  const detail={id:parts.report.effectId,taskId:h.taskId,rootId:parts.report.effectId,parentId:null,contentHash:hex,
    captureType:'REPAIR_CLAIM',repaired:true,readiness:'INCOMPLETE',
    missingReasons:['AFTER_ATTEMPT_BINDING_UNAVAILABLE','AFTER_CAPTURE_PROVENANCE_INSUFFICIENT'],
    evidence:[declaration],evidenceReferences:[{captureOriginId:declaration.captureOriginId,fileId,
      checksumSha256:declaration.checksumSha256,originalActorId:h.identity.actor,
      actualUploaderId:h.identity.actor,sourceDeviceId:source.deviceId,offlineAdmissionId:admissionId,grantId:null}]};
  deps['./crewApi'].getFieldSubmissionDetailReal=async()=>({data:detail});
  deps['./crewApi'].isCrewResourceId=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
  deps['./crewOfflineWorkflow'].readOfflineResource=async(_identity,project,resource,originId)=>{
    assert.deepEqual([project,resource,originId],[h.projectId,'origins',parts.report.originId]);
    return origin;
  };
  Object.assign(deps,{'../offline/upload-queue':{},'../utils/uuid':{uuidv4:id}});
  deps['./crewOfflineAdmission']=mod('crewOfflineAdmission');
  const task={id:h.taskId,projectId:h.projectId,assignedToUserId:h.identity.actor,assignmentId:h.authority.assignmentId,
    mode:'CONDITIONAL_FT',firstStartOriginId:start.originId,latestSubmissionId:parts.report.effectId,
    repairContext:{mode:'FAST_TRACK',packageId:h.repair.packageId,itemId:h.repair.itemId,bindingId:h.repair.bindingId}};
  const read=()=>mod('crewFastTrackP1Closeout').readFastTrackP1AttemptSource(h.identity,record,stored.offlineRepair,task);
  assert.deepEqual(copy(await read()),copy(closeout.fastTrackP1AttemptPayload(record)));
  const ref=detail.evidenceReferences[0];
  for(const [key,bad] of Object.entries({captureOriginId:id(),fileId:id(),checksumSha256:'b'.repeat(64),
    originalActorId:id(),actualUploaderId:id(),sourceDeviceId:id(),offlineAdmissionId:id(),grantId:id()})){
    detail.evidenceReferences=[{...ref,[key]:bad}];
    await assert.rejects(read,/repair_claim_readback_invalid/,key);
  }
  detail.evidenceReferences=[ref];
  origin.admission.captures[0].uploadStatus='VERIFYING';
  await assert.rejects(read,/repair_claim_readback_invalid/);
});

test('P1 authority pins assignment and device and does not extend the server window',()=>{
  const h=fixture(), read=()=>contract.fastTrackP1Authority(h.snapshot,h.projectId,h.identity.actor);
  assert.equal(read(),h.authority);
  assert.equal(contract.fastTrackP1MeasurementRules(h.snapshot,h.projectId,h.identity.actor),h.repair.policy.measurements);
  assert.throws(()=>contract.fastTrackP1MeasurementRules(h.snapshot,h.projectId,id()),/authority_invalid/);
  assert.equal(contract.withinP1Execution(Date.parse(at(59)),h.authority),true);
  assert.equal(contract.withinP1Execution(Date.parse(at(60)),h.authority),false);
  h.authority.deviceRegistrationId=id();
  assert.throws(read,/authority_invalid/);
  h.authority.deviceRegistrationId=h.snapshot.deviceRegistrationId;
  h.authority.syncDueAt=at(60+72*60+1);
  assert.throws(read,/authority_invalid/);
});

test('P1 continues BEFORE and AFTER from their own admissions when FIELD_ACCEPT is waiting for evidence',async()=>{
  const h=fixture(),sourceBatchId=id(),batchId=id(),reads=[],uploads=[];
  const admissionFor=(kind,capture)=>{
    const originId=id(),admissionId=id();
    const source={originId,kind,taskId:h.taskId,assignmentId:h.authority.assignmentId,
      snapshotId:h.snapshot.id,originalActorId:h.identity.actor};
    const e={captureOriginId:capture.id,fileId:null,purpose:capture.purpose,mediaType:capture.mediaType,
      checksumSha256:capture.checksum,sizeBytes:capture.size};
    const operation={...source,...(kind==='REPAIR_ASSESSMENT'?{repair:{assessment:{evidence:[e]}}}:{fieldSubmission:{evidence:[e]}})};
    const item={originId,kind,state:'PENDING_DEPENDENCY',code:'dependency_not_committed',durableAcknowledgment:false};
    const admission={id:admissionId,...source,projectId:h.projectId,batchId,sourceBatchId,
      sourceDeviceRegistrationId:h.source.registrationId,currentImporterId:h.identity.actor,grantId:null,status:'WAITING_DEPENDENCY',
      captures:[{...e,declaredSizeBytes:e.sizeBytes,sizeBytes:null,uploadId:null}]};
    return {operation,item,fresh:{...item,admission}};
  };
  const before=h.capture('BEFORE',2),after=h.capture('AFTER',12);
  const assessment=admissionFor('REPAIR_ASSESSMENT',before),report=admissionFor('FIELD_SUBMISSION',after);
  const prefix={originId:h.accept.originId,kind:'FIELD_ACCEPT',state:'PENDING_DEPENDENCY',
    code:'evidence_upload_required',durableAcknowledgment:false};
  const record={id:id(),phase:'RECEIVED',identity:h.identity,projectId:h.projectId,
    proof:{kind:'signed-field-batch',fastTrackP1:true,registrationId:h.source.registrationId,sourceBatchId},
    body:JSON.stringify({batchId:sourceBatchId,sourceDeviceRegistrationId:h.source.registrationId,
      operations:[h.accept,assessment.operation,report.operation]}),receipt:{batchId,items:[prefix,assessment.item,report.item]}};
  const draft={...h.context,captures:[before,after]},signed=record.body;
  const api=load('src/api/crewOfflineAdmission.ts',name=>({
    './crewOfflineJournal':{sameOfflinePartition:(a,b)=>a===b},'./crewSafetyWorkflow':{crewReadGuard:()=>{}},
    '../offline/upload-queue':{},'../utils/uuid':{uuidv4:id},
    './crewOfflineWorkflow':{readOfflineResource:async(_actor,_project,resource,origin)=>{
      assert.equal(resource,'origins');reads.push(origin);
      return [assessment,report].find(x=>x.item.originId===origin)?.fresh;
    }},
    './crewApi':{getFieldInspectionTaskDetailReal:async()=>({data:{assignmentId:h.authority.assignmentId}}),validateCrewTaskDetail:()=>{}},
    './crewFieldDraft':{openFieldRuntime:async()=>({read:async()=>draft,write:async()=>{}}),assertFieldContext:()=>{},
      uploadFieldCapture:async(d,index)=>uploads.push(copy(d.captures[index].offlineUpload))},
  })[name]);
  await assert.rejects(api.resumeSignedEvidence(record,{...h.identity}),/source_mismatch/);
  assert.deepEqual(reads,[]);
  await api.resumeSignedEvidence(record,h.identity);
  assert.deepEqual(reads,[assessment.item.originId,report.item.originId]);
  assert.deepEqual(uploads.map(x=>[x.batchIntentId,x.originId,x.admissionId]),
    [assessment,report].map(x=>[record.id,x.item.originId,x.fresh.admission.id]));
  assert.equal(record.body,signed);
});
