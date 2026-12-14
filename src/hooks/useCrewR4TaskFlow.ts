import { useCallback, useEffect, useRef, useState } from 'react';
import {
  acceptCrewTaskR4,
  buildRetryBatchFromReceipts,
  classifyCrewR4Error,
  classifyNormalPhotoDistance,
  completeCrewTaskR4,
  declineCrewTaskR4,
  extractRequiredNormalResultIds,
  getCrewTaskBundleR4,
  getCrewTaskDetailR4,
  getCrewTaskEvidenceRefR4,
  getCrewTaskProgressR4,
  submitCrewTaskResultBatchR4,
  submitNormalCrewTaskR4,
  type CrewR4ClassifiedError,
  type CrewR4TaskDetail,
  type CrewR4TaskSummary,
  type M05CrewTaskBundleResponse,
  type M07Receipt,
  type M07ResultBatchRequest,
  type M08ProgressResponse,
  type M09CompleteRequest,
  type M10SubmitNormalRequest,
  type NormalPhotoDistanceClass,
} from '../api/crewTaskR4Api';
import {
  buildCrewR4AccountScope,
  downloadAndVerifyCrewR4EvidenceRefs,
  openDefaultCrewR4SqlitePort,
  readCrewR4OfflineBundle,
  saveCrewR4FullBundle,
  type CrewR4EvidenceSyncDeps,
  type CrewR4EvidenceSyncResult,
  type CrewR4OfflineReadiness,
  type CrewR4ReadinessOptions,
  type CrewR4SqlitePort,
  type CrewR4StoredBundleRecord,
} from '../api/crewTaskR4BundleStore';
import type { CrewTask } from '../api/crewApi';
import { TaskMode } from '../types/enums';
import { uuidv4 } from '../utils/uuid';
import { apiClient } from '../api/client';
import { useAuthStore } from '../store/auth';

const R4_KIND_TITLE: Record<string, string> = {
  SURVEY: 'Khảo sát tuyến hiện trường',
  MEASURE: 'Đo kiểm hiện trường',
  FIELD: 'Xác minh hiện trường',
  NORMAL: 'Sửa chữa theo kế hoạch',
};

export function crewR4TaskModeFromKind(kind: string): CrewTask['task_mode'] {
  switch (kind.toUpperCase()) {
    case 'NORMAL':
      return 'NORMAL';
    case 'MEASURE':
      return TaskMode.MEASURE_ONLY;
    case 'SURVEY':
      return TaskMode.INSPECT_ONLY;
    case 'FIELD':
      return TaskMode.INSPECT_AND_REPAIR;
    default:
      return 'UNKNOWN';
  }
}

export function crewR4AcceptanceOutcome(state: string): 'PENDING' | 'ACCEPTED' | 'REJECTED' | null {
  const upper = state.toUpperCase();
  if (upper === 'OFFERED' || upper === 'AWAITING_REPLACEMENT') return 'PENDING';
  if (upper === 'DECLINED' || upper === 'REJECTED') return 'REJECTED';
  if (['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUBMITTED', 'COMPLETED'].includes(upper)) return 'ACCEPTED';
  return null;
}

/**
 * Pure adapter mapping M01 `CrewR4TaskSummary` to the `CrewTask` view model used by
 * `app/(crew)/home.tsx` and `app/(crew)/tasks.tsx`. Preserves exact `(projectId, taskId, assignmentId, version)`.
 */
