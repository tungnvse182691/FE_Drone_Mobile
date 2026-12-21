import { localOperatorVideo } from './operatorVideoLocal';
import * as FileSystem from 'expo-file-system/legacy';
import { randomUUID } from 'expo-crypto';
import { fetch } from 'expo/fetch';
import { useAuthStore } from '../store/auth';
import { apiClient } from './client';
import { operatorVideoGuard, readOperatorVideos, type OperatorVideoSource } from './operatorVideoReadback';

const STORAGE_RESERVE_BYTES = 64 * 1024 * 1024;
let occupied = false;
export type OperatorVideoLease = {
  videoUri: string;
  file: OperatorVideoSource;
  isPreview?: true;
  isLocal?: true;
  /** In-memory only. The source is the configured API, never a public object URL. */
  streamHeaders?: Record<string, string>;
  /** Stop and detach the native source synchronously, before cache deletion. */
  attachPlayer: (detach: () => void) => () => void;
  dispose: () => Promise<void>;
};

function videoContentSource(fileId: string, previewEtag?: string) {
  const base = apiClient.defaults.baseURL, token = useAuthStore.getState().token;
  if (!base || !/^https?:\/\/[^@?#\s]+$/.test(base) || !token) throw Error('operator_video_transport_invalid');
  const path = previewEtag ? 'preview/content' : 'content';
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (previewEtag) headers['If-Match'] = previewEtag;
  return { uri: `${base.replace(/\/$/, '')}/files/${encodeURIComponent(fileId)}/${path}`, headers };
}

type PreviewMetadata = {
  status: string;
  profile: string;
  sourceVideoFileId: string;
  sourceChecksumSha256: string;
  checksumSha256: string;
  sizeBytes: number;
  mediaType: string;
};
const sha256Pattern = /^[0-9a-f]{64}$/i;

async function readVideoPreview(file: OperatorVideoSource, signal: AbortSignal) {
  if (!sha256Pattern.test(file.checksumSha256)) return null;
  const response = await apiClient.get<PreviewMetadata>(`/files/${encodeURIComponent(file.fileId)}/preview`, {
    signal,
    // Preview discovery is optional. Bound it independently of original playback.
    timeout: 4000,
    validateStatus: status => status === 200 || status === 404 || status >= 500,
  }).catch((error: unknown) => {
    const code = (error as { code?: string })?.code;
    if (code !== 'ECONNABORTED' && code !== 'ETIMEDOUT') throw error;
    return null;
  });
  if (response?.status !== 200) return null;
  const preview = response.data;
  if (preview?.status !== 'READY' || preview.profile !== 'silent-h264-1080-half-v2') return null;
  if (preview.sourceVideoFileId !== file.fileId || typeof preview.sourceChecksumSha256 !== 'string' ||
      preview.sourceChecksumSha256.toLowerCase() !== file.checksumSha256.toLowerCase() ||
      typeof preview.checksumSha256 !== 'string' || !sha256Pattern.test(preview.checksumSha256) || preview.mediaType !== 'video/mp4' ||
      !Number.isSafeInteger(preview.sizeBytes) || preview.sizeBytes <= 0 || preview.sizeBytes >= file.sizeBytes) {
    throw Error('operator_video_preview_mismatch');
  }
  return { etag: `"${preview.checksumSha256}"`, sizeBytes: preview.sizeBytes };
}

async function verifyProbeByte(response: Awaited<ReturnType<typeof fetch>>) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('operator_video_range_invalid');
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1) throw Error('operator_video_range_invalid');
    }
    if (bytes !== 1) throw Error('operator_video_range_invalid');
  } finally { reader.releaseLock(); }
}

function playbackLease(source: Omit<OperatorVideoLease, 'attachPlayer' | 'dispose'>): OperatorVideoLease {
  let detachPlayer: (() => void) | undefined, disposed = false;
  const lease: OperatorVideoLease = {
    ...source,
    attachPlayer(detach) {
      if (disposed || detachPlayer) throw Error('operator_video_lease_unavailable');
      const stop = () => { if (detachPlayer === stop) { detachPlayer = undefined; detach(); } };
      detachPlayer = stop;
      return stop;
    },
    async dispose() { disposed = true; detachPlayer?.(); },
  };
  return lease;
}

