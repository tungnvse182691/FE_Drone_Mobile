/**
 * reporterR4Api.ts — RoadGuard R4 Reporter API & Domain Layer
 *
 * Operations covered (preserving exact R4 operationId names):
 *   - be_get_reports: GET  /api/v1/reports (cursor pagination)
 *   - M11:            POST /api/v1/reports (1 Report = 1 defect = 1 GPS point at evidence[0], capture order lock)
 *   - M12:            GET  /api/v1/reports/{reportId} (strict UNASSIGNED | ASSIGNED + strong ETag)
 *   - M13:            GET  /api/v1/me/reports/{reportId}/progress (immediate W09 supplementRequest vs W45 public repair progress)
 *   - M14:            POST /api/v1/reports/{reportId}/supplements (W09 fresh CAPTURE 0–60m, 412 single reload, 409 post-W08 disable)
 *   - M20–M24:        Reporter evidence upload helpers (no projectId/purpose/targetId, distinct uploadId/fileId/fileVersion, VERIFIED gate)
 *   - Map sanitizer:  Reporter map props (appearance='reporter', 60m ring, NEVER routeCoordinates or edgeLines)
 */

import { apiClient } from './client';
import { uuidv4 } from '../utils/uuid';
import type {
  CreateReporterReportRequestDto,
  OwnReportDto,
  OwnReportPageDto,
  ReportEvidenceInputDto,
  ReporterReportResponseDto,
} from '../types/reporterReport';
import type { MapCircle, MapMarker } from '../components/map/RoadGuardMapLibre';

// ---------------------------------------------------------------------------
// Constants & Types
// ---------------------------------------------------------------------------

export const REPORTER_GPS_ACCURACY_MIN_METERS = 0;
export const REPORTER_GPS_ACCURACY_MAX_METERS = 60;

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
  supplementRequest: ReporterSupplementRequestDto | null;
  completed: number;
  total: number;
  items: ReporterProgressItemDto[];
  complete: boolean;
}

export interface M12ReportResult {
  report: OwnReportDto;
  routingStatus: M12RoutingStatus | null;
  etag: string;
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
  id: 'submitted' | 'routing' | 'supplement_requested' | 'repair_progress';
  label: string;
  detail: string;
  tone: 'info' | 'warning' | 'success' | 'neutral';
}

export interface ReporterProgressView {
  showSupplementBanner: boolean;
  supplementRequest: {
    requestId: string;
    reasonCode: string;
    reasonLabel: string;
    message: string | null;
  } | null;
  hasPublicRepairProgress: boolean;
  completed: number;
  total: number;
  complete: boolean;
  items: { publicRef: string; status: string; label: string; tone: 'success' | 'info' | 'neutral' }[];
  routingStatus: M12RoutingStatus | null;
  routingLabel: string;
  timeline: ReporterTimelineStep[];
}

export interface M14SubmitGuardInput {
  reportId: string;
  ifMatch: string;
  idempotencyKey: string;
  request: CreateReporterReportRequestDto;
  requiresFreshCaptureGps?: boolean;
  existingEvidenceFileIds?: readonly string[];
}

export type M14SubmitGuardResult =
  | {
      outcome: 'SUBMITTED';
      report: OwnReportDto;
      etag: string;
      supplementDisabled: boolean;
    }
  | {
      outcome: 'PRECONDITION_RELOADED';
      report: OwnReportDto;
      routingStatus: M12RoutingStatus | null;
      etag: string;
      progress: ReporterProgressResponseDto | null;
      supplementDisabled: boolean;
      message: string;
    }
  | {
      outcome: 'DISPATCHED_CONFLICT';
      supplementDisabled: true;
      message: string;
    };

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

