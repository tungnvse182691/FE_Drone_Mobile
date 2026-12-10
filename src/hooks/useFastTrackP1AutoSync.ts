import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../store/auth';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { openOfflineJournal, sameOfflinePartition, subscribeOfflineJournal } from '../api/crewOfflineJournal';
import { offlineRepairDossierTaskId } from '../api/crewNormalOfflineState';
import { normalOfflineCloseoutConfirmed, syncNormalOfflineDossier } from '../api/crewNormalOffline';

const delay = (failures: number) => Math.min(60_000, 5_000 * 2 ** Math.min(failures, 4));
const retryable = (error: unknown) => {
  const e = error as { message?: string; code?: string; response?: { status?: number } };
  const status = e?.response?.status;
  return (status != null && (status === 408 || status === 429 || status >= 500)) ||
    ['ERR_NETWORK','ECONNABORTED','ETIMEDOUT'].includes(e?.code ?? '') ||
    ['repair_busy','repair_reconciliation_pending','field_verification_pending','Network request failed'].includes(e?.message ?? '');
};

/** Resume signed P1 only. No network dependency: retry with backoff while the app is active. */
export function useFastTrackP1AutoSync() {
  const queryClient = useQueryClient();
  const identityKey = useSyncExternalStore(useAuthStore.subscribe, () => JSON.stringify(currentQueueIdentity()));
  useEffect(() => {
    const identity = JSON.parse(identityKey) as QueueIdentity | null;
    if (identity?.role !== 'REPAIR_CREW') return;
    let active = true, running = false, requested = false;
    let timer: ReturnType<typeof setTimeout> | undefined, failures = 0;
    const stopped = new Set<string>();
    const canRun = () => active && AppState.currentState !== 'background' && AppState.currentState !== 'inactive' &&
      sameQueueIdentity(identity);
    function schedule(ms: number) {
      if (!canRun()) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = undefined; void tick(); }, ms);
    }
    async function tick() {
      if (!canRun() || running) return;
      running = true;
      requested = false;
      let retry = false;
      try {
        const rows = await (await openOfflineJournal(identity!)).list();
        for (const record of rows) {
          if (!canRun()) break;
          if (record.proof.fastTrackP1 !== true || !sameOfflinePartition(record.identity, identity!) ||
            record.terminalItems?.length || stopped.has(record.id) ||
            !['PREPARED','IN_FLIGHT','UNKNOWN_OUTCOME','RECEIVED','RECONCILED'].includes(record.phase)) continue;
          const taskId = offlineRepairDossierTaskId(record);
          if (!taskId) continue;
          try {
            if (await normalOfflineCloseoutConfirmed(identity!, record)) { stopped.add(record.id); continue; }
            if (!canRun()) break;
            const result = await syncNormalOfflineDossier(identity!, record.projectId, taskId, record);
            if (result.submitted || result.record.terminalItems?.length || result.closeoutPhase === 'REJECTED') stopped.add(record.id);
            else retry = true;
            if (result.submitted && canRun()) {
              void queryClient.invalidateQueries({queryKey:['crew-task',identity!.scope,identity!.environment,record.projectId,taskId]});
              void queryClient.invalidateQueries({predicate:({queryKey})=>queryKey[0]==='crew-inbox' &&
                queryKey[1]===identity!.scope && queryKey.at(-1)===identity!.environment});
            }
          } catch (error) {
            if (retryable(error)) retry = true;
            else if (canRun()) stopped.add(record.id);
          }
        }
      } catch { /* A journal read is local; a new journal event or foreground retries it. */ }
      finally {
        running = false;
        failures = retry ? failures + 1 : 0;
        if (retry || requested) schedule(retry ? delay(failures - 1) : 0);
      }
    }
    const unsubscribe = subscribeOfflineJournal(identity, () => {
      if (running) requested = true;
      else if (!timer) schedule(0);
    });
    const lifecycle = AppState.addEventListener('change', state => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      if (state === 'active') {
        failures = 0;
        if (running) requested = true;
        else schedule(0);
      }
    });
    schedule(0);
    return () => { active = false; if (timer) clearTimeout(timer); lifecycle.remove(); unsubscribe(); };
  }, [identityKey, queryClient]);
}
