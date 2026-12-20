import { apiClient } from './client';
import { isCrewResourceId, isRepairItemVersion } from './crewApi';
import { CREW_WO_DETAIL } from '../constants/routes';
import { sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { useAuthStore } from '../store/auth';
import { RoleCode } from '../types/enums';

// B03/B04 are read models. Execution, evidence and versions belong to FIELD.
export interface BatchItem {
  id: string;
  defectId: string;
  fieldTaskId: string;
  assignedToUserId: string;
  status: string;
  measurementScope: string;
  instructions?: string | null;
  requiredMeasurementType: number;
}

export interface CrewBatch {
  id: string;
  projectId: string;
  groupId: string;
  version: string;
  assignedCrewId: string;
  parentBatchId?: string | null;
  dueAt: string;
  instructions?: string | null;
  progressScope: 'VISIBLE_TASKS';
  progress: { assignedCount: number; submittedCount: number; pmConfirmedCount: number; reworkCount: number;
    pmReviewedCount: number; completedCount: number; cancelledCount: number };
  items: BatchItem[];
}

export interface BatchFilter { projectId: string; groupId?: string }
interface BatchPage { items: CrewBatch[]; nextCursor?: string | null }

function check(valid: unknown): asserts valid {
  if (!valid) throw Error('crew_batch_invalid');
}

export async function readForCrew<T>(owner: QueueIdentity, signal: AbortSignal | undefined, read: () => Promise<T>) {
  let superseded = false;
  function guard() {
    if (superseded || signal?.aborted || owner.role !== RoleCode.REPAIR_CREW || !sameQueueIdentity(owner)) {
      throw Error('crew_batch_superseded');
    }
  }
  guard();
  const unsubscribe = useAuthStore.subscribe(() => {
    if (!sameQueueIdentity(owner)) superseded = true;
  });
  try {
    const result = await read();
    guard();
    return result;
  } finally {
    unsubscribe();
  }
}

function unique(ids: string[]) {
  return new Set(ids.map(id => id.toLowerCase())).size === ids.length;
}

function validate(batch: CrewBatch, owner: QueueIdentity, filter: BatchFilter) {
  check(isCrewResourceId(batch?.id) && isCrewResourceId(batch.projectId) && isCrewResourceId(batch.groupId));
  check(batch.projectId.toLowerCase() === filter.projectId.toLowerCase() &&
    (!filter.groupId || batch.groupId.toLowerCase() === filter.groupId.toLowerCase()));
  check(batch.parentBatchId == null || (isCrewResourceId(batch.parentBatchId) &&
    batch.parentBatchId.toLowerCase() !== batch.id.toLowerCase()));
  check(isRepairItemVersion(batch.version) && isCrewResourceId(batch.assignedCrewId));
  check(batch.progressScope === 'VISIBLE_TASKS' && Array.isArray(batch.items) && batch.items.length > 0);
  check(typeof batch.dueAt === 'string' && Number.isFinite(Date.parse(batch.dueAt)) &&
    (batch.instructions == null || typeof batch.instructions === 'string'));
  const progress = batch.progress;
  check(progress?.assignedCount === batch.items.length &&
    [progress.submittedCount, progress.pmConfirmedCount, progress.reworkCount,
      progress.pmReviewedCount, progress.completedCount, progress.cancelledCount].every(count =>
      Number.isInteger(count) && count >= 0 && count <= progress.assignedCount));
  for (const row of batch.items) {
    check(isCrewResourceId(row?.id) && isCrewResourceId(row.defectId) && isCrewResourceId(row.fieldTaskId));
    // The Crew view is assignment-filtered. Only fresh FIELD detail can authorize a command.
    check(isCrewResourceId(row.assignedToUserId) &&
      row.assignedToUserId.toLowerCase() === owner.actor.toLowerCase());
    check(row.instructions == null || typeof row.instructions === 'string');
    check(typeof row.status === 'string' && typeof row.measurementScope === 'string' &&
      Number.isInteger(row.requiredMeasurementType) && row.requiredMeasurementType >= 0 && row.requiredMeasurementType <= 255);
  }
  check(unique(batch.items.map(row => row.id)) && unique(batch.items.map(row => row.fieldTaskId)));
}

export async function readCrewBatches(owner: QueueIdentity, filter: BatchFilter & { afterId?: string }, signal?: AbortSignal) {
  const { projectId, groupId, afterId } = filter;
  check(isCrewResourceId(projectId) && (groupId === undefined || isCrewResourceId(groupId)) &&
    (afterId === undefined || isCrewResourceId(afterId)));
  const { data } = await readForCrew(owner, signal, () =>
    apiClient.get<BatchPage>(`/projects/${projectId}/measurement-batches`, { params: { groupId, afterId, limit: 50 }, signal }));
  check(Array.isArray(data?.items) && data.items.length <= 50);
  const cursor = data.nextCursor ?? null;
  check(cursor === null || (isCrewResourceId(cursor) && cursor.toLowerCase() !== afterId?.toLowerCase() && data.items.length > 0));
  for (const batch of data.items) validate(batch, owner, filter);
  check(unique(data.items.map(batch => batch.id)));
  return { items: data.items, nextCursor: cursor };
}

export async function readCrewBatch(owner: QueueIdentity, projectId: string, batchId: string, signal?: AbortSignal) {
  check(isCrewResourceId(projectId) && isCrewResourceId(batchId));
  const { data, headers } = await readForCrew(owner, signal, () =>
    apiClient.get<CrewBatch>(`/projects/${projectId}/measurement-batches/${batchId}`, { signal }));
  validate(data, owner, { projectId });
  check(headers?.etag === `"${data.version}"`);
  check(data.id.toLowerCase() === batchId.toLowerCase());
  return data;
}

export function fieldRoute(batch: CrewBatch, item: BatchItem) {
  return { pathname: CREW_WO_DETAIL, params: { projectId: batch.projectId, id: item.fieldTaskId } } as const;
}

export function batchReadError(error: unknown) {
  const response = (error as { response?: { status?: number; data?: { code?: string } } })?.response;
  if (response?.status === 404 && response.data?.code === 'feature_disabled') return 'Chức năng lô đo chưa được bật trên môi trường này.';
  if (response?.status === 403) return 'Bạn không còn quyền xem dữ liệu này. Hãy tải lại danh sách.';
  if (response?.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  if (response?.status === 404) return 'Không tìm thấy dữ liệu trong dự án này.';
  if (error instanceof Error && error.message === 'crew_batch_invalid') return 'Dữ liệu lô đo không khớp. Vui lòng tải lại.';
  return 'Không tải được dữ liệu. Kiểm tra kết nối mạng và thử lại.';
}
