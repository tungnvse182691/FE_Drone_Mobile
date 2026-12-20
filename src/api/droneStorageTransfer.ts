import { fetch } from 'expo/fetch';

const STORAGE_CODES = new Set(['AccessDenied', 'SignatureDoesNotMatch', 'RequestExpired', 'ExpiredToken',
  'InvalidAccessKeyId', 'RequestTimeTooSkewed', 'InvalidToken', 'NoSuchUpload']);

export function parseDroneRetryAfterMs(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return;
  if (/^\d+$/.test(value.trim())) return Number(value) * 1000;
  if (!/^[A-Za-z]{3}/.test(value.trim())) return;
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
}

/** Bounded, transient XML inspection. Never retain Message, Resource or signed URL. */
async function storageErrorCode(response: Response): Promise<string> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    reader = response.body?.getReader();
    if (!reader) return 'UNKNOWN';
    let xml = '', complete = false;
    for (let chunks = 0; chunks < 32; chunks++) {
      const { done, value } = await reader.read();
      if (done) { complete = true; break; }
      if (!value || xml.length + value.byteLength > 8192) return 'UNKNOWN';
      // S3 Code values and XML delimiters are ASCII; no body decoding/logging needed.
      for (const byte of value) xml += String.fromCharCode(byte);
    }
    if (!complete || !/^(?:<\?xml[^>]*>\s*)?<Error>[\s\S]*<\/Error>\s*$/.test(xml.trim())) return 'UNKNOWN';
    const codes = [...xml.matchAll(/<Code>([A-Za-z]+)<\/Code>/g)];
    return codes.length === 1 && STORAGE_CODES.has(codes[0][1]) ? codes[0][1] : 'UNKNOWN';
  } catch { return 'UNKNOWN'; }
  finally {
    // Diagnostic cleanup must not replace the original HTTP error or delay recovery.
    try { void reader?.cancel().catch(() => {}); } catch { /* already closed */ }
    try { reader?.releaseLock(); } catch { /* already released */ }
  }
}

/** Storage is a separate origin: never attach API credentials or log its URL. */
export async function putDroneStorageBytes(url: string, bytes: ArrayBuffer | Blob | Uint8Array, mediaType: string, signal?: AbortSignal): Promise<string> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const timeout = setTimeout(() => controller.abort(), 120000);
  try {
    if (signal?.aborted) throw Error('drone_upload_paused');
    // Expo accepts typed bytes directly; RN XHR otherwise base64 encodes them.
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'PUT', body: bytes as BodyInit, credentials: 'omit',
        headers: { 'Content-Type': mediaType }, signal: controller.signal,
      });
    } catch {
      if (signal?.aborted) throw Error('drone_upload_paused');
      throw Object.assign(new Error('drone_storage_part_unreachable'), {
        code: controller.signal.aborted ? 'ETIMEDOUT' : 'ERR_NETWORK',
      });
    }
    if (!response.ok) {
      // Only storage authorization errors need the bounded XML diagnostic for URL renewal.
      const inspectCode = response.status === 400 || response.status === 403;
      const storageCode = inspectCode ? await storageErrorCode(response) : 'UNKNOWN';
      if (!inspectCode) void response.body?.cancel().catch(() => {});
      throw Object.assign(new Error('drone_storage_part_rejected'), {
        response: { status: response.status }, storageCode,
        retryAfterMs: parseDroneRetryAfterMs(response.headers?.get?.('retry-after')),
      });
    }
    const etag = response.headers.get('etag');
    if (!etag?.trim()) throw Error('drone_upload_part_etag_missing');
    return etag;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
