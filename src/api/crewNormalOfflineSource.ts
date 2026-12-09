import type { QueueIdentity } from '../offline/upload-queue';
import type { FieldDraft } from './crewFieldDraft';
import { crewReadGuard } from './crewSafetyWorkflow';
import { discoveryRequiresOnlineStart, readOfflineCrewTask } from './crewOfflineField';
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
export function normalOfflinePin(s:Awaited<ReturnType<typeof readNormalOfflineSource>>):Omit<NormalOfflineProgress,'schema'|'assessmentDraft'|'operations'> {
  const r=s.repair;
  return {snapshotId:s.snapshot.id,snapshotHash:s.snapshot.contentHash,registrationId:s.registrationId,deviceId:s.deviceId,
    packageId:String(r.packageId),itemId:String(r.itemId),bindingId:String(r.bindingId),itemVersion:String(r.itemVersion),firstStartId:String(r.originalCrewFirstStartId)};
}
export function assertNormalOfflineSource(p:NormalOfflineProgress,s:Awaited<ReturnType<typeof readNormalOfflineSource>>) {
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
/** Local AFTER editing only. Submission still needs authenticated durable readback. */
export async function verifyNormalOfflineCapture(identity:QueueIdentity,draft:FieldDraft,task:FieldTaskViewFact) {
  const s=await readNormalOfflineSource(identity,draft.projectId,draft.taskId);crewReadGuard(identity);
  const p=draft.offlineRepair;
  if(!p||draft.actor!==identity.actor||draft.scope!==identity.scope||draft.environment!==identity.environment||
    task.id!==draft.taskId||task.projectId!==draft.projectId||task.assignedToUserId!==identity.actor||task.mode!=='NORMAL'||
    task.assignmentId!==s.snapshot.assignmentId||task.version!==s.snapshot.taskVersion||task.firstStartOriginId!==p.firstStartId||
    task.repairContext?.itemId!==p.itemId||task.repairContext.bindingId!==p.bindingId||task.repairContext.packageId!==p.packageId)throw Error('normal_offline_source_changed');
  assertNormalOfflineSource(p,s);validateNormalOfflineProgress(p,draft);
  if(JSON.stringify(draft.repairClaim)!==JSON.stringify(normalOfflineLocalClaim(draft)))throw Error('repair_claim_source_changed');
}
