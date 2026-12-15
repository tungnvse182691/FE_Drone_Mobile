import { File, Paths } from 'expo-file-system';

const RETENTION_MS = 2 * 60_000;
// Both callers admit at most 20 MiB per file, so each cache retains at most 40 MiB.
const MAX_RETAINED = 2;
const PREVIEW_NAME = /^(?:field-private|reporter-preview)-v1-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:png|jpg)$/i;
let swept = false;

export function removeEvidencePreviewFile(file: File) {
  try { if (file.exists) file.delete(); } catch { /* The OS can evict app-cache files. */ }
}

/** A process restart has no live preview handles. Remove only files owned by these preview flows. */
export function sweepEvidencePreviewFiles() {
  if (swept) return;
  swept = true;
  try {
    for (const file of Paths.cache.list()) {
      if (file instanceof File && PREVIEW_NAME.test(file.name)) removeEvidencePreviewFile(file);
    }
  } catch { /* A missing/unavailable cache is handled by the normal preview write. */ }
}

export function createEvidencePreviewFiles<T>(dispose: (value: T) => void, retentionMs = RETENTION_MS) {
  const entries = new Map<string, { value: T; expires: number; timer: ReturnType<typeof setTimeout> }>();
  const take = (key: string) => {
    const entry = entries.get(key);
    if (!entry) return;
    entries.delete(key);
    clearTimeout(entry.timer);
    if (entry.expires > Date.now()) return entry.value;
    dispose(entry.value);
  };
  const discard = (key: string) => {
    const value = take(key);
    if (value !== undefined) dispose(value);
  };
  return {
    take,
    discard,
    clear(shouldDiscard: (value: T) => boolean = () => true) {
      for (const [key, entry] of entries) if (shouldDiscard(entry.value)) discard(key);
    },
    keep(key: string, value: T) {
      discard(key);
      const oldest = entries.keys().next().value;
      if (entries.size >= MAX_RETAINED && oldest !== undefined) discard(oldest);
      const timer = setTimeout(() => discard(key), retentionMs);
      entries.set(key, { value, timer, expires: Date.now() + retentionMs });
    },
  };
}
