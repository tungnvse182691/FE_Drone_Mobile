import { AxiosError, AxiosHeaders, CanceledError, type AxiosResponse } from 'axios';
import { randomUUID } from 'expo-crypto';
import { fetch as expoFetch } from 'expo/fetch';
import { Directory, File, Paths } from 'expo-file-system';
import { apiClient } from './client';
import { fieldEvidencePath, getFieldEvidenceReal, isCrewResourceId, type FieldEvidenceDeclaration, type FieldTaskEvidence } from './crewApi';
import { currentFieldContext, readFieldPreviewCapture, type FieldContext } from './crewFieldDraft';
import { readCrewPhotoBytes } from './crewMediaVault';
import { sha256HexOfBytes } from './uploads';
import type { CrewEvidencePreviewTrace } from '../utils/crewEvidencePreviewTrace';

// UploadAdmissionPolicy.PhotoMaxBytes at the pinned BE contract.
const PHOTO_MAX_BYTES = 20 * 1024 * 1024;
const PROBLEM_MAX_BYTES = 16 * 1024;
const SHA256 = /^[a-f0-9]{64}$/i;

export type CrewPreviewEvidence = Pick<FieldEvidenceDeclaration, 'captureOriginId' | 'checksumSha256' | 'mediaType' | 'sizeBytes' | 'purpose'> & {
  fileId: string;
  originalActorId?: string | null;
};

