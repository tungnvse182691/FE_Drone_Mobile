import { apiClient } from './client';
import { useAuthStore } from '../store/auth';
import { isDroneResourceId, operatorDatasetScope } from './droneDatasetWorkflow';
import { getOperatorSurveyTaskDetailReal, type DatasetDetailViewDto, type SurveyAssessmentView } from './droneApi';

export type OperatorDatasetRow = { id: string; surveyTaskId: string; versionNo: number; submittedAt: string | null; integrityStatus: string; version: string; assessmentId?: string | null; processingCounts?: Record<string, number> | null };
export type OperatorDatasetPage = { items: OperatorDatasetRow[]; nextCursor: string | null };
type DatasetWithGps = DatasetDetailViewDto & {
  surveyId?: string | null;
  videoGpsChecks?: Array<{ videoFileId: string; status: string; reasonCode: string | null }>;
};
export type OperatorVideoSource = DatasetDetailViewDto['sourceFiles'][number] & { gpsLabel?: string };

function videoGpsLabel(status: string): string {
  switch (status) {
    case 'PASSED': return 'GPS đạt yêu cầu';
    case 'PENDING': return 'Đang chờ kiểm tra GPS';
    case 'SYSTEM_RETRY': return 'Hệ thống đang kiểm tra lại GPS';
    case 'SYSTEM_ERROR': return 'Hệ thống gặp lỗi khi kiểm tra GPS';
    case 'SUPPLEMENT_REQUIRED': return 'Cần bổ sung dữ liệu GPS';
    default: return 'Chưa xác định kết quả kiểm tra GPS';
  }
}

