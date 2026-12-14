import { File } from 'expo-file-system';
import { useAuthStore } from '../store/auth';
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
const previews = createEvidencePreviewFiles<Retained>(entry => entry.preview.release());
useAuthStore.subscribe(() => previews.clear(entry => entry.partition !== JSON.stringify(reporterPartition())));

/** Only the direct, versioned evidence of an owned report has a metadata-only recheck. */
export async function openPrivateReportPreview(reportId: string, evidenceId: string,
  source: { scope: string; fileId: string; fileVersion: string }, signal?: AbortSignal,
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
    if (preview) {
      const end = trace?.begin('cache-authority');
      try {
        const { report } = await getOwnReportReal(reportId, signal, evidenceMetadataRequest);
        check();
        if (report.id !== reportId || !report.evidence?.some(item =>
          item.id === evidenceId && item.fileId === source.fileId && item.fileVersion === source.fileVersion)) {
          throw Error('reporter_preview_access');
        }
        const metadata = await getReporterFileMetadata(source.fileId, { ...evidenceMetadataRequest, signal });
        check();
        if (metadata?.id !== source.fileId || metadata.status !== 'VERIFIED' || metadata.version !== source.fileVersion ||
            !metadata.checksumSha256 || !/^[a-f0-9]{64}$/i.test(metadata.checksumSha256)) {
          throw Error('reporter_preview_access');
        }
        const file = new File(preview.uri);
        let matches = false;
        if (metadata.mediaType === preview.mediaType && Number.isSafeInteger(metadata.sizeBytes) &&
            metadata.sizeBytes > 0 && metadata.sizeBytes <= EVIDENCE_PHOTO_MAX_BYTES) {
          try {
            if (file.exists && file.size === metadata.sizeBytes) {
              const bytes = await file.bytes();
              try {
                check();
                matches = bytes.byteLength === metadata.sizeBytes &&
                  await sha256HexOfBytes(bytes) === metadata.checksumSha256.toLowerCase();
              } finally { bytes.fill(0); }
            }
          } catch { check(); }
        }
        check();
        if (!matches) {
          preview.release();
          preview = undefined;
        }
      } finally { end?.(); }
    }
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
