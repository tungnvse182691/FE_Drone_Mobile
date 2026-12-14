import type { AxiosError } from 'axios';
import { apiClient } from './client';
import { parseProblemDetails } from './problemDetails';
import { uuidv4 } from '../utils/uuid';

export interface MyProfileDto {
  id: string;
  displayName: string;
  role: string;
  version: string;
}

export interface MyPhoneNumberDto {
  phoneNumber: string | null;
  phoneNumberConfirmed: boolean;
  version?: string | null;
}

export interface EtagResult<T> {
  data: T;
  etag: string | null;
}

export interface SequentialProfileSaveInput {
  initialEtag: string;
  currentDisplayName: string;
  nextDisplayName: string;
  currentPhoneNumber: string;
  nextPhoneNumber: string;
  displayNameKey?: string;
  phoneNumberKey?: string;
}

export interface SequentialProfileSaveResult {
  ok: boolean;
  partial: boolean;
  savedDisplayName: boolean;
  savedPhoneNumber: boolean;
  latestEtag: string | null;
  displayName: string;
  phoneNumber: string;
  errorStatus?: number;
  errorCode?: string;
  message?: string;
}

const PHONE_PATTERN = /^\+?[0-9]{7,15}$/;

function readEtag(headers: unknown, fallbackVersion?: string | null): string | null {
  if (headers && typeof headers === 'object') {
    const h = headers as Record<string, unknown> & { get?: (name: string) => unknown };
    const raw = typeof h.get === 'function' ? h.get('etag') : (h.etag ?? h.ETag);
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
  }
  if (typeof fallbackVersion === 'string' && fallbackVersion.trim()) {
    const v = fallbackVersion.trim();
    return v.startsWith('"') && v.endsWith('"') ? v : `"${v}"`;
  }
  return null;
}

export function formatStrongEtag(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  return trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed : `"${trimmed}"`;
}

function classifyProfileError(err: unknown): { status?: number; code: string; message: string } {
  const axErr = err as AxiosError | undefined;
  const status = axErr?.response?.status;
  const parsed = parseProblemDetails(axErr?.response?.data);
  const code = parsed.code ?? (status === 412 ? 'concurrency_conflict' : status === 428 ? 'precondition_required' : 'profile_update_failed');
  if (status === 412) {
    return { status, code, message: 'Hồ sơ đã thay đổi trên thiết bị khác. Vui lòng tải lại trước khi lưu.' };
  }
  if (status === 428) {
    return { status, code, message: 'Thiếu mã phiên bản hồ sơ (If-Match). Vui lòng tải lại hồ sơ và thử lại.' };
  }
  if (status === 403) {
    return { status, code, message: 'Tài khoản không có quyền cập nhật thông tin này.' };
  }
  if (status === 400) {
    return { status, code, message: 'Thông tin hồ sơ không hợp lệ. Kiểm tra tên hiển thị và số điện thoại.' };
  }
  return { status, code, message: 'Chưa thể cập nhật hồ sơ lúc này. Vui lòng kiểm tra kết nối và thử lại.' };
}

export async function getMyProfileReal(): Promise<EtagResult<MyProfileDto>> {
  const response = await apiClient.get<MyProfileDto>('/me');
  return {
    data: response.data,
    etag: readEtag(response.headers, response.data?.version),
  };
}

export async function getMyPhoneNumberReal(): Promise<EtagResult<MyPhoneNumberDto>> {
  const response = await apiClient.get<MyPhoneNumberDto>('/me/phone-number');
  return {
    data: response.data,
    etag: readEtag(response.headers, response.data?.version),
  };
}