/** Verify the deployed endpoint and exact authorized MP4 before handing it to the native player. */
export async function openOperatorVideo(scope: string, taskId: string, projectId: string, datasetId: string, fileId: string,
  signal: AbortSignal, onProgress: (percent: number | null) => void, original = false, skipLocal = false): Promise<OperatorVideoLease> {
  const guard = operatorVideoGuard(scope);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel);
  const unsubscribe = useAuthStore.subscribe(() => { try { guard.check(); } catch { cancel(); } });
  const check = () => { guard.check(); if (signal.aborted || controller.signal.aborted) throw Error('operator_video_cancelled'); };
  async function probeSource(file: OperatorVideoSource, preview?: { etag: string; sizeBytes: number }) {
    const probe = new AbortController();
    const cancelProbe = () => probe.abort();
    const source = videoContentSource(fileId, preview?.etag);
    controller.signal.addEventListener('abort', cancelProbe);
    const timer = setTimeout(cancelProbe, 10000);
    try {
      const response = await fetch(source.uri, {
        headers: { ...source.headers, Range: 'bytes=0-0' },
        credentials: 'omit', redirect: 'error', signal: probe.signal,
      });
      check();
      const size = preview?.sizeBytes ?? file.sizeBytes;
      if (preview && [404, 409, 412].includes(response.status)) return null;
      if (response.status !== 200 && response.status !== 206) throw { response: { status: response.status } };
      if (response.headers.get('content-type')?.split(';')[0].trim() !== 'video/mp4') throw Error('operator_video_bytes_invalid');
      if (response.status === 200) {
        if (response.headers.get('content-length') !== String(size)) throw Error('operator_video_bytes_invalid');
        return null;
      }
      if (response.headers.get('content-range') !== `bytes 0-0/${size}` || response.headers.get('content-length') !== '1' ||
          preview && response.headers.get('etag') !== preview.etag) throw Error('operator_video_range_invalid');
      await verifyProbeByte(response);
      check();
      return playbackLease({ file, isPreview: preview ? true : undefined, videoUri: source.uri, streamHeaders: source.headers });
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', cancelProbe);
      cancelProbe();
    }
  }
  try {
    check();
    const detail = await readOperatorVideos(scope, taskId, projectId, datasetId, controller.signal); check();
    const file = detail.videos.find(source => source.fileId === fileId);
    if (!file) throw Error('operator_video_source_mismatch');
    if (!skipLocal) {
      const uri = await localOperatorVideo(taskId, projectId, file, controller.signal, check);
      check();
      if (uri) return playbackLease({ file, videoUri: uri, isLocal: true });
    }
    if (!original) {
      const preview = await readVideoPreview(file, controller.signal); check();
      if (preview) {
        const lease = await probeSource(file, preview); check();
        if (lease) return lease;
      }
    }
    const lease = await probeSource(file); check();
    if (lease) return lease;
    // Range was ignored. Reuse the current readback and revalidate after transfer.
    return await downloadVideoFile(scope, taskId, projectId, datasetId, file, controller.signal, onProgress);
  } finally {
    signal.removeEventListener('abort', cancel);
    unsubscribe();
    guard.close();
  }
}

/** One preview only; dedicated disposable cache never references upload/draft/source directories. */
export async function downloadOperatorVideo(scope: string, taskId: string, projectId: string, datasetId: string, fileId: string,
  signal: AbortSignal, onProgress: (percent: number | null) => void): Promise<OperatorVideoLease> {
  if (occupied) throw Error('operator_video_busy');
  const detail = await readOperatorVideos(scope, taskId, projectId, datasetId, signal);
  const file = detail.videos.find(source => source.fileId === fileId);
  if (!file) throw Error('operator_video_source_mismatch');
  return downloadVideoFile(scope, taskId, projectId, datasetId, file, signal, onProgress);
}