export function crewTaskFromR4Summary(summary: CrewR4TaskSummary): CrewTask {
  const taskMode = crewR4TaskModeFromKind(summary.kind);
  const dueMs = Date.parse(summary.endsAt);
  const dueUrgency: CrewTask['due_urgency'] =
    Number.isFinite(dueMs) && dueMs - Date.now() <= 24 * 60 * 60 * 1000 ? 'urgent' : 'normal';
  const kindUpper = summary.kind.toUpperCase();
  const title = R4_KIND_TITLE[kindUpper] ?? 'Nhiệm vụ hiện trường';
  const stateUpper = summary.state.toUpperCase();
  const isHistory = stateUpper === 'DECLINED' || stateUpper === 'REJECTED';
  return {
    id: summary.taskId,
    projectId: summary.projectId,
    assignmentId: summary.assignmentId,
    crewId: summary.crewId,
    wo_code: summary.taskId,
    title,
    route_code: summary.routeId ? `Tuyến ${summary.routeId.slice(0, 8).toUpperCase()}` : '',
    section_name: '',
    chainage: '',
    locality: '',
    defect_location: '',
    description: '',
    repair_method: '',
    safety_note: '',
    distance_label: '',
    defect_type_code: '',
    batch_size: 1,
    task_mode: taskMode,
    rawMode: kindUpper,
    due_label: summary.endsAt ?? '',
    due_urgency: dueUrgency,
    status: summary.state,
    acceptanceOutcome: crewR4AcceptanceOutcome(summary.state),
    acceptedAt: null,
    rejectedAt: null,
    assignmentStatus: isHistory ? 'HISTORY' : 'ACTIVE',
    isHistory,
    version: summary.version,
    etag: summary.version ? `"${summary.version}"` : undefined,
    coordinates: null,
  };
}

export interface AcceptAndReconcileParams {
  projectId: string;
  taskId: string;
  assignmentId: string;
  deviceId: string;
  etag: string | null | undefined;
  isOnline: boolean;
  idempotencyKey?: string;
}

export interface AcceptAndReconcileResult {
  task: CrewR4TaskSummary | CrewR4TaskDetail;
  etag: string | null;
  reconciledFromM02: boolean;
}

/**
 * M03 online-only accept with lost-response M02 reconciliation:
 * - Blocks offline (never queues M03)
 * - If M03 throws a network/timeout error (no HTTP status), reads M02 and verifies matching
 *   `assignmentId` + `state === 'ACCEPTED'` instead of blindly sending a second accept POST.
 */
export async function acceptAndReconcileCrewTaskR4(
  params: AcceptAndReconcileParams,
): Promise<AcceptAndReconcileResult> {
  if (!params.isOnline) {
    throw new Error('crew_r4_accept_online_only');
  }
  const key = params.idempotencyKey ?? uuidv4();
  try {
    const res = await acceptCrewTaskR4(
      params.projectId,
      params.taskId,
      { assignmentId: params.assignmentId, deviceId: params.deviceId },
      params.etag,
      key,
      { isOnline: true },
    );
    return { task: res.data, etag: res.etag, reconciledFromM02: false };
  } catch (err) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    // Definite HTTP response (e.g. 409, 412, 422, 403): surface directly, do not mask
    if (typeof status === 'number') {
      throw err;
    }
    // Lost response / network timeout: reconcile via M02 matching exact assignmentId
    const detail = await getCrewTaskDetailR4(params.projectId, params.taskId);
    if (
      detail.data.assignmentId === params.assignmentId &&
      ['ACCEPTED', 'IN_PROGRESS', 'SUBMITTED', 'COMPLETED'].includes(detail.data.state.toUpperCase())
    ) {
      return { task: detail.data, etag: detail.etag, reconciledFromM02: true };
    }
    throw err;
  }
}

export interface PrepareBundleOfflineParams {
  port: CrewR4SqlitePort;
  accountScope: string;
  projectId: string;
  taskId: string;
  assignmentId: string;
  downloadBytes: CrewR4EvidenceSyncDeps['downloadBytes'];
  writeLocalFile: CrewR4EvidenceSyncDeps['writeLocalFile'];
  sha256Bytes: CrewR4EvidenceSyncDeps['sha256Bytes'];
  fileExists?: CrewR4EvidenceSyncDeps['fileExists'];
  verifyFile?: CrewR4EvidenceSyncDeps['verifyFile'];
}

