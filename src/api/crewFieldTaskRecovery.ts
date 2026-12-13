import { initDatabase, openDatabase } from '../offline/database';
import { sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { isCrewResourceId, type CrewTask } from './crewApi';
import { hasCrewAssignmentEnded } from './crewAssignmentAuthority';
import { decodeFieldDraft } from './crewFieldDraft';
import { openOfflineJournal, sameOfflinePartition, type OfflineJournalRecord } from './crewOfflineJournal';
import type { SourceSnapshot } from './crewOfflineWorkflow';
import type { OfflineRecord } from './crewOfflineProtocol';
import { crewReadGuard } from './crewSafetyWorkflow';

export type FieldTaskRecovery = {
  projectId: string;
  taskId: string;
  assignmentId: string;
  state: 'draft' | 'pending' | 'attention' | 'acknowledged';
  acceptedLocally: boolean;
  recordId?: string;
  taskCode?: string;
};

const fieldKinds = new Set(['FIELD_ACCEPT', 'FIELD_START', 'FIELD_SUBMISSION']);
const beforeStart = new Set(['NEWASSIGNED', 'ASSIGNED', 'ACCEPTED']);
const taskKey = (projectId: string, taskId: string) => JSON.stringify([projectId, taskId]);
const assignmentKey = (item: FieldTaskRecovery) => JSON.stringify([item.projectId, item.taskId, item.assignmentId]);

function fieldOperation(ops: OfflineRecord[], owner: QueueIdentity, deviceId: unknown) {
  return ops.length > 0 && isCrewResourceId(deviceId) && ops.every(op =>
    op != null && fieldKinds.has(String(op.kind)) && op.repair == null && op.originalActorId === owner.actor &&
    op.sourceDeviceId === deviceId && isCrewResourceId(op.taskId) && isCrewResourceId(op.assignmentId) &&
    isCrewResourceId(op.snapshotId) && typeof op.taskVersion === 'string' &&
    isCrewResourceId(op.originId) && op.originId === op.effectId &&
    ['taskId', 'assignmentId', 'snapshotId', 'taskVersion'].every(key => op[key] === ops[0][key]));
}

function startDependsOnAccept(ops: OfflineRecord[]) {
  const accept = ops.find(op => op.kind === 'FIELD_ACCEPT');
  const start = ops.find(op => op.kind === 'FIELD_START');
  return !!accept && !!start && Array.isArray(start.dependencies) && start.dependencies.includes(accept.originId);
}

export function signedFieldTaskSource(row: OfflineJournalRecord, owner: QueueIdentity) {
  if (row.proof.kind !== 'signed-field-batch' || !sameOfflinePartition(row.identity, owner) || !isCrewResourceId(row.projectId) ||
    row.path !== `/projects/${row.projectId}/offline/sync` || !isCrewResourceId(row.proof.registrationId)) return;
  let body: { operations?: OfflineRecord[] } | null;
  try { body = JSON.parse(row.body); } catch { return; }
  const operations = body?.operations;
  if (!Array.isArray(operations) || !fieldOperation(operations, owner, row.proof.deviceId)) return;
  return {
    taskId: operations[0].taskId as string,
    assignmentId: operations[0].assignmentId as string,
    snapshotId: operations[0].snapshotId as string,
    acceptedLocally: startDependsOnAccept(operations),
    operations,
  };
}

function fieldOperationAcknowledged(row: OfflineJournalRecord, op: OfflineRecord) {
  return row.verifiedItems?.some(item => item.originId === op.originId && item.effectId === op.effectId &&
    item.kind === op.kind && ['COMMITTED', 'REPLAYED'].includes(item.state) &&
    isCrewResourceId(item.canonicalOriginId) && Number.isFinite(Date.parse(item.serverReceivedAt)));
}

/** Only authenticated per-operation readback can trigger FIELD task refresh. */
export function fieldTaskWithNewAcknowledgment(previous: OfflineJournalRecord, latest: OfflineJournalRecord, owner: QueueIdentity) {
  if (previous.id !== latest.id || previous.body !== latest.body) return;
  const source = signedFieldTaskSource(latest, owner);
  if (source?.operations.some(op => fieldOperationAcknowledged(latest, op) && !fieldOperationAcknowledged(previous, op))) {
    return source.taskId;
  }
}

/** Device progress is display metadata only. An older signed session is
 * visible in its account partition, while the send path still revalidates it. */
export async function readCrewFieldTaskRecovery(owner: QueueIdentity, target?: { projectId: string; taskId: string },
  trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace): Promise<FieldTaskRecovery[]> {
  crewReadGuard(owner);
  const db = openDatabase();
  await initDatabase(db);
  crewReadGuard(owner);
  const rows = await (await openOfflineJournal(owner, db)).list(trace);
  crewReadGuard(owner);
  const matches = (projectId: string, taskId: unknown) => !target || (target.projectId === projectId && target.taskId === taskId);
  const result = new Map<string, FieldTaskRecovery>();
  const sealedStarts = new Set<unknown>();
  const snapshotHeads = new Map<string, OfflineJournalRecord>();
  const taskCodes = new Map<string, string>();
  const snapshotKey = (projectId: string, taskId: string, snapshotId: unknown) => JSON.stringify([projectId, taskId, snapshotId]);
  for (const row of rows) {
    if (!sameOfflinePartition(row.identity, owner) || !isCrewResourceId(row.projectId) || row.proof.kind !== 'snapshot') continue;
    const { taskId } = JSON.parse(row.body);
    if (!isCrewResourceId(taskId) || !matches(row.projectId, taskId)) continue;
    snapshotHeads.set(taskKey(row.projectId, taskId), row);
    const receipt = row.receipt as SourceSnapshot | undefined;
    const facts = receipt?.snapshot as OfflineRecord | undefined;
    if (row.phase === 'RECONCILED' && receipt?.taskId === taskId && facts?.projectId === row.projectId &&
        typeof facts.taskCode === 'string' && facts.taskCode.trim()) taskCodes.set(snapshotKey(row.projectId, taskId, receipt.id), facts.taskCode);
  }
  for (const row of rows) {
    const source = signedFieldTaskSource(row, owner);
    if (!source || !matches(row.projectId, source.taskId)) continue;
    const { taskId, assignmentId, operations, snapshotId, acceptedLocally } = source;
    const start = operations.find(op => op.kind === 'FIELD_START');
    if (start) sealedStarts.add(start.originId);
    const fullyAcknowledged = operations.every(op => fieldOperationAcknowledged(row, op));
    const attention = row.terminalItems?.length || row.phase === 'REJECTED' || row.phase === 'CONFLICT';
    if (row.phase === 'RECONCILED' && !fullyAcknowledged && !attention) continue;
    const item: FieldTaskRecovery = { projectId: row.projectId, taskId, assignmentId, recordId: row.id,
      taskCode: taskCodes.get(snapshotKey(row.projectId, taskId, snapshotId)),
      acceptedLocally,
      state: attention ? 'attention' : row.phase === 'RECONCILED' ? 'acknowledged' : 'pending' };
    const key = assignmentKey(item);
    if (item.state !== 'acknowledged' || !result.has(key)) result.set(key, item);
  }

  if (snapshotHeads.size) {
    // Use a single scoped SQLite read, even when the inbox shows several tasks.
    const prefix = target
      ? `t05b:${JSON.stringify([owner.environment, owner.actor, target.projectId, target.taskId])}`
      : `t05b:${JSON.stringify([owner.environment, owner.actor]).slice(0, -1)},`;
    const drafts = await db.getAllAsync<{ id: string; payload: string }>(
      'SELECT id,payload FROM local_draft WHERE kind=? AND substr(id,1,?)=? ORDER BY rowid', 'T05B_FIELD', prefix.length, prefix);
    crewReadGuard(owner);
    for (const entry of drafts) {
      let draft: ReturnType<typeof decodeFieldDraft>;
      try { draft = decodeFieldDraft(entry.payload); } catch { continue; }
      const local = draft.offlineStart;
      if (!local || draft.actor !== owner.actor || draft.environment !== owner.environment || draft.scope !== owner.scope ||
        !matches(draft.projectId, draft.taskId)) continue;
      const key = `t05b:${JSON.stringify([draft.environment, draft.actor, draft.projectId, draft.taskId])}`;
      const scoped = `${key}:${JSON.stringify(draft.scope)}`;
      if (entry.id !== key && entry.id !== scoped && !entry.id.startsWith(scoped + ':')) continue;
      const head = snapshotHeads.get(taskKey(draft.projectId, draft.taskId));
      if (head?.phase !== 'RECONCILED' || (!sameQueueIdentity(head.identity, owner) && !rows.some(row =>
        row.projectId === draft.projectId && row.phase === 'RECONCILED' && row.proof.kind === 'session-confirm' &&
        sameQueueIdentity(row.identity, owner) && Array.isArray(row.proof.snapshotIds) && row.proof.snapshotIds.includes(head.id)))) continue;
      const snapshot = head.receipt as SourceSnapshot | undefined;
      const facts = snapshot?.snapshot as OfflineRecord | undefined;
      const ops = local.operations;
      if (!snapshot || !facts || facts.repair != null || (facts.sourceKind === 'FIELD_OBSERVATION' && isCrewResourceId(facts.repairItemId)) ||
        snapshot.taskId !== draft.taskId || snapshot.originalActorId !== owner.actor ||
        facts.id !== draft.taskId || facts.projectId !== draft.projectId || facts.originalActorId !== owner.actor ||
        snapshot.assignmentId !== facts.assignmentId || snapshot.id !== local.snapshotId ||
        snapshot.deviceRegistrationId !== local.registrationId || !isCrewResourceId(local.registrationId) ||
        !Array.isArray(ops) || !fieldOperation(ops, owner, local.deviceId) ||
        ops.length !== (facts.status === 'NewAssigned' ? 2 : 1) || !['NewAssigned', 'Accepted'].includes(String(facts.status))) continue;
      const start = ops.at(-1)!;
      const input = start.fieldStart as OfflineRecord | undefined;
      if (start.kind !== 'FIELD_START' || start.taskId !== draft.taskId || start.assignmentId !== snapshot.assignmentId ||
        start.snapshotId !== snapshot.id || start.taskVersion !== snapshot.taskVersion || input?.originId !== start.originId ||
        input?.deviceId !== local.deviceId || !Number.isFinite(Date.parse(String(input?.claimedAt))) ||
        (ops.length === 2 && !startDependsOnAccept(ops)) || sealedStarts.has(start.originId)) continue;
      if (rows.some(row => row.projectId === draft.projectId && row.proof.kind === 'revocation' &&
        row.proof.registrationId === local.registrationId && sameOfflinePartition(row.identity, owner))) continue;
      const item: FieldTaskRecovery = { projectId: draft.projectId, taskId: draft.taskId, assignmentId: snapshot.assignmentId,
        taskCode: taskCodes.get(snapshotKey(draft.projectId, draft.taskId, snapshot.id)),
        acceptedLocally: ops.length === 2, state: 'draft' };
      if (!result.has(assignmentKey(item))) result.set(assignmentKey(item), item);
    }
  }
  const active = await Promise.all([...result.values()].map(async item =>
    await hasCrewAssignmentEnded(owner, item.projectId, item.taskId) ? null : item));
  crewReadGuard(owner);
  return active.filter((item): item is FieldTaskRecovery => item !== null);
}

export function fieldRecoveryForTask(items: readonly FieldTaskRecovery[], task: Pick<CrewTask, 'projectId' | 'id' | 'assignmentId' | 'status'> &
  Partial<Pick<CrewTask, 'rawMode' | 'isHistory'>>) {
  if (items.length === 0 || task.isHistory || ['NORMAL', 'CONDITIONAL_FT'].includes(task.rawMode ?? '')) return;
  const status = task.status.toUpperCase();
  if (!beforeStart.has(status) && status !== 'INPROGRESS') return;
  return items.find(item => item.projectId === task.projectId && item.taskId === task.id && item.assignmentId === task.assignmentId &&
    (status !== 'INPROGRESS' || item.state === 'pending' || item.state === 'attention'));
}

export const fieldRecoveryTitle = (item: FieldTaskRecovery) => item.state === 'acknowledged' ? 'Đang cập nhật trạng thái máy chủ'
  : item.state === 'attention' ? 'Hồ sơ trên thiết bị cần đối soát'
  : item.acceptedLocally ? 'Đã nhận và bắt đầu trên thiết bị' : item.state === 'draft' ? 'Đã bắt đầu trên thiết bị' : 'Đã lưu hồ sơ trên thiết bị';

export const fieldRecoverySummary = (item: FieldTaskRecovery) => ({
  draft: 'Chờ đồng bộ với máy chủ. Mở nhiệm vụ ngoại tuyến để tiếp tục lưu hồ sơ.',
  pending: 'Chờ đồng bộ với máy chủ.',
  attention: 'Mở hàng đợi để kiểm tra kết quả. Hồ sơ vẫn được giữ trên thiết bị.',
  acknowledged: 'Tải lại để xem trạng thái mới nhất từ máy chủ.',
})[item.state];

export function fieldRecoveryDestination(item: FieldTaskRecovery) {
  return item.recordId
    ? { pathname: '/(crew)/sync-details' as const, params: { section: 'queue', recordId: item.recordId } }
    : { pathname: '/(crew)/wo-detail' as const, params: { id: item.taskId, projectId: item.projectId, offline: '1' } };
}
