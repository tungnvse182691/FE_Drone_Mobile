let sequence = 0;

/** Development timings only. Log durations and counts, without evidence or actor identifiers. */
export function createCrewEvidencePreviewTrace(role: 'Crew' | 'Reporter' = 'Crew') {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return undefined;
  const trace = ++sequence;
  const opened = performance.now();
  const log = (stage: string, fields: object = {}) => {
    console.info(`[${role}EvidencePreview]`, { trace, stage, totalMs: Math.round(performance.now() - opened), ...fields });
  };
  return {
    log,
    begin(stage: string, fields: object = {}) {
      const started = performance.now();
      return (result: object = {}) => log(stage, { ...fields, ...result, durationMs: Math.round(performance.now() - started) });
    },
  };
}

export type CrewEvidencePreviewTrace = NonNullable<ReturnType<typeof createCrewEvidencePreviewTrace>>;
