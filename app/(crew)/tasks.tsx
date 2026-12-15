import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, AppState, Clipboard, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, useWindowDimensions, View } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { Chip, type ChipVariant } from '../../src/components/Chip';
import { EmptyState } from '../../src/components/EmptyState';
import { FAB } from '../../src/components/FAB';
import { DEFECT_TYPE_CODES, defectTypeLabel, type DefectTypeCode } from '../../src/constants/defect-types';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, usePathname } from 'expo-router';
import { Button } from '../../src/components/Button';
import { useAuthStore } from '../../src/store/auth';
import { apiClient } from '../../src/api/client';
import { passwordSessionIdentity } from '../../src/api/authApi';
import {
  crewTaskFromWire, crewTaskActionBlock, crewInboxOptions,
  getFieldInspectionTaskDetailReal, isCrewResourceId, validateCrewTaskDetail,
  crewAssignmentCanOpen, crewLocalReadUnavailable, type CrewListQuery, type CrewTask,
  type InspectionTaskPageResponseDto, type OperationalCrewTask,
} from '../../src/api/crewApi';
import {
  classifyCrewR4Error,
  listMyCrewTasksR4,
  type CrewR4TaskSummary,
  type M01CrewTaskListResponse,
} from '../../src/api/crewTaskR4Api';
import { crewTaskFromR4Summary } from '../../src/hooks/useCrewR4TaskFlow';
import { hasMobileR4Contract } from '../../src/api/mobileR4Contract';
import { RoleCode } from '../../src/types/enums';
import { currentQueueIdentity } from '../../src/offline/upload-queue';
import { retainCrewEditorSource, readCrewEditorSource } from '../../src/api/crewOfflineEditorSource';
import { CREW_ASSIGNMENT_ENDED, isCrewAssignmentEnded } from '../../src/api/crewAssignmentAuthority';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { CrewPressable } from '../../src/components/crew/CrewMotion';
import { CrewHomeTaskPressable } from '../../src/components/crew/CrewHomeTaskPressable';
import { crewHomeModeTone } from '../../src/components/crew/crewHomeTones';
import { crewTaskLocationLabel, crewTaskWithCachedLocation } from '../../src/utils/crew-task-location';
import { CrewTaskStatus } from '../../src/components/CrewTaskStatus';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CREW_NOTIFICATIONS, CREW_SYNC_DETAILS } from '../../src/constants/routes';
import { crewTaskDisplayCode, displayCode } from '../../src/utils/display-code';
import { fieldRecoveryDestination, fieldRecoveryForTask, fieldRecoverySummary, fieldRecoveryTitle } from '../../src/api/crewFieldTaskRecovery';
import { useCrewFieldTaskRecovery } from '../../src/hooks/useCrewFieldTaskRecovery';
import type { CrewRepairPresentationSource } from '../../src/hooks/useRepairBootstrap';
import { createCrewTaskOpenTrace, crewTaskOpenParam, type CrewTaskOpenTrace } from '../../src/utils/crewTaskOpenTrace';
export type { CrewTask, OperationalCrewTask } from '../../src/api/crewApi';

type TaskSegment = 'active' | 'done' | 'other';

/** Presentation only: unknown wire states never grant a capability. */
export function crewStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    OFFERED: 'Chờ nhận nhiệm vụ', AWAITING_REPLACEMENT: 'Chờ phân công thay thế',
    NEWASSIGNED: 'Chờ nhận nhiệm vụ', ASSIGNED: 'Chờ nhận nhiệm vụ', ACCEPTED: 'Đã nhận nhiệm vụ',
    INPROGRESS: 'Đang thực hiện', IN_PROGRESS: 'Đang thực hiện',
    STARTED: 'Đang thực hiện', SUBMITTED: 'Đã gửi hồ sơ', SUPPLEMENTREQUIRED: 'Cần bổ sung',
    COMPLETED: 'Hoàn thành nhiệm vụ', REJECTED: 'Đã từ chối', DECLINED: 'Đã từ chối',
    CANCELLED: 'Đã hủy', EXPIRED: 'Hết hạn',
  };
  return labels[status.toUpperCase()] ?? 'Trạng thái chưa được hỗ trợ';
}
export function crewModeLabel(mode: string): string {
  const labels: Record<string, string> = { NORMAL: 'Sửa chữa theo kế hoạch', CONDITIONAL_FT: 'Sửa chữa nhanh có điều kiện',
    MEASURE_ONLY: 'Chỉ đo kiểm', INSPECT_ONLY: 'Chỉ kiểm tra', INSPECT_AND_REPAIR: 'Đo kiểm và xem xét sửa chữa' };
  return labels[mode] ?? 'Chưa có thông tin chế độ';
}

/** Display only; never parse a localized value back into a command. */
export function crewDateTime(value?: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa có thời gian hợp lệ';
  try { return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value)); }
  catch { return 'Chưa có thời gian hợp lệ'; }
}

export function useCrewIdentity() {
  const user = useAuthStore(s => s.user), token = useAuthStore(s => s.token), status = useAuthStore(s => s.status);
  const scope = passwordSessionIdentity(token);
  const enabled = !!scope && !!user && JSON.parse(scope)[0] === user.id && user.role_code === RoleCode.REPAIR_CREW &&
    !user.must_change_password && ['AUTHENTICATED', 'REFRESHING'].includes(status);
  return { user, scope: enabled ? scope : null, enabled };
}
export function crewReadError(error: unknown): string {
  if (isCrewAssignmentEnded(error) || (error as Error | null)?.message === 'field_assignment_reassigned') {
    return 'Nháp và dữ liệu chưa đồng bộ vẫn được lưu trên thiết bị.';
  }
  const status = (error as { response?: { status?: number } })?.response?.status;
  if (status === 503) return classifyCrewR4Error(error).message;
  if (status === 400) return 'Bộ lọc hoặc trang tiếp theo không còn hợp lệ. Tải lại danh sách từ đầu.';
  if (status === 401) return 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.';
  if (status === 403) return 'Bạn không có quyền hoặc không còn được giao nhiệm vụ này.';
  if (status === 409 || status === 412) return 'Dữ liệu nhiệm vụ vừa thay đổi. Vui lòng tải lại để xem phiên bản mới.';
  if (status === 404) return 'Không tìm thấy nhiệm vụ trong phạm vi của bạn.';
  return 'Không tải được dữ liệu nhiệm vụ. Vui lòng thử lại.';
}

