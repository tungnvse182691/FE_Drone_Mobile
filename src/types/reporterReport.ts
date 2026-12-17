import type { ReportEvidenceLocationDto, ReportLocationSource } from './position';

/** `## Schema ReportEvidenceInputDto` — phần tử `evidence` của API-216/219. */
export interface ReportEvidenceInputDto {
  fileId: string;
  fileVersion?: string | null;
  locationSource?: ReportLocationSource | null;
  capturedAt?: string | null;
  location?: ReportEvidenceLocationDto | null;
}

/**
 * `## Schema CreateReporterReportRequestDto` — body API-216/219. BE đặt
 * `JsonUnmappedMemberHandling.Disallow` nên KHÔNG được gửi field ngoài `description`/`evidence`.
 */
export interface CreateReporterReportRequestDto {
  description?: string | null;
  evidence?: ReportEvidenceInputDto[] | null;
}

/** `## Schema ReporterReportResponseDto` — 201 của API-216. */
export interface ReporterReportResponseDto {
  id: string;
  reportCode?: string | null;
  description: string | null;
  createdAt: string;
  version: string | null;
  evidenceIds: string[];
}

/** `## Schema OwnReportEvidenceDto`. */
export interface OwnReportEvidenceDto {
  id: string;
  fileId: string;
  fileVersion: string | null;
  supplementId: string | null;
  capturedAt: string | null;
  locationSource: string | null;
  location: ReportEvidenceLocationDto | null;
}

/** `## Schema OwnReportSupplementDto`. */
export interface OwnReportSupplementDto {
  id: string;
  description: string | null;
  createdAt: string;
}

/** `## Schema OwnReportUpdateDto`. */
export interface OwnReportUpdateDto {
  id: string;
  summary: string | null;
  publishedAt: string;
  evidenceIds: string[];
}

/** `## Schema OwnReportDto` — 200 của API-217/219 (KHÔNG có mã tra cứu/status nội bộ). */
export type ReporterPublicStatus = 'PROCESSING' | 'ACCEPTED' | 'REJECTED' | 'REPAIRED';

export interface OwnReportDto {
  id: string;
  reportCode?: string | null;
  description: string | null;
  createdAt: string;
  version: string | null;
  evidence: OwnReportEvidenceDto[];
  routingStatus: string | null;
  /** Đợt 06. Absent on deployments that still serve the legacy projection. */
  publicStatus?: ReporterPublicStatus;
  afterPhotoIds?: string[];
  /** API-215/217: current PM publication; absent on older deployments. */
  repairProgress?: { status: string; publishedAt: string } | null;
  publicUpdates: OwnReportUpdateDto[];
  supplements: OwnReportSupplementDto[];
}

/** `## Schema OwnReportPageDto` — 200 của API-215. */
export interface OwnReportPageDto {
  items: OwnReportDto[];
  nextCursor: string | null;
}

export interface OwnReportResult {
  report: OwnReportDto;
  etag: string;
}
