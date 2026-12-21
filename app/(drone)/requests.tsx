import { useOperatorTaskPages } from '../../src/hooks/useOperatorTaskPages';
import { Button } from '../../src/components/Button';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { ProviderInsetScreens, SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { OperatorTaskRow, OperatorTaskSkeleton } from '../../src/components/drone/OperatorTaskRow';
import { EmptyState } from '../../src/components/EmptyState';
import { warmColors as colors, reporterTerrain, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { operatorTaskDisplayCode } from '../../src/api/operator-task-view';
import { operatorAppearance } from '../../src/components/drone/appearance';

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

const sortOptions = ['Mặc định', 'Hạn gần nhất', 'Hạn xa nhất'] as const;

export default function DroneRequestsScreen() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey | 'all'>('all');
  const [menu, setMenu] = useState<'filter' | 'sort' | null>(null);
  const [order, setOrder] = useState(0);
  const [search, setSearch] = useState(''), [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => { const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350); return () => clearTimeout(timer); }, [search]);
  const pages = useOperatorTaskPages({ statusGroup: STATUS_GROUP[activeTab], search: debouncedSearch });
  const typing = search.trim() !== debouncedSearch;
  const error = typing ? null : pages.error;
  const loading = typing || !pages.ready || pages.loading;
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
  const filteredRequests = useMemo(() => {
    if (!order) return tasks;
    return [...tasks].sort((a, b) => {
      const left = Date.parse(a.dueAt ?? ''), right = Date.parse(b.dueAt ?? '');
      if (!Number.isFinite(left)) return Number.isFinite(right) ? 1 : 0;
      if (!Number.isFinite(right)) return -1;
      return order === 1 ? left - right : right - left;
    });
  }, [tasks, order]);
  const peerIds = tasks.map(task => task.id);
  const quickKeys: (TabKey | 'all')[] = ['all', 'supplement', activeTab === 'all' || activeTab === 'supplement' ? 'pending' : activeTab];
  const options = [{ key: 'all' as const, label: 'Tất cả trạng thái' }, ...filters];

  return (
    <ProviderInsetScreens>
    <SafeAreaScreen appearance="operator" scroll header={
      <AppHeader subtitle="Nhiệm vụ khảo sát" variant="operatorCompact" showProfile={false}>
        <AnimatedPressable accessibilityRole="button" accessibilityLabel="Làm mới nhiệm vụ"
          disabled={loading} accessibilityState={{ disabled: loading, busy: loading }}
          style={styles.iconButton} onPress={() => void fetchTasks()}>
          {loading ? <ActivityIndicator size="small" color={reporterTerrain.onHeader} accessibilityLabel="Đang tải nhiệm vụ" />
            : <MaterialIcons name="refresh" size={23} color={reporterTerrain.onHeader} />}
        </AnimatedPressable>
        <AnimatedPressable accessibilityRole="button" accessibilityLabel="Nhật ký lệnh"
          style={styles.iconButton} onPress={() => router.push('/(drone)/log')}>
          <MaterialIcons name="history" size={24} color={reporterTerrain.onHeader} />
        </AnimatedPressable>
      </AppHeader>
    }>
      <View style={styles.toolbar}>
        <View style={styles.search}>
          <MaterialIcons name="search" size={21} color={colors.secondary} />
          <TextInput value={search} onChangeText={setSearch} maxLength={100} autoCapitalize="none" autoCorrect={false}
            multiline={false} numberOfLines={1} returnKeyType="search" accessibilityLabel="Tìm tên dự án hoặc ID nhiệm vụ"
            placeholder="Tìm dự án hoặc mã nhiệm vụ" placeholderTextColor={colors.secondary} style={styles.input} />
          {search ? <Pressable accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm" style={styles.iconButton} onPress={() => setSearch('')}>
            <MaterialIcons name="close" size={20} color={colors.secondary} />
          </Pressable> : null}
        </View>
        <AnimatedPressable accessibilityRole="button" accessibilityLabel={`Lọc trạng thái: ${selectedLabel}`}
          accessibilityState={{ expanded: menu === 'filter' }} onPress={() => setMenu('filter')} style={styles.filterToggle}>
          <MaterialIcons name="tune" size={22} color={colors.primary} />
        </AnimatedPressable>
      </View>
      <View style={styles.quickRow}>
        {quickKeys.map(key => {
          const label = key === 'all' ? 'Tất cả' : filters.find(item => item.key === key)?.label;
          const selected = activeTab === key;
          const count = typing || error ? undefined : selected ? (loading || pages.nextCursor ? undefined : tasks.length)
            : key === 'all' || key === 'supplement' || key === 'pending' ? pages.totals?.[key] : undefined;
          return <AnimatedPressable key={key} accessibilityRole="button" accessibilityLabel={`Lọc nhanh ${label}${count == null ? '' : `, ${count}`}`}
            accessibilityState={{ selected }} style={styles.quickTouch} onPress={() => setActiveTab(key)}>
            <View style={[styles.pill, selected && styles.selected]}>
              <Text style={[styles.pillText, selected && styles.selectedText]}>{label}{count == null ? '' : `  ${count}`}</Text>
            </View>
          </AnimatedPressable>;
        })}
      </View>
      <View style={styles.summary}>
        <Text style={styles.resultSummary}>{loading && !tasks.length ? 'Đang tải…' : error && !tasks.length ? '' : `${tasks.length} nhiệm vụ${pages.nextCursor ? ' đã tải trong bộ lọc này' : ''}`}</Text>
        <AnimatedPressable accessibilityRole="button" accessibilityLabel={`Sắp xếp: ${sortOptions[order]}`} style={styles.sort} onPress={() => setMenu('sort')}>
          <MaterialIcons name="sort" size={18} color={colors.secondary} />
          <Text style={styles.sortLabel}>{sortOptions[order]}</Text>
          <MaterialIcons name="expand-more" size={18} color={colors.secondary} />
        </AnimatedPressable>
      </View>
      {menu && <Modal transparent visible animationType="fade" onRequestClose={() => setMenu(null)}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Đóng lựa chọn" onPress={() => setMenu(null)} />
          <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.sheet}>
            <View style={styles.toolbar}>
              <Text accessibilityRole="header" style={styles.sheetTitle}>{menu === 'filter' ? 'Lọc trạng thái' : 'Sắp xếp nhiệm vụ'}</Text>
              <Pressable accessibilityLabel="Đóng" accessibilityRole="button" style={styles.iconButton} onPress={() => setMenu(null)}>
                <MaterialIcons name="close" size={22} color={colors.neutral} />
              </Pressable>
            </View>
            {menu === 'sort' && pages.nextCursor ? <Text style={styles.sortLabel}>Áp dụng cho các nhiệm vụ đã tải.</Text> : null}
            <ScrollView accessibilityRole="radiogroup">
              {menu === 'filter' ? options.map(option => <AnimatedPressable key={option.key} accessibilityRole="radio"
                accessibilityLabel={option.label} accessibilityState={{ checked: selectedKey === option.key }}
                style={[styles.filterOption, selectedKey === option.key && styles.filterOptionSelected]}
                onPress={() => { setActiveTab(option.key); setMenu(null); }}>
                <MaterialIcons name={FILTER_ICON[option.key].name} size={20} color={FILTER_ICON[option.key].color} />
                <Text style={styles.optionLabel}>{option.label}</Text>
                {selectedKey === option.key && <MaterialIcons name="check" size={20} color={colors.primary} />}
              </AnimatedPressable>) : sortOptions.map((label, index) => <AnimatedPressable key={label} accessibilityRole="radio"
                accessibilityLabel={label} accessibilityState={{ checked: order === index }}
                style={[styles.filterOption, order === index && styles.filterOptionSelected]} onPress={() => { setOrder(index); setMenu(null); }}>
                <Text style={styles.optionLabel}>{label}</Text>
                {order === index && <MaterialIcons name="check" size={20} color={colors.primary} />}
              </AnimatedPressable>)}
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>}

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
          {filteredRequests.map(item => <OperatorTaskRow key={item.id} task={item} peerIds={peerIds}
            onPress={() => router.push({ pathname: '/(drone)/request-detail', params: { taskId: item.id, code: operatorTaskDisplayCode(item.id) } })} />)}
        </View>
      )}
      {search.trim() === debouncedSearch && pages.nextCursor ? <Button appearance="warm" style={styles.loadMore} icon={<MaterialIcons name="expand-more" size={20} color={colors.secondary} />} title={error ? 'Thử lại tải thêm' : 'Tải thêm nhiệm vụ'} variant="secondary" disabled={loading} loading={loading} onPress={() => void pages.loadMore()} /> : !loading && !error ? <Text style={[typography.caption, styles.endOfList]}>Đã tải hết danh sách nhiệm vụ.</Text> : null}
    </SafeAreaScreen>
    </ProviderInsetScreens>
  );
}

