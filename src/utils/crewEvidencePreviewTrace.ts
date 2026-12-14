type Stage = 'API-085' | 'API-086-headers' | 'API-086-body' | 'local-lookup' | 'local-read' |
  'sha256' | 'cache-write' | 'image-decode';

let sequence = 0;

/** Development timings only. Log durations and counts, without evidence or actor identifiers. */
export function createCrewEvidencePreviewTrace() {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return undefined;
  const trace = ++sequence;
  const opened = performance.now();
  const log = (stage: string, fields: object = {}) => {
    console.info('[CrewEvidencePreview]', { trace, stage, totalMs: Math.round(performance.now() - opened), ...fields });
  };
  return {
    log,
    begin(stage: Stage, fields: object = {}) {
      const started = performance.now();
      return () => log(stage, { ...fields, durationMs: Math.round(performance.now() - started) });
    },
  };
}

export type CrewEvidencePreviewTrace = NonNullable<ReturnType<typeof createCrewEvidencePreviewTrace>>;
