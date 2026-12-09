/**
 * Mã rút gọn CHỈ để người dân dễ nhớ/đọc trên UI (#HH-XXXXXXX).
 * Mọi thao tác vẫn dùng reportId đầy đủ; không phải định danh wire.
 */
import { displayCode } from '../utils/display-code';
export function reporterReportCode(reportId?: string | null, peers: readonly string[] = []): string {
  return displayCode(reportId, { prefix: '#HH', peers, empty: 'Chưa có mã phản ánh' });
}
