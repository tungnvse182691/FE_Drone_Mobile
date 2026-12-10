import { getFieldSubmissionDetailReal, isCrewResourceId, type FieldTaskViewFact, type RepairAttemptSubmitInput } from './crewApi';
import { p1BatchParts } from './crewFastTrackP1Contract';
import { validateAdmissionSource } from './crewOfflineAdmission';
import { type OfflineJournalRecord } from './crewOfflineJournal';
import { type OfflineRecord } from './crewOfflineProtocol';
import { readOfflineResource, type OfflineBatchReceipt, type OfflineItemReceipt } from './crewOfflineWorkflow';
import { type NormalOfflineProgress } from './crewNormalOfflineState';
import { type RepairJournalRecord } from './crewRepairDraft';
import { crewReadGuard } from './crewSafetyWorkflow';
import type { QueueIdentity } from '../offline/upload-queue';

export function fastTrackP1AttemptPayload(record: OfflineJournalRecord): RepairAttemptSubmitInput | null {
  if (record.proof.kind !== 'signed-field-batch' || record.proof.fastTrackP1 !== true ||
      record.phase !== 'RECONCILED' || record.terminalItems?.length) return null;
  const parts = p1BatchParts(JSON.parse(record.body).operations ?? []);
  const receipt = record.receipt as OfflineBatchReceipt | undefined;
  if (!parts || !receipt || ![parts.finish, parts.report].every(op =>
    record.verifiedItems?.some(ack => ack.originId === op.originId && ack.kind === op.kind &&
      ack.effectId === op.effectId && ['COMMITTED', 'REPLAYED'].includes(ack.state)))) return null;
  const report = receipt.items.find(item => item.originId === parts.report.originId && item.kind === 'FIELD_SUBMISSION');
  const outcome = report?.outcome as OfflineRecord | undefined;
  if (!report?.durableAcknowledgment || report.effectId !== parts.report.effectId ||
      outcome?.id !== report.effectId || typeof outcome?.contentHash !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(outcome.contentHash)) return null;
  return {fieldSubmissionId:report.effectId!, expectedContentHash:outcome.contentHash,
    executionFinishId:String(parts.finish.effectId)};
}

export function matchesFastTrackP1Attempt(row: RepairJournalRecord, record: OfflineJournalRecord, p: NormalOfflineProgress) {
  const payload = fastTrackP1AttemptPayload(record);
  const { identity:i } = row;
  const command = p.operations[0];
  return !!payload && row.operation === 'attempt' && i.actor === record.identity.actor &&
    i.environment === record.identity.environment && i.projectId === record.projectId &&
    i.taskId === command.taskId && i.assignmentId === command.assignmentId && i.packageId === p.packageId &&
    i.itemId === p.itemId && i.bindingId === p.bindingId &&
    row.payload.fieldSubmissionId === payload.fieldSubmissionId &&
    row.payload.expectedContentHash === payload.expectedContentHash &&
    row.payload.executionFinishId === payload.executionFinishId;
}

export async function readFastTrackP1AttemptSource(identity: QueueIdentity, record: OfflineJournalRecord,
  p: NormalOfflineProgress, task: FieldTaskViewFact): Promise<RepairAttemptSubmitInput> {
  crewReadGuard(identity);
  const payload = fastTrackP1AttemptPayload(record);
  const parts = p1BatchParts(JSON.parse(record.body).operations ?? []);
  const ctx = task.repairContext;
  if (!parts || !payload || !p.fastTrackP1 || task.id !== parts.report.taskId || task.projectId !== record.projectId ||
    task.assignedToUserId !== identity.actor || task.assignmentId !== parts.report.assignmentId ||
    task.mode !== 'CONDITIONAL_FT' || task.firstStartOriginId !== p.firstStartId || task.latestSubmissionId !== payload.fieldSubmissionId ||
    ctx?.mode !== 'FAST_TRACK' || ctx.packageId !== p.packageId || ctx.itemId !== p.itemId || ctx.bindingId !== p.bindingId)
    throw Error('repair_claim_source_changed');
  const [{ data }, origin] = await Promise.all([
    getFieldSubmissionDetailReal(record.projectId,task.id,payload.fieldSubmissionId),
    readOfflineResource<OfflineItemReceipt>(identity,record.projectId,'origins',String(parts.report.originId)),
  ]);
  crewReadGuard(identity);
  const verified = record.verifiedItems?.find(ack => ack.originId === parts.report.originId && ack.kind === parts.report.kind);
  const invalid = (): never => { throw Error('repair_claim_readback_invalid'); };
  if (origin.originId !== parts.report.originId || origin.effectId !== payload.fieldSubmissionId ||
      origin.kind !== parts.report.kind || !origin.durableAcknowledgment || !['COMMITTED','REPLAYED'].includes(origin.state) ||
      !isCrewResourceId(origin.canonicalOriginId) || origin.canonicalOriginId !== verified?.canonicalOriginId ||
      (origin.outcome as OfflineRecord | null)?.contentHash !== payload.expectedContentHash) return invalid();
  const { admission } = validateAdmissionSource(record,origin);
  const after = parts.submission.evidence as OfflineRecord[];
  const declarations = data.evidence;
  const references = data.evidenceReferences;
  // API096 keeps the signed declaration (fileId=null) intact and lists its
  // resolved file separately. Only accept a link backed by this durable origin.
  if (data.id !== payload.fieldSubmissionId || data.taskId !== task.id || data.rootId !== data.id || data.parentId !== null ||
      data.contentHash !== payload.expectedContentHash || data.captureType !== 'REPAIR_CLAIM' || data.repaired !== true ||
      admission.status !== 'COMMITTED' || !Array.isArray(after) || !after.length ||
      declarations?.length !== after.length || references?.length !== after.length ||
      new Set(after.map(e => e.captureOriginId)).size !== after.length) return invalid();
  for (const e of after) {
    const a = declarations.find(d => d.captureOriginId === e.captureOriginId);
    const ref = references.find(r => r.captureOriginId === e.captureOriginId);
    const capture = admission.captures.find(c => c.captureOriginId === e.captureOriginId);
    if (!a || a.fileId !== e.fileId || a.purpose !== 'AFTER' || e.purpose !== 'AFTER' ||
        a.mediaType !== e.mediaType || a.checksumSha256 !== e.checksumSha256 ||
        a.attemptChecklist !== 'POST_REPAIR_CAPTURE' || e.attemptChecklist !== 'POST_REPAIR_CAPTURE' ||
        !capture || capture.uploadStatus !== 'VERIFIED' || capture.sizeBytes !== e.sizeBytes ||
        !isCrewResourceId(capture.fileId) || !ref || ref.fileId !== capture.fileId ||
        ref.checksumSha256 !== e.checksumSha256 || ref.offlineAdmissionId !== admission.id || ref.grantId !== null ||
        ref.originalActorId !== identity.actor || ref.actualUploaderId !== identity.actor ||
        ref.sourceDeviceId !== parts.report.sourceDeviceId || ref.sourceDeviceId !== record.proof.deviceId) return invalid();
  }
  return payload;
}
