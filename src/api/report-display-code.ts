/**
 * Mã rút gọn CHỈ để người dân dễ nhớ/đọc trên UI (XXXXXXX).
 * Mọi thao tác vẫn dùng reportId đầy đủ; không phải định danh wire.
 */
import { displayCode } from '../utils/display-code';
export function reporterReportCode(reportId?: string | null, peers: readonly string[] = []): string {
  if (!reportId || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(reportId)) return '';
  return displayCode(reportId, { peers, empty: 'Chưa có mã phản ánh' });
}
