import { getFieldInspectionTaskDetailReal, isCrewResourceId, validateCrewTaskDetail } from './crewApi';
import { sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { useAuthStore } from '../store/auth';

/** Read a current assignment without modifying local recovery authority. */
export async function readAssignedCrewInspectionTask(owner: QueueIdentity, projectId: string, taskId: string) {
  let sessionChanged = false;
  const check = () => {
    if (sessionChanged || owner.role !== 'REPAIR_CREW' || !sameQueueIdentity(owner)) throw Error('crew_task_read_superseded');
  };
  check();
  const unsubscribe = useAuthStore.subscribe(() => {
    if (!sameQueueIdentity(owner)) sessionChanged = true;
  });
  try {
    const result = await getFieldInspectionTaskDetailReal(projectId, taskId, undefined, { trackAssignmentEnd: false })
      .finally(check);
    if (!/^"[A-Za-z0-9+/]{11}="$/.test(result.etag)) throw Error('crew_version_or_identity_invalid');
    validateCrewTaskDetail(result.data, result.etag, projectId, taskId, owner.actor);
    if (!isCrewResourceId(result.data.assignmentId)) throw Error('crew_identity_invalid');
    return { ...result, assignmentId: result.data.assignmentId };
  } finally {
    unsubscribe();
  }
}