const styles = StyleSheet.create({
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  search: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14 },
  input: { ...typography.bodyMd, fontSize: 14, color: colors.neutral, minWidth: 0, flex: 1, paddingVertical: 0, minHeight: 46 },
  iconButton: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  filterToggle: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.border },
  quickRow: { flexDirection: 'row', gap: 7, marginTop: 5 },
  quickTouch: { flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 48, justifyContent: 'center', paddingVertical: 5 },
  pill: { flex: 1, minHeight: 36, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 24, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, justifyContent: 'center' },
  selected: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { ...typography.caption, fontSize: 13, lineHeight: 18, fontFamily: 'Roboto-Medium', color: colors.secondary, textAlign: 'center' },
  selectedText: { color: reporterTerrain.onHeader },
  summary: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 6 },
  resultSummary: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.neutral, flexGrow: 1, flexBasis: 112, paddingVertical: 6 },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48 },
  sortLabel: { ...typography.caption, fontSize: 13, color: colors.secondary },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(35,22,15,0.44)' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingVertical: 10, maxHeight: '85%' },
  sheetTitle: { ...typography.titleMd, color: colors.neutral, flex: 1 },
  filterOption: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  filterOptionSelected: { backgroundColor: colors.accentSoft, borderRadius: 12 },
  optionLabel: { ...typography.bodyMd, color: colors.neutral, flex: 1 },
  loadMore: { alignSelf: 'center', maxWidth: '100%', borderRadius: radius.full, borderColor: operatorAppearance.border, backgroundColor: operatorAppearance.pressed, marginBottom: spacing.md },
  endOfList: { color: colors.secondary, textAlign: 'center', paddingBottom: spacing.md },
  errorCard: { ...operatorAppearance.card, padding: 12, marginBottom: 12 },
  errorText: { ...typography.bodyMd, color: colors.secondary },
  listContainer: { gap: 12, paddingBottom: 24 },
});
