import { apiClient } from './client';
import { isCrewResourceId, isRepairItemVersion } from './crewApi';
import type { DiscoveryGrant } from './crewFieldDiscovery';
import type { QueueIdentity } from '../offline/upload-queue';
import { readForCrew } from './defectGroups';

export interface FieldPointScope {
  projectId: string; taskId: string; assignmentId: string;
  /** Explicit R2 opt-in. Omit this field to preserve the legacy flow-2 contract. */
  flowVersion?: 3;
  subjectKind?: 'ASSIGNED_DEFECT' | 'DISCOVERED_SOURCE';
}
export interface FieldPointSummary {
  id: string; parentTaskId: string; crewId: string; state: string; sourceState: string | null; version: string;
  subjectKind?: 'ASSIGNED_DEFECT' | 'DISCOVERED_SOURCE' | string | null;
}
export interface FieldPoint extends FieldPointSummary {
  projectId: string; assignmentId: string; flowVersion: number; sourceVersion: string | null;
  subjectKind?: 'ASSIGNED_DEFECT' | 'DISCOVERED_SOURCE' | string | null;
  defectId?: string | null; sourceId?: string | null;
  assignmentMode?: 'PROJECT_POLICY' | string | null;
  policySetId?: string | null; policySetRevisionId?: string | null;
  latestReviewId?: string | null; parentStartOriginId?: string | null;
  startOriginId?: string | null; finishOriginId?: string | null;
  evaluation?: { measurementReadiness?: string | null; fastTrackDisposition?: string | null;
    reasonCodes?: string[]; executionAdmission?: string | null } | null;
  /** Policy facts returned by the server after an assessment. Kept optional so legacy flow-2 points remain unchanged. */
  measurement?: { facts?: Record<string, unknown> | null; photos?: FieldPointPhoto[] | null; contentHash?: string | null } | null;
  subjectVersion?: { kind: string; id: string; version: string } | null;
  normalReferral?: { id: string; measuredSubmissionId?: string | null; assessmentId?: string | null;
    state?: string | null; version?: string | null; contentHash?: string | null; measurementAccepted?: boolean | null } | null;
  latestAssessmentId: string | null; latestSubmissionId: string | null;
  windowExpiresAt: string | null; startedAt: string | null; finishedAt: string | null;
  executionTimeBasis: string;
}
export type FieldPointPhotoPurpose = 'BEFORE' | 'MEASUREMENT' | 'AFTER';
export interface FieldPointPhoto {
  fileId: string; captureOriginId: string; purpose: FieldPointPhotoPurpose;
  checksumSha256: string; fileVersion: string; capturedAt: string | null;
  captureFacts?: { longitude: number; latitude: number } | null;
}
export interface FieldPointEntry {
  id: string; originId: string; actorId: string; kind: string;
  payload: Record<string, unknown>; photos: FieldPointPhoto[]; reasonCodes: string[];
}
interface FieldPointHistoryPage {
  point: FieldPoint; entries: FieldPointEntry[]; nextAfterEntryId: string | null;
}
function projectPath(scope: FieldPointScope) {
  if (![scope.projectId, scope.taskId, scope.assignmentId].every(isCrewResourceId)) throw Error('field_point_lineage_invalid');
  return `/projects/${scope.projectId}`;
}

export const fieldPointParentPath = (scope: FieldPointScope) => `${projectPath(scope)}/field-inspection-tasks/${scope.taskId}`;
const pointsPath = (scope: FieldPointScope) => `${projectPath(scope)}/field-repair-points`;
function pointPath(scope: FieldPointScope, id: string) {
  if (!isCrewResourceId(id)) throw Error('field_point_lineage_invalid');
  return `${pointsPath(scope)}/${id}`;
}

function validateSummary(item: FieldPointSummary, owner: QueueIdentity, scope: FieldPointScope) {
  if (!isCrewResourceId(item?.id) || item.parentTaskId !== scope.taskId || item.crewId !== owner.actor ||
      ![item.state].every(value => typeof value === 'string' && value.trim()) ||
      (scope.flowVersion !== 3 && !(typeof item.sourceState === 'string' && item.sourceState.trim())) ||
      !isRepairItemVersion(item.version)) throw Error('field_point_lineage_invalid');
}

export function validateFieldPoint(point: FieldPoint, owner: QueueIdentity, scope: FieldPointScope, id: string, etag?: unknown) {
  validateSummary(point, owner, scope);
  const r2 = scope.flowVersion === 3;
  const assignedPolicy = r2 && point.subjectKind === 'ASSIGNED_DEFECT';
  if (point.id !== id || point.projectId !== scope.projectId || point.assignmentId !== scope.assignmentId ||
      point.flowVersion !== (r2 ? 3 : 2) ||
      (assignedPolicy ? point.sourceVersion !== null || point.sourceState !== null : !isRepairItemVersion(point.sourceVersion)) ||
      (r2 && (!point.subjectKind || (scope.subjectKind && point.subjectKind !== scope.subjectKind))) ||
      (etag !== undefined && etag !== `"${point.version}"`)) throw Error('field_point_lineage_invalid');
  return point;
}

