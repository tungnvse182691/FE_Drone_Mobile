import type { AxiosError } from 'axios';
import { apiClient } from './client';
import { parseProblemDetails } from './problemDetails';
import { passwordSessionIdentity } from './authApi';
import { useAuthStore } from '../store/auth';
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
  /** Optional override for tests; defaults to live auth store session scope across all 3 Mobile roles. */
  getSessionScope?: () => string | null;
}

export interface SequentialProfileSaveResult {
  ok: boolean;
  partial: boolean;
  savedDisplayName: boolean;
  savedPhoneNumber: boolean;
  latestEtag: string | null;
  displayName: string;
  phoneNumber: string;
  idempotencyKeys?: {
    displayNameKey: string;
    phoneNumberKey: string;
  };
  uncertainStep?: 'displayName' | 'phoneNumber' | null;
  errorStatus?: number;
  errorCode?: string;
  message?: string;
}

const PHONE_PATTERN = /^\+?[0-9]{7,15}$/;
const inFlightProfileSaves = new Set<string>();

function readDefaultSessionScope(): string | null {
  const s = useAuthStore.getState();
  const scope = passwordSessionIdentity(s.token);
  const env = apiClient.defaults.baseURL ?? '';
  if (
    !s.user ||
    !scope ||
    (s.status !== 'AUTHENTICATED' && s.status !== 'REFRESHING') ||
    s.user.must_change_password
  ) {
    return null;
  }
  return JSON.stringify([env, s.user.id, s.user.role_code, scope]);
}

function readEtag(headers: unknown, fallbackVersion?: string | null): string | null {
  if (headers && typeof headers === 'object') {
    const h = headers as Record<string, unknown> & { get?: (name: string) => unknown };
    const raw = typeof h.get === 'function' ? h.get('etag') : (h.etag ?? h.ETag);
    if (typeof raw === 'string' && raw.trim()) return formatStrongEtag(raw);
  }
  if (typeof fallbackVersion === 'string' && fallbackVersion.trim()) {
    return formatStrongEtag(fallbackVersion);
  }
  return null;
}

export function formatStrongEtag(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  return trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed : `"${trimmed}"`;
}

function isUncertainTransportError(err: unknown): boolean {
  const axErr = err as AxiosError | undefined;
  const status = axErr?.response?.status;
  if (axErr?.code === 'auth_session_changed') return false;
  if (status === undefined) return true;
  return status >= 500;
}

