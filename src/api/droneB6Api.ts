/**
 * droneB6Api.ts — Adapter Drone Operator B6 (M15, M16, M17, M18, M19, M32 & M25–M29 B6 targetId).
 *
 * Trạng thái tích hợp: MOCK_ONLY_B6 (docs/roadguard/r4/MOBILE/API-INDEX.md).
 * - Giữ nguyên `operationId` (M15–M19, M32, M25) và chuẩn ETag / Idempotency-Key.
 * - M19 chỉ đọc đúng 4 trường `{ missionId, legs, missingIntervals, complete }`;
 *   tuyệt đối không kỳ vọng hay đọc các trường chỉ dành cho PM W33 (`aiState`, `roadCoveredM`,
 *   `roadWidthCoveredM`, `pendingStripReviews`).
 * - M25 cho B6 dùng `targetId = M16.uploadTargetId` (không ảnh hưởng guard telemetry luồng cũ).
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
import type { DroneLegRange, DroneMissingInterval, Wgs84Coord } from './droneB6Geometry';

export const DRONE_B6_INTEGRATION_STATUS = 'MOCK_ONLY_B6' as const;

export function droneB6MissionKey(projectId: string, missionId: string): string {
  return `${projectId.trim().toLowerCase()}:${missionId.trim().toLowerCase()}`;
}

// =============================================================================
// DTOs (strictly matching docs/roadguard/r4/MOBILE/openapi.yaml)
// =============================================================================

export interface DroneMissionSummaryM15 {
  missionId: string;
  projectId: string;
  routeId: string;
  routeName?: string | null;
  projectName?: string | null;
  dueAt?: string | null;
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
  videoFileId?: string | null;
}

export type DroneSupplementAction =
  | 'FIRST_UPLOAD'
  | 'REPLACE_TELEMETRY'
  | 'REPLACE_VIDEO'
  | 'PARTIAL_REFILM';

export interface DroneMissionSupplementM16 {
  legId: string;
  action: DroneSupplementAction;
  reason: string;
  replacesClipId: string | null;
}

export interface DroneMissionDetailM16 {
  missionId: string;
  routeId: string;
  routeName?: string | null;
  droneName?: string | null;
  assignedAt?: string | null;
  dueAt?: string | null;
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

export interface DroneMissionResponseDtoM17 {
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
  purpose: 'SURVEY_VIDEO' | 'TELEMETRY';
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
): Promise<DroneMissionListResponseM15> {
  const params: Record<string, string | number> = { limit };
  if (cursor) params.cursor = cursor;
  const res = await apiClient.get<DroneMissionListResponseM15>('/me/drone-missions', { params });
  const items = Array.isArray(res.data?.items)
    ? res.data.items.map((item) => ({
        missionId: item.missionId,
        projectId: item.projectId,
        routeId: item.routeId,
        routeName: typeof item.routeName === 'string' ? item.routeName : null,
        projectName: typeof item.projectName === 'string' ? item.projectName : null,
        dueAt: typeof item.dueAt === 'string' ? item.dueAt : null,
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
  const res = await apiClient.get<DroneMissionDetailM16>(
    `/projects/${encodeURIComponent(projectId)}/drone-missions/${encodeURIComponent(missionId)}`,
    signal ? { signal } : undefined,
  );
  const raw = res.data;
  const data: DroneMissionDetailM16 = {
    missionId: raw.missionId,
    routeId: raw.routeId,
    routeName: typeof raw.routeName === 'string' ? raw.routeName : null,
    droneName: typeof raw.droneName === 'string' ? raw.droneName : null,
    assignedAt: typeof raw.assignedAt === 'string' ? raw.assignedAt : null,
    dueAt: typeof raw.dueAt === 'string' ? raw.dueAt : null,
    legs: Array.isArray(raw.legs) ? raw.legs : [],
    state: raw.state,
    version: raw.version,
    route: raw.route,
    missingLegIds: Array.isArray(raw.missingLegIds) ? raw.missingLegIds : [],
    clips: Array.isArray(raw.clips) ? raw.clips : [],
    uploadTargetId: raw.uploadTargetId,
    supplements: Array.isArray(raw.supplements) ? raw.supplements : [],
  };
  return {
    data,
    etag: extractEtagFromResponse(res as AxiosResponse),
  };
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
    data: res.data,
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
  if (!input.ifMatch || !input.ifMatch.trim()) {
    throw new Error('b6_etag_required');
  }
  const body: Record<string, string> = {
    videoFileId: input.videoFileId,
    geometryVersion: input.geometryVersion,
  };
  if (input.telemetryFileId) {
    body.telemetryFileId = input.telemetryFileId;
  }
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
    etag: extractEtagFromResponse(res as AxiosResponse),
    status,
    acceptedPendingCheck: status === 202 || res.data?.state === 'CHECKING',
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
    complete: Boolean(raw.complete),
  };
}

/**
 * M25 (B6 target): POST /api/v1/uploads using `targetId = M16.uploadTargetId`.
 * Keeps the legacy non-B6 telemetry block in `droneDatasetWorkflow.ts` intact.
 */
