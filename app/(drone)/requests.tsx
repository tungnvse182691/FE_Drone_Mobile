import { operatorCachedNotice, readOperatorSnapshot } from '../../src/api/operatorOfflineCache';
import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { useVietnamMidnightRefresh } from '../../src/hooks/useVietnamMidnightRefresh';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { ProviderInsetScreens, SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { OperatorTaskSkeleton } from '../../src/components/drone/OperatorTaskRow';
import { EmptyState } from '../../src/components/EmptyState';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { DroneMissionArt } from '../../src/components/drone/DroneR4Art';
import { DroneSheet } from '../../src/components/drone/DroneSheet';
import { scheduleDeadline } from '../../src/utils/scheduleDeadline';
import { validateSurveyTask, listOperatorSurveyTasksReal, operatorSurveyStatusLabel, type OperatorSurveyTask } from '../../src/api/droneApi';
import { useAuthStore } from '../../src/store/auth';
import { displayCode } from '../../src/utils/display-code';

const openGroup = { key: 'open', label: 'Đang mở' } as const;
const otherMissionGroups = [
  { key: 'submitted', label: 'Đã nộp' },
  { key: 'other', label: 'Khác' },
] as const;
const missionGroups = [openGroup, ...otherMissionGroups] as const;
const missionFilters = [
  openGroup,
  { key: 'waiting', label: 'Chờ tiếp nhận' },
  ...otherMissionGroups,
  { key: 'overdue', label: 'Quá hạn' },
] as const;
type MissionGroup = typeof missionGroups[number]['key'];
type MissionFilter = typeof missionFilters[number]['key'];

function missionGroup(mission: OperatorSurveyTask): MissionGroup {
  switch (mission.status.toUpperCase()) {
    case 'NEW_ASSIGNED':
    case 'REASSIGNED':
    case 'ACCEPTED':
    case 'IN_PROGRESS':
    case 'SUPPLEMENT_REQUIRED': return 'open';
    case 'SUBMITTED': return 'submitted';
    default: return 'other';
  }
}

function isOverdue(mission: OperatorSurveyTask): boolean {
  return missionGroup(mission) === 'open' && dueTime(mission) < Date.now();
}

function isOffered(state: string): boolean {
  return ['NEW_ASSIGNED', 'REASSIGNED'].includes(state.toUpperCase());
}

function surveyTaskKey(task: OperatorSurveyTask): string {
  return `${task.projectId.toLowerCase()}:${task.id.toLowerCase()}`;
}

function dueTime(mission: OperatorSurveyTask): number {
  const time = mission.dueAt ? Date.parse(mission.dueAt) : NaN;
  return Number.isFinite(time) ? time : Infinity;
}

const dueFormat = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh',
});

function dueLabel(mission: OperatorSurveyTask): string {
  const time = dueTime(mission);
  const due = Number.isFinite(time) ? `Hạn ${dueFormat.format(time)}` : 'Chưa có hạn';
  return isOverdue(mission) ? `${due} · Quá hạn` : due;
}

type ScopedSearch = { scope: string | null; value: string };
type MissionPage = { cachedAt: string | null; key: string; items: OperatorSurveyTask[]; nextCursor: string | null };

