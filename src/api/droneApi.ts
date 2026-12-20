/** Survey V2 reads and shared Operator multipart transport. */
import type { AxiosResponse } from 'axios';
import { apiClient } from './client';

export interface OperatorSurveyTask {
  id: string;
  projectId: string;
  operatorId: string;
  status: string;
  supplementTaskId?: string | null;
  version?: string | null;
  projectName?: string | null;
  dueAt?: string | null;
}

interface OperatorSurveyTaskPage {
  items: OperatorSurveyTask[];
  nextCursor: string | null;
  asOf: string;
}

interface OperatorSurveyReadAuthority {
  actorId: string;
  isCurrent: () => boolean;
}

interface OperatorSurveyListQuery {
  limit: number;
  cursor?: string | null;
  search?: string;
  status?: string;
  statusGroup?: 'WAITING' | 'IN_PROGRESS' | 'SUBMITTED' | 'SUPPLEMENT_REQUIRED' | 'COMPLETED' | 'OTHER';
  signal?: AbortSignal;
}

function surveyId(value: unknown): value is string {
  return typeof value === 'string' && value !== '00000000-0000-0000-0000-000000000000' &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

function assertCurrentSurveyRead(authority: OperatorSurveyReadAuthority) {
  if (!authority.isCurrent() || !surveyId(authority.actorId)) throw new Error('survey_task_read_superseded');
}

export function validateSurveyTask(task: OperatorSurveyTask, actorId: string) {
  if (!surveyId(task?.id) || !surveyId(task.projectId) || !surveyId(task.operatorId) ||
    task.operatorId.toLowerCase() !== actorId.toLowerCase() || typeof task.status !== 'string' || !task.status.trim() ||
    (task.supplementTaskId != null && (!surveyId(task.supplementTaskId) ||
      task.supplementTaskId.toLowerCase() === task.id.toLowerCase())) ||
    (task.projectName != null && typeof task.projectName !== 'string') ||
    (task.dueAt != null && typeof task.dueAt !== 'string')) throw new Error('survey_task_scope_invalid');
}

export async function listOperatorSurveyTasksReal(
  authority: OperatorSurveyReadAuthority,
  { limit, cursor, search, status, statusGroup, signal }: OperatorSurveyListQuery,
): Promise<OperatorSurveyTaskPage> {
  assertCurrentSurveyRead(authority);
  const response = await apiClient.get<OperatorSurveyTaskPage>('/me/survey-tasks', {
    params: { limit, cursor: cursor || undefined, search: search?.trim() || undefined, status, statusGroup },
    signal,
  }).finally(() => assertCurrentSurveyRead(authority));
  const page = response.data;
  if (!Array.isArray(page?.items) || (page.nextCursor !== null && (typeof page.nextCursor !== 'string' || !page.nextCursor.trim()))) {
    throw new Error('survey_task_page_invalid');
  }
  for (const task of page.items) validateSurveyTask(task, authority.actorId);
  return page;
}

export async function getOperatorSurveyTaskDetailReal(
  authority: OperatorSurveyReadAuthority,
  projectId: string,
  taskId: string,
  signal?: AbortSignal,
): Promise<{ data: OperatorSurveyTask; etag: string | null }> {
  assertCurrentSurveyRead(authority);
  if (!surveyId(projectId) || !surveyId(taskId)) throw new Error('survey_task_scope_invalid');
  const response = await apiClient.get<OperatorSurveyTask>(`/survey-tasks/${encodeURIComponent(taskId)}`, { signal })
    .finally(() => assertCurrentSurveyRead(authority));
  const task = response.data;
  validateSurveyTask(task, authority.actorId);
  if (task.id.toLowerCase() !== taskId.toLowerCase() || task.projectId.toLowerCase() !== projectId.toLowerCase()) {
    throw new Error('survey_task_scope_invalid');
  }
  const header = extractEtagFromResponse(response, true);
  const etag = /^"[A-Za-z0-9+/]{11}="$/.test(header) && (task.version == null || header === `"${task.version}"`) ? header : null;
  return { data: task, etag };
}

export function operatorSurveyStatusLabel(status: string): string {
  switch (status.toUpperCase()) {
    case 'NEW_ASSIGNED': case 'REASSIGNED': return 'Chờ tiếp nhận';
    case 'ACCEPTED': return 'Đã nhận';
    case 'IN_PROGRESS': return 'Đang thực hiện';
    case 'SUBMITTED': return 'Đã nộp';
    case 'SUPPLEMENT_REQUIRED': return 'Cần bổ sung';
    case 'COMPLETED': return 'Hoàn tất';
    case 'REJECTED': return 'Đã từ chối';
    case 'CANCELLED': return 'Đã hủy';
    case 'POSTPONED': return 'Đã hoãn';
    default: return 'Chưa xác định';
  }
}

export interface UploadSessionResponseDto {
  id: string;
  fileId: string;
  status: string;
  partSizeBytes: number;
  expiresAt: string;
  version: string;
  failureCode?: string | null;
}

export interface UploadPartUrlItemDto {
  partNumber: number;
  url: string;
  expiresAt: string;
}

export interface UploadPartUrlsResponseDto {
  parts: UploadPartUrlItemDto[];
}

export interface CompletedUploadPartDto {
  partNumber: number;
  etag: string;
}

export interface FileMetadataResponseDto {
  id: string;
  status: string;
  checksumSha256: string;
  mediaType: string;
  sizeBytes: number;
  version: string;
}

export function formatStrongIfMatch(version: string): string {
  const clean = version.trim().replace(/^"+|"+$/g, '');
  return `"${clean}"`;
}

export function extractEtagFromResponse(response: AxiosResponse, requireHeader = false): string {
  const raw = response.headers?.etag || response.headers?.ETag;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim();
  }
  if (requireHeader) return '""';
  const bodyVersion = (response.data as { version?: string })?.version;
  if (typeof bodyVersion === 'string' && bodyVersion.trim().length > 0) {
    return formatStrongIfMatch(bodyVersion);
  }
  return '""';
}

