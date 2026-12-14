/**
 * crewTaskR4Api.ts — RoadGuard Mobile R4 CrewTask API & Domain Layer
 *
 * Operations (docs/roadguard/r4/MOBILE/openapi.yaml):
 *   M01 GET  /me/crew-tasks
 *   M02 GET  /projects/{projectId}/crew-tasks/{taskId}
 *   M03 POST /projects/{projectId}/crew-tasks/{taskId}/accept   (online-only, deviceId, If-Match, Idempotency-Key)
 *   M04 POST /projects/{projectId}/crew-tasks/{taskId}/decline  (A-only before accept, If-Match, Idempotency-Key)
 *   M05 GET  /projects/{projectId}/crew-tasks/{taskId}/bundle?assignmentId=...
 *   M06 GET  /projects/{projectId}/crew-tasks/{taskId}/evidence/{fileId}
 *   M07 POST /projects/{projectId}/crew-tasks/{taskId}/result-batches
 *   M08 GET  /projects/{projectId}/crew-tasks/{taskId}/progress
 *   M09 POST /projects/{projectId}/crew-tasks/{taskId}/complete
 *   M10 POST /projects/{projectId}/crew-tasks/{taskId}/submit-normal
 *   M31 POST /projects/{projectId}/crew-tasks/{taskId}/capture-admissions
 */
import type { AxiosError } from 'axios';
import { apiClient } from './client';
import { parseProblemDetails } from './problemDetails';
import { uuidv4 } from '../utils/uuid';

export type CrewR4TaskKind = 'SURVEY' | 'MEASURE' | 'FIELD' | 'NORMAL';
export type CrewR4TaskAction = 'ACCEPT' | 'DECLINE' | 'DOWNLOAD' | 'WORK';
export type CrewR4EntryKind = 'FAST_TRACK' | 'OBSERVATION' | 'VERIFICATION' | 'NORMAL';
export type CrewR4ReceiptStatus = 'ACCEPTED' | 'RETRY' | 'REJECTED';

export interface CrewR4EtagResult<T> {
  data: T;
  etag: string | null;
}

export interface CrewR4GpsPoint {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt?: string;
}

export interface CrewR4PhotoCapture {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt: string;
}

export interface CrewR4PhotoEvidence {
  fileId: string;
  captureOriginId: string;
  capture?: CrewR4PhotoCapture;
  capturedAt?: string;
  checksumSha256?: string;
}

export interface CrewR4TaskSummary {
  taskId: string;
  projectId: string;
  routeId: string;
  kind: CrewR4TaskKind | string;
  state: string;
  assignmentId: string;
  crewId: string;
  revisionId: string;
  assignedAt: string;
  endsAt: string;
  transferCount: number;
  version: string;
  actions: Array<CrewR4TaskAction | string>;
  packageId?: string | null;
}

export interface CrewR4DefectSummary {
  defectId: string;
  code: string;
  point: CrewR4GpsPoint;
  photoFileIds: string[];
  severity?: string | null;
}

export interface CrewR4TaskDetail extends CrewR4TaskSummary {
  defects: CrewR4DefectSummary[];
  packageId: string | null;
}

export interface M01CrewTaskListResponse {
  items: CrewR4TaskSummary[];
  nextCursor: string | null;
}

export interface M03AcceptRequest {
  assignmentId: string;
  deviceId: string;
}

export interface M04DeclineRequest {
  assignmentId: string;
  reason: string;
  /** Optional current M02 actions list used for client-side A-only guard before POST. */
  actions?: readonly string[];
}

export interface M04DeclineResponse {
  taskId: string;
  state: string;
  version: string;
}

export interface CrewR4RouteSection {
  sectionId: string;
  fromM: number;
  toM: number;
  widthM: number;
  warrantyEndsAt?: string | null;
}

export interface CrewR4RouteGeometry {
  routeId: string;
  geometryVersion: string;
  centerline: Array<[number, number]>;
  sections: CrewR4RouteSection[];
  warrantyEndsAt?: string | null;
}

export interface CrewR4PolicyRule {
  code: string;
  mode: 'NORMAL_ONLY' | 'CONDITIONAL' | 'OBSERVE' | string;
  maxOpeningMmExclusive?: string | null;
  maxLengthMm?: number | null;
  maxWidthMm?: number | null;
  maxDepthMm?: number | null;
  maxVolumeM3?: string | null;
  checkIds?: string[];
  methodRef?: string | null;
}

export interface CrewR4PolicyMethod {
  ref: string;
  text: string;
}

export interface CrewR4PolicyRevision {
  revisionId: string;
  revisionNo: number;
  effectiveAt: string;
  rules: CrewR4PolicyRule[];
  methods: CrewR4PolicyMethod[];
  validUntil?: string | null;
}

export interface CrewR4VerificationTarget {
  pointId: string;
  defectId?: string | null;
  latitude?: number;
  longitude?: number;
  note?: string | null;
  [key: string]: unknown;
}

export interface CrewR4ApprovedItem {
  defectId: string;
  method: string;
  checkIds: string[];
  [key: string]: unknown;
}

export interface CrewR4EvidenceRef {
  fileId: string;
  sourceId?: string | null;
}

export interface CrewR4PhotoRules {
  observationMin: number;
  measurementMin: number;
  repairBeforeMin: number;
  repairAfterMin: number;
  sameVisitBeforeReuse: boolean;
  allowPostSealAdditions: boolean;
}

export interface CrewR4FastTrackWindow {
  sectionId: string;
  startBefore: string;
}

