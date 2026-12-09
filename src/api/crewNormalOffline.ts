import { readNormalOfflineSource as source, normalOfflinePin as pin, assertNormalOfflineSource as matches, normalOfflineLocalClaim as localClaim } from './crewNormalOfflineSource';
export { verifyNormalOfflineCapture } from './crewNormalOfflineSource';
import type { QueueIdentity } from '../offline/upload-queue';
import { crewReadGuard } from './crewSafetyWorkflow';
import { currentFieldContext, openFieldRuntime, loadFieldDraft, signedCaptureReady, prepareFieldRepairClaim, uploadAndSubmitFieldDraft, reconcileFieldDraft } from './crewFieldDraft';
import { openOfflineJournal, sameOfflinePartition } from './crewOfflineJournal';
import { validateRepairInput, validateSignedRepairAssessment, prepareRepairAttempt, dispatchRepair, readRepairHistory } from './crewRepairWorkflow';
import { crewEvidenceGpsFields } from './crewEvidenceCoordinates';
import { repairCoreHash, serializeOfflineOperation, type OfflineRecord } from './crewOfflineProtocol';
import { generateChecksum } from '../offline/checksum';
import { uuidv4 } from '../utils/uuid';
import { prepareSignedRepairBatch, sendSignedFieldIntent } from '../offline/crewSignedSync';
import { recoverAndDownloadCrewOfflineTask } from './crewOfflinePreparation';
import { currentRepairIdentity } from './crewRepairDraft';
import { normalOfflineFinish, validateNormalOfflineProgress } from './crewNormalOfflineState';

async function load(identity:QueueIdentity,projectId:string,taskId:string,allowSubmitted=false) {
  crewReadGuard(identity);
  const context=currentFieldContext(projectId,taskId);
  if(!context||context.scope!==identity.scope||context.actor!==identity.actor||context.environment!==identity.environment)throw Error('field_session_changed');
  const runtime=await openFieldRuntime(context),draft=await loadFieldDraft(context,runtime);crewReadGuard(identity);
  if((!allowSubmitted&&(draft.command||draft.result))||draft.supplement||draft.offlineStart||draft.visitObservation)throw Error('normal_offline_not_available');
  return {runtime,draft};
}
async function noPacket(identity:QueueIdentity,projectId:string,taskId:string) {
  const rows=await (await openOfflineJournal(identity)).list();crewReadGuard(identity);
  if(rows.some(r=>r.projectId===projectId&&r.proof.kind==='signed-field-batch'&&sameOfflinePartition(r.identity,identity)&&
    (JSON.parse(r.body).operations as OfflineRecord[]).some(op=>op.taskId===taskId&&String(op.kind).startsWith('REPAIR_'))))
    throw Error('offline_repair_pending_reconciliation');
}
/** Each tap is persisted by the existing session-scoped draft CAS. No network call or signature here. */
export async function recordNormalOfflineStep(identity:QueueIdentity,projectId:string,taskId:string,step:'assessment'|'start'|'finish') {
  const claimedAt=new Date().toISOString();
  const s=await source(identity,projectId,taskId);await noPacket(identity,projectId,taskId);
  const {runtime,draft}=await load(identity,projectId,taskId);crewReadGuard(identity);
  const p=draft.offlineRepair;
  if(p){validateNormalOfflineProgress(p,draft);matches(p,s);}
  const index=step==='assessment'?0:step==='start'?1:2;
  if((p?.operations.length??0)!==index||index===0&&draft.repairClaim)throw Error('normal_offline_step_invalid');
  const originId=uuidv4();
  let input:OfflineRecord;
  if(step==='assessment') {
    const captures=draft.captures;
    if(!captures.some(c=>c.purpose==='BEFORE')||captures.some(c=>c.purpose==='AFTER'||!signedCaptureReady(c)))throw Error('repair_verified_evidence_required');
    input={originId,fieldFirstStartId:s.repair.originalCrewFirstStartId,deviceId:s.deviceId,measurements:draft.measurements,
      evidence:captures.map(c=>({captureOriginId:c.id,fileId:c.upload?.fileId??null,purpose:c.purpose,sizeBytes:c.size,
        checksumSha256:c.checksum,mediaType:c.mediaType,capturedAt:c.capturedAt,...crewEvidenceGpsFields(c.coordinates)})),locationProof:draft.locationProof};
    validateSignedRepairAssessment(input);
    input.measurements=draft.measurements.map(m=>({...m,value:m.value===null?null:{decimal:String(m.value)}}));
  } else {
    input=step==='start'?{originId,fieldFirstStartId:s.repair.originalCrewFirstStartId,assessmentId:p!.operations[0].originId,claimedAt,deviceId:s.deviceId,monotonicMilliseconds:null,bootId:null}
      :{originId,executionStartId:p!.operations[1].originId,claimedAt,deviceId:s.deviceId,monotonicMilliseconds:null,bootId:null};
    validateRepairInput(step,input);
  }
  const kind=['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'][index];
  const op:OfflineRecord={schemaVersion:1,originId,effectId:originId,kind,originalActorId:identity.actor,sourceDeviceId:s.deviceId,
    snapshotId:s.snapshot.id,taskId,assignmentId:s.snapshot.assignmentId,taskVersion:s.snapshot.taskVersion,
    dependencies:index?[p!.operations[index-1].originId]:[],claimedFinishedAt:step==='finish'?claimedAt:null,
    fieldAction:null,fieldStart:null,fieldSubmission:null,
    repair:{resourceId:s.repair.itemId,action:step==='assessment'?'assessment':`execution-${step}`,assessment:null,start:null,finish:null,[step]:input}};
  op.corePayloadHash=await repairCoreHash(op,generateChecksum);crewReadGuard(identity);
  if(!p)draft.offlineRepair={schema:1,...pin(s),assessmentDraft:JSON.stringify({measurements:draft.measurements,locationProof:draft.locationProof,captures:draft.captures}),operations:[op]};
  else p.operations.push(op);
  validateNormalOfflineProgress(draft.offlineRepair!,draft);
  if(step==='finish')draft.repairClaim=localClaim(draft);
  await runtime.write(draft);crewReadGuard(identity);
  return draft;
}
/** Seal exactly once after all physical events. Persistence guard shares the journal INSERT transaction. */
export async function sealNormalOfflineRepair(identity:QueueIdentity,projectId:string,taskId:string) {
  const {draft}=await load(identity,projectId,taskId,true),p=draft.offlineRepair;
  if(!p||!normalOfflineFinish(draft))throw Error('normal_offline_after_required');
  const rows=await (await openOfflineJournal(identity)).list();crewReadGuard(identity);
  const existing=rows.find(row=>row.projectId===projectId&&row.proof.kind==='signed-field-batch'&&row.identity.scope===draft.scope&&sameOfflinePartition(row.identity,identity)&&
    sameOperations(JSON.parse(row.body).operations,p.operations));
  if(existing)return existing;
  if(!draft.captures.some(c=>c.purpose==='AFTER')||draft.captures.some(c=>!signedCaptureReady(c)))throw Error('normal_offline_after_required');
  const s=await source(identity,projectId,taskId);matches(p,s);
  const expected=JSON.stringify(draft);
  return prepareSignedRepairBatch(identity,projectId,p.registrationId,p.operations,generateChecksum,undefined,false,async tx=>{
    const current=await tx.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind=?','T05B_FIELD');crewReadGuard(identity);
    if(!current.some(row=>row.payload===expected))throw Error('offline_journal_cas_failed');
    return ()=>crewReadGuard(identity);
  });
}
function sameOperations(actual:OfflineRecord[],expected:OfflineRecord[]) {
  return Array.isArray(actual)&&actual.length===expected.length&&expected.every(op=>actual.some(v=>v.originId===op.originId&&serializeOfflineOperation(v)===serializeOfflineOperation(op)));
}