/**
 * Fetches M05 bundle + M06 reference evidence and persists them atomically through
 * `crewTaskR4BundleStore.ts`. Safe to re-run when already accepted and bundle is INCOMPLETE
 * (never calls M03).
 */
export async function prepareCrewTaskBundleOfflineR4(
  params: PrepareBundleOfflineParams,
): Promise<CrewR4EvidenceSyncResult> {
  const bundleRes = await getCrewTaskBundleR4(params.projectId, params.taskId, params.assignmentId);
  await saveCrewR4FullBundle(params.port, params.accountScope, bundleRes.data, bundleRes.etag, {
    fileExists: params.fileExists,
    verifyFile: params.verifyFile,
  });
  return downloadAndVerifyCrewR4EvidenceRefs(
    params.port,
    params.accountScope,
    params.projectId,
    params.taskId,
    {
      fetchEvidenceMeta: (projectId, taskId, fileId) => getCrewTaskEvidenceRefR4(projectId, taskId, fileId),
      downloadBytes: params.downloadBytes,
      writeLocalFile: params.writeLocalFile,
      sha256Bytes: params.sha256Bytes,
      fileExists: params.fileExists,
      verifyFile: params.verifyFile,
    },
  );
}

export interface CrewR4OfflineState {
  record: CrewR4StoredBundleRecord | null;
  readinessStatus: CrewR4OfflineReadiness;
  offlineReady: boolean;
  missingFileIds: string[];
}

/**
 * Reads persisted M05 bundle offline (zero network) and reports exact missing evidence fileIds
 * if disk verification fails closed to `INCOMPLETE`.
 */
export async function readCrewTaskOfflineStateR4(
  port: CrewR4SqlitePort,
  accountScope: string,
  projectId: string,
  taskId: string,
  options: CrewR4ReadinessOptions = {},
): Promise<CrewR4OfflineState> {
  const record = await readCrewR4OfflineBundle(port, accountScope, projectId, taskId, options);
  if (!record) {
    return { record: null, readinessStatus: 'INCOMPLETE', offlineReady: false, missingFileIds: [] };
  }
  const missingFileIds = record.bundle.evidenceRefs
    .map((ref) => ref.fileId)
    .filter((fileId) => !record.verifiedEvidence[fileId]);
  return {
    record,
    readinessStatus: record.readinessStatus,
    offlineReady: record.offlineReady,
    missingFileIds,
  };
}

export interface NormalAfterGpsCheckResult {
  accuracyOk: boolean;
  distanceClass: NormalPhotoDistanceClass;
  allowSubmit: boolean;
  keepDraft: boolean;
  warningMessage: string | null;
}

/**
 * Checks NORMAL after-repair photo GPS accuracy (0–60m) separately from distance to target defect:
 * <= 60m OK, > 60–120m WARNING, > 120m BLOCKED_OUTSIDE (keep draft, block submit).
 */
export function evaluateNormalAfterPhotoGpsR4(
  accuracyMeters: number,
  distanceToDefectMeters: number,
): NormalAfterGpsCheckResult {
  const accuracyOk = Number.isFinite(accuracyMeters) && accuracyMeters >= 0 && accuracyMeters <= 60;
  const distanceClass = classifyNormalPhotoDistance(distanceToDefectMeters);
  if (!accuracyOk) {
    return {
      accuracyOk: false,
      distanceClass,
      allowSubmit: false,
      keepDraft: true,
      warningMessage: 'Sai số GPS ảnh sau sửa vượt quá 60 m. Vui lòng chụp lại ở nơi tín hiệu GPS ổn định.',
    };
  }
  if (distanceClass === 'BLOCKED_OUTSIDE') {
    return {
      accuracyOk: true,
      distanceClass,
      allowSubmit: false,
      keepDraft: true,
      warningMessage: 'Ảnh sau sửa cách vị trí lỗi gốc quá 120 m. Bản nháp được giữ lại nhưng khóa nộp.',
    };
  }
  if (distanceClass === 'WARNING') {
    return {
      accuracyOk: true,
      distanceClass,
      allowSubmit: true,
      keepDraft: true,
      warningMessage: 'Cảnh báo: Ảnh sau sửa cách vị trí lỗi gốc từ 60–120 m.',
    };
  }
  return {
    accuracyOk: true,
    distanceClass: 'OK',
    allowSubmit: true,
    keepDraft: true,
    warningMessage: null,
  };
}

