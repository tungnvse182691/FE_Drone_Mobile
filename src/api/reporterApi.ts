/**
 * reporterApi.ts — Gọi các endpoint Reporter thật của RoadGuard Backend.
 *
 * Tổ chức theo đúng mẫu authApi.ts (Phase 1b).
 * - Calls KHÔNG cần auth (register/resend/verify): dùng `bareClient`.
 * - Calls cần auth (reports, supplements, evidence): dùng `apiClient` (Bearer auto-inject).
 *
 * Paths đã xác minh từ BE source:
 *   API-010 POST /auth/reporter-registrations          (bareClient)
 *   API-011 POST /auth/reporter-registrations/resend   (bareClient)
 *   API-012 POST /auth/reporter-registrations/verify   (bareClient)
 *   API-215 GET  /reports                              (apiClient)
 *   API-216 POST /reports                              (apiClient, Idempotency-Key required)
 *   API-217 GET  /reports/{reportId}                   (apiClient)
 *   API-218 GET  /reports/{reportId}/evidence/{evidenceId}/download (private bytes)
 *   API-210 GET  /reporter-evidence/publications/{publicationId}/reports/{reportId}/evidence/{evidenceId}/content (authenticated recipient bytes)
 *   API-219 POST /reports/{reportId}/supplements       (apiClient, Idempotency-Key + If-Match required)
 *
 * Upload evidence: httpUploadTransport trong src/api/uploads.ts đã đúng paths
 * (/reporter-evidence/uploads), KHÔNG sửa ở đây.
 */

import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { bareClient, apiClient } from './client';
import type {
  OwnReportDto,
  OwnReportPageDto,
  ReporterReportResponseDto,
  CreateReporterReportRequestDto,
  OwnReportResult,
} from '../types/reporterReport';
import type { TokenPair } from './client';
import { parseProblemDetails } from './problemDetails';
import { validatePrimaryEvidenceList } from './reporterValidation';
import { otpDeadlines, parseOtpExpiry } from './reporterOtp';
import { authRequest } from './authRateLimit';
import { AxiosError, AxiosHeaders, CanceledError, type AxiosResponse } from 'axios';

// ---------------------------------------------------------------------------
// Giữ các type export cho màn hình đang dùng reporterApi
// ---------------------------------------------------------------------------
export type {
  OwnReportDto,
  OwnReportPageDto,
  ReporterReportResponseDto,
  CreateReporterReportRequestDto,
  OwnReportResult,
  ReportEvidenceInputDto,
} from '../types/reporterReport';
export {
  M13_getReportProgress as getReporterProgressReal,
  type ReporterProgressResponseDto,
  type ReporterSupplementRequestDto,
  type ReporterProgressItemDto,
} from './reporterR4Api';

// ---------------------------------------------------------------------------
// Registration DTOs (wire)
// ---------------------------------------------------------------------------

/** `RegistrationIntentResponseDto` — 202 của API-010/011. */
export interface RegistrationIntentResponseDto {
  intentId: string;
  status: string;
  resendAfterSeconds: number;
  expiresAt: string;
}

type TimedRegistrationIntent = RegistrationIntentResponseDto & {
  expiresAtMs: number;
  resendAtMs: number;
};

/** Shape dùng trong otp-verify.tsx khi verify trả token. */
export interface VerifyOtpResult {
  tokens: TokenPair;
  email: string;
}

function readRegistrationIntent(
  response: AxiosResponse<RegistrationIntentResponseDto>,
  sentAt: number,
  expectedIntentId?: string,
): TimedRegistrationIntent {
  const intent = response.data;
  const receivedAt = Date.now();
  const expiresAt = parseOtpExpiry(intent?.expiresAt);
  if (response.status !== 202 || intent?.status !== 'PENDING_VERIFICATION' ||
      typeof intent.intentId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(intent.intentId) ||
      intent.intentId === '00000000-0000-0000-0000-000000000000' ||
      (expectedIntentId !== undefined && intent.intentId.toLowerCase() !== expectedIntentId.toLowerCase()) ||
      expiresAt === null || !Number.isSafeInteger(intent.resendAfterSeconds) ||
      intent.resendAfterSeconds < 0 || !Number.isSafeInteger(receivedAt + intent.resendAfterSeconds * 1000)) {
    throw new Error('reporter_registration_intent_unexpected');
  }
  return { ...intent, ...otpDeadlines(expiresAt, intent.resendAfterSeconds, sentAt, receivedAt, response.headers?.date) };
}

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