function matchesCrewR4Filters(task: CrewTask, filters: CrewListQuery): boolean {
  const upperStatus = task.status.toUpperCase();
  if (filters.statusGroup === 'COMPLETED') {
    if (upperStatus !== 'COMPLETED') return false;
  } else if (filters.statusGroup === 'OTHER') {
    if (!['DECLINED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'AWAITING_REPLACEMENT'].includes(upperStatus)) return false;
  } else if (filters.statusGroup === 'INCOMPLETE') {
    if (['COMPLETED', 'DECLINED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(upperStatus)) return false;
  }
  if (filters.status && upperStatus !== filters.status.toUpperCase()) return false;
  if (filters.mode && task.task_mode !== filters.mode) return false;
  if (filters.acceptance && task.acceptanceOutcome !== filters.acceptance) return false;
  if (filters.search) {
    const q = filters.search.trim().toLowerCase();
    if (
      q &&
      !task.id.toLowerCase().includes(q) &&
      !task.wo_code.toLowerCase().includes(q) &&
      !task.title.toLowerCase().includes(q) &&
      !task.route_code.toLowerCase().includes(q)
    ) {
      return false;
    }
  }
  return true;
}

type R4InboxPage = M01CrewTaskListResponse & { source: 'r4'; asOf: string };
type LegacyInboxPage = InspectionTaskPageResponseDto & { source: 'legacy' };

export function useCrewInbox(filters: CrewListQuery = {}, recoverConnection = false, requested = true, trace?: CrewTaskOpenTrace) {
  const client = useQueryClient();
  const identity = useCrewIdentity();
  const environment = apiClient.defaults?.baseURL ?? '';
  const assertCurrent = () => {
    const current = useAuthStore.getState();
    if (
      !identity.enabled ||
      passwordSessionIdentity(current.token) !== identity.scope ||
      current.user?.id !== identity.user?.id ||
      current.user?.role_code !== RoleCode.REPAIR_CREW ||
      current.user.must_change_password ||
      !['AUTHENTICATED', 'REFRESHING'].includes(current.status) ||
      (apiClient.defaults?.baseURL ?? '') !== environment
    ) {
      throw Error('crew_inbox_session_changed');
    }
  };
  const legacy = crewInboxOptions(identity.scope ?? '', { actorId: identity.user?.id ?? '', assertCurrent }, filters, trace);
  const r4Key = ['crew-r4-inbox', identity.scope ?? '', environment];
  const legacyKey = [...legacy.queryKey, environment];
  const inputValid = requested && legacy.enabled;
  const r4Query = useInfiniteQuery<R4InboxPage>({
    queryKey: r4Key,
    initialPageParam: undefined as string | undefined,
    enabled: identity.enabled && inputValid,
    retry: false,
    refetchOnMount: false,
    queryFn: async ({ pageParam, signal }) => {
      assertCurrent();
      const res = await listMyCrewTasksR4({ cursor: typeof pageParam === 'string' ? pageParam : undefined });
      assertCurrent();
      signal.throwIfAborted();
      return { ...res, source: 'r4', asOf: new Date().toISOString() };
    },
    getNextPageParam: (lastPage, _pages, _last, cursors) =>
      lastPage.nextCursor && !cursors.includes(lastPage.nextCursor) ? lastPage.nextCursor : undefined,
  });
  const m01Status = (r4Query.error as { response?: { status?: number } })?.response?.status;
  const usingLegacy = !r4Query.data?.pages.length && (m01Status === 404 || m01Status === 405) &&
    !hasMobileR4Contract(environment);
  const legacyQuery = useInfiniteQuery<LegacyInboxPage, Error, import('@tanstack/react-query').InfiniteData<LegacyInboxPage>,
    readonly unknown[], string | null>({
    ...legacy,
    enabled: identity.enabled && inputValid && usingLegacy,
    queryKey: legacyKey,
    refetchOnMount: false,
    queryFn: async (context) => ({ ...await legacy.queryFn(context), source: 'legacy' }),
  });
  const query = usingLegacy ? legacyQuery : r4Query;
  const queryKey = usingLegacy ? legacyKey : r4Key;
  const { refetch, isFetched } = query;
  useFocusEffect(useCallback(() => {
    if (!identity.enabled || !inputValid) return;
    if (isFetched) {
      void refetch({ cancelRefetch: false });
    }
    if (!recoverConnection) return;
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void refetch({ cancelRefetch: false });
    });
    return () => listener.remove();
  }, [identity.enabled, inputValid, isFetched, recoverConnection, refetch]));
  const awaitingNetwork = crewLocalReadUnavailable(query.error);
  useFocusEffect(useCallback(() => {
    if (!identity.enabled || !inputValid || !recoverConnection || !awaitingNetwork) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refetch({ cancelRefetch: false });
    }, 5000);
    return () => clearInterval(timer);
  }, [identity.enabled, inputValid, recoverConnection, awaitingNetwork, refetch]));
  const items = new Map<string, CrewTask>();
  let foreign = false;
  const status = (query.error as { response?: { status?: number } })?.response?.status;
  const transient = query.isError && (status == null || status === 408 || status === 429 || status >= 500);
  if (identity.enabled && inputValid && (!query.isError || transient)) {
    for (const page of query.data?.pages ?? []) {
      const pageTasks = page.source === 'legacy'
        ? page.items.map(item => crewTaskFromWire(item))
        : (page.items ?? []).map(crewTaskFromR4Summary);
      for (const item of pageTasks) {
        if (!item.crewId || item.crewId.toLowerCase() !== identity.user!.id.toLowerCase()) {
          foreign = true;
          continue;
        }
        if (!isCrewResourceId(item.assignmentId)) {
          foreign = true;
          continue;
        }
        const key = item.assignmentId.toLowerCase();
        if (isCrewResourceId(item.id) && !items.has(key)) {
          let task = item;
          for (const localDraft of [false, true]) {
            const cached = client.getQueryData<CrewTask | null>([
              'crew-task',
              identity.scope,
              environment,
              task.projectId,
              task.id,
              localDraft,
            ]);
            task = crewTaskWithCachedLocation(task, cached, identity.user!.id);
          }
          if (page.source === 'legacy' || matchesCrewR4Filters(task, filters)) {
            items.set(key, task);
          }
        }
      }
    }
  }
  const validationMessage = legacy.validationMessage ?? null;
  const error = !identity.enabled
    ? 'Vui lòng đăng nhập bằng tài khoản đội sửa chữa.'
    : validationMessage ?? (foreign
      ? 'Dữ liệu phân công không khớp tài khoản hiện tại.'
      : query.isError
        ? crewReadError(query.error)
        : null);
  const stale = !!(transient && !foreign && items.size && identity.enabled);
  const refresh = () =>
    !inputValid
      ? Promise.resolve()
      : status === 400
        ? client.resetQueries({ queryKey, exact: true })
        : query.refetch();
  return {
    ...identity,
    environment,
    query,
    refresh,
    error,
    validationMessage,
    stale,
    usingLegacy,
    tasks: !identity.enabled || !inputValid || foreign || (query.isError && !transient) ? [] : [...items.values()],
  };
}
function renderCrewInboxNotice(inbox: ReturnType<typeof useCrewInbox>, retry = false) {
  if (!inbox.stale && !inbox.error) return null;
  return <View style={styles.inboxNotice}>
    <View style={styles.inboxNoticeMessage}>
      <MaterialIcons name="info-outline" size={20} color={colors.secondary} />
      <Text style={[typography.bodyMd, styles.inboxNoticeText]} accessibilityLiveRegion="polite">{inbox.stale
        ? 'Đang xem bản đã tải. Mở nhiệm vụ để kiểm tra trạng thái mới.'
        : inbox.error}</Text>
    </View>
    {retry ? <CrewPressable accessibilityRole="button" accessibilityLabel="Thử lại"
      accessibilityState={{ busy: !!inbox.query.isFetching, disabled: !inbox.enabled || !!inbox.query.isFetching }}
      disabled={!inbox.enabled || inbox.query.isFetching} style={styles.inboxRetry} onPress={() => { void inbox.refresh(); }}>
      {inbox.query.isFetching ? <ActivityIndicator color={colors.secondary} /> : <MaterialIcons name="refresh" size={20} color={colors.secondary} />}
      <Text style={[typography.labelSm, styles.inboxNoticeText]}>{inbox.query.isFetching ? 'Đang tải…' : 'Thử lại'}</Text>
    </CrewPressable> : null}
  </View>;
}
export function CrewInboxState({ inbox, presentation = 'default' }: { inbox: ReturnType<typeof useCrewInbox>; presentation?: 'default' | 'tasks' | 'home' }) {
  const tasksPresentation = presentation === 'tasks';
  const homePresentation = presentation === 'home';
  if (homePresentation && !inbox.stale && !inbox.error && !inbox.query.isPending && inbox.tasks.length > 0 && !inbox.query.hasNextPage) return null;
  return <Card style={[styles.inboxPanel, tasksPresentation && styles.tasksInboxPanel, homePresentation && styles.homeInboxPanel]}>
    {!homePresentation ? <View style={[styles.inboxHeader, tasksPresentation && styles.tasksInboxHeader]}>
      <View style={styles.inboxHeading}>
        <Text style={[typography.titleMd, styles.inboxTitle]}>{inbox.query.isPending && inbox.enabled ? 'Đang tải nhiệm vụ…' : inbox.error ? 'Chưa tải được nhiệm vụ' : 'Nhiệm vụ được giao'}</Text>
        <Text style={[typography.caption, styles.inboxSubtitle]}>Thống kê trong các nhiệm vụ đã tải.</Text>
      </View>
      <CrewPressable accessibilityRole="button" accessibilityLabel="Tải lại nhiệm vụ"
        accessibilityState={{ busy: !!inbox.query.isFetching, disabled: !inbox.enabled || !!inbox.query.isFetching }}
        disabled={!inbox.enabled || inbox.query.isFetching}
        style={[styles.inboxRefresh, tasksPresentation && styles.tasksInboxRefresh]}
        onPress={() => { void inbox.refresh(); }}>
        {inbox.query.isFetching ? <ActivityIndicator color={colors.secondary} /> : <MaterialIcons name="refresh" size={24} color={colors.secondary} />}
      </CrewPressable>
    </View> : inbox.query.isPending && inbox.enabled ? <Text style={typography.bodyMd}>Đang tải nhiệm vụ…</Text> : null}
    <View style={[styles.inboxBody, tasksPresentation && styles.tasksInboxBody, homePresentation && styles.homeInboxBody]}>
    {renderCrewInboxNotice(inbox, homePresentation || Boolean(inbox.error))}
    {!inbox.error && !inbox.query.isPending && !inbox.tasks.length ? <Text style={typography.bodyMd}>Chưa có nhiệm vụ được giao.</Text> : null}
    <View style={styles.inboxFooter}>
    {!homePresentation && inbox.query.data?.pages[0]?.asOf ? <View style={styles.inboxTimestamp}>
      <Text style={[typography.caption, styles.inboxTimestampText]}>Đã tải lúc: {crewDateTime(inbox.query.data.pages[0].asOf)} (giờ Việt Nam)</Text>
    </View> : null}
    {inbox.query.hasNextPage && !inbox.error ? <View style={[styles.inboxMore, homePresentation && styles.homeInboxMore]}>
      <Button appearance="warm" variant="secondary" title="Tải thêm" icon={<MaterialIcons name="expand-more" size={20} color={colors.secondary} />}
        pressedStyle={{ backgroundColor: '#F3ECD6' }}
        style={[styles.inboxMoreButton, tasksPresentation && styles.tasksInboxMoreButton, homePresentation && styles.homeInboxMoreButton]}
        loading={inbox.query.isFetchingNextPage} disabled={inbox.query.isFetching} onPress={() => { void inbox.query.fetchNextPage(); }} />
    </View> : null}
    </View>
    </View>
  </Card>;
}
/** Mount children only after an owner-scoped detail read. A new sid unmounts old task UI. */
type TaskBoundaryProps = { operational: false; localDraft?: boolean; retainPresentation?: boolean; localDraftFallback?: (task: CrewTask, refresh: () => void, refreshing: boolean) => React.ReactNode; children: (task: CrewTask, editorRevision: number, onlineSource?: CrewRepairPresentationSource, trace?: CrewTaskOpenTrace, revalidation?: { unavailable: boolean; refresh: () => void }) => React.ReactNode } |
  { operational?: true; children: (task: OperationalCrewTask) => React.ReactNode };
