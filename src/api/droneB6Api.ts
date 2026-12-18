/**
 * droneB6Api.ts — Adapter Drone Operator B6 (M15, M16, M17, M18, M19, M32 & M25–M29 B6 targetId).
 *
 * Trạng thái tích hợp: MOCK_ONLY_B6 (docs/roadguard/r4/MOBILE/API-INDEX.md).
 * - Giữ nguyên `operationId` (M15–M19, M32, M25) và chuẩn ETag / Idempotency-Key.
 * - M19 chỉ đọc đúng 4 trường `{ missionId, legs, missingIntervals, complete }`;
 *   tuyệt đối không kỳ vọng hay đọc các trường chỉ dành cho PM W33 (`aiState`, `roadCoveredM`,
 *   `roadWidthCoveredM`, `pendingStripReviews`).
 * - M25 cho B6 dùng `targetId = M16.uploadTargetId`.
 */

import axios, { type AxiosResponse } from 'axios';
import { apiClient } from './client';
import { parseProblemDetails } from './problemDetails';
import {
  formatStrongIfMatch,
  extractEtagFromResponse,
  getOperatorUploadPartUrlsReal,
  completeOperatorUploadReal,
  getOperatorUploadSessionReal,
  getOperatorFileMetadataReal,
  type UploadSessionResponseDto,
} from './droneApi';
import { putDroneStorageBytes } from './droneStorageTransfer';
import { uuidv4 } from '../utils/uuid';
import { isDroneB6MissionEtag } from './droneB6Etag';
import { normalizeDroneSupplementAction } from './droneB6LegUpload';
import type { DroneLegRange, DroneMissingInterval, Wgs84Coord } from './droneB6Geometry';

export const DRONE_B6_INTEGRATION_STATUS = 'MOCK_ONLY_B6' as const;

export function droneB6MissionKey(projectId: string, missionId: string): string {
  return `${projectId.trim().toLowerCase()}:${missionId.trim().toLowerCase()}`;
}

// =============================================================================
// DTOs (strictly matching docs/roadguard/r4/MOBILE/openapi.yaml)
// =============================================================================

interface DroneMissionReadFields {
  droneId?: string | null;
  droneName?: string | null;
  assignedAt?: string | null;
  dueAt?: string | null;
  acceptedAt?: string | null;
  firstSubmittedAt?: string | null;
  isLate?: boolean | null;
}

function missionReadFields(raw: DroneMissionReadFields): Required<DroneMissionReadFields> {
  return {
    droneId: typeof raw.droneId === 'string' ? raw.droneId : null,
    droneName: typeof raw.droneName === 'string' ? raw.droneName : null,
    assignedAt: typeof raw.assignedAt === 'string' ? raw.assignedAt : null,
    dueAt: typeof raw.dueAt === 'string' ? raw.dueAt : null,
    acceptedAt: typeof raw.acceptedAt === 'string' ? raw.acceptedAt : null,
    firstSubmittedAt: typeof raw.firstSubmittedAt === 'string' ? raw.firstSubmittedAt : null,
    isLate: typeof raw.isLate === 'boolean' ? raw.isLate : null,
  };
}

/** Read fresh server status after a deadline. The local clock never decides whether a mission is late. */
export function nextDroneB6Deadline(missions: readonly DroneMissionReadFields[], now = Date.now()): number {
  return missions.reduce((next, mission) => {
    const due = mission.dueAt ? Date.parse(mission.dueAt) : NaN;
    return mission.isLate === false && !mission.firstSubmittedAt && due >= now ? Math.min(next, due) : next;
  }, Infinity);
}

export function scheduleDroneB6Deadline(deadline: number, refresh: () => void): (() => void) | undefined {
  if (!Number.isFinite(deadline)) return;
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    const remaining = deadline - Date.now() + 1000;
    timer = setTimeout(remaining > 2147483647 ? schedule : refresh, Math.min(Math.max(0, remaining), 2147483647));
  };
  schedule();
  return () => clearTimeout(timer);
}

export interface DroneMissionSummaryM15 extends DroneMissionReadFields {
  missionId: string;
  missionCode?: string | null;
  projectId: string;
  routeId: string;
  routeName?: string | null;
  projectName?: string | null;
  planMode?: string | null;
  legs: DroneLegRange[];
  state: string;
  version: string;
}

export interface DroneMissionListResponseM15 {
  items: DroneMissionSummaryM15[];
  nextCursor: string | null;
}

export interface DroneRouteSectionM16 {
  sectionId: string;
  fromM: number;
  toM: number;
  widthM: number;
  warrantyEndsAt: string;
  roadSectionVersionId?: string;
}