export interface M05CrewTaskBundleResponse {
  task: CrewR4TaskSummary;
  route: CrewR4RouteGeometry;
  policy: CrewR4PolicyRevision;
  defects: CrewR4DefectSummary[];
  verificationTargets: CrewR4VerificationTarget[];
  approvedItems: CrewR4ApprovedItem[];
  photoRules: CrewR4PhotoRules;
  fastTrackWindows: CrewR4FastTrackWindow[];
  evidenceRefs: CrewR4EvidenceRef[];
  round?: number;
  roundDueAt: string | null;
  normalContinuation: boolean;
  snapshotId: string;
  timeAnchorId: string;
  deviceId: string;
  serverTime: string;
  validUntil?: string | null;
}

export interface M06EvidenceDownloadResponse {
  contentUrl: string;
  expiresAt: string;
  mediaType: string;
  checksumSha256: string;
}

export interface CrewR4Measurements {
  lengthMm?: number;
  widthMm?: number;
  depthMm?: number;
  volumeM3?: string;
  lengthM?: string;
  maxOpeningMm?: string;
  checklist?: Record<string, boolean>;
}

export interface M07ResultEntry {
  clientResultId: string;
  kind: CrewR4EntryKind;
  defectId?: string | null;
  localDefectId?: string | null;
  code?: string;
  point?: CrewR4GpsPoint;
  measurements?: CrewR4Measurements;
  before?: CrewR4PhotoEvidence[];
  after?: CrewR4PhotoEvidence[];
  performedAt?: string;
  finishedAt?: string;
  verificationTargetId?: string | null;
  /** FIELD verification ONLY (e.g. 'NO_DEFECT' | 'DEFECT_FOUND'). NEVER combine with `round`. */
  outcome?: string;
  /** NORMAL repair or NORMAL re-verification ONLY (>= 1). NEVER combine with `outcome` on VERIFICATION. */
  round?: number;
  note?: string | null;
}

export interface M07ResultBatchRequest {
  assignmentId: string;
  deviceId: string;
  snapshotId: string;
  revisionId: string;
  timeAnchorId: string;
  batchId: string;
  entries: M07ResultEntry[];
}

export interface CrewR4Timing {
  dueAt: string;
  finishedAt: string | null;
  receivedAt: string | null;
  workLate: boolean | null;
  syncLate: boolean;
  lateReason: string | null;
}

export interface M07Receipt {
  clientResultId: string;
  resultId: string | null;
  defectId: string | null;
  status: CrewR4ReceiptStatus;
  code: string | null;
  localDefectId: string | null;
  timing: CrewR4Timing | null;
}

export interface M07ResultBatchResponse {
  batchId: string;
  receipts: M07Receipt[];
  normalReviewReady: boolean;
  routeReleased: boolean;
}

export interface M08ProgressResponse {
  taskId: string;
  assignmentId: string;
  round: number;
  receivedIds: string[];
  pendingDefectIds: string[];
  pendingVerificationTargetIds: string[];
  reworkDefectIds: string[];
  requiredResultIds: string[];
  submitted: boolean;
  version: string;
  nextRound: number | null;
  nextEndsAt: string | null;
  routeReleased: boolean;
  roundDueAt: string | null;
  batches: Array<{ batchId: string; receipts: M07Receipt[] }>;
  history: Array<{ resultId: string; timing: CrewR4Timing }>;
  timing: CrewR4Timing | null;
}

export interface M09CompleteRequest {
  assignmentId: string;
  resultIds: string[];
  zeroFindings: boolean;
  lateReason: string | null;
  finishedAt: string;
}

export interface M09CompleteResponse {
  taskId: string;
  state: string;
  version: string;
  routeReleased: boolean;
  timing: CrewR4Timing;
}

export interface M10SubmitNormalRequest {
  assignmentId: string;
  round: number;
  resultIds: string[];
  lateReason: string | null;
  finishedAt: string;
}

export interface M10SubmitNormalResponse {
  taskId: string;
  state: string;
  normalReviewReady: boolean;
  version: string;
  routeReleased: boolean;
  timing: CrewR4Timing;
}

export interface M31CaptureAdmissionRequest {
  assignmentId: string;
  deviceId: string;
  snapshotId: string;
  revisionId: string;
  timeAnchorId: string;
  originId: string;
  captureOriginId: string;
  clientResultId: string;
  purpose: 'BEFORE' | 'AFTER' | 'MEASUREMENT' | 'OBSERVATION' | 'VERIFICATION';
  capturedAt: string;
  checksumSha256: string;
}

export interface M31CaptureAdmissionResponse {
  admissionId: string;
  captureOriginId: string;
  uploadTargetId: string;
}

export interface M30OfflineUploadRequest {
  admissionId: string;
  captureOriginId: string;
  checksumSha256: string;
  mediaType?: string;
  sizeBytes?: number;
}

export interface M30OfflineUploadResponse {
  uploadId: string;
  fileId: string;
  status: string;
}

export interface CrewR4ClassifiedError {
  status?: number;
  code: string;
  correlationId: string | null;
  message: string;
  retryable: boolean;
}

const CREW_PHOTO_MIN = 3;
const CREW_PHOTO_MAX = 5;
const GPS_ACCURACY_MAX_M = 60;
const NORMAL_GPS_OK_MAX_M = 60;
const NORMAL_GPS_WARN_MAX_M = 120;
const VOLUME_SCALE = BigInt(1_000_000_000);

function formatStrongEtag(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  return trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed : `"${trimmed}"`;
}

