import type { QueueIdentity } from '../offline/upload-queue';
import { isCrewResourceId, type FieldTaskViewFact } from './crewApi';
import type { FieldDraft } from './crewFieldDraft';
import { normalOfflineLocalClaim } from './crewNormalOfflineSource';
import { openOfflineJournal, sameOfflinePartition, type OfflineJournalRecord } from './crewOfflineJournal';
import { signedRepairSnapshotMatches, type OfflineRecord } from './crewOfflineProtocol';
import { readOfflineResource, type OfflineBatchReceipt, type OfflineItemReceipt } from './crewOfflineWorkflow';
import { crewReadGuard } from './crewSafetyWorkflow';

const committed = (state: unknown) => state === 'COMMITTED' || state === 'REPLAYED';
const sameTime = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string' &&
  Number.isFinite(Date.parse(a)) && Date.parse(a) === Date.parse(b);

/** A bound, acknowledged signed event establishes completion independently of original-time verification. */
export function normalExecutionFinished(task: FieldTaskViewFact, actor: string, fastTrack = false): boolean {
  const ctx = task.repairContext, time = ctx?.executionTime, finish = time?.finish;
  return task.mode === (fastTrack ? 'CONDITIONAL_FT' : 'NORMAL') &&
    ctx?.mode === (fastTrack ? 'FAST_TRACK' : 'NORMAL') && task.purpose === 'PostRepair' &&
    task.assignedToUserId === actor && !!task.assignmentId && time?.assignmentId === task.assignmentId &&
    time.taskId === task.id && time.bindingId === ctx.bindingId &&
    !time.missingReasons?.includes('EXECUTION_SOURCE_MISMATCH') &&
    !!finish && isCrewResourceId(finish.effectId) && isCrewResourceId(finish.originId) &&
    finish.originalActorId === actor && finish.sync?.durableAcknowledgment === true && committed(finish.sync.state) &&
    typeof finish.serverReceivedAt === 'string' &&
    Number.isFinite(Date.parse(finish.serverReceivedAt));
}

/** Current GET task binding plus historical snapshot and durable receipt. The
 * batch's original assignment is retained even though the server version moves. */