/**
 * Sends M07 result batch, inspects every per-entry receipt (even on HTTP 200),
 * splits RETRY entries into a retry batch with a new batchId (preserving clientResultId),
 * and fetches M08 progress.
 */
export async function submitBatchAndInspectReceiptsR4(
  projectId: string,
  taskId: string,
  batch: M07ResultBatchRequest,
  idempotencyKey = uuidv4(),
): Promise<{
  receipts: M07Receipt[];
  accepted: M07Receipt[];
  rejected: M07Receipt[];
  retryBatch: M07ResultBatchRequest | null;
  progress: M08ProgressResponse;
  progressEtag: string | null;
}> {
  const res = await submitCrewTaskResultBatchR4(projectId, taskId, batch, idempotencyKey);
  const receipts = res.data.receipts ?? [];
  const accepted = receipts.filter((r) => r.status === 'ACCEPTED');
  const rejected = receipts.filter((r) => r.status === 'REJECTED');
  const hasRetry = receipts.some((r) => r.status === 'RETRY');
  const retryBatch = hasRetry ? buildRetryBatchFromReceipts(batch, receipts) : null;
  const prog = await getCrewTaskProgressR4(projectId, taskId, {
    assignmentId: batch.assignmentId,
    batchId: batch.batchId,
  });
  return {
    receipts,
    accepted,
    rejected,
    retryBatch,
    progress: prog.data,
    progressEtag: prog.etag,
  };
}

/**
 * Completes SURVEY/MEASURE/FIELD via M09 (never for NORMAL) or submits NORMAL via M10
 * using ONLY `extractRequiredNormalResultIds(progress)`.
 */
export async function finalizeCrewTaskR4(params: {
  kind: string;
  projectId: string;
  taskId: string;
  assignmentId: string;
  etag: string | null | undefined;
  finishedAt: string;
  lateReason?: string | null;
  zeroFindings?: boolean;
  resultIds?: string[];
  progress?: M08ProgressResponse;
  idempotencyKey?: string;
}) {
  const kindUpper = params.kind.toUpperCase();
  if (kindUpper === 'NORMAL') {
    if (!params.progress) {
      throw new Error('progress_snapshot_required');
    }
    const requiredIds = extractRequiredNormalResultIds(params.progress);
    const req: M10SubmitNormalRequest = {
      assignmentId: params.assignmentId,
      round: params.progress.round,
      resultIds: requiredIds,
      lateReason: params.lateReason ?? null,
      finishedAt: params.finishedAt,
    };
    return submitNormalCrewTaskR4(
      params.projectId,
      params.taskId,
      req,
      params.etag ?? params.progress.version,
      params.idempotencyKey,
      params.progress,
    );
  }
  const req: M09CompleteRequest = {
    assignmentId: params.assignmentId,
    resultIds: params.zeroFindings ? [] : (params.resultIds ?? []),
    zeroFindings: Boolean(params.zeroFindings),
    lateReason: params.lateReason ?? null,
    finishedAt: params.finishedAt,
  };
  return completeCrewTaskR4(params.projectId, params.taskId, req, params.etag, params.idempotencyKey);
}

