import type { CameraCapturedPicture } from 'expo-camera';
import type { CaptureMetadata } from '../components/ViewFinder';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  acceptCrewTaskR4,
  buildRetryBatchFromReceipts,
  calculatePotholeVolumeM3,
  classifyCrewR4Error,
  classifyNormalPhotoDistance,
  completeCrewTaskR4,
  computeSignedMaxCapturedAt,
  crewFastTrackSectionAtPoint,
  declineCrewTaskR4,
  downloadCrewR4EvidenceContent,
  downloadCrewR4PreparedEvidence,
  evaluateFastTrackEligibilityR4,
  extractRequiredNormalResultIds,
  getCrewTaskBundleR4,
  getCrewTaskDetailR4,
  getCrewTaskEvidenceRefR4,
  getCrewTaskPreparationR4,
  getCrewTaskProgressR4,
  serializeCrewR4ResultBatch,
  submitCrewTaskResultBatchR4,
  submitNormalCrewTaskR4,
  type CrewR4Incident,
  type CrewR4ClassifiedError,
  type CrewR4PhotoEvidence,
  type CrewR4TaskDetail,
  type CrewR4TaskSummary,
  type CrewR4Timing,
  type M03AcceptRequest,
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
  decryptCrewR4PreparedEvidence,
  openDefaultCrewR4SqlitePort,
  openCrewR4PreparationFiles,
  readCrewR4OfflineBundle,
  recordCrewR4BundleAuthority,
  saveAndPrepareCrewR4Bundle,
  sha256BytesStrict,
  type CrewR4EvidenceSyncDeps,
  type CrewR4EvidenceSyncResult,
  type CrewR4OfflineReadiness,
  type CrewR4ReadinessOptions,
  type CrewR4SqlitePort,
  type CrewR4StoredBundleRecord,
} from '../api/crewTaskR4BundleStore';
import { readCrewR4TaskAuthority } from '../api/crewTaskR4AuthorityRead';
import {
  inspectOfflineDevice,
  prepareCrewR4DeviceEnrollment,
  reconcileDeviceIntent,
  recoverInterruptedDeviceIntent,
  saveCrewR4BundleSource,
  crewOfflineNative,
  deviceBinding,
} from '../api/crewOfflineDevice';
import { openOfflineJournal, sameOfflinePartition, type OfflineJournalRecord } from '../api/crewOfflineJournal';
import {
  dispatchOfflineIntent,
  offlineProjectPath,
  readOfflineResource,
  requireOfflineNativeAcceptance,
  validateDevice,
  type DeviceRegistration,
} from '../api/crewOfflineWorkflow';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import type { CrewTask } from '../api/crewApi';
import { TaskMode } from '../types/enums';
import { uuidv4 } from '../utils/uuid';
import { apiClient } from '../api/client';
import { getCrewFileMetadata } from '../api/crewApi';
import {
  crewR4FinalJournal,
  crewR4HasPendingWork,
  findCrewR4ProgressBatch,
  finishCrewWorkR4,
  latestCrewProvenFinish,
  mergeCrewR4Receipts,
  readCrewR4DraftReceipts,
  readScopedCrewR4Progress,
  withCrewFieldProgress,
  type CrewR4ResultAttempt,
  type CrewR4WorkSubmission,
} from '../api/crewR4SubmissionJournal';
import { hasCrewR4IncidentCommand, runCrewR4IncidentCommand } from '../api/crewR4IncidentJournal';
import {
  canCrewR4SubmitIncidentVerification, crewR4IncidentAllowsOriginal, crewR4IncidentResolvesEntry, findCrewR4IncidentCandidate,
  isCrewR4IncidentOpen,
} from '../api/crewR4Incidents';
import { useAuthStore } from '../store/auth';
import { crewReadGuard } from '../api/crewSafetyWorkflow';
import {
  assertCrewR4NewWorkSubmission,
  completeCrewR4Repair,
  confirmCrewR4BeforePhotos,
  countCrewR4HistoricalDrafts,
  observeCrewR4LockedBeforeLoss,
  crewR4WorkPhotoError,
  listCrewR4SubmittedPhotos,
  listCrewR4WorkDraftRows,
  listCrewR4WorkDrafts,
  readCrewR4SubmittedPhotoPreview,
  readCrewR4WorkDraft,
  readCrewR4ConditionDraft,
  readCrewR4WorkPhotoPreview,
  recoverCrewR4WorkDraft,
  readCrewR4WorkFields,
  recoverCrewR4ConditionDraft,
  removeCrewR4ConditionPhoto,
  removeCrewR4WorkPhoto,
  stageCrewR4WorkPhoto,
  stageCrewR4ConditionPhoto,
  uploadCrewR4WorkPhoto,
  verifyAndUploadCrewR4ConditionPhotos,
  verifyAndUploadCrewR4WorkPhotos,
  writeCrewR4WorkDraft,
  writeCrewR4WorkFields,
  type CrewR4CapturePhase,
  type CrewR4PhotoTransferProgress,
  type CrewR4RepairMode,
  type CrewR4WorkDraft,
  type CrewR4WorkFields,
} from '../api/crewR4WorkDraft';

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
  const count = (value: number | null | undefined, minimum = 0) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum ? value : undefined;
  return {
    id: summary.taskId,
    projectId: summary.projectId,
    assignmentId: summary.assignmentId,
    crewId: summary.crewId,
    wo_code: typeof summary.taskCode === 'string' ? summary.taskCode.trim() : '',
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
    round: count(summary.round, 1),
    defectCount: count(summary.defectCount),
    verificationTargetCount: count(summary.verificationTargetCount),
    task_mode: taskMode,
    rawMode: kindUpper,
    due_label: summary.endsAt ?? '',
    due_urgency: dueUrgency,
    status: summary.state,
    acceptanceOutcome: crewR4AcceptanceOutcome(summary.state),
    assignedAt: summary.assignedAt ?? null,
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
  options: {
    isOnline?: boolean;
    identity?: QueueIdentity | null;
    expectedRegistrationId?: string;
    workSource?: { bundle: M05CrewTaskBundleResponse; assertCurrent: () => void };
  } = {},
): Promise<CrewR4ResolvedDevice> {
  const online = options.isOnline ?? detectCrewR4Online();
  if (!online) {
    throw new Error('crew_r4_accept_online_only');
  }
  const identity = options.identity ?? currentQueueIdentity();
  if (!identity) {
    throw new Error('crew_session_invalid');
  }
  const work = options.workSource;
  if (work && !options.expectedRegistrationId) throw Error('offline_registration_reconciliation_required');
  const probe = await inspectOfflineDevice(identity);
  work?.assertCurrent();
  await requireOfflineNativeAcceptance(identity, probe.capability, true);
  work?.assertCurrent();
  if (!probe.deviceId) {
    throw new Error('BLOCKED_NATIVE');
  }
  if (work && probe.deviceId !== work.bundle.deviceId) throw Error('offline_device_mismatch');

  const journal = await openOfflineJournal(identity);
  work?.assertCurrent();
  const rows = await journal.list();
  work?.assertCurrent();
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
  if (options.expectedRegistrationId && (registrationRecord?.phase !== 'RECONCILED' ||
    (registrationRecord.receipt as DeviceRegistration | null)?.id !== options.expectedRegistrationId)) {
    throw Error('offline_registration_reconciliation_required');
  }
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
  if (!storedDevice?.id) {
    throw new Error('offline_device_invalid_or_revoked');
  }
  const registrationId = storedDevice.id;
  if (work) {
    validateDevice(storedDevice, identity, registrationId, probe.deviceId);
    if (storedDevice.projectId !== projectId) throw Error('offline_device_source_mismatch');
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

  // Verify the registration with BE before using it for a Crew command.
  const liveDevice = await readOfflineResource<DeviceRegistration>(
    identity,
    projectId,
    'devices',
    registrationId,
  );
  validateDevice(liveDevice, identity, registrationId, probe.deviceId);
  crewReadGuard(identity);
  work?.assertCurrent();
  if (work && (liveDevice.projectId !== projectId || liveDevice.signingPublicKey !== storedDevice.signingPublicKey ||
    liveDevice.encryptionPublicKey !== storedDevice.encryptionPublicKey)) throw Error('offline_device_source_mismatch');
  if (work || !owned(registrationRecord)) {
    const keys = await crewOfflineNative(identity)?.publicKeys(deviceBinding(identity, probe.deviceId));
    crewReadGuard(identity);
    work?.assertCurrent();
    if (!keys || liveDevice.signingPublicKey !== keys.signingPublicKey || liveDevice.encryptionPublicKey !== keys.encryptionPublicKey ||
      liveDevice.keyFingerprint !== storedDevice.keyFingerprint) throw Error('offline_device_key_mismatch');
    const proof = { kind: 'session-confirm', registrationId, confirmedScope: identity.scope, snapshotIds: [], revokedSnapshotIds: [] };
    if (!rows.some((r) => owned(r) && r.projectId === projectId && r.phase === 'RECONCILED' &&
      r.proof.kind === proof.kind && r.proof.registrationId === registrationId)) {
      await journal.confirmSession({
        id: uuidv4(), identity, projectId, path: offlineProjectPath(projectId) + '/devices/' + registrationId,
        key: uuidv4(), body: JSON.stringify({ registrationId, confirmedScope: identity.scope, snapshotIds: [], revokedSnapshotIds: [] }), proof,
      }, liveDevice, work);
      crewReadGuard(identity);
      work?.assertCurrent();
    }
  }
  return {
    deviceId: liveDevice.deviceId,
    registrationId: liveDevice.id,
  };
}

async function confirmCrewR4WorkSession(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, assertCurrent: () => void,
  journal: Awaited<ReturnType<typeof openOfflineJournal>>, registrationFromPending?: string,
  onAuthorityChanged?: () => void,
) {
  assertCurrent();
  if (!detectCrewR4Online()) throw Error('offline_session_changed');
  const task = bundle.task;
  const registrationId = await journal.readR4WorkRegistrationForConfirmation(bundle);
  assertCurrent();
  if (registrationFromPending !== undefined && registrationFromPending !== registrationId) {
    throw Error('offline_r4_source_required');
  }
  const { data } = await readCrewR4TaskAuthority(identity, task.projectId, task.taskId).catch((error: unknown) => {
    if (onAuthorityChanged) {
      assertCurrent();
      const { status, code } = classifyCrewR4Error(error);
      if (status === 403 || code === 'assignment_revoked') onAuthorityChanged();
    }
    throw error;
  });
  assertCurrent();
  if (data.assignmentId !== task.assignmentId || data.version !== task.version || data.revisionId !== task.revisionId ||
    data.kind !== task.kind || data.routeId !== task.routeId || data.round !== bundle.round ||
    data.state !== 'ACCEPTED' || !data.actions.includes('WORK')) {
    onAuthorityChanged?.();
    throw Error('offline_r4_source_required');
  }
  await resolveRegisteredCrewR4Device(task.projectId, {
    identity, expectedRegistrationId: registrationId, workSource: { bundle, assertCurrent },
  });
  assertCurrent();
}

async function readCrewR4WorkSource(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, assertCurrent: () => void,
) {
  const { projectId, taskId } = bundle.task;
  const journal = await openOfflineJournal(identity);
  assertCurrent();
  const source = await journal.readR4TaskSource(projectId, taskId).catch(async (error: unknown) => {
    assertCurrent();
    if ((error as Error)?.message !== 'offline_session_changed') throw error;
    await confirmCrewR4WorkSession(identity, bundle, assertCurrent, journal);
    return journal.readR4TaskSource(projectId, taskId);
  });
  assertCurrent();
  if (source && (source.snapshotId !== bundle.snapshotId || source.timeAnchorId !== bundle.timeAnchorId ||
    source.assignmentId !== bundle.task.assignmentId || source.round !== bundle.round ||
    source.taskVersion !== bundle.task.version || source.revisionId !== bundle.task.revisionId ||
    source.deviceId !== bundle.deviceId || source.state !== 'ACCEPTED')) {
    throw Error('offline_r4_source_required');
  }
  return source;
}

/**
 * Reconstructs `CrewR4TaskDetail` from a persisted M05 bundle for cold-start offline rendering,
 * preserving display data and valid work/download actions.
 */
export function detailFromStoredBundle(record: CrewR4StoredBundleRecord): CrewR4TaskDetail {
  const { task, defects } = record.bundle;
  const upperState = task.state.toUpperCase();
  const editable = ['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUPPLEMENTREQUIRED'].includes(upperState);
  const actions = (task.actions ?? []).filter((action) =>
    action !== 'ACCEPT' && action !== 'DECLINE' && (record.offlineReady || action !== 'WORK'));
  if (editable && !record.offlineReady && task.actions?.includes('WORK') && !actions.includes('DOWNLOAD')) actions.push('DOWNLOAD');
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
  identity: QueueIdentity;
  isOnline: boolean;
  port: CrewR4SqlitePort;
  resolveDevice: () => Promise<CrewR4ResolvedDevice>;
  openFiles?: typeof openCrewR4PreparationFiles;
  timing?: CrewAcceptTiming;
}

export interface AcceptAndReconcileResult {
  task: CrewR4TaskSummary | CrewR4TaskDetail;
  etag: string | null;
  reconciledFromM02: boolean;
  device?: CrewR4ResolvedDevice;
  readPreparedEvidence?: (fileId: string) => Promise<Uint8Array | null>;
}

interface CrewAcceptAttempt {
  originalSessionScope: string;
  request: M03AcceptRequest;
  etag: string;
  key: string;
  // Older rows may already have been dispatched. Only an explicit false proves otherwise.
  dispatchStarted?: boolean;
  rejected?: true;
}

const activeCrewAccept = new Set<string>();
const crewAcceptKind = 'crew-r4-accept';
const acceptedCrewStates = ['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUPPLEMENTREQUIRED', 'SUBMITTED', 'COMPLETED'];

type CrewAcceptTiming = ReturnType<typeof createCrewAcceptTiming>;

function createCrewAcceptTiming() {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return undefined;
  const now = typeof performance === 'undefined' ? Date.now : () => performance.now();
  const started = now();
  const elapsed = (start: number) => Math.max(0, Math.round(now() - start));
  const steps: Array<{ stage: string; file?: number; elapsedMs: number; failed?: true; bytes?: number }> = [];
  const counts: Record<string, number> = {};
  let acceptedMs: number | undefined;
  let bundleReadyMs: number | undefined;
  let bundleFailures: CrewR4EvidenceSyncResult['failures'] | undefined;
  let failedStage: 'acceptCommand' | 'afterAccept' | undefined;
  return {
    begin(stage: string, file?: number) {
      const start = now();
      const sample: (typeof steps)[number] = { stage, file, elapsedMs: 0 };
      steps.push(sample);
      counts[stage] = (counts[stage] ?? 0) + 1;
      return (failed: boolean, bytes?: number) => {
        sample.elapsedMs = elapsed(start);
        if (failed) sample.failed = true;
        if (bytes !== undefined) sample.bytes = bytes;
      };
    },
    accepted() { acceptedMs = elapsed(started); },
    prepared(result: CrewR4EvidenceSyncResult) {
      if (result.offlineReady) bundleReadyMs = elapsed(started);
      else {
        const { metadata, download, checksum, write, readback } = result.failures;
        bundleFailures = { metadata, download, checksum, write, readback };
      }
    },
    failed(received: boolean) { failedStage = received ? 'afterAccept' : 'acceptCommand'; },
    report() {
      console.info('[Crew accept timing]', JSON.stringify({
        totalMs: elapsed(started), acceptedMs, bundleReadyMs, counts, failedStage, bundleFailures, steps,
      }));
    },
  };
}

function timeCrewAccept<T>(
  timing: CrewAcceptTiming, stage: string, run: () => Promise<T>, file?: number, size?: (result: T) => number,
): Promise<T>;
function timeCrewAccept<T>(
  timing: CrewAcceptTiming, stage: string, run: () => T | Promise<T>, file?: number, size?: (result: T) => number,
): T | Promise<T>;
function timeCrewAccept<T>(
  timing: CrewAcceptTiming, stage: string, run: () => T | Promise<T>, file?: number, size?: (result: T) => number,
): T | Promise<T> {
  if (!timing) return run();
  const end = timing.begin(stage, file);
  return (async () => {
    try {
      const result = await run();
      end(false, size?.(result));
      return result;
    } catch (error) {
      end(true);
      throw error;
    }
  })();
}

/** M02 preflight/readback, then an exact M03 command from M05/M06 evidence. */
export async function acceptAndReconcileCrewTaskR4(
  params: AcceptAndReconcileParams,
): Promise<AcceptAndReconcileResult> {
  if (!params.isOnline) throw Error('crew_r4_accept_online_only');
  const { identity, projectId, taskId, assignmentId, port, timing } = params;
  const assertCurrent = () => crewReadGuard(identity);
  const scope = JSON.stringify([identity.partition, projectId, taskId, assignmentId]);
  const journalId = `${crewAcceptKind}:${scope}`;
  const hasValidTaskShape = (task: unknown): task is CrewR4TaskSummary =>
    Boolean(task) &&
    typeof task === 'object' &&
    !Array.isArray(task) &&
    typeof (task as CrewR4TaskSummary).projectId === 'string' &&
    typeof (task as CrewR4TaskSummary).taskId === 'string' &&
    typeof (task as CrewR4TaskSummary).assignmentId === 'string' &&
    typeof (task as CrewR4TaskSummary).crewId === 'string' &&
    typeof (task as CrewR4TaskSummary).state === 'string' &&
    (task as CrewR4TaskSummary).state.trim() !== '' &&
    Array.isArray((task as CrewR4TaskSummary).actions);
  const isScopedTask = (task: CrewR4TaskSummary | undefined) =>
    task?.projectId === projectId && task.taskId === taskId && task.assignmentId === assignmentId &&
    task.crewId === identity.actor;
  const readDetail = (stage: 'M02Preflight' | 'M02Reconcile') => timeCrewAccept(timing, stage, async () => {
    assertCurrent();
    const result = await getCrewTaskDetailR4(projectId, taskId);
    assertCurrent();
    if (!hasValidTaskShape(result?.data) || result.data.projectId !== projectId || result.data.taskId !== taskId) {
      throw Error('crew_r4_response_invalid');
    }
    if (!isScopedTask(result.data)) throw Error('assignment_revoked');
    return result;
  });
  assertCurrent();
  if (activeCrewAccept.has(scope)) throw Error('crew_work_busy');
  activeCrewAccept.add(scope);
  try {
    const latest = await readDetail('M02Preflight');
    if (acceptedCrewStates.includes(latest.data.state.toUpperCase())) {
      return { task: latest.data, etag: latest.etag, reconciledFromM02: true };
    }
    if (latest.data.state !== 'OFFERED' || !latest.data.actions.includes('ACCEPT')) throw Error('assignment_revoked');
    let saved = await timeCrewAccept(timing, 'journalRead', () => port.getFirstAsync<{ payload: string }>(
      'SELECT payload FROM local_draft WHERE id = ? AND kind = ?', journalId, crewAcceptKind,
    ));
    assertCurrent();
    const device = await timeCrewAccept(timing, 'device', params.resolveDevice);
    assertCurrent();
    let files: Awaited<ReturnType<typeof openCrewR4PreparationFiles>> | undefined;
    const getPreparationFiles = async () => {
      files ??= await timeCrewAccept(timing, 'cipherStoreOpen', () => (params.openFiles ?? openCrewR4PreparationFiles)(scope));
      assertCurrent();
      return files;
    };
    let attempt = saved ? JSON.parse(saved.payload) as CrewAcceptAttempt : null;
    const persistAttempt = async (next: CrewAcceptAttempt) => {
      assertCurrent();
      const payload = JSON.stringify(next);
      const now = new Date().toISOString();
      const update = await timeCrewAccept(timing, 'journalWrite', () => saved
        ? port.runAsync('UPDATE local_draft SET payload = ?, updated_at = ? WHERE id = ? AND kind = ? AND payload = ?',
          payload, now, journalId, crewAcceptKind, saved.payload)
        : port.runAsync('INSERT OR IGNORE INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          journalId, crewAcceptKind, payload, now, now)) as { changes: number };
      assertCurrent();
      if (update.changes !== 1) throw Error('crew_work_draft_changed');
      saved = { payload };
    };
    const hasPreparedFiles = async (candidate: CrewAcceptAttempt) => {
      for (const [index, { fileId, sha256 }] of candidate.request.preparedFiles.entries()) {
        const file = index + 1;
        try {
          const storage = await getPreparationFiles();
          const bytes = await timeCrewAccept(timing, 'cipherReadback', () => storage.read(fileId), file);
          assertCurrent();
          const actual = await timeCrewAccept(timing, 'cipherReadbackHash', () => sha256BytesStrict(bytes), file);
          assertCurrent();
          if (actual !== sha256) {
            timing?.begin('cipherMismatch', file)(true);
            return false;
          }
        } catch {
          assertCurrent();
          return false;
        }
      }
      return true;
    };
    if (attempt && !attempt.rejected) {
      if (attempt.request.assignmentId !== assignmentId || attempt.request.deviceId !== device.deviceId) {
        throw Error('offline_device_mismatch');
      }
      // Local evidence is required for a new dispatch. A possibly sent command
      // is reconciled with its original BE receipts, body, ETag and key.
      if (attempt.dispatchStarted === false && !await hasPreparedFiles(attempt)) {
        const current = await readDetail('M02Reconcile');
        if (acceptedCrewStates.includes(current.data.state.toUpperCase())) {
          return { task: current.data, etag: current.etag, reconciledFromM02: true, device };
        }
        if (current.data.state !== 'OFFERED' || !current.data.actions.includes('ACCEPT')) throw Error('assignment_revoked');
        attempt = null;
      }
    }
    if (!attempt || attempt.rejected) {
      const { data: offer, etag } = await timeCrewAccept(timing, 'M05Prepare',
        () => getCrewTaskPreparationR4(projectId, taskId, assignmentId, device.deviceId));
      assertCurrent();
      if (!hasValidTaskShape(offer?.task)) throw Error('crew_r4_preparation_response_invalid');
      if (!isScopedTask(offer.task)) throw Error('assignment_revoked');
      if (offer.task.state !== 'OFFERED' || !offer.task.actions.includes('ACCEPT')) {
        const current = await readDetail('M02Reconcile');
        if (acceptedCrewStates.includes(current.data.state.toUpperCase())) {
          return { task: current.data, etag: current.etag, reconciledFromM02: true, device };
        }
        throw Error('assignment_revoked');
      }
      const preparationToken = offer.preparationToken;
      if (!etag || typeof preparationToken !== 'string' || !preparationToken.trim() ||
          !Array.isArray(offer.evidenceRefs) || offer.evidenceRefs.some(ref => typeof ref?.fileId !== 'string' || !ref.fileId.trim())) {
        throw Error('crew_r4_preparation_response_invalid');
      }
      const preparedFiles: M03AcceptRequest['preparedFiles'] = [];
      for (const fileId of new Set(offer.evidenceRefs.map(ref => ref.fileId.toLowerCase()))) {
        const file = preparedFiles.length + 1;
        const storage = await getPreparationFiles();
        const meta = await timeCrewAccept(timing, 'M06Metadata',
          () => getCrewTaskEvidenceRefR4(projectId, taskId, fileId, preparationToken), file);
        assertCurrent();
        const { bytes, receipt } = await timeCrewAccept(timing, 'M06Content',
          () => downloadCrewR4PreparedEvidence(meta.contentUrl, { projectId, taskId, fileId }, preparationToken),
          file, result => result.bytes.byteLength);
        assertCurrent();
        const sha256 = await timeCrewAccept(timing, 'cipherHash', () => sha256BytesStrict(bytes), file);
        assertCurrent();
        await timeCrewAccept(timing, 'cipherWrite', () => storage.write(fileId, bytes), file);
        assertCurrent();
        preparedFiles.push({ fileId, sha256, receipt });
      }
      attempt = { originalSessionScope: identity.scope,
        request: { assignmentId, deviceId: device.deviceId, preparationToken, preparedFiles },
        etag, key: uuidv4(), dispatchStarted: false };
      await persistAttempt(attempt);
      if (!await hasPreparedFiles(attempt)) throw Error('crew_r4_preparation_file_invalid');
    }
    const { request, etag, key } = attempt;
    const firstDispatch = attempt.dispatchStarted === false;
    if (firstDispatch) {
      attempt = { ...attempt, dispatchStarted: true };
      await persistAttempt(attempt);
    }
    assertCurrent();
    try {
      const res = await timeCrewAccept(timing, 'M03', () => acceptCrewTaskR4(projectId, taskId, request, etag, key));
      assertCurrent();
      if (!res?.data || typeof res.data !== 'object' || Array.isArray(res.data)) {
        throw Error('crew_r4_response_invalid');
      }
      const { activationKey, ...task } = res.data;
      if (!hasValidTaskShape(task) || !isScopedTask(task) || !acceptedCrewStates.includes(task.state.toUpperCase())) {
        throw Error('crew_r4_response_invalid');
      }
      return {
        task, etag: res.etag, reconciledFromM02: false, device,
        readPreparedEvidence: activationKey ? async (fileId) => {
          assertCurrent();
          const index = request.preparedFiles.findIndex(file => file.fileId === fileId.toLowerCase());
          const prepared = request.preparedFiles[index];
          if (!prepared) return null;
          const file = index + 1;
          try {
            const storage = await getPreparationFiles();
            const ciphertext = await timeCrewAccept(timing, 'activationRead', () => storage.read(prepared.fileId), file);
            assertCurrent();
            const bytes = await timeCrewAccept(timing, 'activationDecrypt',
              () => decryptCrewR4PreparedEvidence(ciphertext, activationKey), file);
            assertCurrent();
            return bytes; // The bundle store verifies the plaintext against current M06 metadata.
          } catch {
            assertCurrent();
            return null; // M06 can serve the accepted reference if local activation is unavailable.
          }
        } : undefined,
      };
    } catch (error) {
      assertCurrent();
      const { status, code } = classifyCrewR4Error(error);
      const preparationRejected = status === 412 || status === 428 ||
        (status === 409 && ['preparation_invalid', 'preparation_incomplete', 'preparation_required'].includes(code));
      if (preparationRejected && firstDispatch) {
        await persistAttempt({ ...attempt, rejected: true });
      } else if (!firstDispatch || status == null || status === 408 || status >= 500) {
        const current = await readDetail('M02Reconcile');
        if (acceptedCrewStates.includes(current.data.state.toUpperCase())) {
          return { task: current.data, etag: current.etag, reconciledFromM02: true, device };
        }
        if (preparationRejected && current.data.state === 'OFFERED' && current.data.actions.includes('ACCEPT')) {
          await persistAttempt({ ...attempt, rejected: true });
        }
      }
      throw error;
    }
  } finally {
    activeCrewAccept.delete(scope);
  }
}

export interface PrepareBundleOfflineParams {
  port: CrewR4SqlitePort;
  accountScope: string;
  verifySource?: (bundle: M05CrewTaskBundleResponse, etag: string | null) => Promise<void>;
  projectId: string;
  taskId: string;
  assignmentId: string;
  deviceId?: string;
  readPreparedEvidence?: AcceptAndReconcileResult['readPreparedEvidence'];
  downloadBytes: CrewR4EvidenceSyncDeps['downloadBytes'];
  onProgress?: CrewR4EvidenceSyncDeps['onProgress'];
  assertCurrent?: () => void;
  writeLocalFile?: CrewR4EvidenceSyncDeps['writeLocalFile'];
  sha256Bytes?: CrewR4EvidenceSyncDeps['sha256Bytes'];
  fileExists?: CrewR4EvidenceSyncDeps['fileExists'];
  verifyFile?: CrewR4EvidenceSyncDeps['verifyFile'];
  timing?: CrewAcceptTiming;
}

export type CrewR4OfflineReason =
  | 'OFFLINE_READY'
  | 'NOT_DOWNLOADED'
  | 'MISSING_FILES'
  | 'CHECKSUM_MISMATCH'
  | 'STORAGE_READ_ERROR';

function hasValidCrewR4TaskShape(task: unknown): task is CrewR4TaskSummary {
  return (
    Boolean(task) &&
    typeof task === 'object' &&
    !Array.isArray(task) &&
    typeof (task as CrewR4TaskSummary).projectId === 'string' &&
    (task as CrewR4TaskSummary).projectId.trim() !== '' &&
    typeof (task as CrewR4TaskSummary).taskId === 'string' &&
    (task as CrewR4TaskSummary).taskId.trim() !== '' &&
    typeof (task as CrewR4TaskSummary).assignmentId === 'string' &&
    (task as CrewR4TaskSummary).assignmentId.trim() !== '' &&
    typeof (task as CrewR4TaskSummary).crewId === 'string' &&
    (task as CrewR4TaskSummary).crewId.trim() !== '' &&
    typeof (task as CrewR4TaskSummary).kind === 'string' &&
    (task as CrewR4TaskSummary).kind.trim() !== '' &&
    typeof (task as CrewR4TaskSummary).state === 'string' &&
    (task as CrewR4TaskSummary).state.trim() !== '' &&
    typeof (task as CrewR4TaskSummary).version === 'string' &&
    (task as CrewR4TaskSummary).version.trim() !== '' &&
    Array.isArray((task as CrewR4TaskSummary).actions) &&
    (task as CrewR4TaskSummary).actions.every((action) => typeof action === 'string')
  );
}

function sameCrewR4Id(a: string | null | undefined, b: string | null | undefined): boolean {
  return typeof a === 'string' && typeof b === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();
}

const OFFLINE_FALLBACK_FORBIDDEN_CODES = new Set([
  'assignment_revoked',
  'access_forbidden',
  'unauthenticated',
  'crew_session_invalid',
  'offline_session_changed',
  'auth_session_changed',
  'crew_r4_response_invalid',
  'ERR_CANCELED',
]);

function isCrewR4AuthorityDenial(err: unknown, classified: CrewR4ClassifiedError): boolean {
  const status = (err as { response?: { status?: number } } | null)?.response?.status;
  return status !== 401 && (status === 403 || classified.code === 'assignment_revoked');
}

function isCrewR4OfflineFallbackAllowed(err: unknown, classified: CrewR4ClassifiedError): boolean {
  const rawCode = (err as { code?: unknown } | null)?.code;
  const status = (err as { response?: { status?: number } } | null)?.response?.status;
  if (
    OFFLINE_FALLBACK_FORBIDDEN_CODES.has(classified.code) ||
    (typeof rawCode === 'string' && OFFLINE_FALLBACK_FORBIDDEN_CODES.has(rawCode))
  ) {
    return false;
  }
  if (status !== undefined) return status === 408 || status >= 500;
  return ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(String(rawCode)) ||
    /^(Network Error|Network request failed|timeout of \d+ms exceeded)$/i.test((err as Error | null)?.message ?? '');
}

function buildCrewR4OfflineNotice(offline: CrewR4OfflineState): string {
  if (offline.offlineReady) {
    return 'Đang hiển thị gói nhiệm vụ đã lưu và xác minh ngoại tuyến trên thiết bị.';
  }
  const mismatchedSet = new Set(offline.mismatchedFileIds);
  const absentCount = offline.missingFileIds.filter((id) => !mismatchedSet.has(id)).length;
  const mismatchedCount = offline.mismatchedFileIds.length;
  if (mismatchedCount > 0 && absentCount > 0) {
    return `Phát hiện ${mismatchedCount} tệp tham chiếu sai mã kiểm tra và thiếu ${absentCount} tệp cần tải lại khi có mạng. Dữ liệu đã thu trên thiết bị vẫn được giữ nguyên.`;
  }
  if (mismatchedCount > 0) {
    return `Phát hiện ${mismatchedCount} tệp tham chiếu không khớp mã kiểm tra (SHA-256) cần tải lại khi có mạng. Dữ liệu đã thu trên thiết bị vẫn được giữ nguyên.`;
  }
  return `Thiếu ${offline.missingFileIds.length} tệp tham chiếu trên thiết bị cần tải lại khi có mạng. Dữ liệu đã thu trên thiết bị vẫn được giữ nguyên.`;
}

/**
 * Fetches M05 bundle + M06 reference evidence and persists them atomically through
 * `crewTaskR4BundleStore.ts` using strict raw-byte SHA-256 and the Expo File API by default.
 * Safe to re-run when already accepted and bundle is INCOMPLETE (never calls M03).
 */
export async function prepareCrewTaskBundleOfflineR4(
  params: PrepareBundleOfflineParams,
): Promise<CrewR4EvidenceSyncResult> {
  const { timing, verifySource, downloadBytes } = params;
  params.assertCurrent?.();
  const bundleRes = await timeCrewAccept(timing, 'M05Accepted',
    () => getCrewTaskBundleR4(params.projectId, params.taskId, params.assignmentId, params.deviceId));
  params.assertCurrent?.();
  if (!hasValidCrewR4TaskShape(bundleRes?.data?.task)) {
    throw Error('crew_r4_response_invalid');
  }
  if (
    !sameCrewR4Id(bundleRes.data.task.taskId, params.taskId) ||
    !sameCrewR4Id(bundleRes.data.task.projectId, params.projectId) ||
    !sameCrewR4Id(bundleRes.data.task.assignmentId, params.assignmentId)
  ) {
    throw Error('assignment_revoked');
  }
  await (verifySource && timeCrewAccept(timing, 'bundleSourceJournal', () => verifySource(bundleRes.data, bundleRes.etag)));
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
  const fileOrder = timing && Array.isArray(bundleRes.data.evidenceRefs)
    ? new Map(bundleRes.data.evidenceRefs.map((ref, i) => [ref?.fileId, i + 1]))
    : undefined;

  params.assertCurrent?.();
  return timeCrewAccept(timing, 'bundleSaveVerify', () => saveAndPrepareCrewR4Bundle(
    params.port,
    params.accountScope,
    bundleRes.data,
    bundleRes.etag,
    {
      fetchEvidenceMeta: (projectId, taskId, fileId) => timeCrewAccept(timing, 'M06AcceptedMetadata',
        () => getCrewTaskEvidenceRefR4(projectId, taskId, fileId), fileOrder?.get(fileId)),
      downloadBytes: timing ? (url, context) => timeCrewAccept(timing, 'M06AcceptedContent',
        () => downloadBytes(url, context), fileOrder?.get(context.fileId), bytes => bytes.byteLength) : downloadBytes,
      readPreparedEvidence: params.readPreparedEvidence,
      onProgress: params.onProgress,
      assertCurrent: params.assertCurrent,
      writeLocalFile: timing ? (fileId, bytes, mediaType) => timeCrewAccept(timing, 'referenceWrite',
        () => writeLocalFile(fileId, bytes, mediaType), fileOrder?.get(fileId)) : writeLocalFile,
      sha256Bytes: timing ? bytes => timeCrewAccept(timing, 'plainHash', () => sha256Bytes(bytes)) : sha256Bytes,
      fileExists: params.fileExists,
      verifyFile: params.verifyFile,
    },
  ));
}

function describeCrewR4PreparationFailures(result: CrewR4EvidenceSyncResult): string {
  const { metadata, download, checksum, write, readback } = result.failures;
  const failures = [
    metadata && `${metadata} tệp chưa lấy được thông tin tải`,
    download && `${download} tệp chưa tải được`,
    checksum && `${checksum} tệp sai mã kiểm tra`,
    write && `${write} tệp chưa ghi được trên thiết bị`,
    readback && `${readback} tệp chưa xác minh được sau khi lưu`,
  ].filter(Boolean).join(', ');
  return `${failures}. Vui lòng thử chuẩn bị lại. Dữ liệu đã thu vẫn được giữ nguyên.`;
}

export interface CrewR4OfflineState {
  record: CrewR4StoredBundleRecord | null;
  readinessStatus: CrewR4OfflineReadiness;
  offlineReady: boolean;
  missingFileIds: string[];
  mismatchedFileIds: string[];
  offlineReason: Exclude<CrewR4OfflineReason, 'STORAGE_READ_ERROR'>;
}

/**
 * Reads persisted M05 bundle offline (zero network) and reports exact missing/mismatched evidence fileIds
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
    return {
      record: null,
      readinessStatus: 'INCOMPLETE',
      offlineReady: false,
      missingFileIds: [],
      mismatchedFileIds: [],
      offlineReason: 'NOT_DOWNLOADED',
    };
  }
  const missingFileIds = record.bundle.evidenceRefs
    .map((ref) => ref.fileId)
    .filter((fileId) => !record.verifiedEvidence[fileId]);
  const mismatchedFileIds = (record.mismatchedFileIds ?? []).filter((fileId) => !record.verifiedEvidence[fileId]);
  const offlineReady = record.offlineReady && missingFileIds.length === 0 && mismatchedFileIds.length === 0;
  const offlineReason: CrewR4OfflineState['offlineReason'] = offlineReady
    ? 'OFFLINE_READY'
    : mismatchedFileIds.length > 0
      ? 'CHECKSUM_MISMATCH'
      : 'MISSING_FILES';
  return {
    record,
    readinessStatus: offlineReady ? 'OFFLINE_READY' : 'INCOMPLETE',
    offlineReady,
    missingFileIds,
    mismatchedFileIds,
    offlineReason,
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
  assertCurrent: () => void = () => {},
  round?: number,
  reconcileFirst = false,
  persistedReceipts?: M07Receipt[],
  saveReceipts?: (receipts: M07Receipt[]) => Promise<void>,
  beforeDispatch?: () => Promise<void>,
): Promise<{
  receipts: M07Receipt[];
  accepted: M07Receipt[];
  rejected: M07Receipt[];
  retryBatch: M07ResultBatchRequest | null;
  progress: M08ProgressResponse;
  progressEtag: string | null;
}> {
  const readProgress = async () => {
    assertCurrent();
    const progress = await getCrewTaskProgressR4(projectId, taskId, { assignmentId: batch.assignmentId, batchId: batch.batchId, round });
    assertCurrent();
    if (progress.data.assignmentId !== batch.assignmentId || progress.data.taskId !== taskId ||
      (round != null && progress.data.round !== round)) throw Error('crew_results_pending');
    return progress;
  };
  let prog = reconcileFirst ? await readProgress() : null;
  let confirmed = (prog && findCrewR4ProgressBatch(prog.data, batch.batchId)) ??
    (persistedReceipts ? { batchId: batch.batchId, receipts: persistedReceipts } : undefined);
  if (!confirmed) {
    if (prog?.data.submitted === true) throw Error('crew_results_pending');
    await beforeDispatch?.();
    assertCurrent();
    try {
      const res = await submitCrewTaskResultBatchR4(projectId, taskId, batch, idempotencyKey);
      assertCurrent();
      confirmed = res.data;
      prog = null;
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status != null && status !== 408 && status < 500) throw err;
      try {
        prog = await readProgress();
      } catch {
        assertCurrent();
        throw err;
      }
      confirmed = findCrewR4ProgressBatch(prog.data, batch.batchId);
      if (!confirmed) throw err;
    }
  }
  const receipts = confirmed.receipts ?? [];
  const expected = new Set(batch.entries.map((entry) => entry.clientResultId));
  if (confirmed.batchId !== batch.batchId || receipts.length !== expected.size ||
    receipts.some((r) => !expected.delete(r.clientResultId) ||
      !['ACCEPTED', 'RETRY', 'REJECTED'].includes(r.status) || (r.status === 'ACCEPTED' && !r.resultId))) {
    throw Error('crew_results_pending');
  }
  if (persistedReceipts?.some((prior) => prior.status === 'ACCEPTED' &&
    !receipts.some((receipt) => receipt.status === 'ACCEPTED' &&
      receipt.clientResultId === prior.clientResultId && receipt.resultId === prior.resultId))) {
    throw Error('crew_results_pending');
  }
  if (saveReceipts && !persistedReceipts) await saveReceipts(receipts);
  assertCurrent();
  const accepted = receipts.filter((r) => r.status === 'ACCEPTED');
  const rejected = receipts.filter((r) => r.status === 'REJECTED');
  const hasRetry = receipts.some((r) => r.status === 'RETRY');
  const retryBatch = hasRetry ? buildRetryBatchFromReceipts(batch, receipts) : null;
  prog ??= await readProgress();
  if (accepted.some((receipt) => !prog.data.receivedIds.includes(receipt.resultId ?? ''))) {
    throw Error('crew_results_pending');
  }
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
  if (params.progress?.incidents?.some(isCrewR4IncidentOpen)) throw Error('crew_incident_open');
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
  resolvePhotos?: (entry: M07ResultEntry) => Promise<CrewR4PhotoEvidence[]>;
  resolvePhoto?: (entry: M07ResultEntry, photo: CrewR4PhotoEvidence, phase: CrewR4CapturePhase) => Promise<CrewR4PhotoEvidence>;
  assertCurrent?: () => void;
  retryBatchId?: string;
  journal?: { submission: CrewR4WorkSubmission; save(submission: CrewR4WorkSubmission): Promise<void> };
  readRetryFileVersion?: (photo: CrewR4PhotoEvidence) => Promise<string | null>;
  assertDevice?: () => Promise<void>;
  onSubmitting?: () => void;
  finalizeKey?: string;
  /** Skip M09/M10 finalize (e.g. when submitting partial NORMAL entries before all pending items are done). */
  skipFinalize?: boolean;
  reconcileFirst?: boolean;
  recoverIncidentOriginal?: boolean;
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
  const assertCurrent = params.assertCurrent ?? (() => {});
  assertCurrent();
  const admitAndUploadPhoto = async (entry: M07ResultEntry, photo: CrewR4PhotoEvidence, phase: CrewR4CapturePhase) => {
    if (!params.resolvePhoto) throw Error('crew_signed_photo_required');
    assertCurrent();
    const verified = await params.resolvePhoto(entry, photo, phase);
    assertCurrent();
    if (!verified.fileId || verified.captureOriginId !== photo.captureOriginId) throw Error('crew_signed_photo_required');
    return verified;
  };

  const prepareEntries = async (entries: M07ResultEntry[]) => {
    const preparedEntries: M07ResultEntry[] = [];
    for (const rawEntry of entries) {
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
      if (params.resolvePhotos) {
        const originals = [...(entry.before ?? []), ...(entry.after ?? [])];
        const uploaded = await params.resolvePhotos(entry);
        assertCurrent();
        if (uploaded.length !== originals.length || uploaded.some((item, i) =>
          !item.fileId || item.captureOriginId !== originals[i].captureOriginId)) throw Error('crew_signed_photo_required');
        const split = entry.before?.length ?? 0;
        if (entry.before) entry.before = uploaded.slice(0, split);
        if (entry.after) entry.after = uploaded.slice(split);
      } else {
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
      }
      if (entry.kind === 'FAST_TRACK') {
        const defect = bundle.defects.find((item) => item.defectId === entry.defectId);
        const section = crewFastTrackSectionAtPoint(bundle, defect?.point ?? entry.point ?? entry.before?.[0]?.capture, !defect);
        const ftEval = evaluateFastTrackEligibilityR4({
          policy: bundle.policy,
          code: entry.code ?? 'POTHOLE',
          measurements: entry.measurements ?? {},
          fastTrackWindows: bundle.fastTrackWindows,
          sectionId: section?.sectionId ?? null,
          warrantyEndsAt: section?.warrantyEndsAt ?? null,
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
    return preparedEntries;
  };

  let submission: CrewR4WorkSubmission = params.journal?.submission ?? {
    batchId: params.batchId ?? uuidv4(), retryBatchId: params.retryBatchId, entries: params.entries,
    lateReason: params.lateReason ?? null,
  };
  const save = async (next: CrewR4WorkSubmission) => {
    assertCurrent();
    await params.journal?.save(next);
    assertCurrent();
    submission = next;
  };
  const replaceAttempt = async (attempt: CrewR4ResultAttempt) => {
    const history = submission.attempts ?? [];
    const index = history.findIndex(({ request }) => request.batchId === attempt.request.batchId);
    await save({ ...submission, attempts: index < 0 ? [...history, attempt] :
      history.map((item, i) => i === index ? attempt : item) });
  };

  const makeAttempt = async (
    entries: M07ResultEntry[],
    fileVersions: CrewR4ResultAttempt['fileVersions'],
    batchId = uuidv4(),
    idempotencyKey = batchId,
  ): Promise<CrewR4ResultAttempt> => {
    const request = serializeCrewR4ResultBatch({
      assignmentId, deviceId: verifiedDeviceId, snapshotId: bundle.snapshotId,
      revisionId: bundle.task.revisionId, timeAnchorId: bundle.timeAnchorId, batchId, entries,
    });
    const attempt = { request: JSON.parse(JSON.stringify(request)) as M07ResultBatchRequest, idempotencyKey, fileVersions };
    await replaceAttempt(attempt);
    return attempt;
  };
  const versionsFrom = (entries: M07ResultEntry[]) => Object.fromEntries(entries.map((entry) => {
    const versions = [...(entry.before ?? []), ...(entry.after ?? [])].map((photo) => photo.fileVersion ?? '');
    return [entry.clientResultId, versions.every(Boolean) ? versions : null];
  }));

  let batchResult: Awaited<ReturnType<typeof submitBatchAndInspectReceiptsR4>> | undefined;
  let scoped: Awaited<ReturnType<typeof readScopedCrewR4Progress>> | undefined;

  const runAttempt = async (attempt: CrewR4ResultAttempt, reconcileFirst: boolean) => {
    if (attempt.request.assignmentId !== assignmentId || attempt.request.deviceId !== verifiedDeviceId ||
      attempt.request.snapshotId !== bundle.snapshotId || attempt.request.revisionId !== bundle.task.revisionId ||
      attempt.request.timeAnchorId !== bundle.timeAnchorId) throw Error('crew_results_pending');
    assertCurrent();
    params.onSubmitting?.();
    batchResult = await submitBatchAndInspectReceiptsR4(projectId, taskId, attempt.request, attempt.idempotencyKey,
      assertCurrent, bundle.round, reconcileFirst, attempt.receipts, async (receipts) => {
        await replaceAttempt({ ...attempt, receipts });
      }, params.assertDevice);
    const attempts = submission.attempts?.map((item) => item.request.batchId === attempt.request.batchId
      ? { ...item, reconciled: true } : item);
    await save({ ...submission, attempts, receipts: mergeCrewR4Receipts(submission.receipts ?? [], batchResult.receipts) });
    scoped = { data: batchResult.progress, etag: batchResult.progressEtag };
  };

  const previousAttempt = submission.attempts?.at(-1);
  let preparedEntries: M07ResultEntry[] = [];
  const outstanding = () => (submission.receipts ?? []).filter((receipt) => receipt.status === 'RETRY');
  const allReceiptsRecorded = () => submission.entries.every((entry) =>
    submission.receipts?.some((receipt) => receipt.clientResultId === entry.clientResultId));

  if (previousAttempt && !previousAttempt.reconciled) {
    await runAttempt(previousAttempt, true);
  } else if (previousAttempt) {
    scoped = await readScopedCrewR4Progress(bundle, assertCurrent, previousAttempt.request.batchId);
    await save({ ...submission, receipts: readCrewR4DraftReceipts(submission, scoped.data) });
    const retryFileVersion = params.readRetryFileVersion;
    const pendingReceipts = (submission.receipts ?? []).filter((receipt) => receipt.status === 'RETRY' ||
      (params.recoverIncidentOriginal && receipt.status === 'REJECTED' && receipt.recoveryAction === 'CHECK_BEFORE_SOURCE' &&
        receipt.code === 'photo_set_incomplete'));
    if (retryFileVersion && !scoped.data.submitted && pendingReceipts.length) {
      const entries: M07ResultEntry[] = [];
      const fileVersions: CrewR4ResultAttempt['fileVersions'] = {};
      for (const receipt of pendingReceipts) {
        const recovery = receipt.status === 'REJECTED';
        if (!recovery && receipt.code !== 'file_not_ready') continue;
        const prior = submission.attempts?.findLast((attempt) =>
          attempt.request.entries.some((entry) => entry.clientResultId === receipt.clientResultId));
        const entry = prior?.request.entries.find((item) => item.clientResultId === receipt.clientResultId);
        const baseline = prior?.fileVersions[receipt.clientResultId];
        if (!entry || !baseline) continue;
        if (recovery && !crewR4IncidentAllowsOriginal(scoped.data, entry)) continue;
        const updated: string[] = [];
        for (const photo of [...(entry.before ?? []), ...(entry.after ?? [])]) {
          const version = await retryFileVersion(photo);
          assertCurrent();
          if (!version) break;
          updated.push(version);
        }
        if (baseline.length === updated.length && baseline.some((version, index) => version !== updated[index])) {
          entries.push(entry);
          fileVersions[entry.clientResultId] = updated;
        }
      }
      if (entries.length) await runAttempt(await makeAttempt(entries, fileVersions), false);
    }
  } else {
    // Legacy rows can carry both old batch ids. Read both before using local evidence.
    if (params.reconcileFirst) {
      for (const batchId of [submission.batchId, submission.retryBatchId]) {
        if (!batchId) continue;
        scoped = await readScopedCrewR4Progress(bundle, assertCurrent, batchId);
        const receipts = readCrewR4DraftReceipts(submission, scoped.data);
        if (receipts.length) await save({ ...submission, receipts });
      }
    }
    if (!(submission.receipts?.length)) {
      if (params.journal && submission.retryBatchId) throw Error('crew_r4_legacy_batch_unresolved');
      if (scoped?.data.submitted === true) throw Error('crew_results_pending');
      await params.assertDevice?.();
      assertCurrent();
      preparedEntries = await prepareEntries(submission.entries);
      await runAttempt(await makeAttempt(preparedEntries, versionsFrom(preparedEntries), submission.batchId,
        params.idempotencyKey ?? submission.batchId), false);
    }
  }

  const rejected = submission.receipts?.find((receipt) => receipt.status === 'REJECTED');
  if (rejected) throw Error(rejected.code ?? 'crew_result_rejected');
  if (outstanding().length) throw Error('crew_r4_retry_file_check_required');
  const receivedIds = scoped?.data.receivedIds;
  if (!scoped || !receivedIds || !allReceiptsRecorded() || submission.receipts?.some((receipt) =>
    receipt.status !== 'ACCEPTED' || !receipt.resultId || !receivedIds.includes(receipt.resultId))) {
    throw Error('crew_results_pending');
  }
  const latestProgress = params.journal ? scoped.data : withCrewFieldProgress(bundle, scoped.data, [{ submission }]);
  const latestEtag = scoped.etag ?? params.etag;
  if (params.skipFinalize || params.journal || latestProgress.submitted ||
    latestProgress.pendingDefectIds.length > 0 || latestProgress.pendingVerificationTargetIds.length > 0) {
    return { batchResult, progress: latestProgress, etag: latestEtag, finalized: null };
  }

  const lastEntry = preparedEntries.at(-1) ?? previousAttempt?.request.entries.at(-1);
  const closingResultIds = bundle.task.kind === 'NORMAL' ? latestProgress.requiredResultIds : latestProgress.receivedIds;
  const finishedAt = latestCrewProvenFinish(latestProgress, closingResultIds) ?? lastEntry?.finishedAt ??
    computeSignedMaxCapturedAt(lastEntry?.after ?? lastEntry?.before ?? []) ?? new Date().toISOString();
  const finalized = await finalizeCrewTaskR4({
    kind: bundle.task.kind, projectId, taskId, assignmentId, etag: latestEtag,
    finishedAt, lateReason: params.lateReason ?? null, zeroFindings: false,
    resultIds: latestProgress.receivedIds, progress: latestProgress, idempotencyKey: params.finalizeKey,
  });
  assertCurrent();

  return {
    batchResult,
    progress: latestProgress,
    etag: finalized.etag,
    finalized,
  };
}

const activeCrewSync = new Set<string>();

function crewSyncScope(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse) {
  const { projectId, taskId, assignmentId } = bundle.task;
  return JSON.stringify([identity.partition, projectId, taskId, assignmentId, bundle.round]);
}

function allCrewDraftResultsResolved(submission: CrewR4WorkSubmission, progress: M08ProgressResponse, kind: string) {
  return !!submission.entries.length && submission.entries.every((entry) =>
    submission.receipts?.some((receipt) => receipt.clientResultId === entry.clientResultId &&
      (receipt.status === 'ACCEPTED' && receipt.resultId && progress.receivedIds.includes(receipt.resultId) ||
        (receipt.status === 'REJECTED' && receipt.recoveryAction === 'CHECK_BEFORE_SOURCE' &&
          crewR4IncidentResolvesEntry(progress, entry, kind)))));
}

async function restoreCrewWorkProgress(
  identity: QueueIdentity,
  bundle: M05CrewTaskBundleResponse,
  onlyWhenPending = false,
  assertCurrent = () => crewReadGuard(identity),
) {
  const rows = await listCrewR4WorkDraftRows(identity, bundle);
  assertCurrent();
  if (onlyWhenPending && !rows.some(({ draft }) => draft.submission) &&
    !await crewR4FinalJournal(identity, bundle).read()) return null;
  const scoped = await readScopedCrewR4Progress(bundle, assertCurrent);
  for (const { rowKey, draft } of rows) {
    assertCurrent();
    if (!draft.submission) continue;
    const receipts = readCrewR4DraftReceipts(draft.submission, scoped.data);
    const submission = { ...draft.submission, receipts };
    const terminal = draft.terminal || allCrewDraftResultsResolved(submission, scoped.data, bundle.task.kind);
    const updated = { ...draft, submission, terminal: terminal || undefined };
    if (JSON.stringify(updated) === JSON.stringify(draft)) continue;
    await writeCrewR4WorkDraft(identity, bundle, rowKey, updated, draft);
  }
  assertCurrent();
  return { data: withCrewFieldProgress(bundle, scoped.data, rows.map(({ draft }) => draft)), etag: scoped.etag };
}

function crewR4LateNotice(timing?: CrewR4Timing | null) {
  return timing?.workLate || timing?.syncLate ? ' Máy chủ đã ghi nhận hồ sơ trễ.' : '';
}

function crewR4FinishNotice(kind: string, routeReleased: boolean, resultCount: number) {
  if (kind === 'NORMAL') return routeReleased ? 'Đã nộp kết quả sửa chữa và tuyến đã mở khóa.' :
    'Đã nộp kết quả sửa chữa. Giám sát sẽ xác nhận trước khi mở tuyến.';
  if (kind === 'MEASURE') return 'Đã hoàn tất nhiệm vụ đo kiểm.';
  if (kind === 'FIELD') return 'Đã hoàn tất xác minh hiện trường.';
  return resultCount ? 'Đã hoàn tất chuyến khảo sát.' : 'Đã hoàn tất khảo sát (0 lỗi).';
}

export interface UseCrewR4TaskFlowState {
  access?: 'checking' | 'server' | 'offline' | 'unavailable';
  detail: CrewR4TaskDetail | null;
  etag: string | null;
  bundleRecord: CrewR4StoredBundleRecord | null;
  missingFileIds: string[];
  mismatchedFileIds?: string[];
  offlineReason?: CrewR4OfflineReason | null;
  progress: M08ProgressResponse | null;
  registeredDevice: CrewR4ResolvedDevice | null;
  loading: boolean;
  busy: boolean;
  historicalDraftCount?: number;
  workSessionScope?: string | null;
  readWorkDraft?: (rowKey: string) => Promise<CrewR4WorkDraft | null>;
  readWorkPhotoPreview?: (rowKey: string, captureOriginId: string) => Promise<string>;
  readSubmittedPhotos?: () => ReturnType<typeof listCrewR4SubmittedPhotos>;
  readSubmittedPhotoPreview?: (id: string, captureOriginId: string) => Promise<string>;
  readWorkFields?: (rowKey: string) => Promise<CrewR4WorkFields | null>;
  saveWorkFields?: (rowKey: string, fields: CrewR4WorkFields) => Promise<void>;
  captureWorkPhoto?: (photo: CameraCapturedPicture, metadata: CaptureMetadata | undefined, phase: CrewR4CapturePhase, omitGps: boolean, rowKey: string) => Promise<CrewR4WorkDraft>;
  removeWorkPhoto?: (rowKey: string, captureOriginId: string) => Promise<CrewR4WorkDraft>;
  uploadWorkPhoto?: (rowKey: string, captureOriginId: string,
    onProgress: (progress: CrewR4PhotoTransferProgress) => void) => Promise<void>;
  confirmBeforePhotos?: (rowKey: string, mode: CrewR4RepairMode) => Promise<CrewR4WorkDraft>;
  completeRepair?: (rowKey: string) => Promise<CrewR4WorkDraft>;
  describeWorkPhotoError?: typeof crewR4WorkPhotoError;
  reportIncident?: (rowKey: string) => Promise<void>;
  readConditionDraft?: (incident: CrewR4Incident) => Promise<{ captureIds: string[]; locked: boolean }>;
  captureConditionPhoto?: (incident: CrewR4Incident, photo: CameraCapturedPicture, metadata?: CaptureMetadata) => Promise<void>;
  removeConditionPhoto?: (incident: CrewR4Incident, captureOriginId: string) => Promise<void>;
  submitConditionPhotos?: (incident: CrewR4Incident, onProgress?: (progress: CrewR4PhotoTransferProgress) => void) => Promise<void>;
  error: CrewR4ClassifiedError | null;
  notice: string | null;
  refresh: () => Promise<void>;
  accept: (options?: { isOnline?: boolean }) => Promise<void>;
  decline: (reason: string) => Promise<void>;
  downloadBundle: (deps: Pick<PrepareBundleOfflineParams, 'downloadBytes'> & Partial<Pick<PrepareBundleOfflineParams, 'writeLocalFile' | 'sha256Bytes' | 'onProgress'>>) => Promise<void>;
  loadProgress: () => Promise<void>;
  finishWork: () => Promise<void>;
  submitWorkResult: (params: {
    entries: M07ResultEntry[];
    rowKey?: string;
    lateReason?: string | null;
    skipFinalize?: boolean;
    allowLockedBeforeCancellation?: boolean;
    recoverIncidentOriginal?: boolean;
    onProgress?: (progress: CrewR4SubmissionProgress) => void;
  }) => Promise<boolean>;
}

export type CrewR4SubmissionProgress = CrewR4PhotoTransferProgress |
  { phase: 'submitting'; transfer?: CrewR4PhotoTransferProgress };

export function useCrewR4TaskFlow(projectId: string, taskId: string): UseCrewR4TaskFlowState {
  const user = useAuthStore((s) => s.user);
  const [detail, setDetail] = useState<CrewR4TaskDetail | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [bundleRecord, setBundleRecord] = useState<CrewR4StoredBundleRecord | null>(null);
  const [missingFileIds, setMissingFileIds] = useState<string[]>([]);
  const [mismatchedFileIds, setMismatchedFileIds] = useState<string[]>([]);
  const [offlineReason, setOfflineReason] = useState<CrewR4OfflineReason | null>(null);
  const [progress, setProgress] = useState<M08ProgressResponse | null>(null);
  const [registeredDevice, setRegisteredDevice] = useState<CrewR4ResolvedDevice | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CrewR4ClassifiedError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [historicalDrafts, setHistoricalDrafts] = useState<{ scope: string; bundle: M05CrewTaskBundleResponse; count: number } | null>(null);
  const mounted = useRef(true);
  const operationLock = useRef(false);
  const refreshGeneration = useRef(0);
  const accessRef = useRef<{
    mode: NonNullable<UseCrewR4TaskFlowState['access']>;
    identity: QueueIdentity;
    projectId: string;
    taskId: string;
    source: CrewR4TaskDetail | null;
  } | null>(null);
  const [access, setAccess] = useState<NonNullable<UseCrewR4TaskFlowState['access']>>('checking');
  const offlineNoticeActive = useRef(false);
  const authScope = useAuthStore((state) => state.token ? currentQueueIdentity()?.scope ?? null : null);
  const currentBundle = bundleRecord?.bundle;

  useEffect(() => {
    const identity = currentQueueIdentity();
    if (!currentBundle || !identity || currentBundle.task.crewId !== identity.actor) return;
    let current = true;
    void Promise.resolve().then(() => countCrewR4HistoricalDrafts(identity, currentBundle)).then((count) => {
      if (current && sameQueueIdentity(identity)) setHistoricalDrafts({ scope: identity.scope, bundle: currentBundle, count });
    }).catch(() => {});
    return () => { current = false; };
  }, [authScope, currentBundle]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const getScope = useCallback(() => {
    const identity = currentQueueIdentity();
    if (identity) {
      return buildCrewR4AccountScope({
        environment: identity.environment,
        actorId: identity.actor,
        role: identity.role,
      });
    }
    const actorId = user?.id ?? '';
    const env = apiClient.defaults?.baseURL || 'default';
    if (!actorId) return null;
    return buildCrewR4AccountScope({
      environment: env,
      actorId,
      role: user?.role_code || 'REPAIR_CREW',
    });
  }, [user?.id, user?.role_code]);

  const getTaskAccess = useCallback(() => {
    const current = accessRef.current;
    return current && current.projectId === projectId && current.taskId === taskId &&
      current.identity.scope === authScope &&
      sameQueueIdentity(current.identity) ? current : null;
  }, [projectId, taskId, authScope]);

  const refresh = useCallback(async (timing?: CrewAcceptTiming) => {
    if (!projectId || !taskId) return;
    const identity = currentQueueIdentity();
    const scope = getScope();
    const generation = ++refreshGeneration.current;
    const isCurrent = () => mounted.current && generation === refreshGeneration.current &&
      !!identity && sameQueueIdentity(identity);
    const assertCurrent = () => {
      if (!isCurrent()) throw Error('crew_r4_session_changed');
    };
    const publishAccess = (mode: NonNullable<UseCrewR4TaskFlowState['access']>, source: CrewR4TaskDetail | null = null) => {
      accessRef.current = identity ? { mode, identity, projectId, taskId, source } : null;
      setAccess(mode);
    };
    publishAccess('checking');
    setLoading(true);
    setError(null);
    if (!identity || identity.role !== 'REPAIR_CREW' || !scope) {
      publishAccess('unavailable');
      setLoading(false);
      return;
    }

    type LocalBundleRead =
      | { status: 'FOUND'; offline: CrewR4OfflineState }
      | { status: 'NOT_DOWNLOADED' }
      | { status: 'STORAGE_ERROR'; error: unknown };

    const readStored = async (): Promise<LocalBundleRead> => {
      try {
        const port = await openDefaultCrewR4SqlitePort();
        const offline = await readCrewTaskOfflineStateR4(port, scope, projectId, taskId);
        if (!offline.record) {
          return { status: 'NOT_DOWNLOADED' };
        }
        const storedTask = offline.record.bundle?.task;
        if (!hasValidCrewR4TaskShape(storedTask)) {
          return { status: 'STORAGE_ERROR', error: Error('crew_r4_offline_storage_corrupted') };
        }
        if (
          !sameCrewR4Id(storedTask.crewId, identity.actor) ||
          !sameCrewR4Id(storedTask.projectId, projectId) ||
          !sameCrewR4Id(storedTask.taskId, taskId)
        ) {
          return { status: 'NOT_DOWNLOADED' };
        }
        return { status: 'FOUND', offline };
      } catch (storageErr) {
        return { status: 'STORAGE_ERROR', error: storageErr };
      }
    };
    const applyStoredOffline = (offline: CrewR4OfflineState, confirmedOffline: boolean) => {
      const record = offline.record!;
      setBundleRecord(record);
      const storedDetail = detailFromStoredBundle(record);
      const visibleDetail = { ...storedDetail, actions: confirmedOffline ? storedDetail.actions : [] };
      setDetail(visibleDetail);
      setEtag(null);
      setMissingFileIds(offline.missingFileIds);
      setMismatchedFileIds(offline.mismatchedFileIds);
      setOfflineReason(offline.offlineReason);
      offlineNoticeActive.current = true;
      if (confirmedOffline) {
        publishAccess('offline', visibleDetail);
        setNotice(buildCrewR4OfflineNotice(offline));
      } else {
        setNotice('Đang kiểm tra phân công. Bạn có thể xem gói đã lưu trong lúc chờ.');
      }
    };

    const clearRenderedTask = () => {
      setDetail(null);
      setEtag(null);
      setBundleRecord(null);
      setProgress(null);
      setMissingFileIds([]);
      setMismatchedFileIds([]);
      offlineNoticeActive.current = false;
      setNotice(null);
    };

    const setOfflineUnavailableError = (reason: 'NOT_DOWNLOADED' | 'STORAGE_READ_ERROR') => {
      clearRenderedTask();
      publishAccess('unavailable');
      setOfflineReason(reason);
      setError(
        reason === 'STORAGE_READ_ERROR'
          ? {
              code: 'crew_r4_offline_storage_error',
              correlationId: null,
              message: 'Không thể đọc gói nhiệm vụ đã lưu trên thiết bị. Dữ liệu cục bộ không bị xóa; vui lòng thử lại hoặc kết nối mạng để tải lại.',
              retryable: true,
            }
          : {
              code: 'crew_r4_not_downloaded',
              correlationId: null,
              message: 'Thiết bị chưa có gói ngoại tuyến dùng được cho nhiệm vụ này. Vui lòng kết nối mạng để mở và chuẩn bị ngoại tuyến.',
              retryable: true,
            },
      );
    };

    // Display the verified local copy while M02 checks the current assignment.
    // An unknown link status on Android requires an M02 result before unlocking work.
    const onlineNow = detectCrewR4Online();
    let remoteSettled = false;
    const detailRead = onlineNow ? timeCrewAccept(timing, 'M02Readback', () => getCrewTaskDetailR4(projectId, taskId)).then(
      (result) => {
        remoteSettled = true;
        return { ok: true as const, result };
      },
      (error: unknown) => {
        remoteSettled = true;
        return { ok: false as const, error };
      },
    ) : null;
    const localReadPromise = timeCrewAccept(timing, 'cachedBundleRead', readStored).then((local) => {
      if (isCurrent() && !remoteSettled && local.status === 'FOUND') {
        applyStoredOffline(local.offline, !detailRead);
        setLoading(false);
      }
      return local;
    });
    if (!detailRead) {
      const local = await localReadPromise;
      if (!isCurrent()) return;
      if (local.status !== 'FOUND') {
        setOfflineUnavailableError(local.status === 'STORAGE_ERROR' ? 'STORAGE_READ_ERROR' : 'NOT_DOWNLOADED');
      }
      setLoading(false);
      return;
    }

    try {
      const remote = await detailRead;
      if (!isCurrent()) return;
      if (!remote.ok) throw remote.error;
      const res = remote.result;
      if (
        !hasValidCrewR4TaskShape(res?.data) ||
        !sameCrewR4Id(res.data.projectId, projectId) ||
        !sameCrewR4Id(res.data.taskId, taskId)
      ) {
        throw Error('crew_r4_response_invalid');
      }
      if (!sameCrewR4Id(res.data.crewId, identity.actor)) {
        throw Error('assignment_revoked');
      }
      // This result belongs to the authenticated scope checked above. Persist it
      // even if the view closes or another account opens while the writes finish.
      const authorityResult = await recordCrewR4BundleAuthority(openDefaultCrewR4SqlitePort, scope, projectId, taskId, res.data);
      if (!isCurrent()) return;
      if (authorityResult === 'UNCHANGED') throw Error('crew_r4_response_invalid');
      const localRead = await localReadPromise;
      if (!isCurrent()) return;
      const currentLocal = localRead.status === 'FOUND' ? localRead : await timeCrewAccept(timing, 'cachedBundleRead', readStored);
      if (!isCurrent()) return;
      const offline = currentLocal.status === 'FOUND' ? currentLocal.offline : null;
      const stored = offline?.record ?? null;
      const sameSource =
        stored != null &&
        sameCrewR4Id(stored.assignmentId, res.data.assignmentId) &&
        sameCrewR4Id(stored.bundle.task.revisionId, res.data.revisionId) &&
        stored.bundle.task.version === res.data.version &&
        (res.data.round == null || stored.round === res.data.round);
      setDetail(res.data);
      setEtag(res.etag);
      setBundleRecord(sameSource ? stored : null);
      setMissingFileIds(sameSource ? (offline?.missingFileIds ?? []) : []);
      setMismatchedFileIds(sameSource ? (offline?.mismatchedFileIds ?? []) : []);
      setOfflineReason(sameSource ? (offline?.offlineReason ?? null) : null);
      publishAccess('server', res.data);
      if (offlineNoticeActive.current) {
        offlineNoticeActive.current = false;
        setNotice(null);
      }
      if (authorityResult === 'VOLATILE') {
        setNotice('Thiết bị chưa lưu được trạng thái phân công. Vui lòng kết nối mạng để kiểm tra lại trước khi làm ngoại tuyến.');
      }
      setProgress((prior) => prior?.version === res.data.version && prior.assignmentId === res.data.assignmentId ? prior : null);
      if (stored?.assignmentId === res.data.assignmentId && detectCrewR4Online() &&
        !activeCrewSync.has(crewSyncScope(identity, stored.bundle))) {
        try {
          const reconciled = sameSource && res.data.actions.includes('WORK')
            ? await restoreCrewWorkProgress(identity, stored.bundle, true, assertCurrent)
            : await crewR4FinalJournal(identity, stored.bundle).read()
              ? await readScopedCrewR4Progress(stored.bundle, () => crewReadGuard(identity))
              : null;
          if (!isCurrent() || !reconciled) return;
          setProgress(reconciled.data);
          if (reconciled.data.submitted) {
            setNotice(crewR4FinishNotice(stored.bundle.task.kind, reconciled.data.routeReleased, reconciled.data.receivedIds.length) +
              crewR4LateNotice(reconciled.data.timing));
          }
        } catch {
          if (isCurrent()) setNotice('Chưa đối soát được hồ sơ. Dữ liệu đã lưu trên thiết bị vẫn được giữ nguyên.');
        }
      }
    } catch (err) {
      if (!isCurrent()) return;
      const classified = classifyCrewR4Error(err);
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (isCrewR4OfflineFallbackAllowed(err, classified)) {
        const localRead = await localReadPromise;
        if (!isCurrent()) return;
        if (localRead.status === 'FOUND') {
          applyStoredOffline(localRead.offline, true);
          setError(null);
          return;
        }
        if (localRead.status === 'STORAGE_ERROR') {
          setOfflineUnavailableError('STORAGE_READ_ERROR');
          return;
        }
        if (status === undefined || status === 408) {
          setOfflineUnavailableError('NOT_DOWNLOADED');
          return;
        }
      }
      clearRenderedTask();
      publishAccess('unavailable');
      setOfflineReason(null);
      setError(classified);
      if (isCrewR4AuthorityDenial(err, classified)) {
        const authorityResult = await recordCrewR4BundleAuthority(openDefaultCrewR4SqlitePort, scope, projectId, taskId, null);
        if (isCurrent() && authorityResult === 'VOLATILE') {
          setError({
            ...classified,
            message: `${classified.message} Thiết bị chưa lưu được trạng thái phân công. Vui lòng kết nối mạng để kiểm tra lại.`,
            retryable: true,
          });
        }
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [projectId, taskId, getScope]);

  useEffect(() => {
    setDetail(null);
    setEtag(null);
    setBundleRecord(null);
    setProgress(null);
    setMissingFileIds([]);
    setMismatchedFileIds([]);
    setOfflineReason(null);
    setRegisteredDevice(null);
    setNotice(null);
    void refresh();
    return () => {
      refreshGeneration.current++;
      accessRef.current = null;
    };
  }, [authScope, refresh]);

  const accept = useCallback(async (options?: { isOnline?: boolean }) => {
    const identity = currentQueueIdentity();
    const accountScope = getScope();
    const authority = getTaskAccess();
    if (!detail || !identity || !accountScope || authority?.mode !== 'server' || authority.source !== detail || busy || operationLock.current) return;
    const isOnline = options?.isOnline ?? detectCrewR4Online();
    if (!isOnline) {
      setError(classifyCrewR4Error(Error('crew_r4_accept_online_only')));
      return;
    }
    if (detail.crewId !== identity.actor || detail.projectId !== projectId || detail.taskId !== taskId) return;
    const timing = createCrewAcceptTiming();
    operationLock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    const isSessionCurrent = () => mounted.current && sameQueueIdentity(identity);
    const isCurrent = () => isSessionCurrent() && getTaskAccess() === authority;
    const assertCurrent = () => {
      if (!isCurrent()) throw Error('crew_r4_session_changed');
    };
    let received = false;
    try {
      const port = await timeCrewAccept(timing, 'sqliteOpen', openDefaultCrewR4SqlitePort);
      assertCurrent();
      const result = await acceptAndReconcileCrewTaskR4({ projectId, taskId, assignmentId: detail.assignmentId,
        identity, isOnline, port, timing, resolveDevice: () => resolveRegisteredCrewR4Device(projectId, { identity, isOnline }) });
      received = true;
      timing?.accepted();
      if (!isCurrent()) return;
      let prepared: CrewR4EvidenceSyncResult | undefined;
      if (['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUPPLEMENTREQUIRED'].includes(result.task.state.toUpperCase())) {
        const device = result.device ?? await timeCrewAccept(timing, 'device',
          () => resolveRegisteredCrewR4Device(projectId, { identity, isOnline }));
        if (!isCurrent()) return;
        setRegisteredDevice(device);
        prepared = await prepareCrewTaskBundleOfflineR4({ port, accountScope, projectId, taskId,
          assignmentId: detail.assignmentId, deviceId: device.deviceId, assertCurrent, timing,
          downloadBytes: downloadCrewR4EvidenceContent, readPreparedEvidence: result.readPreparedEvidence,
          verifySource: async (bundle, bundleEtag) => {
            if (!bundle.round) throw Error('offline_r4_source_invalid');
            await saveCrewR4BundleSource(identity, projectId, device.registrationId, { ...bundle, round: bundle.round }, bundleEtag);
          },
        });
        timing?.prepared(prepared);
      }
      if (!isCurrent()) return;
      await timeCrewAccept(timing, 'refreshAfterAccept', () => refresh(timing));
      if (isSessionCurrent()) setNotice(prepared?.offlineReady
        ? 'Đã nhận nhiệm vụ. Gói dữ liệu đã sẵn sàng ngoại tuyến.'
        : prepared
          ? `Đã nhận nhiệm vụ. ${describeCrewR4PreparationFailures(prepared)}`
          : 'Máy chủ đã xác nhận nhận nhiệm vụ.');
    } catch (error) {
      timing?.failed(received);
      if (!isCurrent()) return;
      if (received) {
        await timeCrewAccept(timing, 'refreshAfterAccept', () => refresh(timing));
        if (isSessionCurrent()) {
          setNotice('Đã nhận nhiệm vụ. Mở lại gói dữ liệu để tải phần còn thiếu.');
          setError(classifyCrewR4Error(error));
        }
        return;
      }
      if (isCurrent()) setError(classifyCrewR4Error(error));
    } finally {
      operationLock.current = false;
      if (mounted.current) setBusy(false);
      timing?.report();
    }
  }, [detail, busy, getScope, projectId, taskId, refresh, getTaskAccess]);

  const decline = useCallback(
    async (reason: string) => {
      const access = getTaskAccess();
      if (access?.mode !== 'server' || !detail || access.source !== detail || detail.crewId !== access.identity.actor || busy ||
        operationLock.current || detail.state !== 'OFFERED' ||
        detail.transferCount > 0 || !detail.actions.includes('DECLINE')) return;
      operationLock.current = true;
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
        if (!mounted.current || getTaskAccess() !== access) return;
        setEtag(res.etag);
        setNotice('Đã từ chối nhiệm vụ.');
        await refresh();
      } catch (err) {
        if (mounted.current && getTaskAccess() === access) setError(classifyCrewR4Error(err));
      } finally {
        operationLock.current = false;
        if (mounted.current) setBusy(false);
      }
    },
    [detail, busy, projectId, taskId, etag, refresh, getTaskAccess],
  );

  const downloadBundle = useCallback(
    async (
      deps: Pick<PrepareBundleOfflineParams, 'downloadBytes'> &
        Partial<Pick<PrepareBundleOfflineParams, 'writeLocalFile' | 'sha256Bytes' | 'onProgress'>>,
    ) => {
      const assignmentId = detail?.assignmentId ?? bundleRecord?.assignmentId;
      const scope = getScope();
      const authority = getTaskAccess();
      if (authority?.mode !== 'server' || authority.source !== detail || !assignmentId || !scope || busy || operationLock.current || !detail ||
        !['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUPPLEMENTREQUIRED'].includes(detail.state.toUpperCase()) ||
        !detail.actions.some(action => action === 'DOWNLOAD' || action === 'WORK')) return;
      operationLock.current = true;
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        const identity = authority.identity;
        const assertCurrent = () => {
          crewReadGuard(identity);
          if (getTaskAccess() !== authority) throw Error('crew_r4_session_changed');
        };
        assertCurrent();
        const device = await resolveRegisteredCrewR4Device(projectId, { identity });
        assertCurrent();
        const port = await openDefaultCrewR4SqlitePort();
        const res = await prepareCrewTaskBundleOfflineR4({
          port,
          accountScope: scope,
          projectId,
          taskId,
          assignmentId,
          deviceId: device.deviceId,
          ...deps,
          assertCurrent,
          verifySource: async (bundle, bundleEtag) => {
            if (!bundle.round) throw Error('offline_r4_source_invalid');
            await saveCrewR4BundleSource(identity, projectId, device.registrationId, { ...bundle, round: bundle.round }, bundleEtag);
          },
        });
        assertCurrent();
        if (!mounted.current) return;
        setRegisteredDevice(device);
        setBundleRecord(res.record);
        setMissingFileIds([...res.missingFileIds, ...res.mismatchedFileIds]);
        setMismatchedFileIds(res.mismatchedFileIds);
        setOfflineReason(
          res.offlineReady
            ? 'OFFLINE_READY'
            : res.mismatchedFileIds.length > 0
              ? 'CHECKSUM_MISMATCH'
              : 'MISSING_FILES',
        );
        setNotice(
          res.offlineReady
            ? 'Dữ liệu nhiệm vụ và toàn bộ ảnh đối chiếu đã sẵn sàng ngoại tuyến.'
            : describeCrewR4PreparationFailures(res),
        );
      } catch (err) {
        if (mounted.current && getTaskAccess() === authority) setError(classifyCrewR4Error(err));
      } finally {
        operationLock.current = false;
        if (mounted.current) setBusy(false);
      }
    },
    [detail, bundleRecord, getScope, busy, projectId, taskId, getTaskAccess],
  );

  const loadProgress = useCallback(async () => {
    const bundle = bundleRecord?.bundle;
    const assignmentId = detail?.assignmentId ?? bundleRecord?.assignmentId;
    const identity = currentQueueIdentity();
    const authority = getTaskAccess();
    if (authority?.mode !== 'server' || authority.source !== detail || !assignmentId || !identity || busy || operationLock.current) return;
    operationLock.current = true;
    setBusy(true);
    setError(null);
    try {
      crewReadGuard(identity);
      const res = bundle && bundle.task.assignmentId === assignmentId && bundle.task.crewId === identity.actor
        ? await restoreCrewWorkProgress(identity, bundle, false, () => {
            crewReadGuard(identity);
            if (getTaskAccess() !== authority) throw Error('crew_r4_session_changed');
          })
        : await getCrewTaskProgressR4(projectId, taskId, { assignmentId });
      crewReadGuard(identity);
      if (!mounted.current || getTaskAccess() !== authority || !res) return;
      if (res.data.assignmentId !== assignmentId || res.data.taskId !== taskId) throw Error('crew_results_pending');
      setProgress(res.data);
      setEtag(res.etag ?? etag);
    } catch (err) {
      if (mounted.current && getTaskAccess() === authority) {
        const classified = classifyCrewR4Error(err);
        const status = (err as { response?: { status?: number } })?.response?.status;
        const denied = isCrewR4AuthorityDenial(err, classified);
        if (status === 401 || denied) {
          accessRef.current = { ...authority, mode: 'unavailable' };
          setAccess('unavailable');
          setDetail(null);
          setEtag(null);
          setBundleRecord(null);
          setProgress(null);
          setMissingFileIds([]);
        }
        const currentAccess = accessRef.current;
        if (denied) {
          const scope = buildCrewR4AccountScope({ environment: identity.environment, actorId: identity.actor, role: identity.role });
          const authorityResult = await recordCrewR4BundleAuthority(openDefaultCrewR4SqlitePort, scope, projectId, taskId, null);
          if (mounted.current && getTaskAccess() === currentAccess && authorityResult === 'VOLATILE') {
            setError({
              ...classified,
              message: `${classified.message} Thiết bị chưa lưu được trạng thái phân công. Vui lòng kết nối mạng để kiểm tra lại.`,
              retryable: true,
            });
            return;
          }
        }
        if (mounted.current && getTaskAccess() === currentAccess) setError(classified);
      }
    } finally {
      operationLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [detail, bundleRecord, busy, projectId, taskId, etag, getTaskAccess]);

  const getWorkContext = useCallback((requireServer = false) => {
    const authority = getTaskAccess();
    const identity = authority?.identity;
    const bundle = bundleRecord?.bundle;
    if (!authority || !identity || authority.source !== detail ||
      (authority.mode !== 'server' && (requireServer || authority.mode !== 'offline')) ||
      !bundle || !bundleRecord?.offlineReady || detail?.crewId !== identity.actor ||
      detail.version !== bundle.task.version || detail.projectId !== projectId || detail.taskId !== taskId ||
      detail.assignmentId !== bundle.task.assignmentId || detail.revisionId !== bundle.task.revisionId ||
      (detail.round != null && detail.round !== bundleRecord.round) ||
      !detail.actions.includes('WORK')) throw Error('offline_r4_source_required');
    const assertCurrent = () => {
      crewReadGuard(identity);
      if (getTaskAccess() !== authority) throw Error('offline_r4_source_required');
    };
    return { identity, bundle, authority, assertCurrent };
  }, [bundleRecord, detail, projectId, taskId, getTaskAccess]);

  const finishWork = useCallback(async () => {
    if (busy || operationLock.current || !detectCrewR4Online() || !detail ||
      !['SURVEY', 'MEASURE', 'FIELD', 'NORMAL'].includes(detail.kind)) return;
    operationLock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    let scope: string | null = null;
    let identity: QueueIdentity | undefined;
    try {
      const work = getWorkContext(true);
      identity = work.identity;
      const { bundle } = work;
      const key = crewSyncScope(identity, bundle);
      if (activeCrewSync.has(key)) throw Error('crew_work_busy');
      activeCrewSync.add(key);
      scope = key;
      let drafts = await listCrewR4WorkDrafts(identity, bundle);
      work.assertCurrent();
      if (drafts.some((draft) => !draft.terminal && draft.submission?.receipts?.some((receipt) =>
        receipt.status === 'REJECTED' && receipt.recoveryAction === 'CHECK_BEFORE_SOURCE'))) {
        const latest = await restoreCrewWorkProgress(identity, bundle, false, work.assertCurrent);
        if (latest) setProgress(latest.data);
        if (latest?.data.incidents?.some(isCrewR4IncidentOpen)) throw Error('crew_incident_open');
        drafts = await listCrewR4WorkDrafts(identity, bundle);
      }
      const result = await finishCrewWorkR4({
        bundle, drafts, journal: crewR4FinalJournal(identity, bundle),
        assertCurrent: work.assertCurrent,
      });
      if (mounted.current) {
        const count = bundle.task.kind === 'NORMAL' ? result.progress.requiredResultIds.length : result.progress.receivedIds.length;
        const routeReleased = result.completion?.data.routeReleased ?? result.progress.routeReleased;
        const timing = result.completion?.data.timing ?? result.progress.timing;
        setProgress(result.progress);
        setEtag(result.etag ?? etag);
        setNotice(crewR4FinishNotice(bundle.task.kind, routeReleased, count) +
          crewR4LateNotice(timing));
        await refresh();
      }
    } catch (err) {
      if (mounted.current && (!identity || sameQueueIdentity(identity))) {
        const classified = classifyCrewR4Error(err);
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 403 || classified.code === 'assignment_revoked') {
          setDetail(null);
          setEtag(null);
          setBundleRecord(null);
          setProgress(null);
          setMissingFileIds([]);
        }
        setError(classified);
      }
    } finally {
      if (scope) activeCrewSync.delete(scope);
      operationLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [detail, busy, getWorkContext, etag, refresh]);

  const readWorkDraft = useCallback(async (rowKey: string) => {
    const { identity, bundle, assertCurrent } = getWorkContext();
    let draft: CrewR4WorkDraft | null;
    try {
      draft = await recoverCrewR4WorkDraft(identity, bundle, rowKey, assertCurrent);
    } catch (error) {
      assertCurrent();
      const code = (error as Error)?.message;
      if (code !== 'offline_session_changed' && code !== 'offline_verified_device_not_downloaded') throw error;
      const pending = (await readCrewR4WorkDraft(identity, bundle, rowKey))?.pendingCapture;
      assertCurrent();
      if (!pending) throw error;
      const journal = await openOfflineJournal(identity);
      assertCurrent();
      await confirmCrewR4WorkSession(identity, bundle, assertCurrent, journal, pending.capture.registrationId);
      const recovered = await recoverCrewR4WorkDraft(identity, bundle, rowKey, assertCurrent);
      assertCurrent();
      return recovered;
    }
    assertCurrent();
    if (!draft?.captures.length && !draft?.submission && !draft?.terminal) {
      await readCrewR4WorkSource(identity, bundle, assertCurrent);
    }
    assertCurrent();
    return draft;
  }, [getWorkContext]);

  const readWorkFields = useCallback(async (rowKey: string) => {
    const { identity, bundle } = getWorkContext();
    return readCrewR4WorkFields(identity, bundle, rowKey);
  }, [getWorkContext]);

  const readWorkPhotoPreview = useCallback(async (rowKey: string, captureOriginId: string) => {
    const { identity, bundle } = getWorkContext();
    return readCrewR4WorkPhotoPreview(identity, bundle, rowKey, captureOriginId);
  }, [getWorkContext]);

  const getSubmittedContext = useCallback(() => {
    const identity = currentQueueIdentity();
    if (!identity || !detail || detail.crewId !== identity.actor || detail.projectId !== projectId || detail.taskId !== taskId ||
      !['SUBMITTED', 'COMPLETED', 'SUPPLEMENTREQUIRED'].includes(detail.state.toUpperCase())) throw Error('offline_r4_source_required');
    return { identity, detail };
  }, [detail, projectId, taskId]);

  const readSubmittedPhotos = useCallback(async () => {
    const { identity, detail } = getSubmittedContext();
    return listCrewR4SubmittedPhotos(identity, detail);
  }, [getSubmittedContext]);

  const readSubmittedPhotoPreview = useCallback(async (id: string, captureOriginId: string) => {
    const { identity, detail } = getSubmittedContext();
    return readCrewR4SubmittedPhotoPreview(identity, detail, id, captureOriginId);
  }, [getSubmittedContext]);

  const getEditableWorkContext = useCallback(async () => {
    const work = getWorkContext();
    const { identity, bundle, assertCurrent } = work;
    if (activeCrewSync.has(crewSyncScope(identity, bundle)) || await crewR4FinalJournal(identity, bundle).read()) {
      throw Error('crew_r4_finish_pending');
    }
    assertCurrent();
    return work;
  }, [getWorkContext]);

  const saveWorkFields = useCallback(async (rowKey: string, fields: CrewR4WorkFields) => {
    const { identity, bundle } = await getEditableWorkContext();
    return writeCrewR4WorkFields(identity, bundle, rowKey, fields);
  }, [getEditableWorkContext]);

  const captureWorkPhoto = useCallback(async (
    photo: CameraCapturedPicture, metadata: CaptureMetadata | undefined, phase: CrewR4CapturePhase, omitGps: boolean, rowKey: string,
  ) => {
    if (operationLock.current) throw Error('crew_work_busy');
    operationLock.current = true;
    try {
      const { identity, bundle, assertCurrent } = await getEditableWorkContext();
      const source = await readCrewR4WorkSource(identity, bundle, assertCurrent);
      assertCurrent();
      if (!source) throw Error('offline_r4_source_required');
      const draft = await stageCrewR4WorkPhoto({ identity, bundle, rowKey,
        registrationId: source.deviceRegistrationId, phase, omitGps, photo, metadata, assertCurrent });
      assertCurrent();
      return draft;
    } finally {
      operationLock.current = false;
    }
  }, [getEditableWorkContext]);

  const uploadWorkPhoto = useCallback(async (rowKey: string, captureOriginId: string,
    onProgress: (progress: CrewR4PhotoTransferProgress) => void) => {
    const { identity, bundle, assertCurrent } = getWorkContext(true);
    const check = () => {
      if (!mounted.current || !detectCrewR4Online()) throw Error('offline_session_changed');
      assertCurrent();
    };
    const finish = await crewR4FinalJournal(identity, bundle).read();
    check();
    if (finish || activeCrewSync.has(crewSyncScope(identity, bundle))) throw Error('crew_r4_finish_pending');
    await uploadCrewR4WorkPhoto(identity, bundle, rowKey, captureOriginId, {
      assertCurrent: check,
      assertDevice: async registrationId => {
        const journal = await openOfflineJournal(identity);
        check();
        await confirmCrewR4WorkSession(identity, bundle, check, journal, registrationId, () => { void refresh(); });
      },
      onProgress,
    });
    check();
  }, [getWorkContext, refresh]);

  const updateWorkCaptureSet = useCallback(async (update: () => Promise<CrewR4WorkDraft>) => {
    if (operationLock.current) throw Error('crew_work_busy');
    operationLock.current = true;
    try {
      return await update();
    } finally {
      operationLock.current = false;
    }
  }, []);

  const removeWorkPhoto = useCallback((rowKey: string, captureOriginId: string) => updateWorkCaptureSet(async () => {
    const { identity, bundle } = await getEditableWorkContext();
    return removeCrewR4WorkPhoto(identity, bundle, rowKey, captureOriginId);
  }), [getEditableWorkContext, updateWorkCaptureSet]);

  const confirmBeforePhotos = useCallback((rowKey: string, mode: CrewR4RepairMode) => updateWorkCaptureSet(async () => {
    const { identity, bundle } = await getEditableWorkContext();
    return confirmCrewR4BeforePhotos(identity, bundle, rowKey, mode);
  }), [getEditableWorkContext, updateWorkCaptureSet]);

  const completeRepair = useCallback((rowKey: string) => updateWorkCaptureSet(async () => {
    const { identity, bundle } = await getEditableWorkContext();
    return completeCrewR4Repair(identity, bundle, rowKey);
  }), [getEditableWorkContext, updateWorkCaptureSet]);

  const verificationSelection = (incident: CrewR4Incident) => {
    if (!incident.verificationAttemptId) throw Error('incident_state_conflict');
    return { operation: 'VERIFY' as const, incidentId: incident.incidentId, verificationAttemptId: incident.verificationAttemptId };
  };

  const recoverConditionDraft = useCallback(async (
    { identity, bundle, assertCurrent }: ReturnType<typeof getWorkContext>, incident: CrewR4Incident,
  ) => {
    try {
      const draft = await recoverCrewR4ConditionDraft(identity, bundle, incident, assertCurrent);
      assertCurrent();
      return draft;
    } catch (error) {
      assertCurrent();
      const code = (error as Error)?.message;
      if (code !== 'offline_session_changed' && code !== 'offline_verified_device_not_downloaded') throw error;
      const stored = await readCrewR4ConditionDraft(identity, bundle, incident, assertCurrent);
      assertCurrent();
      if (!stored?.pendingCapture) throw error;
      const device = await resolveRegisteredCrewR4Device(projectId, {
        identity, expectedRegistrationId: stored.pendingCapture.capture.registrationId,
      });
      assertCurrent();
      if (device.deviceId !== bundle.deviceId) throw Error('offline_device_mismatch');
      const draft = await recoverCrewR4ConditionDraft(identity, bundle, incident, assertCurrent);
      assertCurrent();
      return draft;
    }
  }, [projectId]);

  const readConditionDraft = useCallback(async (incident: CrewR4Incident) => {
    const work = getWorkContext(true);
    const { identity, bundle, assertCurrent } = work;
    const locked = await hasCrewR4IncidentCommand(identity, bundle, verificationSelection(incident));
    assertCurrent();
    const draft = await recoverConditionDraft(work, incident);
    assertCurrent();
    return { captureIds: draft?.captures.map(({ evidence }) => evidence.captureOriginId) ?? [], locked };
  }, [getWorkContext, recoverConditionDraft]);

  const captureConditionPhoto = useCallback(async (
    incident: CrewR4Incident, photo: CameraCapturedPicture, metadata?: CaptureMetadata,
  ) => {
    if (operationLock.current) throw Error('crew_work_busy');
    operationLock.current = true;
    try {
      const { identity, bundle, assertCurrent } = getWorkContext(true);
      const selection = verificationSelection(incident);
      if (await hasCrewR4IncidentCommand(identity, bundle, selection)) throw Error('crew_incident_result_pending');
      const { data } = await readScopedCrewR4Progress(bundle, assertCurrent);
      const active = data.incidents?.find((item) => item.incidentId === selection.incidentId);
      setProgress(data);
      if (data.submitted || !active || active.verificationAttemptId !== selection.verificationAttemptId ||
        !canCrewR4SubmitIncidentVerification(active)) throw Error('incident_state_conflict');
      const journal = await openOfflineJournal(identity);
      assertCurrent();
      const source = await journal.readR4TaskSource(projectId, taskId);
      assertCurrent();
      if (!source || source.snapshotId !== bundle.snapshotId || source.assignmentId !== bundle.task.assignmentId ||
        source.round !== bundle.round || source.taskVersion !== bundle.task.version) throw Error('offline_r4_source_required');
      await stageCrewR4ConditionPhoto({
        identity, bundle, incident: active, registrationId: source.deviceRegistrationId, photo, metadata, assertCurrent,
      });
      assertCurrent();
    } finally {
      operationLock.current = false;
    }
  }, [getWorkContext, projectId, taskId]);

  const removeConditionPhoto = useCallback(async (incident: CrewR4Incident, captureOriginId: string) => {
    if (operationLock.current) throw Error('crew_work_busy');
    operationLock.current = true;
    try {
      const { identity, bundle, assertCurrent } = getWorkContext(true);
      if (await hasCrewR4IncidentCommand(identity, bundle, verificationSelection(incident))) {
        throw Error('crew_incident_result_pending');
      }
      assertCurrent();
      const { data } = await readScopedCrewR4Progress(bundle, assertCurrent);
      setProgress(data);
      const active = data.incidents?.find((item) => item.incidentId === incident.incidentId);
      if (data.submitted || !active || active.verificationAttemptId !== incident.verificationAttemptId ||
        !canCrewR4SubmitIncidentVerification(active)) throw Error('incident_state_conflict');
      await removeCrewR4ConditionPhoto(identity, bundle, active, captureOriginId, assertCurrent);
      assertCurrent();
    } finally {
      operationLock.current = false;
    }
  }, [getWorkContext]);

  const withIncidentWork = useCallback(async (
    run: (work: ReturnType<typeof getWorkContext>) => ReturnType<typeof runCrewR4IncidentCommand>,
    message: string,
  ) => {
    if (operationLock.current || !detectCrewR4Online()) return;
    operationLock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    let work: ReturnType<typeof getWorkContext> | undefined;
    let scope: string | null = null;
    try {
      work = getWorkContext(true);
      const key = crewSyncScope(work.identity, work.bundle);
      if (activeCrewSync.has(key)) throw Error('crew_work_busy');
      activeCrewSync.add(key);
      scope = key;
      const { progress } = await run(work);
      work.assertCurrent();
      setProgress(progress);
      setNotice(message);
    } catch (error) {
      if (!mounted.current || (work && getTaskAccess() !== work.authority)) return;
      setError(classifyCrewR4Error(error));
      if (scope && work) {
        try {
          const refreshed = await restoreCrewWorkProgress(work.identity, work.bundle, false, work.assertCurrent);
          if (refreshed) setProgress(refreshed.data);
        } catch { /* Keep the durable intent for scoped readback. */ }
      }
    } finally {
      if (scope) activeCrewSync.delete(scope);
      operationLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [getTaskAccess, getWorkContext]);

  const reportIncident = useCallback((rowKey: string) => withIncidentWork(async (work) => {
    const { identity, bundle, assertCurrent } = work;
    const { round } = bundle;
    if (!round) throw Error('crew_incident_scope_changed');
    const draft = await readCrewR4WorkDraft(identity, bundle, rowKey);
    assertCurrent();
    if (!draft?.submission || draft.terminal || draft.repair?.mode !== 'FAST_TRACK' ||
      !draft.repair.completedAt || !draft.captures[0]?.registrationId) throw Error('incident_source_unavailable');
    const { submission, repair } = draft;
    const device = await resolveRegisteredCrewR4Device(projectId, { identity, expectedRegistrationId: draft.captures[0].registrationId });
    assertCurrent();
    if (device.deviceId !== bundle.deviceId) throw Error('offline_device_mismatch');
    return runCrewR4IncidentCommand({
      identity, bundle, assertCurrent,
      selection: { operation: 'REPORT', clientResultId: draft.clientResultId },
      prepare: async (progress) => {
        const candidate = findCrewR4IncidentCandidate({
          bundle, progress, submission, lockedBeforeCaptureIds: repair.beforeCaptureIds, repairCompletedAt: repair.completedAt,
        });
        if (!candidate || candidate.entry.clientResultId !== draft.clientResultId) throw Error('incident_source_unavailable');
        const reason = await observeCrewR4LockedBeforeLoss(identity, bundle, draft);
        assertCurrent();
        if (!reason) throw Error('incident_source_unavailable');
        return { operation: 'REPORT', entry: candidate.entry, request: {
          assignmentId: bundle.task.assignmentId, deviceId: device.deviceId, round,
          batchId: candidate.batchId, clientResultId: candidate.entry.clientResultId, reason,
          beforeCaptureOriginIds: repair.beforeCaptureIds,
          ...(repair.beforeLock ? { beforeLock: repair.beforeLock } : {}),
        } };
      },
    });
  }, 'Đã báo sự cố và đối soát với máy chủ.'), [projectId, withIncidentWork]);

  const submitConditionPhotos = useCallback((incident: CrewR4Incident, onProgress?: (progress: CrewR4PhotoTransferProgress) => void) =>
    withIncidentWork(async ({ identity, bundle, assertCurrent }) => {
      const selection = verificationSelection(incident);
      const journal = await openOfflineJournal(identity);
      assertCurrent();
      const source = await journal.readR4TaskSource(projectId, taskId);
      assertCurrent();
      if (!source || source.snapshotId !== bundle.snapshotId || source.assignmentId !== bundle.task.assignmentId ||
        source.round !== bundle.round || source.taskVersion !== bundle.task.version) throw Error('offline_r4_source_required');
      const device = await resolveRegisteredCrewR4Device(projectId, { identity, expectedRegistrationId: source.deviceRegistrationId });
      assertCurrent();
      if (device.deviceId !== bundle.deviceId) throw Error('offline_device_mismatch');
      return runCrewR4IncidentCommand({
        identity, bundle, assertCurrent, selection,
        prepare: async (progress) => {
          const active = progress.incidents?.find((item) => item.incidentId === selection.incidentId);
          if (progress.submitted || !active || active.verificationAttemptId !== selection.verificationAttemptId ||
            !canCrewR4SubmitIncidentVerification(active)) throw Error('incident_state_conflict');
          const draft = await recoverCrewR4ConditionDraft(identity, bundle, active, assertCurrent);
          assertCurrent();
          if (!draft) throw Error('photo_set_incomplete');
          const photos = await verifyAndUploadCrewR4ConditionPhotos(identity, bundle, active, draft, onProgress, assertCurrent);
          assertCurrent();
          return { operation: 'VERIFY', request: {
            assignmentId: bundle.task.assignmentId, deviceId: device.deviceId,
            verificationAttemptId: selection.verificationAttemptId, photos,
          } };
        },
      });
    }, 'Đã gửi ảnh hiện trạng. Theo dõi kết quả xem xét của PM.'), [projectId, taskId, withIncidentWork]);

  const submitWorkResult = useCallback(async (params: {
    entries: M07ResultEntry[];
    rowKey?: string;
    lateReason?: string | null;
    skipFinalize?: boolean;
    allowLockedBeforeCancellation?: boolean;
    recoverIncidentOriginal?: boolean;
    onProgress?: (progress: CrewR4SubmissionProgress) => void;
  }) => {
    if (busy || operationLock.current) return false;
    operationLock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    let scope: string | null = null;
    let identity: QueueIdentity | undefined;
    try {
      const work = getWorkContext();
      identity = work.identity;
      const { bundle } = work;
      const key = crewSyncScope(identity, bundle);
      if (activeCrewSync.has(key)) throw Error('crew_work_busy');
      activeCrewSync.add(key);
      scope = key;

      const rowKey = params.rowKey ?? 'main';
      const assertCurrent = work.assertCurrent;
      if (await crewR4FinalJournal(identity, bundle).read()) throw Error('crew_r4_finish_pending');
      assertCurrent();
      const existing = await readCrewR4WorkDraft(identity, bundle, rowKey);
      assertCurrent();
      if (!existing || existing.terminal) throw Error('crew_signed_photo_required');
      if (existing.pendingCapture) throw Error('crew_capture_recovery_pending');
      if (!existing.submission) assertCrewR4NewWorkSubmission(bundle, rowKey, existing, params.entries);
      const submission = existing.submission ?? { batchId: uuidv4(), entries: params.entries, lateReason: params.lateReason ?? null };
      let draft = existing.submission ? existing : { ...existing, submission };
      if (!existing.submission) await writeCrewR4WorkDraft(identity, bundle, rowKey, draft, existing);
      assertCurrent();
      if (work.authority.mode !== 'server' || !detectCrewR4Online()) {
        setNotice('Đã lưu hồ sơ trên thiết bị. Mở lại để gửi khi có mạng.');
        return false;
      }

      let deviceVerified = false;
      let transfer: CrewR4PhotoTransferProgress | undefined;
      const verifyDevice = async () => {
        if (deviceVerified) return;
        const expectedRegistrationId = draft.captures[0]?.registrationId;
        const device = await resolveRegisteredCrewR4Device(projectId, { identity: work.identity, expectedRegistrationId });
        assertCurrent();
        if (device.deviceId !== bundle.deviceId) throw Error('offline_device_mismatch');
        deviceVerified = true;
      };
      if (params.allowLockedBeforeCancellation) {
        if (draft.repair?.mode !== 'FAST_TRACK' || !draft.repair.completedAt) throw Error('incident_source_unavailable');
        const { data } = await readScopedCrewR4Progress(bundle, assertCurrent);
        setProgress(data);
        if (data.submitted || !Array.isArray(data.incidents)) throw Error('crew_incident_unavailable');
      }
      const uploadPhotos = (entry: M07ResultEntry) =>
        verifyAndUploadCrewR4WorkPhotos(work.identity, bundle, draft, entry, (progress) => {
          transfer = progress;
          params.onProgress?.(progress);
        }, { rowKey, allowLockedBeforeCancellation: params.allowLockedBeforeCancellation, assertCurrent });
      let retriedPhotos: Awaited<ReturnType<typeof uploadPhotos>> | undefined;
      const result = await syncAndSubmitCrewTaskR4({
        bundle, verifiedDeviceId: bundle.deviceId, etag, entries: submission.entries,
        lateReason: submission.lateReason, skipFinalize: true,
        recoverIncidentOriginal: params.recoverIncidentOriginal,
        reconcileFirst: !!existing.submission && !existing.submission.attempts?.length,
        assertCurrent,
        assertDevice: verifyDevice,
        resolvePhotos: uploadPhotos,
        onSubmitting: () => params.onProgress?.({ phase: 'submitting', transfer }),
        readRetryFileVersion: async (photo) => {
          assertCurrent();
          const capture = draft.captures.find(({ evidence }) => evidence.captureOriginId === photo.captureOriginId);
          if (!capture) return null;
          const metadata = await getCrewFileMetadata(photo.fileId).catch((error: unknown) => {
            assertCurrent();
            if ((error as { response?: { status?: number } })?.response?.status === 404) return null;
            throw error;
          });
          assertCurrent();
          if ((!metadata || metadata.status !== 'VERIFIED') && params.allowLockedBeforeCancellation) {
            const entry = submission.entries.find(({ before, after }) =>
              [...(before ?? []), ...(after ?? [])].some((item) => item.captureOriginId === photo.captureOriginId));
            if (!entry) return null;
            await verifyDevice();
            retriedPhotos ??= await uploadPhotos(entry);
            return retriedPhotos.find((item) => item.captureOriginId === photo.captureOriginId &&
              item.fileId === photo.fileId)?.fileVersion ?? null;
          }
          if (!metadata || metadata.id !== photo.fileId || metadata.status !== 'VERIFIED' ||
            metadata.checksumSha256 !== capture.vault.checksumSha256 || metadata.sizeBytes !== capture.vault.sizeBytes ||
            metadata.mediaType !== 'image/jpeg') return null;
          return metadata.version?.trim() || null;
        },
        journal: { submission, save: async (updated) => {
          const next = { ...draft, submission: updated };
          if (JSON.stringify(next) === JSON.stringify(draft)) return;
          await writeCrewR4WorkDraft(work.identity, bundle, rowKey, next, draft);
          draft = next;
        } },
      });
      await writeCrewR4WorkDraft(identity, bundle, rowKey, { ...draft, terminal: true }, draft);
      const allDrafts = await listCrewR4WorkDrafts(identity, bundle);
      const latest = withCrewFieldProgress(bundle, result.progress, allDrafts);
      assertCurrent();
      if (!mounted.current) return true;
      setProgress(latest);
      setEtag(result.etag ?? etag);
      const timing = draft.submission?.receipts?.find((receipt) => receipt.timing?.workLate || receipt.timing?.syncLate)?.timing;
      setNotice('Đã gửi kết quả và đối soát tiến độ.' + crewR4LateNotice(timing));
      if (!params.skipFinalize && !latest.incidents?.some(isCrewR4IncidentOpen) &&
        latest.pendingDefectIds.length === 0 && latest.pendingVerificationTargetIds.length === 0 &&
        !crewR4HasPendingWork(allDrafts)) {
        try {
          const finished = await finishCrewWorkR4({
            bundle, drafts: allDrafts, journal: crewR4FinalJournal(identity, bundle), assertCurrent,
            lateReason: submission.lateReason,
          });
          if (mounted.current) {
            const release = finished.completion?.data.routeReleased ?? finished.progress.routeReleased;
            const finishedTiming = finished.completion?.data.timing ?? finished.progress.timing ?? timing;
            setNotice(crewR4FinishNotice(bundle.task.kind, release, finished.progress.receivedIds.length) +
              crewR4LateNotice(finishedTiming));
            await refresh();
          }
        } catch (err) {
          if (mounted.current && sameQueueIdentity(identity)) setError(classifyCrewR4Error(err));
        }
      }
      return true;
    } catch (err) {
      if (mounted.current && (!identity || sameQueueIdentity(identity))) {
        const classified = classifyCrewR4Error(err);
        setError(classified);
        if (['photo_set_incomplete', 'crew_r4_locked_before_unreadable', 'crew_r4_retry_file_check_required'].includes(classified.code)) {
          try {
            const work = getWorkContext(true);
            const latest = await restoreCrewWorkProgress(work.identity, work.bundle, false, work.assertCurrent);
            if (latest) setProgress(latest.data);
          } catch { /* The stored receipt remains available for the next scoped M08 read. */ }
        }
      }
      return false;
    } finally {
      if (scope) activeCrewSync.delete(scope);
      operationLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [busy, getWorkContext, projectId, etag, refresh]);

  const visible = !!getTaskAccess();
  return {
    access: visible ? access : 'checking',
    detail: visible ? detail : null,
    etag: visible ? etag : null,
    bundleRecord: visible ? bundleRecord : null,
    missingFileIds,
    mismatchedFileIds,
    offlineReason,
    progress: visible ? progress : null,
    registeredDevice,
    loading,
    busy,
    workSessionScope: authScope,
    historicalDraftCount: historicalDrafts && historicalDrafts.scope === authScope && historicalDrafts.bundle === currentBundle
      ? historicalDrafts.count : 0,
    readWorkDraft,
    readWorkPhotoPreview,
    readSubmittedPhotos,
    readSubmittedPhotoPreview,
    readWorkFields,
    saveWorkFields,
    captureWorkPhoto,
    removeWorkPhoto,
    uploadWorkPhoto,
    confirmBeforePhotos,
    completeRepair,
    reportIncident,
    readConditionDraft,
    captureConditionPhoto,
    removeConditionPhoto,
    submitConditionPhotos,
    describeWorkPhotoError: crewR4WorkPhotoError,
    error: visible ? error : null,
    notice: visible ? notice : null,
    refresh,
    accept,
    decline,
    downloadBundle,
    loadProgress,
    finishWork,
    submitWorkResult,
  };
}
