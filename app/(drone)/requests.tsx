import { useOperatorTaskPages } from '../../src/hooks/useOperatorTaskPages';
import { Button } from '../../src/components/Button';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { ProviderInsetScreens, SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { OperatorTaskRow, OperatorTaskSkeleton } from '../../src/components/drone/OperatorTaskRow';
import { GroupedObjectList } from '../../src/components/ObjectRow';
import { EmptyState } from '../../src/components/EmptyState';
import { radius, spacing } from '../../src/design-tokens';
import { operatorTaskDisplayCode } from '../../src/api/operator-task-view';
import { useOperatorStyles, type OperatorPalette } from '../../src/components/drone/appearance';

type TabKey = 'pending' | 'ongoing' | 'submitted' | 'supplement' | 'completed' | 'other';

const FILTER_ICON: Record<TabKey | 'all', { name: React.ComponentProps<typeof MaterialIcons>['name']; color: keyof OperatorPalette['colors'] }> = {
  all: { name: 'filter-list', color: 'secondary' },
  pending: { name: 'schedule', color: 'warning' },
  ongoing: { name: 'flight-takeoff', color: 'brandGold' },
  submitted: { name: 'task-alt', color: 'success' },
  supplement: { name: 'error-outline', color: 'warning' },
  completed: { name: 'check-circle', color: 'success' },
  other: { name: 'help-outline', color: 'secondary' },
};

const STATUS_GROUP = { all: undefined, pending: 'WAITING', ongoing: 'IN_PROGRESS', submitted: 'SUBMITTED', supplement: 'SUPPLEMENT_REQUIRED', completed: 'COMPLETED', other: 'OTHER' } as const;

export default function DroneRequestsScreen() {
  const { colors, typography, appearance: operatorAppearance, styles } = useOperatorStyles(createStyles);
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey | 'all'>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [search, setSearch] = useState(''), [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => { const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350); return () => clearTimeout(timer); }, [search]);
  const pages = useOperatorTaskPages({ statusGroup: STATUS_GROUP[activeTab], search: debouncedSearch });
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
  const peerIds = tasks.map(task => task.id);
  const options = [{ key: 'all' as const, label: 'Tất cả trạng thái' }, ...filters];

  return (
    <ProviderInsetScreens>
    <SafeAreaScreen appearance="operator" scroll header={<AppHeader subtitle="Nhiệm vụ khảo sát" variant="operatorCompact" />}>
      <View style={styles.controls}>
      <View style={styles.search}>
        <MaterialIcons name="search" size={20} color={colors.muted} accessible={false} />
        <TextInput value={search} onChangeText={setSearch} maxLength={100} autoCapitalize="none"
          accessibilityLabel="Tìm tên dự án hoặc ID nhiệm vụ" placeholder="Tên dự án hoặc ID nhiệm vụ" placeholderTextColor={colors.secondary}
          style={styles.searchInput} />
      </View>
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
      {filterOpen ? <Modal visible transparent animationType="none" onRequestClose={() => setFilterOpen(false)}>
        <View style={styles.filterScrim}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Đóng bộ lọc" onPress={() => setFilterOpen(false)} />
          <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.filterSheet} accessibilityViewIsModal>
            <Text accessibilityRole="header" style={styles.filterTitle}>Trạng thái nhiệm vụ</Text>
            <ScrollView keyboardShouldPersistTaps="handled" accessibilityRole="radiogroup">
        {options.map(option => <AnimatedPressable key={option.key} pressedScale={0.995} android_ripple={{ color: operatorAppearance.pressed }} accessibilityRole="radio"
          accessibilityLabel={option.label}
          accessibilityState={{ checked: selectedKey === option.key }}
          style={[styles.filterOption, selectedKey === option.key && styles.filterOptionSelected]}
          onPress={() => { setActiveTab(option.key); setFilterOpen(false); }}>
          <MaterialIcons name={FILTER_ICON[option.key].name} size={20} color={colors[FILTER_ICON[option.key].color]} />
          <Text style={[styles.optionLabel, selectedKey === option.key && styles.optionLabelSelected]}>{option.label}</Text>
          <MaterialIcons name={selectedKey === option.key ? 'radio-button-checked' : 'radio-button-unchecked'}
            size={20} color={selectedKey === option.key ? colors.primary : colors.secondary} />
        </AnimatedPressable>)}
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal> : null}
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
      ) : tasks.length === 0 ? (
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
        <GroupedObjectList>
          {tasks.map((item, index) => <OperatorTaskRow key={item.id} task={item} peerIds={peerIds} divider={index > 0}
            onPress={() => router.push({ pathname: '/(drone)/request-detail', params: { taskId: item.id, code: operatorTaskDisplayCode(item.id) } })} />)}
        </GroupedObjectList>
      )}
      {search.trim() === debouncedSearch && pages.nextCursor ? <Button appearance="warm" style={styles.loadMore} icon={<MaterialIcons name="expand-more" size={20} color={colors.secondary} />} title={error ? 'Thử lại tải thêm' : 'Tải thêm nhiệm vụ'} variant="secondary" disabled={loading} loading={loading} onPress={() => void pages.loadMore()} /> : !loading && !error ? <Text style={[typography.caption, styles.endOfList]}>Đã tải hết danh sách nhiệm vụ.</Text> : null}
    </SafeAreaScreen>
    </ProviderInsetScreens>
  );
}

const createStyles = ({ colors, typography, appearance: operatorAppearance }: OperatorPalette) => StyleSheet.create({
  controls: { gap: spacing.sm, marginBottom: spacing.md },
  search: { minHeight: 49, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  searchInput: { ...typography.bodyLg, flex: 1, minWidth: 0, paddingVertical: spacing.sm, color: colors.onSurface },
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
  filterScrim: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  filterSheet: {
    maxHeight: '80%',
    borderWidth: 1,
    borderColor: colors.border,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  filterTitle: { ...typography.titleMd, paddingHorizontal: spacing.md, paddingVertical: spacing.md },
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
  resultSummary: { color: colors.secondary, lineHeight: 18 },
  loadMore: { alignSelf: 'center', maxWidth: '100%', borderRadius: radius.lg, borderColor: operatorAppearance.border, marginVertical: spacing.md },
  endOfList: { color: colors.secondary, textAlign: 'center', paddingBottom: spacing.md },
  errorCard: { ...operatorAppearance.card, padding: 12, marginBottom: 12 },
  errorText: { ...typography.bodyMd, color: colors.secondary },
});
