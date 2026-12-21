import type { OwnReportDto } from './reporterApi';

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

/** Routing describes project assignment only. It never implies repair or a request for evidence. */
export function reporterRouting(status: OwnReportDto['routingStatus']) {
  switch (status) {
    case 'ASSIGNED': return { label: 'Đã phân tuyến', icon: 'route' as const, assigned: true };
    case 'UNASSIGNED': return { label: 'Chưa phân tuyến', icon: 'schedule' as const, assigned: false };
    default: return { label: 'Chưa có thông tin phân tuyến', icon: 'help-outline' as const, assigned: false };
  }
}