export interface DroneRouteSnapshotM16 {
  routeId: string;
  geometryVersion: string;
  centerline: Wgs84Coord[];
  sections: DroneRouteSectionM16[];
  warrantyEndsAt: string;
}

export interface DroneMissionClipSummaryM16 {
  legId: string;
  clipId: string;
  state: string;
  reason?: string | null;
  videoFileId?: string | null;
}

export type DroneSupplementAction =
  | 'FIRST_UPLOAD'
  | 'REPLACE_VIDEO'
  | 'PARTIAL_REFILM';

export interface DroneMissionSupplementM16 {
  legId: string;
  action: DroneSupplementAction;
  reason: string;
  replacesClipId: string | null;
}

export interface DroneMissionDetailM16 extends DroneMissionReadFields {
  missionId: string;
  missionCode?: string | null;
  routeId: string;
  routeName?: string | null;
  planMode?: string | null;
  legs: DroneLegRange[];
  state: string;
  version: string;
  route: DroneRouteSnapshotM16;
  missingLegIds: string[];
  clips: DroneMissionClipSummaryM16[];
  uploadTargetId: string;
  supplements: DroneMissionSupplementM16[];
}

export interface DroneMissionDetailWithEtag {
  data: DroneMissionDetailM16;
  etag: string;
}

/** Prefer the file-bearing M16 row when an old clip is still listed during replacement. */
export function getDroneB6LegClip(mission: DroneMissionDetailM16, legId: string) {
  const clips = mission.clips.filter(clip => clip.legId === legId && clip.clipId);
  return clips.find(clip => clip.videoFileId) ?? clips[0];
}

export function getDroneB6ClipCounts(mission: DroneMissionDetailM16, coverage: DroneMissionCoverageM19 | null) {
  let submitted = 0;
  let checked = 0;
  for (const leg of mission.legs) {
    const clip = getDroneB6LegClip(mission, leg.legId);
    if (!clip) continue;
    submitted++;
    const matchingCheck = coverage?.missionId === mission.missionId
      ? coverage.legs.find(result => result.legId === leg.legId && result.clipId === clip.clipId)
      : undefined;
    const state = matchingCheck?.state ?? clip.state;
    if (['PASSED', 'VERIFIED', 'ACCEPTED'].includes(state?.toUpperCase())) checked++;
  }
  return { submitted, checked };
}

export interface EligibleDroneM32 {
  droneId: string;
  displayName: string;
}

export interface EligibleDroneListResponseM32 {
  items: EligibleDroneM32[];
  nextCursor: string | null;
}

export interface DroneMissionResponseInputM17 {
  decision: 'ACCEPT' | 'DECLINE';
  droneId: string | null;
  reason: string | null;
  ifMatch: string;
  idempotencyKey: string;
}

export interface DroneMissionResponseDtoM17 extends DroneMissionReadFields {
  missionId: string;
  routeId: string;
  legs: DroneLegRange[];
  state: string;
  version: string;
}

export interface AttachLegClipInputM18 {
  videoFileId: string;
  telemetryFileId?: string | null;
  replacesClipId?: string | null;
  geometryVersion: string;
  ifMatch: string;
  idempotencyKey: string;
}

export interface AttachLegClipResponseDtoM18 {
  clipId: string;
  legId: string;
  state: string;
  version: string;
}

export interface AttachLegClipResultM18 {
  data: AttachLegClipResponseDtoM18;
  etag: string;
  status: number;
  acceptedPendingCheck: boolean;
}

export interface DroneCoverageLegM19 {
  legId: string;
  clipId: string;
  state: string;
  reason: string | null;
}

/**
 * Strict M19 contract — strictly ONLY these 4 fields.
 * PM W33 fields (`aiState`, `roadCoveredM`, `roadWidthCoveredM`, `pendingStripReviews`) are forbidden here.
 */
export interface DroneMissionCoverageM19 {
  missionId: string;
  legs: DroneCoverageLegM19[];
  missingIntervals: DroneMissingInterval[];
  complete: boolean;
}

export interface B6UploadSessionInputM25 {
  purpose: 'SURVEY_VIDEO';
  projectId: string;
  uploadTargetId: string;
  fileName: string;
  mediaType: string;
  sizeBytes: number;
  checksumSha256: string;
}

// =============================================================================
// API CALLS
// =============================================================================

/**
 * M15: GET /api/v1/me/drone-missions
 * Keeps `projectId` + `missionId` pair for every mission row.
 */