export async function listFieldPoints(owner: QueueIdentity, scope: FieldPointScope, signal?: AbortSignal) {
  const items = new Map<string, FieldPointSummary>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    const params: { parentTaskId: string; limit: number; cursor?: string; flowVersion?: 3 } = { parentTaskId: scope.taskId, limit: 50 };
    if (scope.flowVersion === 3) params.flowVersion = 3;
    if (cursor !== null) params.cursor = cursor;
    const response = await readForCrew(owner, signal, () => apiClient.get<{ items: FieldPointSummary[]; nextCursor: string | null }>(pointsPath(scope), { params, signal }));
    if (!Array.isArray(response.data?.items) || response.data.items.length > 50) throw Error('field_point_lineage_invalid');
    for (const item of response.data.items) {
      validateSummary(item, owner, scope);
      if (items.has(item.id)) throw Error('field_point_duplicate');
      items.set(item.id, item);
    }
    cursor = response.data.nextCursor ?? null;
    if (cursor !== null) {
      if (typeof cursor !== 'string' || !cursor.trim() || !response.data.items.length || cursor.length > 4096 || cursors.has(cursor)) throw Error('field_point_cursor_invalid');
      cursors.add(cursor);
    }
  } while (cursor !== null);
  return [...items.values()];
}

export async function readFieldPoint(owner: QueueIdentity, scope: FieldPointScope, pointId: string, signal?: AbortSignal) {
  const response = await readForCrew(owner, signal, () => apiClient.get<FieldPoint>(pointPath(scope, pointId), { signal }));
  return validateFieldPoint(response.data, owner, scope, pointId, response.headers?.etag ?? null);
}

export async function readFieldPointHistory(owner: QueueIdentity, scope: FieldPointScope, pointId: string, signal?: AbortSignal) {
  const entries = new Map<string, FieldPointEntry>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  const point = await readFieldPoint(owner, scope, pointId, signal);
  do {
    const params: { afterEntryId?: string } = cursor ? { afterEntryId: cursor } : {};
    const response = await readForCrew(owner, signal, () => apiClient.get<FieldPointHistoryPage>(`${pointPath(scope, pointId)}/history`, { params, signal }));
    const page = response.data;
    validateFieldPoint(page.point, owner, scope, pointId);
    if (page.point.version !== point.version || page.point.sourceVersion !== point.sourceVersion ||
        !Array.isArray(page.entries)) throw Error('field_point_snapshot_changed');
    for (const entry of page.entries) {
      const payload = entry?.payload as Record<string, unknown> | null;
      const r2Photos = payload && Array.isArray(payload.photos) ? payload.photos : [];
      const r2Reasons = payload && Array.isArray(payload.admissionReasons) ? payload.admissionReasons :
        (payload && Array.isArray(payload.reasonCodes) ? payload.reasonCodes : []);
      const photos = Array.isArray(entry.photos) ? entry.photos : r2Photos;
      const reasonCodes = Array.isArray(entry.reasonCodes) ? entry.reasonCodes : r2Reasons;
      if (!isCrewResourceId(entry?.id) || !isCrewResourceId(entry.originId) || !isCrewResourceId(entry.actorId) ||
          !payload || typeof payload !== 'object' || Array.isArray(payload) || !Array.isArray(photos) || !Array.isArray(reasonCodes)) throw Error('field_point_lineage_invalid');
      if (entries.has(entry.id)) throw Error('field_point_duplicate');
      entries.set(entry.id, { ...entry, photos, reasonCodes });
    }
    cursor = page.nextAfterEntryId ?? null;
    if (cursor !== null) {
      if (!page.entries.length || !isCrewResourceId(cursor) || cursors.has(cursor)) throw Error('field_point_cursor_invalid');
      cursors.add(cursor);
    }
  } while (cursor !== null);
  return { point, entries: [...entries.values()] };
}

export async function listFieldPointGrants(owner: QueueIdentity, scope: FieldPointScope, signal?: AbortSignal) {
  if (scope.flowVersion === 3) return [] as DiscoveryGrant[];
  const { data } = await readForCrew(owner, signal, () => apiClient.get<{ flowVersion: number; executionMode: string; grant: DiscoveryGrant }[]>(
    `${fieldPointParentPath(scope)}/point-execution-grants`, { signal }));
  if (!Array.isArray(data) || data.some(({ flowVersion, executionMode, grant }) =>
    flowVersion !== 2 || executionMode !== 'CONDITIONAL_FT' || !isCrewResourceId(grant?.id) ||
    grant.parentAssignmentId !== scope.assignmentId || grant.crewId !== owner.actor ||
    !isRepairItemVersion(grant.version) || !isCrewResourceId(grant.segmentId) ||
    !isCrewResourceId(grant.scope?.routeVersionId) || !Array.isArray(grant.measurements) ||
    !Array.isArray(grant.stopConditions))) throw Error('field_point_lineage_invalid');
  return data.map(item => item.grant);
}
