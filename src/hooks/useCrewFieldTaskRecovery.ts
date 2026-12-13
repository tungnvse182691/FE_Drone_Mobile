import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAuthStore } from '../store/auth';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { subscribeOfflineJournal } from '../api/crewOfflineJournal';
import { readCrewFieldTaskRecovery, type FieldTaskRecovery } from '../api/crewFieldTaskRecovery';

export function useCrewFieldTaskRecovery(projectId?: string, taskId?: string, enabled = true, trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
  const identityKey = useSyncExternalStore(useAuthStore.subscribe, () => enabled ? JSON.stringify(currentQueueIdentity()) : 'null');
  const owner = useMemo(() => JSON.parse(identityKey) as QueueIdentity | null, [identityKey]);
  const key = JSON.stringify([identityKey, projectId, taskId]);
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => setRevision(previous => previous + 1), []);
  const [view, setView] = useState<{ key: string; items: FieldTaskRecovery[]; failed: boolean } | null>(null);
  useFocusEffect(useCallback(() => {
    if (owner?.role !== 'REPAIR_CREW') return;
    let active = true, reading = false, queued = false;
    const read = async () => {
      if (reading) { queued = true; return; }
      reading = true;
      try {
        do {
          queued = false;
          try {
            const items = await readCrewFieldTaskRecovery(owner, projectId && taskId ? { projectId, taskId } : undefined, trace);
            if (active && !queued && sameQueueIdentity(owner)) setView({ key, items, failed: false });
          } catch {
            if (active && !queued && sameQueueIdentity(owner)) {
              setView(previous => ({ key, items: previous?.key === key ? previous.items : [], failed: true }));
            }
          }
        } while (active && queued && sameQueueIdentity(owner));
      } finally { reading = false; }
    };
    const unsubscribe = subscribeOfflineJournal(owner, () => void read());
    void read();
    return () => { active = false; unsubscribe(); };
  }, [owner, key, projectId, taskId, revision, trace]));
  return owner && view?.key === key && sameQueueIdentity(owner) ? { ...view, retry } : null;
}