function isOperational(task: CrewTask): task is OperationalCrewTask { return !crewTaskActionBlock(task); }
const onlineTaskReads = new WeakSet<CrewTask>();

export function CrewTaskBoundary(props: TaskBoundaryProps) {
  const router = useRouter();
  const operational = props.operational !== false;
  const localDraft = props.operational === false && props.localDraft === true;
  const retainPresentation = props.operational === false && props.retainPresentation === true;
  const [detailRead, setDetailRead] = useState<{ key: string; task: CrewTask; online: boolean } | null>(null);
  const [focusRead, setFocusRead] = useState<{ task: CrewTask } | null>(null);
  const currentFocusRead = useRef<typeof focusRead>(null);
  const focusLifetime = useRef<object | null>(null);
  const refreshSequence = useRef(0);
  const [editorRevision, setEditorRevision] = useState(0);
  const client = useQueryClient();
  const pathname = usePathname();
  const params = useLocalSearchParams<{ id?: string; projectId?: string; local?: string; signed?: string; openTrace?: string }>();
  const explicitLocal = localDraft && (params.local === '1' || params.signed === '1');
  const id = typeof params.id === 'string' ? params.id : '';
  const needsProject = isCrewResourceId(id) && params.projectId == null;
  const trace = useMemo(() => retainPresentation ? createCrewTaskOpenTrace(params.openTrace) : undefined,
    [retainPresentation, params.openTrace, params.id, params.projectId]);
  const inbox = useCrewInbox({}, false, needsProject, trace);
  const matches = needsProject ? inbox.tasks.filter(t => t.id.toLowerCase() === id.toLowerCase()) : [];
  const item = matches.length === 1 ? matches[0] : undefined;
  const projectId = typeof params.projectId === 'string' ? params.projectId : item?.projectId ?? '';
  const validIds = isCrewResourceId(id) && isCrewResourceId(projectId);
  const queryKey = ['crew-task', inbox.scope, inbox.environment, projectId, id, localDraft, ...(explicitLocal ? [true] : [])];
  const detailReadKey = JSON.stringify(queryKey);
  const assertCurrent = () => {
    const current = useAuthStore.getState();
    if (!inbox.enabled || passwordSessionIdentity(current.token) !== inbox.scope ||
        current.user?.id !== inbox.user?.id || current.user?.role_code !== RoleCode.REPAIR_CREW ||
        current.user.must_change_password || !['AUTHENTICATED', 'REFRESHING'].includes(current.status) ||
        (apiClient.defaults?.baseURL ?? '') !== inbox.environment) throw Error('crew_task_session_changed');
  };
  const query = useQuery({
    queryKey, enabled: inbox.enabled && validIds, retry: false, gcTime: 30 * 60 * 1000,
    refetchOnMount: false, structuralSharing: false,
    queryFn: async ({ signal }) => {
      assertCurrent();
      if (explicitLocal) {
        const owner = currentQueueIdentity();
        if (!owner) throw Error('crew_editor_session_changed');
        const saved = await readCrewEditorSource(owner, projectId, id, undefined, trace);
        assertCurrent();
        signal.throwIfAborted();
        setDetailRead({ key: detailReadKey, task: saved, online: false });
        return saved;
      }
      try {
      trace?.mark('boundary-API-080-dispatch');
      const endRead = trace?.begin('API-080');
      const response = await getFieldInspectionTaskDetailReal(projectId, id, signal).finally(() => endRead?.());
      trace?.mark('boundary-API-080-finished');
      assertCurrent();
      signal.throwIfAborted();
      const endValidation = trace?.begin('detail-validation');
      let detailTask: CrewTask;
      try {
        validateCrewTaskDetail(response.data, response.etag, projectId, id, inbox.user!.id);
        detailTask = crewTaskFromWire({ id, projectId, crewId: response.data.assignedToUserId!, mode: response.data.mode ?? '',
          status: response.data.status ?? '', version: response.data.version!, defectIds: [response.data.defectId], policyVersionId: null }, response.data, response.etag);
      } finally { endValidation?.(); }
      trace?.mark('online-authority-ready');
      onlineTaskReads.add(detailTask);
      setDetailRead({ key: detailReadKey, task: detailTask, online: true });
      return detailTask;
      } catch (error) {
        // Revoke a previous snapshot after any definitive HTTP/contract denial.
        // A later network failure must not resurrect it.
        // TanStack cancels the read when its route unmounts. Cancellation says
        // nothing about assignment validity and must not erase verified data.
        const cancelled = signal.aborted;
        if (!cancelled && localDraft && crewLocalReadUnavailable(error)) {
          const owner = currentQueueIdentity();
          if (owner) try {
            const saved = await readCrewEditorSource(owner, projectId, id, undefined, trace);
            assertCurrent();
            signal.throwIfAborted();
            setDetailRead({ key: detailReadKey, task: saved, online: false });
            return saved;
          } catch (savedError) {
            if ((savedError as Error)?.message === 'field_assignment_reassigned') {
              assertCurrent();
              setDetailRead(null);
              client.setQueryData(queryKey, null);
              throw savedError;
            }
          }
        }
        if (!cancelled && !crewLocalReadUnavailable(error)) {
          assertCurrent();
          setDetailRead(null);
          client.setQueryData(queryKey, null);
        }
        throw error;
      }
    },
  });
  const { refetch } = query;
  const refresh = useCallback(() => {
    const lifetime = focusLifetime.current;
    const sequence = ++refreshSequence.current;
    if (retainPresentation) {
      currentFocusRead.current = null;
      setFocusRead(null);
    }
    // When another observer owns the in-flight query, adopt only the completed
    // scoped read, never the cache value that preceded it.
    void refetch({ cancelRefetch: false }).then(result => {
      if (!lifetime || focusLifetime.current !== lifetime || refreshSequence.current !== sequence) return;
      if (!result.isSuccess || !result.data) {
        if (result.isError && !crewLocalReadUnavailable(result.error)) setDetailRead(null);
        return;
      }
      const online = onlineTaskReads.has(result.data);
      setDetailRead({ key: detailReadKey, task: result.data, online });
      if (retainPresentation && online) {
        const read = { task: result.data };
        currentFocusRead.current = read;
        setFocusRead(read);
      }
    });
  }, [detailReadKey, refetch, retainPresentation]);
  useFocusEffect(useCallback(() => {
    if (!inbox.enabled || !validIds) return;
    focusLifetime.current = {};
    trace?.focus();
    refresh();
    return () => {
      focusLifetime.current = null;
      currentFocusRead.current = null;
      if (retainPresentation) setFocusRead(null);
    };
  }, [inbox.enabled, validIds, refresh, retainPresentation, trace]));
  const task = inbox.enabled && validIds && (!query.isError || localDraft && crewLocalReadUnavailable(query.error)) ? query.data : undefined;
  const verified = task && detailRead?.key === detailReadKey && detailRead.task === task ? detailRead : null;
  const snapshot = retainPresentation && !explicitLocal && task && detailRead?.key === detailReadKey && detailRead.online &&
    task.detail?.assignmentId === detailRead.task.detail?.assignmentId ? detailRead.task : null;
  const onlineTask = verified?.online && (!retainPresentation ||
    (focusRead?.task === verified.task && !query.isFetching && !query.isError && query.fetchStatus !== 'paused')) ? verified.task : undefined;
  const actor = inbox.user?.id;
  const onlineSource = useMemo(() => onlineTask && inbox.scope && actor ? {
    task: onlineTask, identity: { actor, scope: inbox.scope, environment: inbox.environment, projectId, taskId: id },
    isCurrent: retainPresentation ? () => {
      if (!focusRead || currentFocusRead.current !== focusRead) return false;
      const current = useAuthStore.getState();
      return current.user?.id === actor && current.user.role_code === RoleCode.REPAIR_CREW && !current.user.must_change_password &&
        ['AUTHENTICATED', 'REFRESHING'].includes(current.status) && passwordSessionIdentity(current.token) === inbox.scope &&
        (apiClient.defaults?.baseURL ?? '') === inbox.environment;
    } : undefined,
  } : undefined, [onlineTask, inbox.scope, actor, inbox.environment, projectId, id, retainPresentation, focusRead]);
  const retainTask = localDraft && !query.isFetching && !query.isError ? onlineTask : undefined;
  useFocusEffect(useCallback(() => {
    if (!retainTask || onlineSource?.isCurrent?.() === false) return;
    const owner = currentQueueIdentity();
    if (!owner) return;
    const lifetime = new AbortController();
    void retainCrewEditorSource(owner, retainTask, lifetime.signal, trace).then(changed => {
      if (changed && !lifetime.signal.aborted) setEditorRevision(value => value + 1);
    }).catch(() => {
      // Offline status is independently read from verified durable storage.
    });
    return () => lifetime.abort();
  }, [retainTask, trace, onlineSource]));
  const executionRoute = /\/(progress|complete|repair-correction)$/.test(pathname);
  const blocked = operational && executionRoute ? 'Chức năng thi công này chưa sẵn sàng. Xem các thao tác được hỗ trợ tại chi tiết nhiệm vụ.' : operational && task ? crewTaskActionBlock(task) : null;
  const readUnavailable = crewLocalReadUnavailable(query.error) || query.fetchStatus === 'paused';
  const reassigned = isCrewAssignmentEnded(query.error) || (query.error as Error | null)?.message === 'field_assignment_reassigned';
  if (reassigned && pathname.endsWith('/field-review')) return <SafeAreaScreen appearance="crew" scroll header={<AppHeader title="Hồ sơ hiện trường" subtitle="" showBack fallbackRoute="/(crew)/tasks" />}>
    <Card style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <MaterialIcons name="swap-horiz" size={24} color={colors.brandGold}/>
        <Text style={[typography.titleMd, { flex: 1, color: colors.neutral }]} accessibilityRole="header" accessibilityLiveRegion="polite">{CREW_ASSIGNMENT_ENDED}</Text>
      </View>
      <Text style={[typography.bodyMd, { color: colors.secondary }]}>Lượt giao cũ đã đóng. Nháp và ảnh chưa gửi vẫn được giữ trên thiết bị.</Text>
      <Button appearance="warm" variant="secondary" title="Xem nháp đã lưu" onPress={() => router.push({ pathname: CREW_SYNC_DETAILS, params: { section: 'drafts' } })}/>
    </Card>
  </SafeAreaScreen>;
  const retryPresentation = refresh;
  if (!task || blocked || (retainPresentation && !verified && !snapshot)) return <SafeAreaScreen appearance="crew" scroll header={<AppHeader title="Nhiệm vụ" subtitle="" showBack fallbackRoute="/(crew)/tasks" />}>
    <Card style={{ gap: spacing.md, marginBottom: spacing.md }}>
      <MaterialIcons name={readUnavailable ? 'cloud-off' : 'assignment'} size={28} color={colors.secondary} />
      <Text style={[typography.titleLg, { color: colors.neutral }]}>{reassigned ? CREW_ASSIGNMENT_ENDED : blocked ? 'Chưa thể thao tác' : readUnavailable ? 'Chưa có dữ liệu để mở nhiệm vụ' : query.isError ? 'Chưa mở được nhiệm vụ' : 'Thông tin nhiệm vụ'}</Text>
      <Text style={[typography.bodyMd, { color: colors.secondary }]}>{blocked ?? (!inbox.enabled ? 'Vui lòng đăng nhập bằng tài khoản đội sửa chữa.' : !id ? 'Chưa chọn nhiệm vụ.' : !validIds ? 'Chưa xác định được dự án của nhiệm vụ. Chọn nhiệm vụ trong danh sách.' : readUnavailable ? 'Chưa kết nối được máy chủ và chưa có dữ liệu hợp lệ trong phiên này. Kết nối mạng rồi thử lại.' : query.isError ? crewReadError(query.error) : 'Đang tải nhiệm vụ…')}</Text>
      {query.isError || readUnavailable ? <Button appearance="warm" variant="primary" title="Thử kết nối lại" loading={query.isFetching} disabled={query.isFetching} onPress={retainPresentation ? retryPresentation : () => { void query.refetch(); }} /> : inbox.enabled && validIds && !blocked && query.isFetching ? <ActivityIndicator color={colors.secondary} /> : null}
    </Card>
    {needsProject && !validIds ? <CrewInboxState inbox={inbox} /> : null}
    <Button appearance="warm" variant="secondary" title="Danh sách nhiệm vụ" onPress={() => router.replace('/(crew)/tasks')} />
  </SafeAreaScreen>;
  return <React.Fragment key={`${inbox.environment}:${inbox.scope}:${projectId}:${id}`}>{props.operational === false
    // Cached query objects may be structurally shared or survive a route remount.
    // Only this mounted boundary's current online read enables online actions.
    ? localDraft && props.localDraftFallback && ((readUnavailable && !snapshot) || (verified && !verified.online))
      ? props.localDraftFallback(task, retainPresentation ? retryPresentation : () => { void refetch({ cancelRefetch: false }); }, query.isFetching)
      : snapshot ? props.children(snapshot, editorRevision, onlineSource, trace,
        onlineSource ? undefined : { unavailable: readUnavailable, refresh: retryPresentation })
      : verified ? props.children(task, editorRevision, onlineSource, trace) : <ActivityIndicator color={colors.secondary} />
    : verified?.online && isOperational(task) ? props.children(task) : null}</React.Fragment>;
}

