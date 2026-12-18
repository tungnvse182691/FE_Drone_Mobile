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
import { groupDroneB6Legs } from '../../src/api/droneB6Geometry';
import { readPm13Code } from '../../src/utils/display-code';
import {
  droneB6MissionKey,
  listDroneMissionsM15,
  nextDroneB6Deadline,
  scheduleDroneB6Deadline,
  type DroneMissionSummaryM15,
} from '../../src/api/droneB6Api';

function missionCodeLabel(value: DroneMissionSummaryM15['missionCode']): string {
  const code = readPm13Code(value);
  return code ? `Mã chuyến ${code}` : 'Chuyến bay khảo sát';
}

function missionStateLabel(mission: DroneMissionSummaryM15): string {
  const key = mission.state?.toUpperCase();
  if (key === 'OFFERED' || key === 'ASSIGNED' || key === 'REASSIGNED') return 'Chờ tiếp nhận';
  if (key === 'ACCEPTED') return mission.firstSubmittedAt ? 'Đã nộp clip' : 'Đã nhận';
  if (key === 'IN_PROGRESS') return 'Đang thực hiện';
  if (key === 'CHECKING') return 'Đang kiểm tra';
  if (key === 'COMPLETED') return 'Hoàn tất';
  if (key === 'DECLINED') return 'Đã từ chối';
  if (key === 'CANCELLED') return 'Đã hủy';
  return 'Đang cập nhật';
}

const missionGroups = [
  { key: 'open', label: 'Đang mở' },
  { key: 'submitted', label: 'Đã nộp' },
  { key: 'other', label: 'Khác' },
] as const;
const overdueGroup = { key: 'overdue', label: 'Quá hạn' } as const;
type MissionGroup = typeof missionGroups[number]['key'] | typeof overdueGroup.key;

function missionGroup(mission: DroneMissionSummaryM15): MissionGroup {
  switch (mission.state?.toUpperCase()) {
    case 'DECLINED':
    case 'COMPLETED':
    case 'CANCELLED': return 'other';
    default: return mission.firstSubmittedAt ? 'submitted' : 'open';
  }
}

function isOverdue(mission: DroneMissionSummaryM15): boolean {
  return mission.isLate === true && !mission.firstSubmittedAt;
}

function isOffered(state: string): boolean {
  return ['OFFERED', 'ASSIGNED', 'REASSIGNED'].includes(state?.toUpperCase());
}

function dueTime(mission: DroneMissionSummaryM15): number {
  const time = mission.dueAt ? Date.parse(mission.dueAt) : NaN;
  return Number.isFinite(time) ? time : Infinity;
}

const dueFormat = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh',
});

function dueLabel(mission: DroneMissionSummaryM15): string {
  const time = dueTime(mission);
  const due = Number.isFinite(time) ? `Hạn ${dueFormat.format(time)}` : 'Chưa có hạn';
  if (mission.isLate !== true) return due;
  return `${due} · ${mission.firstSubmittedAt ? 'Nộp trễ' : 'Quá hạn'}`;
}

type ScopedSearch = { scope: string | null; value: string };
type MissionPage = { key: string; items: DroneMissionSummaryM15[]; nextCursor: string | null };

