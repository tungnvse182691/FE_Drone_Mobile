import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { listCrewProjectsReal } from '../api/crewApi';
import { readCrewBatch, readCrewBatches, readForCrew, type BatchFilter } from '../api/crewGroupBatch';
import type { QueueIdentity } from '../offline/upload-queue';

// No offline grant or persisted view. Remounting after FIELD must read current assignments.
const readOptions = {
  retry: false, gcTime: 0, refetchOnMount: 'always', networkMode: 'always',
} as const;

function scope(owner: QueueIdentity) {
  return ['crew-group-batches', owner.environment, owner.actor, owner.scope];
}

function nextPage(page: { nextCursor: string | null }) {
  return page.nextCursor ?? undefined;
}

export function useBatchProjects(owner: QueueIdentity) {
  return useInfiniteQuery({
    ...readOptions,
    queryKey: [...scope(owner), 'projects'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => readForCrew(owner, signal, () =>
      listCrewProjectsReal({ cursor: pageParam, limit: 25 })),
    getNextPageParam: nextPage,
  });
}

export function useCrewBatches(owner: QueueIdentity, filter: BatchFilter) {
  return useInfiniteQuery({
    ...readOptions,
    queryKey: [...scope(owner), 'list', filter.projectId, filter.groupId],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => readCrewBatches(owner, { ...filter, afterId: pageParam }, signal),
    getNextPageParam: nextPage,
  });
}

export function useCrewBatch(owner: QueueIdentity, projectId: string, batchId: string) {
  return useQuery({
    ...readOptions,
    queryKey: [...scope(owner), 'detail', projectId, batchId],
    queryFn: ({ signal }) => readCrewBatch(owner, projectId, batchId, signal),
  });
}