export function extractProblemCode(err: unknown): string {
  const axErr = err as AxiosError | undefined;
  return parseProblemDetails(axErr?.response?.data).code ?? 'unknown_error';
}

// ---------------------------------------------------------------------------
// API-010: POST /auth/reporter-registrations
// ---------------------------------------------------------------------------

/**
 * Đăng ký tài khoản Reporter mới.
 * Anonymous — dùng bareClient.
 * Bắt buộc `Idempotency-Key` header (thiếu → 400, KHÔNG phải 428).
 */
export async function registerReporterReal(
  input: {
    email: string;
    password: string;
    displayName: string;
    reporterType: 'CITIZEN' | 'INVESTOR_REPRESENTATIVE';
  },
  idempotencyKey: string,
): Promise<TimedRegistrationIntent> {
  const sentAt = Date.now();
  const response = await authRequest('register', bareClient.defaults.baseURL, () => bareClient.post<RegistrationIntentResponseDto>(
    '/auth/reporter-registrations',
    {
      email: input.email.trim().toLowerCase(),
      password: input.password,
      displayName: input.displayName.trim(),
      reporterType: input.reporterType,
    },
    { headers: { 'Idempotency-Key': idempotencyKey } },
  ));
  return readRegistrationIntent(response, sentAt);
}

// ---------------------------------------------------------------------------
// API-011: POST /auth/reporter-registrations/resend
// ---------------------------------------------------------------------------

/**
 * Gửi lại OTP cho intentId đã tạo.
 * Anonymous — dùng bareClient.
 */
export async function resendReporterOtpReal(
  intentId: string,
  idempotencyKey: string,
): Promise<TimedRegistrationIntent> {
  const sentAt = Date.now();
  const response = await authRequest('resend', bareClient.defaults.baseURL, () => bareClient.post<RegistrationIntentResponseDto>(
    '/auth/reporter-registrations/resend',
    { intentId },
    { headers: { 'Idempotency-Key': idempotencyKey } },
  ));
  return readRegistrationIntent(response, sentAt, intentId);
}

// ---------------------------------------------------------------------------
// API-012: POST /auth/reporter-registrations/verify
// ---------------------------------------------------------------------------

/**
 * Xác thực OTP → trả `AuthTokenResponseDto` (shape = TokenPair).
 * Anonymous — dùng bareClient.
 */
export async function verifyReporterOtpReal(
  intentId: string,
  otp: string,
  idempotencyKey: string,
): Promise<VerifyOtpResult> {
  const response = await authRequest('verify', bareClient.defaults.baseURL, () => bareClient.post<TokenPair>(
    '/auth/reporter-registrations/verify',
    { intentId, otp: otp.trim() },
    { headers: { 'Idempotency-Key': idempotencyKey } },
  ));
  if (response.status !== 200) throw new Error('reporter_verification_unexpected_status');
  // Response không có email. Caller lấy email từ ngữ cảnh đăng ký.
  return { tokens: response.data, email: '' };
}

// ---------------------------------------------------------------------------
// API-215: GET /reports
// ---------------------------------------------------------------------------

/**
 * Danh sách phản ánh của chính reporter đang đăng nhập.
 * Bearer auto-inject qua apiClient.
 */
export async function listMyReportsReal(options?: {
  cursor?: string | null;
  pageSize?: number;
  signal?: AbortSignal;
}): Promise<OwnReportPageDto> {
  const params: Record<string, string | number> = {};
  if (options?.cursor) {
    params.cursor = options.cursor;
  }
  if (options?.pageSize) {
    params.pageSize = options.pageSize;
  }
  const response = await apiClient.get<OwnReportPageDto>('/reports', { params, signal: options?.signal });
  return response.data;
}