/**
 * API-234: GET /api/v1/uploads/{uploadId}
 * Đọc phiên tải lên (GetSession) để lấy version mới nhất hoặc kiểm tra trạng thái.
 */
export async function getOperatorUploadSessionReal(
  uploadId: string,
  signal?: AbortSignal,
): Promise<UploadSessionResponseDto> {
  const res = await apiClient.get<UploadSessionResponseDto>(`/uploads/${encodeURIComponent(uploadId)}`, { signal });
  return res.data;
}

/**
 * API-236: POST /api/v1/uploads/{uploadId}/part-urls
 * Lấy presigned URLs (GetPartUrls) để PUT các phần của tệp.
 */
export async function getOperatorUploadPartUrlsReal(
  uploadId: string,
  partNumbers: number[],
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<UploadPartUrlsResponseDto> {
  const res = await apiClient.post<UploadPartUrlsResponseDto>(
    `/uploads/${encodeURIComponent(uploadId)}/part-urls`,
    { partNumbers },
    { headers: { 'Idempotency-Key': idempotencyKey }, signal },
  );
  return res.data;
}

/**
 * API-235: POST /api/v1/uploads/{uploadId}/complete
 * Báo hoàn tất tải lên tất cả các phần để máy chủ kích hoạt worker xác minh toàn vẹn.
 */
export async function completeOperatorUploadReal(
  uploadId: string,
  payload: {
    parts: CompletedUploadPartDto[];
    checksumSha256: string;
  },
  ifMatch: string,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<UploadSessionResponseDto> {
  const res = await apiClient.post<UploadSessionResponseDto>(
    `/uploads/${encodeURIComponent(uploadId)}/complete`,
    payload,
    {
      signal,
      headers: {
        'Idempotency-Key': idempotencyKey,
        'If-Match': formatStrongIfMatch(ifMatch),
      },
    },
  );
  return res.data;
}

/**
 * API-029: GET /api/v1/files/{fileId}
 * Đọc metadata tệp (GetFileMetadata) sau khi đã xác minh xong.
 */
export async function getOperatorFileMetadataReal(
  fileId: string,
  signal?: AbortSignal,
): Promise<FileMetadataResponseDto> {
  const res = await apiClient.get<FileMetadataResponseDto>(`/files/${encodeURIComponent(fileId)}`, { signal });
  return res.data;
}
