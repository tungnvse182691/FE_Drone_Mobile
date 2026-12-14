import { AxiosError, AxiosHeaders, CanceledError, type AxiosResponse } from 'axios';
import { randomUUID } from 'expo-crypto';
import { fetch as expoFetch } from 'expo/fetch';
import { File, Paths } from 'expo-file-system';
import { apiClient } from './client';
import { fieldEvidencePath, getFieldEvidenceReal, isCrewResourceId, type FieldTaskEvidence } from './crewApi';
import { currentFieldContext, type FieldContext } from './crewFieldDraft';
import { sha256HexOfBytes } from './uploads';
import type { CrewEvidencePreviewTrace } from '../utils/crewEvidencePreviewTrace';

// UploadAdmissionPolicy.PhotoMaxBytes at the pinned BE contract.
const PHOTO_MAX_BYTES = 20 * 1024 * 1024;
const PROBLEM_MAX_BYTES = 16 * 1024;
const SHA256 = /^[a-f0-9]{64}$/i;

async function readBytes(
  response: Response, buffer: Uint8Array<ArrayBuffer>, check: () => void,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.body) throw Error('field_preview_empty');
  const reader = response.body.getReader();
  let length = 0;
  try {
    for (;;) {
      check();
      const { done, value } = await reader.read();
      check();
      if (done) return buffer.subarray(0, length);
      if (length + value.byteLength > buffer.byteLength) throw Error('field_preview_size');
      buffer.set(value, length);
      length += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}

async function readContent(
  context: FieldContext, metadata: FieldTaskEvidence, signal: AbortSignal, check: () => void, trace?: CrewEvidencePreviewTrace,
): Promise<Uint8Array> {
  let attempts = 0;
  const { data } = await apiClient.get<Uint8Array>(`${fieldEvidencePath(context.projectId, context.taskId, metadata.fileId)}/content`, {
    signal,
    // Keep auth/refresh, problem handling and session continuity in apiClient.
    adapter: async config => {
      const attempt = ++attempts;
      const retries = (config as typeof config & { __transportRetries?: number }).__transportRetries ?? 0;
      trace?.log('API-086-attempt', { attempt, retries });
      const controller = new AbortController();
      const abort = () => controller.abort();
      const checkRequest = () => {
        check();
        if (controller.signal.aborted) throw new AxiosError('field_preview_timeout', AxiosError.ECONNABORTED, config);
      };
      signal.addEventListener('abort', abort);
      const timer = config.timeout ? setTimeout(abort, config.timeout) : undefined;
      try {
        checkRequest();
        let response: Awaited<ReturnType<typeof expoFetch>>;
        const endHeaders = trace?.begin('API-086-headers', { attempt });
        try {
          response = await expoFetch(apiClient.getUri(config), {
            method: 'GET', headers: config.headers.toJSON(true) as Record<string, string>,
            signal: controller.signal, credentials: 'omit', redirect: 'error',
          });
        } catch {
          checkRequest();
          throw new AxiosError('field_preview_network', AxiosError.ERR_NETWORK, config);
        }
        endHeaders?.();
        trace?.log('API-086-status', { attempt, status: response.status });
        checkRequest();
        const result: AxiosResponse = {
          status: response.status, statusText: response.statusText,
          headers: new AxiosHeaders(Object.fromEntries(response.headers.entries())), config, data: null,
        };
        if (config.validateStatus && !config.validateStatus(response.status)) {
          try {
            const bytes = await readBytes(response, new Uint8Array(PROBLEM_MAX_BYTES), checkRequest);
            result.data = JSON.parse(new TextDecoder().decode(bytes));
          } catch {
            checkRequest();
          }
          throw new AxiosError('field_preview_http', response.status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST, config, undefined, result);
        }
        const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        if (response.status !== 200 || mime !== metadata.mediaType) throw Error('field_preview_mime');
        const endBody = trace?.begin('API-086-body', { attempt, bytes: metadata.sizeBytes });
        try {
          result.data = await readBytes(response, new Uint8Array(metadata.sizeBytes), checkRequest);
        } catch (error) {
          checkRequest();
          if (error instanceof Error && error.message.startsWith('field_preview_')) throw error;
          throw new AxiosError('field_preview_network', AxiosError.ERR_NETWORK, config);
        }
        endBody?.();
        return result;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        abort();
      }
    },
  });
  check();
  return data;
}

interface CacheEntry {
  scope: string;
  checksum: string;
  mediaType: string;
  file: File;
}

/** One focused review owns at most two generated, verified preview files. */
export function createCrewEvidencePreviewCache() {
  const entries = new Map<string, CacheEntry>();
  const removeFile = (file: File) => { if (file.exists) file.delete(); };
  const discard = (fileId: string) => {
    const entry = entries.get(fileId);
    if (!entry) return;
    entries.delete(fileId);
    try { removeFile(entry.file); } catch { /* Best effort for this app-private cache file only. */ }
  };
  return {
    discard,
    release() { for (const fileId of entries.keys()) discard(fileId); },
    async open(context: FieldContext, fileId: string, expectedChecksum: string, signal: AbortSignal, trace?: CrewEvidencePreviewTrace) {
      const scope = JSON.stringify(context);
      const check = () => {
        if (signal.aborted) throw new CanceledError('field_preview_cancelled');
        if (JSON.stringify(currentFieldContext(context.projectId, context.taskId)) !== scope) throw Error('field_session_changed');
      };
      check();
      if (!isCrewResourceId(fileId) || !SHA256.test(expectedChecksum)) throw Error('field_checksum_mismatch');
      // Even on a cache hit, confirm the current actor still has access to this evidence.
      const endMetadata = trace?.begin('API-085');
      const metadata = await getFieldEvidenceReal(context.projectId, context.taskId, fileId, signal).finally(() => endMetadata?.());
      check();
      if (metadata?.fileId !== fileId || metadata.state !== 'VERIFIED') throw Error('field_file_not_verified');
      if (metadata.mediaType !== 'image/jpeg' && metadata.mediaType !== 'image/png') throw Error('field_preview_mime');
      if (!Number.isSafeInteger(metadata.sizeBytes) || metadata.sizeBytes <= 0 || metadata.sizeBytes > PHOTO_MAX_BYTES) throw Error('field_preview_size');
      const checksum = metadata.checksum?.toLowerCase();
      if (checksum !== expectedChecksum.toLowerCase()) throw Error('field_checksum_mismatch');
      const reusable = entries.get(fileId);
      if (reusable && reusable.scope === scope && reusable.checksum === checksum && reusable.mediaType === metadata.mediaType &&
          reusable.file.exists && reusable.file.size === metadata.sizeBytes) {
        trace?.log('cache-hit', { bytes: metadata.sizeBytes });
        return reusable.file.uri;
      }
      trace?.log('cache-miss', { bytes: metadata.sizeBytes });
      discard(fileId);
      const bytes = await readContent(context, metadata, signal, check, trace);
      if (bytes.byteLength !== metadata.sizeBytes) throw Error('field_preview_size');
      const endHash = trace?.begin('sha256');
      const digest = await sha256HexOfBytes(bytes).finally(() => endHash?.());
      check();
      if (digest !== checksum) throw Error('field_checksum_mismatch');
      const file = new File(Paths.cache, `field-private-${randomUUID()}.${metadata.mediaType === 'image/png' ? 'png' : 'jpg'}`);
      const endWrite = trace?.begin('cache-write');
      try {
        file.create();
        await file.write(bytes);
        check();
        if (!file.exists || file.size !== metadata.sizeBytes) throw Error('field_preview_write');
      } catch (error) {
        try { removeFile(file); } catch { /* Do not touch existing evidence or journal files. */ }
        check();
        throw error instanceof CanceledError ? error : Error('field_preview_write');
      } finally {
        endWrite?.();
      }
      if (entries.size >= 2) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) discard(oldest);
      }
      entries.set(fileId, { scope, checksum, mediaType: metadata.mediaType, file });
      return file.uri;
    },
  };
}