/** scope is a real actor/session identity, never an access token or email. */
export function reporterReportsOptions(scope: string) {
  return {
    queryKey: ['reporter-reports', scope],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }: { pageParam: string | null; signal: AbortSignal }) =>
      listMyReportsReal({ cursor: pageParam, pageSize: 20, signal }),
    getNextPageParam: (page: OwnReportPageDto, _pages: OwnReportPageDto[], _last: string | null, cursors: (string | null)[]) => {
      if (page.nextCursor && cursors.includes(page.nextCursor)) return undefined;
      return page.nextCursor || undefined;
    },
    retry: false as const,
    gcTime: 0,
  };
}

/** Cursor pages may overlap while new reports arrive; never count one ID twice. */
export function reportItemsFromPages(pages: OwnReportPageDto[] = []): OwnReportDto[] {
  const items = new Map<string, OwnReportDto>();
  for (const page of pages) for (const item of page.items) if (!items.has(item.id)) items.set(item.id, item);
  return Array.from(items.values());
}

/** A transient next-page failure does not invalidate already loaded own reports. */
export function canShowReportPages(query: { isError: boolean; isFetchNextPageError: boolean; error: unknown }): boolean {
  if (!query.isError) return true;
  const error = query.error as AxiosError | null;
  const status = error?.response?.status;
  return query.isFetchNextPageError && error?.code !== 'auth_session_changed' &&
    (!status || status === 408 || status === 429 || status >= 500);
}

// ---------------------------------------------------------------------------
// API-217: GET /reports/{reportId}
// ---------------------------------------------------------------------------

/**
 * Chi tiết một phản ánh. Response header `ETag` = `report.version`.
 * Trả cả `etag` để màn supplement dùng cho If-Match.
 */
export async function getOwnReportReal(reportId: string, signal?: AbortSignal): Promise<OwnReportResult> {
  const response = await apiClient.get<OwnReportDto>(`/reports/${encodeURIComponent(reportId)}`, { signal });
  const etag =
    (response.headers as Record<string, string | undefined>)['etag'] ??
    response.data.version ??
    '';
  return { report: response.data, etag };
}

export interface ReporterEvidencePreview {
  uri: string;
  release(): void;
}

/** API-218 reads private bytes through the same auth/refresh/actor guard as other reads. */
export async function downloadReportEvidenceReal(reportId: string, evidenceId: string, signal?: AbortSignal, onProgress?: PreviewProgress): Promise<ReporterEvidencePreview> {
  return downloadEvidencePreview(
    `/reports/${encodeURIComponent(reportId)}/evidence/${encodeURIComponent(evidenceId)}/download`, signal, onProgress,
  );
}

/** API-210 is authenticated, recipient-scoped publication content in current BE.
 * OwnReport.publicUpdates.id is CasePublication.Id, not a private file ID.
 * Only a publication/evidence pair returned by the current own-report read may
 * originate this request; the server rechecks recipient and VERIFIED lineage.
 */
export async function downloadPublicationEvidenceReal(
  report: OwnReportDto,
  publicationId: string,
  evidenceId: string,
  signal?: AbortSignal,
  onProgress?: PreviewProgress,
): Promise<ReporterEvidencePreview> {
  const validId = (value: unknown): value is string => typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) &&
    value !== '00000000-0000-0000-0000-000000000000';
  if (!validId(report?.id) || !validId(publicationId) || !validId(evidenceId) ||
    !report.publicUpdates?.some(update => update.id === publicationId && update.evidenceIds?.includes(evidenceId))) {
    throw new Error('publication_source_unavailable');
  }
  return downloadEvidencePreview(
    `/reporter-evidence/publications/${encodeURIComponent(publicationId)}/reports/${encodeURIComponent(report.id)}/evidence/${encodeURIComponent(evidenceId)}/content`,
    signal, onProgress, { 'Cache-Control': 'no-store', Pragma: 'no-cache' },
  );
}