export interface UseCrewR4TaskFlowState {
  detail: CrewR4TaskDetail | null;
  etag: string | null;
  bundleRecord: CrewR4StoredBundleRecord | null;
  missingFileIds: string[];
  progress: M08ProgressResponse | null;
  loading: boolean;
  busy: boolean;
  error: CrewR4ClassifiedError | null;
  notice: string | null;
  refresh: () => Promise<void>;
  accept: (deviceId: string, isOnline?: boolean) => Promise<void>;
  decline: (reason: string) => Promise<void>;
  downloadBundle: (deps: Pick<PrepareBundleOfflineParams, 'downloadBytes' | 'writeLocalFile' | 'sha256Bytes'>) => Promise<void>;
  loadProgress: () => Promise<void>;
  completeSurveyZeroFindings: (finishedAt?: string, lateReason?: string | null) => Promise<void>;
  submitNormalRound: (finishedAt?: string, lateReason?: string | null) => Promise<void>;
}

export function useCrewR4TaskFlow(projectId: string, taskId: string): UseCrewR4TaskFlowState {
  const user = useAuthStore((s) => s.user);
  const [detail, setDetail] = useState<CrewR4TaskDetail | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [bundleRecord, setBundleRecord] = useState<CrewR4StoredBundleRecord | null>(null);
  const [missingFileIds, setMissingFileIds] = useState<string[]>([]);
  const [progress, setProgress] = useState<M08ProgressResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CrewR4ClassifiedError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const getScope = useCallback(() => {
    const actorId = user?.id ?? '';
    const env = apiClient.defaults?.baseURL || 'default';
    if (!actorId) return null;
    return buildCrewR4AccountScope({ environment: env, actorId, role: 'REPAIR_CREW' });
  }, [user?.id]);

  const refresh = useCallback(async () => {
    if (!projectId || !taskId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getCrewTaskDetailR4(projectId, taskId);
      if (!mounted.current) return;
      setDetail(res.data);
      setEtag(res.etag);
      const scope = getScope();
      if (scope) {
        try {
          const port = await openDefaultCrewR4SqlitePort();
          const offline = await readCrewTaskOfflineStateR4(port, scope, projectId, taskId);
          if (mounted.current) {
            setBundleRecord(offline.record);
            setMissingFileIds(offline.missingFileIds);
          }
        } catch {
          // Local store read failure leaves readiness INCOMPLETE until re-downloaded.
        }
      }
    } catch (err) {
      if (!mounted.current) return;
      const classified = classifyCrewR4Error(err);
      setError(classified);
      const scope = getScope();
      if (scope) {
        try {
          const port = await openDefaultCrewR4SqlitePort();
          const offline = await readCrewTaskOfflineStateR4(port, scope, projectId, taskId);
          if (mounted.current && offline.record) {
            setBundleRecord(offline.record);
            setMissingFileIds(offline.missingFileIds);
            setNotice('Đang hiển thị gói nhiệm vụ đã lưu ngoại tuyến.');
          }
        } catch {
          // Ignore offline fallback error.
        }
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [projectId, taskId, getScope]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const accept = useCallback(
    async (deviceId: string, isOnline = true) => {
      if (!detail || busy) return;
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        const res = await acceptAndReconcileCrewTaskR4({
          projectId,
          taskId,
          assignmentId: detail.assignmentId,
          deviceId,
          etag,
          isOnline,
        });
        if (!mounted.current) return;
        setEtag(res.etag);
        setNotice(
          res.reconciledFromM02
            ? 'Đã đối soát từ máy chủ: nhiệm vụ đã được nhận. Hãy tải gói M05/M06.'
            : 'Đã nhận nhiệm vụ. Tiếp tục tải gói M05 và ảnh tham chiếu M06.',
        );
        await refresh();
      } catch (err) {
        if (mounted.current) setError(classifyCrewR4Error(err));
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [detail, busy, projectId, taskId, etag, refresh],
  );

  const decline = useCallback(
    async (reason: string) => {
      if (!detail || busy) return;
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        const res = await declineCrewTaskR4(
          projectId,
          taskId,
          { assignmentId: detail.assignmentId, reason, actions: detail.actions },
          etag,
        );
        if (!mounted.current) return;
        setEtag(res.etag);
        setNotice('Đã từ chối nhiệm vụ.');
        await refresh();
      } catch (err) {
        if (mounted.current) setError(classifyCrewR4Error(err));
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [detail, busy, projectId, taskId, etag, refresh],
  );

  const downloadBundle = useCallback(
    async (deps: Pick<PrepareBundleOfflineParams, 'downloadBytes' | 'writeLocalFile' | 'sha256Bytes'>) => {
      const assignmentId = detail?.assignmentId ?? bundleRecord?.assignmentId;
      const scope = getScope();
      if (!assignmentId || !scope || busy) return;
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        const port = await openDefaultCrewR4SqlitePort();
        const res = await prepareCrewTaskBundleOfflineR4({
          port,
          accountScope: scope,
          projectId,
          taskId,
          assignmentId,
          ...deps,
        });
        if (!mounted.current) return;
        setBundleRecord(res.record);
        setMissingFileIds([...res.missingFileIds, ...res.mismatchedFileIds]);
        setNotice(
          res.offlineReady
            ? 'Gói nhiệm vụ M05 và toàn bộ ảnh tham chiếu M06 đã sẵn sàng ngoại tuyến.'
            : `Thiếu hoặc sai mã băm ${res.missingFileIds.length + res.mismatchedFileIds.length} tệp tham chiếu. Vui lòng tải lại M05/M06.`,
        );
      } catch (err) {
        if (mounted.current) setError(classifyCrewR4Error(err));
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [detail, bundleRecord, getScope, busy, projectId, taskId],
  );

  const loadProgress = useCallback(async () => {
    const assignmentId = detail?.assignmentId ?? bundleRecord?.assignmentId;
    if (!assignmentId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await getCrewTaskProgressR4(projectId, taskId, { assignmentId });
      if (!mounted.current) return;
      setProgress(res.data);
      setEtag(res.etag ?? etag);
    } catch (err) {
      if (mounted.current) setError(classifyCrewR4Error(err));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [detail, bundleRecord, busy, projectId, taskId, etag]);

  const completeSurveyZeroFindings = useCallback(
    async (finishedAt = new Date().toISOString(), lateReason: string | null = null) => {
      if (!detail || busy) return;
      setBusy(true);
      setError(null);
      try {
        const res = await finalizeCrewTaskR4({
          kind: detail.kind,
          projectId,
          taskId,
          assignmentId: detail.assignmentId,
          etag,
          finishedAt,
          lateReason,
          zeroFindings: true,
          resultIds: [],
        });
        if (!mounted.current) return;
        setEtag(res.etag);
        setNotice('Đã hoàn tất khảo sát (0 lỗi).');
        await refresh();
      } catch (err) {
        if (mounted.current) setError(classifyCrewR4Error(err));
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [detail, busy, projectId, taskId, etag, refresh],
  );

  const submitNormalRound = useCallback(
    async (finishedAt = new Date().toISOString(), lateReason: string | null = null) => {
      if (!detail || !progress || busy) return;
      setBusy(true);
      setError(null);
      try {
        const res = await finalizeCrewTaskR4({
          kind: 'NORMAL',
          projectId,
          taskId,
          assignmentId: detail.assignmentId,
          etag: etag ?? progress.version,
          finishedAt,
          lateReason,
          progress,
        });
        if (!mounted.current) return;
        setEtag(res.etag);
        setNotice(
          res.data.routeReleased
            ? 'Đã nộp vòng sửa chữa và tuyến đã mở khóa.'
            : 'Đã nộp vòng sửa chữa. Tuyến vẫn khóa cho đến khi Giám sát xác nhận (W31).',
        );
        await refresh();
      } catch (err) {
        if (mounted.current) setError(classifyCrewR4Error(err));
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [detail, progress, busy, projectId, taskId, etag, refresh],
  );

  return {
    detail,
    etag,
    bundleRecord,
    missingFileIds,
    progress,
    loading,
    busy,
    error,
    notice,
    refresh,
    accept,
    decline,
    downloadBundle,
    loadProgress,
    completeSurveyZeroFindings,
    submitNormalRound,
  };
}
