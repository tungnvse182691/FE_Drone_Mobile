import { apiClient } from './client';
import { extractEtagFromResponse, formatStrongIfMatch } from './crewApi';

export interface FieldRepairPointCreateInput { clientObservationId: string; assignmentId: string }
export interface FieldRepairPointView { id: string; projectId: string; parentTaskId: string; assignmentId: string; crewId: string; flowVersion: number; state: string; sourceState: string; defectId: string | null; version: string; createdAt: string; latestAssessmentId: string | null; latestSubmissionId: string | null; startedAt: string | null; finishedAt: string | null; windowExpiresAt: string | null; confirmedAt: string | null; sourceVersion: string; executionTimeBasis: string; claimedStartedAt?: string | null; claimedFinishedAt?: string | null }
export interface FieldRepairPointListItem { id: string; parentTaskId: string; crewId: string; state: string; sourceState: string; createdAt: string; version: string }
export interface FieldRepairPointPage { items: FieldRepairPointListItem[]; nextCursor: string | null; limit: number }
export interface FieldPointPhotoInput { fileId: string; captureOriginId: string; purpose: string; checksumSha256: string; fileVersion: string; capturedAt?: string | null; captureFacts?: unknown }
export interface FieldDiscoverySubmitInput { originId: string; grantId?: string | null; description: string; defectTypeCode: string; severity: number; observedAt: string; scope: unknown; chainage: string; segmentConfirmed: boolean; measurements: unknown; photos?: unknown[] }
export interface FieldPointAssessmentInput { originId: string; source: FieldDiscoverySubmitInput; photos: FieldPointPhotoInput[] }
export interface FieldPointExecutionInput { originId: string; dependencyId: string }
export interface FieldPointResultInput { originId: string; assessmentId: string; startOriginId: string; finishOriginId: string; photos: FieldPointPhotoInput[] }
export interface FieldPointReviewInput { originId: string; submissionId: string; decision: string; reason: string; offlineAcceptance?: unknown }
export interface FieldPointFinalInput { originId: string; reviewId: string; reason: string }
export interface FieldPointIncidentInput { originId: string; startOriginId: string; reason: string; photos: FieldPointPhotoInput[] }
export interface FieldPointStopInput { originId: string; startOriginId: string; reason: string }
export interface FieldPointDispositionInput { originId: string; incidentId: string; disposition: string; reason: string; sourceVersion: string }
export interface FieldPointSourceCorrectionInput { originId: string; supersedesDecisionId: string; action: string; reason: string; sourceVersion: string; defectId?: string | null; defectVersion?: string | null }
export interface FieldPointActionView { entryId: string; point: FieldRepairPointView; reasonCodes: string[] }
export interface FieldPointHistoryView { point: FieldRepairPointView; parentStartOriginId: string | null; originalWindowStartedAt: string | null; executionTimeBasis: string; entries: unknown[]; nextAfterEntryId: string | null }
export interface FieldPointGrantView { flowVersion: number; executionMode: string; grant: unknown }
export interface MutationResult<T> { data: T; etag: string; replayed: boolean }
function h(key: string, version?: string) { return { 'Idempotency-Key': key, ...(version ? { 'If-Match': formatStrongIfMatch(version) } : {}) }; }
function result<T>(response: { data: T; headers?: unknown }): MutationResult<T> { const headers = response.headers as Record<string, string | undefined> | undefined; return { data: response.data, etag: extractEtagFromResponse(response), replayed: String(headers?.['idempotency-replayed'] ?? headers?.['Idempotency-Replayed'] ?? '').toLowerCase() === 'true' }; }

