import { isCrewResourceId } from '../api/crewApi';
import { sameOfflinePartition, type OfflineJournalRecord } from '../api/crewOfflineJournal';
import type { QueueIdentity } from '../offline/upload-queue';

type TaskReference = { taskId: string; taskCode?: string; mode?: 'NORMAL' | 'MEASURE_ONLY' | 'CONDITIONAL_FT'; label: string };
type Operation = { kind?: string; taskId?: string; snapshotId?: string; assignmentId?: string; originalActorId?: string; sourceDeviceId?: string };
type Facts = { id?: string; projectId?: string; taskCode?: string; displayCode?: string; taskMode?: string; mode?: string; repair?: { mode?: string } };

/** Read-only presentation provenance. This never grants editing or sync authority. */
export function crewOfflineTaskReference(record: OfflineJournalRecord, sources: readonly OfflineJournalRecord[], owner: QueueIdentity): TaskReference | undefined {
  if (!sameOfflinePartition(record.identity, owner) || !isCrewResourceId(record.projectId) || record.proof.kind !== 'signed-field-batch' ||
      record.path !== `/projects/${record.projectId}/offline/sync`) return;
  let operations: Operation[];
  try { operations = JSON.parse(record.body).operations; } catch { return; }
  if (!Array.isArray(operations) || !operations.length) return;
  const first = operations[0];
  const field = operations.every(op => ['FIELD_ACCEPT','FIELD_START','FIELD_SUBMISSION'].includes(op?.kind ?? ''));
  const repair = operations.every(op => ['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'].includes(op?.kind ?? ''));
  if ((!field && !repair) || !isCrewResourceId(first?.taskId) || !isCrewResourceId(first.snapshotId) || !isCrewResourceId(first.assignmentId) ||
      !isCrewResourceId(record.proof.deviceId) || !isCrewResourceId(record.proof.registrationId) || operations.some(op => !op ||
        op.taskId !== first.taskId || op.snapshotId !== first.snapshotId || op.assignmentId !== first.assignmentId ||
        op.originalActorId !== owner.actor || op.sourceDeviceId !== record.proof.deviceId)) return;
  const snapshots = sources.filter(row => row.proof.kind === 'snapshot' && row.phase === 'RECONCILED' &&
    row.projectId === record.projectId && sameOfflinePartition(row.identity, record.identity) && row.identity.scope === record.identity.scope);
  const facts = snapshots.flatMap(row => {
    const receipt = row.receipt as { id?: string; taskId?: string; assignmentId?: string; originalActorId?: string; deviceRegistrationId?: string; snapshot?: Facts } | undefined;
    if (!receipt || !receipt.snapshot) return [];
    return receipt.id === first.snapshotId && receipt.taskId === first.taskId && receipt.assignmentId === first.assignmentId &&
      receipt.originalActorId === owner.actor && receipt.deviceRegistrationId === record.proof.registrationId &&
      receipt.snapshot.id === first.taskId && receipt.snapshot.projectId === record.projectId ? [receipt.snapshot] : [];
  });
  // Ambiguous retained metadata cannot name a task. Legacy identity remains usable.
  const source = facts.length === 1 ? facts[0] : undefined;
  const taskCode = source?.taskCode?.trim() || source?.displayCode?.trim() || undefined;
  const mode = field ? 'MEASURE_ONLY' : source?.repair?.mode === 'Normal' || source?.taskMode === 'NORMAL' || source?.mode === 'NORMAL' ? 'NORMAL'
    : source?.repair?.mode === 'FastTrack' || source?.taskMode === 'CONDITIONAL_FT' || source?.mode === 'CONDITIONAL_FT' ? 'CONDITIONAL_FT' : undefined;
  return { taskId: first.taskId, taskCode, mode, label: mode === 'MEASURE_ONLY' ? 'Chỉ đo kiểm'
    : mode === 'NORMAL' ? 'Sửa chữa theo kế hoạch' : mode === 'CONDITIONAL_FT' ? 'Sửa chữa nhanh' : 'Hồ sơ sửa chữa' };
}

/** Exact immutable packet, for viewing only. No command, URI or signing data escapes. */
export function crewSignedDossierPresentation(record: OfflineJournalRecord, sources: readonly OfflineJournalRecord[], owner: QueueIdentity) {
  if (!crewOfflineTaskReference(record,sources,owner)) return;
  try {
    const operations = JSON.parse(record.body).operations as {kind:string;fieldSubmission?:{measurements?:unknown[];evidence?:unknown[]};repair?:{assessment?:{measurements?:unknown[];evidence?:unknown[]}}}[];
    const payloads=operations.flatMap(op=>op.kind==='FIELD_SUBMISSION'&&op.fieldSubmission?[op.fieldSubmission]
      :op.kind==='REPAIR_ASSESSMENT'&&op.repair?.assessment?[op.repair.assessment]:[]);
    return {
      measurements:payloads.flatMap(p=>Array.isArray(p.measurements)?p.measurements:[]).flatMap(value=>{
        if(!value||typeof value!=='object')return [];
        const m=value as {type?:unknown;value?:unknown;unit?:unknown};
        const v=m.value&&typeof m.value==='object'?(m.value as {decimal?:unknown}).decimal:m.value;
        if(typeof m.type!=='string'||typeof m.unit!=='string'||!(v===null||typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&/^-?\d+(\.\d+)?$/.test(v)))return [];
        return [{type:m.type,value:v,unit:m.unit}];
      }),
      evidenceCount:payloads.reduce((sum,p)=>sum+(Array.isArray(p.evidence)?p.evidence.length:0),0),
    };
  } catch { return; }
}
