import { useOperatorTaskPages } from '../../src/hooks/useOperatorTaskPages';
import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { Button } from '../../src/components/Button';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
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
import {
  droneB6MissionKey,
  listDroneMissionsM15,
  type DroneMissionSummaryM15,
} from '../../src/api/droneB6Api';

function missionStateLabel(state: string): string {
  const key = state?.toUpperCase();
  if (key === 'OFFERED' || key === 'ASSIGNED' || key === 'REASSIGNED') return 'Chờ tiếp nhận';
  if (key === 'IN_PROGRESS' || key === 'ACCEPTED') return 'Đang thực hiện';
  if (key === 'NEEDS_SUPPLEMENT' || key === 'SUPPLEMENT_REQUIRED') return 'Cần bổ sung';
  if (key === 'COMPLETED') return 'Hoàn tất';
  if (key === 'DECLINED') return 'Đã từ chối';
  if (key === 'CANCELLED') return 'Đã hủy';
  return 'Đang cập nhật';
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
  const [listMode, setListMode] = useState<'b6' | 'legacy'>(params.mode === 'b6' ? 'b6' : 'legacy');
  useEffect(() => {
    if (params.mode === 'b6') setListMode('b6');
  }, [params.mode]);

  const b6Scope = useOperatorReadScope('b6-missions');
  const [b6Missions, setB6Missions] = useState<DroneMissionSummaryM15[]>([]);
  const [b6Loading, setB6Loading] = useState(false);
  const [b6Error, setB6Error] = useState<string | null>(null);
  const b6Serial = useRef(0);

  const loadB6Missions = useCallback(async () => {
    const inScope = b6Scope.capture();
    const request = ++b6Serial.current;
    const isCurrent = () => inScope() && request === b6Serial.current;
    if (!isCurrent()) return;
    setB6Loading(true);
    setB6Error(null);
    try {
      const page = await listDroneMissionsM15(null, 50);
      if (!isCurrent()) return;
      const deduped = [
        ...new Map(
          (page.items || []).map((item) => [droneB6MissionKey(item.projectId, item.missionId), item]),
        ).values(),
      ];
      setB6Missions(deduped);
    } catch {
      if (!isCurrent()) return;
      // Tuyệt đối không tự fallback âm thầm sang /me/survey-tasks khi B6 lỗi.
      setB6Missions([]);
      setB6Error('Không tải được danh sách chuyến bay. Vui lòng kiểm tra kết nối và thử lại.');
    } finally {
      if (isCurrent()) setB6Loading(false);
    }
  }, [b6Scope.capture]);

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

  return (
    <ProviderInsetScreens>
      <SafeAreaScreen appearance="operator" scroll header={<AppHeader subtitle="Nhiệm vụ khảo sát" variant="operatorCompact" />}>
        <Text style={[typography.titleLg, { color: colors.neutral, marginBottom: 12 }]}>Nhiệm vụ khảo sát</Text>
        <View style={styles.modeTabs}>
          <AnimatedPressable
            testID="requests-mode-b6"
            accessibilityRole="tab"
            accessibilityLabel="Chuyến bay tuyến dài"
            accessibilityState={{ selected: listMode === 'b6' }}
            onPress={() => setListMode('b6')}
            style={[styles.modeTab, listMode === 'b6' && styles.modeTabActive]}
          >
            <Text style={[styles.modeTabText, listMode === 'b6' && styles.modeTabTextActive]}>Chuyến bay tuyến dài</Text>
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
        </View>
        {listMode === 'b6' ? (
          <View style={styles.b6Container}>
            <View style={styles.b6Toolbar}>
              <Text style={[typography.caption, styles.resultSummary]}>{`${b6Missions.length} chuyến bay`}</Text>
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
            </View>

            {b6Loading && b6Missions.length === 0 ? (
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
            ) : b6Missions.length === 0 ? (
              <EmptyState
                icon="flight-takeoff"
                title="Chưa có chuyến bay"
                message="Hiện tại chưa có chuyến bay tuyến dài nào được giao."
                actionLabel="Tải lại"
                onAction={() => void loadB6Missions()}
              />
            ) : (
              <View style={styles.listContainer}>
                {b6Missions.map((mission, idx) => {
                  const compositeKey = droneB6MissionKey(mission.projectId, mission.missionId);
                  const stateLabel = missionStateLabel(mission.state);
                  const title = mission.routeName?.trim() || 'Tuyến khảo sát';
                  return (
                    <AnimatedPressable
                      key={compositeKey}
                      testID={`b6-mission-${mission.projectId}-${mission.missionId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Chuyến bay ${idx + 1}, ${title}, ${stateLabel}`}
                      onPress={() =>
                        router.push({
                          pathname: '/(drone)/request-detail',
                          params: { projectId: mission.projectId, missionId: mission.missionId, mode: 'b6' },
                        })
                      }
                      style={styles.b6Card}
                    >
                      <View style={styles.b6MetaRow}>
                        <Text style={styles.b6CodeChip}>{`Chuyến #${idx + 1}`}</Text>
                        <Text style={styles.b6StateText}>{stateLabel}</Text>
                      </View>
                      <Text style={[typography.titleMd, { color: colors.neutral }]}>{title}</Text>
                      {mission.projectName?.trim() ? (
                        <Text style={[typography.caption, { color: colors.secondary }]}>Dự án: {mission.projectName}</Text>
                      ) : null}
                      <Text style={[typography.caption, { color: colors.secondary }]}>
                        {`${mission.legs.length} chặng bay`}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>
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
  b6Badge: { ...typography.caption, color: colors.primaryDark, backgroundColor: colors.accentSoft, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, overflow: 'hidden' },
  b6ErrorBox: { ...operatorAppearance.card, padding: 14, gap: 10 },
  b6RetryButton: { alignSelf: 'flex-start', minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 10, backgroundColor: colors.accentSoft },
  b6RetryLabel: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.primaryDark },
  b6Card: { ...operatorAppearance.card, padding: 14, borderRadius: 16, gap: 6 },
  b6MetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  b6CodeChip: { ...typography.caption, fontFamily: 'Roboto-Medium', color: colors.neutral, backgroundColor: colors.shell, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  b6StateText: { ...typography.caption, color: colors.primaryDark, marginLeft: 'auto' },
});