export async function createB6MissionUploadSessionM25(
  input: B6UploadSessionInputM25,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<UploadSessionResponseDto> {
  if (!input.uploadTargetId || !input.uploadTargetId.trim()) {
    throw new Error('b6_upload_target_id_required');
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
 * D-06c1 (GPS_GAP): Build M18 payload for `REPLACE_TELEMETRY`, preserving the existing `videoFileId`
 * and linking `replacesClipId` so the other legs remain untouched.
 */
export function buildReplaceTelemetryClipInput(params: {
  existingVideoFileId: string;
  newTelemetryFileId: string;
  replacesClipId: string;
  geometryVersion: string;
}): Omit<AttachLegClipInputM18, 'ifMatch' | 'idempotencyKey'> {
  return {
    videoFileId: params.existingVideoFileId,
    telemetryFileId: params.newTelemetryFileId,
    replacesClipId: params.replacesClipId,
    geometryVersion: params.geometryVersion,
  };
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

export interface B6FullUploadInput {
  purpose: 'SURVEY_VIDEO' | 'TELEMETRY';
  projectId: string;
  uploadTargetId: string;
  fileName: string;
  mediaType: string;
  bytes: Uint8Array;
  checksumSha256: string;
  idempotencyKey: string;
}

export interface B6FullUploadOptions {
  signal?: AbortSignal;
  maxPartRetries?: number;
  maxPollAttempts?: number;
  putPart?: (
    url: string,
    bytes: Uint8Array,
    mediaType: string,
    headers: Record<string, string>,
    signal?: AbortSignal,
  ) => Promise<string>;
}

/**
 * Orchestrates M25 -> M26 -> PUT (no Authorization token, with single-part retry) -> M27 -> M28 -> M29
 * for Drone B6 leg clip uploads (`targetId = M16.uploadTargetId`).
 */
export async function uploadB6MissionFileM25ToM29(
  input: B6FullUploadInput,
  options: B6FullUploadOptions = {},
): Promise<{ uploadId: string; fileId: string; version: string }> {
  const session = await createB6MissionUploadSessionM25(
    {
      purpose: input.purpose,
      projectId: input.projectId,
      uploadTargetId: input.uploadTargetId,
      fileName: input.fileName,
      mediaType: input.mediaType,
      sizeBytes: input.bytes.byteLength,
      checksumSha256: input.checksumSha256,
    },
    input.idempotencyKey,
    options.signal,
  );

  const partSize = Math.max(1, session.partSizeBytes || input.bytes.byteLength || 1);
  const totalParts = Math.max(1, Math.ceil(input.bytes.byteLength / partSize));
  const partNumbers = Array.from({ length: totalParts }, (_, i) => i + 1);
  const maxRetries = options.maxPartRetries ?? 1;

  const initialUrls = await getOperatorUploadPartUrlsReal(
    session.id,
    partNumbers,
    `${input.idempotencyKey}:part-urls`,
    options.signal,
  );
  const urlMap = new Map<number, string>(initialUrls.parts.map((p) => [p.partNumber, p.url]));
  const completedParts: Array<{ partNumber: number; etag: string }> = [];

  for (const partNumber of partNumbers) {
    const start = (partNumber - 1) * partSize;
    const end = Math.min(input.bytes.byteLength, start + partSize);
    const slice = input.bytes.subarray(start, end);
    let lastError: unknown;
    let uploaded = false;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let url = urlMap.get(partNumber);
      if (!url || attempt > 0) {
        const refreshed = await getOperatorUploadPartUrlsReal(
          session.id,
          [partNumber],
          `${input.idempotencyKey}:part-urls:${partNumber}:${attempt}`,
          options.signal,
        );
        url = refreshed.parts.find((p) => p.partNumber === partNumber)?.url;
        if (url) urlMap.set(partNumber, url);
      }
      if (!url) throw new Error(`b6_missing_part_url_${partNumber}`);

      try {
        // Storage PUT MUST NEVER carry Authorization or API credentials.
        const headers: Record<string, string> = { 'Content-Type': input.mediaType };
        const eTag = options.putPart
          ? await options.putPart(url, slice, input.mediaType, headers, options.signal)
          : await putDroneStorageBytes(url, slice, input.mediaType, options.signal);
        completedParts.push({ partNumber, etag: eTag });
        uploaded = true;
        break;
      } catch (err) {
        lastError = err;
      }
    }

    if (!uploaded) {
      throw lastError ?? new Error(`b6_part_upload_failed_${partNumber}`);
    }
  }

  completedParts.sort((a, b) => a.partNumber - b.partNumber);
  await completeOperatorUploadReal(
    session.id,
    { parts: completedParts, checksumSha256: input.checksumSha256 },
    session.version,
    `${input.idempotencyKey}:complete`,
    options.signal,
  );

  // M28: Poll until VERIFIED
  const maxPolls = options.maxPollAttempts ?? 5;
  let verifiedFileId = session.fileId;
  let verified = false;
  for (let i = 0; i < maxPolls; i++) {
    const statusRes = await getOperatorUploadSessionReal(session.id, options.signal);
    const st = String(statusRes.status ?? '').toUpperCase();
    if (st === 'VERIFIED') {
      verifiedFileId = statusRes.fileId || verifiedFileId;
      verified = true;
      break;
    }
    if (st === 'FAILED' || st === 'REJECTED' || st === 'CANCELLED') {
      throw new Error(`b6_upload_verification_${st.toLowerCase()}`);
    }
  }
  if (!verified) {
    throw new Error('b6_upload_verification_pending');
  }

  // M29: Verify file metadata before attaching to M18
  const meta = await getOperatorFileMetadataReal(verifiedFileId, options.signal);
  if (meta.id !== verifiedFileId) {
    throw new Error('b6_file_metadata_id_mismatch');
  }
  if (typeof meta.sizeBytes === 'number' && meta.sizeBytes !== input.bytes.byteLength) {
    throw new Error('b6_file_metadata_size_mismatch');
  }
  if (
    typeof meta.checksumSha256 === 'string' &&
    meta.checksumSha256.toLowerCase() !== input.checksumSha256.toLowerCase()
  ) {
    throw new Error('b6_file_metadata_checksum_mismatch');
  }

  return {
    uploadId: session.id,
    fileId: meta.id,
    version: meta.version,
  };
}
