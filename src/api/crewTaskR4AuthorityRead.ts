import { isCrewResourceId } from './crewApi';
import { classifyCrewR4Error, getCrewTaskDetailR4 } from './crewTaskR4Api';
import {
  buildCrewR4AccountScope,
  openDefaultCrewR4SqlitePort,
  recordCrewR4BundleAuthority,
} from './crewTaskR4BundleStore';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';

/** Read M02 and publish its task authority before returning to a secondary entry point. */
export async function readCrewR4TaskAuthority(owner: QueueIdentity, projectId: string, taskId: string) {
  const assertCurrent = () => {
    if (owner.role !== 'REPAIR_CREW' || !sameQueueIdentity(owner)) throw Error('crew_session_changed');
  };
  assertCurrent();
  if (!isCrewResourceId(projectId) || !isCrewResourceId(taskId)) throw Error('crew_r4_response_invalid');
  const scope = buildCrewR4AccountScope({ actorId: owner.actor, environment: owner.environment, role: owner.role });
  const record = (detail: Parameters<typeof recordCrewR4BundleAuthority>[4]) =>
    recordCrewR4BundleAuthority(openDefaultCrewR4SqlitePort, scope, projectId, taskId, detail);

  const result = await getCrewTaskDetailR4(projectId, taskId).catch(async (error: unknown) => {
    const status = (error as { response?: { status?: number } } | null)?.response?.status;
    // The API client discards responses from switched sessions. A raw 401 may
    // still reach us after the interceptor signs the rejected session out.
    if (status === 401 && !currentQueueIdentity()) {
      await record('REVALIDATION_REQUIRED');
      throw error;
    }
    assertCurrent();
    if (status === 401) {
      await record('REVALIDATION_REQUIRED');
    } else if (status === 403 || classifyCrewR4Error(error).code === 'assignment_revoked') {
      await record(null);
    }
    assertCurrent();
    throw error;
  });
  assertCurrent();
  const { data } = result;
  if (!isCrewResourceId(data?.projectId) || data.projectId.toLowerCase() !== projectId.toLowerCase() ||
      !isCrewResourceId(data.taskId) || data.taskId.toLowerCase() !== taskId.toLowerCase() ||
      !isCrewResourceId(data.crewId)) {
    throw Error('crew_r4_response_invalid');
  }
  if (data.crewId.toLowerCase() !== owner.actor.toLowerCase()) {
    await record(null);
    assertCurrent();
    throw Error('assignment_revoked');
  }
  if (!Array.isArray(data.actions) || !data.actions.every(action => typeof action === 'string') ||
      typeof data.state !== 'string' || typeof data.kind !== 'string') {
    throw Error('crew_r4_response_invalid');
  }
  const persisted = await record(data);
  assertCurrent();
  if (persisted === 'UNCHANGED') throw Error('crew_r4_response_invalid');
  return result;
}
