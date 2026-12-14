import { AxiosError, AxiosHeaders, CanceledError, type AxiosResponse } from 'axios';
import { fetch as expoFetch } from 'expo/fetch';
import { apiClient } from './client';
import type { CrewEvidencePreviewTrace } from '../utils/crewEvidencePreviewTrace';

// UploadAdmissionPolicy.PhotoMaxBytes. Preview requests own their budget and the
// retry action belongs to the viewer. Auth recovery still belongs to apiClient.
export const EVIDENCE_PHOTO_MAX_BYTES = 20 * 1024 * 1024;
export const evidenceMetadataRequest = { timeout: 8_000, skipTransportRetry: true, headers: { 'Cache-Control': 'no-cache, no-store' } };
const CONTENT_DEADLINE_MS = 45_000;
const FIRST_BYTE_TIMEOUT_MS = 25_000;
const CONTENT_IDLE_MS = 15_000;
const PROBLEM_MAX_BYTES = 64 * 1024;

export type EvidencePreviewResponse = Awaited<ReturnType<typeof expoFetch>>;
export interface EvidencePreviewStream {
  check(): void;
  received(bytes: number): void;
  networkError(error: unknown): AxiosError;
}

async function readProblem(body: EvidencePreviewResponse['body'], check: () => void): Promise<unknown> {
  if (!body) return null;
  const reader = body.getReader();
  const buffer = new Uint8Array(PROBLEM_MAX_BYTES);
  let length = 0;
  try {
    for (;;) {
      check();
      const { done, value } = await reader.read();
      check();
      if (done) return JSON.parse(new TextDecoder().decode(buffer.subarray(0, length)));
      if (length + value.length > buffer.length) return null;
      buffer.set(value, length);
      length += value.length;
    }
  } catch {
    check();
    return null;
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function downloadEvidenceStream<T>(url: string, options: {
  signal?: AbortSignal;
  checkActive?(): void;
  trace?: CrewEvidencePreviewTrace;
}, consume: (response: EvidencePreviewResponse, stream: EvidencePreviewStream) => Promise<T>): Promise<T> {
  const { signal, trace, checkActive } = options;
  const deadline = Date.now() + CONTENT_DEADLINE_MS;
  let attempts = 0;
  const { data } = await apiClient.get<T>(url, {
    ...evidenceMetadataRequest,
    timeout: CONTENT_DEADLINE_MS,
    headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' },
    signal,
    adapter: async config => {
      const controller = new AbortController();
      const abort = () => controller.abort();
      const check = () => {
        if (signal?.aborted) throw new CanceledError('evidence_preview_cancelled', config);
        checkActive?.();
        if (controller.signal.aborted || Date.now() >= deadline) {
          throw new AxiosError('evidence_preview_timeout', AxiosError.ECONNABORTED, config);
        }
      };
      const networkError = (error: unknown) => {
        check();
        return AxiosError.from(error, AxiosError.ERR_NETWORK, config);
      };
      const attempt = ++attempts;
      let received = 0;
      let idleTimer: ReturnType<typeof setTimeout> | undefined;
      const resetIdle = (timeout = CONTENT_IDLE_MS) => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(abort, timeout);
      };
      const totalTimer = setTimeout(abort, Math.max(0, deadline - Date.now()));
      signal?.addEventListener('abort', abort, { once: true });
      try {
        check();
        trace?.log('content-request', { attempt });
        resetIdle(FIRST_BYTE_TIMEOUT_MS);
        const endHeaders = trace?.begin('content-headers', { attempt });
        const response = await expoFetch(apiClient.getUri(config), {
          method: 'GET', headers: config.headers.toJSON(true) as Record<string, string>,
          signal: controller.signal, credentials: 'omit', redirect: 'error',
        }).catch(error => { throw networkError(error); }).finally(() => endHeaders?.());
        check();
        const result: AxiosResponse = {
          status: response.status, statusText: response.statusText,
          headers: new AxiosHeaders(Object.fromEntries(response.headers.entries())), config, data: null,
        };
        if (config.validateStatus && !config.validateStatus(response.status)) {
          result.data = await readProblem(response.body, check);
          throw new AxiosError('evidence_preview_http', response.status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST, config, undefined, result);
        }
        result.data = await consume(response, {
          check,
          networkError,
          received(bytes) {
            if (!bytes) return;
            if (received === 0) trace?.log('content-first-byte', { attempt });
            received += bytes;
            resetIdle();
          },
        });
        check();
        trace?.log('content-complete', { attempt, bytes: received });
        return result;
      } catch (error) {
        trace?.log('content-error', { attempt, bytes: received, cancelled: signal?.aborted === true, timeout: controller.signal.aborted && !signal?.aborted });
        throw error;
      } finally {
        clearTimeout(totalTimer);
        clearTimeout(idleTimer);
        signal?.removeEventListener('abort', abort);
        abort();
      }
    },
  });
  return data;
}
