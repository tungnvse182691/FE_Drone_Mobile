import type { MobileNotificationMetadata } from '../../api/notificationsApi';

export type CrewNoticeAppearance = 'assigned' | 'ended' | 'review' | 'revision' | 'confirmed' | 'overdue' | 'general';

const noticeCopy = [
  {
    eventCodes: ['field.task.assigned.v1', 'repair.work.assigned.v1'],
    legacyMessage: 'A task has been assigned. Open the protected task to review its current scope.',
    title: 'Nhiệm vụ được giao',
    body: 'Mở nhiệm vụ để xem phạm vi công việc hiện tại.',
    appearance: 'assigned',
  },
  {
    eventCodes: ['field.task.assignment_ended.v1'],
    legacyMessage: 'Your measurement task was reassigned. Your assignment has ended.',
    title: 'Đã kết thúc lượt giao',
    body: 'Nhiệm vụ đo kiểm đã được luân chuyển. Lượt phân công của bạn đã kết thúc.',
    appearance: 'ended',
  },
  {
    eventCodes: ['field.task.submitted.v1', 'repair.work.submitted.v1'],
    legacyMessage: 'A task submission is awaiting project manager review.',
    title: 'Hồ sơ chờ xét duyệt',
    body: 'Hồ sơ đã nộp đang chờ quản lý dự án xem xét.',
    appearance: 'review',
  },
  {
    eventCodes: ['field.task.supplement_requested.v1', 'repair.work.rework_requested.v1'],
    legacyMessage: 'A task requires additional evidence or rework. Open the protected task for details.',
    title: 'Cần bổ sung hoặc làm lại',
    body: 'Mở nhiệm vụ để xem yêu cầu bổ sung hồ sơ hoặc làm lại.',
    appearance: 'revision',
  },
  {
    eventCodes: ['repair.work.fast_track_confirmed.v1'],
    legacyMessage: 'The project manager has confirmed fast-track work. This information does not request normal-mode approval.',
    title: 'Đã xác nhận sửa nhanh',
    body: 'Quản lý dự án đã xác nhận công việc sửa nhanh. Thông báo này không yêu cầu phê duyệt theo chế độ thường.',
    appearance: 'confirmed',
  },
  {
    eventCodes: ['deadline.breached.v1'],
    legacyMessage: 'A business deadline has passed. This notification does not approve or close any work.',
    title: 'Đã quá hạn xử lý',
    body: 'Thời hạn xử lý đã qua. Thông báo không phê duyệt hay đóng công việc.',
    appearance: 'overdue',
  },
] satisfies Array<{ eventCodes: string[]; legacyMessage: string; title: string; body: string; appearance: CrewNoticeAppearance }>;

/** Legacy templates supply display copy only. Routing uses the protected scope. */
export function crewNotificationPresentation(message: string, metadata?: MobileNotificationMetadata | null) {
  const eventCode = metadata?.eventCode;
  const copy = noticeCopy.find(notice => eventCode
    ? notice.eventCodes.includes(eventCode)
    : notice.legacyMessage === message);
  if (!copy) return { title: 'Thông báo nhiệm vụ', body: message, appearance: 'general' as const };
  const { title, body, appearance } = copy;
  return { title, body: copy.legacyMessage === message ? body : message, appearance };
}