async function downloadVideoFile(scope: string, taskId: string, projectId: string, datasetId: string, file: OperatorVideoSource,
  signal: AbortSignal, onProgress: (percent: number | null) => void): Promise<OperatorVideoLease> {
  if (occupied) throw Error('operator_video_busy');
  occupied = true;
  let directory: string | null = null, transfer: ReturnType<typeof FileSystem.createDownloadResumable> | undefined;
  let disposed = false, stopped = signal.aborted;
  let detachPlayer: (() => void) | undefined, disposal: Promise<void> | undefined;
  let guard: ReturnType<typeof operatorVideoGuard> | undefined;
  const cancel = () => { stopped = true; void transfer?.cancelAsync().catch(() => undefined); };
  const dispose = () => {
    if (disposal) return disposal;
    disposed = true;
    disposal = (async () => {
      // A failed detach keeps the file and cache lock: never delete a live source.
      detachPlayer?.(); detachPlayer = undefined;
      try { if (directory) await FileSystem.deleteAsync(directory, { idempotent: true }); }
      finally { occupied = false; }
    })();
    return disposal;
  };
  const attachPlayer = (detach: () => void) => {
    if (disposed || detachPlayer) throw Error('operator_video_lease_unavailable');
    let attached = true;
    const stop = () => { if (attached) { detach(); attached = false; detachPlayer = undefined; } };
    detachPlayer = stop;
    return stop;
  };
  const check = () => { guard?.check(); if (stopped || signal.aborted) throw Error('operator_video_cancelled'); };
  const authUnsubscribe = useAuthStore.subscribe(() => { try { guard?.check(); } catch { cancel(); } });
  signal.addEventListener('abort', cancel);
  // A large file may take longer than three minutes; expire stalled transfers only.
  let timeout = setTimeout(cancel, 180000), lastBytesWritten = 0;
  try {
    guard = operatorVideoGuard(scope); check();
    const source = videoContentSource(file.fileId);
    if (!FileSystem.cacheDirectory) throw Error('operator_video_transport_invalid');
    const root = `${FileSystem.cacheDirectory}roadguard-operator-video-preview-v1/`;
    // Remove leftovers from a terminated app. This namespace contains previews only.
    await FileSystem.deleteAsync(root, { idempotent: true }); check();
    const freeBytes = await FileSystem.getFreeDiskStorageAsync(); check();
    if (!Number.isFinite(freeBytes) || freeBytes < file.sizeBytes + STORAGE_RESERVE_BYTES) throw Error('operator_video_storage_insufficient');
    directory = `${root}${randomUUID()}/`;
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true }); check();
    const videoUri = `${directory}video.mp4`;
    transfer = FileSystem.createDownloadResumable(source.uri, videoUri,
      { headers: source.headers, cache: false }, progress => {
        if (progress.totalBytesWritten > file.sizeBytes || progress.totalBytesExpectedToWrite > file.sizeBytes) { cancel(); return; }
        if (progress.totalBytesWritten > lastBytesWritten) {
          lastBytesWritten = progress.totalBytesWritten;
          clearTimeout(timeout); timeout = setTimeout(cancel, 180000);
        }
        try {
          check();
          onProgress(progress.totalBytesExpectedToWrite === file.sizeBytes && progress.totalBytesWritten >= 0
            ? Math.floor(progress.totalBytesWritten * 100 / file.sizeBytes)
            : null);
        } catch { cancel(); }
      });
    const response = await transfer.downloadAsync(); check();
    if (!response || response.status !== 200) throw { response: { status: response?.status } };
    const mime = Object.entries(response.headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1]?.split(';')[0].trim();
    const info = await FileSystem.getInfoAsync(videoUri); check();
    if (mime !== 'video/mp4' || !info.exists || info.isDirectory || info.size !== file.sizeBytes) throw Error('operator_video_bytes_invalid');
    // Recheck server authority after the potentially long transfer, before any playback.
    const current = await readOperatorVideos(scope, taskId, projectId, datasetId, signal); check();
    const currentFile = current.videos.find(source => source.fileId === file.fileId);
    if (!currentFile || currentFile.sizeBytes !== file.sizeBytes || currentFile.checksumSha256 !== file.checksumSha256) throw Error('operator_video_source_changed');
    check(); onProgress(100);
    return { videoUri, file, attachPlayer, dispose };
  } catch (error) { await transfer?.cancelAsync().catch(() => undefined); await dispose(); throw error; }
  finally { clearTimeout(timeout); signal.removeEventListener('abort', cancel); authUnsubscribe(); guard?.close(); }
}
