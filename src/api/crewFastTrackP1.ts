import type { QueueIdentity } from '../offline/upload-queue';
import { generateChecksum } from '../offline/checksum';
import { prepareSignedFastTrackP1Batch } from '../offline/crewSignedSync';
import { uuidv4 } from '../utils/uuid';
import { crewEvidenceGpsFields } from './crewEvidenceCoordinates';
import { currentFieldContext, loadFieldDraft, openFieldRuntime, signedCaptureReady, type FieldCapture, type FieldDraft } from './crewFieldDraft';
import { assertFastTrackP1Inputs, p1BatchParts, withinP1Execution } from './crewFastTrackP1Contract';
import { openOfflineJournal, sameOfflineOperations, sameOfflinePartition } from './crewOfflineJournal';
import { readOfflineRepairStopConditions } from './crewOfflineRepair';
import { fieldCoreHash, parseOfflineAttachedPreservingDecimals, repairCoreHash, type OfflineRecord } from './crewOfflineProtocol';
import { readFastTrackP1Time } from './crewOfflineTimeAnchor';
import { readFastTrackP1Source, normalOfflineLocalClaim, normalOfflinePin } from './crewNormalOfflineSource';
import { normalOfflineFinish, validateNormalOfflineProgress } from './crewNormalOfflineState';
import { validateRepairInput, validateSignedRepairAssessment } from './crewRepairWorkflow';
import { crewReadGuard } from './crewSafetyWorkflow';

function evidence(c:FieldCapture,checklist:string|null) {
  if(!signedCaptureReady(c)||c.localOnly!==true||c.upload||c.uploadAttempt||c.offlineUpload||
    (c.purpose==='AFTER'&&!c.postRepairCapture))throw Error('repair_verified_evidence_required');
  return {captureOriginId:c.id,fileId:null,purpose:c.purpose,sizeBytes:c.size,checksumSha256:c.checksum,
    mediaType:c.mediaType,capturedAt:c.capturedAt,attemptChecklist:checklist,...crewEvidenceGpsFields(c.coordinates)};
}

function operation(identity:QueueIdentity,s:Awaited<ReturnType<typeof readFastTrackP1Source>>,kind:string,
  previous:OfflineRecord|undefined,schemaVersion=1):OfflineRecord {
  const originId=uuidv4();
  return {schemaVersion,originId,effectId:originId,kind,originalActorId:identity.actor,sourceDeviceId:s.deviceId,
    snapshotId:s.snapshot.id,taskId:s.snapshot.taskId,assignmentId:s.snapshot.assignmentId,taskVersion:s.snapshot.taskVersion,
    dependencies:previous?[previous.originId]:[],corePayloadHash:'',claimedFinishedAt:null,fieldAction:null,
    fieldStart:null,fieldSubmission:null,repair:null};
}

async function localDraft(identity:QueueIdentity,projectId:string,taskId:string) {
  const context=currentFieldContext(projectId,taskId);
  if(!context||context.scope!==identity.scope||context.actor!==identity.actor||context.environment!==identity.environment)
    throw Error('field_session_changed');
  const runtime=await openFieldRuntime(context),draft=await loadFieldDraft(context,runtime);crewReadGuard(identity);
  return {runtime,draft};
}

