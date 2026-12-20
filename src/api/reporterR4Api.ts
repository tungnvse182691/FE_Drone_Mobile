/** Reporter domain helpers. Current report HTTP operations live in reporterApi.ts.
 * The separate progress reader is for legacy W09 request lineage only.
 */
import { apiClient } from './client';
import { readReporterAfterPhotoIds, readReporterPublicStatus } from './reporterProgress';
import { uuidv4 } from '../utils/uuid';
import {
  REPORTER_GPS_ACCURACY_MIN_METERS,
  REPORTER_GPS_ACCURACY_MAX_METERS,
  isValidPrimaryCaptureAccuracy,
  validatePrimaryEvidenceList,
} from './reporterValidation';
import type {
  CreateReporterReportRequestDto,
  OwnReportDto,
  ReportEvidenceInputDto,
  ReporterPublicStatus,
} from '../types/reporterReport';
import type { MapCircle, MapMarker } from '../components/map/RoadGuardMapLibre';

// ---------------------------------------------------------------------------
// Constants & Types
// ---------------------------------------------------------------------------

export { REPORTER_GPS_ACCURACY_MIN_METERS, REPORTER_GPS_ACCURACY_MAX_METERS };

export type M12RoutingStatus = 'UNASSIGNED' | 'ASSIGNED';

export interface ReporterSupplementRequestDto {
  requestId: string;
  reasonCode: string;
  message: string | null;
}

export interface ReporterProgressItemDto {
  publicRef: string;
  status: string;
}

export interface ReporterProgressResponseDto {
  reportId: string;
  reportCode?: string | null;
  supplementRequest: ReporterSupplementRequestDto | null;
  completed: number;
  total: number;
  items: ReporterProgressItemDto[];
  complete: boolean;
  publicStatus?: ReporterPublicStatus;
  afterPhotoIds?: string[];
}

export interface ReporterDraftEnvelope {
  draftId: string;
  idempotencyKey: string;
  createdAt: string;
}

export interface CapturedPhotoDescriptor {
  localId: string;
  captureIndex: number;
  capturedAt: string;
  locationSource: 'CAPTURE' | 'EXIF' | 'MANUAL' | 'UNKNOWN';
  location: {
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
  } | null;
}

export interface VerifiedUploadEntry {
  localId: string;
  fileId: string;
  fileVersion: string;
  completedAtMs?: number;
}

export interface ReporterTimelineStep {
  id: 'submitted' | 'supplement_requested';
  label: string;
  detail: string;
  tone: 'warning' | 'success';
}

export interface ReporterProgressView {
  showSupplementBanner: boolean;
  supplementRequest: {
    requestId: string;
    reasonCode: string;
    reasonLabel: string;
    message: string | null;
  } | null;
  timeline: ReporterTimelineStep[];
}

// ---------------------------------------------------------------------------
// ETag & RoutingStatus Helpers (M12)
// ---------------------------------------------------------------------------

export function formatStrongReportEtag(raw: string | null | undefined): string {
  if (typeof raw !== 'string') {
    throw Object.assign(new Error('precondition_required'), { code: 'precondition_required', status: 428 });
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('W/') || /[\r\n]/.test(trimmed)) {
    throw Object.assign(new Error('precondition_required'), { code: 'precondition_required', status: 428 });
  }
  return trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed : `"${trimmed}"`;
}

/**
 * M12 strictly exposes `UNASSIGNED` or `ASSIGNED`.
 * Never invent extra routingStatus values (e.g. NEEDS_SUPPLEMENT or IN_PROGRESS).
 */
export function parseM12RoutingStatus(raw: unknown): M12RoutingStatus | null {
  if (raw === 'UNASSIGNED' || raw === 'ASSIGNED') {
    return raw;
  }
  return null;
}

// ---------------------------------------------------------------------------
// M11: POST /api/v1/reports — 1 Report = 1 Defect = 1 GPS Point at evidence[0]
// ---------------------------------------------------------------------------

export function isValidCaptureAccuracy(accuracyMeters: unknown): accuracyMeters is number {
  return isValidPrimaryCaptureAccuracy(accuracyMeters);
}

/**
 * Validates M11 primary evidence rule via the shared reporterValidation rule:
 * - At least 1 photo (NEVER enforces Crew's 3–5 photo rule).
 * - evidence[0] MUST have locationSource === 'CAPTURE' and finite coordinates
 *   with 0 <= accuracyMeters <= 60 (rejects 60.0001, negative, missing, EXIF, UNKNOWN, MANUAL).
 */
export function validateM11PrimaryEvidence(
  evidence: readonly ReportEvidenceInputDto[] | null | undefined,
): string | null {
  return validatePrimaryEvidenceList(evidence);
}

/**
 * Locks evidence order to original capture order (captureIndex),
 * NEVER to upload-completion order.
 */
