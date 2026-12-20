import type { MobileNotificationMetadata } from '../../api/notificationsApi';

export type CrewNoticeAppearance = 'assigned' | 'ended' | 'review' | 'revision' | 'confirmed' | 'overdue' | 'general';

const noticeCopy = [
  {
    eventCodes: ['field.point.supplement_requested.v1'],
    legacyMessage: 'PM yêu cầu bổ sung hồ sơ của một điểm sửa. Không gia hạn quyền thi công.',
    title: 'Điểm sửa cần bổ sung',
    body: 'Quản lý dự án yêu cầu bổ sung hồ sơ điểm sửa. Thời hạn thi công vẫn giữ nguyên.',
    appearance: 'revision',
  },
  {
    eventCodes: ['field.point.stopped.v1'],
    legacyMessage: 'PM stopped this execution. Preserve all performed-work facts; do not resume under the old start.',
    title: 'Dừng thi công tại điểm sửa',
    body: 'Quản lý dự án đã yêu cầu dừng. Giữ lại hồ sơ công việc đã thực hiện và không tiếp tục theo lượt thi công cũ.',
    appearance: 'ended',
  },
  {
    eventCodes: ['field.point.result_rejected.v1'],
    legacyMessage: 'PM rejected this result. Open its protected history; no new execution is authorized.',
    title: 'Kết quả điểm sửa chưa được chấp nhận',
    body: 'Xem lịch sử điểm sửa để biết chi tiết. Bạn chưa được phép thi công lại.',
    appearance: 'revision',
  },
  {
    eventCodes: ['field.point.disposition.v1'],
    legacyMessage: 'PM recorded a non-success disposition. Any NORMAL continuation requires its own approval and assignment.',
    title: 'Điểm sửa chưa đạt yêu cầu',
    body: 'Để tiếp tục theo quy trình thông thường, cần có phê duyệt và phân công riêng.',
    appearance: 'review',
  },
  {
    eventCodes: ['field.observation.reviewed.v1'],
    legacyMessage: 'PM đã xem xét hoặc điều chỉnh liên kết nguồn hiện trường; mở hồ sơ để xem chi tiết.',
    title: 'Ghi nhận hiện trường có quyết định mới',
    body: 'Quản lý dự án đã xem xét hoặc điều chỉnh liên kết của ghi nhận hiện trường.',
    appearance: 'review',
  },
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
