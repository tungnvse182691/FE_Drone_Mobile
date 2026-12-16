import type { OwnReportDto, ReporterProgressResponseDto } from './reporterApi';
import type { ReporterPublicStatus } from '../types/reporterReport';

export function readReporterPublicStatus(value: unknown): ReporterPublicStatus | undefined {
  switch (value) {
    case 'PROCESSING': case 'ACCEPTED': case 'REJECTED': case 'REPAIRED': return value;
    default: return undefined;
  }
}

export function readReporterAfterPhotoIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return [...new Set(value.filter((id): id is string => typeof id === 'string' &&
    /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id) &&
    id !== '00000000-0000-0000-0000-000000000000').map(id => id.toLowerCase()))];
}

type ReportStatusSource = Pick<OwnReportDto, 'id' | 'publicStatus'>;

export function reporterPublicStatus(report: ReportStatusSource, m13?: ReporterProgressResponseDto | null) {
  return readReporterPublicStatus(report.publicStatus) ??
    (m13?.reportId === report.id ? readReporterPublicStatus(m13.publicStatus) : undefined);
}

const publicStatusAppearance = {
  PROCESSING: { label: 'Đang xử lý', tone: 'secondary' },
  ACCEPTED: { label: 'Đã tiếp nhận', tone: 'info' },
  REJECTED: { label: 'Bị từ chối', tone: 'warning' },
  REPAIRED: { label: 'Đã sửa xong', tone: 'success' },
} as const;

/** API-215/217 projection only. Routing and old public updates grant no milestone. */
export function publishedRepairProgress(progress: OwnReportDto['repairProgress']) {
  if (!progress || typeof progress.publishedAt !== 'string' || !Number.isFinite(Date.parse(progress.publishedAt))) return null;
  switch (progress.status) {
    case 'NOT_STARTED': return { label: 'Chưa sửa', tone: 'secondary' as const, publishedAt: progress.publishedAt };
    case 'IN_PROGRESS': return { label: 'Đang sửa', tone: 'info' as const, publishedAt: progress.publishedAt };
    case 'ACCEPTED': return { label: 'Đã nghiệm thu', tone: 'success' as const, publishedAt: progress.publishedAt };
    default: return null;
  }
}

export type ReporterHomeProgressTone = 'warning' | 'success' | 'info' | 'secondary';

export interface ReporterHomeReportProgress {
  label: string;
  tone: ReporterHomeProgressTone;
  needsSupplement: boolean;
  ratio: number | null;
  publicStatus?: ReporterPublicStatus;
}

export interface ReporterHomeSummary {
  total: number;
  completedCount: number;
  needsSupplementCount: number;
  inProgressCount: number;
  unknownStatusCount: number;
  completionRatio: number;
  supplementReports: { report: OwnReportDto; requestId: string }[];
}

export function isReportCompleted(
  report: ReportStatusSource,
  m13?: ReporterProgressResponseDto | null,
): boolean {
  return reporterPublicStatus(report, m13) === 'REPAIRED';
}

export function reportNeedsSupplement(m13?: ReporterProgressResponseDto | null): boolean {
  return Boolean(m13?.supplementRequest?.requestId);
}

export function isReportInProgress(
  report: ReportStatusSource,
  m13?: ReporterProgressResponseDto | null,
): boolean {
  const status = reporterPublicStatus(report, m13);
  return status === 'PROCESSING' || status === 'ACCEPTED';
}

export function deriveHomeReportProgress(
  report: ReportStatusSource,
  m13?: ReporterProgressResponseDto | null,
): ReporterHomeReportProgress {
  const publicStatus = reporterPublicStatus(report, m13);
  return {
    ...(publicStatus ? publicStatusAppearance[publicStatus] : { label: 'Chưa xác định', tone: 'secondary' }),
    publicStatus,
    needsSupplement: m13?.reportId === report.id && reportNeedsSupplement(m13),
    ratio: publicStatus === 'REPAIRED' ? 1 : null,
  };
}

/**
 * Computes honest overview counts from loaded reports and M13 progress responses.
 */
export function summarizeReporterReports(
  reports: readonly OwnReportDto[],
  progressById: Readonly<Record<string, ReporterProgressResponseDto | undefined>>,
): ReporterHomeSummary {
  let completedCount = 0;
  let inProgressCount = 0;
  let unknownStatusCount = 0;
  const supplementReports: { report: OwnReportDto; requestId: string }[] = [];

  for (const report of reports) {
    const m13 = progressById[report.id] ?? null;
    if (m13?.reportId === report.id && m13.supplementRequest?.requestId) {
      supplementReports.push({ report, requestId: m13.supplementRequest.requestId });
    }
    const status = reporterPublicStatus(report, m13);
    if (status === 'REPAIRED') {
      completedCount++;
    } else if (status === 'PROCESSING' || status === 'ACCEPTED') {
      inProgressCount++;
    } else if (!status) {
      unknownStatusCount++;
    }
  }

  const total = reports.length;
  return {
    total,
    completedCount,
    needsSupplementCount: supplementReports.length,
    inProgressCount,
    unknownStatusCount,
    completionRatio: total > 0 ? completedCount / total : 0,
    supplementReports,
  };
}