export default function DroneRequestsScreen() {
  const router = useRouter();
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 355 || fontScale >= 1.35;
  const b6Scope = useOperatorReadScope('b6-missions');
  const [b6Page, setB6Page] = useState<MissionPage | null>(null);
  const [b6Loading, setB6Loading] = useState(true);
  const [b6Failure, setB6Failure] = useState<{ key: string; message: string } | null>(null);
  const [searchInput, setSearchInput] = useState<ScopedSearch>({ scope: null, value: '' });
  const [committedSearch, setCommittedSearch] = useState<ScopedSearch>({ scope: null, value: '' });
  const [b6LoadingMore, setB6LoadingMore] = useState(false);
  const defaultGroup = filter === 'submitted' ? 'submitted' : 'open';
  const [b6Group, setB6Group] = useState<MissionGroup>(defaultGroup);
  const [b6FilterOpen, setB6FilterOpen] = useState(false);
  const [waitingOpen, setWaitingOpen] = useState(false);
  const b6Serial = useRef(0);
  const latestSearch = useRef<ScopedSearch>({ scope: null, value: '' });
  const b6Search = searchInput.scope === b6Scope.key ? searchInput.value : '';
  const b6DebouncedSearch = committedSearch.scope === b6Scope.key ? committedSearch.value : '';
  const trimmedSearch = b6Search.trim();
  const searchPending = trimmedSearch !== b6DebouncedSearch;
  const b6QueryKey = JSON.stringify([b6Scope.key, b6DebouncedSearch]);
  const currentPage = !searchPending && b6Page?.key === b6QueryKey ? b6Page : null;
  const b6Error = !searchPending && b6Failure?.key === b6QueryKey ? b6Failure.message : null;

  const updateSearch = (value: string) => {
    const inScope = b6Scope.capture();
    if (!inScope()) return;
    latestSearch.current = { scope: b6Scope.key, value };
    setSearchInput(latestSearch.current);
    if (!value.trim()) setCommittedSearch({ scope: b6Scope.key, value: '' });
  };

  useEffect(() => {
    setSearchInput(prev => prev.scope === b6Scope.key ? prev : { scope: b6Scope.key, value: '' });
    setCommittedSearch(prev => prev.scope === b6Scope.key ? prev : { scope: b6Scope.key, value: '' });
  }, [b6Scope.key]);

  useEffect(() => { setB6Group(defaultGroup); }, [defaultGroup]);

  useEffect(() => {
    const inScope = b6Scope.capture();
    if (!searchPending || !trimmedSearch || !inScope()) return;
    const timer = setTimeout(() => {
      if (inScope() && latestSearch.current.scope === b6Scope.key && latestSearch.current.value.trim() === trimmedSearch) {
        setCommittedSearch({ scope: b6Scope.key, value: trimmedSearch });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [b6Scope.capture, b6Scope.key, searchPending, trimmedSearch]);

  const loadB6Missions = useCallback(async (appendCursor?: string | null) => {
    const inScope = b6Scope.capture();
    if (!inScope()) return;
    const search = latestSearch.current.scope === b6Scope.key ? latestSearch.current.value.trim() : '';
    if (appendCursor && search !== b6DebouncedSearch) return;
    const request = ++b6Serial.current;
    const isCurrent = () => inScope() && request === b6Serial.current;
    if (appendCursor) setB6LoadingMore(true);
    else setB6Loading(true);
    setB6Failure(null);
    try {
      const page = await listDroneMissionsM15(appendCursor ?? null, 50, b6DebouncedSearch || undefined);
      if (!isCurrent()) return;
      setB6Page((prev) => {
        const missions = new Map<string, DroneMissionSummaryM15>();
        if (appendCursor && prev?.key === b6QueryKey) {
          for (const item of prev.items) missions.set(droneB6MissionKey(item.projectId, item.missionId), item);
        }
        for (const mission of page.items) {
          const key = droneB6MissionKey(mission.projectId, mission.missionId);
          if (!missions.has(key)) missions.set(key, mission);
        }
        return { key: b6QueryKey, items: [...missions.values()], nextCursor: page.nextCursor ?? null };
      });
    } catch {
      if (!isCurrent()) return;
      if (!appendCursor) setB6Page(null);
      setB6Failure({ key: b6QueryKey, message: appendCursor
        ? 'Không tải thêm được chuyến bay. Vui lòng thử lại.'
        : 'Không tải được danh sách chuyến bay. Vui lòng kiểm tra kết nối và thử lại.' });
    } finally {
      if (isCurrent()) {
        setB6Loading(false);
        setB6LoadingMore(false);
      }
    }
  }, [b6Scope.capture, b6Scope.key, b6QueryKey, b6DebouncedSearch]);

  useFocusEffect(
    useCallback(() => {
      void loadB6Missions();
      return () => { b6Serial.current++; };
    }, [loadB6Missions]),
  );

  useVietnamMidnightRefresh(Boolean(b6Scope.key), () => {
    void loadB6Missions();
  });

  const scopedMissions = currentPage?.items ?? [];
  const b6NextCursor = currentPage?.nextCursor;
  const deadline = nextDroneB6Deadline(scopedMissions);
  useFocusEffect(useCallback(() => scheduleDroneB6Deadline(deadline, () => void loadB6Missions()), [deadline, loadB6Missions]));

  const waiting = scopedMissions.filter(mission => isOffered(mission.state)).sort((a, b) => dueTime(a) - dueTime(b));
  const groupLabel = missionGroups.find(group => group.key === b6Group)?.label ?? overdueGroup.label;
  const shownMissions = scopedMissions.filter(mission => b6Group === 'overdue' ? isOverdue(mission) : missionGroup(mission) === b6Group);
  const openMission = (mission: DroneMissionSummaryM15) => router.push({
    pathname: '/(drone)/request-detail',
    params: { projectId: mission.projectId, missionId: mission.missionId },
  });

  return (
    <ProviderInsetScreens>
      <SafeAreaScreen appearance="operator" scroll header={<AppHeader title="Khảo sát Drone" subtitle="" variant="operatorCompact" />}>
        <View style={styles.b6Container}>
          {waiting.length > 0 && (
            <AnimatedPressable testID="b6-survey-waiting" accessibilityRole="button" onPress={() => setWaitingOpen(true)} style={styles.receiveCard}>
              <View style={styles.receiveIcon}><MaterialIcons name="inbox" size={21} color={colors.accentText} /></View>
              <View style={styles.b6Copy}>
                <Text style={styles.b6Title}>{`${waiting.length} chuyến chờ nhận`}</Text>
                <Text style={styles.b6Caption}>{dueLabel(waiting[0])}</Text>
              </View>
              <MaterialIcons name="chevron-right" size={21} color={colors.accentText} />
            </AnimatedPressable>
          )}
          <View style={styles.b6Toolbar}>
            <View style={styles.searchBox}>
              <MaterialIcons name="search" size={20} color={colors.secondary} />
              <TextInput testID="b6-survey-search" value={b6Search} onChangeText={updateSearch}
                accessibilityLabel="Nhập đúng mã chuyến hoặc UUID" placeholder="Nhập mã chuyến hoặc UUID" placeholderTextColor={colors.secondary}
                autoCapitalize="none" autoCorrect={false} maxLength={100} style={styles.b6Search} />
            </View>
            <AnimatedPressable
              testID="b6-missions-refresh"
              android_ripple={{ color: operatorAppearance.pressed }}
              accessibilityRole="button"
              accessibilityLabel="Làm mới danh sách chuyến bay"
              disabled={b6Loading || searchPending}
              style={styles.iconButton}
              onPress={() => void loadB6Missions()}
            >
              {b6Loading && scopedMissions.length > 0 ? (
                <ActivityIndicator size="small" color={colors.brandGold} accessibilityLabel="Đang tải chuyến bay" />
              ) : (
                <MaterialIcons name="refresh" size={24} color={colors.secondary} />
              )}
            </AnimatedPressable>
            <AnimatedPressable testID="b6-survey-filter" accessibilityRole="button" accessibilityLabel="Bộ lọc"
              accessibilityState={{ expanded: b6FilterOpen }} onPress={() => setB6FilterOpen(true)} style={styles.iconButton}>
              <MaterialIcons name="tune" size={22} color={colors.neutral} />
            </AnimatedPressable>
          </View>
          <View style={[styles.b6Tabs, compact && styles.b6TabsWrap]}>
            {missionGroups.map(group => {
              const selected = b6Group === group.key || (b6Group === 'overdue' && group.key === 'open');
              return (
                <AnimatedPressable key={group.key} accessibilityRole="tab" accessibilityState={{ selected }} aria-selected={selected}
                  onPress={() => setB6Group(group.key)} style={[styles.b6Tab, selected && styles.b6TabActive]}>
                  <Text style={[styles.b6TabText, selected && styles.b6TabTextActive]}>{group.label}</Text>
                </AnimatedPressable>
              );
            })}
          </View>

          {b6Error ? (
            <View style={styles.b6ErrorBox}>
              <Text accessibilityRole="alert" style={styles.errorText}>{b6Error}</Text>
              {!currentPage ? <AnimatedPressable
                testID="b6-missions-retry"
                accessibilityRole="button"
                accessibilityLabel="Thử lại tải chuyến bay"
                onPress={() => void loadB6Missions()}
                style={styles.b6RetryButton}
              >
                <Text style={styles.b6RetryLabel}>Thử lại</Text>
              </AnimatedPressable> : null}
            </View>
          ) : null}
          {searchPending || (!currentPage && !b6Error) ? (
            <OperatorTaskSkeleton />
          ) : b6Error && !currentPage ? null : scopedMissions.length === 0 && !b6DebouncedSearch && !b6NextCursor ? (
            <EmptyState
              icon="flight-takeoff"
              title="Chưa có chuyến bay"
              message="Hiện tại chưa có chuyến bay tuyến dài nào được giao."
              actionLabel="Tải lại"
              onAction={() => void loadB6Missions()}
            />
          ) : shownMissions.length === 0 ? (
            <EmptyState icon="search-off" title="Không có chuyến bay phù hợp" message={b6NextCursor
              ? 'Chưa có chuyến bay phù hợp trong các trang đã tải.'
              : b6DebouncedSearch && scopedMissions.length === 0
                ? 'Kiểm tra mã chuyến hoặc UUID đã nhập.'
                : 'Thử bộ lọc trạng thái khác.'} />
          ) : (
            <View style={styles.listContainer}>
              <View style={styles.b6Group}>
                <Text accessibilityRole="header" style={[styles.b6Title, b6Group === 'overdue' && styles.b6Overdue]}>{groupLabel} · {shownMissions.length}</Text>
                {shownMissions.map(mission => {
                const compositeKey = droneB6MissionKey(mission.projectId, mission.missionId);
                const stateLabel = missionStateLabel(mission);
                const title = mission.routeName?.trim() || 'Tuyến khảo sát';
                return (
                  <AnimatedPressable
                    key={compositeKey}
                    testID={`b6-mission-${mission.projectId}-${mission.missionId}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Chuyến bay ${title}, ${stateLabel}`}
                    onPress={() => openMission(mission)}
                    style={styles.b6Card}
                  >
                    {!compact && <DroneMissionArt needsCoverage={isOverdue(mission)} />}
                    <View style={styles.b6Copy}>
                      <Text style={[styles.b6StateText, isOverdue(mission) && styles.b6Overdue]}>{stateLabel}</Text>
                      <Text style={styles.b6Title}>{title}</Text>
                      <Text style={styles.b6Caption}>
                        {missionCodeLabel(mission.missionCode)}
                      </Text>
                      {mission.projectName?.trim() ? <Text style={styles.b6Caption}>Dự án: {mission.projectName}</Text> : null}
                      {mission.droneName?.trim() ? <Text style={styles.b6Caption}>Thiết bị bay: {mission.droneName.trim()}</Text> : null}
                      <Text style={styles.b6Caption}>{dueLabel(mission)} · {groupDroneB6Legs(mission.legs, mission.planMode).length} chặng</Text>
                    </View>
                  </AnimatedPressable>
                );
                })}
              </View>
            </View>
          )}
          {b6NextCursor ? (
            <AnimatedPressable
              testID="b6-survey-load-more"
              accessibilityRole="button"
              disabled={b6Loading || b6LoadingMore}
              onPress={() => void loadB6Missions(b6NextCursor)}
              style={styles.receiveCard}
            >
              <Text style={styles.optionLabel}>
                {b6LoadingMore ? 'Đang tải thêm chuyến bay…' : 'Tải thêm chuyến bay'}
              </Text>
            </AnimatedPressable>
          ) : null}
          {b6FilterOpen && (
            <DroneSheet title="Lọc chuyến bay" testID="b6-survey-filter-sheet" onClose={() => setB6FilterOpen(false)}>
              {[...missionGroups, overdueGroup].map(group => (
                <AnimatedPressable key={group.key} accessibilityRole="radio" accessibilityState={{ checked: b6Group === group.key }}
                  onPress={() => { setB6Group(group.key); setB6FilterOpen(false); }}
                  style={[styles.filterOption, b6Group === group.key && styles.filterOptionSelected]}>
                  <Text style={styles.optionLabel}>{group.label}</Text>
                  <MaterialIcons name={b6Group === group.key ? 'radio-button-checked' : 'radio-button-unchecked'} size={20} color={colors.accentText} />
                </AnimatedPressable>
              ))}
            </DroneSheet>
          )}
          {waitingOpen && (
            <DroneSheet title="Nhận chuyến" testID="b6-survey-waiting-sheet" onClose={() => setWaitingOpen(false)}>
              {waiting.map(mission => (
                <AnimatedPressable key={droneB6MissionKey(mission.projectId, mission.missionId)} accessibilityRole="button"
                  onPress={() => { setWaitingOpen(false); openMission(mission); }} style={styles.receiveCard}>
                  <View style={styles.b6Copy}>
                    <Text style={styles.b6Title}>{mission.routeName?.trim() || 'Tuyến khảo sát'}</Text>
                    <Text style={styles.b6Caption}>
                      {missionCodeLabel(mission.missionCode)}
                    </Text>
                    <Text style={styles.b6Caption}>{dueLabel(mission)}</Text>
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
  b6TabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  b6TabTextActive: { color: colors.onPrimary },
  b6Container: { gap: 12 },
  b6Toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  b6ErrorBox: { ...operatorAppearance.card, padding: 14, gap: 10 },
  b6RetryButton: { alignSelf: 'flex-start', minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 10, backgroundColor: colors.accentSoft },
  b6RetryLabel: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.primaryDark },
  receiveCard: { ...operatorAppearance.card, minHeight: 68, alignItems: 'center', flexDirection: 'row', padding: 12, borderRadius: 20, gap: 10 },
  receiveIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  searchBox: { flex: 1, minWidth: 0, backgroundColor: colors.surface, minHeight: 48, borderWidth: 1,
    borderColor: colors.border, borderRadius: 16, alignItems: 'center', flexDirection: 'row', paddingHorizontal: 10, gap: 6 },
  b6Search: { ...typography.bodyMd, flex: 1, minWidth: 0, minHeight: 48, color: colors.neutral },
  b6Tabs: { ...operatorAppearance.card, flexDirection: 'row', padding: 3, gap: 4 },
  b6TabsWrap: { flexWrap: 'wrap' },
  b6Tab: { flexGrow: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderRadius: 16 },
  b6TabText: { ...typography.labelSm, color: colors.neutral, textAlign: 'center' },
  b6Group: { gap: 10 },
  b6Card: { ...operatorAppearance.card, alignItems: 'center', flexDirection: 'row', padding: 12, borderRadius: 20, gap: 12 },
  b6Copy: { flex: 1, minWidth: 0, gap: 4 },
  b6Title: { ...typography.labelLg, color: colors.neutral },
  b6Caption: { ...typography.caption, color: colors.secondary },
  b6StateText: { ...typography.caption, alignSelf: 'flex-start', backgroundColor: colors.accentSoft, color: colors.accentText,
    borderRadius: 9, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden' },
  b6Overdue: { color: colors.negative },
});
