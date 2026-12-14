import { CanceledError, type AxiosError } from 'axios';
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { fieldEvidencePath, getFieldEvidenceReal, isCrewResourceId, type FieldEvidenceDeclaration, type FieldTaskEvidence } from './crewApi';
import { currentFieldContext, readFieldPreviewCapture, type FieldContext } from './crewFieldDraft';
import { readCrewPhotoBytes } from './crewMediaVault';
import { sha256HexOfBytes } from './uploads';
import { useAuthStore } from '../store/auth';
import { createEvidencePreviewFiles, removeEvidencePreviewFile, sweepEvidencePreviewFiles } from './evidencePreviewFiles';
import { downloadEvidenceStream, EVIDENCE_PHOTO_MAX_BYTES, evidenceMetadataRequest } from './evidencePreviewTransport';
import type { CrewEvidencePreviewTrace } from '../utils/crewEvidencePreviewTrace';

const SHA256 = /^[a-f0-9]{64}$/i;

export type CrewPreviewEvidence = Pick<FieldEvidenceDeclaration, 'captureOriginId' | 'checksumSha256' | 'mediaType' | 'sizeBytes' | 'purpose'> & {
  fileId: string;
  originalActorId?: string | null;
};

function readContent(context: FieldContext, metadata: FieldTaskEvidence, signal: AbortSignal, checkActive: () => void,
  trace?: CrewEvidencePreviewTrace, onProgress?: (percent: number) => void) {
  const url = `${fieldEvidencePath(context.projectId, context.taskId, metadata.fileId)}/content`;
  return downloadEvidenceStream(url, { signal, checkActive, trace }, async (response, stream) => {
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (response.status !== 200 || mime !== metadata.mediaType) throw Error('field_preview_mime');
    if (!response.body) throw Error('field_preview_empty');
    const reader = response.body.getReader();
    const buffer = new Uint8Array(metadata.sizeBytes);
    let length = 0;
    let reported = 0;
    try {
      for (;;) {
        stream.check();
        const { done, value } = await reader.read().catch(error => { throw stream.networkError(error); });
        stream.check();
        if (done) return buffer.subarray(0, length);
        if (length + value.length > buffer.length) throw Error('field_preview_size');
        stream.received(value.length);
        buffer.set(value, length);
        length += value.length;
        const percent = Math.floor(length * 20 / buffer.length) * 5;
        if (percent > reported && percent < 100) { reported = percent; onProgress?.(percent); }
      }
    } finally {
      reader.releaseLock();
    }
  });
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
  context: FieldContext;
  captureOriginId: string;
  checksum: string;
  mediaType: string;
  file: File;
}

const previews = createEvidencePreviewFiles<CacheEntry>(entry => removeEvidencePreviewFile(entry.file));
const sameLiveContext = (context: FieldContext) =>
  JSON.stringify(currentFieldContext(context.projectId, context.taskId)) === JSON.stringify(context);
useAuthStore.subscribe(() => previews.clear(entry => !sameLiveContext(entry.context)));