export default function DroneRequestsScreen() {
  const router = useRouter();
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 355 || fontScale >= 1.35;
  const surveyScope = useOperatorReadScope('survey-v2-tasks');
  const actorId = useAuthStore(state => state.user?.id ?? '');
  const [surveyPage, setSurveyPage] = useState<MissionPage | null>(null);
  const [surveyLoading, setSurveyLoading] = useState(true);
  const [surveyFailure, setSurveyFailure] = useState<{ key: string; message: string } | null>(null);
  const [searchInput, setSearchInput] = useState<ScopedSearch>({ scope: null, value: '' });
  const [committedSearch, setCommittedSearch] = useState<ScopedSearch>({ scope: null, value: '' });
  const [surveyLoadingMore, setSurveyLoadingMore] = useState(false);
  const defaultGroup = filter === 'submitted' ? 'submitted' : 'open';
  const [surveyGroup, setSurveyGroup] = useState<MissionFilter>(defaultGroup);
  const [surveyFilterOpen, setSurveyFilterOpen] = useState(false);
  const [waitingOpen, setWaitingOpen] = useState(false);
  const surveySerial = useRef(0);
  const cursors = useRef(new Set<string>());
  const listRequest = useRef<AbortController | null>(null);
  const latestSearch = useRef<ScopedSearch>({ scope: null, value: '' });
  const surveySearch = searchInput.scope === surveyScope.key ? searchInput.value : '';
  const surveyDebouncedSearch = committedSearch.scope === surveyScope.key ? committedSearch.value : '';
  const trimmedSearch = surveySearch.trim();
  const searchPending = trimmedSearch !== surveyDebouncedSearch;
  const waitingFilter = surveyGroup === 'waiting';
  const statusGroup = waitingFilter ? 'WAITING' : undefined;
  const surveyQueryKey = JSON.stringify([surveyScope.key, surveyDebouncedSearch, statusGroup]);
  const currentPage = !searchPending && surveyPage?.key === surveyQueryKey ? surveyPage : null;
  const surveyError = !searchPending && surveyFailure?.key === surveyQueryKey ? surveyFailure.message : null;

  const updateSearch = (value: string) => {
    const inScope = surveyScope.capture();
    if (!inScope()) return;
    latestSearch.current = { scope: surveyScope.key, value };
    setSearchInput(latestSearch.current);
    if (!value.trim()) setCommittedSearch({ scope: surveyScope.key, value: '' });
  };

  useEffect(() => {
    setSearchInput(prev => prev.scope === surveyScope.key ? prev : { scope: surveyScope.key, value: '' });
    setCommittedSearch(prev => prev.scope === surveyScope.key ? prev : { scope: surveyScope.key, value: '' });
  }, [surveyScope.key]);

  useEffect(() => { setSurveyGroup(defaultGroup); }, [defaultGroup]);

  useEffect(() => {
    const inScope = surveyScope.capture();
    if (!searchPending || !trimmedSearch || !inScope()) return;
    const timer = setTimeout(() => {
      if (inScope() && latestSearch.current.scope === surveyScope.key && latestSearch.current.value.trim() === trimmedSearch) {
        setCommittedSearch({ scope: surveyScope.key, value: trimmedSearch });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [surveyScope.capture, surveyScope.key, searchPending, trimmedSearch]);

  const loadSurveyMissions = useCallback(async (appendCursor?: string | null) => {
    const inScope = surveyScope.capture();
    if (!inScope()) return;
    const search = latestSearch.current.scope === surveyScope.key ? latestSearch.current.value.trim() : '';
    if (appendCursor && (search !== surveyDebouncedSearch || listRequest.current)) return;
    const request = ++surveySerial.current;
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    const isCurrent = () => inScope() && request === surveySerial.current && !controller.signal.aborted;
    if (appendCursor) setSurveyLoadingMore(true);
    else setSurveyLoading(true);
    setSurveyFailure(null);
    try {
      const read = () => listOperatorSurveyTasksReal({ actorId, isCurrent }, {
        cursor: appendCursor, limit: 50, search: surveyDebouncedSearch, statusGroup, signal: controller.signal,
      });
      if (!isCurrent()) return;
      const page = await readOperatorSnapshot(appendCursor
        ? 'survey-list:more' : 'survey-list:' + (statusGroup ?? 'all'), read, isCurrent);
      if (!isCurrent()) return;
      if (!appendCursor) cursors.current.clear();
      if (page.nextCursor && cursors.current.has(page.nextCursor)) {
        setSurveyPage(prev => prev?.key === surveyQueryKey ? { ...prev, nextCursor: null } : prev);
        setSurveyFailure({ key: surveyQueryKey, message: 'Không tải thêm được chuyến bay. Vui lòng làm mới danh sách.' });
        return;
      }
      if (page.nextCursor) cursors.current.add(page.nextCursor);
      const query = surveyDebouncedSearch.toLocaleLowerCase('vi-VN');
      const items = page.cachedAt ? page.items
        .filter(item => !query || item.id.toLowerCase().includes(query) ||
          item.projectName?.toLocaleLowerCase('vi-VN').includes(query))
        .map(item => ({ ...item, operatorId: actorId })) : page.items;
      for (const item of items) validateSurveyTask(item, actorId);
      setSurveyPage((prev) => {
        const missions = new Map<string, OperatorSurveyTask>();
        if (appendCursor && prev?.key === surveyQueryKey) {
          for (const item of prev.items) missions.set(surveyTaskKey(item), item);
        }
        for (const mission of items) {
          missions.set(surveyTaskKey(mission), mission);
        }
        return { key: surveyQueryKey, cachedAt: page.cachedAt, items: [...missions.values()],
          nextCursor: page.cachedAt ? null : page.nextCursor };
      });
    } catch (error) {
      if (!isCurrent()) return;
      const failure = error as { response?: { status?: number }; code?: string; request?: unknown };
      const status = failure?.response?.status;
      const disconnected = !failure?.response && (failure?.request ||
        ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(failure?.code ?? ''));
      const denied = status === 401 || status === 403;
      if ((!appendCursor && !disconnected) || denied || status === 400 || status === 404) setSurveyPage(null);
      const message = denied ? 'Không còn quyền đọc danh sách chuyến bay. Vui lòng kiểm tra lại phiên đăng nhập.'
        : status === 400 ? 'Bộ lọc hoặc trang đã hết hiệu lực. Vui lòng tải lại danh sách.'
        : appendCursor ? 'Không tải thêm được chuyến bay. Vui lòng thử lại.'
        : 'Không tải được danh sách chuyến bay. Vui lòng kiểm tra kết nối và thử lại.';
      setSurveyFailure({ key: surveyQueryKey, message });
    } finally {
      if (listRequest.current === controller) listRequest.current = null;
      if (isCurrent()) {
        setSurveyLoading(false);
        setSurveyLoadingMore(false);
      }
    }
  }, [actorId, surveyScope.capture, surveyScope.key, surveyQueryKey, surveyDebouncedSearch, statusGroup]);

  useFocusEffect(
    useCallback(() => {
      void loadSurveyMissions();
      return () => { surveySerial.current++; listRequest.current?.abort(); };
    }, [loadSurveyMissions]),
  );

  useVietnamMidnightRefresh(Boolean(surveyScope.key), () => {
    void loadSurveyMissions();
  });

  const scopedMissions = currentPage?.items ?? [];
  const surveyNextCursor = currentPage?.nextCursor;
  const deadline = scopedMissions.reduce((next, mission) => missionGroup(mission) === 'open' && !isOverdue(mission)
    ? Math.min(next, dueTime(mission)) : next, Infinity);
  useFocusEffect(useCallback(() => scheduleDeadline(deadline, () => void loadSurveyMissions()), [deadline, loadSurveyMissions]));

  const waiting = scopedMissions.filter(mission => isOffered(mission.status)).sort((a, b) => dueTime(a) - dueTime(b));
  const activeTab = waitingFilter || surveyGroup === 'overdue' ? 'open' : surveyGroup;
  const groupLabel = missionFilters.find(group => group.key === surveyGroup)?.label;
  const shownMissions = waitingFilter
    ? waiting
    : scopedMissions.filter(mission => surveyGroup === 'overdue' ? isOverdue(mission) : missionGroup(mission) === surveyGroup);
  const groupHeading = `${groupLabel} · ${shownMissions.length}`;
  const openMission = (task: OperatorSurveyTask) => {
    if (!surveyScope.capture()()) return;
    router.push({
      pathname: '/(drone)/request-detail',
      params: { projectId: task.projectId, surveyTaskId: task.id },
    });
  };

  return (
    <ProviderInsetScreens>
      <SafeAreaScreen appearance="operator" scroll header={<AppHeader title="Khảo sát Drone" subtitle="" variant="operatorCompact" />}>
        <View style={styles.surveyContainer}>
          {waiting.length > 0 && (
            <AnimatedPressable testID="b6-survey-waiting" accessibilityRole="button" onPress={() => setWaitingOpen(true)} style={styles.receiveCard}>
              <View style={styles.receiveIcon}><MaterialIcons name="inbox" size={21} color={colors.accentText} /></View>
              <View style={styles.surveyCopy}>
                <Text style={styles.surveyTitle}>{`${waiting.length} chuyến chờ nhận`}</Text>
                <Text style={styles.surveyCaption}>{dueLabel(waiting[0])}</Text>
              </View>
              <MaterialIcons name="chevron-right" size={21} color={colors.accentText} />
            </AnimatedPressable>
          )}
          <View style={styles.surveyToolbar}>
            <View style={styles.searchBox}>
              <MaterialIcons name="search" size={20} color={colors.secondary} />
              <TextInput testID="b6-survey-search" value={surveySearch} onChangeText={updateSearch}
                accessibilityLabel="Tìm theo tên dự án hoặc ID nhiệm vụ" placeholder="Tên dự án hoặc ID nhiệm vụ" placeholderTextColor={colors.secondary}
                autoCapitalize="none" autoCorrect={false} maxLength={100} style={styles.surveySearch} />
            </View>
            <AnimatedPressable
              testID="b6-missions-refresh"
              android_ripple={{ color: operatorAppearance.pressed }}
              accessibilityRole="button"
              accessibilityLabel="Làm mới danh sách chuyến bay"
              disabled={surveyLoading || searchPending}
              style={styles.iconButton}
              onPress={() => void loadSurveyMissions()}
            >
              {surveyLoading && scopedMissions.length > 0 ? (
                <ActivityIndicator size="small" color={colors.brandGold} accessibilityLabel="Đang tải chuyến bay" />
              ) : (
                <MaterialIcons name="refresh" size={24} color={colors.secondary} />
              )}
            </AnimatedPressable>
            <AnimatedPressable testID="b6-survey-filter" accessibilityRole="button" accessibilityLabel="Bộ lọc"
              accessibilityState={{ expanded: surveyFilterOpen }} onPress={() => setSurveyFilterOpen(true)} style={styles.iconButton}>
              <MaterialIcons name="tune" size={22} color={colors.neutral} />
            </AnimatedPressable>
          </View>
          <View style={[styles.surveyTabs, compact && styles.surveyTabsWrap]}>
            {missionGroups.map(group => {
              const selected = activeTab === group.key;
              return (
                <AnimatedPressable key={group.key} accessibilityRole="tab" accessibilityState={{ selected }} aria-selected={selected}
                  onPress={() => setSurveyGroup(group.key)} style={[styles.surveyTab, selected && styles.surveyTabActive]}>
                  <Text style={[styles.surveyTabText, selected && styles.surveyTabTextActive]}>{group.label}</Text>
                </AnimatedPressable>
              );
            })}
          </View>

          {currentPage?.cachedAt && (
            <Text style={typography.caption}>{operatorCachedNotice(currentPage.cachedAt)}</Text>
          )}
          {surveyError ? (
            <View style={styles.surveyErrorBox}>
              <Text accessibilityRole="alert" style={styles.errorText}>{surveyError}</Text>
              {!currentPage ? <AnimatedPressable
                testID="b6-missions-retry"
                accessibilityRole="button"
                accessibilityLabel="Thử lại tải chuyến bay"
                onPress={() => void loadSurveyMissions()}
                style={styles.surveyRetryButton}
              >
                <Text style={styles.surveyRetryLabel}>Thử lại</Text>
              </AnimatedPressable> : null}
            </View>
          ) : null}
          {searchPending || (!currentPage && !surveyError) ? (
            <OperatorTaskSkeleton />
          ) : surveyError && !currentPage ? null : !waitingFilter && scopedMissions.length === 0 && !surveyDebouncedSearch && !surveyNextCursor ? (
            <EmptyState
              icon="flight-takeoff"
              title="Chưa có chuyến bay"
              message="Hiện tại chưa có chuyến bay tuyến dài nào được giao."
              actionLabel="Tải lại"
              onAction={() => void loadSurveyMissions()}
            />
          ) : shownMissions.length === 0 ? (
            <EmptyState icon="search-off" title={waitingFilter ? groupHeading : 'Không có chuyến bay phù hợp'} message={surveyNextCursor
              ? 'Chưa có chuyến bay phù hợp trong các trang đã tải.'
              : surveyDebouncedSearch && scopedMissions.length === 0
                ? 'Kiểm tra tên dự án hoặc ID nhiệm vụ đã nhập.'
                : waitingFilter ? 'Chưa có chuyến bay chờ tiếp nhận.' : 'Thử bộ lọc trạng thái khác.'} />
          ) : (
            <View style={styles.listContainer}>
              <View style={styles.surveyGroup}>
                <Text accessibilityRole="header" style={[styles.surveyTitle, surveyGroup === 'overdue' && styles.surveyOverdue]}>{groupHeading}</Text>
                {shownMissions.map(mission => {
                const compositeKey = surveyTaskKey(mission);
                const stateLabel = operatorSurveyStatusLabel(mission.status);
                const overdue = isOverdue(mission);
                const accepted = mission.status.toUpperCase() === 'ACCEPTED';
                const stateIcon = isOffered(mission.status) ? 'schedule' : accepted ? 'check-circle' : null;
                const stateColor = overdue ? colors.negative : accepted ? colors.informative : colors.accentText;
                const title = mission.projectName?.trim() || 'Chuyến bay khảo sát';
                return (
                  <AnimatedPressable
                    key={compositeKey}
                    testID={`survey-task-${mission.projectId}-${mission.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Chuyến bay ${title}, ${stateLabel}`}
                    onPress={() => openMission(mission)}
                    style={styles.surveyCard}
                  >
                    {!compact && <DroneMissionArt needsCoverage={overdue} />}
                    <View style={styles.surveyCopy}>
                      <View style={[styles.surveyStateBadge, accepted && !overdue && styles.surveyAcceptedBadge]}>
                        {stateIcon && <MaterialIcons name={stateIcon} size={14} color={stateColor} accessible={false} />}
                        <Text style={[styles.surveyStateText, { color: stateColor }]}>{stateLabel}</Text>
                      </View>
                      <Text style={styles.surveyTitle}>{title}</Text>
                      <Text style={styles.surveyCaption}>Mã nhiệm vụ · {displayCode(mission.id)}</Text>
                      <Text style={styles.surveyCaption}>{dueLabel(mission)}</Text>
                    </View>
                  </AnimatedPressable>
                );
                })}
              </View>
            </View>
          )}
          {surveyNextCursor ? (
            <AnimatedPressable
              testID="b6-survey-load-more"
              accessibilityRole="button"
              disabled={surveyLoading || surveyLoadingMore}
              onPress={() => void loadSurveyMissions(surveyNextCursor)}
              style={styles.receiveCard}
            >
              <Text style={styles.optionLabel}>
                {surveyLoadingMore ? 'Đang tải thêm chuyến bay…' : 'Tải thêm chuyến bay'}
              </Text>
            </AnimatedPressable>
          ) : null}
          {surveyFilterOpen && (
            <DroneSheet title="Lọc chuyến bay" testID="b6-survey-filter-sheet" onClose={() => setSurveyFilterOpen(false)}>
              {missionFilters.map(group => (
                <AnimatedPressable key={group.key} accessibilityRole="radio" accessibilityState={{ checked: surveyGroup === group.key }}
                  onPress={() => { setSurveyGroup(group.key); setSurveyFilterOpen(false); }}
                  style={[styles.filterOption, surveyGroup === group.key && styles.filterOptionSelected]}>
                  <Text style={styles.optionLabel}>{group.label}</Text>
                  <MaterialIcons name={surveyGroup === group.key ? 'radio-button-checked' : 'radio-button-unchecked'} size={20} color={colors.accentText} accessible={false} />
                </AnimatedPressable>
              ))}
            </DroneSheet>
          )}
          {waitingOpen && (
            <DroneSheet title="Nhận chuyến" testID="b6-survey-waiting-sheet" onClose={() => setWaitingOpen(false)}>
              {waiting.map(mission => (
                <AnimatedPressable key={surveyTaskKey(mission)} accessibilityRole="button"
                  onPress={() => { setWaitingOpen(false); openMission(mission); }} style={styles.receiveCard}>
                  <View style={styles.surveyCopy}>
                    <Text style={styles.surveyTitle}>{mission.projectName?.trim() || 'Chuyến bay khảo sát'}</Text>
                    <Text style={styles.surveyCaption}>Mã nhiệm vụ · {displayCode(mission.id)}</Text>
                    <Text style={styles.surveyCaption}>{dueLabel(mission)}</Text>
                  </View>
                  <MaterialIcons name="chevron-right" size={21} color={colors.accentText} />
                </AnimatedPressable>
              ))}
            </DroneSheet>
          )}
        </View>
      </SafeAreaScreen>
    </ProviderInsetScreens>
  );
}

const styles = StyleSheet.create({
  controls: { gap: 12, marginBottom: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  filterToggle: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minWidth: 0,
    paddingHorizontal: 12,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  filterLabel: {
    ...typography.bodyMd,
    flex: 1,
    color: colors.neutral,
    lineHeight: 22,
  },
  iconButton: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.lg, overflow: 'hidden' },
  filterMenu: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  filterOption: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  filterOptionSelected: { backgroundColor: colors.accentSoft },
  optionLabel: { ...typography.bodyMd, color: colors.neutral, flex: 1 },
  optionLabelSelected: { fontFamily: 'Roboto-Medium', fontWeight: '500' },
  optionCount: { ...typography.caption, color: colors.secondary, fontVariant: ['tabular-nums'], minWidth: 24, textAlign: 'right' },
  resultSummary: { color: colors.secondary, lineHeight: 18 },
  loadMore: { alignSelf: 'center', maxWidth: '100%', borderRadius: radius.full, borderColor: operatorAppearance.border, backgroundColor: operatorAppearance.pressed, marginBottom: spacing.md },
  endOfList: { color: colors.secondary, textAlign: 'center', paddingBottom: spacing.md },
  errorCard: { ...operatorAppearance.card, padding: 12, marginBottom: 12 },
  errorText: { ...typography.bodyMd, color: colors.secondary },
  listContainer: { gap: 12, paddingBottom: 24 },
  surveyTabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  surveyTabTextActive: { color: colors.onPrimary },
  surveyContainer: { gap: 12 },
  surveyToolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  surveyErrorBox: { ...operatorAppearance.card, padding: 14, gap: 10 },
  surveyRetryButton: { alignSelf: 'flex-start', minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 10, backgroundColor: colors.accentSoft },
  surveyRetryLabel: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.primaryDark },
  receiveCard: { ...operatorAppearance.card, minHeight: 68, alignItems: 'center', flexDirection: 'row', padding: 12, borderRadius: 20, gap: 10 },
  receiveIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  searchBox: { flex: 1, minWidth: 0, backgroundColor: colors.surface, minHeight: 48, borderWidth: 1,
    borderColor: colors.border, borderRadius: 16, alignItems: 'center', flexDirection: 'row', paddingHorizontal: 10, gap: 6 },
  surveySearch: { ...typography.bodyMd, flex: 1, minWidth: 0, minHeight: 48, color: colors.neutral },
  surveyTabs: { ...operatorAppearance.card, flexDirection: 'row', padding: 3, gap: 4 },
  surveyTabsWrap: { flexWrap: 'wrap' },
  surveyTab: { flexGrow: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderRadius: 16 },
  surveyTabText: { ...typography.labelSm, color: colors.neutral, textAlign: 'center' },
  surveyGroup: { gap: 10 },
  surveyCard: { ...operatorAppearance.card, alignItems: 'center', flexDirection: 'row', padding: 12, borderRadius: 20, gap: 12 },
  surveyCopy: { flex: 1, minWidth: 0, gap: 4 },
  surveyTitle: { ...typography.labelLg, color: colors.neutral },
  surveyCaption: { ...typography.caption, color: colors.secondary },
  surveyStateBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.accentSoft,
    borderRadius: 9, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden' },
  surveyAcceptedBadge: { backgroundColor: colors.surface, borderColor: colors.informative, borderWidth: 1, paddingVertical: 1 },
  surveyStateText: { ...typography.caption, flexShrink: 1 },
  surveyOverdue: { color: colors.negative },
});