function readEtagHeader(headers: unknown, fallbackVersion?: string | null): string | null {
  if (headers && typeof headers === 'object') {
    const h = headers as Record<string, unknown> & { get?: (name: string) => unknown };
    const raw = typeof h.get === 'function' ? h.get('etag') : (h.etag ?? h.ETag);
    if (typeof raw === 'string' && raw.trim()) return formatStrongEtag(raw);
  }
  return formatStrongEtag(fallbackVersion);
}

function requireStrongEtag(ifMatch: string | null | undefined): string {
  const strong = formatStrongEtag(ifMatch);
  if (!strong) {
    throw Object.assign(new Error('precondition_required'), {
      code: 'precondition_required',
      response: { status: 428, data: { status: 428, code: 'precondition_required' } },
    });
  }
  return strong;
}

/**
 * Exact BigInt pothole volume calculation:
 * `volumeM3 = lengthMm * widthMm * depthMm / 1_000_000_000`
 * Formatted strictly to 9 decimal places as string (e.g. 500*300*40 -> "0.006000000").
 */
export function calculatePotholeVolumeM3(lengthMm: number, widthMm: number, depthMm: number): string {
  for (const dim of [lengthMm, widthMm, depthMm]) {
    if (typeof dim !== 'number' || !Number.isSafeInteger(dim) || dim <= 0) {
      throw new Error('invalid_pothole_dimensions');
    }
  }
  const mm3 = BigInt(lengthMm) * BigInt(widthMm) * BigInt(depthMm);
  const whole = mm3 / VOLUME_SCALE;
  const frac = mm3 % VOLUME_SCALE;
  return `${whole.toString()}.${frac.toString().padStart(9, '0')}`;
}

function parseScaledDecimal(raw: string, decimals: number): bigint | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const [intPart, fracPart = ''] = trimmed.split('.');
  if (fracPart.length > decimals) return null;
  const padded = fracPart.padEnd(decimals, '0');
  return BigInt(intPart + padded);
}

export interface PhotoSetValidationOptions {
  min?: number;
  max?: number;
  sealed?: boolean;
  requireGps?: boolean;
  forbidGps?: boolean;
}

export interface PhotoSetValidationResult {
  ok: boolean;
  code: string | null;
  reason?: string;
}

/**
 * Validates a Crew photo set (3–5 distinct photos per set).
 * Rejects < 3 or > 5 or duplicate fileId/captureOriginId/checksumSha256 with `photo_set_incomplete`.
 */
export function validateCrewPhotoSet(
  photos: readonly CrewR4PhotoEvidence[],
  options: PhotoSetValidationOptions = {},
): PhotoSetValidationResult {
  const min = options.min ?? CREW_PHOTO_MIN;
  const max = options.max ?? CREW_PHOTO_MAX;
  if (!Array.isArray(photos) || photos.length < min || photos.length > max) {
    return { ok: false, code: 'photo_set_incomplete', reason: `Cần từ ${min} đến ${max} ảnh hợp lệ.` };
  }

  const fileIds = new Set<string>();
  const originIds = new Set<string>();
  const checksums = new Set<string>();

  for (const photo of photos) {
    if (!photo || !photo.fileId?.trim() || !photo.captureOriginId?.trim()) {
      return { ok: false, code: 'photo_set_incomplete', reason: 'Thiếu mã tệp hoặc mã nguồn chụp.' };
    }
    if (fileIds.has(photo.fileId) || originIds.has(photo.captureOriginId)) {
      return { ok: false, code: 'photo_set_incomplete', reason: 'Không được lặp lại cùng một ảnh trong bộ ảnh.' };
    }
    fileIds.add(photo.fileId);
    originIds.add(photo.captureOriginId);

    if (photo.checksumSha256) {
      const normHash = photo.checksumSha256.toLowerCase();
      if (checksums.has(normHash)) {
        return { ok: false, code: 'photo_set_incomplete', reason: 'Phát hiện ảnh trùng nội dung (SHA-256).' };
      }
      checksums.add(normHash);
    }

    if (options.requireGps) {
      const cap = photo.capture;
      if (
        !cap ||
        typeof cap.latitude !== 'number' || !Number.isFinite(cap.latitude) ||
        typeof cap.longitude !== 'number' || !Number.isFinite(cap.longitude) ||
        typeof cap.accuracyMeters !== 'number' || !Number.isFinite(cap.accuracyMeters) ||
        cap.accuracyMeters < 0 || cap.accuracyMeters > GPS_ACCURACY_MAX_M
      ) {
        return { ok: false, code: 'gps_invalid', reason: 'Ảnh bắt buộc có GPS hiện trường với sai số 0–60 m.' };
      }
    }

    if (options.forbidGps && photo.capture !== undefined) {
      return { ok: false, code: 'validation_error', reason: 'Ảnh sau sửa chữa nhanh không được gửi kèm GPS.' };
    }
  }

  return { ok: true, code: null };
}

export function addPhotoToCrewSet(
  current: readonly CrewR4PhotoEvidence[],
  nextPhoto: CrewR4PhotoEvidence,
  options: { sealed?: boolean; max?: number } = {},
): CrewR4PhotoEvidence[] {
  if (options.sealed) {
    throw new Error('photo_set_locked');
  }
  const max = options.max ?? CREW_PHOTO_MAX;
  if (current.length >= max) {
    throw new Error('photo_set_max_reached');
  }
  if (current.some((p) => p.fileId === nextPhoto.fileId || p.captureOriginId === nextPhoto.captureOriginId)) {
    throw new Error('photo_set_duplicate');
  }
  return [...current, nextPhoto];
}

