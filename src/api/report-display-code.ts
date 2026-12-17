/**
 * Mã rút gọn CHỈ để người dân dễ nhớ/đọc trên UI (#HH-XXXXXXX).
 * Mọi thao tác vẫn dùng reportId đầy đủ; không phải định danh wire.
 */
import { displayCode } from '../utils/display-code';
export function reporterReportCode(reportId?: string | null, peers: readonly string[] = []): string {
  return displayCode(reportId, { prefix: '#HH', peers, empty: 'Chưa có mã phản ánh' });
}

/** PM13: Hiển thị mã 5 ký tự từ BE (`reportCode`). Khi vắng mã, dùng nhãn nghiệp vụ và không cắt UUID. */
export function reporterDisplayLabel(reportCode?: string | null, fallback = 'Phản ánh hiện trường'): string {
  const code = typeof reportCode === 'string' ? reportCode.trim() : '';
  return code || fallback;
}
