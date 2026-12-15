import { useCallback, useEffect, useMemo, useState } from 'react';
import type { OwnReportDto, ReporterProgressResponseDto } from '../api/reporterApi';

type ProgressById = Readonly<Record<string, ReporterProgressResponseDto | undefined>>;
const NO_PROGRESS: ProgressById = {};
const MAX_PARALLEL_READS = 5;

export function useReporterListProgress(
  scope: string | null | undefined,
  reports: readonly OwnReportDto[],
  read: (id: string, signal?: AbortSignal) => Promise<ReporterProgressResponseDto>,
) {
  const reportIds = useMemo(() => reports.map(report => report.id), [reports]);
  const idsKey = reportIds.join(',');
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    scope: string;
    idsKey: string;
    revision: number;
    byId: ProgressById;
  }>();
  const reload = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    if (!scope || revision === 0 || !idsKey || typeof read !== 'function') return;
    const controller = new AbortController();
    const { signal } = controller;
    const pendingIds = idsKey.split(',').values();
    const byId: Record<string, ReporterProgressResponseDto> = {};
    async function readPendingReports() {
      for (const id of pendingIds) {
        if (signal.aborted) return;
        try {
          const progress = await read(id, signal);
          if (progress?.reportId === id) byId[id] = progress;
        } catch {
          // Missing reads stay absent, so callers can distinguish them from a confirmed empty request.
        }
      }
    }
    void Promise.all(Array.from({ length: MAX_PARALLEL_READS }, readPendingReports)).then(() => {
      if (!signal.aborted) setSnapshot({ scope, idsKey, revision, byId });
    });
    return () => controller.abort();
  }, [scope, idsKey, revision, read]);

  const currentScope = snapshot?.scope === scope ? snapshot : undefined;
  const byId = currentScope?.byId ?? NO_PROGRESS;
  const pending = Boolean(scope && idsKey && typeof read === 'function' &&
    (currentScope?.idsKey !== idsKey || currentScope?.revision !== revision));
  return {
    byId,
    pending,
    failed: !pending && reportIds.some(id => !byId[id]),
    reload,
  };
}