export function replacePhotoInCrewSet(
  current: readonly CrewR4PhotoEvidence[],
  index: number,
  replacement: CrewR4PhotoEvidence,
  options: { sealed?: boolean } = {},
): CrewR4PhotoEvidence[] {
  if (options.sealed) {
    throw new Error('photo_set_locked');
  }
  if (index < 0 || index >= current.length) {
    throw new Error('photo_set_index_out_of_range');
  }
  const others = current.filter((_, i) => i !== index);
  if (others.some((p) => p.fileId === replacement.fileId || p.captureOriginId === replacement.captureOriginId)) {
    throw new Error('photo_set_duplicate');
  }
  const next = [...current];
  next[index] = replacement;
  return next;
}

export function computeSignedMaxCapturedAt(photos: readonly CrewR4PhotoEvidence[]): string | null {
  let maxMs = -Infinity;
  let maxIso: string | null = null;
  for (const photo of photos) {
    const raw = photo.capture?.capturedAt ?? photo.capturedAt;
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && ms > maxMs) {
      maxMs = ms;
      maxIso = raw;
    }
  }
  return maxIso;
}

export type NormalPhotoDistanceClass = 'OK' | 'WARNING' | 'BLOCKED_OUTSIDE';

/**
 * Classifies NORMAL after-repair photo distance from target defect point:
 * <= 60 m -> OK, > 60–120 m -> WARNING, > 120 m -> BLOCKED_OUTSIDE (keep draft, lock submit).
 */
export function classifyNormalPhotoDistance(distanceMeters: number): NormalPhotoDistanceClass {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return 'BLOCKED_OUTSIDE';
  if (distanceMeters <= NORMAL_GPS_OK_MAX_M) return 'OK';
  if (distanceMeters <= NORMAL_GPS_WARN_MAX_M) return 'WARNING';
  return 'BLOCKED_OUTSIDE';
}

export interface FastTrackEvaluationInput {
  policy: CrewR4PolicyRevision;
  code: string;
  measurements: CrewR4Measurements;
  windowStartBefore?: string | null;
  fastTrackWindows?: readonly CrewR4FastTrackWindow[];
  sectionId?: string | null;
  warrantyEndsAt?: string | null;
  expectedRevisionId?: string | null;
  performedAt?: string | null;
  /** Signed BEFORE photos (3–5 with GPS); when supplied, `performedAt` is derived as max(capturedAt). */
  beforePhotos?: readonly CrewR4PhotoEvidence[];
}

export interface FastTrackEvaluationResult {
  eligible: boolean;
  reason: string | null;
  volumeM3?: string;
  methodRef?: string | null;
  performedAt?: string | null;
  canStart?: boolean;
}

