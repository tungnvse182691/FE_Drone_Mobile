import type { QueueIdentity } from '../offline/upload-queue';
import type { FieldDraft } from './crewFieldDraft';
import { crewReadGuard } from './crewSafetyWorkflow';
import { discoveryRequiresOnlineStart, readOfflineCrewTask, validateLocalStart } from './crewOfflineField';
import { generateChecksum } from '../offline/checksum';
import { fastTrackP1Authority } from './crewFastTrackP1Contract';
import { fieldCoreHash, type OfflineRecord } from './crewOfflineProtocol';
import { validateRepairSnapshot } from './crewOfflineWorkflow';
import { isCrewResourceId, type FieldTaskViewFact } from './crewApi';
import { normalOfflineFinish, validateNormalOfflineProgress, type NormalOfflineProgress } from './crewNormalOfflineState';

/** Local source validation stays independent of the repair workflow/transport. */
export async function readNormalOfflineSource(identity:QueueIdentity,projectId:string,taskId:string) {
  const s=await readOfflineCrewTask(identity,projectId,taskId);crewReadGuard(identity);
  const r=validateRepairSnapshot(s.snapshot,identity);
  if(discoveryRequiresOnlineStart(s.facts)||s.facts.status!=='InProgress'||r.mode!=='Normal'||r.state!=='Assigned'||
    r.currentAssessmentId!=null||r.currentExecutionStartId!=null||r.currentExecutionFinishId!=null||
    !isCrewResourceId(r.originalCrewFirstStartId)||!isCrewResourceId(r.approvedBy)||
    typeof r.approvedPlanHash!=='string'||!r.approvedPlanHash||r.approvedPlanHash!==r.proposalPlanHash)
    throw Error('normal_offline_not_available');
  return {...s,repair:r};
}
export function normalOfflinePin(s:Awaited<ReturnType<typeof readOfflineCrewTask>>&{repair:Record<string,unknown>}):Omit<NormalOfflineProgress,'schema'|'assessmentDraft'|'operations'> {
  const r=s.repair;
  return {snapshotId:s.snapshot.id,snapshotHash:s.snapshot.contentHash,registrationId:s.registrationId,deviceId:s.deviceId,
    packageId:String(r.packageId),itemId:String(r.itemId),bindingId:String(r.bindingId),itemVersion:String(r.itemVersion),firstStartId:String(r.originalCrewFirstStartId)};
}
export function assertNormalOfflineSource(p:NormalOfflineProgress,s:Parameters<typeof normalOfflinePin>[0]) {
  const actual=normalOfflinePin(s);
  if(Object.entries(actual).some(([k,v])=>p[k as keyof typeof actual]!==v))throw Error('normal_offline_source_changed');
}
export function normalOfflineLocalClaim(draft:FieldDraft):NonNullable<FieldDraft['repairClaim']> {
  const p=draft.offlineRepair!,finish=normalOfflineFinish(draft);
  if(!finish)throw Error('repair_finish_required');
  return {finishId:String(finish.originId),executionStartId:String(finish.executionStartId),firstStartId:p.firstStartId,finishAt:String(finish.claimedAt),
    packageId:p.packageId,itemId:p.itemId,bindingId:p.bindingId,assignmentId:String(p.operations[0].assignmentId),itemVersion:p.itemVersion,
    signedFinishOriginId:String(finish.originId),timeBasis:'LOCAL_CLAIMED'};
}
export async function readFastTrackP1Source(identity:QueueIdentity,projectId:string,taskId:string,draft:FieldDraft) {
  crewReadGuard(identity);
  if(draft.scope!==identity.scope||draft.actor!==identity.actor||draft.environment!==identity.environment||
    draft.projectId!==projectId||draft.taskId!==taskId||draft.command||draft.result||draft.supplement||draft.visitObservation)
    throw Error('fast_track_offline_draft_invalid');
  const s=await readOfflineCrewTask(identity,projectId,taskId);crewReadGuard(identity);
  const authority=fastTrackP1Authority(s.snapshot,projectId,identity.actor);
  let fieldOps:OfflineRecord[]=[];
  if(s.facts.status!=='InProgress'){
    if(draft.offlineStart?.p1AuthorityId!==authority.authorityId)throw Error('offline_verified_field_start_required');
    fieldOps=validateLocalStart(draft,s,identity);
    for(const op of fieldOps)if(op.corePayloadHash!==await fieldCoreHash(op,generateChecksum))throw Error('offline_local_start_source_mismatch');
  }else if(draft.offlineStart)throw Error('offline_local_start_source_mismatch');
  crewReadGuard(identity);
  const repair:OfflineRecord={...validateRepairSnapshot(s.snapshot,identity),
    ...(fieldOps.length?{originalCrewFirstStartId:fieldOps.at(-1)!.effectId}:{})};
  if(draft.offlineRepair){
    if(JSON.stringify(draft.offlineRepair.fastTrackP1)!==JSON.stringify(authority))throw Error('fast_track_offline_authority_invalid');
    assertNormalOfflineSource(draft.offlineRepair,{...s,repair});
    validateNormalOfflineProgress(draft.offlineRepair,draft);
  }
  return {...s,repair,authority,fieldOps};
}

