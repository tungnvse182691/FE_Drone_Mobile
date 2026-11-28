/** Display-only translations of generic messages at BE 447093d.
 * Never use message text to resolve a task, permission or navigation target.
 * Custom/future messages stay intact; only exact templates are translated.
 */
export type CrewNoticeAppearance = 'assigned' | 'ended' | 'review' | 'revision' | 'confirmed' | 'overdue' | 'general';

export function crewNotificationPresentation(message: string): { title: string; body: string; appearance: CrewNoticeAppearance } {
  switch (message) {
    case 'A task has been assigned. Open the protected task to review its current scope.':
      return { title: 'Nhiệm vụ được giao', body: 'Mở nhiệm vụ để xem phạm vi công việc hiện tại.', appearance: 'assigned' };
    case 'Your measurement task was reassigned. Your assignment has ended.':
      return { title: 'Đã kết thúc lượt giao', body: 'Nhiệm vụ đo kiểm đã được luân chuyển. Lượt phân công của bạn đã kết thúc.', appearance: 'ended' };
    case 'A task submission is awaiting project manager review.':
      return { title: 'Hồ sơ chờ xét duyệt', body: 'Hồ sơ đã nộp đang chờ quản lý dự án xem xét.', appearance: 'review' };
    case 'A task requires additional evidence or rework. Open the protected task for details.':
      return { title: 'Cần bổ sung hoặc làm lại', body: 'Mở nhiệm vụ để xem yêu cầu bổ sung hồ sơ hoặc làm lại.', appearance: 'revision' };
    case 'The project manager has confirmed fast-track work. This information does not request normal-mode approval.':
      return { title: 'Đã xác nhận sửa nhanh', body: 'Quản lý dự án đã xác nhận công việc sửa nhanh. Thông báo này không yêu cầu phê duyệt theo chế độ thường.', appearance: 'confirmed' };
    case 'A business deadline has passed. This notification does not approve or close any work.':
      return { title: 'Đã quá hạn xử lý', body: 'Thời hạn xử lý đã qua. Thông báo không phê duyệt hay đóng công việc.', appearance: 'overdue' };
    default:
      return { title: 'Thông báo nhiệm vụ', body: message, appearance: 'general' };
  }
}