export function crewEvidencePreviewMessage(error: unknown): string {
  const status = (error as AxiosError | undefined)?.response?.status;
  if (status === 401) return 'Phiên đăng nhập đã hết hạn. Đăng nhập lại để xem ảnh.';
  if (status === 403) return 'Bạn không còn quyền xem ảnh này.';
  if (status === 404) return 'Không tìm thấy ảnh trong hồ sơ này.';
  if (status === 409) return 'Máy chủ chưa xác nhận được dữ liệu ảnh. Hãy thử lại.';
  if (status === 503) return 'Kho ảnh tạm thời không phản hồi. Hãy thử lại sau.';
  const code = (error as AxiosError | undefined)?.code;
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') return 'Tải ảnh quá thời gian chờ. Kiểm tra kết nối rồi thử lại.';
  if (code === 'ERR_NETWORK') return 'Mất kết nối khi tải ảnh. Kiểm tra mạng rồi thử lại.';
  switch ((error as Error | undefined)?.message) {
    case 'field_file_not_verified': return 'Máy chủ chưa xác minh ảnh này.';
    case 'field_checksum_mismatch': return 'Mã kiểm tra ảnh không khớp hồ sơ.';
    case 'field_preview_empty':
    case 'field_preview_size': return 'Dữ liệu ảnh bị thiếu hoặc có kích thước không hợp lệ.';
    case 'field_preview_mime': return 'Máy chủ trả về định dạng ảnh không hợp lệ.';
    case 'field_preview_write': return 'Không lưu được ảnh tạm trên thiết bị.';
    case 'field_preview_decode': return 'Thiết bị không hiển thị được ảnh đã tải. Hãy thử lại.';
    case 'field_session_changed': return 'Phiên đăng nhập đã thay đổi. Mở lại hồ sơ để xem ảnh.';
    default: return 'Chưa mở được ảnh. Hãy thử lại.';
  }
}
