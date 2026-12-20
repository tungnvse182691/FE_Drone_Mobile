import { apiClient } from './client';
import { isCrewResourceId } from './crewApi';
import { readPointParent, validateFieldPoint, type FieldPoint } from './crewFieldRepairPointActions';
import { readForCrew } from './defectGroups';
import { readNotificationTarget, type MobileNotificationTarget } from './notificationsApi';
import type { QueueIdentity } from '../offline/upload-queue';

type PointSource = Extract<MobileNotificationTarget, { kind: 'crew-point-source' }>;

export function resolveCrewPointNotification(owner: QueueIdentity, noticeId: string, expected: PointSource) {
  return readForCrew(owner, undefined, async () => {
    const source = await readNotificationTarget(noticeId);
    if (source?.kind !== 'crew-point-source' || source.projectId !== expected.projectId ||
        source.pointId !== expected.pointId || source.eventCode !== expected.eventCode) throw Error('crew_notice_scope_changed');
    const { projectId, pointId } = source;
    // A legacy observation may have no v2 point. Only a matching protected detail proves this link.
    const response = await readForCrew(owner, undefined, () =>
      apiClient.get<FieldPoint>(`/projects/${projectId}/field-repair-points/${pointId}`));
    const taskId = response.data?.parentTaskId;
    const assignmentId = response.data?.assignmentId;
    if (!isCrewResourceId(taskId) || !isCrewResourceId(assignmentId)) throw Error('field_point_lineage_invalid');
    const scope = { projectId, taskId, assignmentId };
    validateFieldPoint(response.data, owner, scope, pointId, response.headers?.etag ?? null);
    await readPointParent(owner, scope);
    return { id: taskId, projectId, pointId, pointAssignmentId: assignmentId };
  });
}
