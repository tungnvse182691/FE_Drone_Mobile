export type UploadRateSample = {
  baselineBytes: number;
  sentBytes: number;
  totalBytes: number;
  startedAtMs: number;
  sampledAtMs: number;
};

export const uploadRateNow = () => globalThis.performance?.now() ?? Date.now();

/** The first callback includes resumed parts. Count only new durable part ACKs. */
export function uploadRateSample(previous: UploadRateSample | null, sent: number, total: number, now: number): UploadRateSample | null {
  if (!Number.isSafeInteger(sent) || !Number.isSafeInteger(total) || sent < 0 || total <= 0 || sent > total || !Number.isFinite(now) || now < 0) return previous;
  if (previous && (total !== previous.totalBytes || sent < previous.sentBytes || now < previous.sampledAtMs)) return previous;
  return {baselineBytes:previous?.baselineBytes ?? sent, sentBytes:sent, totalBytes:total,
    startedAtMs:previous?.startedAtMs ?? now, sampledAtMs:now};
}

export function uploadBytesPerSecond(sample: UploadRateSample | null, now: number): number | null {
  if (!sample || !Number.isFinite(now) || now <= sample.startedAtMs || now < sample.sampledAtMs || sample.sentBytes <= sample.baselineBytes) return null;
  const rate = (sample.sentBytes - sample.baselineBytes) * 1000 / (now - sample.startedAtMs);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}
