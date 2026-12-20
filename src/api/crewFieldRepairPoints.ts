import { apiClient } from './client';
import { isCrewResourceId, isRepairItemVersion } from './crewApi';
import type { DiscoveryGrant } from './crewFieldDiscovery';
import type { QueueIdentity } from '../offline/upload-queue';
import { readForCrew } from './defectGroups';

export interface FieldPointScope { projectId: string; taskId: string; assignmentId: string }
export interface FieldPointSummary {
  id: string; parentTaskId: string; crewId: string; state: string; sourceState: string; version: string;
}
export interface FieldPoint extends FieldPointSummary {
  projectId: string; assignmentId: string; flowVersion: number; sourceVersion: string;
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
      ![item.state, item.sourceState].every(value => typeof value === 'string' && value.trim()) ||
      !isRepairItemVersion(item.version)) throw Error('field_point_lineage_invalid');
}

export function validateFieldPoint(point: FieldPoint, owner: QueueIdentity, scope: FieldPointScope, id: string, etag?: unknown) {
  validateSummary(point, owner, scope);
  if (point.id !== id || point.projectId !== scope.projectId || point.assignmentId !== scope.assignmentId ||
      point.flowVersion !== 2 || !isRepairItemVersion(point.sourceVersion) ||
      (etag !== undefined && etag !== `"${point.version}"`)) throw Error('field_point_lineage_invalid');
  return point;
}

export async function listFieldPoints(owner: QueueIdentity, scope: FieldPointScope, signal?: AbortSignal) {
  const items = new Map<string, FieldPointSummary>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    const params: { parentTaskId: string; limit: number; cursor?: string } = { parentTaskId: scope.taskId, limit: 50 };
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
      if (!isCrewResourceId(entry?.id) || !isCrewResourceId(entry.originId) || !isCrewResourceId(entry.actorId) ||
          !entry.payload || typeof entry.payload !== 'object' || Array.isArray(entry.payload) || !Array.isArray(entry.photos) || !Array.isArray(entry.reasonCodes)) throw Error('field_point_lineage_invalid');
      if (entries.has(entry.id)) throw Error('field_point_duplicate');
      entries.set(entry.id, entry);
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