export async function listDroneMissionsM15(
  cursor?: string | null,
  limit = 50,
  search?: string | null,
): Promise<DroneMissionListResponseM15> {
  const params: Record<string, string | number> = { limit };
  if (cursor) params.cursor = cursor;
  const trimmedSearch = typeof search === 'string' ? search.trim() : '';
  if (trimmedSearch) params.search = trimmedSearch;
  const res = await apiClient.get<DroneMissionListResponseM15>('/me/drone-missions', { params });
  const items = Array.isArray(res.data?.items)
    ? res.data.items.map((item) => ({
        missionId: item.missionId,
        missionCode: typeof item.missionCode === 'string' && item.missionCode.trim() ? item.missionCode.trim() : null,
        projectId: item.projectId,
        routeId: item.routeId,
        routeName: typeof item.routeName === 'string' ? item.routeName : null,
        projectName: typeof item.projectName === 'string' ? item.projectName : null,
        planMode: typeof item.planMode === 'string' ? item.planMode : null,
        ...missionReadFields(item),
        legs: Array.isArray(item.legs) ? item.legs : [],
        state: item.state,
        version: item.version,
      }))
    : [];
  return {
    items,
    nextCursor: res.data?.nextCursor ?? null,
  };
}

/**
 * M16: GET /api/v1/projects/{projectId}/drone-missions/{missionId}
 * Reads ETag, uploadTargetId, geometryVersion, route.centerline, route.sections, legs, clips, supplements.
 */
export async function getDroneMissionDetailM16(
  projectId: string,
  missionId: string,
  signal?: AbortSignal,
): Promise<DroneMissionDetailWithEtag> {
  const res = await apiClient.get<Omit<DroneMissionDetailM16, 'supplements'> & {
    supplements: (Omit<DroneMissionSupplementM16, 'action'> & { action: DroneSupplementAction | 'REPLACE_TELEMETRY' })[];
  }>(
    `/projects/${encodeURIComponent(projectId)}/drone-missions/${encodeURIComponent(missionId)}`,
    signal ? { signal } : undefined,
  );
  const raw = res.data;
  const data: DroneMissionDetailM16 = {
    missionId: raw.missionId,
    missionCode: typeof raw.missionCode === 'string' && raw.missionCode.trim() ? raw.missionCode.trim() : null,
    routeId: raw.routeId,
    routeName: typeof raw.routeName === 'string' ? raw.routeName : null,
    planMode: typeof raw.planMode === 'string' ? raw.planMode : null,
    ...missionReadFields(raw),
    legs: Array.isArray(raw.legs) ? raw.legs : [],
    state: raw.state,
    version: raw.version,
    route: raw.route,
    missingLegIds: Array.isArray(raw.missingLegIds) ? raw.missingLegIds : [],
    clips: Array.isArray(raw.clips) ? raw.clips : [],
    uploadTargetId: raw.uploadTargetId,
    supplements: Array.isArray(raw.supplements) ? raw.supplements.map((supplement) => ({
      ...supplement,
      action: normalizeDroneSupplementAction(supplement.action),
    })) : [],
  };
  const etag = extractEtagFromResponse(res as AxiosResponse, true);
  return { data, etag: isDroneB6MissionEtag(etag) ? etag : '' };
}

/**
 * M32: GET /api/v1/projects/{projectId}/drone-missions/{missionId}/eligible-drones
 * Dynamic eligible drone list; never exposes any accessPoint field.
 */
export async function listEligibleDronesM32(
  projectId: string,
  missionId: string,
  cursor?: string | null,
  limit = 25,
): Promise<EligibleDroneListResponseM32> {
  const params: Record<string, string | number> = { limit };
  if (cursor) params.cursor = cursor;
  const res = await apiClient.get<EligibleDroneListResponseM32>(
    `/projects/${encodeURIComponent(projectId)}/drone-missions/${encodeURIComponent(missionId)}/eligible-drones`,
    { params },
  );
  const items: EligibleDroneM32[] = Array.isArray(res.data?.items)
    ? res.data.items.map((d) => ({
        droneId: d.droneId,
        displayName: d.displayName,
      }))
    : [];
  return {
    items,
    nextCursor: res.data?.nextCursor ?? null,
  };
}

/**
 * M17: POST /api/v1/projects/{projectId}/drone-missions/{missionId}/response
 * Accept once for the whole mission with `droneId`, or `DECLINE` with `droneId: null` + reason.
 */
