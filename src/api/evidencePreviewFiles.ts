import { File, Paths } from 'expo-file-system';

const RETENTION_MS = 2 * 60_000;
// Both callers admit at most 20 MiB per file, so each cache retains at most 40 MiB.
const MAX_RETAINED = 2;
const MAX_REPORTER_RETAINED = 12;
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

const REPORTER_RETAINED_PREFIX = 'reporter-retained-v1-';
const REPORTER_TEMP_NAME = /^reporter-preview-v1-([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:png|jpg))$/i;
const REPORTER_RETAINED_NAME = /^reporter-retained-v1-[a-f0-9]{64}-[a-f0-9]{64}-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:png|jpg)$/i;

/** App-cache copies of private Reporter downloads. Age is measured from the
 * download write so opening the file cannot extend its lifetime. */
export function createReporterPreviewFiles(maxBytes: number, retentionMs = 10 * 60_000) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  function sweep(partition?: string, limit = MAX_REPORTER_RETAINED, budget = maxBytes * MAX_RETAINED) {
    clearTimeout(timer);
    const now = Date.now();
    const candidates: { file: File; expires: number; size: number }[] = [];
    const kept: { file: File; expires: number }[] = [];
    let trimmed = true;
    const remove = (file: File) => {
      removeEvidencePreviewFile(file);
      if (file.exists) trimmed = false;
    };
    try {
      for (const file of Paths.cache.list()) {
        if (!(file instanceof File) || !REPORTER_RETAINED_NAME.test(file.name)) continue;
        const modified = file.modificationTime ?? 0;
        const size = file.size;
        const expires = modified + retentionMs;
        if (modified <= 0 || modified > now || expires <= now || size <= 0 || size > maxBytes ||
            (partition && !file.name.startsWith(REPORTER_RETAINED_PREFIX + partition + '-'))) {
          remove(file);
        } else candidates.push({ file, expires, size });
      }
      candidates.sort((a, b) => b.expires - a.expires);
      for (const entry of candidates) {
        if (kept.length >= limit || entry.size > budget) remove(entry.file);
        else {
          kept.push(entry);
          budget -= entry.size;
        }
      }
    } catch { trimmed = false; }
    const oldest = kept.at(-1);
    if (oldest) timer = setTimeout(() => sweep(), Math.max(1, oldest.expires - Date.now()));
    if (trimmed) return kept.map(({ file }) => file);
  }

  const prefix = (partition: string, key: string) => `${REPORTER_RETAINED_PREFIX}${partition}-${key}-`;
  return {
    sweep,
    find(partition: string, key: string) {
      return sweep(partition)?.find(file => file.name.startsWith(prefix(partition, key)));
    },
    keep(partition: string, key: string, file: File) {
      const name = REPORTER_TEMP_NAME.exec(file.name)?.[1];
      if (!name || file.size <= 0 || file.size > maxBytes) return;
      try {
        if (!sweep(partition, MAX_REPORTER_RETAINED - 1, maxBytes * MAX_RETAINED - file.size)) return;
        // Same-directory rename keeps the original bytes and avoids a second copy.
        file.rename(prefix(partition, key) + name);
        sweep(partition);
        return file;
      } catch { /* The caller can still use the transient download. */ }
    },
    discard(file: File) {
      removeEvidencePreviewFile(file);
      sweep();
    },
    clear() { sweep(undefined, 0); },
  };
}
