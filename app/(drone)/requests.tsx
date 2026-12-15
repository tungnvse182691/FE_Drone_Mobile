import { useOperatorTaskPages } from '../../src/hooks/useOperatorTaskPages';
import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { Button } from '../../src/components/Button';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { ProviderInsetScreens, SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { OperatorTaskRow, OperatorTaskSkeleton } from '../../src/components/drone/OperatorTaskRow';
import { EmptyState } from '../../src/components/EmptyState';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { operatorTaskDisplayCode } from '../../src/api/operator-task-view';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { DroneMissionArt } from '../../src/components/drone/DroneR4Art';
import { DroneSheet } from '../../src/components/drone/DroneSheet';
import {
  droneB6MissionKey,
  listDroneMissionsM15,
  type DroneMissionSummaryM15,
} from '../../src/api/droneB6Api';

function missionStateLabel(state: string): string {
  const key = state?.toUpperCase();
  if (key === 'OFFERED' || key === 'ASSIGNED' || key === 'REASSIGNED') return 'Chờ tiếp nhận';
  if (key === 'ACCEPTED') return 'Đã nhận';
  if (key === 'IN_PROGRESS') return 'Đang thực hiện';
  if (key === 'CHECKING') return 'Đang kiểm tra';
  if (missionGroup(state) === 'gap') return 'Cần nộp bù';
  if (key === 'COMPLETED') return 'Đạt độ phủ';
  if (key === 'DECLINED') return 'Đã từ chối';
  if (key === 'CANCELLED') return 'Đã hủy';
  return 'Đang cập nhật';
}

const missionGroups = [
  { key: 'open', label: 'Đang mở' },
  { key: 'completed', label: 'Đạt độ phủ' },
  { key: 'other', label: 'Khác' },
] as const;
type MissionGroup = typeof missionGroups[number]['key'] | 'gap';

function missionGroup(state: string): MissionGroup {
  switch (state?.toUpperCase()) {
    case 'NEEDS_SUPPLEMENT':
    case 'SUPPLEMENT_REQUIRED':
    case 'COVERAGE_GAP': return 'gap';
    case 'COMPLETED': return 'completed';
    case 'DECLINED':
    case 'CANCELLED': return 'other';
    default: return 'open';
  }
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
  return Number.isFinite(time) ? `Hạn ${dueFormat.format(time)}` : 'Chưa có hạn';
}

function searchKey(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').trim();
}

type TabKey = 'pending' | 'ongoing' | 'submitted' | 'supplement' | 'completed' | 'other';

const FILTER_ICON: Record<TabKey | 'all', { name: React.ComponentProps<typeof MaterialIcons>['name']; color: string }> = {
  all: { name: 'filter-list', color: colors.secondary },
  pending: { name: 'schedule', color: colors.warning },
  ongoing: { name: 'flight-takeoff', color: colors.brandGold },
  submitted: { name: 'task-alt', color: colors.success },
  supplement: { name: 'error-outline', color: colors.warning },
  completed: { name: 'check-circle', color: colors.success },
  other: { name: 'help-outline', color: colors.secondary },
};

const STATUS_GROUP = { all: undefined, pending: 'WAITING', ongoing: 'IN_PROGRESS', submitted: 'SUBMITTED', supplement: 'SUPPLEMENT_REQUIRED', completed: 'COMPLETED', other: 'OTHER' } as const;

export default function DroneRequestsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string }>();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 355 || fontScale >= 1.35;
  const [listMode, setListMode] = useState<'b6' | 'legacy'>(params.mode === 'legacy' ? 'legacy' : 'b6');
  useEffect(() => {
    setListMode(params.mode === 'legacy' ? 'legacy' : 'b6');
  }, [params.mode]);

  const b6Scope = useOperatorReadScope('b6-missions');
  const [b6Missions, setB6Missions] = useState<DroneMissionSummaryM15[]>([]);
  const [b6Loading, setB6Loading] = useState(true);
  const [b6Error, setB6Error] = useState<string | null>(null);
  const [b6DataScope, setB6DataScope] = useState<string | null>(null);
  const [b6Search, setB6Search] = useState('');
  const [b6Group, setB6Group] = useState<MissionGroup>('open');
  const [b6FilterOpen, setB6FilterOpen] = useState(false);
  const [waitingOpen, setWaitingOpen] = useState(false);
  const b6Serial = useRef(0);

  const loadB6Missions = useCallback(async () => {
    const inScope = b6Scope.capture();
    const request = ++b6Serial.current;
    const isCurrent = () => inScope() && request === b6Serial.current;
    if (!isCurrent()) return;
    setB6Loading(true);
    setB6Error(null);
    try {
      const missions = new Map<string, DroneMissionSummaryM15>();
      const cursors = new Set<string>();
      let cursor: string | null = null;
      do {
        const page = await listDroneMissionsM15(cursor, 50);
        if (!isCurrent()) return;
        for (const mission of page.items) {
          const key = droneB6MissionKey(mission.projectId, mission.missionId);
          if (!missions.has(key)) missions.set(key, mission);
        }
        cursor = page.nextCursor ?? null;
        if (cursor) {
          if (cursors.has(cursor)) throw new Error('Repeated M15 cursor');
          cursors.add(cursor);
        }
      } while (cursor);
      setB6Missions([...missions.values()]);
      setB6DataScope(b6Scope.key);
    } catch {
      if (!isCurrent()) return;
      // Tuyệt đối không tự fallback âm thầm sang /me/survey-tasks khi B6 lỗi.
      setB6Missions([]);
      setB6Error('Không tải được danh sách chuyến bay. Vui lòng kiểm tra kết nối và thử lại.');
    } finally {
      if (isCurrent()) setB6Loading(false);
    }
  }, [b6Scope.capture, b6Scope.key]);

  useFocusEffect(
    useCallback(() => {
      if (listMode !== 'b6') return () => { b6Serial.current++; };
      void loadB6Missions();
      return () => { b6Serial.current++; };
    }, [listMode, loadB6Missions]),
  );

  const [activeTab, setActiveTab] = useState<TabKey | 'all'>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [search, setSearch] = useState(''), [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => { const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350); return () => clearTimeout(timer); }, [search]);
  const pages = useOperatorTaskPages({ statusGroup: STATUS_GROUP[activeTab], search: debouncedSearch, enabled: listMode === 'legacy' });
  const { error } = pages;
  const loading = !pages.ready || pages.loading;
  const tasks = search.trim() === debouncedSearch ? pages.tasks : [];
  const fetchTasks = pages.refresh;
  // A query change briefly makes pages unready before its read effect runs.
  // Keep the controls mounted so the focused native input and keyboard survive.

  const filters: { key: TabKey; label: string }[] = [
    { key: 'pending', label: 'Chờ nhận' },
    { key: 'ongoing', label: 'Đang thực hiện' },
    { key: 'submitted', label: 'Đã nộp' },
    { key: 'supplement', label: 'Cần bổ sung' },
    { key: 'completed', label: 'Hoàn tất' },
    { key: 'other', label: 'Trạng thái khác' },
  ];

  const selectedKey = activeTab;
  const selectedLabel = filters.find(filter => filter.key === activeTab)?.label ?? 'Tất cả trạng thái';
  const filteredRequests = tasks;
  const options = [{ key: 'all' as const, label: 'Tất cả trạng thái' }, ...filters];

  const scopedMissions = b6DataScope && b6DataScope === b6Scope.key ? b6Missions : [];
  const waiting = scopedMissions.filter(mission => isOffered(mission.state)).sort((a, b) => dueTime(a) - dueTime(b));
  const missionQuery = searchKey(b6Search);
  const searchResults = scopedMissions.filter(mission => [
    mission.routeName ?? '', mission.projectName ?? '', ...mission.legs.map(leg => leg.stripId),
  ].some(value => searchKey(value).includes(missionQuery)));
  const activeGroups = b6Group === 'open'
    ? [{ key: 'gap', label: 'Cần nộp bù' }, missionGroups[0]]
    : [{ key: b6Group, label: missionGroups.find(group => group.key === b6Group)?.label ?? 'Cần nộp bù' }];
  const shownGroups = activeGroups.map(group => ({
    ...group, missions: searchResults.filter(mission => missionGroup(mission.state) === group.key),
  })).filter(group => group.missions.length);
  const openMission = (mission: DroneMissionSummaryM15) => router.push({
    pathname: '/(drone)/request-detail',
    params: { projectId: mission.projectId, missionId: mission.missionId, mode: 'b6' },
  });

  return (
    <ProviderInsetScreens>
      <SafeAreaScreen appearance="operator" scroll header={<AppHeader title={listMode === 'b6' ? 'Khảo sát Drone' : 'Nhiệm vụ cũ'} subtitle="" variant="operatorCompact" />}>
        {listMode === 'legacy' && <View style={styles.modeTabs}>
          <AnimatedPressable
            testID="requests-mode-b6"
            accessibilityRole="tab"
            accessibilityLabel="Chuyến bay tuyến dài"
            accessibilityState={{ selected: false }}
            onPress={() => setListMode('b6')}
            style={styles.modeTab}
          >
            <Text style={styles.modeTabText}>Chuyến bay tuyến dài</Text>
          </AnimatedPressable>
          <AnimatedPressable
            testID="requests-mode-legacy"
            accessibilityRole="tab"
            accessibilityLabel="Nhiệm vụ cũ"
            accessibilityState={{ selected: listMode === 'legacy' }}
            onPress={() => setListMode('legacy')}
            style={[styles.modeTab, listMode === 'legacy' && styles.modeTabActive]}
          >
            <Text style={[styles.modeTabText, listMode === 'legacy' && styles.modeTabTextActive]}>Nhiệm vụ cũ</Text>
          </AnimatedPressable>
        </View>}
        {listMode === 'b6' ? (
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
                <TextInput testID="b6-survey-search" value={b6Search} onChangeText={setB6Search}
                  accessibilityLabel="Tìm tuyến, dự án hoặc dải" placeholder="Tìm tuyến, dự án hoặc dải" placeholderTextColor={colors.secondary}
                  autoCapitalize="none" maxLength={100} style={styles.b6Search} />
              </View>
              <AnimatedPressable
                testID="b6-missions-refresh"
                android_ripple={{ color: operatorAppearance.pressed }}
                accessibilityRole="button"
                accessibilityLabel="Làm mới danh sách chuyến bay"
                disabled={b6Loading}
                style={styles.iconButton}
                onPress={() => void loadB6Missions()}
              >
                {b6Loading ? (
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
                const selected = b6Group === group.key || (b6Group === 'gap' && group.key === 'open');
                return (
                  <AnimatedPressable key={group.key} accessibilityRole="tab" accessibilityState={{ selected }} aria-selected={selected}
                    onPress={() => setB6Group(group.key)} style={[styles.b6Tab, selected && styles.modeTabActive]}>
                    <Text style={[styles.b6TabText, selected && styles.modeTabTextActive]}>{group.label}</Text>
                  </AnimatedPressable>
                );
              })}
            </View>

            {b6Loading && scopedMissions.length === 0 ? (
              <OperatorTaskSkeleton />
            ) : b6Error ? (
              <View style={styles.b6ErrorBox}>
                <Text accessibilityRole="alert" style={styles.errorText}>{b6Error}</Text>
                <AnimatedPressable
                  testID="b6-missions-retry"
                  accessibilityRole="button"
                  accessibilityLabel="Thử lại tải chuyến bay"
                  onPress={() => void loadB6Missions()}
                  style={styles.b6RetryButton}
                >
                  <Text style={styles.b6RetryLabel}>Thử lại</Text>
                </AnimatedPressable>
              </View>
            ) : scopedMissions.length === 0 ? (
              <EmptyState
                icon="flight-takeoff"
                title="Chưa có chuyến bay"
                message="Hiện tại chưa có chuyến bay tuyến dài nào được giao."
                actionLabel="Tải lại"
                onAction={() => void loadB6Missions()}
              />
            ) : shownGroups.length === 0 ? (
              <EmptyState icon="search-off" title="Không có chuyến bay phù hợp" message="Thử tìm theo tuyến, dự án hoặc dải khác." />
            ) : (
              <View style={styles.listContainer}>
                {shownGroups.map(group => <View key={group.key} style={styles.b6Group}>
                  <Text accessibilityRole="header" style={[styles.b6Title, group.key === 'gap' && styles.b6Gap]}>{group.label} · {group.missions.length}</Text>
                  {group.missions.map(mission => {
                  const compositeKey = droneB6MissionKey(mission.projectId, mission.missionId);
                  const stateLabel = missionStateLabel(mission.state);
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
                      {!compact && <DroneMissionArt needsCoverage={group.key === 'gap'} />}
                      <View style={styles.b6Copy}>
                        <Text style={[styles.b6StateText, group.key === 'gap' && styles.b6Gap]}>{stateLabel}</Text>
                        <Text style={styles.b6Title}>{title}</Text>
                        {mission.projectName?.trim() ? <Text style={styles.b6Caption}>Dự án: {mission.projectName}</Text> : null}
                        <Text style={styles.b6Caption}>{dueLabel(mission)} · {mission.legs.length} chặng</Text>
                      </View>
                    </AnimatedPressable>
                  );
                  })}
                </View>)}
              </View>
            )}
            {b6FilterOpen && (
              <DroneSheet title="Lọc chuyến bay" testID="b6-survey-filter-sheet" onClose={() => setB6FilterOpen(false)}>
                {[...missionGroups, { key: 'gap' as const, label: 'Cần nộp bù' }].map(group => (
                  <AnimatedPressable key={group.key} accessibilityRole="radio" accessibilityState={{ checked: b6Group === group.key }}
                    onPress={() => { setB6Group(group.key); setB6FilterOpen(false); }}
                    style={[styles.filterOption, b6Group === group.key && styles.filterOptionSelected]}>
                    <Text style={styles.optionLabel}>{group.label}</Text>
                    <MaterialIcons name={b6Group === group.key ? 'radio-button-checked' : 'radio-button-unchecked'} size={20} color={colors.accentText} />
                  </AnimatedPressable>
                ))}
                <AnimatedPressable testID="requests-mode-legacy" accessibilityRole="button" style={styles.filterOption}
                  onPress={() => { setListMode('legacy'); setB6FilterOpen(false); }}>
                  <MaterialIcons name="history" size={20} color={colors.secondary} />
                  <Text style={styles.optionLabel}>Nhiệm vụ cũ</Text>
                </AnimatedPressable>
              </DroneSheet>
            )}
            {waitingOpen && (
              <DroneSheet title="Nhận chuyến" testID="b6-survey-waiting-sheet" onClose={() => setWaitingOpen(false)}>
                {waiting.map(mission => (
                  <AnimatedPressable key={droneB6MissionKey(mission.projectId, mission.missionId)} accessibilityRole="button"
                    onPress={() => { setWaitingOpen(false); openMission(mission); }} style={styles.receiveCard}>
                    <View style={styles.b6Copy}>
                      <Text style={styles.b6Title}>{mission.routeName?.trim() || 'Tuyến khảo sát'}</Text>
                      <Text style={styles.b6Caption}>{dueLabel(mission)}</Text>
                    </View>
                    <MaterialIcons name="chevron-right" size={21} color={colors.accentText} />
                  </AnimatedPressable>
                ))}
              </DroneSheet>
            )}
          </View>
        ) : (
          <>
      <View style={styles.controls}>
      <View style={styles.toolbar}>
        <AnimatedPressable android_ripple={{ color: operatorAppearance.pressed }} accessibilityRole="button" accessibilityLabel={`Lọc trạng thái: ${selectedLabel}`}
          accessibilityState={{ expanded: filterOpen }}
          onPress={() => setFilterOpen(open => !open)} style={styles.filterToggle}>
          <MaterialIcons name="filter-list" size={20} color={colors.secondary} />
          <Text style={styles.filterLabel}>{selectedLabel}</Text>
          <MaterialIcons name={filterOpen ? 'expand-less' : 'expand-more'} size={22} color={colors.secondary} />
        </AnimatedPressable>
        <AnimatedPressable android_ripple={{ color: operatorAppearance.pressed }} accessibilityRole="button" accessibilityLabel="Làm mới nhiệm vụ"
          disabled={loading} accessibilityState={{ disabled: loading, busy: loading }}
          style={styles.iconButton} onPress={() => void fetchTasks()}>
          {loading ? <ActivityIndicator size="small" color={colors.brandGold} accessibilityLabel="Đang tải nhiệm vụ" /> : <MaterialIcons name="refresh" size={24} color={colors.secondary} />}
        </AnimatedPressable>
        <AnimatedPressable android_ripple={{ color: operatorAppearance.pressed }} accessibilityRole="button" accessibilityLabel="Nhật ký lệnh"
          style={styles.iconButton} onPress={() => router.push('/(drone)/log')}>
          <MaterialIcons name="history" size={24} color={colors.secondary} />
        </AnimatedPressable>
      </View>
      {filterOpen ? <View style={styles.filterMenu} accessibilityRole="radiogroup">
        {options.map(option => <AnimatedPressable key={option.key} pressedScale={0.995} android_ripple={{ color: operatorAppearance.pressed }} accessibilityRole="radio"
          accessibilityLabel={option.label}
          accessibilityState={{ checked: selectedKey === option.key }}
          style={[styles.filterOption, selectedKey === option.key && styles.filterOptionSelected]}
          onPress={() => { setActiveTab(option.key); setFilterOpen(false); }}>
          <MaterialIcons name={FILTER_ICON[option.key].name} size={20} color={FILTER_ICON[option.key].color} />
          <Text style={[styles.optionLabel, selectedKey === option.key && styles.optionLabelSelected]}>{option.label}</Text>
          <MaterialIcons name={selectedKey === option.key ? 'radio-button-checked' : 'radio-button-unchecked'}
            size={20} color={selectedKey === option.key ? colors.primary : colors.secondary} />
        </AnimatedPressable>)}
      </View> : null}
      <TextInput value={search} onChangeText={setSearch} maxLength={100} autoCapitalize="none"
        accessibilityLabel="Tìm tên dự án hoặc ID nhiệm vụ" placeholder="Tên dự án hoặc ID nhiệm vụ" placeholderTextColor={colors.secondary}
        style={[typography.bodyMd, { minHeight: 48, color: colors.neutral, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, paddingHorizontal: 12 }]} />
      <Text style={[typography.caption, styles.resultSummary]}>
        {`${tasks.length} nhiệm vụ đã tải trong bộ lọc này`}
      </Text>
      </View>

      {/* Content */}
      {error && tasks.length > 0 ? <View style={styles.errorCard}><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text></View> : null}
      {loading && tasks.length === 0 ? (
        <OperatorTaskSkeleton />
      ) : error && tasks.length === 0 ? (
        <EmptyState
          icon="error-outline"
          title="Không tải được nhiệm vụ"
          message={error}
          actionLabel="Thử lại"
          onAction={() => void fetchTasks()}
        />
      ) : filteredRequests.length === 0 ? (
        <EmptyState
          icon="flight-takeoff"
          title="Không có nhiệm vụ"
          message={
            selectedKey === 'pending'
              ? 'Hiện tại không có nhiệm vụ mới đang chờ tiếp nhận.'
              : selectedKey === 'ongoing'
                ? 'Không có nhiệm vụ nào đang trong quá trình thực hiện.'
                : 'Không có nhiệm vụ khớp bộ lọc và tìm kiếm hiện tại.'
          }
          actionLabel="Tải lại"
          onAction={() => void fetchTasks()}
        />
      ) : (
        <View style={styles.listContainer}>
          {filteredRequests.map(item => <OperatorTaskRow key={item.id} task={item} peerIds={tasks.map(task => task.id)}
            onPress={() => router.push({ pathname: '/(drone)/request-detail', params: { taskId: item.id, code: operatorTaskDisplayCode(item.id) } })} />)}
        </View>
      )}
      {search.trim() === debouncedSearch && pages.nextCursor ? <Button appearance="warm" style={styles.loadMore} icon={<MaterialIcons name="expand-more" size={20} color={colors.secondary} />} title={error ? 'Thử lại tải thêm' : 'Tải thêm nhiệm vụ'} variant="secondary" disabled={loading} loading={loading} onPress={() => void pages.loadMore()} /> : !loading && !error ? <Text style={[typography.caption, styles.endOfList]}>Đã tải hết danh sách nhiệm vụ.</Text> : null}
          </>
        )}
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
  modeTabs: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  modeTab: { flex: 1, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  modeTabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  modeTabText: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.neutral },
  modeTabTextActive: { color: colors.onPrimary },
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
  b6Gap: { color: colors.negative },
});