export async function listFieldRepairPoints(projectId: string, params: { parentTaskId?: string; state?: string; limit?: number; cursor?: string } = {}, signal?: AbortSignal) { return (await apiClient.get<FieldRepairPointPage>(`/projects/${projectId}/field-repair-points`, { params, signal })).data; }
export async function getFieldRepairPoint(projectId: string, pointId: string, signal?: AbortSignal) { const response = await apiClient.get<FieldRepairPointView>(`/projects/${projectId}/field-repair-points/${pointId}`, { signal }); return { data: response.data, etag: extractEtagFromResponse(response) }; }
export async function createFieldRepairPoint(projectId: string, taskId: string, input: FieldRepairPointCreateInput, key: string, parentVersion: string) { return result(await apiClient.post<FieldRepairPointView>(`/projects/${projectId}/field-inspection-tasks/${taskId}/repair-points`, input, { headers: h(key, parentVersion) })); }
export async function listPointExecutionGrants(projectId: string, taskId: string, signal?: AbortSignal) { return (await apiClient.get<FieldPointGrantView[]>(`/projects/${projectId}/field-inspection-tasks/${taskId}/point-execution-grants`, { signal })).data; }
export async function createPointExecutionGrant(projectId: string, taskId: string, input: unknown, key: string, parentVersion: string) { return result(await apiClient.post<FieldPointGrantView>(`/projects/${projectId}/field-inspection-tasks/${taskId}/point-execution-grants`, input, { headers: h(key, parentVersion) })); }
export async function readFieldRepairPointHistory(projectId: string, pointId: string, params: { afterEntryId?: string } = {}, signal?: AbortSignal) { return (await apiClient.get<FieldPointHistoryView>(`/projects/${projectId}/field-repair-points/${pointId}/history`, { params, signal })).data; }
async function execute<T>(projectId: string, pointId: string, action: string, input: T & { originId: string }, key: string, version: string) { return result(await apiClient.post<FieldPointActionView>(`/projects/${projectId}/field-repair-points/${pointId}/${action}`, input, { headers: h(key, version) })); }
export const assessFieldRepairPoint = (p: string, id: string, input: FieldPointAssessmentInput, key: string, version: string) => execute(p, id, 'assessments', input, key, version);
export const startFieldRepairPoint = (p: string, id: string, input: FieldPointExecutionInput, key: string, version: string) => execute(p, id, 'starts', input, key, version);
export const finishFieldRepairPoint = (p: string, id: string, input: FieldPointExecutionInput, key: string, version: string) => execute(p, id, 'finishes', input, key, version);
export const submitFieldRepairPoint = (p: string, id: string, input: FieldPointResultInput, key: string, version: string) => execute(p, id, 'submissions', input, key, version);
export const reviewFieldRepairPoint = (p: string, id: string, input: FieldPointReviewInput, key: string, version: string) => execute(p, id, 'reviews', input, key, version);
export const confirmFieldRepairPoint = (p: string, id: string, input: FieldPointFinalInput, key: string, version: string) => execute(p, id, 'final-confirmation', input, key, version);
export const reportFieldRepairPointIncident = (p: string, id: string, input: FieldPointIncidentInput, key: string, version: string) => execute(p, id, 'incidents', input, key, version);
export const stopFieldRepairPoint = (p: string, id: string, input: FieldPointStopInput, key: string, version: string) => execute(p, id, 'stop-orders', input, key, version);
export const disposeFieldRepairPointIncident = (p: string, id: string, input: FieldPointDispositionInput, key: string, version: string) => execute(p, id, 'dispositions', input, key, version);
export async function submitFieldRepairPointSource(projectId: string, pointId: string, input: FieldDiscoverySubmitInput, key: string, sourceVersion: string) { return result(await apiClient.post<unknown>(`/projects/${projectId}/field-repair-points/${pointId}/source-submissions`, input, { headers: h(key, sourceVersion) })); }
export async function correctFieldRepairPointSource(projectId: string, pointId: string, input: FieldPointSourceCorrectionInput, key: string, pointVersion: string) { return result(await apiClient.post<unknown>(`/projects/${projectId}/field-repair-points/${pointId}/source-corrections`, input, { headers: h(key, pointVersion) })); }