export function createCrewEvidencePreviewCache() {
  let generation = 0;
  let openedContext: FieldContext | undefined;
  return {
    discard(fileId: string) {
      if (openedContext) previews.discard(JSON.stringify([openedContext, fileId]));
    },
    release(retain = false) {
      generation++;
      if (!retain && openedContext) previews.clear(entry => JSON.stringify(entry.context) === JSON.stringify(openedContext));
    },
    async open(context: FieldContext, evidence: CrewPreviewEvidence, signal: AbortSignal, trace?: CrewEvidencePreviewTrace,
      onProgress?: (percent: number) => void) {
      const { fileId, captureOriginId, checksumSha256 } = evidence;
      const key = JSON.stringify([context, fileId]);
      const opened = generation;
      const check = () => {
        if (signal.aborted || opened !== generation) throw new CanceledError('field_preview_cancelled');
        if (!sameLiveContext(context)) throw Error('field_session_changed');
      };
      check();
      openedContext = context;
      if (!isCrewResourceId(fileId) || !isCrewResourceId(captureOriginId) || !SHA256.test(checksumSha256)) throw Error('field_checksum_mismatch');
      // Even on a cache hit, confirm the current actor still has access to this evidence.
      let metadata: FieldTaskEvidence;
      const endMetadata = trace?.begin('API-085');
      try {
        metadata = await getFieldEvidenceReal(context.projectId, context.taskId, fileId, signal, evidenceMetadataRequest);
        check();
        if (metadata?.fileId !== fileId || metadata.state !== 'VERIFIED') throw Error('field_file_not_verified');
        if (metadata.mediaType !== evidence.mediaType || (metadata.mediaType !== 'image/jpeg' && metadata.mediaType !== 'image/png')) throw Error('field_preview_mime');
        if (!Number.isSafeInteger(metadata.sizeBytes) || metadata.sizeBytes <= 0 || metadata.sizeBytes > EVIDENCE_PHOTO_MAX_BYTES ||
            (evidence.sizeBytes != null && evidence.sizeBytes !== metadata.sizeBytes)) throw Error('field_preview_size');
        if (metadata.checksum?.toLowerCase() !== checksumSha256.toLowerCase()) throw Error('field_checksum_mismatch');
      } catch (error) {
        if (!signal.aborted) previews.discard(key);
        throw error;
      } finally { endMetadata?.(); }
      const checksum = checksumSha256.toLowerCase();
      const reusable = previews.take(key);
      if (reusable) {
        try {
          if (reusable.captureOriginId === captureOriginId && reusable.checksum === checksum &&
              reusable.mediaType === metadata.mediaType && reusable.file.exists && reusable.file.size === metadata.sizeBytes) {
            const endHash = trace?.begin('sha256', { source: 'cache' });
            const bytes = await reusable.file.bytes();
            let matches: boolean;
            try {
              check();
              matches = bytes.byteLength === metadata.sizeBytes && await sha256HexOfBytes(bytes) === checksum;
            } finally { bytes.fill(0); endHash?.(); }
            check();
            if (matches) {
              trace?.log('cache-hit', { bytes: metadata.sizeBytes });
              previews.keep(key, reusable);
              return reusable.file.uri;
            }
          }
        } catch {
          removeEvidencePreviewFile(reusable.file);
          check();
        }
        removeEvidencePreviewFile(reusable.file);
      }
      trace?.log('cache-miss', { bytes: metadata.sizeBytes });
      const local = await readLocalPreview(context, evidence, metadata, checksum, check, trace);
      check();
      trace?.log(local ? 'local-first' : 'network-miss', { bytes: metadata.sizeBytes });
      const bytes = local ?? await readContent(context, metadata, signal, check, trace, onProgress);
      if (!local) {
        if (bytes.byteLength !== metadata.sizeBytes) throw Error('field_preview_size');
        const endHash = trace?.begin('sha256', { source: 'network' });
        const digest = await sha256HexOfBytes(bytes).finally(() => endHash?.());
        check();
        if (digest !== checksum) throw Error('field_checksum_mismatch');
      }
      sweepEvidencePreviewFiles();
      const file = new File(Paths.cache, `field-private-v1-${randomUUID()}.${metadata.mediaType === 'image/png' ? 'png' : 'jpg'}`);
      const endWrite = trace?.begin('cache-write');
      try {
        file.create();
        await file.write(bytes);
        check();
        if (!file.exists || file.size !== metadata.sizeBytes) throw Error('field_preview_write');
      } catch (error) {
        removeEvidencePreviewFile(file);
        check();
        throw error instanceof CanceledError ? error : Error('field_preview_write');
      } finally {
        endWrite?.();
      }
      previews.keep(key, { context, captureOriginId, checksum, mediaType: metadata.mediaType, file });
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