async function readBytes(
  response: Response, buffer: Uint8Array<ArrayBuffer>, check: () => void, progress?: (bytes: number) => void,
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
      progress?.(length);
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
      check();
      const attempt = ++attempts;
      const retryConfig = config as typeof config & { __transportRetries?: number; __authRetried?: boolean };
      trace?.log('API-086-attempt', { attempt, retries: retryConfig.__transportRetries ?? 0, authReplay: retryConfig.__authRetried === true });
      let received = 0;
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
        } finally {
          endHeaders?.();
        }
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
          result.data = await readBytes(response, new Uint8Array(metadata.sizeBytes), checkRequest, bytes => { received = bytes; });
        } catch (error) {
          checkRequest();
          if (error instanceof Error && error.message.startsWith('field_preview_')) throw error;
          throw new AxiosError('field_preview_network', AxiosError.ERR_NETWORK, config);
        } finally {
          endBody?.();
        }
        trace?.log('API-086-result', { attempt, received, outcome: 'complete' });
        return result;
      } catch (error) {
        const outcome = signal.aborted ? 'cancelled' : controller.signal.aborted ? 'timeout' :
          error instanceof AxiosError ? error.code : 'rejected';
        trace?.log('API-086-result', { attempt, received, outcome });
        throw error;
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

async function readLocalPreview(
  context: FieldContext, evidence: CrewPreviewEvidence, metadata: FieldTaskEvidence, checksum: string,
  check: () => void, trace?: CrewEvidencePreviewTrace,
): Promise<Uint8Array | undefined> {
  if (evidence.originalActorId != null && evidence.originalActorId !== context.actor) return;
  let bytes: Uint8Array | undefined;
  try {
    const endLookup = trace?.begin('local-lookup');
    const capture = await readFieldPreviewCapture(context, evidence.captureOriginId, metadata.fileId, evidence.originalActorId, check)
      .finally(() => endLookup?.());
    check();
    if (!capture || capture.verified !== true || capture.cancelState === 'CONFIRMED' ||
        capture.upload?.status !== 'VERIFIED' || capture.purpose !== evidence.purpose ||
        capture.mediaType !== metadata.mediaType || capture.size !== metadata.sizeBytes ||
        capture.checksum?.toLowerCase() !== checksum) {
      trace?.log('local-miss', { reason: capture ? 'provenance' : 'no-matching-capture' });
      return;
    }

    const endRead = trace?.begin('local-read', { source: capture.vault === undefined ? 'capture' : 'vault' });
    try {
      if (capture.vault !== undefined) {
        bytes = await readCrewPhotoBytes(context, capture, () => { check(); return true; });
      } else {
        // Only the app-private staged capture for this origin. Never open an
        // arbitrary path from a historical draft or bypass a vault reference.
        const ext = capture.mediaType === 'image/png' ? 'png' : 'jpg';
        const file = new File(new Directory(Paths.document, 'crew-field'), `${capture.id}.${ext}`);
        if (file.uri !== capture.uri || !file.exists || file.size !== metadata.sizeBytes) {
          trace?.log('local-miss', { reason: 'capture-file' });
          return;
        }
        bytes = new Uint8Array(await file.arrayBuffer());
      }
    } finally { endRead?.(); }
    check();
    if (bytes.byteLength !== metadata.sizeBytes) throw Error('field_preview_size');
    const endHash = trace?.begin('sha256', { source: 'local' });
    const digest = await sha256HexOfBytes(bytes).finally(() => endHash?.());
    check();
    if (digest !== checksum) throw Error('field_checksum_mismatch');
    return bytes;
  } catch {
    bytes?.fill(0);
    check();
    trace?.log('local-miss', { reason: 'read-or-integrity' });
    return;
  }
}

interface CacheEntry {
  scope: string;
  captureOriginId: string;
  checksum: string;
  mediaType: string;
  file: File;
}

/** One focused review owns at most two generated, verified preview files. */
export function createCrewEvidencePreviewCache() {
  const entries = new Map<string, CacheEntry>();
  let generation = 0;
  const removeFile = (file: File) => { if (file.exists) file.delete(); };
  const discard = (fileId: string) => {
    const entry = entries.get(fileId);
    if (!entry) return;
    entries.delete(fileId);
    try { removeFile(entry.file); } catch { /* Best effort for this app-private cache file only. */ }
  };
  return {
    discard,
    release() {
      generation++;
      for (const fileId of entries.keys()) discard(fileId);
    },
    async open(context: FieldContext, evidence: CrewPreviewEvidence, signal: AbortSignal, trace?: CrewEvidencePreviewTrace) {
      const { fileId, captureOriginId, checksumSha256 } = evidence;
      const scope = JSON.stringify(context);
      const opened = generation;
      const check = () => {
        if (signal.aborted || opened !== generation) throw new CanceledError('field_preview_cancelled');
        if (JSON.stringify(currentFieldContext(context.projectId, context.taskId)) !== scope) throw Error('field_session_changed');
      };
      check();
      if (!isCrewResourceId(fileId) || !isCrewResourceId(captureOriginId) || !SHA256.test(checksumSha256)) throw Error('field_checksum_mismatch');
      // Even on a cache hit, confirm the current actor still has access to this evidence.
      const endMetadata = trace?.begin('API-085');
      const metadata = await getFieldEvidenceReal(context.projectId, context.taskId, fileId, signal).finally(() => endMetadata?.());
      check();
      if (metadata?.fileId !== fileId || metadata.state !== 'VERIFIED') throw Error('field_file_not_verified');
      if (metadata.mediaType !== evidence.mediaType || (metadata.mediaType !== 'image/jpeg' && metadata.mediaType !== 'image/png')) throw Error('field_preview_mime');
      if (!Number.isSafeInteger(metadata.sizeBytes) || metadata.sizeBytes <= 0 || metadata.sizeBytes > PHOTO_MAX_BYTES ||
          (evidence.sizeBytes != null && evidence.sizeBytes !== metadata.sizeBytes)) throw Error('field_preview_size');
      const checksum = metadata.checksum?.toLowerCase();
      if (checksum !== checksumSha256.toLowerCase()) throw Error('field_checksum_mismatch');
      const reusable = entries.get(fileId);
      if (reusable && reusable.scope === scope && reusable.captureOriginId === captureOriginId &&
          reusable.checksum === checksum && reusable.mediaType === metadata.mediaType &&
          reusable.file.exists && reusable.file.size === metadata.sizeBytes) {
        trace?.log('cache-hit', { bytes: metadata.sizeBytes });
        return reusable.file.uri;
      }
      trace?.log('cache-miss', { bytes: metadata.sizeBytes });
      discard(fileId);
      const local = await readLocalPreview(context, evidence, metadata, checksum, check, trace);
      check();
      trace?.log(local ? 'local-first' : 'network-miss', { bytes: metadata.sizeBytes });
      const bytes = local ?? await readContent(context, metadata, signal, check, trace);
      if (!local) {
        if (bytes.byteLength !== metadata.sizeBytes) throw Error('field_preview_size');
        const endHash = trace?.begin('sha256', { source: 'network' });
        const digest = await sha256HexOfBytes(bytes).finally(() => endHash?.());
        check();
        if (digest !== checksum) throw Error('field_checksum_mismatch');
      }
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
      entries.set(fileId, { scope, captureOriginId, checksum, mediaType: metadata.mediaType, file });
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
