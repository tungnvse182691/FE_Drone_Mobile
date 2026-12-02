import { parseProblemDetails } from './problemDetails';

// DateTimeOffset can serialize seven fractional digits and uses +00:00 for UTC.
export function parseOtpExpiry(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const utc = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,7}))?(?:Z|\+00:00)$/.exec(value);
  if (!utc) return null;
  const milliseconds = (utc[2] ?? '').padEnd(3, '0').slice(0, 3);
  const canonical = `${utc[1]}.${milliseconds}Z`;
  const parsed = Date.parse(canonical);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === canonical ? parsed : null;
}

export function otpDeadlines(expiresAt: number, resendAfterSeconds: number, sentAt: number, receivedAt: number, serverDate: unknown) {
  const parsedDate = typeof serverDate === 'string' ? Date.parse(serverDate) : NaN;
  const elapsed = Math.max(0, receivedAt - sentAt);
  // HTTP Date is rounded to seconds. Allow for that and the measured response delay.
  const serverNow = (Number.isFinite(parsedDate) ? parsedDate + 1000 : receivedAt) + elapsed;
  return {
    expiresAtMs: receivedAt + (expiresAt - serverNow),
    resendAtMs: receivedAt + resendAfterSeconds * 1000,
  };
}

export function routeOtpDeadline(value: unknown): number | null {
  if (typeof value !== 'string' || !/^-?\d+$/.test(value)) return null;
  const time = Number(value);
  return Number.isSafeInteger(time) ? time : null;
}

const OTP_PROBLEMS = {
  '400/registration_otp_invalid': ['invalid', 'Mã xác thực không đúng. Hãy kiểm tra mã mới nhất trong email.'],
  '400/validation_error': ['validation', 'Thông tin hoặc định dạng chưa hợp lệ. Vui lòng kiểm tra lại.'],
  '404/not_found': ['missing', 'Phiên xác thực không còn hợp lệ. Vui lòng đăng ký lại.'],
  '409/registration_intent_consumed': ['consumed', 'Phiên xác thực đã được sử dụng. Nếu đã xác thực email, hãy đăng nhập.'],
  '410/registration_otp_expired': ['expired', 'Mã xác thực đã hết hạn. Hãy đăng ký lại bằng email và mật khẩu ban đầu.'],
  '429/registration_otp_attempts_exceeded': ['attempts', 'Đã quá giới hạn số lần xác thực. Hãy yêu cầu mã mới khi có thể gửi lại.'],
  '429/validation_error': ['rate', 'Đã có quá nhiều yêu cầu. Vui lòng chờ rồi thử lại.'],
  '409/duplicate_request': ['conflict', 'Yêu cầu xung đột. Giữ nguyên nội dung để đối soát yêu cầu ban đầu.'],
  '409/identity_email_conflict': ['identity', 'Chưa thể hoàn tất yêu cầu với thông tin này. Vui lòng kiểm tra rồi thử lại.'],
  '503/internal_error': ['delivery', 'Dịch vụ gửi mã xác thực đang gián đoạn. Kết quả yêu cầu chưa được xác nhận.'],
} as const;

export function reporterOtpProblem(error: unknown, now = Date.now()) {
  const response = (error as { response?: { status?: number; data?: unknown; headers?: Record<string, unknown> } })?.response;
  const problem = parseProblemDetails(response?.data);
  const key = `${response?.status}/${problem.code}` as keyof typeof OTP_PROBLEMS;
  const [kind, message] = key in OTP_PROBLEMS ? OTP_PROBLEMS[key] :
    ['unknown', 'Kết quả chưa được xác nhận. Vui lòng thử lại với cùng yêu cầu.'] as const;
  const correlationId = problem.correlationId ?? response?.headers?.['x-correlation-id'];
  const reference = typeof correlationId === 'string' && /^[A-Za-z0-9._:-]{1,80}$/.test(correlationId)
    ? ` Mã đối soát: ${correlationId}.`
    : '';
  const retryAfter = response?.headers?.['retry-after'];
  const rawDate = response?.headers?.date;
  const date = typeof rawDate === 'string' ? Date.parse(rawDate) : NaN;
  const retryDate = typeof retryAfter === 'string' ? Date.parse(retryAfter) : NaN;
  const seconds = /^\d+$/.test(String(retryAfter)) ? Number(retryAfter) : NaN;
  let retryAt: number | null = null;
  if (kind === 'rate') {
    if (Number.isSafeInteger(seconds)) retryAt = now + seconds * 1000;
    else if (Number.isFinite(retryDate)) retryAt = now + Math.max(0, retryDate - (Number.isFinite(date) ? date : now));
  }
  return { kind, message: message + reference, retryAt: Number.isSafeInteger(retryAt) ? retryAt : null };
}