export async function updateMyDisplayNameReal(
  displayName: string,
  ifMatch: string,
  idempotencyKey = uuidv4(),
): Promise<EtagResult<MyProfileDto>> {
  const strongEtag = formatStrongEtag(ifMatch);
  if (!strongEtag) throw Object.assign(new Error('precondition_required'), { response: { status: 428, data: { code: 'precondition_required' } } });
  const response = await apiClient.patch<MyProfileDto>(
    '/me',
    { displayName: displayName.trim() },
    { headers: { 'If-Match': strongEtag, 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtag(response.headers, response.data?.version),
  };
}

export async function updateMyPhoneNumberReal(
  phoneNumber: string,
  ifMatch: string,
  idempotencyKey = uuidv4(),
): Promise<{ etag: string | null }> {
  const strongEtag = formatStrongEtag(ifMatch);
  if (!strongEtag) throw Object.assign(new Error('precondition_required'), { response: { status: 428, data: { code: 'precondition_required' } } });
  const response = await apiClient.patch(
    '/me/phone-number',
    { phoneNumber: phoneNumber.trim() },
    { headers: { 'If-Match': strongEtag, 'Idempotency-Key': idempotencyKey } },
  );
  return { etag: readEtag(response.headers) };
}

/**
 * Shared profile save flow across Crew, Reporter, and Drone Operator:
 * - Saves displayName and/or phoneNumber sequentially.
 * - Mandatory GET refresh of version/ETag after saving the first field before patching the second.
 * - Reports explicit partial-save state if the second PATCH fails (412, 428, 400, network).
 */
export async function saveMyProfileSequential(
  input: SequentialProfileSaveInput,
): Promise<SequentialProfileSaveResult> {
  const nextName = input.nextDisplayName.trim();
  const prevName = input.currentDisplayName.trim();
  const nextPhone = input.nextPhoneNumber.trim();
  const prevPhone = input.currentPhoneNumber.trim();

  const nameChanged = nextName !== prevName;
  const phoneChanged = nextPhone !== prevPhone;

  if (!nameChanged && !phoneChanged) {
    return {
      ok: true,
      partial: false,
      savedDisplayName: false,
      savedPhoneNumber: false,
      latestEtag: formatStrongEtag(input.initialEtag),
      displayName: prevName,
      phoneNumber: prevPhone,
    };
  }

  if (nameChanged && (!nextName || nextName.length > 200)) {
    return {
      ok: false,
      partial: false,
      savedDisplayName: false,
      savedPhoneNumber: false,
      latestEtag: formatStrongEtag(input.initialEtag),
      displayName: prevName,
      phoneNumber: prevPhone,
      errorStatus: 400,
      errorCode: 'validation_error',
      message: 'Tên hiển thị phải từ 1 đến 200 ký tự.',
    };
  }

  if (phoneChanged && !PHONE_PATTERN.test(nextPhone)) {
    return {
      ok: false,
      partial: false,
      savedDisplayName: false,
      savedPhoneNumber: false,
      latestEtag: formatStrongEtag(input.initialEtag),
      displayName: prevName,
      phoneNumber: prevPhone,
      errorStatus: 400,
      errorCode: 'validation_error',
      message: 'Số điện thoại cần từ 7 đến 15 chữ số, có thể bắt đầu bằng dấu +.',
    };
  }

  let currentEtag = formatStrongEtag(input.initialEtag);
  if (!currentEtag) {
    return {
      ok: false,
      partial: false,
      savedDisplayName: false,
      savedPhoneNumber: false,
      latestEtag: null,
      displayName: prevName,
      phoneNumber: prevPhone,
      errorStatus: 428,
      errorCode: 'precondition_required',
      message: 'Thiếu mã phiên bản hồ sơ (If-Match). Vui lòng tải lại hồ sơ.',
    };
  }

  let savedDisplayName = false;
  let savedPhoneNumber = false;
  let finalDisplayName = prevName;
  let finalPhoneNumber = prevPhone;

  if (nameChanged) {
    try {
      const nameRes = await updateMyDisplayNameReal(nextName, currentEtag, input.displayNameKey ?? uuidv4());
      savedDisplayName = true;
      finalDisplayName = nameRes.data?.displayName ?? nextName;
      currentEtag = nameRes.etag ?? currentEtag;
    } catch (err) {
      const info = classifyProfileError(err);
      return {
        ok: false,
        partial: false,
        savedDisplayName: false,
        savedPhoneNumber: false,
        latestEtag: currentEtag,
        displayName: finalDisplayName,
        phoneNumber: finalPhoneNumber,
        errorStatus: info.status,
        errorCode: info.code,
        message: info.message,
      };
    }

    if (phoneChanged) {
      try {
        const refreshedPhone = await getMyPhoneNumberReal();
        currentEtag = refreshedPhone.etag ?? currentEtag;
      } catch (err) {
        const info = classifyProfileError(err);
        return {
          ok: false,
          partial: true,
          savedDisplayName: true,
          savedPhoneNumber: false,
          latestEtag: currentEtag,
          displayName: finalDisplayName,
          phoneNumber: finalPhoneNumber,
          errorStatus: info.status,
          errorCode: info.code,
          message: `Đã lưu tên hiển thị nhưng chưa lấy được phiên bản mới để cập nhật số điện thoại. ${info.message}`,
        };
      }
    }
  }

  if (phoneChanged) {
    try {
      const phoneRes = await updateMyPhoneNumberReal(nextPhone, currentEtag, input.phoneNumberKey ?? uuidv4());
      savedPhoneNumber = true;
      finalPhoneNumber = nextPhone;
      currentEtag = phoneRes.etag ?? currentEtag;
      if (!phoneRes.etag) {
        try {
          const refreshed = await getMyProfileReal();
          currentEtag = refreshed.etag ?? currentEtag;
        } catch {
          // Best-effort ETag refresh after 204 success.
        }
      }
    } catch (err) {
      const info = classifyProfileError(err);
      return {
        ok: false,
        partial: savedDisplayName,
        savedDisplayName,
        savedPhoneNumber: false,
        latestEtag: currentEtag,
        displayName: finalDisplayName,
        phoneNumber: finalPhoneNumber,
        errorStatus: info.status,
        errorCode: info.code,
        message: savedDisplayName
          ? `Đã lưu tên hiển thị nhưng cập nhật số điện thoại thất bại. ${info.message}`
          : info.message,
      };
    }
  }

  return {
    ok: true,
    partial: false,
    savedDisplayName,
    savedPhoneNumber,
    latestEtag: currentEtag,
    displayName: finalDisplayName,
    phoneNumber: finalPhoneNumber,
  };
}