export function orderEvidenceByCaptureOrder(
  capturedPhotos: readonly CapturedPhotoDescriptor[],
  verifiedUploads: readonly VerifiedUploadEntry[],
): ReportEvidenceInputDto[] {
  const byLocalId = new Map<string, VerifiedUploadEntry>();
  for (const entry of verifiedUploads) {
    byLocalId.set(entry.localId, entry);
  }
  const sorted = [...capturedPhotos].sort((a, b) => a.captureIndex - b.captureIndex);
  return sorted.map((photo) => {
    const verified = byLocalId.get(photo.localId);
    if (!verified) {
      throw new Error(`missing_verified_upload:${photo.localId}`);
    }
    const hasLoc =
      photo.location != null &&
      typeof photo.location.latitude === 'number' &&
      typeof photo.location.longitude === 'number';
    return {
      fileId: verified.fileId,
      fileVersion: verified.fileVersion,
      capturedAt: photo.capturedAt,
      locationSource: hasLoc ? photo.locationSource : 'UNKNOWN',
      ...(hasLoc
        ? {
            location: {
              latitude: photo.location!.latitude,
              longitude: photo.location!.longitude,
              accuracyMeters: photo.location!.accuracyMeters ?? null,
            },
          }
        : {}),
    };
  });
}

/**
 * "Thêm lỗi phản ánh" always creates an independent draft with a fresh Idempotency-Key.
 */