function extractHeaderEtag(headers: unknown, fallbackVersion?: string | null): string {
  if (headers && typeof headers === 'object') {
    const h = headers as Record<string, unknown> & { get?: (k: string) => unknown };
    const raw = typeof h.get === 'function' ? h.get('etag') : (h.etag ?? h.ETag);
    if (typeof raw === 'string' && raw.trim()) {
      return formatStrongReportEtag(raw);
    }
  }
  if (typeof fallbackVersion === 'string' && fallbackVersion.trim()) {
    return formatStrongReportEtag(fallbackVersion);
  }
  return '';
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

export function routingStatusLabel(status: M12RoutingStatus | null): string {
  if (status === 'ASSIGNED') return 'Đã phân tuyến';
  if (status === 'UNASSIGNED') return 'Chưa phân tuyến';
  return 'Chưa có thông tin phân tuyến';
}

// ---------------------------------------------------------------------------
// be_get_reports: GET /api/v1/reports (cursor pagination)
// ---------------------------------------------------------------------------

export async function be_get_reports(options?: {
  cursor?: string | null;
  pageSize?: number;
  signal?: AbortSignal;
}): Promise<OwnReportPageDto> {
  const params: Record<string, string | number> = {};
  if (options?.cursor) params.cursor = options.cursor;
  if (options?.pageSize) params.pageSize = options.pageSize;
  const response = await apiClient.get<OwnReportPageDto>('/reports', {
    params,
    signal: options?.signal,
  });
  return response.data;
}

export function mergeReportPagesR4(pages: readonly OwnReportPageDto[]): OwnReportDto[] {
  const byId = new Map<string, OwnReportDto>();
  for (const page of pages) {
    for (const item of page.items ?? []) {
      if (!byId.has(item.id)) {
        byId.set(item.id, item);
      }
    }
  }
  return Array.from(byId.values());
}

// ---------------------------------------------------------------------------
// M11: POST /api/v1/reports — 1 Report = 1 Defect = 1 GPS Point at evidence[0]
// ---------------------------------------------------------------------------

export function isValidCaptureAccuracy(accuracyMeters: unknown): accuracyMeters is number {
  return (
    typeof accuracyMeters === 'number' &&
    Number.isFinite(accuracyMeters) &&
    accuracyMeters >= REPORTER_GPS_ACCURACY_MIN_METERS &&
    accuracyMeters <= REPORTER_GPS_ACCURACY_MAX_METERS
  );
}

/**
 * Validates M11 primary evidence rule:
 * - At least 1 photo (NEVER enforces Crew's 3–5 photo rule).
 * - evidence[0] MUST have locationSource === 'CAPTURE' and finite coordinates
 *   with 0 <= accuracyMeters <= 60 (rejects 60.0001, negative, missing, EXIF, MANUAL).
 */
export function validateM11PrimaryEvidence(
  evidence: readonly ReportEvidenceInputDto[] | null | undefined,
): string | null {
  if (!Array.isArray(evidence) || evidence.length === 0) {
    return 'Cần ít nhất một ảnh hiện trường cho phản ánh.';
  }
  const primary = evidence[0];
  if (!primary?.fileId) {
    return 'Ảnh đầu tiên thiếu mã tệp đã xác minh.';
  }
  if (primary.locationSource !== 'CAPTURE') {
    return 'Ảnh đầu tiên bắt buộc chụp trực tiếp tại hiện trường (nguồn CAPTURE), không dùng EXIF hoặc nhập tay.';
  }
  const loc = primary.location;
  if (
    !loc ||
    typeof loc.latitude !== 'number' ||
    !Number.isFinite(loc.latitude) ||
    loc.latitude < -90 ||
    loc.latitude > 90 ||
    typeof loc.longitude !== 'number' ||
    !Number.isFinite(loc.longitude) ||
    loc.longitude < -180 ||
    loc.longitude > 180
  ) {
    return 'Ảnh đầu tiên thiếu tọa độ GPS hợp lệ.';
  }
  if (!isValidCaptureAccuracy(loc.accuracyMeters)) {
    return 'Sai số GPS của ảnh đầu tiên phải nằm trong khoảng 0 đến 60 m.';
  }
  return null;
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

export async function M11_createReport(
  request: CreateReporterReportRequestDto,
  idempotencyKey: string,
): Promise<{ report: ReporterReportResponseDto; etag: string }> {
  const err = validateM11PrimaryEvidence(request.evidence);
  if (err) {
    throw Object.assign(new Error(err), { code: 'validation_error', status: 400 });
  }
  const response = await apiClient.post<ReporterReportResponseDto>('/reports', request, {
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return {
    report: response.data,
    etag: extractHeaderEtag(response.headers, response.data?.version),
  };
}

// ---------------------------------------------------------------------------
// M12: GET /api/v1/reports/{reportId}
// ---------------------------------------------------------------------------

export async function M12_getReport(
  reportId: string,
  signal?: AbortSignal,
): Promise<M12ReportResult> {
  const response = await apiClient.get<OwnReportDto>(
    `/reports/${encodeURIComponent(reportId)}`,
    { signal },
  );
  const routingStatus = parseM12RoutingStatus(response.data?.routingStatus);
  const etag = extractHeaderEtag(response.headers, response.data?.version);
  return {
    report: response.data,
    routingStatus,
    etag,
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

  // Strip any non-contract/internal fields strictly
  return {
    reportId: obj.reportId,
    supplementRequest,
    completed,
    total,
    items,
    complete,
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

export function progressItemStatusLabel(status: string): { label: string; tone: 'success' | 'info' | 'neutral' } {
  switch (status) {
    case 'COMPLETED':
    case 'ACCEPTED':
      return { label: 'Đã hoàn thành', tone: 'success' };
    case 'IN_PROGRESS':
      return { label: 'Đang sửa chữa', tone: 'info' };
    case 'NOT_STARTED':
      return { label: 'Chưa sửa chữa', tone: 'neutral' };
    default:
      return { label: 'Đang cập nhật', tone: 'neutral' };
  }
}

/**
 * Derives UI progress view strictly from M12 + M13:
 * - W09 supplementRequest displays IMMEDIATELY via M13 (without waiting for W45).
 * - W45 controls ONLY public repair progress (completed, total, items, complete).
 */
export function deriveReporterProgressView(
  m12: Pick<OwnReportDto, 'id' | 'routingStatus' | 'createdAt'> | null | undefined,
  m13: ReporterProgressResponseDto | null | undefined,
): ReporterProgressView {
  const routingStatus = parseM12RoutingStatus(m12?.routingStatus);
  const routingLabel = routingStatusLabel(routingStatus);
  const sr = m13?.supplementRequest ?? null;
  const showSupplementBanner = Boolean(sr && sr.requestId);
  const total = m13?.total ?? 0;
  const completed = m13?.completed ?? 0;
  const complete = Boolean(m13?.complete);
  const items = (m13?.items ?? []).map((item) => {
    const mapped = progressItemStatusLabel(item.status);
    return {
      publicRef: item.publicRef,
      status: item.status,
      label: mapped.label,
      tone: mapped.tone,
    };
  });
  const hasPublicRepairProgress = total > 0 || items.length > 0;

  const timeline: ReporterTimelineStep[] = [];
  if (m12?.createdAt) {
    timeline.push({
      id: 'submitted',
      label: 'Đã gửi phản ánh',
      detail: m12.createdAt,
      tone: 'success',
    });
  }
  timeline.push({
    id: 'routing',
    label: routingLabel,
    detail: routingStatus === 'ASSIGNED'
      ? 'Phản ánh đã được tiếp nhận và phân tuyến xử lý.'
      : 'Phản ánh đang chờ giám sát kiểm tra và phân tuyến.',
    tone: routingStatus === 'ASSIGNED' ? 'info' : 'neutral',
  });
  if (showSupplementBanner && sr) {
    timeline.push({
      id: 'supplement_requested',
      label: 'Cần bổ sung thông tin',
      detail: sr.message?.trim() || supplementReasonLabel(sr.reasonCode),
      tone: 'warning',
    });
  }
  if (hasPublicRepairProgress) {
    timeline.push({
      id: 'repair_progress',
      label: complete ? 'Đã hoàn thành sửa chữa' : `Tiến độ sửa chữa (${completed}/${total})`,
      detail: complete
        ? 'Ban quản lý dự án đã công bố hoàn thành các hạng mục liên quan.'
        : `Đã hoàn thành ${completed}/${total} hạng mục được công bố.`,
      tone: complete ? 'success' : 'info',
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
    hasPublicRepairProgress,
    completed,
    total,
    complete,
    items,
    routingStatus,
    routingLabel,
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

/**
 * M14 with bounded 412 reload (at most 1 reload of M12+M13, never infinite loop)
 * and clean 409 post-W08 disable.
 */
export async function M14_submitSupplementWithGuard(
  input: M14SubmitGuardInput,
): Promise<M14SubmitGuardResult> {
  const validationErr = validateM14SupplementRequest(input.request, {
    requiresFreshCaptureGps: input.requiresFreshCaptureGps,
    existingEvidenceFileIds: input.existingEvidenceFileIds,
  });
  if (validationErr) {
    throw Object.assign(new Error(validationErr), { code: 'validation_error', status: 400 });
  }
  const strongIfMatch = formatStrongReportEtag(input.ifMatch);

  try {
    const response = await apiClient.post<OwnReportDto>(
      `/reports/${encodeURIComponent(input.reportId)}/supplements`,
      input.request,
      {
        headers: {
          'Idempotency-Key': input.idempotencyKey,
          'If-Match': strongIfMatch,
        },
      },
    );
    const routingStatus = parseM12RoutingStatus(response.data?.routingStatus);
    return {
      outcome: 'SUBMITTED',
      report: response.data,
      etag: extractHeaderEtag(response.headers, response.data?.version),
      supplementDisabled: routingStatus === 'ASSIGNED',
    };
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number }; status?: number })?.response?.status
      ?? (err as { status?: number })?.status;

    if (status === 412) {
      // Reload M12 + M13 exactly once before caller decides to retry (NO infinite retry loop)
      const [latestReport, latestProgress] = await Promise.all([
        M12_getReport(input.reportId),
        M13_getReportProgress(input.reportId).catch(() => null),
      ]);
      const supplementDisabled = latestReport.routingStatus === 'ASSIGNED' && !latestProgress?.supplementRequest;
      return {
        outcome: 'PRECONDITION_RELOADED',
        report: latestReport.report,
        routingStatus: latestReport.routingStatus,
        etag: latestReport.etag,
        progress: latestProgress,
        supplementDisabled,
        message: 'Phiên bản phản ánh đã thay đổi. Đã tải lại trạng thái mới nhất; vui lòng kiểm tra trước khi gửi lại.',
      };
    }

    if (status === 409) {
      return {
        outcome: 'DISPATCHED_CONFLICT',
        supplementDisabled: true,
        message: 'Phản ánh đã được điều phối xử lý, không thể gửi bổ sung thêm.',
      };
    }

    throw err;
  }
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