type PreviewProgress = (percent: number) => void;

const MAX_PREVIEW_BYTES = 20 * 1024 * 1024;
const MAX_PREVIEW_ERROR_BYTES = 64 * 1024;

async function readPreviewProblem(body: ReadableStream<Uint8Array> | null): Promise<unknown> {
  if (!body) return null;
  const reader = body.getReader();
  const bytes = new Uint8Array(MAX_PREVIEW_ERROR_BYTES);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
      if (length + value.byteLength > bytes.byteLength) return null;
      bytes.set(value, length);
      length += value.byteLength;
    }
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function downloadEvidencePreview(url: string, signal?: AbortSignal, onProgress?: PreviewProgress, headers?: Record<string, string>): Promise<ReporterEvidencePreview> {
  let preview: ReporterEvidencePreview | undefined;
  try {
    await apiClient.get(url, {
      signal,
      headers,
      // Only these two GETs use Expo's binary stream. apiClient still owns
      // authorization, refresh/retry policy, and response session validation.
      adapter: async config => {
        const controller = new AbortController();
        const abort = () => controller.abort();
        const cancel = () => {
          if (config.signal?.aborted) throw new CanceledError('reporter_preview_cancelled', config);
          if (controller.signal.aborted) throw new AxiosError('reporter_preview_timeout', AxiosError.ECONNABORTED, config);
        };
        config.signal?.addEventListener?.('abort', abort);
        const timer = config.timeout ? setTimeout(abort, config.timeout) : undefined;
        let response: Awaited<ReturnType<typeof expoFetch>> | undefined;
        try {
          cancel();
          try {
            response = await expoFetch(apiClient.getUri(config), {
              method: 'GET', headers: config.headers.toJSON(true) as Record<string, string>,
              credentials: 'omit', redirect: 'error', signal: controller.signal,
            });
          } catch {
            cancel();
            throw new AxiosError('reporter_preview_network', AxiosError.ERR_NETWORK, config);
          }
          cancel();
          const result: AxiosResponse = {
            status: response.status, statusText: response.statusText,
            headers: new AxiosHeaders(Object.fromEntries(response.headers.entries())), config, data: null,
          };
          if (config.validateStatus && !config.validateStatus(result.status)) {
            result.data = await readPreviewProblem(response.body);
            cancel();
            throw new AxiosError('reporter_preview_http', result.status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST, config, undefined, result);
          }
          preview = await saveEvidencePreview(response, cancel, error => {
            cancel();
            return AxiosError.from(error, AxiosError.ERR_NETWORK, config);
          }, onProgress);
          return result;
        } finally {
          if (timer !== undefined) clearTimeout(timer);
          config.signal?.removeEventListener?.('abort', abort);
          if (!preview) abort();
        }
      },
    });
    if (!preview || signal?.aborted) throw new Error('reporter_preview_cancelled');
    return preview;
  } catch (error) {
    preview?.release();
    throw error;
  }
}

