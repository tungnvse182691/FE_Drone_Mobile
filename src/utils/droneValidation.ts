/**
 * Shared Drone Operator client-side validation helpers aligned with BE:
 * - SurveyAssignment.NormalizeOptional (1..1000 chars after trim)
 * - UploadService.IsValidCreate + StoredFile.Create (1..255 chars, no path separators or invalid filename chars)
 */
export const DRONE_DECLINE_REASON_MAX = 1000;
export const DRONE_UPLOAD_FILENAME_MAX = 255;

/** Vietnamese inline message for a decline reason, or null when valid. */
export function droneDeclineReasonMessage(reason: string, reportEmpty = true): string | null {
  const length = reason.trim().length;
  if (length === 0) return reportEmpty ? 'Cần nhập lý do từ chối thực tế (không chỉ khoảng trắng).' : null;
  return length > DRONE_DECLINE_REASON_MAX
    ? `Lý do tối đa ${DRONE_DECLINE_REASON_MAX} ký tự (đang ${length}). Hãy rút gọn, ứng dụng không tự cắt nội dung.`
    : null;
}

const INVALID_FILENAME_CHARS = /[\x00-\x1f<>:"/\\|?*]/;

/**
 * Validate a selected upload file name (NOT the Android content:// or file:// URI)
 * against BE StoredFile.Create and UploadService.IsValidCreate rules.
 */
export function droneUploadFileNameError(fileName: string | null | undefined): string | null {
  if (typeof fileName !== 'string') return 'Tên tệp không hợp lệ. Chọn lại tệp từ thiết bị.';
  const trimmed = fileName.trim();
  if (!trimmed) return 'Tên tệp không được để trống.';
  if (fileName.length > DRONE_UPLOAD_FILENAME_MAX || trimmed.length > DRONE_UPLOAD_FILENAME_MAX)
    return `Tên tệp tối đa ${DRONE_UPLOAD_FILENAME_MAX} ký tự (đang ${fileName.length}). Hãy đổi tên tệp ngắn hơn rồi chọn lại.`;
  if (trimmed === '.' || trimmed === '..' || trimmed.includes('..') && (trimmed.includes('/') || trimmed.includes('\\')) || INVALID_FILENAME_CHARS.test(fileName))
    return 'Tên tệp không được chứa đường dẫn hoặc ký tự đặc biệt (/ \\ : * ? " < > |). Hãy đổi tên tệp rồi chọn lại.';
  return null;
}
