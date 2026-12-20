import { apiClient } from './client';
import { formatStrongIfMatch, extractEtagFromResponse } from './crewApi';

export interface DefectGroupMemberInput { defectId: string; defectVersion: string }
export interface DefectGroupCreateInput { displayName: string; defects: DefectGroupMemberInput[] }
export interface DefectGroupReasonInput { reason: string }
export interface MeasurementBatchPointInput {
  defectId: string; defectVersion: string; surveyId: string | null; sourceKind: string;
  routeVersionId: string; segmentSetId: string | null; layoutRevisionId: string | null; slabId: string | null;
  purpose: string; requiredMeasurementType: number; measurementScope: string; instructions: string | null;
  mapPublicationId?: string | null; crsProfileRevisionId?: string | null; fieldDiscoveryId?: string | null;
}
export interface MeasurementBatchInput {
  assignedToUserId: string; dueAt: string; instructions: string | null;
  items: MeasurementBatchPointInput[]; parentBatchId?: string | null;
}
export interface DefectGroupView { id: string; projectId: string; displayName: string; status: string; createdAt: string; closedAt: string | null; version: string; members: unknown[]; batchIds: string[]; workflowLinks: unknown }
export interface MeasurementBatchView { id: string; projectId: string; groupId: string; parentBatchId: string | null; assignedCrewId: string; dueAt: string; instructions: string | null; createdAt: string; version: string; progressScope: string; progress: { assignedCount: number; submittedCount: number; pmReviewedCount: number; pmConfirmedCount: number; reworkCount: number; completedCount: number; cancelledCount: number }; items: unknown[] }
export interface Page<T> { items: T[]; nextCursor: string | null }
export interface MutationResult<T> { data: T; etag: string; replayed: boolean }

function headers(key?: string, version?: string) {
  return { ...(key ? { 'Idempotency-Key': key } : {}), ...(version ? { 'If-Match': formatStrongIfMatch(version) } : {}) };
}
function mutation<T>(response: { data: T; headers?: unknown }): MutationResult<T> {
  const h = response.headers as Record<string, string | undefined> | undefined;
  return { data: response.data, etag: extractEtagFromResponse(response), replayed: String(h?.['idempotency-replayed'] ?? h?.['Idempotency-Replayed'] ?? '').toLowerCase() === 'true' };
}

export async function createDefectGroup(projectId: string, input: DefectGroupCreateInput, key: string) {
  return mutation(await apiClient.post<DefectGroupView>(`/projects/${projectId}/defect-groups`, input, { headers: headers(key) }));
}
export async function listDefectGroups(projectId: string, params: { afterId?: string; limit?: number } = {}, signal?: AbortSignal) {
  return (await apiClient.get<Page<DefectGroupView>>(`/projects/${projectId}/defect-groups`, { params, signal })).data;
}
export async function getDefectGroup(projectId: string, groupId: string, signal?: AbortSignal) {
  const response = await apiClient.get<DefectGroupView>(`/projects/${projectId}/defect-groups/${groupId}`, { signal });
  return { data: response.data, etag: extractEtagFromResponse(response) };
}
export async function addDefectGroupMembers(projectId: string, groupId: string, defects: DefectGroupMemberInput[], key: string, version: string) {
  return mutation(await apiClient.post<DefectGroupView>(`/projects/${projectId}/defect-groups/${groupId}/members`, { defects }, { headers: headers(key, version) }));
}
export async function removeDefectGroupMember(projectId: string, groupId: string, defectId: string, reason: string, key: string, version: string) {
  return mutation(await apiClient.post<DefectGroupView>(`/projects/${projectId}/defect-groups/${groupId}/members/${defectId}/remove`, { reason }, { headers: headers(key, version) }));
}
export async function closeDefectGroup(projectId: string, groupId: string, reason: string, key: string, version: string) {
  return mutation(await apiClient.post<DefectGroupView>(`/projects/${projectId}/defect-groups/${groupId}/close`, { reason }, { headers: headers(key, version) }));
}
export async function listDefectGroupHistory(projectId: string, groupId: string, params: { afterId?: string; limit?: number } = {}, signal?: AbortSignal) {
  return (await apiClient.get<Page<unknown>>(`/projects/${projectId}/defect-groups/${groupId}/history`, { params, signal })).data;
}
export async function previewMeasurementBatch(projectId: string, groupId: string, input: MeasurementBatchInput, key: string, version: string) {
  return mutation(await apiClient.post<unknown>(`/projects/${projectId}/defect-groups/${groupId}/measurement-batches/preview`, input, { headers: headers(key, version) }));
}
export async function dispatchMeasurementBatch(projectId: string, groupId: string, input: MeasurementBatchInput, key: string, version: string) {
  return mutation(await apiClient.post<MeasurementBatchView>(`/projects/${projectId}/defect-groups/${groupId}/measurement-batches`, input, { headers: headers(key, version) }));
}
export async function listMeasurementBatches(projectId: string, params: { groupId?: string; afterId?: string; limit?: number } = {}, signal?: AbortSignal) {
  return (await apiClient.get<Page<MeasurementBatchView>>(`/projects/${projectId}/measurement-batches`, { params, signal })).data;
}
export async function getMeasurementBatch(projectId: string, batchId: string, signal?: AbortSignal) {
  const response = await apiClient.get<MeasurementBatchView>(`/projects/${projectId}/measurement-batches/${batchId}`, { signal });
  return { data: response.data, etag: extractEtagFromResponse(response) };
}
export async function listMeasurementBatchHistory(projectId: string, batchId: string, params: { afterId?: string; limit?: number } = {}, signal?: AbortSignal) {
  return (await apiClient.get<Page<unknown>>(`/projects/${projectId}/measurement-batches/${batchId}/history`, { params, signal })).data;
}