export async function respondToDroneMissionM17(
  projectId: string,
  missionId: string,
  input: DroneMissionResponseInputM17,
): Promise<{ data: DroneMissionResponseDtoM17; etag: string }> {
  if (!isDroneB6MissionEtag(input.ifMatch)) throw new Error('b6_etag_required');
  if (input.decision === 'ACCEPT' && (!input.droneId || !input.droneId.trim())) {
    throw new Error('drone_id_required_for_accept');
  }
  if (input.decision === 'DECLINE') {
    if (input.droneId !== null) {
      throw new Error('drone_id_must_be_null_for_decline');
    }
    if (!input.reason || !input.reason.trim()) {
      throw new Error('decline_reason_required');
    }
  }
  const body =
    input.decision === 'ACCEPT'
      ? { decision: 'ACCEPT' as const, droneId: input.droneId, reason: null }
      : { decision: 'DECLINE' as const, droneId: null, reason: input.reason!.trim() };

  const res = await apiClient.post<DroneMissionResponseDtoM17>(
    `/projects/${encodeURIComponent(projectId)}/drone-missions/${encodeURIComponent(missionId)}/response`,
    body,
    {
      headers: {
        'If-Match': formatStrongIfMatch(input.ifMatch),
        'Idempotency-Key': input.idempotencyKey,
      },
    },
  );
  return {
    data: { ...res.data, ...missionReadFields(res.data) },
    etag: extractEtagFromResponse(res as AxiosResponse),
  };
}

/**
 * M18: POST /api/v1/projects/{projectId}/drone-missions/{missionId}/legs/{legId}/clips
 * Attaches 1 active clip per `legId` with `geometryVersion` from M16, `If-Match`, `Idempotency-Key`.
 * HTTP 202 Accepted means the clip is still being checked (`acceptedPendingCheck = true`).
 */
export async function attachLegClipM18(
  projectId: string,
  missionId: string,
  legId: string,
  input: AttachLegClipInputM18,
): Promise<AttachLegClipResultM18> {
  if (!isDroneB6MissionEtag(input.ifMatch)) {
    throw new Error('b6_etag_required');
  }
  const body: Record<string, string> = {
    videoFileId: input.videoFileId,
    geometryVersion: input.geometryVersion,
  };
  if (input.telemetryFileId != null) throw new Error('b6_original_mp4_required');
  if (input.replacesClipId) {
    body.replacesClipId = input.replacesClipId;
  }

  const res = await apiClient.post<AttachLegClipResponseDtoM18>(
    `/projects/${encodeURIComponent(projectId)}/drone-missions/${encodeURIComponent(missionId)}/legs/${encodeURIComponent(legId)}/clips`,
    body,
    {
      headers: {
        'If-Match': formatStrongIfMatch(input.ifMatch),
        'Idempotency-Key': input.idempotencyKey,
      },
    },
  );
  const status = res.status ?? 202;
  return {
    data: res.data,
    etag: extractEtagFromResponse(res as AxiosResponse, true),
    status,
    acceptedPendingCheck: status === 202 || ['CHECKING', 'VALIDATING'].includes(res.data?.state),
  };
}

/**
 * M19: GET /api/v1/projects/{projectId}/drone-missions/{missionId}/coverage
 * Strictly projects ONLY `{ missionId, legs, missingIntervals, complete }`.
 */
export async function getDroneMissionCoverageM19(
  projectId: string,
  missionId: string,
  signal?: AbortSignal,
): Promise<DroneMissionCoverageM19> {
  const res = await apiClient.get<Record<string, unknown>>(
    `/projects/${encodeURIComponent(projectId)}/drone-missions/${encodeURIComponent(missionId)}/coverage`,
    signal ? { signal } : undefined,
  );
  const raw = res.data ?? {};
  const legs: DroneCoverageLegM19[] = Array.isArray(raw.legs)
    ? (raw.legs as Array<Record<string, unknown>>).map((l) => ({
        legId: String(l.legId ?? ''),
        clipId: String(l.clipId ?? ''),
        state: String(l.state ?? ''),
        reason: typeof l.reason === 'string' ? l.reason : null,
      }))
    : [];
  const missingIntervals: DroneMissingInterval[] = Array.isArray(raw.missingIntervals)
    ? (raw.missingIntervals as Array<Record<string, unknown>>).map((m) => ({
        stripId: String(m.stripId ?? ''),
        fromM: Number(m.fromM),
        toM: Number(m.toM),
      }))
    : [];

  return {
    missionId: String(raw.missionId ?? missionId),
    legs,
    missingIntervals,
    complete: raw.complete === true && raw.missionId === missionId &&
      Array.isArray(raw.missingIntervals) && missingIntervals.length === 0,
  };
}

