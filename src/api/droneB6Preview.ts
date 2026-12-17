import { apiClient } from './client';

const FILE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/i;
const NOT_READY = ['PENDING', 'PROCESSING', 'ABSENT', 'FAILED'] as const;
type PreviewMetadata = {
  sourceVideoFileId?: string;
  status?: string;
  checksumSha256?: string;
  sizeBytes?: number;
  contentPath?: string;
  mediaType?: string;
};

export type DroneB6PreviewState = {
  status: typeof NOT_READY[number];
} | {
  status: 'READY';
  uri: string;
  etag: string;
};

export function droneB6PreviewHttpStatus(error: unknown): number | undefined {
  return (error as { response?: { status?: number } } | null)?.response?.status;
}

/** B6.1 plays a current clip's private progressive preview, using the same API as M16. */
export async function readDroneB6Preview(videoFileId: string, signal: AbortSignal): Promise<DroneB6PreviewState> {
  const fileId = videoFileId.toLowerCase();
  const base = apiClient.defaults.baseURL?.replace(/\/+$/, '');
  if (!FILE_ID.test(fileId) || !base || !/^https?:\/\/[^@?#\s]+\/api\/v1$/i.test(base)) {
    throw new Error('b6_preview_invalid_source');
  }
  const path = `/files/${fileId}/preview`;
  const request = { baseURL: base, signal, timeout: 12000 };

  for (let attempt = 0; ; attempt++) {
    const { data } = await apiClient.get<PreviewMetadata>(path, request);
    if (signal.aborted || typeof data?.sourceVideoFileId !== 'string' || data.sourceVideoFileId.toLowerCase() !== fileId) {
      throw new Error('b6_preview_invalid_source');
    }
    const waiting = NOT_READY.find(status => status === data.status);
    if (waiting) return { status: waiting };
    const size = data.sizeBytes ?? 0;
    if (data.status !== 'READY' || data.contentPath !== `/api/v1${path}/content` ||
        data.mediaType !== 'video/mp4' || !Number.isSafeInteger(size) || size <= 0 ||
        !data.checksumSha256 || !SHA256.test(data.checksumSha256)) {
      throw new Error('b6_preview_invalid_metadata');
    }
    const etag = `"${data.checksumSha256}"`;
    try {
      const sample = await apiClient.get<ArrayBuffer>(`${path}/content`, {
        ...request,
        headers: { Range: 'bytes=0-0', 'If-Match': etag },
        responseType: 'arraybuffer',
      });
      if (signal.aborted || sample.status !== 206 || sample.data?.byteLength !== 1 ||
          sample.headers['content-range'] !== `bytes 0-0/${size}` || sample.headers.etag !== etag ||
          !/^video\/mp4(?:;|$)/i.test(String(sample.headers['content-type']))) {
        throw new Error('b6_preview_invalid_range');
      }
      return { status: 'READY', uri: `${base}${path}/content`, etag };
    } catch (error) {
      const status = droneB6PreviewHttpStatus(error);
      // Re-read state and representation size before retrying a changed preview.
      if (signal.aborted || attempt > 0 || (status !== 409 && status !== 412 && status !== 416)) throw error;
    }
  }
}