/** The caller owns this app-private cache file for the lifetime of its preview. */
async function saveEvidencePreview(
  response: Awaited<ReturnType<typeof expoFetch>>,
  checkActive: () => void,
  networkError: (error: unknown) => AxiosError,
  onProgress?: PreviewProgress,
): Promise<ReporterEvidencePreview> {
  const mediaType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const encoding = response.headers.get('content-encoding');
  const contentLength = response.headers.get('content-length');
  const length = (!encoding || encoding === 'identity') && contentLength && /^\d+$/.test(contentLength) ? Number(contentLength) : null;
  const body = response.body;
  if (response.status !== 200 || !['image/jpeg', 'image/png'].includes(mediaType) || !body ||
      (length !== null && (length < 1 || length > MAX_PREVIEW_BYTES))) {
    throw new Error('unsupported_private_media');
  }
  const file = new File(Paths.cache, `reporter-preview-${randomUUID()}.${mediaType === 'image/png' ? 'png' : 'jpg'}`);
  const release = () => {
    try { if (file.exists) file.delete(); } catch { /* Cache eviction can also remove this entry. */ }
  };
  try {
    file.create();
    const reader = body.getReader();
    try {
      const writer = file.writableStream().getWriter();
      try {
        // Expo delivers many small network chunks. Batch writes to limit
        // native calls while keeping the staging buffer bounded.
        const buffer = new Uint8Array(256 * 1024);
        let buffered = 0;
        let received = 0;
        let reported = 0;
        for (;;) {
          checkActive();
          const { done, value } = await reader.read().catch(error => { throw networkError(error); });
          checkActive();
          if (done) break;
          received += value.byteLength;
          if (received > MAX_PREVIEW_BYTES) throw new Error('unsupported_private_media');
          if (buffered + value.byteLength > buffer.byteLength) {
            if (buffered) await writer.write(buffer.subarray(0, buffered));
            buffered = 0;
            checkActive();
          }
          if (value.byteLength >= buffer.byteLength) {
            await writer.write(value);
            checkActive();
          } else {
            buffer.set(value, buffered);
            buffered += value.byteLength;
          }
          if (length !== null && received < length) {
            const percent = Math.floor(received * 20 / length) * 5;
            if (percent > reported) {
              reported = percent;
              onProgress?.(percent);
            }
          }
        }
        if (buffered) await writer.write(buffer.subarray(0, buffered));
        await writer.close();
        checkActive();
        if (received === 0) throw new Error('unsupported_private_media');
        if ((length !== null && received !== length) || file.size !== received) {
          throw new Error('reporter_preview_incomplete');
        }
      } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
      } finally {
        writer.releaseLock();
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    checkActive();
    return { uri: file.uri, release };
  } catch (error) {
    release();
    throw error;
  }
}

// ---------------------------------------------------------------------------
// API-216: POST /reports
// ---------------------------------------------------------------------------

/**
 * Tạo phản ánh mới. Bắt buộc Bearer + Idempotency-Key.
 * BE trả 201 với `ReporterReportResponseDto` + ETag.
 */
export async function submitReportReal(
  request: CreateReporterReportRequestDto,
  idempotencyKey: string,
): Promise<{ report: ReporterReportResponseDto; etag: string }> {
  const primaryError = validatePrimaryEvidenceList(request.evidence);
  if (primaryError) {
    throw Object.assign(new Error(primaryError), { code: 'validation_error', status: 400 });
  }
  const response = await apiClient.post<ReporterReportResponseDto>(
    '/reports',
    request,
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
  const etag =
    (response.headers as Record<string, string | undefined>)['etag'] ??
    response.data.version ??
    '';
  return { report: response.data, etag };
}

// ---------------------------------------------------------------------------
// API-219: POST /reports/{reportId}/supplements
// ---------------------------------------------------------------------------

/**
 * Bổ sung thông tin cho phản ánh.
 * Bắt buộc: Bearer + Idempotency-Key + If-Match (rowversion từ GET /reports/{id}).
 *
 * Mã lỗi quan trọng:
 *   400 `validation_error`  — body hoặc If-Match format không hợp lệ
 *   409 `concurrency_conflict` / `idempotency_key_reused`
 *   428 `precondition_required` — thiếu Idempotency-Key hoặc If-Match
 */
export async function submitReportSupplementReal(
  reportId: string,
  request: CreateReporterReportRequestDto,
  idempotencyKey: string,
  ifMatch: string,
): Promise<OwnReportResult> {
  const response = await apiClient.post<OwnReportDto>(
    `/reports/${reportId}/supplements`,
    request,
    {
      headers: {
        'Idempotency-Key': idempotencyKey,
        'If-Match': ifMatch,
      },
    },
  );
  const etag =
    (response.headers as Record<string, string | undefined>)['etag'] ??
    response.data.version ??
    '';
  return { report: response.data, etag };
}
