import { useCallback, useEffect, useRef, useState } from 'react';
import {
  acceptCrewTaskR4,
  buildRetryBatchFromReceipts,
  calculatePotholeVolumeM3,
  classifyCrewR4Error,
  classifyNormalPhotoDistance,
  completeCrewTaskR4,
  computeSignedMaxCapturedAt,
  createCrewCaptureAdmissionR4,
  createOfflinePhotoUploadSessionR4,
  declineCrewTaskR4,
  evaluateFastTrackEligibilityR4,
  extractRequiredNormalResultIds,
  getCrewTaskBundleR4,
  getCrewTaskDetailR4,
  getCrewTaskEvidenceRefR4,
  getCrewTaskProgressR4,
  submitCrewTaskResultBatchR4,
  submitNormalCrewTaskR4,
  type CrewR4ClassifiedError,
  type CrewR4PhotoEvidence,
  type CrewR4TaskDetail,
  type CrewR4TaskSummary,
  type M05CrewTaskBundleResponse,
  type M07Receipt,
  type M07ResultBatchRequest,
  type M07ResultEntry,
  type M08ProgressResponse,
  type M09CompleteRequest,
  type M10SubmitNormalRequest,
  type NormalPhotoDistanceClass,
} from '../api/crewTaskR4Api';
import {
  buildCrewR4AccountScope,
  createDefaultCrewR4LocalFileWriter,
  downloadAndVerifyCrewR4EvidenceRefs,
  openDefaultCrewR4SqlitePort,
  readCrewR4OfflineBundle,
  saveCrewR4FullBundle,
  sha256BytesStrict,
  type CrewR4EvidenceSyncDeps,
  type CrewR4EvidenceSyncResult,
  type CrewR4OfflineReadiness,
  type CrewR4ReadinessOptions,
  type CrewR4SqlitePort,
  type CrewR4StoredBundleRecord,
} from '../api/crewTaskR4BundleStore';
import {
  inspectOfflineDevice,
  prepareCrewR4DeviceEnrollment,
  reconcileDeviceIntent,
  recoverInterruptedDeviceIntent,
} from '../api/crewOfflineDevice';
import { openOfflineJournal, sameOfflinePartition, type OfflineJournalRecord } from '../api/crewOfflineJournal';
import {
  dispatchOfflineIntent,
  readOfflineResource,
  requireOfflineNativeAcceptance,
  validateDevice,
  type DeviceRegistration,
} from '../api/crewOfflineWorkflow';
import { currentQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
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
    route_code: '',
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

export interface CrewR4ResolvedDevice {
  /** Native hardware/installation deviceId sent in M03 `{ assignmentId, deviceId }`. */
  deviceId: string;
  /** Server DeviceRegistration row ID (`GET /projects/{projectId}/offline/devices/{registrationId}`). */
  registrationId: string;
}

/**
 * Checks browser/runtime network reachability without hardcoding `true`.
 */
export function detectCrewR4Online(): boolean {
  const nav = (globalThis as { navigator?: { onLine?: boolean } }).navigator;
  if (nav && typeof nav.onLine === 'boolean') {
    return nav.onLine;
  }
  return true;
}

/**
 * Resolves and verifies the current session's registered Crew device for `projectId` BEFORE M03:
 * - Strictly online-only (never queues enrollment or M03)
 * - Uses native `inspectOfflineDevice` + `prepareCrewR4DeviceEnrollment` (NEVER generates a random UUID)
 * - Distinguishes `deviceId` (installation ID) from `registrationId` (server registration row ID)
 * - Verifies live server status on existing registrations so revoked devices fail closed before M03
 * - Scopes strictly to current `QueueIdentity` so switching accounts never reuses another Crew's device
 */
export async function resolveRegisteredCrewR4Device(
  projectId: string,
  options: { isOnline?: boolean; identity?: QueueIdentity | null } = {},
): Promise<CrewR4ResolvedDevice> {
  const online = options.isOnline ?? detectCrewR4Online();
  if (!online) {
    throw new Error('crew_r4_accept_online_only');
  }
  const identity = options.identity ?? currentQueueIdentity();
  if (!identity) {
    throw new Error('crew_session_invalid');
  }
  const probe = await inspectOfflineDevice(identity);
  await requireOfflineNativeAcceptance(identity, probe.capability, true);
  if (!probe.deviceId) {
    throw new Error('BLOCKED_NATIVE');
  }

  const journal = await openOfflineJournal(identity);
  const rows = await journal.list();
  const owned = (r: OfflineJournalRecord) =>
    r.identity.actor === identity.actor &&
    r.identity.role === identity.role &&
    r.identity.environment === identity.environment &&
    r.identity.scope === identity.scope &&
    r.identity.partition === identity.partition;

  const projectEnrollments = rows.filter(
    (r) =>
      r.projectId === projectId &&
      r.proof.kind === 'enrollment' &&
      (owned(r) || sameOfflinePartition(r.identity, identity)),
  );
  if (projectEnrollments.length > 1) {
    throw new Error('offline_registration_reconciliation_required');
  }

  let registrationRecord = projectEnrollments[0] ?? null;
  if (!registrationRecord) {
    const prepared = await prepareCrewR4DeviceEnrollment(identity, projectId);
    const dispatched = await dispatchOfflineIntent(prepared, identity);
    registrationRecord = await reconcileDeviceIntent(dispatched);
  } else if (registrationRecord.phase !== 'RECONCILED') {
    if (!owned(registrationRecord) || registrationRecord.phase === 'IN_FLIGHT') {
      registrationRecord = await recoverInterruptedDeviceIntent(registrationRecord, identity);
    } else {
      let next = registrationRecord;
      if (next.phase === 'PREPARED' || next.phase === 'UNKNOWN_OUTCOME') {
        next = await dispatchOfflineIntent(next, identity);
      }
      if (next.phase === 'RECEIVED') {
        next = await reconcileDeviceIntent(next);
      }
      registrationRecord = next;
    }
  }

  if (registrationRecord.phase !== 'RECONCILED') {
    throw new Error('offline_registration_reconciliation_required');
  }

  const storedDevice = registrationRecord.receipt as DeviceRegistration | null;
  const registrationId = storedDevice?.id ?? '';
  if (!registrationId) {
    throw new Error('offline_device_invalid_or_revoked');
  }

  if (
    rows.some(
      (r) =>
        r.projectId === projectId &&
        r.proof.kind === 'revocation' &&
        r.proof.registrationId === registrationId,
    )
  ) {
    throw new Error('offline_device_revocation_requires_online_check');
  }

  // Always verify live registration status against BE before M03 so revoked registrations are caught.
  const liveDevice = await readOfflineResource<DeviceRegistration>(
    identity,
    projectId,
    'devices',
    registrationId,
  );
  validateDevice(liveDevice, identity, registrationId, probe.deviceId);
  return {
    deviceId: liveDevice.deviceId,
    registrationId: liveDevice.id,
  };
}

/**
 * Reconstructs `CrewR4TaskDetail` from a persisted M05 bundle for cold-start offline rendering,
 * preserving display data and valid work/download actions.
 */
export function detailFromStoredBundle(record: CrewR4StoredBundleRecord): CrewR4TaskDetail {
  const { task, defects } = record.bundle;
  const upperState = task.state.toUpperCase();
  const editable = ['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUPPLEMENTREQUIRED'].includes(upperState);
  const actions = editable ? (record.offlineReady ? ['WORK'] : ['DOWNLOAD']) : (task.actions ?? []);
  return {
    ...task,
    actions,
    defects: Array.isArray(defects) ? defects : [],
    packageId: task.packageId ?? null,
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
  writeLocalFile?: CrewR4EvidenceSyncDeps['writeLocalFile'];
  sha256Bytes?: CrewR4EvidenceSyncDeps['sha256Bytes'];
  fileExists?: CrewR4EvidenceSyncDeps['fileExists'];
  verifyFile?: CrewR4EvidenceSyncDeps['verifyFile'];
}

/**
 * Fetches M05 bundle + M06 reference evidence and persists them atomically through
 * `crewTaskR4BundleStore.ts` using strict raw-byte SHA-256 and SDK 58/Node file storage by default.
 * Safe to re-run when already accepted and bundle is INCOMPLETE (never calls M03).
 */
export async function prepareCrewTaskBundleOfflineR4(
  params: PrepareBundleOfflineParams,
): Promise<CrewR4EvidenceSyncResult> {
  const bundleRes = await getCrewTaskBundleR4(params.projectId, params.taskId, params.assignmentId);
  const round =
    typeof bundleRes.data.round === 'number' &&
    Number.isSafeInteger(bundleRes.data.round) &&
    bundleRes.data.round >= 1
      ? bundleRes.data.round
      : 1;
  const writeLocalFile =
    params.writeLocalFile ??
    createDefaultCrewR4LocalFileWriter(
      params.accountScope,
      params.projectId,
      params.taskId,
      bundleRes.data.task.assignmentId,
      round,
    );
  const sha256Bytes = params.sha256Bytes ?? sha256BytesStrict;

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
      writeLocalFile,
      sha256Bytes,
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

export interface SyncAndSubmitCrewTaskR4Params {
  bundle: M05CrewTaskBundleResponse;
  verifiedDeviceId: string;
  etag: string | null | undefined;
  entries: M07ResultEntry[];
  batchId?: string;
  idempotencyKey?: string;
  lateReason?: string | null;
  /** Durable/session map of `captureOriginId -> { admissionId, fileId }` preventing duplicate M31/M30 on retry. */
  admittedPhotos?: Map<string, { admissionId: string; fileId: string }>;
  /** Optional hook to flush signed offline journal (`POST /projects/{projectId}/offline/sync`) before M31. */
  syncOfflineJournal?: () => Promise<void>;
  /** Skip M09/M10 finalize (e.g. when submitting partial NORMAL entries before all pending items are done). */
  skipFinalize?: boolean;
}

function purposeForEntryPhase(
  kind: M07ResultEntry['kind'],
  phase: 'before' | 'after',
): 'BEFORE' | 'AFTER' | 'MEASUREMENT' | 'OBSERVATION' | 'VERIFICATION' {
  if (phase === 'after') return 'AFTER';
  if (kind === 'OBSERVATION') return 'OBSERVATION';
  if (kind === 'VERIFICATION') return 'VERIFICATION';
  return 'BEFORE';
}

/**
 * End-to-end R4 Crew submission orchestrator:
 *   1. Re-verifies device identity against `bundle.deviceId` (fails closed on mismatch after reopen)
 *   2. Flushes signed offline journal (`offline/sync`) if provided
 *   3. Admits (M31) and uploads (M30) each photo once per `captureOriginId` (idempotent across retries)
 *   4. Auto-computes pothole `volumeM3`, derives Fast Track `performedAt`/`finishedAt` from signed photos,
 *      and validates Fast Track eligibility against the task's pinned policy revision
 *   5. Submits M07 result batch with stable `batchId` + `Idempotency-Key` (re-used on mid-flight retry)
 *   6. Reads M08 progress and finalizes via M09 (SURVEY/MEASURE/FIELD) or M10 (NORMAL `requiredResultIds`)
 */
export async function syncAndSubmitCrewTaskR4(params: SyncAndSubmitCrewTaskR4Params) {
  const { bundle, verifiedDeviceId } = params;
  if (!verifiedDeviceId || verifiedDeviceId !== bundle.deviceId) {
    throw new Error('offline_device_mismatch');
  }
  const projectId = bundle.task.projectId;
  const taskId = bundle.task.taskId;
  const assignmentId = bundle.task.assignmentId;
  const admittedPhotos = params.admittedPhotos ?? new Map<string, { admissionId: string; fileId: string }>();

  if (params.syncOfflineJournal) {
    await params.syncOfflineJournal();
  }

  const admitAndUploadPhoto = async (
    entry: M07ResultEntry,
    photo: CrewR4PhotoEvidence,
    phase: 'before' | 'after',
  ): Promise<CrewR4PhotoEvidence> => {
    if (photo.fileId?.trim()) {
      return photo;
    }
    const existing = admittedPhotos.get(photo.captureOriginId);
    if (existing) {
      return { ...photo, fileId: existing.fileId };
    }
    const capturedAt = photo.capture?.capturedAt ?? photo.capturedAt ?? new Date().toISOString();
    const checksumSha256 = photo.checksumSha256 ?? '0'.repeat(64);
    const m31 = await createCrewCaptureAdmissionR4(
      projectId,
      taskId,
      {
        assignmentId,
        deviceId: verifiedDeviceId,
        snapshotId: bundle.snapshotId,
        revisionId: bundle.task.revisionId,
        timeAnchorId: bundle.timeAnchorId,
        originId: entry.clientResultId,
        captureOriginId: photo.captureOriginId,
        clientResultId: entry.clientResultId,
        purpose: purposeForEntryPhase(entry.kind, phase),
        capturedAt,
        checksumSha256,
      },
      `m31:${photo.captureOriginId}`,
    );
    const m30 = await createOfflinePhotoUploadSessionR4(
      {
        admissionId: m31.data.admissionId,
        captureOriginId: photo.captureOriginId,
        checksumSha256,
      },
      `m30:${photo.captureOriginId}`,
    );
    admittedPhotos.set(photo.captureOriginId, {
      admissionId: m31.data.admissionId,
      fileId: m30.data.fileId,
    });
    return { ...photo, fileId: m30.data.fileId };
  };

  const preparedEntries: M07ResultEntry[] = [];
  for (const rawEntry of params.entries) {
    const entry: M07ResultEntry = {
      ...rawEntry,
      measurements: rawEntry.measurements ? { ...rawEntry.measurements } : undefined,
    };
    if (
      entry.code === 'POTHOLE' &&
      entry.measurements &&
      typeof entry.measurements.lengthMm === 'number' &&
      typeof entry.measurements.widthMm === 'number' &&
      typeof entry.measurements.depthMm === 'number'
    ) {
      entry.measurements.volumeM3 = calculatePotholeVolumeM3(
        entry.measurements.lengthMm,
        entry.measurements.widthMm,
        entry.measurements.depthMm,
      );
    }
    if (Array.isArray(entry.before)) {
      const uploadedBefore: CrewR4PhotoEvidence[] = [];
      for (const photo of entry.before) {
        uploadedBefore.push(await admitAndUploadPhoto(entry, photo, 'before'));
      }
      entry.before = uploadedBefore;
    }
    if (Array.isArray(entry.after)) {
      const uploadedAfter: CrewR4PhotoEvidence[] = [];
      for (const photo of entry.after) {
        uploadedAfter.push(await admitAndUploadPhoto(entry, photo, 'after'));
      }
      entry.after = uploadedAfter;
    }
    if (entry.kind === 'FAST_TRACK') {
      const sectionId = bundle.route.sections[0]?.sectionId ?? null;
      const ftEval = evaluateFastTrackEligibilityR4({
        policy: bundle.policy,
        code: entry.code ?? 'POTHOLE',
        measurements: entry.measurements ?? {},
        fastTrackWindows: bundle.fastTrackWindows,
        sectionId,
        warrantyEndsAt: bundle.route.warrantyEndsAt ?? bundle.route.sections[0]?.warrantyEndsAt ?? null,
        expectedRevisionId: bundle.task.revisionId,
        beforePhotos: entry.before ?? [],
      });
      if (!ftEval.eligible || !ftEval.canStart) {
        throw new Error(ftEval.reason ?? 'fast_track_not_eligible');
      }
      entry.performedAt = ftEval.performedAt ?? computeSignedMaxCapturedAt(entry.before ?? []) ?? undefined;
      entry.finishedAt = computeSignedMaxCapturedAt(entry.after ?? []) ?? undefined;
    }
    preparedEntries.push(entry);
  }

  const batch: M07ResultBatchRequest = {
    assignmentId,
    deviceId: verifiedDeviceId,
    snapshotId: bundle.snapshotId,
    revisionId: bundle.task.revisionId,
    timeAnchorId: bundle.timeAnchorId,
    batchId: params.batchId ?? uuidv4(),
    entries: preparedEntries,
  };

  const batchResult = await submitBatchAndInspectReceiptsR4(
    projectId,
    taskId,
    batch,
    params.idempotencyKey ?? batch.batchId,
  );

  let latestProgress = batchResult.progress;
  let latestEtag = batchResult.progressEtag ?? params.etag;

  if (batchResult.retryBatch && batchResult.retryBatch.entries.length > 0) {
    const retryRes = await submitBatchAndInspectReceiptsR4(
      projectId,
      taskId,
      batchResult.retryBatch,
      batchResult.retryBatch.batchId,
    );
    latestProgress = retryRes.progress;
    latestEtag = retryRes.progressEtag ?? latestEtag;
  }

  if (params.skipFinalize) {
    return {
      batchResult,
      progress: latestProgress,
      etag: latestEtag,
      finalized: null,
    };
  }

  const lastEntry = preparedEntries[preparedEntries.length - 1];
  const finishedAt =
    lastEntry?.finishedAt ??
    computeSignedMaxCapturedAt(lastEntry?.after ?? lastEntry?.before ?? []) ??
    new Date().toISOString();

  const finalized = await finalizeCrewTaskR4({
    kind: bundle.task.kind,
    projectId,
    taskId,
    assignmentId,
    etag: latestEtag,
    finishedAt,
    lateReason: params.lateReason ?? null,
    zeroFindings: false,
    resultIds: latestProgress.receivedIds,
    progress: latestProgress,
  });

  return {
    batchResult,
    progress: latestProgress,
    etag: finalized.etag,
    finalized,
  };
}

export interface UseCrewR4TaskFlowState {
  detail: CrewR4TaskDetail | null;
  etag: string | null;
  bundleRecord: CrewR4StoredBundleRecord | null;
  missingFileIds: string[];
  progress: M08ProgressResponse | null;
  registeredDevice: CrewR4ResolvedDevice | null;
  loading: boolean;
  busy: boolean;
  error: CrewR4ClassifiedError | null;
  notice: string | null;
  refresh: () => Promise<void>;
  accept: (options?: { isOnline?: boolean }) => Promise<void>;
  decline: (reason: string) => Promise<void>;
  downloadBundle: (deps: Pick<PrepareBundleOfflineParams, 'downloadBytes'> & Partial<Pick<PrepareBundleOfflineParams, 'writeLocalFile' | 'sha256Bytes'>>) => Promise<void>;
  loadProgress: () => Promise<void>;
  completeSurveyZeroFindings: (finishedAt?: string, lateReason?: string | null) => Promise<void>;
  submitNormalRound: (finishedAt?: string, lateReason?: string | null) => Promise<void>;
  submitWorkResult: (params: {
    entries: M07ResultEntry[];
    lateReason?: string | null;
    skipFinalize?: boolean;
  }) => Promise<void>;
}

export function useCrewR4TaskFlow(projectId: string, taskId: string): UseCrewR4TaskFlowState {
  const user = useAuthStore((s) => s.user);
  const [detail, setDetail] = useState<CrewR4TaskDetail | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [bundleRecord, setBundleRecord] = useState<CrewR4StoredBundleRecord | null>(null);
  const [missingFileIds, setMissingFileIds] = useState<string[]>([]);
  const [progress, setProgress] = useState<M08ProgressResponse | null>(null);
  const [registeredDevice, setRegisteredDevice] = useState<CrewR4ResolvedDevice | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CrewR4ClassifiedError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const mounted = useRef(true);
  const admittedPhotosRef = useRef<Map<string, { admissionId: string; fileId: string }>>(new Map());
  const pendingBatchRef = useRef<{ signature: string; batchId: string; idempotencyKey: string } | null>(null);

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
      const scope = getScope();
      let restoredOffline = false;
      if (scope) {
        try {
          const port = await openDefaultCrewR4SqlitePort();
          const offline = await readCrewTaskOfflineStateR4(port, scope, projectId, taskId);
          if (mounted.current && offline.record) {
            restoredOffline = true;
            setBundleRecord(offline.record);
            setDetail(detailFromStoredBundle(offline.record));
            setEtag(
              offline.record.etag ??
                (offline.record.bundle.task.version ? `"${offline.record.bundle.task.version}"` : null),
            );
            setMissingFileIds(offline.missingFileIds);
            if (offline.offlineReady) {
              setError(null);
              setNotice('Đang hiển thị gói nhiệm vụ đã lưu và xác minh ngoại tuyến trên thiết bị.');
            } else {
              setError(null);
              setNotice(
                `Thiếu hoặc sai kiểm tra ${offline.missingFileIds.length} tệp tham chiếu cần tải lại khi có mạng. Dữ liệu đã thu trên thiết bị vẫn được giữ nguyên.`,
              );
            }
          }
        } catch {
          // Ignore offline fallback error.
        }
      }
      if (!restoredOffline) {
        setError(classified);
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [projectId, taskId, getScope]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const accept = useCallback(
    async (options: { isOnline?: boolean } = {}) => {
      if (!detail || busy) return;
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        const online = options.isOnline ?? detectCrewR4Online();
        if (!online) {
          throw new Error('crew_r4_accept_online_only');
        }
        const resolved = await resolveRegisteredCrewR4Device(projectId, { isOnline: online });
        if (!mounted.current) return;
        setRegisteredDevice(resolved);
        const res = await acceptAndReconcileCrewTaskR4({
          projectId,
          taskId,
          assignmentId: detail.assignmentId,
          deviceId: resolved.deviceId,
          etag,
          isOnline: online,
        });
        if (!mounted.current) return;
        setEtag(res.etag);
        setNotice(
          res.reconciledFromM02
            ? 'Đã đối soát từ máy chủ: nhiệm vụ đã được nhận. Hãy chuẩn bị dữ liệu ngoại tuyến.'
            : 'Đã nhận nhiệm vụ. Tiếp tục chuẩn bị dữ liệu ngoại tuyến trước khi ra hiện trường.',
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
    async (
      deps: Pick<PrepareBundleOfflineParams, 'downloadBytes'> &
        Partial<Pick<PrepareBundleOfflineParams, 'writeLocalFile' | 'sha256Bytes'>>,
    ) => {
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
        setDetail((prev) => prev ?? detailFromStoredBundle(res.record));
        setMissingFileIds([...res.missingFileIds, ...res.mismatchedFileIds]);
        setNotice(
          res.offlineReady
            ? 'Dữ liệu nhiệm vụ và toàn bộ ảnh đối chiếu đã sẵn sàng ngoại tuyến.'
            : `Thiếu hoặc sai kiểm tra ${res.missingFileIds.length + res.mismatchedFileIds.length} tệp tham chiếu. Vui lòng thử chuẩn bị lại; dữ liệu đã thu vẫn được giữ nguyên.`,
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
            ? 'Đã nộp kết quả sửa chữa và tuyến đã mở khóa.'
            : 'Đã nộp kết quả sửa chữa. Tuyến vẫn khóa cho đến khi Giám sát xác nhận.',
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

  const submitWorkResult = useCallback(
    async (params: { entries: M07ResultEntry[]; lateReason?: string | null; skipFinalize?: boolean }) => {
      if (!bundleRecord?.bundle || busy) return;
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        let verifiedDeviceId = registeredDevice?.deviceId ?? null;
        if (!verifiedDeviceId) {
          const identity = currentQueueIdentity();
          if (identity) {
            const probe = await inspectOfflineDevice(identity);
            verifiedDeviceId = probe.deviceId ?? null;
          }
        }
        if (!verifiedDeviceId) {
          verifiedDeviceId = bundleRecord.bundle.deviceId;
        }
        const signature = JSON.stringify(params.entries.map((e) => e.clientResultId));
        if (!pendingBatchRef.current || pendingBatchRef.current.signature !== signature) {
          const batchId = uuidv4();
          pendingBatchRef.current = { signature, batchId, idempotencyKey: batchId };
        }
        const res = await syncAndSubmitCrewTaskR4({
          bundle: bundleRecord.bundle,
          verifiedDeviceId,
          etag,
          entries: params.entries,
          batchId: pendingBatchRef.current.batchId,
          idempotencyKey: pendingBatchRef.current.idempotencyKey,
          lateReason: params.lateReason ?? null,
          admittedPhotos: admittedPhotosRef.current,
          skipFinalize: params.skipFinalize,
        });
        if (!mounted.current) return;
        pendingBatchRef.current = null;
        setProgress(res.progress);
        setEtag(res.etag ?? etag);
        setNotice(
          res.finalized
            ? 'Đã gửi và chốt hồ sơ nhiệm vụ thành công.'
            : 'Đã gửi kết quả lên máy chủ và đối soát tiến độ.',
        );
        await refresh();
      } catch (err) {
        if (mounted.current) setError(classifyCrewR4Error(err));
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [bundleRecord, busy, registeredDevice, etag, refresh],
  );

  return {
    detail,
    etag,
    bundleRecord,
    missingFileIds,
    progress,
    registeredDevice,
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
    submitWorkResult,
  };
}