export async function readNormalOfflineFinishClaim(identity: QueueIdentity, record: OfflineJournalRecord, draft: FieldDraft,
  task: FieldTaskViewFact): Promise<NonNullable<FieldDraft['repairClaim']>> {
  crewReadGuard(identity);
  const p = draft.offlineRepair, ctx = task.repairContext, time = ctx?.executionTime;
  if (!p || record.phase !== 'RECONCILED' || !normalExecutionFinished(task,identity.actor,!!p.fastTrack) ||
      task.id !== draft.taskId || task.projectId !== draft.projectId || task.firstStartOriginId !== p.firstStartId ||
      ctx?.packageId !== p.packageId || ctx.itemId !== p.itemId || ctx.bindingId !== p.bindingId ||
      !task.assignmentId || task.assignmentId !== p.operations[0].assignmentId) throw Error('repair_finish_required');
  const [start,finish] = p.operations.slice(-2);
  const batch = record.receipt as OfflineBatchReceipt | undefined;
  const rows = await (await openOfflineJournal(identity)).list();crewReadGuard(identity);
  const owned = rows.filter(row => row.projectId === draft.projectId && sameOfflinePartition(row.identity,identity));
  const snapshot = owned.find(row => row.phase === 'RECONCILED' && row.proof.kind === 'snapshot' &&
    (row.receipt as OfflineRecord)?.id === p.snapshotId && (row.receipt as OfflineRecord)?.contentHash === p.snapshotHash);
  const binding = {actor:identity.actor,taskId:task.id,assignmentId:task.assignmentId,packageId:p.packageId,itemId:p.itemId,bindingId:p.bindingId};
  const repair = ((snapshot?.receipt as OfflineRecord | undefined)?.snapshot as {repair?:OfflineRecord})?.repair;
  if (!snapshot || repair?.mode !== (p.fastTrack ? 'FastTrack' : 'Normal') ||
      (p.fastTrack && (record.proof.fastTrackDossier !== true || p.operations.length !== 2 ||
        repair.currentAssessmentId !== p.fastTrack.assessmentId || repair.authorizationId !== p.fastTrack.authorizationId ||
        repair.policyRevisionId !== p.fastTrack.policyRevisionId || repair.policyContentHash !== p.fastTrack.policyContentHash)) ||
      owned.some(row => row.proof.kind === 'revocation' && row.proof.registrationId === p.registrationId) ||
      (record.identity.scope !== identity.scope && !owned.some(row => row.phase === 'RECONCILED' && row.proof.kind === 'session-confirm' &&
        row.identity.scope === identity.scope && row.proof.confirmedScope === identity.scope && row.proof.registrationId === p.registrationId)))
    throw Error('repair_finish_required');
  const matches = (op: OfflineRecord, item: OfflineItemReceipt | undefined) =>
    item?.durableAcknowledgment === true && committed(item.state) && item.kind === op.kind &&
      item.originId === op.originId && item.effectId === op.effectId && item.canonicalOriginId === op.originId &&
      (item.outcome as OfflineRecord)?.id === op.effectId && (item.outcome as OfflineRecord)?.itemId === p.itemId &&
      (item.outcome as OfflineRecord)?.taskId === task.id;
  const outcomes = p.operations.map(op => {
    const item = batch?.items.find(item => matches(op,item));
    if (!item || !isCrewResourceId(batch?.batchId) ||
        !record.verifiedItems?.some(v => v.serverBatchId === batch!.batchId && v.originId === op.originId &&
          v.effectId === op.effectId && v.canonicalOriginId === op.originId && v.kind === op.kind && committed(v.state)) ||
        !signedRepairSnapshotMatches(snapshot.receipt as OfflineRecord,op,p.registrationId,binding)) throw Error('repair_finish_required');
    return item.outcome as OfflineRecord;
  });
  const [started,finished] = outcomes.slice(-2);
  const measured = outcomes[0];
  if ((!p.fastTrack && (measured.readiness !== 'READY' || measured.stage !== 'PRE_EXECUTION' || measured.firstStartId !== p.firstStartId)) ||
      started.assessmentId !== (p.fastTrack?.assessmentId ?? p.operations[0].effectId) ||
      started.firstStartId !== p.firstStartId || finished.executionStartId !== start.effectId)
    throw Error('repair_finish_required');
  for (const [event,op,outcome] of [[time?.start,start,started],[time?.finish,finish,finished]] as const) {
    if (!event || event.effectId !== op.effectId || event.originId !== op.originId || event.originalActorId !== identity.actor ||
        event.contentHash !== op.corePayloadHash || event.sync?.durableAcknowledgment !== true || !committed(event.sync.state) ||
        !sameTime(event.claimedAt,outcome.claimedAt) || !sameTime(event.serverReceivedAt,outcome.serverReceivedAt))
      throw Error('repair_finish_required');
  }
  const claim = normalOfflineLocalClaim(draft);
  const actual = await readOfflineResource<OfflineItemReceipt>(identity,draft.projectId,'origins',String(finish.originId));crewReadGuard(identity);
  const outcome = actual.outcome as OfflineRecord;
  if (!matches(finish,actual) || outcome.executionStartId !== start.effectId || outcome.verifiedOriginalAt !== null ||
      outcome.timeProvenance !== 'UNKNOWN' || !sameTime(outcome.serverReceivedAt,finished.serverReceivedAt) ||
      !sameTime(claim.finishAt,outcome.claimedAt) || Date.parse(claim.finishAt) > Date.parse(String(outcome.serverReceivedAt)))
    throw Error('repair_finish_required');
  return {...claim,itemVersion:ctx.itemVersion,timeBasis:'SIGNED_CLAIMED'};
}