export type TaskModeFilter = 'ALL' | 'NORMAL' | 'CONDITIONAL_FT' | 'MEASURE_ONLY';

export const TASK_MODE_FILTERS: { key: TaskModeFilter; label: string }[] = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'NORMAL', label: 'Sửa chữa theo kế hoạch' },
  { key: 'CONDITIONAL_FT', label: 'Sửa chữa nhanh có điều kiện' },
  { key: 'MEASURE_ONLY', label: 'Chỉ đo kiểm' },
];

export const TASK_MODE_CHIP: Record<CrewTask['task_mode'], { variant: ChipVariant; label: string }> = {
  NORMAL: { variant: 'status-pending', label: 'Sửa chữa theo kế hoạch' },
  CONDITIONAL_FT: { variant: 'fast-track', label: 'Sửa chữa nhanh có điều kiện' },
  UNKNOWN: { variant: 'status-pending', label: 'Chưa xác định chế độ' },
  INSPECT_AND_REPAIR: { variant: 'fast-track', label: 'Đo kiểm và xem xét sửa chữa' },
  MEASURE_ONLY: { variant: 'measure-only', label: 'Chỉ đo kiểm' },
  INSPECT_ONLY: { variant: 'status-pending', label: 'Chỉ kiểm tra' },
};

/** Calendar grouping is presentation only: original deadlines and task order are retained. */
export function crewTasksDueGroups(tasks: CrewTask[], now = Date.now(), segment: TaskSegment = 'active') {
  const day = (value: number) => Math.floor((value + 7 * 60 * 60 * 1000) / 86400000);
  const today = day(now);
  const weekday = new Date(today * 86400000).getUTCDay();
  const weekEnd = today + (weekday === 0 ? 0 : 7 - weekday);
  const labels = [segment === 'active' ? 'Quá hạn' : 'Hạn đã qua', 'Hôm nay', 'Ngày mai', 'Tuần này', 'Sau tuần này', 'Chưa có hạn'];
  const groups = labels.map(label => ({ label, tasks: [] as CrewTask[] }));
  for (const task of tasks) {
    const due = Date.parse(task.due_label);
    const date = day(due);
    const index = !Number.isFinite(due) ? 5 : due < now ? 0 : date === today ? 1 : date === today + 1 ? 2 : date <= weekEnd ? 3 : 4;
    groups[index].tasks.push(task);
  }
  return groups.filter(group => group.tasks.length > 0);
}