/** Explicit online sync, reusing immutable batch/upload/FIELD/intake journals at every retry boundary. */
export async function syncNormalOfflineDossier(identity:QueueIdentity,projectId:string,taskId:string) {
  const context=currentFieldContext(projectId,taskId);
  if(!context)throw Error('field_session_changed');
  const record=await sealNormalOfflineRepair(identity,projectId,taskId);
  const synced=await sendSignedFieldIntent(record,identity);crewReadGuard(identity);
  if(synced.phase!=='RECONCILED')return {record:synced,submitted:false};
  const runtime=await openFieldRuntime(context);
  let draft=await loadFieldDraft(context,runtime);crewReadGuard(identity);
  if(!draft.command) {
    await recoverAndDownloadCrewOfflineTask(identity,projectId,taskId,undefined,true);crewReadGuard(identity);
    draft=await prepareFieldRepairClaim(context,runtime);crewReadGuard(identity);
    draft=await uploadAndSubmitFieldDraft(draft,runtime);crewReadGuard(identity);
  } else if(draft.command.phase!=='confirmed') {
    draft=await reconcileFieldDraft(context,true,draft.command.key);crewReadGuard(identity);
  }
  if(draft.command?.phase!=='confirmed')return {record:synced,submitted:false};
  const repairIdentity=currentRepairIdentity(projectId,taskId);
  if(!repairIdentity)throw Error('repair_session_changed');
  const history=await readRepairHistory(repairIdentity);crewReadGuard(identity);
  const prior=history.filter(row=>row.operation==='attempt').at(-1);
  if(prior?.phase==='CONFIRMED')return {record:synced,submitted:true};
  const attempt=prior??await prepareRepairAttempt(repairIdentity);crewReadGuard(identity);
  const result=await dispatchRepair(repairIdentity,attempt.key);crewReadGuard(identity);
  return {record:synced,submitted:result.phase==='CONFIRMED'};
}
