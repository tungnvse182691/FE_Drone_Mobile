import { File, Paths } from 'expo-file-system';
import { useAuthStore } from '../store/auth';
import type { ReporterLocalPreview } from '../store/reporterEvidence';
import type { CrewEvidencePreviewTrace } from '../utils/crewEvidencePreviewTrace';
import { passwordSessionIdentity } from './authApi';
import { apiClient } from './client';
import { createEvidencePreviewFiles } from './evidencePreviewFiles';
import { EVIDENCE_PHOTO_MAX_BYTES, evidenceMetadataRequest } from './evidencePreviewTransport';
import { downloadReportEvidenceReal, getOwnReportReal, type ReporterEvidencePreview } from './reporterApi';
import { getReporterFileMetadata, isReporterSession, sha256HexOfBytes } from './uploads';

function reporterPartition() {
  const auth = useAuthStore.getState();
  const scope = passwordSessionIdentity(auth.token);
  return isReporterSession(auth) && scope && JSON.parse(scope)[0] === auth.user?.id
    ? { scope, environment: apiClient.defaults.baseURL ?? '' } : null;
}

type Retained = { partition: string; preview: ReporterEvidencePreview };
const previews = createEvidencePreviewFiles<Retained>(entry => entry.preview.release(), 10 * 60_000);
useAuthStore.subscribe(() => previews.clear(entry => entry.partition !== JSON.stringify(reporterPartition())));

function originalFile(original?: ReporterLocalPreview): File | undefined {
  if (!original || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(jpg|png)$/i.test(original.fileName) ||
      !Number.isSafeInteger(original.sizeBytes) || original.sizeBytes <= 0 || original.sizeBytes > EVIDENCE_PHOTO_MAX_BYTES) return;
  try {
    const file = new File(Paths.document, 'reporter-photos-v1', original.fileName);
    if (file.uri === original.uri && file.exists && file.size === original.sizeBytes) return file;
  } catch { /* An unavailable original can be fetched through the report. */ }
}

async function matchesBytes(file: File, size: number, digest: string, check: () => void, trace?: CrewEvidencePreviewTrace) {
  try {
    if (!file.exists || file.size !== size) return false;
    const endRead = trace?.begin('file-read', { bytes: size });
    const bytes = await file.bytes().finally(() => endRead?.());
    try {
      check();
      if (bytes.byteLength !== size) return false;
      const endHash = trace?.begin('file-checksum');
      const checksum = await sha256HexOfBytes(bytes).finally(() => endHash?.());
      check();
      return checksum === digest;
    } finally { bytes.fill(0); }
  } catch { check(); return false; }
}

/** Only the direct, versioned evidence of an owned report has a metadata-only recheck. */
export async function openPrivateReportPreview(reportId: string, evidenceId: string,
  source: { scope: string; fileId: string; fileVersion: string; localPreview?: ReporterLocalPreview }, signal?: AbortSignal,
  onProgress?: (percent: number) => void, trace?: CrewEvidencePreviewTrace): Promise<ReporterEvidencePreview> {
  const context = reporterPartition();
  const partition = JSON.stringify(context);
  const sameSession = () => context?.scope === source.scope && JSON.stringify(reporterPartition()) === partition;
  const check = () => { if (signal?.aborted || !sameSession()) throw Error('reporter_preview_cancelled'); };
  check();
  const key = JSON.stringify([partition, reportId, evidenceId, source.fileId, source.fileVersion]);
  const retained = previews.take(key);
  let preview = retained?.preview;
  try {
    const original = source.localPreview;
    const originalBytes = originalFile(original);
    if (preview || originalBytes) {
      const end = trace?.begin('cache-authority');
      try {
        const endReport = trace?.begin('report-authority');
        const endMetadata = trace?.begin('file-metadata');
        const [{ report }, metadata] = await Promise.all([
          getOwnReportReal(reportId, signal, evidenceMetadataRequest).finally(() => endReport?.()),
          getReporterFileMetadata(source.fileId, { ...evidenceMetadataRequest, signal }).finally(() => endMetadata?.()),
        ]);
        check();
        if (report.id !== reportId || !report.evidence?.some(item =>
          item.id === evidenceId && item.fileId === source.fileId && item.fileVersion === source.fileVersion)) {
          throw Error('reporter_preview_access');
        }
        if (metadata?.id !== source.fileId || metadata.status !== 'VERIFIED' || metadata.version !== source.fileVersion ||
            !metadata.checksumSha256 || !/^[a-f0-9]{64}$/i.test(metadata.checksumSha256)) {
          throw Error('reporter_preview_access');
        }
        const { sizeBytes, mediaType } = metadata;
        const digest = metadata.checksumSha256.toLowerCase();
        if (original && originalBytes && original.mediaType === mediaType && original.sizeBytes === sizeBytes &&
            original.checksumSha256 === digest && await matchesBytes(originalBytes, sizeBytes, digest, check, trace)) {
          check();
          preview?.release();
          trace?.log('local-hit', { bytes: sizeBytes });
          // The upload original outlives the viewer. Only disposable copies are evicted.
          return { uri: originalBytes.uri, mediaType, release() {} };
        }
        check();
        if (preview && (mediaType !== preview.mediaType || !Number.isSafeInteger(sizeBytes) ||
            sizeBytes <= 0 || sizeBytes > EVIDENCE_PHOTO_MAX_BYTES ||
            !await matchesBytes(new File(preview.uri), sizeBytes, digest, check, trace))) {
          preview.release();
          preview = undefined;
        }
      } finally { end?.(); }
    }
    check();
    trace?.log(preview ? 'cache-hit' : 'cache-miss');
    const result = preview ?? await downloadReportEvidenceReal(reportId, evidenceId, signal, onProgress, trace);
    preview = result;
    check();
    let released = false;
    return {
      uri: result.uri,
      mediaType: result.mediaType,
      release() {
        if (released) return;
        released = true;
        if (sameSession()) previews.keep(key, { partition, preview: result });
        else result.release();
      },
      discard() {
        if (released) return;
        released = true;
        result.release();
      },
    };
  } catch (error) {
    preview?.release();
    throw error;
  }
}