export function crewTaskCodePreview(code: string, peers: readonly string[] = [], prefix = 'FIELD'): string {
  return displayCode(code, { peers, prefix });
}

/** Counts describe loaded assignments in the same filter scope, not server totals. */
export function crewTaskTabCount(key: TaskSegment, selected: TaskSegment, tasks: CrewTask[], cachedTasks: CrewTask[] | undefined, ready: boolean): number | '—' {
  return key === selected ? ready ? tasks.length : '—' : cachedTasks?.length ?? '—';
}

const ACCEPTANCE_FILTERS = [
  { key: 'ALL', label: 'Tất cả tiếp nhận' }, { key: 'PENDING', label: 'Chờ tiếp nhận' },
  { key: 'ACCEPTED', label: 'Đã nhận' }, { key: 'REJECTED', label: 'Đã từ chối' },
  { key: 'SUPPLEMENTREQUIRED', label: 'Cần bổ sung' },
] as const;

function crewDueTime(value?: string | null) {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : Infinity;
}

export function CrewReceivingChoices({ tasks, hasMore, loading, unavailable, onSelect, onClose }: {
  tasks: readonly CrewTask[];
  hasMore: boolean;
  loading: boolean;
  unavailable: boolean;
  onSelect: (task: CrewTask) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const ordered = [...tasks].sort((left, right) => crewDueTime(left.due_label) - crewDueTime(right.due_label));
  return <View style={[v2.sheet, { marginBottom: Math.max(insets.bottom, 8) }]} accessibilityViewIsModal>
    <View style={v2.choiceHeader}>
      <Text accessibilityRole="header" style={[typography.titleLg, v2.groupTitle]}>Nhận việc</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Đóng bảng nhận việc" style={v2.iconButton} onPress={onClose}>
        <MaterialIcons name="close" size={22} color={colors.neutral} />
      </Pressable>
    </View>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={v2.choiceContent}>
      <Text style={[typography.subtitle, v2.muted]}>Hạn gần nhất xếp trước. Chọn việc để xem và nhận.</Text>
      {loading ? <ActivityIndicator accessibilityLabel="Đang tải phân công" color={colors.primary} /> : null}
      {unavailable ? <Text accessibilityLiveRegion="polite" style={[typography.subtitle, v2.muted]}>Chưa cập nhật được phân công. Cần kết nối để nhận việc.</Text> : null}
      {hasMore ? <Text style={[typography.subtitle, v2.muted]}>Chỉ hiển thị phần đã tải. Xem Công việc để tải thêm.</Text> : null}
      {!loading && !unavailable && !ordered.length && !hasMore ? <Text style={[typography.bodyMd, v2.groupTitle]}>Không có việc chờ nhận.</Text> : null}
      {ordered.map((task, index) => {
        const canOpen = crewAssignmentCanOpen(task);
        const due = crewDueTime(task.due_label);
        const near = index === 0 && Number.isFinite(due);
        return <Pressable key={task.assignmentId || task.id} accessibilityRole="button"
          accessibilityLabel={'Xem phân công ' + (task.title || crewTaskDisplayCode(task, ordered))}
          disabled={!canOpen} accessibilityState={{ disabled: !canOpen }}
          onPress={() => onSelect(task)} style={[v2.choice, near && v2.choiceNear]}>
          <View style={v2.choiceMeta}>
            <Text style={[typography.labelSm, v2.codeText]}>{crewTaskDisplayCode(task, ordered)}</Text>
            <CrewTaskStatus status={task.status} label={crewStatusLabel(task.status)} />
          </View>
          <Text style={[typography.titleMd, v2.groupTitle]}>{task.title || 'Nhiệm vụ hiện trường'}</Text>
          <Text style={[typography.subtitle, v2.muted]}>{crewTaskLocationLabel(task)}</Text>
          {Number.isFinite(crewDueTime(task.assignedAt)) ? (
            <Text style={[typography.caption, v2.muted]}>Giao lúc {crewDateTime(task.assignedAt)}</Text>
          ) : null}
          <View style={v2.choiceDeadline}>
            <Text style={[typography.labelLg, v2.groupTitle]}>{Number.isFinite(due) ? 'Hạn ' + crewDateTime(task.due_label) : 'Chưa có hạn nộp'}</Text>
            <MaterialIcons name="chevron-right" color={colors.accentText} size={19} />
          </View>
          {!canOpen ? <Text style={[typography.subtitle, v2.muted]}>Thiếu thông tin để mở nhiệm vụ.</Text> : null}
        </Pressable>;
      })}
    </ScrollView>
  </View>;
}

export default function CrewTasksScreen() {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const dark = useColorScheme?.() === 'dark';
  const textWidth = width / Math.max(1, fontScale);
  const stackTabs = textWidth < 255;
  const [segment, setSegment] = useState<TaskSegment>('active');
  const [modeFilter, setModeFilter] = useState<TaskModeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SUPPLEMENTREQUIRED'>('ALL');
  const [acceptance, setAcceptance] = useState<'ALL' | 'PENDING' | 'ACCEPTED' | 'REJECTED'>('ALL');
  const [filterOpen, setFilterOpen] = useState(false);
  const [receivingOpen, setReceivingOpen] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<{ id: string; projectId: string } | null>(null);
  const [reduceMotion, setReduceMotion] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  useEffect(() => {
    let active = true, changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      changed = true;
      if (active) setReduceMotion(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (active && !changed) setReduceMotion(value);
    }).catch(() => { /* Unknown preference stays static. */ });
    return () => { active = false; subscription.remove(); };
  }, []);
  useEffect(() => { const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350); return () => clearTimeout(timer); }, [search]);
  const inbox = useCrewInbox({
    statusGroup: segment === 'active' ? 'INCOMPLETE' : segment === 'done' ? 'COMPLETED' : 'OTHER',
    status: statusFilter === 'ALL' ? undefined : statusFilter,
    mode: modeFilter === 'ALL' ? undefined : modeFilter,
    acceptance: acceptance === 'ALL' ? undefined : acceptance, search: debouncedSearch,
  }, true);
  const recoveryItems = useCrewFieldTaskRecovery()?.items ?? [];
  const asOf = inbox.query.data?.pages[0]?.asOf;
  const loadedTime = asOf && Number.isFinite(Date.parse(asOf))
    ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(asOf)) : '—';
  const segments: { key: TaskSegment; label: string }[] = [
    { key: 'active', label: 'Đang mở' },
    { key: 'done', label: 'Hoàn thành' },
    { key: 'other', label: 'Khác' },
  ];
  // Apply presentation filters to the M01 pages loaded for the current session.
  const list = search.trim() === debouncedSearch ? inbox.tasks : [];
  const groups = crewTasksDueGroups(list, Date.now(), segment);
  const localOnly = segment === 'active' && modeFilter === 'ALL' && statusFilter === 'ALL' && acceptance === 'ALL' && !search.trim() &&
    (inbox.query.isPending || inbox.query.fetchStatus === 'paused' || crewLocalReadUnavailable(inbox.query.error))
    ? recoveryItems.filter(item => item.state !== 'acknowledged' && !list.some(task => task.id === item.taskId && task.projectId === item.projectId))
    : [];
  const tabCount = (key: TaskSegment) => {
    const cached = inbox.enabled ? (client.getQueryData?.<NonNullable<typeof inbox.query.data>>(
      ['crew-r4-inbox', inbox.scope ?? '', inbox.environment]) ?? inbox.query.data) : undefined;
    const assignments = new Map<string, CrewTask>();
    const targetFilters: CrewListQuery = {
      statusGroup: key === 'active' ? 'INCOMPLETE' : key === 'done' ? 'COMPLETED' : 'OTHER',
      status: key === 'active' && statusFilter !== 'ALL' ? statusFilter : undefined,
      mode: modeFilter === 'ALL' ? undefined : modeFilter,
      acceptance: acceptance === 'ALL' ? undefined : acceptance,
      search: debouncedSearch,
    };
    for (const page of cached?.pages ?? []) {
      if (page.source === 'legacy') continue;
      for (const item of (page.items ?? []) as CrewR4TaskSummary[]) {
        if (item.crewId?.toLowerCase() === inbox.user?.id.toLowerCase() && isCrewResourceId(item.assignmentId) && isCrewResourceId(item.taskId)) {
          const mapped = crewTaskFromR4Summary(item);
          if (matchesCrewR4Filters(mapped, targetFilters)) {
            assignments.set(item.assignmentId.toLowerCase(), mapped);
          }
        }
      }
    }
    return crewTaskTabCount(key, segment, list, cached?.pages.some(page => page.source !== 'legacy') ? [...assignments.values()] : undefined,
      inbox.enabled && !inbox.query.isPending && search.trim() === debouncedSearch);
  };
  const ripple = { color: colors.overlay };
  const dateLabel = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const filtersApplied = modeFilter !== 'ALL' || statusFilter !== 'ALL' || acceptance !== 'ALL';
  const waiting = segment === 'active' && !filtersApplied && !search.trim()
    ? list.filter(task => !task.isHistory && ['OFFERED', 'NEWASSIGNED', 'ASSIGNED'].includes(task.status.toUpperCase())) : [];
  const nextDue = Math.min(...waiting.map(task => crewDueTime(task.due_label)));
  const closeTaskSheet = () => { setSelectedDetail(null); setReceivingOpen(false); };
  const openTask = (task: CrewTask) => {
    if (inbox.usingLegacy) {
      closeTaskSheet();
      router.push({ pathname: '/(crew)/wo-detail', params: { id: task.id, projectId: task.projectId, ...crewTaskOpenParam('list') } });
    } else {
      setSelectedDetail({ id: task.id, projectId: task.projectId });
    }
  };

  return <View style={styles.screen}>
    <SafeAreaScreen appearance="crew" scroll contentContainerStyle={v2.page} header={<AppHeader title="Công việc" subtitle={dateLabel} onNotifications={() => router.push(CREW_NOTIFICATIONS)} />}>
      <View style={v2.controls}>
        {waiting.length > 0 ? <Pressable accessibilityRole="button" accessibilityLabel="Xem việc chờ nhận"
          accessibilityState={{ expanded: receivingOpen }} onPress={() => setReceivingOpen(true)} style={v2.intake}>
          <View style={v2.intakeIcon}><MaterialIcons name="inbox" size={22} color={colors.accentText} /></View>
          <View style={v2.intakeText}>
            <Text style={[typography.titleMd, v2.groupTitle]}>{waiting.length} việc chờ nhận{inbox.query.hasNextPage ? ' đã tải' : ''}</Text>
            <Text style={[typography.subtitle, v2.muted]}>{Number.isFinite(nextDue) ? 'Hạn gần nhất · ' + crewDateTime(new Date(nextDue).toISOString()) : 'Chưa có hạn nộp'}</Text>
          </View>
          <MaterialIcons name="chevron-right" size={20} color={colors.accentText} />
        </Pressable> : null}
        <View style={v2.searchRow}>
          <View style={v2.searchField}>
            <MaterialIcons name="search" size={20} color={v2Palette.muted} />
            <TextInput value={search} onChangeText={setSearch} autoCapitalize="none"
              accessibilityLabel="Tìm mã, tên hoặc tuyến" placeholder="Tìm mã, tên hoặc tuyến" placeholderTextColor={v2Palette.muted}
              style={[typography.bodyMd, v2.searchInput]} />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Tải lại nhiệm vụ" disabled={!inbox.enabled || inbox.query.isFetching}
            accessibilityState={{ busy: !!inbox.query.isFetching, disabled: !inbox.enabled || !!inbox.query.isFetching }}
            android_ripple={ripple} style={v2.iconButton} onPress={() => { void inbox.refresh(); }}>
            {inbox.query.isFetching ? <ActivityIndicator color={v2Palette.navy} /> : <MaterialIcons name="refresh" size={22} color={v2Palette.navy} />}
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Bộ lọc" accessibilityState={{ expanded: filterOpen, selected: filtersApplied }}
            android_ripple={ripple} style={[v2.iconButton, filtersApplied && v2.filterSelected]} onPress={() => { Keyboard.dismiss(); setFilterOpen(true); }}>
            <MaterialIcons name="tune" size={20} color={filtersApplied ? colors.accentText : v2Palette.navy} />
          </Pressable>
        </View>
        <View style={[v2.tabs, stackTabs && v2.tabsStacked]} accessibilityRole="tablist">
          {segments.map(item => {
            const selected = segment === item.key;
            const count = tabCount(item.key);

            return <Pressable key={item.key} accessibilityRole="tab" accessibilityLabel={item.label}
              accessibilityState={{ selected }} accessibilityValue={{ text: count === '—' ? 'Chưa có số lượng' : count + ' nhiệm vụ' }}
              android_ripple={ripple} style={[v2.tab, selected && v2.tabActive]}
              onPress={() => { setSegment(item.key); if (item.key !== 'active') setStatusFilter('ALL'); }}>
              <Text style={[typography.labelLg, v2.tabText, selected && v2.tabTextActive]}>{item.label}</Text>
            </Pressable>;
          })}
        </View>
        {(filtersApplied || inbox.stale) && <Text style={[typography.caption, v2.summaryCaption]}>
          Đã tải theo bộ lọc · {loadedTime === '—' ? 'Chưa có thời gian tải' : 'Tải lúc ' + loadedTime}
        </Text>}
        {inbox.validationMessage ? <Text accessibilityLiveRegion="polite" style={[typography.bodyMd, { color: colors.error }]}>{inbox.validationMessage}</Text> : null}
      </View>
      {acceptance === 'REJECTED' ? <Text style={[typography.bodyMd, v2.notice]}>Lịch sử phân công đã từ chối</Text> : null}
      {inbox.stale || (inbox.error && list.length > 0) ? renderCrewInboxNotice(inbox) : null}
      {localOnly.map(item => <Card key={item.assignmentId} style={styles.inboxPanel}>
        <Text style={typography.labelSm}>{item.taskCode ? crewTaskDisplayCode({ id: item.taskId, wo_code: item.taskCode })
          : `Tham chiếu nhiệm vụ ${displayCode(item.taskId)}`}</Text>
        <Text style={typography.titleMd}>{fieldRecoveryTitle(item)}</Text>
        <Text style={typography.bodyMd}>{fieldRecoverySummary(item)}</Text>
        <Button appearance="warm" variant="secondary" title={item.recordId ? 'Mở gói trong hàng đợi' : 'Tiếp tục công việc'}
          onPress={() => router.push(fieldRecoveryDestination(item))} />
      </Card>)}
      {inbox.validationMessage ? null : inbox.query.isPending && inbox.enabled ? <View accessibilityLabel="Đang tải nhiệm vụ" accessibilityState={{ busy: true }}>
        {[0, 1, 2].map(index => <View key={index} style={v2.skeletonRow} importantForAccessibility="no-hide-descendants">
          {[38, 88, 65, 76, 45].map((width, line) => <View key={line} style={[v2.skeletonLine, { width: `${width}%` }]} />)}
        </View>)}
      </View> : inbox.error && !list.length ? <EmptyState icon="error-outline" title="Lỗi tải danh sách nhiệm vụ" message={inbox.error} actionLabel="Thử lại" onAction={() => { void inbox.refresh(); }} />
        : !list.length ? <EmptyState icon="check-circle" title="Không có công việc trong bộ lọc này" message="Chuyển sang bộ lọc khác để xem danh sách công việc." />
        : groups.map(group => <View key={group.label}>
          <View style={v2.groupHeading}><Text style={[typography.titleMd, v2.groupTitle, group.label === "Quá hạn" && v2.dueTextUrgent]}>{group.label}</Text><View style={v2.groupCount}><Text style={[typography.labelSm, v2.codeText]}>{group.tasks.length}</Text></View></View>
          {group.tasks.map(task => {
            const recovery = fieldRecoveryForTask(recoveryItems, task);
            const tone = crewHomeModeTone(task.task_mode);
            const title = task.title || 'Nhiệm vụ hiện trường';
            const modeLabel = TASK_MODE_CHIP[task.task_mode].label;
            const showMode = modeLabel !== title;
            const dueLabel = Number.isFinite(crewDueTime(task.due_label)) ? crewDateTime(task.due_label) : null;
            const acceptanceLabel = task.isHistory ? 'Đã từ chối' : task.acceptanceOutcome === 'ACCEPTED' ? 'Đã nhận'
              : task.acceptanceOutcome === 'PENDING' ? 'Chờ tiếp nhận' : 'Chưa xác định kết quả tiếp nhận';
            const eventTimestamp = task.isHistory ? task.rejectedAt : task.acceptanceOutcome === 'ACCEPTED' ? task.acceptedAt : null;
            const eventTime = Number.isFinite(crewDueTime(eventTimestamp)) ? crewDateTime(eventTimestamp) : null;
            const assigned = Number.isFinite(crewDueTime(task.assignedAt)) ? crewDateTime(task.assignedAt) : null;
            const eventLabel = eventTime ? `${acceptanceLabel} · ${eventTime}`
              : assigned ? `Giao · ${assigned}` : task.status.toUpperCase() === 'ACCEPTED' ? null : acceptanceLabel;
            return <View key={task.assignmentId} style={v2.taskRow}>
            <View style={v2.taskIdentity}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Sao chép mã nhiệm vụ ${crewTaskDisplayCode(task, list)}`}
                android_ripple={ripple} style={v2.copyCode} onPress={() => { Clipboard.setString(task.wo_code || task.id); AccessibilityInfo.announceForAccessibility('Đã sao chép mã nhiệm vụ'); }}>
                <Text style={[typography.labelSm, v2.codeText]}>{crewTaskDisplayCode(task, list)}</Text>
              </Pressable>
              <View style={v2.taskStatus}>
                <CrewTaskStatus status={task.isHistory ? 'REJECTED' : task.status} label={task.isHistory ? 'Phân công đã từ chối' : recovery ? `Máy chủ · ${crewStatusLabel(task.status)}` : crewStatusLabel(task.status)} />
              </View>
            </View>
            <CrewHomeTaskPressable accessibilityRole="button" accessibilityLabel={`Mở nhiệm vụ ${task.title || crewTaskDisplayCode(task, list)}`}
              disabled={!recovery && !crewAssignmentCanOpen(task)} accessibilityState={{ disabled: !recovery && !crewAssignmentCanOpen(task) }}
              android_ripple={{ color: '#1A1D2029', foreground: true }} style={({ pressed }) => [v2.taskBody, pressed && v2.taskPressed]}
              onPress={() => recovery && recovery.state !== 'acknowledged' ? router.push(fieldRecoveryDestination(recovery))
                : crewAssignmentCanOpen(task) && openTask(task)}>
              <View style={[v2.modeTile, { backgroundColor: dark ? colors.accentSubtle : tone.background }]}><MaterialIcons name={tone.icon} size={24} color={dark ? colors.accentText : tone.foreground} /></View>
              <View style={v2.taskInfo}>
              <Text style={[typography.titleMd, v2.taskTitle]}>{title}</Text>
              {showMode || dueLabel ? <View style={v2.taskCardHeader}>
                {showMode ? <View style={[v2.modeChip, { backgroundColor: dark ? colors.accentSubtle : tone.background }]}>
                  <Text style={[typography.labelSm, v2.modeChipText, { color: dark ? colors.accentText : tone.foreground }]}>{modeLabel}</Text>
                </View> : null}
                {dueLabel ? <View style={v2.dueWrap}>
                  <MaterialIcons name={task.due_urgency === 'urgent' ? 'alarm' : 'access-time'} size={13} color={task.due_urgency === 'urgent' ? colors.error : colors.secondary} />
                  <Text style={[typography.caption, v2.dueText, task.due_urgency === 'urgent' && v2.dueTextUrgent]}>{dueLabel}</Text>
                </View> : null}
              </View> : null}
              {recovery ? <View>
                <Text style={[typography.labelSm, v2.actionPromptText]}>{fieldRecoveryTitle(recovery)}</Text>
                <Text style={[typography.caption, v2.muted]}>{fieldRecoverySummary(recovery)}</Text>
              </View> : null}
              <View style={v2.locationRow}><MaterialIcons name="place" size={14} color={colors.secondary} /><Text style={[typography.bodyMd, v2.locationText]}>{crewTaskLocationLabel(task)}</Text></View>
              <View style={v2.taskMetadata}>
              {task.isHistory ? <Text style={[typography.bodyMd, v2.muted]}>Lịch sử từ chối. Không mở hồ sơ hiện hành.</Text> : !crewAssignmentCanOpen(task) ? <Text style={[typography.bodyMd, v2.muted]}>Thiếu dự án hoặc phiên bản; chưa thể mở nhiệm vụ.</Text> : null}
              {task.defect_type_code || (task.batch_size ?? 0) > 1 || ['NORMAL', 'CONDITIONAL_FT'].includes(task.rawMode) ? <Text style={[typography.caption, v2.acceptance]}>{[task.defect_type_code ? defectTypeLabel(task.defect_type_code) : null, (task.batch_size ?? 0) > 1 ? `Đợt gom ${task.batch_size} vị trí` : null, ['NORMAL', 'CONDITIONAL_FT'].includes(task.rawMode) ? 'Sau sửa' : null].filter(Boolean).join(' · ')}</Text> : null}
              </View>
              <View style={v2.taskCardFooter}>
                <View style={v2.footerLeftMeta}>{!recovery && eventLabel ? <Text style={[typography.caption, v2.acceptance]}>{eventLabel}</Text> : null}{task.distance_label && task.distance_label !== '—' ? <Text style={[typography.caption, v2.dueText]}>{task.distance_label}</Text> : null}</View>
                <View style={v2.actionPrompt}><Text style={[typography.caption, v2.actionPromptText]}>{recovery && recovery.state !== 'acknowledged' ? recovery.recordId ? 'Mở gói trong hàng đợi' : 'Tiếp tục công việc' : 'Chi tiết'}</Text><MaterialIcons name="chevron-right" size={18} color={colors.secondary} /></View>
              </View>
              </View>
            </CrewHomeTaskPressable>
          </View>;
          })}
        </View>)}
      {inbox.query.hasNextPage && !inbox.error ? <View style={styles.listMore}><Button appearance="warm" variant="secondary" title="Tải thêm" loading={inbox.query.isFetchingNextPage} disabled={inbox.query.isFetching} onPress={() => { void inbox.query.fetchNextPage(); }} /></View> : null}
    </SafeAreaScreen>
    {selectedDetail || receivingOpen ? <Modal visible transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={closeTaskSheet}>
      <View style={v2.modalRoot}>
        <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={closeTaskSheet} />
        {selectedDetail ? (() => {
          const { CrewR4TaskWorkflowPanel } = require('../../src/components/crew/CrewR4TaskWorkflowPanel') as typeof import('../../src/components/crew/CrewR4TaskWorkflowPanel');
          return <CrewR4TaskWorkflowPanel
            projectId={selectedDetail.projectId}
            taskId={selectedDetail.id}
            presentation="sheet"
            onClose={closeTaskSheet}
          />;
        })() : <CrewReceivingChoices tasks={waiting} hasMore={!!inbox.query.hasNextPage} loading={!!inbox.query.isPending}
          unavailable={!!inbox.error} onClose={closeTaskSheet}
          onSelect={openTask} />}
      </View>
    </Modal> : null}
    {filterOpen ? <Modal visible transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={() => setFilterOpen(false)}>
      <View style={v2.modalRoot}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Đóng bộ lọc" onPress={() => setFilterOpen(false)} />
        <View style={[v2.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) }]} accessibilityViewIsModal>
          <View style={v2.handle} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={v2.sheetContent}>
            <Text style={[typography.titleLg, v2.groupTitle]}>Bộ lọc</Text>
            <Text style={[typography.bodyMd, v2.muted]}>Chọn xong danh sách tự cập nhật ngay.</Text>
            <Text style={[typography.titleMd, v2.filterHeading]}>Tiếp nhận</Text>
            <View style={v2.chips}>{ACCEPTANCE_FILTERS.map(item => {
              // The receiving group uses one selection across both fields.
              const selected = item.key === 'SUPPLEMENTREQUIRED'
                ? statusFilter === 'SUPPLEMENTREQUIRED'
                : statusFilter === 'ALL' && acceptance === item.key;
              return <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ selected }} android_ripple={ripple}
                onPress={() => {
                  if (item.key === 'SUPPLEMENTREQUIRED') {
                    setStatusFilter('SUPPLEMENTREQUIRED');
                    setAcceptance('ALL');
                    setSegment('active');
                  } else {
                    setAcceptance(item.key);
                    if (item.key === 'REJECTED') setSegment('other');
                    if (item.key === 'PENDING') setSegment('active');
                    setStatusFilter('ALL');
                  }
                }} style={[v2.chip, selected && v2.chipSelected]}><Text style={[typography.bodyMd, v2.chipText, selected && v2.chipTextSelected]}>{item.label}</Text></Pressable>;
            })}</View>
            <Text style={[typography.titleMd, v2.filterHeading]}>Loại công việc</Text>
            <View style={v2.chips}>{TASK_MODE_FILTERS.map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ selected: modeFilter === item.key }} android_ripple={ripple} onPress={() => setModeFilter(item.key)} style={[v2.chip, modeFilter === item.key && v2.chipSelected]}><Text style={[typography.bodyMd, v2.chipText, modeFilter === item.key && v2.chipTextSelected]}>{item.label}</Text></Pressable>)}</View>
          </ScrollView>
          <View style={v2.sheetActions}>
            <Pressable accessibilityRole="button" accessibilityLabel="Xóa lọc" android_ripple={ripple} style={[v2.sheetButton, v2.resetButton]} onPress={() => { setAcceptance('ALL'); setModeFilter('ALL'); setStatusFilter('ALL'); }}><Text style={[typography.labelLg, v2.chipText]}>Xóa lọc</Text></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Hoàn tất" android_ripple={ripple} style={[v2.sheetButton, v2.applyButton]} onPress={() => setFilterOpen(false)}><Text style={[typography.labelLg, v2.chipTextSelected]}>Hoàn tất</Text></Pressable>
          </View>
        </View>
      </View>
    </Modal> : null}
  </View>;
}

// Approved v2 palette; local token debt only, no shared token changes.
const v2Palette = { navy: colors.neutral, muted: colors.secondary, quiet: colors.muted };
const v2 = StyleSheet.create({
  page: { paddingTop: 0, paddingHorizontal: 16 },
  summaryCaption: { color: v2Palette.muted, lineHeight: 18 },
  controls: { gap: 10, paddingBottom: 5 },
  intake: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 20, padding: 12, backgroundColor: colors.surface },
  intakeIcon: { width: 46, height: 46, borderRadius: 15, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  intakeText: { flex: 1, minWidth: 0, gap: 2 },
  tabs: { flexDirection: 'row', alignItems: 'stretch', gap: 3, padding: 4, backgroundColor: colors.surface, borderRadius: 17 },
  tabsStacked: { flexDirection: 'column' },
  tab: { flex: 1, flexShrink: 1, minWidth: 0, minHeight: 48, padding: 5, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  tabActive: { backgroundColor: colors.primary },
  tabText: { color: v2Palette.navy, textAlign: 'center' },
  tabTextActive: { color: colors.onPrimary },
  searchRow: { flexDirection: 'row', gap: 8 },
  searchField: { flex: 1, minWidth: 0, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  searchInput: { flex: 1, minWidth: 0, minHeight: 48, color: colors.neutral, paddingVertical: 8 },
  iconButton: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  filterSelected: { backgroundColor: colors.accentSoft, borderColor: colors.accentText, borderWidth: 1 },
  groupHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9 },
  groupTitle: { color: v2Palette.navy, flexShrink: 1 },
  groupCount: { backgroundColor: colors.surface, borderRadius: 8, minWidth: 22, alignItems: 'center', paddingHorizontal: 5 },
  muted: { color: v2Palette.muted },
  notice: { color: v2Palette.muted, marginVertical: 8 },
  taskRow: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 20, marginBottom: 10, overflow: 'hidden' },
  taskIdentity: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 4, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 3 },
  taskStatus: { maxWidth: '100%' },
  codeText: { color: colors.accentText, fontFamily: 'Roboto-Medium', flexShrink: 1 },
  taskBody: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 48, paddingHorizontal: 12, paddingBottom: 9, borderRadius: 20, overflow: 'hidden' },
  modeTile: { width: 56, height: 64, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  taskInfo: { flex: 1, gap: 3, minWidth: 0 },
  taskPressed: { opacity: 0.92 },
  taskCardHeader: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, alignItems: 'center', justifyContent: 'space-between' },
  modeChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 3, paddingHorizontal: 8, borderRadius: radius.full, maxWidth: '100%', flexShrink: 1 },
  modeChipText: { letterSpacing: 0.2, fontSize: 12, lineHeight: 18, flexShrink: 1 },
  dueWrap: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1 },
  dueText: { color: colors.secondary, flexShrink: 1 },
  dueTextUrgent: { color: colors.error, fontFamily: 'Roboto-Medium' },
  acceptance: { color: v2Palette.muted, flexShrink: 1, lineHeight: 18 },
  taskTitle: { color: colors.neutral, fontSize: 16, lineHeight: 20, fontFamily: 'Roboto-Medium', fontWeight: '400' },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  locationText: { color: colors.secondary, flex: 1, fontSize: 13 },
  taskMetadata: { gap: 2 },
  taskCardFooter: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, alignItems: 'center', justifyContent: 'space-between' },
  footerLeftMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center', flexShrink: 1 },
  actionPrompt: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  actionPromptText: { color: colors.accentText, fontSize: 12 },
  copyCode: { minHeight: 48, maxWidth: '100%', justifyContent: 'center' },
  skeletonRow: { paddingVertical: 20, borderTopWidth: 1, borderTopColor: colors.border, gap: 14 },
  skeletonLine: { height: 16, borderRadius: 4, backgroundColor: colors.border },
  modalRoot: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay },
  sheet: { width: '95%', maxWidth: 370, marginBottom: 8, alignSelf: 'center', maxHeight: '89%', backgroundColor: colors.surface, borderRadius: 26, paddingTop: 12 },
  choiceHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
  choiceContent: { paddingHorizontal: 18, paddingBottom: 18, gap: 10 },
  choice: { borderWidth: 1, borderColor: colors.border, borderRadius: 17, padding: 12, gap: 4, backgroundColor: colors.shell },
  choiceNear: { backgroundColor: colors.accentSubtle, borderColor: colors.accentBorder },
  choiceMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  choiceDeadline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 7, gap: 6 },
  handle: { width: 42, height: 5, borderRadius: 3, backgroundColor: colors.border, alignSelf: 'center', marginBottom: 16 },
  sheetContent: { paddingHorizontal: 20, gap: 6, paddingBottom: 16 },
  filterHeading: { color: v2Palette.navy, marginTop: 14, marginBottom: 4, fontSize: 14, lineHeight: 20 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, minHeight: 48, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: v2Palette.navy, flexShrink: 1, lineHeight: 22, textAlign: 'center' },
  chipTextSelected: { color: colors.onPrimary },
  sheetActions: { flexDirection: 'row', gap: 12, paddingHorizontal: 20 },
  sheetButton: { flex: 1, minHeight: 48, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', padding: 12, overflow: 'hidden' },
  resetButton: { borderWidth: 1, borderColor: colors.border },
  applyButton: { backgroundColor: colors.primary },
});

const styles = StyleSheet.create({
  homeInboxPanel: { backgroundColor: 'transparent', borderWidth: 0, padding: 0, elevation: 0, shadowOpacity: 0 },
  homeInboxBody: { paddingHorizontal: 0, paddingVertical: 0 },
  homeInboxMore: { width: '100%', marginLeft: 0, marginTop: spacing.sm },
  homeInboxMoreButton: { width: '100%' },
  inboxPanel: {
    padding: 0,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  inboxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  // Opt-in surface for Tasks; Home and task boundaries retain the default inbox.
  tasksInboxPanel: {
    borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent',
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  tasksInboxHeader: {
    paddingHorizontal: 0, paddingTop: 0, paddingBottom: 12,
    backgroundColor: 'transparent', borderBottomWidth: 0,
  },
  tasksInboxRefresh: { borderColor: colors.border },
  tasksInboxBody: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 16 },
  tasksInboxMoreButton: { borderColor: colors.border },
  inboxIcon: {
    width: 32, height: 32,
    alignItems: 'center', justifyContent: 'center',
  },
  inboxHeading: { flex: 1, minWidth: 0, gap: 2 },
  inboxTitle: { color: colors.neutral, fontSize: 16, lineHeight: 24 },
  inboxSubtitle: { color: colors.secondary, lineHeight: 18 },
  inboxRefresh: {
    width: 48, height: 48,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.lg, backgroundColor: colors.accentSubtle,
  },
  inboxNotice: { backgroundColor: colors.accentSubtle, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8, gap: 4 },
  inboxNoticeMessage: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  inboxNoticeText: { color: colors.secondary, flexShrink: 1 },
  inboxRetry: { minHeight: 48, minWidth: 48, alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 },
  inboxBody: { paddingHorizontal: 12, paddingVertical: 8, gap: spacing.sm },
  inboxFooter: {
    flexDirection: 'row', flexWrap: 'wrap',
    alignItems: 'center', gap: 12,
  },
  inboxTimestamp: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    flexBasis: 152, flexGrow: 1, flexShrink: 1,
  },
  inboxTimestampText: { flex: 1, color: colors.secondary, lineHeight: 18 },
  inboxMore: { maxWidth: '100%', marginLeft: 'auto' },
  inboxMoreButton: {
    minWidth: 112, minHeight: 48,
    borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.lg, backgroundColor: colors.accentSubtle,
    paddingHorizontal: 12,
  },
  screen: { flex: 1, backgroundColor: colors.background },
  listMore: { paddingVertical: 16 },
});