export async function recordFastTrackP1Step(identity:QueueIdentity,projectId:string,taskId:string,step:'assessment'|'start'|'finish',stopBinding?:string) {
  const {draft,runtime}=await localDraft(identity,projectId,taskId),p=draft.offlineRepair;
  const s=await readFastTrackP1Source(identity,projectId,taskId,draft);
  const index=step==='assessment'?0:step==='start'?1:2;
  if((p?.operations.length??0)!==index||draft.repairClaim)throw Error('fast_track_offline_step_invalid');
  const clock=await readFastTrackP1Time(identity,projectId,s.registrationId,s.deviceId);crewReadGuard(identity);
  if(!clock)throw Error('fast_track_offline_time_anchor_required');
  if(!withinP1Execution(clock.ms,s.authority)||!withinP1Execution(Date.parse(clock.claimedAt),s.authority))
    throw Error('fast_track_offline_execution_expired');
  const op=operation(identity,s,['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'][index],
    p?.operations.at(-1)??s.fieldOps.at(-1),index?2:1);
  const fieldFirstStartId=s.repair.originalCrewFirstStartId;
  let input:OfflineRecord;
  const beforeTimes=draft.captures.filter(c=>c.purpose==='BEFORE').map(c=>Date.parse(c.capturedAt??''));
  if(step!=='finish'&&(!beforeTimes.length||beforeTimes.some(at=>!(at>=Date.parse(s.authority.issuedAt)&&at<=clock.ms))))
    throw Error('fast_track_offline_before_time_invalid');
  if(step==='assessment'){
    const stops=await readOfflineRepairStopConditions(identity,projectId,taskId,stopBinding);
    const stopConditions=stops??{};
    assertFastTrackP1Inputs(s.facts,s.repair,draft.measurements,draft.locationProof,stopConditions);
    if(draft.captures.some(c=>!['BEFORE','MEASUREMENT'].includes(c.purpose)))throw Error('repair_verified_evidence_required');
    input={originId:op.originId,fieldFirstStartId,deviceId:s.deviceId,measurements:draft.measurements,
      evidence:draft.captures.map(c=>evidence(c,c.purpose==='BEFORE'?'PRE_REPAIR_CAPTURE':null)),locationProof:draft.locationProof,stopConditions};
    validateSignedRepairAssessment(input);
    input.measurements=draft.measurements.map(m=>({...m,value:m.value===null?null:{decimal:String(m.value)}}));
  }else{
    input={originId:op.originId,deviceId:s.deviceId,claimedAt:clock.claimedAt,monotonicMilliseconds:null,bootId:null,
      ...(step==='start'?{fieldFirstStartId,assessmentId:p!.operations[0].effectId}:{executionStartId:p!.operations[1].effectId})};
    validateRepairInput(step,input);
    op.timeObservation=clock.observation;
    if(step==='finish')op.claimedFinishedAt=clock.claimedAt;
  }
  op.repair={resourceId:s.repair.itemId,action:step==='assessment'?'assessment':`execution-${step}`,
    assessment:null,start:null,finish:null,[step]:input};
  op.corePayloadHash=await repairCoreHash(op,generateChecksum);crewReadGuard(identity);
  if(p)p.operations.push(op);
  else draft.offlineRepair={schema:1,...normalOfflinePin(s),fastTrackP1:s.authority,operations:[op],
    assessmentDraft:JSON.stringify({measurements:draft.measurements,locationProof:draft.locationProof,captures:draft.captures})};
  validateNormalOfflineProgress(draft.offlineRepair!,draft);
  if(step==='finish')draft.repairClaim=normalOfflineLocalClaim(draft);
  await runtime.write(draft);crewReadGuard(identity);
  return draft;
}

export async function sealFastTrackP1(identity:QueueIdentity,projectId:string,taskId:string) {
  const {draft}=await localDraft(identity,projectId,taskId),p=draft.offlineRepair;
  const finish=normalOfflineFinish(draft);
  if(!p?.fastTrackP1||!finish||JSON.stringify(draft.repairClaim)!==JSON.stringify(normalOfflineLocalClaim(draft)))
    throw Error('fast_track_offline_step_invalid');
  const rows=await (await openOfflineJournal(identity)).list();crewReadGuard(identity);
  const existing=rows.find(row=>row.projectId===projectId&&row.proof.fastTrackP1===true&&row.identity.scope===draft.scope&&
    sameOfflinePartition(row.identity,identity)&&sameOfflineOperations(
      (parseOfflineAttachedPreservingDecimals(row.body).operations as OfflineRecord[]).slice(0,-1),
      [...(draft.offlineStart?.operations??[]),...p.operations]));
  if(existing)return existing;
  const s=await readFastTrackP1Source(identity,projectId,taskId,draft);
  const after=draft.captures.filter(c=>c.purpose==='AFTER');
  if(!after.length||after.some(c=>!(Date.parse(c.capturedAt??'')>=Date.parse(String(finish.claimedAt)))))
    throw Error('normal_offline_after_required');
  const assessment=(p.operations[0].repair as OfflineRecord).assessment as OfflineRecord;
  const report=operation(identity,s,'FIELD_SUBMISSION',p.operations.at(-1));
  report.fieldSubmission={originId:report.originId,startOriginId:p.firstStartId,parentSubmissionId:null,
    measurements:assessment.measurements,evidence:after.map(c=>evidence(c,'POST_REPAIR_CAPTURE')),
    locationProof:assessment.locationProof,captureType:'REPAIR_CLAIM',repaired:true,unrepairedReason:null,deviceId:s.deviceId};
  report.corePayloadHash=await fieldCoreHash(report,generateChecksum);crewReadGuard(identity);
  const operations=[...s.fieldOps,...p.operations,report];
  if(!p1BatchParts(operations))throw Error('fast_track_offline_batch_invalid');
  const expected=JSON.stringify(draft);
  return prepareSignedFastTrackP1Batch(identity,projectId,p.registrationId,operations,generateChecksum,async tx=>{
    const current=await tx.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind=?','T05B_FIELD');crewReadGuard(identity);
    if(!current.some(row=>row.payload===expected))throw Error('offline_journal_cas_failed');
    return ()=>crewReadGuard(identity);
  });
}
