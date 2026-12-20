import { isCrewResourceId, type CrewTask } from './crewApi';
import { readOfflineCrewTask } from './crewOfflineField';
import { readValidatedCrewEditorTask } from './crewOfflineEditorStorage';
import { openOfflineJournal, assertOfflineSourceIdentity } from './crewOfflineJournal';
import { sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';

export type SavedCrewTask = CrewTask & { signedSnapshotId?: string };
export async function signedInbox(owner: QueueIdentity): Promise<SavedCrewTask[]> {
  if (!sameQueueIdentity(owner) || owner.role !== 'REPAIR_CREW') return [];
  const source = await (await openOfflineJournal(owner)).readSource();
  const check = () => {
    assertOfflineSourceIdentity(source, owner);
    if (!sameQueueIdentity(owner)) throw Error('crew_inbox_session_changed');
  };
  check();
  const heads = new Map<string, {projectId:string;taskId:string}>();
  for (const row of source.rows) {
    if (row.proof.kind !== 'snapshot') continue;
    const taskId = source.body(row).taskId;
    if (typeof taskId === 'string' && isCrewResourceId(taskId) && isCrewResourceId(row.projectId))
      heads.set(JSON.stringify([row.projectId,taskId]),{projectId:row.projectId,taskId});
  }
  const result: SavedCrewTask[] = [];
  for (const {projectId,taskId} of heads.values()) {
    check();
    try {
      const read = await readOfflineCrewTask(owner, projectId, taskId, {source});
      const task = await readValidatedCrewEditorTask(owner, projectId, taskId, read.snapshot);
      read.assertCurrent();
      if (task.assignmentId !== read.snapshot.assignmentId || task.crewId !== owner.actor ||
          !['NewAssigned','Accepted','InProgress'].includes(read.facts.status as string)) continue;
      result.push({...task, signedSnapshotId:read.snapshot.id});
    } catch { check(); } // Invalid or revoked snapshots never become local permissions.
  }
  check();
  return result;
}