function parseStrictTimestampMs(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Require ISO-8601 date-time with explicit timezone (Z or +/-HH:MM) to avoid locale drift
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    return null;
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Evaluates Fast Track eligibility against the task's pinned policy revision (R4 — no 24h cap).
 * Matches BE CrewResultRules.cs:118 & FieldInspectionWorkflowRepository.CrewSync.cs:179-180:
 *   - Fail closed if policy.effectiveAt, windowStartBefore, or performedAt is missing/invalid
 *   - effectiveAt <= performedAt < startBefore
 *   - policy.validUntil == null || performedAt < policy.validUntil
 *   - warrantyEndsAt == null || performedAt < warrantyEndsAt
 */
export function evaluateFastTrackEligibilityR4(input: FastTrackEvaluationInput): FastTrackEvaluationResult {
  if (!input.policy || !Array.isArray(input.policy.rules)) {
    return { eligible: false, reason: 'policy_rule_missing', canStart: false };
  }
  if (input.expectedRevisionId && input.policy.revisionId !== input.expectedRevisionId) {
    return { eligible: false, reason: 'policy_mismatch', canStart: false };
  }

  const rule = input.policy.rules.find((r) => r.code === input.code);
  if (!rule) {
    return { eligible: false, reason: 'policy_rule_missing', canStart: false };
  }
  if (rule.mode !== 'CONDITIONAL') {
    return { eligible: false, reason: `mode_${rule.mode.toLowerCase()}`, canStart: false };
  }

  // Resolve performedAt from signed BEFORE photos when provided (max capturedAt, never upload time)
  let resolvedPerformedAt: string | null = input.performedAt ?? null;
  if (input.beforePhotos !== undefined) {
    const photoCheck = validateCrewPhotoSet(input.beforePhotos, { requireGps: true });
    if (!photoCheck.ok) {
      return { eligible: false, reason: photoCheck.code ?? 'photo_set_incomplete', canStart: false };
    }
    for (const photo of input.beforePhotos) {
      const capTs = photo.capture?.capturedAt ?? photo.capturedAt;
      if (parseStrictTimestampMs(capTs) === null) {
        return { eligible: false, reason: 'performed_at_invalid', canStart: false };
      }
    }
    resolvedPerformedAt = computeSignedMaxCapturedAt(input.beforePhotos);
  }

  const effectiveMs = parseStrictTimestampMs(input.policy.effectiveAt);
  if (effectiveMs === null) {
    return { eligible: false, reason: 'policy_effective_at_invalid', canStart: false };
  }

  const performedMs = parseStrictTimestampMs(resolvedPerformedAt);
  if (performedMs === null) {
    return { eligible: false, reason: 'performed_at_invalid', canStart: false };
  }

  let resolvedWindowStartBefore = input.windowStartBefore ?? null;
  if (resolvedWindowStartBefore == null && input.fastTrackWindows && input.sectionId) {
    resolvedWindowStartBefore =
      input.fastTrackWindows.find((w) => w.sectionId === input.sectionId)?.startBefore ?? null;
  }
  const startLimitMs = parseStrictTimestampMs(resolvedWindowStartBefore);
  if (startLimitMs === null) {
    return { eligible: false, reason: 'fast_track_window_invalid', canStart: false };
  }

  // effectiveAt <= performedAt
  if (performedMs < effectiveMs) {
    return { eligible: false, reason: 'policy_not_yet_effective', performedAt: resolvedPerformedAt, canStart: false };
  }

  // performedAt < startBefore
  if (performedMs >= startLimitMs) {
    return { eligible: false, reason: 'fast_track_window_expired', performedAt: resolvedPerformedAt, canStart: false };
  }

  // Optional policy.validUntil: if non-null, performedAt < policy.validUntil
  if (input.policy.validUntil !== null && input.policy.validUntil !== undefined) {
    const validUntilMs = parseStrictTimestampMs(input.policy.validUntil);
    if (validUntilMs === null) {
      return { eligible: false, reason: 'policy_valid_until_invalid', performedAt: resolvedPerformedAt, canStart: false };
    }
    if (performedMs >= validUntilMs) {
      return { eligible: false, reason: 'policy_expired', performedAt: resolvedPerformedAt, canStart: false };
    }
  }

  // Optional warrantyEndsAt: if non-null, performedAt < warrantyEndsAt
  if (input.warrantyEndsAt !== null && input.warrantyEndsAt !== undefined) {
    const warrantyMs = parseStrictTimestampMs(input.warrantyEndsAt);
    if (warrantyMs === null) {
      return { eligible: false, reason: 'warranty_invalid', performedAt: resolvedPerformedAt, canStart: false };
    }
    if (performedMs >= warrantyMs) {
      return { eligible: false, reason: 'warranty_expired', performedAt: resolvedPerformedAt, canStart: false };
    }
  }

  const checklist = input.measurements.checklist ?? {};
  for (const checkId of rule.checkIds ?? []) {
    if (checklist[checkId] !== true) {
      return { eligible: false, reason: `checklist_failed:${checkId}`, performedAt: resolvedPerformedAt, canStart: false };
    }
  }

  if (input.code === 'POTHOLE') {
    const { lengthMm, widthMm, depthMm } = input.measurements;
    if (
      typeof lengthMm !== 'number' ||
      typeof widthMm !== 'number' ||
      typeof depthMm !== 'number'
    ) {
      return { eligible: false, reason: 'pothole_dimensions_required', performedAt: resolvedPerformedAt, canStart: false };
    }
    const volumeM3 = calculatePotholeVolumeM3(lengthMm, widthMm, depthMm);
    if (rule.maxLengthMm != null && lengthMm > rule.maxLengthMm) {
      return { eligible: false, reason: 'max_length_exceeded', volumeM3, performedAt: resolvedPerformedAt, canStart: false };
    }
    if (rule.maxWidthMm != null && widthMm > rule.maxWidthMm) {
      return { eligible: false, reason: 'max_width_exceeded', volumeM3, performedAt: resolvedPerformedAt, canStart: false };
    }
    if (rule.maxDepthMm != null && depthMm > rule.maxDepthMm) {
      return { eligible: false, reason: 'max_depth_exceeded', volumeM3, performedAt: resolvedPerformedAt, canStart: false };
    }
    if (rule.maxVolumeM3 != null) {
      const actualVol = parseScaledDecimal(volumeM3, 9);
      const maxVol = parseScaledDecimal(rule.maxVolumeM3, 9);
      if (actualVol == null || maxVol == null || actualVol > maxVol) {
        return { eligible: false, reason: 'max_volume_exceeded', volumeM3, performedAt: resolvedPerformedAt, canStart: false };
      }
    }
    return {
      eligible: true,
      reason: null,
      volumeM3,
      methodRef: rule.methodRef ?? null,
      performedAt: resolvedPerformedAt,
      canStart: input.beforePhotos !== undefined,
    };
  }

  if (rule.maxOpeningMmExclusive != null) {
    const rawOpening = input.measurements.maxOpeningMm;
    if (!rawOpening) {
      return { eligible: false, reason: 'opening_mm_required', performedAt: resolvedPerformedAt, canStart: false };
    }
    const actualOpening = parseScaledDecimal(rawOpening, 4);
    const maxExclusive = parseScaledDecimal(rule.maxOpeningMmExclusive, 4);
    if (actualOpening == null || maxExclusive == null || actualOpening >= maxExclusive) {
      return { eligible: false, reason: 'max_opening_exceeded', performedAt: resolvedPerformedAt, canStart: false };
    }
  }

  return {
    eligible: true,
    reason: null,
    methodRef: rule.methodRef ?? null,
    performedAt: resolvedPerformedAt,
    canStart: input.beforePhotos !== undefined,
  };
}

/**
 * Preview-only Fast Track evaluation during measurement.
 * Never grants start permission (`canStart: false`); actual start requires signed BEFORE photos with GPS.
 */
export function previewFastTrackEligibilityR4(
  input: Omit<FastTrackEvaluationInput, 'beforePhotos' | 'performedAt'> & { previewAt?: string | null },
): FastTrackEvaluationResult {
  const res = evaluateFastTrackEligibilityR4({
    ...input,
    performedAt: input.previewAt ?? new Date().toISOString(),
  });
  return { ...res, canStart: false };
}

/**
 * Validates every M07 result entry before sending to server.
 */
export function validateM07ResultEntry(entry: M07ResultEntry): void {
  if (!entry.clientResultId?.trim()) {
    throw new Error('validation_error:clientResultId_required');
  }

  if (entry.kind === 'VERIFICATION') {
    const hasOutcome = typeof entry.outcome === 'string' && entry.outcome.trim().length > 0;
    const hasRound = typeof entry.round === 'number' && Number.isSafeInteger(entry.round) && entry.round >= 1;
    if ((hasOutcome && hasRound) || (!hasOutcome && !hasRound)) {
      throw new Error('verification_mode_conflict');
    }
    if (!entry.verificationTargetId?.trim()) {
      throw new Error('validation_error:verificationTargetId_required');
    }
    const beforeCheck = validateCrewPhotoSet(entry.before ?? [], { requireGps: true });
    if (!beforeCheck.ok) {
      throw new Error(beforeCheck.code ?? 'photo_set_incomplete');
    }
    return;
  }

  if (entry.kind === 'NORMAL') {
    if (typeof entry.round !== 'number' || !Number.isSafeInteger(entry.round) || entry.round < 1) {
      throw new Error('validation_error:normal_round_required');
    }
    if (!entry.defectId?.trim()) {
      throw new Error('validation_error:normal_defectId_required');
    }
    const beforeCheck = validateCrewPhotoSet(entry.before ?? [], { requireGps: true });
    if (!beforeCheck.ok) throw new Error(beforeCheck.code ?? 'photo_set_incomplete');
    const afterCheck = validateCrewPhotoSet(entry.after ?? [], { requireGps: true });
    if (!afterCheck.ok) throw new Error(afterCheck.code ?? 'photo_set_incomplete');
    return;
  }

  if (entry.kind === 'FAST_TRACK') {
    const beforeCheck = validateCrewPhotoSet(entry.before ?? [], { requireGps: true });
    if (!beforeCheck.ok) throw new Error(beforeCheck.code ?? 'photo_set_incomplete');
    const afterCheck = validateCrewPhotoSet(entry.after ?? [], { forbidGps: true });
    if (!afterCheck.ok) throw new Error(afterCheck.code ?? 'photo_set_incomplete');
    if (entry.code === 'POTHOLE' && entry.measurements) {
      const { lengthMm, widthMm, depthMm, volumeM3 } = entry.measurements;
      if (typeof lengthMm === 'number' && typeof widthMm === 'number' && typeof depthMm === 'number') {
        const expected = calculatePotholeVolumeM3(lengthMm, widthMm, depthMm);
        if (volumeM3 !== expected) {
          throw new Error('validation_error:volumeM3_mismatch');
        }
      }
    }
    return;
  }

  if (entry.kind === 'OBSERVATION') {
    const beforeCheck = validateCrewPhotoSet(entry.before ?? [], { requireGps: true });
    if (!beforeCheck.ok) throw new Error(beforeCheck.code ?? 'photo_set_incomplete');
  }
}

/**
 * Extracts exact `requiredResultIds` from M08 progress after verifying both pending arrays are empty.
 */
export function extractRequiredNormalResultIds(progress: M08ProgressResponse): string[] {
  if (progress.pendingDefectIds.length > 0 || progress.pendingVerificationTargetIds.length > 0) {
    throw new Error('package_incomplete');
  }
  return [...progress.requiredResultIds];
}

/**
 * Splits RETRY entries into a new batch with a fresh `batchId` while keeping each entry's `clientResultId`.
 */
export function buildRetryBatchFromReceipts(
  originalBatch: M07ResultBatchRequest,
  receipts: readonly M07Receipt[],
  newBatchId = uuidv4(),
): M07ResultBatchRequest {
  const retryIds = new Set(
    receipts.filter((r) => r.status === 'RETRY').map((r) => r.clientResultId),
  );
  return {
    ...originalBatch,
    batchId: newBatchId,
    entries: originalBatch.entries.filter((e) => retryIds.has(e.clientResultId)),
  };
}

export function classifyCrewR4Error(error: unknown): CrewR4ClassifiedError {
  const axErr = error as AxiosError | undefined;
  const status = axErr?.response?.status;
  const parsed = parseProblemDetails(axErr?.response?.data);
  const code =
    parsed.code ??
    (status === 503
      ? 'service_unavailable'
      : status === 412
        ? 'concurrency_conflict'
        : status === 428
          ? 'precondition_required'
          : (error as Error | undefined)?.message || 'crew_r4_request_failed');

  if (status === 503 || code === 'service_unavailable') {
    return {
      status: status ?? 503,
      code: 'service_unavailable',
      correlationId: parsed.correlationId,
      message: 'Dịch vụ nhiệm vụ tạm thời không khả dụng (503). Dữ liệu cục bộ vẫn được giữ nguyên, vui lòng thử lại.',
      retryable: true,
    };
  }
  if (code === 'assignment_revoked') {
    return {
      status: status ?? 409,
      code,
      correlationId: parsed.correlationId,
      message: 'Phân công đã bị thu hồi hoặc chuyển sang người khác. Nháp cục bộ vẫn được giữ lại.',
      retryable: false,
    };
  }
  if (code === 'replacement_accept_only') {
    return {
      status: status ?? 409,
      code,
      correlationId: parsed.correlationId,
      message: 'Người thay thế chỉ có quyền Nhận nhiệm vụ, không được Từ chối.',
      retryable: false,
    };
  }
  if (code === 'photo_set_incomplete') {
    return {
      status: status ?? 422,
      code,
      correlationId: parsed.correlationId,
      message: 'Bộ ảnh chưa đủ 3–5 ảnh hợp lệ khác nhau. Vui lòng chụp bổ sung trước khi chốt.',
      retryable: false,
    };
  }
  if (code === 'photo_set_locked') {
    return {
      status: status ?? 409,
      code,
      correlationId: parsed.correlationId,
      message: 'Bộ ảnh đã chốt chỉ được đọc, không thể thêm hoặc thay đổi ảnh.',
      retryable: false,
    };
  }
  if (code === 'normal_photo_outside') {
    return {
      status: status ?? 422,
      code,
      correlationId: parsed.correlationId,
      message: 'Ảnh sau sửa chữa vượt quá 120 m so với vị trí lỗi. Bản nháp được giữ lại nhưng khóa nộp.',
      retryable: false,
    };
  }
  if (code === 'policy_mismatch') {
    return {
      status: status ?? 409,
      code,
      correlationId: parsed.correlationId,
      message: 'Phiên bản chính sách không khớp gói đã ghim. Vui lòng tải lại gói nhiệm vụ.',
      retryable: false,
    };
  }
  if (status === 412 || code === 'concurrency_conflict') {
    return {
      status: status ?? 412,
      code: 'concurrency_conflict',
      correlationId: parsed.correlationId,
      message: 'Dữ liệu nhiệm vụ đã thay đổi trên máy chủ. Vui lòng tải lại trước khi tiếp tục.',
      retryable: true,
    };
  }
  if (code === 'crew_r4_accept_online_only') {
    return {
      status,
      code,
      correlationId: parsed.correlationId,
      message: 'Cần có kết nối mạng để nhận nhiệm vụ. Ứng dụng không xếp hàng lệnh nhận ngoại tuyến.',
      retryable: true,
    };
  }
  if (
    code === 'offline_device_invalid_or_revoked' ||
    code === 'offline_device_revocation_requires_online_check'
  ) {
    return {
      status: status ?? 403,
      code,
      correlationId: parsed.correlationId,
      message: 'Thiết bị đã bị thu hồi hoặc không còn hiệu lực cho dự án này. Liên hệ quản lý để cấp lại đăng ký thiết bị trước khi nhận nhiệm vụ.',
      retryable: false,
    };
  }
  if (
    code === 'BLOCKED_NATIVE' ||
    code === 'KEY_LOSS_RECOVERY_REQUIRED' ||
    code === 'offline_device_key_mismatch' ||
    code === 'offline_device_mismatch'
  ) {
    return {
      status,
      code,
      correlationId: parsed.correlationId,
      message: 'Thiết bị chưa hoàn tất đăng ký khóa bảo mật hoặc không khớp danh tính đã đăng ký. Kiểm tra cài đặt thiết bị và thử lại.',
      retryable: false,
    };
  }
  if (
    code === 'offline_existing_intent_reconciliation_required' ||
    code === 'offline_registration_reconciliation_required' ||
    code === 'offline_session_recovery_required'
  ) {
    return {
      status,
      code,
      correlationId: parsed.correlationId,
      message: 'Cần kết nối mạng để đối soát bản đăng ký thiết bị trên máy chủ trước khi nhận nhiệm vụ.',
      retryable: true,
    };
  }
  if (status === 401 || code === 'offline_session_changed' || code === 'crew_session_invalid') {
    return {
      status: status ?? 401,
      code,
      correlationId: parsed.correlationId,
      message: 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại bằng tài khoản Đội sửa chữa.',
      retryable: false,
    };
  }
  if (status === 403) {
    return {
      status: 403,
      code,
      correlationId: parsed.correlationId,
      message: 'Tài khoản không có quyền thực hiện thao tác này hoặc thiết bị không thuộc vai trò Đội sửa chữa.',
      retryable: false,
    };
  }
  if (status === 428 || code === 'precondition_required') {
    return {
      status: status ?? 428,
      code: 'precondition_required',
      correlationId: parsed.correlationId,
      message: 'Thiếu mã phiên bản (If-Match). Vui lòng tải lại nhiệm vụ.',
      retryable: false,
    };
  }
  return {
    status,
    code,
    correlationId: parsed.correlationId,
    message: parsed.detail ?? parsed.title ?? 'Không thể hoàn tất thao tác nhiệm vụ. Vui lòng thử lại.',
    retryable: status === undefined || status === 408 || status === 429 || status >= 500,
  };
}

// ===========================================================================
// HTTP OPERATIONS (M01..M10, M31)
// ===========================================================================

/** M01: GET /api/v1/me/crew-tasks — fails closed on 503 (never returns empty fallback). */
export async function listMyCrewTasksR4(params: { cursor?: string; limit?: number } = {}): Promise<M01CrewTaskListResponse> {
  const response = await apiClient.get<M01CrewTaskListResponse>('/me/crew-tasks', { params });
  return response.data;
}

/** M02: GET /api/v1/projects/{projectId}/crew-tasks/{taskId} */
export async function getCrewTaskDetailR4(
  projectId: string,
  taskId: string,
): Promise<CrewR4EtagResult<CrewR4TaskDetail>> {
  const response = await apiClient.get<CrewR4TaskDetail>(`/projects/${projectId}/crew-tasks/${taskId}`);
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M03: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/accept (online-only) */
export async function acceptCrewTaskR4(
  projectId: string,
  taskId: string,
  request: M03AcceptRequest,
  ifMatch: string | null | undefined,
  idempotencyKey = uuidv4(),
  options: { isOnline?: boolean } = {},
): Promise<CrewR4EtagResult<CrewR4TaskSummary>> {
  if (options.isOnline === false) {
    throw new Error('crew_r4_accept_online_only');
  }
  if (!request.assignmentId?.trim() || !request.deviceId?.trim()) {
    throw new Error('validation_error:assignmentId_and_deviceId_required');
  }
  const strongEtag = requireStrongEtag(ifMatch);
  const response = await apiClient.post<CrewR4TaskSummary>(
    `/projects/${projectId}/crew-tasks/${taskId}/accept`,
    { assignmentId: request.assignmentId, deviceId: request.deviceId },
    { headers: { 'If-Match': strongEtag, 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M04: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/decline (A-only before accept) */
export async function declineCrewTaskR4(
  projectId: string,
  taskId: string,
  request: M04DeclineRequest,
  ifMatch: string | null | undefined,
  idempotencyKey = uuidv4(),
): Promise<CrewR4EtagResult<M04DeclineResponse>> {
  if (Array.isArray(request.actions) && !request.actions.includes('DECLINE')) {
    throw new Error('replacement_accept_only');
  }
  if (!request.assignmentId?.trim() || !request.reason?.trim()) {
    throw new Error('validation_error:assignmentId_and_reason_required');
  }
  const strongEtag = requireStrongEtag(ifMatch);
  const response = await apiClient.post<M04DeclineResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/decline`,
    { assignmentId: request.assignmentId, reason: request.reason.trim() },
    { headers: { 'If-Match': strongEtag, 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M05: GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/bundle?assignmentId=... */
export async function getCrewTaskBundleR4(
  projectId: string,
  taskId: string,
  assignmentId: string,
): Promise<CrewR4EtagResult<M05CrewTaskBundleResponse>> {
  if (!assignmentId?.trim()) {
    throw new Error('validation_error:assignmentId_required');
  }
  const response = await apiClient.get<M05CrewTaskBundleResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/bundle`,
    { params: { assignmentId } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.task?.version),
  };
}

/** M06: GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/evidence/{fileId} */
export async function getCrewTaskEvidenceRefR4(
  projectId: string,
  taskId: string,
  fileId: string,
): Promise<M06EvidenceDownloadResponse> {
  const response = await apiClient.get<M06EvidenceDownloadResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/evidence/${fileId}`,
  );
  return response.data;
}

/** M07: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/result-batches */
export async function submitCrewTaskResultBatchR4(
  projectId: string,
  taskId: string,
  request: M07ResultBatchRequest,
  idempotencyKey = uuidv4(),
): Promise<CrewR4EtagResult<M07ResultBatchResponse>> {
  if (!Array.isArray(request.entries) || request.entries.length === 0) {
    throw new Error('validation_error:entries_required');
  }
  for (const entry of request.entries) {
    validateM07ResultEntry(entry);
  }
  const response = await apiClient.post<M07ResultBatchResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/result-batches`,
    request,
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers),
  };
}

/** M08: GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/progress */
export async function getCrewTaskProgressR4(
  projectId: string,
  taskId: string,
  params: { assignmentId?: string; round?: number; batchId?: string } = {},
): Promise<CrewR4EtagResult<M08ProgressResponse>> {
  const response = await apiClient.get<M08ProgressResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/progress`,
    { params },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M09: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/complete (SURVEY/MEASURE/FIELD only) */
export async function completeCrewTaskR4(
  projectId: string,
  taskId: string,
  request: M09CompleteRequest,
  ifMatch: string | null | undefined,
  idempotencyKey = uuidv4(),
): Promise<CrewR4EtagResult<M09CompleteResponse>> {
  if (request.zeroFindings && request.resultIds.length > 0) {
    throw new Error('validation_error:zero_findings_must_have_empty_resultIds');
  }
  const strongEtag = requireStrongEtag(ifMatch);
  const response = await apiClient.post<M09CompleteResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/complete`,
    request,
    { headers: { 'If-Match': strongEtag, 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M10: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/submit-normal */
export async function submitNormalCrewTaskR4(
  projectId: string,
  taskId: string,
  request: M10SubmitNormalRequest,
  ifMatch: string | null | undefined,
  idempotencyKey = uuidv4(),
  progressSnapshot?: M08ProgressResponse,
): Promise<CrewR4EtagResult<M10SubmitNormalResponse>> {
  if (progressSnapshot) {
    const required = extractRequiredNormalResultIds(progressSnapshot);
    const reqSet = new Set(required);
    const sentSet = new Set(request.resultIds);
    const exactMatch =
      reqSet.size === sentSet.size &&
      request.resultIds.length === required.length &&
      required.every((id) => sentSet.has(id));
    if (!exactMatch) {
      throw new Error('normal_required_results_mismatch');
    }
  }
  const strongEtag = requireStrongEtag(ifMatch);
  const response = await apiClient.post<M10SubmitNormalResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/submit-normal`,
    request,
    { headers: { 'If-Match': strongEtag, 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M31: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/capture-admissions */
export async function createCrewCaptureAdmissionR4(
  projectId: string,
  taskId: string,
  request: M31CaptureAdmissionRequest,
  idempotencyKey = uuidv4(),
): Promise<CrewR4EtagResult<M31CaptureAdmissionResponse>> {
  const response = await apiClient.post<M31CaptureAdmissionResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/capture-admissions`,
    request,
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers),
  };
}

/** M30: POST /api/v1/offline/uploads — creates/verifies upload for an admitted signed capture. */
export async function createOfflinePhotoUploadSessionR4(
  request: M30OfflineUploadRequest,
  idempotencyKey = uuidv4(),
): Promise<CrewR4EtagResult<M30OfflineUploadResponse>> {
  if (!request.admissionId?.trim() || !request.captureOriginId?.trim()) {
    throw new Error('validation_error:admissionId_and_captureOriginId_required');
  }
  const response = await apiClient.post<M30OfflineUploadResponse>(
    '/offline/uploads',
    request,
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers),
  };
}
