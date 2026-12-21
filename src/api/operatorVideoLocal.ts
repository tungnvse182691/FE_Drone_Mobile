import { getOperatorFileMetadataReal } from './droneApi';
import { verifiedVideoUri } from './droneLocalFiles';
import { openDroneUploadJournal } from './droneTaskJournal';
import type { OperatorVideoSource } from './operatorVideoReadback';

export async function localOperatorVideo(taskId: string, projectId: string, file: OperatorVideoSource,
  signal: AbortSignal, check: () => void): Promise<string | null> {
  if (!/^[a-f0-9]{64}$/i.test(file.checksumSha256)) return null;
  const hash = file.checksumSha256.toLowerCase();
  async function findSource() {
    const journal = await openDroneUploadJournal(taskId);
    try {
      check();
      const items = await journal.read('upload');
      check();
      const item = items.find(i => i.taskId === taskId && i.projectId === projectId &&
        i.purpose === 'SURVEY_VIDEO' && i.mimeType === 'video/mp4' && i.status === 'VERIFIED' &&
        i.fileId === file.fileId && i.uploadId && i.receipt?.uploadId === i.uploadId &&
        i.receipt.fileId === file.fileId && i.receipt.status === 'VERIFIED' &&
        i.receipt.checksumSha256 === hash && i.checksumSha256 === hash && i.sizeBytes === file.sizeBytes);
      if (!item?.localFileId || !item.localUri) return null;
      return verifiedVideoUri(taskId, projectId, item.localFileId, item.localUri, file.sizeBytes, hash, check);
    } finally { journal.close(); }
  }
  // A missing or damaged local draft is recoverable. A denied file request is not.
  const uri = await findSource().catch(() => null);
  check();
  if (!uri) return null;
  const metadata = await getOperatorFileMetadataReal(file.fileId, signal);
  check();
  if (metadata.id !== file.fileId || metadata.status !== 'VERIFIED' || !metadata.version?.trim() ||
      metadata.mediaType !== 'video/mp4' || metadata.sizeBytes !== file.sizeBytes ||
      metadata.checksumSha256?.toLowerCase() !== hash) throw Error('operator_video_source_mismatch');
  return uri;
}