export function createIndependentReporterDraft(): ReporterDraftEnvelope {
  return {
    draftId: uuidv4(),
    idempotencyKey: uuidv4(),
    createdAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// M13: GET /api/v1/me/reports/{reportId}/progress
// ---------------------------------------------------------------------------

function sanitizeProgressResponse(
  requestedReportId: string,
  raw: unknown,
): ReporterProgressResponseDto {
  if (!raw || typeof raw !== 'object') {
    throw new Error('invalid_progress_response');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.reportId !== 'string' || obj.reportId !== requestedReportId) {
    throw new Error('report_id_mismatch');
  }

  let supplementRequest: ReporterSupplementRequestDto | null = null;
  if (obj.supplementRequest && typeof obj.supplementRequest === 'object') {
    const sr = obj.supplementRequest as Record<string, unknown>;
    if (typeof sr.requestId === 'string' && sr.requestId.trim()) {
      supplementRequest = {
        requestId: sr.requestId,
        reasonCode: typeof sr.reasonCode === 'string' ? sr.reasonCode : 'UNKNOWN',
        message: typeof sr.message === 'string' ? sr.message : null,
      };
    }
  }

  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: ReporterProgressItemDto[] = rawItems
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
    .map((it) => ({
      publicRef: typeof it.publicRef === 'string' ? it.publicRef : '',
      status: typeof it.status === 'string' ? it.status : 'UNKNOWN',
    }))
    .filter((it) => Boolean(it.publicRef));

  const completed = typeof obj.completed === 'number' && Number.isFinite(obj.completed) ? obj.completed : 0;
  const total = typeof obj.total === 'number' && Number.isFinite(obj.total) ? obj.total : 0;
  const complete = Boolean(obj.complete);
  const publicStatus = readReporterPublicStatus(obj.publicStatus);
  const afterPhotoIds = readReporterAfterPhotoIds(obj.afterPhotoIds);
  const reportCode = typeof obj.reportCode === 'string' && obj.reportCode.trim() ? obj.reportCode.trim() : undefined;

  // Strip any non-contract/internal fields strictly
  return {
    reportId: obj.reportId,
    ...(reportCode ? { reportCode } : {}),
    supplementRequest,
    completed,
    total,
    items,
    complete,
    ...(publicStatus ? { publicStatus } : {}),
    ...(afterPhotoIds ? { afterPhotoIds } : {}),
  };
}

export async function M13_getReportProgress(
  reportId: string,
  signal?: AbortSignal,
): Promise<ReporterProgressResponseDto> {
  const response = await apiClient.get<unknown>(
    `/me/reports/${encodeURIComponent(reportId)}/progress`,
    { signal },
  );
  return sanitizeProgressResponse(reportId, response.data);
}

export function supplementReasonLabel(reasonCode: string): string {
  switch (reasonCode) {
    case 'OUTSIDE_ROUTE':
      return 'Vị trí ngoài phạm vi tuyến đường';
    case 'MISSING_GPS':
      return 'Thiếu tọa độ GPS hiện trường';
    case 'LOW_ACCURACY':
      return 'Sai số GPS vượt ngưỡng 60 m';
    case 'UNCLEAR_PHOTO':
      return 'Ảnh hiện trường chưa rõ';
    default:
      return 'Yêu cầu bổ sung thông tin';
  }
}

/** W09 is shown as a separate action on the report that M13 identifies. */
export function deriveReporterProgressView(
  m12: Pick<OwnReportDto, 'id' | 'createdAt'> | null | undefined,
  m13: ReporterProgressResponseDto | null | undefined,
): ReporterProgressView {
  const progress = m12 && m13?.reportId === m12.id ? m13 : null;
  const sr = progress?.supplementRequest ?? null;
  const showSupplementBanner = Boolean(sr && sr.requestId);

  const timeline: ReporterTimelineStep[] = [];
  if (m12?.createdAt) {
    timeline.push({
      id: 'submitted',
      label: 'Đã gửi phản ánh',
      detail: m12.createdAt,
      tone: 'success',
    });
  }
  if (showSupplementBanner && sr) {
    timeline.push({
      id: 'supplement_requested',
      label: 'Cần bổ sung thông tin',
      detail: sr.message?.trim() || supplementReasonLabel(sr.reasonCode),
      tone: 'warning',
    });
  }
  return {
    showSupplementBanner,
    supplementRequest: sr
      ? {
          requestId: sr.requestId,
          reasonCode: sr.reasonCode,
          reasonLabel: supplementReasonLabel(sr.reasonCode),
          message: sr.message,
        }
      : null,
    timeline,
  };
}

// ---------------------------------------------------------------------------
// M14: POST /api/v1/reports/{reportId}/supplements
// ---------------------------------------------------------------------------

export function validateM14SupplementRequest(
  request: CreateReporterReportRequestDto,
  options?: {
    requiresFreshCaptureGps?: boolean;
    existingEvidenceFileIds?: readonly string[];
  },
): string | null {
  if (!request.evidence || request.evidence.length === 0) {
    return 'Cần ít nhất một ảnh hiện trường bổ sung.';
  }
  if (options?.requiresFreshCaptureGps) {
    const primaryErr = validateM11PrimaryEvidence(request.evidence);
    if (primaryErr) return primaryErr;
  }
  const existingSet = new Set(options?.existingEvidenceFileIds ?? []);
  if (existingSet.size > 0 && request.evidence.some((e) => existingSet.has(e.fileId))) {
    return 'Bổ sung theo yêu cầu phải dùng ảnh chụp mới, không dùng lại tệp ảnh cũ.';
  }
  return null;
}

// ---------------------------------------------------------------------------
// M20–M24: Reporter Evidence Upload Lifecycle Helpers
// ---------------------------------------------------------------------------

export interface M20CreateUploadBody {
  fileName: string;
  mediaType: string;
  sizeBytes: number;
  checksumSha256: string;
}

/**
 * M20 strictly sends ONLY fileName, mediaType, sizeBytes, checksumSha256.
 * NEVER sends projectId, purpose, or targetId.
 */
export function buildM20CreateUploadBody(
  input: M20CreateUploadBody & Record<string, unknown>,
): M20CreateUploadBody {
  return {
    fileName: input.fileName,
    mediaType: input.mediaType,
    sizeBytes: input.sizeBytes,
    checksumSha256: input.checksumSha256,
  };
}

export function verifyM20ToM24EvidenceReady(
  session: { id: string; fileId: string; status: string | null },
  fileMeta: { id: string; version: string | null; status: string | null },
): { ready: boolean; uploadId: string; fileId: string; fileVersion: string | null } {
  const ready =
    Boolean(session.id) &&
    Boolean(session.fileId) &&
    session.fileId === fileMeta.id &&
    session.status === 'VERIFIED' &&
    fileMeta.status === 'VERIFIED' &&
    typeof fileMeta.version === 'string' &&
    fileMeta.version.trim().length > 0;
  return {
    ready,
    uploadId: session.id,
    fileId: session.fileId,
    fileVersion: ready ? fileMeta.version : null,
  };
}

// ---------------------------------------------------------------------------
// Reporter Map Props Sanitizer (NEVER passes routeCoordinates or edgeLines)
// ---------------------------------------------------------------------------

export interface ReporterMapSafeProps {
  appearance: 'reporter';
  center: [number, number];
  zoom: number;
  markers: MapMarker[];
  circles: MapCircle[];
}

export function buildReporterMapProps(
  coords: { latitude: number; longitude: number; accuracyMeters: number | null } | null,
  _ignoredExtra?: Record<string, unknown>,
): ReporterMapSafeProps {
  if (!coords || !Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) {
    return {
      appearance: 'reporter',
      center: [106.5722, 10.7411],
      zoom: 14,
      markers: [],
      circles: [],
    };
  }
  const center: [number, number] = [coords.longitude, coords.latitude];
  const withinLimit = isValidCaptureAccuracy(coords.accuracyMeters);
  const ringRadius =
    typeof coords.accuracyMeters === 'number' && Number.isFinite(coords.accuracyMeters) && coords.accuracyMeters > 0
      ? Math.min(coords.accuracyMeters, 120)
      : REPORTER_GPS_ACCURACY_MAX_METERS;

  return {
    appearance: 'reporter',
    center,
    zoom: 16,
    markers: [
      {
        id: 'reporter-primary-point',
        title: 'Vị trí phản ánh',
        subtitle:
          coords.accuracyMeters !== null
            ? `Sai số ±${Math.round(coords.accuracyMeters)} m`
            : 'Chưa có sai số GPS',
        coordinate: center,
        type: 'defect',
        severity: withinLimit ? 'low' : 'high',
        active: true,
      },
    ],
    circles: [
      {
        id: 'reporter-accuracy-ring',
        center,
        radiusMeters: ringRadius,
        color: withinLimit ? '#146C35' : '#B41538',
        fillOpacity: 0.14,
        dashed: !withinLimit,
      },
    ],
  };
}