/**
 * M25 (B6 target): POST /api/v1/uploads using `targetId = M16.uploadTargetId`.
 */
export async function createB6MissionUploadSessionM25(
  input: B6UploadSessionInputM25,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<UploadSessionResponseDto> {
  if (!input.uploadTargetId || !input.uploadTargetId.trim()) {
    throw new Error('b6_upload_target_id_required');
  }
  if (input.purpose !== 'SURVEY_VIDEO' || input.mediaType !== 'video/mp4' || !/\.mp4$/i.test(input.fileName)) {
    throw new Error('b6_original_mp4_required');
  }
  const res = await apiClient.post<UploadSessionResponseDto>(
    '/uploads',
    {
      purpose: input.purpose,
      projectId: input.projectId,
      targetId: input.uploadTargetId,
      fileName: input.fileName,
      mediaType: input.mediaType,
      sizeBytes: input.sizeBytes,
      checksumSha256: input.checksumSha256,
    },
    {
      signal,
      headers: { 'Idempotency-Key': idempotencyKey },
    },
  );
  return res.data;
}

/**
 * D-06c2 (missing interval e.g. 16-17 m): Find child sub-legs linked via `parentLegId`.
 */
export function findChildSubLegs(legs: DroneLegRange[], parentLegId: string): DroneLegRange[] {
  return legs.filter((leg) => leg.parentLegId === parentLegId);
}

/**
 * Classify write errors for D-06a (412 -> reload M16) and D-06b (timeout -> UNKNOWN_OUTCOME, reconcile M16/M19).
 */
export function classifyDroneB6WriteError(error: unknown): {
  kind: 'PRECONDITION_FAILED' | 'UNKNOWN_OUTCOME' | 'REJECTED';
  status?: number;
  code?: string;
  message: string;
} {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === undefined || status >= 500) {
      return {
        kind: 'UNKNOWN_OUTCOME',
        status,
        code: 'unknown_outcome',
        message: 'Mất phản hồi từ máy chủ. Vui lòng tải lại để đối soát trước khi thử lại.',
      };
    }
    if (status === 412) {
      return {
        kind: 'PRECONDITION_FAILED',
        status,
        code: 'concurrency_conflict',
        message: 'Phiên bản chuyến bay đã thay đổi. Vui lòng tải lại chi tiết chuyến bay.',
      };
    }
    const parsed = parseProblemDetails(error.response?.data);
    return {
      kind: 'REJECTED',
      status,
      code: parsed.code ?? undefined,
      message: parsed.detail ?? 'Yêu cầu chưa được máy chủ chấp nhận. Vui lòng kiểm tra lại.',
    };
  }
  return {
    kind: 'UNKNOWN_OUTCOME',
    code: 'unknown_outcome',
    message: 'Không xác định được kết quả gửi. Vui lòng tải lại để đối soát.',
  };
}

export interface B6UploadSource {
  sizeBytes: number;
  readRange: (start: number, end: number) => Promise<Uint8Array>;
}

export type B6FullUploadInput = {
  purpose: 'SURVEY_VIDEO';
  projectId: string;
  uploadTargetId: string;
  fileName: string;
  mediaType: string;
  checksumSha256: string;
  idempotencyKey: string;
} & ({ source: B6UploadSource; bytes?: never } | { source?: never; bytes: Uint8Array });

export interface B6FullUploadOptions {
  signal?: AbortSignal;
  assertCurrent?: () => void;
  progress?: B6UploadProgress;
  checkpoint?: (progress: B6UploadProgress) => Promise<void>;
  maxPartRetries?: number;
  concurrency?: 1 | 2;
  verificationDelaysMs?: readonly number[];
  onProgress?: (sample: B6UploadTiming) => void;
  onTiming?: (sample: B6UploadStepTiming) => void;
  sendStartedAt?: number;
  putPart?: (
    url: string,
    bytes: Uint8Array,
    mediaType: string,
    headers: Record<string, string>,
    signal?: AbortSignal,
  ) => Promise<string>;
}

export interface B6UploadProgress {
  session?: Pick<UploadSessionResponseDto, 'id' | 'fileId' | 'partSizeBytes' | 'version'>;
  parts: Array<{ partNumber: number; etag: string }>;
  completion?: { key: string; version: string; rejectedByPrecondition?: true };
  completed?: boolean;
}

export interface B6UploadTiming {
  phase: 'TRANSFER' | 'VERIFY';
  elapsedMs: number;
  acknowledgedParts: number;
  totalParts: number;
  acknowledgedBytes: number;
  newlyAcknowledgedBytes: number;
  resentBytes: number;
  sendingParts: readonly { partNumber: number; sizeBytes: number }[];
}