function classifyProfileError(err: unknown): { status?: number; code: string; message: string; uncertain: boolean } {
  const axErr = err as AxiosError | undefined;
  if (axErr?.code === 'auth_session_changed') {
    return {
      code: 'session_changed',
      message: 'Phiên đăng nhập đã thay đổi. Vui lòng tải lại hồ sơ.',
      uncertain: false,
    };
  }
  const status = axErr?.response?.status;
  const parsed = parseProblemDetails(axErr?.response?.data);
  if (isUncertainTransportError(err)) {
    return {
      status,
      code: 'uncertain_outcome',
      message: 'Mất phản hồi từ máy chủ khi lưu hồ sơ. Vui lòng tải lại hồ sơ để kiểm tra kết quả trước khi thử lại với cùng khóa thao tác.',
      uncertain: true,
    };
  }
  const code = parsed.code ?? (status === 412 ? 'concurrency_conflict' : status === 428 ? 'precondition_required' : 'profile_update_failed');
  if (status === 412) {
    return { status, code, message: 'Hồ sơ đã thay đổi trên thiết bị khác. Vui lòng tải lại trước khi lưu.', uncertain: false };
  }
  if (status === 428) {
    return { status, code, message: 'Thiếu mã phiên bản hồ sơ (If-Match). Vui lòng tải lại hồ sơ và thử lại.', uncertain: false };
  }
  if (status === 403) {
    return { status, code, message: 'Tài khoản không có quyền cập nhật thông tin này.', uncertain: false };
  }
  if (status === 400) {
    return { status, code, message: 'Thông tin hồ sơ không hợp lệ. Kiểm tra tên hiển thị và số điện thoại.', uncertain: false };
  }
  return { status, code, message: 'Chưa thể cập nhật hồ sơ lúc này. Vui lòng kiểm tra kết nối và thử lại.', uncertain: false };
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
 * - Prevents concurrent overlapping writes per session (fail-closed profile_save_in_progress).
 * - Checks live session scope before start and after every await (never leaks writes across login/logout).
 * - Refreshes ETag between displayName and phoneNumber PATCHes; fails closed if refreshed ETag is missing.
 * - Preserves step Idempotency-Keys and surfaces uncertainStep on lost response / 5xx without advancing.
 */
export async function saveMyProfileSequential(
  input: SequentialProfileSaveInput,
): Promise<SequentialProfileSaveResult> {
  const nextName = input.nextDisplayName.trim();
  const prevName = input.currentDisplayName.trim();
  const nextPhone = input.nextPhoneNumber.trim();
  const prevPhone = input.currentPhoneNumber.trim();

  const displayNameKey = input.displayNameKey ?? uuidv4();
  const phoneNumberKey = input.phoneNumberKey ?? uuidv4();
  const idempotencyKeys = { displayNameKey, phoneNumberKey };

  const readScope = input.getSessionScope ?? readDefaultSessionScope;
  const initialScope = readScope();
  if (!initialScope) {
    return {
      ok: false,
      partial: false,
      savedDisplayName: false,
      savedPhoneNumber: false,
      latestEtag: formatStrongEtag(input.initialEtag),
      displayName: prevName,
      phoneNumber: prevPhone,
      idempotencyKeys,
      uncertainStep: null,
      errorCode: 'session_changed',
      message: 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.',
    };
  }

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
      idempotencyKeys,
      uncertainStep: null,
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
      idempotencyKeys,
      uncertainStep: null,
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
      idempotencyKeys,
      uncertainStep: null,
      errorStatus: 400,
      errorCode: 'validation_error',
      message: 'Số điện thoại cần từ 7 đến 15 chữ số, có thể bắt đầu bằng dấu +.',
    };
  }

  const initialStrongEtag = formatStrongEtag(input.initialEtag);
  if (!initialStrongEtag) {
    return {
      ok: false,
      partial: false,
      savedDisplayName: false,
      savedPhoneNumber: false,
      latestEtag: null,
      displayName: prevName,
      phoneNumber: prevPhone,
      idempotencyKeys,
      uncertainStep: null,
      errorStatus: 428,
      errorCode: 'precondition_required',
      message: 'Thiếu mã phiên bản hồ sơ (If-Match). Vui lòng tải lại hồ sơ.',
    };
  }

  if (inFlightProfileSaves.has(initialScope)) {
    return {
      ok: false,
      partial: false,
      savedDisplayName: false,
      savedPhoneNumber: false,
      latestEtag: initialStrongEtag,
      displayName: prevName,
      phoneNumber: prevPhone,
      idempotencyKeys,
      uncertainStep: null,
      errorCode: 'profile_save_in_progress',
      message: 'Đang có thao tác lưu hồ sơ khác. Vui lòng chờ hoàn tất.',
    };
  }

  inFlightProfileSaves.add(initialScope);
  let currentEtag: string | null = initialStrongEtag;
  let savedDisplayName = false;
  let savedPhoneNumber = false;
  let finalDisplayName = prevName;
  let finalPhoneNumber = prevPhone;

  const sessionChangedResult = (): SequentialProfileSaveResult => ({
    ok: false,
    partial: savedDisplayName,
    savedDisplayName,
    savedPhoneNumber,
    latestEtag: null,
    displayName: finalDisplayName,
    phoneNumber: finalPhoneNumber,
    idempotencyKeys,
    uncertainStep: null,
    errorCode: 'session_changed',
    message: 'Phiên đăng nhập đã thay đổi trong lúc cập nhật hồ sơ.',
  });

  try {
    if (nameChanged) {
      try {
        const nameRes = await updateMyDisplayNameReal(nextName, currentEtag, displayNameKey);
        if (readScope() !== initialScope) return sessionChangedResult();
        savedDisplayName = true;
        finalDisplayName = nameRes.data?.displayName ?? nextName;
        currentEtag = nameRes.etag;
      } catch (err) {
        if (readScope() !== initialScope) return sessionChangedResult();
        const info = classifyProfileError(err);
        return {
          ok: false,
          partial: false,
          savedDisplayName: false,
          savedPhoneNumber: false,
          latestEtag: info.uncertain ? null : currentEtag,
          displayName: finalDisplayName,
          phoneNumber: finalPhoneNumber,
          idempotencyKeys,
          uncertainStep: info.uncertain ? 'displayName' : null,
          errorStatus: info.status,
          errorCode: info.code,
          message: info.message,
        };
      }

      if (phoneChanged) {
        let refreshedEtag: string | null = null;
        let serverPhone = prevPhone;
        try {
          const refreshedPhone = await getMyPhoneNumberReal();
          if (readScope() !== initialScope) return sessionChangedResult();
          serverPhone = (refreshedPhone.data?.phoneNumber ?? '').trim();
          refreshedEtag = refreshedPhone.etag;
          if (!refreshedEtag) {
            const refreshedProfile = await getMyProfileReal();
            if (readScope() !== initialScope) return sessionChangedResult();
            refreshedEtag = refreshedProfile.etag;
          }
        } catch (err) {
          if (readScope() !== initialScope) return sessionChangedResult();
          const info = classifyProfileError(err);
          return {
            ok: false,
            partial: true,
            savedDisplayName: true,
            savedPhoneNumber: false,
            latestEtag: currentEtag,
            displayName: finalDisplayName,
            phoneNumber: finalPhoneNumber,
            idempotencyKeys,
            uncertainStep: null,
            errorStatus: info.status,
            errorCode: info.code,
            message: `Đã lưu tên hiển thị nhưng chưa lấy được phiên bản mới để cập nhật số điện thoại. ${info.message}`,
          };
        }

        if (serverPhone !== prevPhone) {
          return {
            ok: false,
            partial: true,
            savedDisplayName: true,
            savedPhoneNumber: false,
            latestEtag: refreshedEtag ?? currentEtag,
            displayName: finalDisplayName,
            phoneNumber: serverPhone,
            idempotencyKeys,
            uncertainStep: null,
            errorStatus: 412,
            errorCode: 'phone_concurrency_conflict',
            message: 'Đã lưu tên hiển thị nhưng số điện thoại vừa được thay đổi trên thiết bị khác. Vui lòng kiểm tra lại số mới trước khi lưu.',
          };
        }

        if (!refreshedEtag) {
          return {
            ok: false,
            partial: true,
            savedDisplayName: true,
            savedPhoneNumber: false,
            latestEtag: null,
            displayName: finalDisplayName,
            phoneNumber: finalPhoneNumber,
            idempotencyKeys,
            uncertainStep: null,
            errorStatus: 428,
            errorCode: 'etag_refresh_missing',
            message: 'Đã lưu tên hiển thị nhưng máy chủ không trả ETag mới. Vui lòng tải lại hồ sơ trước khi lưu số điện thoại.',
          };
        }
        currentEtag = refreshedEtag;
      }
    }

    if (phoneChanged) {
      if (readScope() !== initialScope) return sessionChangedResult();
      if (!currentEtag) {
        return {
          ok: false,
          partial: savedDisplayName,
          savedDisplayName,
          savedPhoneNumber: false,
          latestEtag: null,
          displayName: finalDisplayName,
          phoneNumber: finalPhoneNumber,
          idempotencyKeys,
          uncertainStep: null,
          errorStatus: 428,
          errorCode: 'etag_refresh_missing',
          message: 'Thiếu ETag mới trước khi lưu số điện thoại. Vui lòng tải lại hồ sơ.',
        };
      }
      try {
        const phoneRes = await updateMyPhoneNumberReal(nextPhone, currentEtag, phoneNumberKey);
        if (readScope() !== initialScope) return sessionChangedResult();
        savedPhoneNumber = true;
        finalPhoneNumber = nextPhone;
        if (phoneRes.etag) {
          currentEtag = phoneRes.etag;
        } else {
          // 204 No Content without ETag header: NEVER retain stale pre-PATCH ETag.
          currentEtag = null;
          try {
            const refreshed = await getMyProfileReal();
            if (readScope() !== initialScope) return sessionChangedResult();
            currentEtag = refreshed.etag;
          } catch {
            currentEtag = null;
          }
        }
      } catch (err) {
        if (readScope() !== initialScope) return sessionChangedResult();
        const info = classifyProfileError(err);
        return {
          ok: false,
          partial: savedDisplayName,
          savedDisplayName,
          savedPhoneNumber: false,
          latestEtag: info.uncertain ? null : currentEtag,
          displayName: finalDisplayName,
          phoneNumber: finalPhoneNumber,
          idempotencyKeys,
          uncertainStep: info.uncertain ? 'phoneNumber' : null,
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
      idempotencyKeys,
      uncertainStep: null,
    };
  } finally {
    inFlightProfileSaves.delete(initialScope);
  }
}
