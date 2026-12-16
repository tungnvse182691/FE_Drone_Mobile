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

export function reporterPublicStatus(report: Pick<OwnReportDto, 'publicStatus'>, m13?: ReporterProgressResponseDto | null) {
  return readReporterPublicStatus(report.publicStatus) ?? readReporterPublicStatus(m13?.publicStatus);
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
  completionRatio: number;
  supplementReports: { report: OwnReportDto; requestId: string }[];
}

export function isReportCompleted(
  report: Pick<OwnReportDto, 'repairProgress' | 'publicStatus'>,
  m13?: ReporterProgressResponseDto | null,
): boolean {
  const status = reporterPublicStatus(report, m13);
  if (status) return status === 'REPAIRED';
  if (m13) return m13.total > 0 && m13.completed === m13.total && m13.complete;
  return publishedRepairProgress(report.repairProgress)?.tone === 'success';
}

export function reportNeedsSupplement(m13?: ReporterProgressResponseDto | null): boolean {
  return Boolean(m13?.supplementRequest?.requestId);
}

export function isReportInProgress(
  report: Pick<OwnReportDto, 'repairProgress' | 'publicStatus'>,
  m13?: ReporterProgressResponseDto | null,
): boolean {
  const status = reporterPublicStatus(report, m13);
  return status ? status === 'PROCESSING' || status === 'ACCEPTED' : Boolean(m13) && !isReportCompleted(report, m13);
}

/**
 * Derives honest per-report progress text and tone for Home/Track rows from real M13 + M12 data.
 * Never fabricates ratios or supplement requests when data is absent.
 */
export function deriveHomeReportProgress(
  report: Pick<OwnReportDto, 'routingStatus' | 'repairProgress' | 'publicStatus'>,
  m13?: ReporterProgressResponseDto | null,
): ReporterHomeReportProgress {
  const publicStatus = reporterPublicStatus(report, m13);
  if (publicStatus) return {
    ...publicStatusAppearance[publicStatus], publicStatus,
    needsSupplement: reportNeedsSupplement(m13),
    ratio: publicStatus === 'REPAIRED' ? 1 : null,
  };
  if (m13?.supplementRequest?.requestId) {
    return {
      label: 'Cần bổ sung',
      tone: 'warning',
      needsSupplement: true,
      ratio: null,
    };
  }
  if (m13 && m13.total > 0 && m13.completed >= 0 && m13.completed <= m13.total) {
    return {
      label: `${m13.completed}/${m13.total} hoàn tất`,
      tone: isReportCompleted(report, m13) ? 'success' : 'info',
      needsSupplement: false,
      ratio: m13.completed / m13.total,
    };
  }
  const published = publishedRepairProgress(report.repairProgress);
  if (published) {
    return {
      label: published.label,
      tone: published.tone,
      needsSupplement: false,
      ratio: published.tone === 'success' ? 1 : null,
    };
  }
  if (report.routingStatus === 'ASSIGNED') {
    return {
      label: 'Đã phân tuyến',
      tone: 'info',
      needsSupplement: false,
      ratio: null,
    };
  }
  if (report.routingStatus === 'UNASSIGNED') {
    return {
      label: 'Đang tiếp nhận',
      tone: 'secondary',
      needsSupplement: false,
      ratio: null,
    };
  }
  return {
    label: 'Chưa có cập nhật tiến độ',
    tone: 'secondary',
    needsSupplement: false,
    ratio: null,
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
  const supplementReports: { report: OwnReportDto; requestId: string }[] = [];

  for (const report of reports) {
    const m13 = progressById[report.id] ?? null;
    if (m13?.supplementRequest?.requestId) {
      supplementReports.push({ report, requestId: m13.supplementRequest.requestId });
    } else if (isReportCompleted(report, m13)) {
      completedCount++;
    } else if (isReportInProgress(report, m13)) {
      inProgressCount++;
    }
  }

  const total = reports.length;
  return {
    total,
    completedCount,
    needsSupplementCount: supplementReports.length,
    inProgressCount,
    completionRatio: total > 0 ? completedCount / total : 0,
    supplementReports,
  };
}