/** In-memory continuity guard only. Every operation still requires current server authorization. */
export function operatorVideoGuard(scope: string) {
  let invalid = false;
  const check = () => { if (invalid || !scope || operatorDatasetScope() !== scope) throw Error('operator_video_session_changed'); };
  check();
  const close = useAuthStore.subscribe(() => { if (operatorDatasetScope() !== scope) invalid = true; });
  return { check, close };
}
async function readTask(taskId: string, projectId: string, check: () => void, signal?: AbortSignal) {
  check();
  if (!isDroneResourceId(taskId) || !isDroneResourceId(projectId)) throw Error('operator_video_task_invalid');
  const task = await getOperatorSurveyTaskDetailReal(taskId, signal); check();
  if (task.data.id !== taskId || task.data.projectId !== projectId || task.data.operatorId !== useAuthStore.getState().user?.id ||
      !task.data.version || task.etag !== `"${task.data.version}"`) throw Error('operator_video_assignment_changed');
  return task.data;
}
export async function listOperatorVideos(scope: string, taskId: string, projectId: string, cursor?: string | null, signal?: AbortSignal): Promise<OperatorDatasetPage> {
  const guard = operatorVideoGuard(scope);
  const check = () => { guard.check(); if (signal?.aborted) throw Error('operator_video_cancelled'); };
  try {
    check();
    if (!isDroneResourceId(taskId) || !isDroneResourceId(projectId)) throw Error('operator_video_task_invalid');
    if (cursor !== undefined && cursor !== null && (!cursor || cursor.length > 4096)) throw Error('operator_video_cursor_invalid');
    // The list endpoint enforces current assignment itself. Confirm task/project before presenting the list.
    const result = await apiClient.get<OperatorDatasetPage>(`/survey-tasks/${encodeURIComponent(taskId)}/datasets?limit=25${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { signal });
    check();
    const page = result.data;
    if (!page || !Array.isArray(page.items) || page.items.length > 25 || page.items.some(row => !row || !isDroneResourceId(row.id) || row.surveyTaskId !== taskId || !row.version) ||
        !(page.nextCursor === null || typeof page.nextCursor === 'string' && page.nextCursor.length > 0 && page.nextCursor.length <= 4096)) throw Error('operator_video_page_invalid');
    await readTask(taskId, projectId, check, signal);
    for (const row of page.items) {
      if (row.assessmentId != null && !isDroneResourceId(row.assessmentId)) throw Error('operator_assessment_id_invalid');
      operatorProcessingText(row.processingCounts);
    }
    return page;
  } finally { guard.close(); }
}
/** Processing is independent of upload integrity, assessment and task completion. */
export function operatorProcessingText(counts: Record<string, number> | null | undefined): string {
  if (counts == null) return 'Chưa được cung cấp trạng thái xử lý.';
  if (typeof counts !== 'object' || Array.isArray(counts) || Object.values(counts).some(n => !Number.isSafeInteger(n) || n < 0)) throw Error('operator_processing_invalid');
  const labels: Record<string, string> = { QUEUED: 'Đang chờ', RUNNING: 'Đang xử lý', SUCCEEDED: 'Thành công', FAILED: 'Thất bại', CANCELLED: 'Đã hủy', UNKNOWN: 'Chưa xác định' };
  return Object.entries(counts).map(([status, count]) => `${labels[status] ?? `Trạng thái khác ${status}`}: ${count}`).join(' · ') || 'Chưa có job xử lý.';
}
export async function readOperatorAssessment(scope: string, taskId: string, projectId: string, datasetId: string, assessmentId: string): Promise<SurveyAssessmentView> {
  const guard = operatorVideoGuard(scope);
  try {
    if (!isDroneResourceId(assessmentId)) throw Error('operator_assessment_id_invalid');
    await readOperatorVideos(scope, taskId, projectId, datasetId); guard.check();
    const response = await apiClient.get<SurveyAssessmentView>(`/datasets/${encodeURIComponent(datasetId)}/assessments/${encodeURIComponent(assessmentId)}`);
    guard.check();
    const a = response.data;
    const time = (value: number | null | undefined) => value == null || Number.isSafeInteger(value) && value >= 0;
    if (!a || a.id !== assessmentId || a.datasetId !== datasetId || !a.version || response.headers?.etag !== `"${a.version}"` ||
        !a.methodVersion || !isDroneResourceId(a.reviewedBy) || !Number.isFinite(Date.parse(a.reviewedAt)) || !Array.isArray(a.items) ||
        a.items.some(i => !i || ![i.routeVersionId,i.segmentSetId,i.segmentId].every(isDroneResourceId) ||
          ![i.targetBand,i.positionStatus,i.qualityStatus,i.coverageStatus].every(v => typeof v === 'string' && !!v) || typeof i.reason !== 'string' ||
          !Array.isArray(i.evidence) || i.evidence.some(e => !e || !isDroneResourceId(e.fileId) || !time(e.fromMilliseconds) || !time(e.toMilliseconds) ||
            e.fromMilliseconds != null && e.toMilliseconds != null && e.fromMilliseconds > e.toMilliseconds))) throw Error('operator_assessment_source_invalid');
    await readTask(taskId, projectId, guard.check);
    return a;
  } finally { guard.close(); }
}
export async function readOperatorVideos(scope: string, taskId: string, projectId: string, datasetId: string, signal?: AbortSignal) {
  const guard = operatorVideoGuard(scope);
  const check = () => { guard.check(); if (signal?.aborted) throw Error('operator_video_cancelled'); };
  try {
    check();
    if (!isDroneResourceId(taskId) || !isDroneResourceId(projectId)) throw Error('operator_video_task_invalid');
    if (!isDroneResourceId(datasetId)) throw Error('operator_video_dataset_invalid');
    // The detail endpoint checks project membership and active assignment independently.
    const response = await apiClient.get<DatasetWithGps>(`/datasets/${encodeURIComponent(datasetId)}`, { signal }); check();
    const dataset = response.data;
    if (!dataset || dataset.id !== datasetId || dataset.surveyTaskId !== taskId || dataset.projectId !== projectId || !Array.isArray(dataset.sourceFiles)) throw Error('operator_video_source_mismatch');
    const videos = dataset.sourceFiles.filter(source => source.purpose === 'SURVEY_VIDEO');
    if (videos.some(source => !isDroneResourceId(source.fileId) || !Number.isSafeInteger(source.sizeBytes) || source.sizeBytes <= 0 || source.mediaType !== 'video/mp4') ||
        new Set(videos.map(source => source.fileId)).size !== videos.length) throw Error('operator_video_source_invalid');
    const gps = new Map<string, string>();
    if (dataset.videoGpsChecks !== undefined) {
      if (!Array.isArray(dataset.videoGpsChecks)) throw Error('operator_video_gps_invalid');
      const ids = new Set(videos.map(video => video.fileId));
      for (const item of dataset.videoGpsChecks) {
        if (!item || !ids.has(item.videoFileId) || gps.has(item.videoFileId) ||
            typeof item.status !== 'string' || !item.status.trim()) throw Error('operator_video_gps_invalid');
        gps.set(item.videoFileId, videoGpsLabel(item.status));
      }
    }
    await readTask(taskId, projectId, check, signal);
    return { dataset, videos: videos.map((video): OperatorVideoSource => ({ ...video, gpsLabel: gps.get(video.fileId) })) };
  } finally { guard.close(); }
}
export function operatorVideoError(error: unknown): string {
  const status = (error as { response?: { status?: number } })?.response?.status;
  if (status === 401) return 'Phiên hết hạn. Vui lòng đăng nhập lại.';
  if (status === 403) return 'Bạn không còn quyền xem dữ liệu của nhiệm vụ này.';
  if (status === 404) return 'Không tìm thấy nhiệm vụ, bộ dữ liệu hoặc video.';
  if ((error as Error)?.message === 'operator_video_storage_insufficient') return 'Bộ nhớ trống chưa đủ để tải video xem tạm. Hãy giải phóng bộ nhớ rồi thử lại.';
  return 'Chưa mở được video đã gửi. Kiểm tra kết nối và quyền nhiệm vụ rồi thử lại.';
}