export interface B6UploadStepTiming {
  step: 'M25' | 'M26' | 'readRange' | 'PUT' | 'journal' | 'M27' | 'M28' | 'M29' | 'firstPut' | 'firstPartAck';
  elapsedMs: number;
  ok: boolean;
  partNumber?: number;
  resumed?: boolean;
}

const PART_URL_WINDOW = 4;

function canUsePartUrl(part: { url: string; expiresAt?: string } | undefined): part is { url: string; expiresAt: string } {
  return Boolean(part?.url && (!part.expiresAt || Date.parse(part.expiresAt) > Date.now()));
}

async function waitForB6Verification(delay: number, signal?: AbortSignal): Promise<void> {
  if (delay <= 0 || signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const wake = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', wake);
      resolve();
    };
    const timer = setTimeout(wake, delay);
    signal?.addEventListener('abort', wake, { once: true });
  });
}

/** Upload the original MP4, durably checkpoint each ACK, and verify metadata before M18. */
export async function uploadB6MissionFileM25ToM29(
  input: B6FullUploadInput,
  options: B6FullUploadOptions = {},
): Promise<{ uploadId: string; fileId: string; version: string }> {
  const progress = options.progress ?? { parts: [] };
  const now = () => globalThis.performance?.now() ?? Date.now();
  const timed = async <T>(step: B6UploadStepTiming['step'], operation: () => Promise<T>, partNumber?: number): Promise<T> => {
    if (!options.onTiming) return operation();
    const started = now();
    let ok = false;
    try {
      const result = await operation();
      ok = true;
      return result;
    } finally {
      options.onTiming({ step, partNumber, elapsedMs: now() - started, ok });
    }
  };
  const assertCurrent = () => {
    if (options.signal?.aborted) throw new Error('b6_upload_paused');
    options.assertCurrent?.();
  };
  const checkpoint = async (partNumber?: number) => {
    if (options.checkpoint) {
      const snapshot = { ...progress, parts: [...progress.parts] };
      await timed('journal', () => options.checkpoint!(snapshot), partNumber);
    }
    assertCurrent();
  };
  const sizeBytes = input.source?.sizeBytes ?? input.bytes!.byteLength;
  assertCurrent();
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) throw new Error('b6_file_size_invalid');
  const savedSession = progress.session;
  const milestones = new Set<'firstPut' | 'firstPartAck'>();
  const reportMilestone = (step: 'firstPut' | 'firstPartAck') => {
    if (!options.onTiming || options.sendStartedAt === undefined || milestones.has(step)) return;
    milestones.add(step);
    options.onTiming({ step, elapsedMs: now() - options.sendStartedAt, resumed: !!savedSession, ok: true });
  };
  const session = savedSession ?? await timed('M25', () => createB6MissionUploadSessionM25(
    {
      purpose: input.purpose,
      projectId: input.projectId,
      uploadTargetId: input.uploadTargetId,
      fileName: input.fileName,
      mediaType: input.mediaType,
      sizeBytes,
      checksumSha256: input.checksumSha256,
    },
    input.idempotencyKey,
    options.signal,
  ));
  assertCurrent();
  if (!session.id?.trim() || !session.fileId?.trim() || !session.version?.trim()) {
    throw new Error('b6_upload_session_invalid');
  }
  progress.session = session;

  const readSession = async () => {
    const current = await timed('M28', () => getOperatorUploadSessionReal(session.id, options.signal));
    assertCurrent();
    if (current.id !== session.id || current.fileId !== session.fileId || current.partSizeBytes !== session.partSizeBytes) {
      throw new Error('b6_file_metadata_session_mismatch');
    }
    if (['FAILED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(current.status)) {
      throw new Error('b6_upload_verification_' + current.status.toLowerCase());
    }
    return current;
  };

  const partSize = session.partSizeBytes;
  if (!Number.isSafeInteger(partSize) || partSize <= 0 || partSize > 64 * 1024 * 1024) {
    throw new Error('b6_upload_part_size_invalid');
  }
  const totalParts = Math.ceil(sizeBytes / partSize);
  if (totalParts > 10_000) throw new Error('b6_upload_part_count_invalid');
  await checkpoint();
  const maxRetries = options.maxPartRetries ?? 1;
  const acknowledged = new Set<number>();
  let acknowledgedBytes = 0;
  let newlyAcknowledgedBytes = 0;
  let resentBytes = 0;
  const sending = new Map<number, number>();
  const partBytes = (partNumber: number) => Math.min(partSize, sizeBytes - (partNumber - 1) * partSize);
  for (const { partNumber, etag } of progress.parts) {
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > totalParts ||
        !etag.trim() || acknowledged.has(partNumber)) throw new Error('b6_upload_ack_invalid');
    acknowledged.add(partNumber);
    acknowledgedBytes += partBytes(partNumber);
  }

  const report = (phase: B6UploadTiming['phase'], started: number) => {
    assertCurrent();
    options.onProgress?.({
      phase, elapsedMs: Date.now() - started, acknowledgedParts: acknowledged.size, totalParts,
      acknowledgedBytes, newlyAcknowledgedBytes, resentBytes,
      sendingParts: Array.from(sending, ([partNumber, sizeBytes]) => ({ partNumber, sizeBytes })),
    });
  };
  const transferStarted = Date.now();
  report('TRANSFER', transferStarted);
  const pending = Array.from({ length: totalParts }, (_, i) => i + 1).filter((n) => !acknowledged.has(n));
  if ((progress.completed || progress.completion) && pending.length > 0) throw new Error('b6_upload_ack_invalid');
  let receipt: UploadSessionResponseDto | undefined;
  if (savedSession && pending.length > 0) {
    const current = await readSession();
    if (current.status === 'VERIFYING' || current.status === 'VERIFIED') {
      receipt = current;
    } else if (current.status !== 'PENDING' && current.status !== 'UPLOADING') {
      throw new Error('b6_upload_verification_pending');
    }
  }

  const prepareUrls = async (partNumbers: number[]) => {
    for (let attempt = 0; ; attempt++) {
      assertCurrent();
      try {
        const response = await timed('M26', () => getOperatorUploadPartUrlsReal(session.id, partNumbers, uuidv4(), options.signal));
        assertCurrent();
        return response.parts;
      } catch (error) {
        assertCurrent();
        const problem = (error as { response?: { data?: { reason?: unknown; renewalAllowed?: unknown } } } | null)?.response?.data;
        const { code } = parseProblemDetails(problem);
        if (code === 'upload_session_not_uploadable' && problem?.reason === 'session_expired') {
          throw new Error('b6_upload_session_expired');
        }
        if (code !== 'upload_part_urls_expired' || problem?.renewalAllowed !== true) throw error;
        if (attempt > 0) throw new Error('b6_part_url_unavailable');
      }
    }
  };

  let checkpoints = Promise.resolve();
  const acknowledgePart = (partNumber: number, etag: string, byteLength: number) => {
    checkpoints = checkpoints.then(async () => {
      assertCurrent();
      progress.parts.push({ partNumber, etag });
      try {
        await checkpoint(partNumber);
      } catch (error) {
        progress.parts.pop();
        throw error;
      }
      acknowledged.add(partNumber);
      acknowledgedBytes += byteLength;
      newlyAcknowledgedBytes += byteLength;
      reportMilestone('firstPartAck');
      report('TRANSFER', transferStarted);
    });
    return checkpoints;
  };
  const uploadPart = async (partNumber: number, initialUrl: Awaited<ReturnType<typeof prepareUrls>>[number] | undefined) => {
    const start = (partNumber - 1) * partSize;
    const end = start + partBytes(partNumber);
    const source = input.source;
    const slice = source ? await timed('readRange', () => source.readRange(start, end), partNumber) : input.bytes!.subarray(start, end);
    assertCurrent();
    if (slice.byteLength !== end - start) throw new Error('b6_file_size_changed');

    let signed = initialUrl;
    for (let attempt = 0; ; attempt++) {
      assertCurrent();
      if (!canUsePartUrl(signed)) signed = (await prepareUrls([partNumber])).find((part) => part.partNumber === partNumber);
      if (!canUsePartUrl(signed)) throw new Error('b6_part_url_unavailable');
      const { url } = signed;
      let etag: string;
      try {
        if (attempt > 0) resentBytes += slice.byteLength;
        sending.set(partNumber, slice.byteLength);
        report('TRANSFER', transferStarted);
        const headers = { 'Content-Type': input.mediaType };
        assertCurrent();
        reportMilestone('firstPut');
        etag = await timed('PUT', () => options.putPart
          ? options.putPart(url, slice, input.mediaType, headers, options.signal)
          : putDroneStorageBytes(url, slice, input.mediaType, options.signal), partNumber);
        assertCurrent();
        if (!etag.trim()) throw new Error('b6_upload_ack_invalid');
      } catch (error) {
        const failure = error as { response?: { status?: number }; storageCode?: string } | null;
        const status = failure?.response?.status;
        const expiredUrl = failure?.storageCode === 'RequestExpired' || failure?.storageCode === 'ExpiredToken';
        if (attempt >= maxRetries || (status && status < 500 && !expiredUrl)) throw error;
        signed = undefined;
        continue;
      } finally {
        sending.delete(partNumber);
      }
      await acknowledgePart(partNumber, etag, slice.byteLength);
      return;
    }
  };

  for (let start = 0; !receipt && start < pending.length; start += PART_URL_WINDOW) {
    const batch = pending.slice(start, start + PART_URL_WINDOW);
    const urls = await prepareUrls(batch);
    let cursor = 0;
    let stopped = false;
    const lane = async () => {
      try {
        while (!stopped && cursor < batch.length) {
          assertCurrent();
          const partNumber = batch[cursor++];
          await uploadPart(partNumber, urls.find((part) => part.partNumber === partNumber));
        }
      } catch (error) {
        stopped = true;
        throw error;
      }
    };
    const laneCount = options.concurrency === 2 ? Math.min(2, batch.length) : 1;
    const lanes = await Promise.allSettled(Array.from({ length: laneCount }, lane));
    const rejected = lanes.find((result) => result.status === 'rejected');
    if (rejected) throw rejected.reason;
  }

  if (!receipt && (acknowledgedBytes !== sizeBytes || acknowledged.size !== totalParts)) throw new Error('b6_upload_ack_invalid');
  const verificationStarted = Date.now();
  report('VERIFY', verificationStarted);
  if (!receipt && !progress.completed) {
    const body = { parts: [...progress.parts].sort((a, b) => a.partNumber - b.partNumber), checksumSha256: input.checksumSha256 };
    let current = await readSession();
    let replacedRejectedIntent = false;
    for (;;) {
      if (current.status === 'VERIFYING' || current.status === 'VERIFIED') {
        receipt = current;
        break;
      }
      if (current.status !== 'PENDING' && current.status !== 'UPLOADING') {
        throw new Error('b6_upload_verification_pending');
      }
      let intent = progress.completion;
      if (intent?.rejectedByPrecondition) {
        if (replacedRejectedIntent || intent.version === current.version) {
          throw new Error('b6_upload_completion_conflict');
        }
        replacedRejectedIntent = true;
        intent = undefined;
      }
      if (!intent) {
        if (typeof current.version !== 'string' || !/^[A-Za-z0-9+/]{11}=$/.test(current.version)) {
          throw new Error('b6_upload_session_version_invalid');
        }
        intent = { key: uuidv4(), version: current.version };
        progress.completion = intent;
      }
      await checkpoint();
      try {
        const { version, key } = intent;
        await timed('M27', () => completeOperatorUploadReal(session.id, body, version, key, options.signal));
      } catch (error) {
        assertCurrent();
        // Only an explicit M27 precondition rejection releases the saved command for replacement.
        if ((error as { response?: { status?: number } } | null)?.response?.status !== 412) throw error;
        progress.completion = { ...intent, rejectedByPrecondition: true };
        await checkpoint();
        current = await readSession();
        continue;
      }
      assertCurrent();
      break;
    }
    if (progress.completion && !progress.completion.rejectedByPrecondition) {
      progress.completed = true;
      await checkpoint();
    }
  }

  receipt ??= await readSession();
  for (const delay of options.verificationDelaysMs ?? []) {
    if (receipt.status !== 'VERIFYING') break;
    await waitForB6Verification(delay, options.signal);
    assertCurrent();
    receipt = await readSession();
    report('VERIFY', verificationStarted);
  }
  if (receipt.status !== 'VERIFIED') throw new Error('b6_upload_verification_pending');

  // M29: Verify file metadata before attaching to M18
  const meta = await timed('M29', () => getOperatorFileMetadataReal(session.fileId, options.signal));
  assertCurrent();
  if (meta.id !== session.fileId || !meta.version?.trim()) {
    throw new Error('b6_file_metadata_identity_mismatch');
  }
  if (meta.status !== 'VERIFIED' || meta.mediaType !== input.mediaType) {
    throw new Error('b6_file_metadata_verification_mismatch');
  }
  if (meta.sizeBytes !== sizeBytes) throw new Error('b6_file_metadata_size_mismatch');
  if (
    typeof meta.checksumSha256 !== 'string' ||
    meta.checksumSha256.toLowerCase() !== input.checksumSha256.toLowerCase()
  ) throw new Error('b6_file_metadata_checksum_mismatch');

  report('VERIFY', verificationStarted);
  return {
    uploadId: session.id,
    fileId: meta.id,
    version: meta.version,
  };
}
