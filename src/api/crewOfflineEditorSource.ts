import { openDatabase, initDatabase } from '../offline/database';
import { sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { isCrewResourceId, validateCrewTaskDetail, type CrewTask } from './crewApi';
import { readOfflineCrewTask, type OfflineTaskReadOperation } from './crewOfflineField';
import { CREW_EDITOR_SOURCE_KIND, CREW_POINT_SOURCE_KIND, crewEditorSourceKey, readValidatedCrewEditorTask } from './crewOfflineEditorStorage';
import { crewAssignmentEndRevision, hasCrewAssignmentEnded } from './crewAssignmentAuthority';
import { openOfflineJournal } from './crewOfflineJournal';
import type { CrewTaskOpenTrace } from '../utils/crewTaskOpenTrace';

const activeRetains = new Map<string, symbol>();

/** API-080 is retained for editing after a transport failure. It never grants
 * server mutation authority; the signed producer still reads its own snapshot. */
export async function retainCrewEditorSource(identity: QueueIdentity, task: CrewTask, signal?: AbortSignal, trace?: CrewTaskOpenTrace): Promise<boolean> {
  return retainSource(identity, task, undefined, signal, trace);
}

export function retainCrewPointTaskSource(identity: QueueIdentity, task: CrewTask, snapshotId: string) {
  if (!snapshotId) throw Error('crew_editor_snapshot_changed');
  return retainSource(identity, task, snapshotId);
}

async function retainSource(identity: QueueIdentity, task: CrewTask, pointSnapshotId?: string, signal?: AbortSignal, trace?: CrewTaskOpenTrace): Promise<boolean> {
  if (!sameQueueIdentity(identity) || identity.role !== 'REPAIR_CREW' || !task.detail || !task.etag ||
      !isCrewResourceId(task.projectId) || !isCrewResourceId(task.id)) throw Error('crew_editor_source_invalid');
  validateCrewTaskDetail(task.detail, task.etag, task.projectId, task.id, identity.actor);
  const id = crewEditorSourceKey(identity, task.projectId, task.id, !!pointSnapshotId);
  const kind = pointSnapshotId ? CREW_POINT_SOURCE_KIND : CREW_EDITOR_SOURCE_KIND;
  signal?.throwIfAborted();
  const generation = Symbol();
  const revision = crewAssignmentEndRevision(identity, task.projectId, task.id);
  activeRetains.set(id, generation);
  const guard = () => {
    signal?.throwIfAborted();
    if (!sameQueueIdentity(identity)) throw Error('crew_editor_session_changed');
    if (activeRetains.get(id) !== generation) throw Error('crew_editor_retain_superseded');
    if (revision !== crewAssignmentEndRevision(identity, task.projectId, task.id)) throw Error('field_assignment_reassigned');
  };
  try {
    const fence = await (await openOfflineJournal(identity)).readEditorSourceFence(trace);
    guard();
    const source = await readOfflineCrewTask(identity, task.projectId, task.id, { source: fence.source }, trace, pointSnapshotId ? 'display' : 'task');
    guard();
    if ((pointSnapshotId && (source.facts.fieldPointAuthority == null || source.snapshot.id !== pointSnapshotId ||
        source.facts.status !== task.detail.status)) || task.detail.version !== source.snapshot.taskVersion ||
        task.detail.assignmentId !== source.snapshot.assignmentId ||
        task.detail.assignedToUserId !== source.snapshot.originalActorId) throw Error('crew_editor_snapshot_changed');

    const db = openDatabase();
    await initDatabase(db);
    guard();
    // GPS references belong to the live read and are not a saved editor input.
    const editorTask = { ...task, detail: { ...task.detail, locationReferences: undefined } };
    const payload = JSON.stringify({ identity, task: editorTask, snapshotId: source.snapshot.id });
    let changed = false;
    const endTransaction = trace?.begin('sqlite-retain-transaction');
    await db.withExclusiveTransactionAsync(async tx => {
      guard();
      if (await hasCrewAssignmentEnded(identity, task.projectId, task.id, tx)) throw Error('field_assignment_reassigned');
      await fence.assertUnchanged(tx);
      guard();
      const row = await tx.getFirstAsync<{ payload: string }>('SELECT payload FROM local_draft WHERE id=? AND kind=?', id, kind);
      guard();
      if (row?.payload === payload) return;
      const now = new Date().toISOString();
      const result = await tx.runAsync(`INSERT INTO local_draft (id,kind,payload,created_at,updated_at) VALUES (?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at WHERE local_draft.kind=excluded.kind`,
        id, kind, payload, now, now);
      guard();
      if (result.changes !== 1) throw Error('crew_editor_storage_conflict');
      changed = true;
    }).finally(() => endTransaction?.());
    guard();
    return changed;
  } finally {
    if (activeRetains.get(id) === generation) activeRetains.delete(id);
  }
}

/** Only the exact authenticated actor/session/environment and current reconciled
 * snapshot may reopen the saved editor. A stale task version cannot be used. */
export async function readCrewEditorSource(identity: QueueIdentity, projectId: string, taskId: string, operation?: OfflineTaskReadOperation, trace?: CrewTaskOpenTrace): Promise<CrewTask> {
  if (!sameQueueIdentity(identity) || identity.role !== 'REPAIR_CREW' ||
      !isCrewResourceId(projectId) || !isCrewResourceId(taskId)) throw Error('crew_editor_session_changed');
  const source = await readOfflineCrewTask(identity, projectId, taskId, operation, trace);
  const task = await readValidatedCrewEditorTask(identity, projectId, taskId, source.snapshot);
  source.assertCurrent();
  return task;
}
