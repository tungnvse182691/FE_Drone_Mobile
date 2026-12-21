import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useOperatorReadScope } from './useOperatorReadScope';
import { listOperatorSurveyTasksReal, type OperatorListQuery, type SurveyTaskV2ResponseDto } from '../api/droneApi';
import { readOperatorSnapshot, operatorCachedNotice } from '../api/operatorOfflineCache';

/** Bounded, explicit GET pages. Refresh supersedes in-flight reads, never commands. */
export function useOperatorTaskPages(query: OperatorListQuery = {}) {
  const scope = useOperatorReadScope();
  const filters = { statusGroup: query.statusGroup, status: query.status, search: query.search?.trim() || undefined, limit: query.limit ?? 50 };
  const queryKey = JSON.stringify(filters);
  const context = JSON.stringify([scope.key, queryKey]);
  const currentContext = useRef(context); currentContext.current = context;
  const unfiltered = !filters.statusGroup && !filters.status && !filters.search && filters.limit === 50;
  // Quick filters only show totals from a complete result for this actor and search.
  const countKey = JSON.stringify([scope.key, filters.search]);
  const [totals, setTotals] = useState<{ key: string; all: number; supplement: number; pending: number } | null>(null);
  const serial = useRef(0), busy = useRef(false);
  const [state, setState] = useState({ scope: context, items: [] as SurveyTaskV2ResponseDto[],
    nextCursor: null as string | null, seen: [] as string[], loading: false, error: null as string | null });
  const visible = state.scope === context && !!scope.key;
  const read = useCallback(async (reset: boolean) => {
    const sessionCurrent = scope.capture();
    const isCurrent = () => sessionCurrent() && currentContext.current === context;
    if (!isCurrent() || (!reset && (busy.current || !visible || !state.nextCursor))) return;
    const request = ++serial.current;
    busy.current = true;
    const cursor = reset ? null : state.nextCursor;
    const previous = reset ? [] : state.items, seen = reset ? [] : state.seen;
    setState(s => ({ ...s, ...(visible ? {} : {items: [], nextCursor: null, seen: []}), scope: context, loading: true, error: null }));
    try {
      const page = await readOperatorSnapshot(unfiltered ? `tasks:${cursor ?? ''}` : `tasks:query:${queryKey}:${cursor ?? ''}`, () => listOperatorSurveyTasksReal(cursor, filters.limit, filters));
      if (request !== serial.current || !isCurrent()) return;
      if (!Array.isArray(page.items) || !(page.nextCursor === null || typeof page.nextCursor === 'string' && page.nextCursor.trim()))
        throw Error('invalid_page');
      const consumed = cursor ? [...seen, cursor] : seen;
      const repeated = !!page.nextCursor && consumed.includes(page.nextCursor);
      const items = [...new Map([...previous, ...page.items].map(item => [item.id.toLowerCase(), item])).values()];
      if (!filters.statusGroup && !filters.status) {
        const statuses = items.map(item => item.status?.replace(/_/g, '').toUpperCase());
        setTotals(page.nextCursor || page.cachedAt ? null : {
          key: countKey, all: items.length,
          supplement: statuses.filter(status => status === 'SUPPLEMENTREQUIRED').length,
          pending: statuses.filter(status => status === 'NEWASSIGNED' || status === 'REASSIGNED').length,
        });
      } else {
        // A filtered refresh can reveal changes since the last full list.
        setTotals(old => {
          if (!old || old.key !== countKey || page.cachedAt || page.nextCursor) return null;
          const known = filters.statusGroup === 'WAITING' ? old.pending
            : filters.statusGroup === 'SUPPLEMENT_REQUIRED' ? old.supplement : undefined;
          return items.length > old.all || (known !== undefined && known !== items.length) ? null : old;
        });
      }
      setState({scope: context, items, nextCursor: repeated ? null : page.nextCursor, seen: consumed,
        loading: false, error: repeated ? 'Máy chủ trả con trỏ trang lặp. Vui lòng làm mới danh sách.' : operatorCachedNotice(page.cachedAt)});
    } catch (error) {
      if (request === serial.current && isCurrent()) setTotals(null);
      const invalidCursor = (error as {response?: {status?: number}}).response?.status === 400;
      const denied = [401,403,404].includes((error as {response?: {status?: number}}).response?.status ?? 0);
      if (request === serial.current && isCurrent()) setState(s => ({ ...s, loading: false,
        ...(denied || invalidCursor ? {items: [], nextCursor: null, seen: []} : {}),
        error: invalidCursor ? 'Bộ lọc hoặc con trỏ trang không còn hợp lệ. Làm mới để tải từ trang đầu.' : denied ? 'Không còn quyền đọc danh sách nhiệm vụ. Vui lòng kiểm tra lại phiên đăng nhập.' : 'Chưa tải được trang nhiệm vụ. Danh sách đã tải được giữ lại; vui lòng thử lại.' }));
    } finally { if (request === serial.current) busy.current = false; }
  }, [context, scope.capture, visible, state.nextCursor, state.items, state.seen]);
  // Focus depends only on identity, not each newly loaded page.
  const latest = useRef(read); latest.current = read;
  const refresh = useCallback(() => latest.current(true), []);
  useFocusEffect(useCallback(() => {
    void refresh();
    return () => { serial.current++; busy.current = false; };
  }, [context, refresh]));
  return { totals: visible && totals?.key === countKey ? totals : null, tasks: visible ? state.items : [], nextCursor: visible ? state.nextCursor : null,
    loading: visible && state.loading, error: visible ? state.error : null, ready: visible,
    refresh, loadMore: () => read(false) };
}