/** Local AFTER editing only. Submission still needs authenticated durable readback. */
export async function verifyNormalOfflineCapture(identity:QueueIdentity,draft:FieldDraft,task:FieldTaskViewFact) {
  const p=draft.offlineRepair;
  const s=p?.fastTrackP1?await readFastTrackP1Source(identity,draft.projectId,draft.taskId,draft):
    p?.fastTrack?await readFastTrackDossierSource(identity,draft.projectId,draft.taskId,p):
    await readNormalOfflineSource(identity,draft.projectId,draft.taskId);
  crewReadGuard(identity);
  if(!p||draft.actor!==identity.actor||draft.scope!==identity.scope||draft.environment!==identity.environment||
    task.id!==draft.taskId||task.projectId!==draft.projectId||task.assignedToUserId!==identity.actor||task.mode!==(p.fastTrack||p.fastTrackP1?'CONDITIONAL_FT':'NORMAL')||
    task.assignmentId!==s.snapshot.assignmentId||task.version!==s.snapshot.taskVersion||
    (!(p.fastTrackP1&&draft.offlineStart)&&task.firstStartOriginId!==p.firstStartId)||
    task.repairContext?.itemId!==p.itemId||task.repairContext.bindingId!==p.bindingId||task.repairContext.packageId!==p.packageId)throw Error('normal_offline_source_changed');
  assertNormalOfflineSource(p,s);validateNormalOfflineProgress(p,draft);
  if(JSON.stringify(draft.repairClaim)!==JSON.stringify(normalOfflineLocalClaim(draft)))throw Error('repair_claim_source_changed');
}

/** Snapshot and provenance are rechecked for later steps. The original window gates START. */
export async function readFastTrackDossierSource(identity:QueueIdentity,projectId:string,taskId:string,p:NormalOfflineProgress) {
  const s=await readOfflineCrewTask(identity,projectId,taskId);crewReadGuard(identity);
  const repair=validateRepairSnapshot(s.snapshot,identity), proof=p.fastTrack;
  if(!proof||discoveryRequiresOnlineStart(s.facts)||s.facts.status!=='InProgress'||repair.mode!=='FastTrack'||
    repair.state!=='Assigned'||repair.currentExecutionStartId!=null||repair.currentExecutionFinishId!=null||
    repair.currentAssessmentId!==proof.assessmentId||repair.authorizationId!==proof.authorizationId||
    repair.policyRevisionId!==proof.policyRevisionId||repair.policyContentHash!==proof.policyContentHash||
    (repair.policy as {isRevoked?:boolean}|null)?.isRevoked!==false)throw Error('normal_offline_source_changed');
  const result={...s,repair};
  assertNormalOfflineSource(p,result);
  return result;
}
