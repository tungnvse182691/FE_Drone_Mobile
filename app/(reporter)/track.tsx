import { reporterDisplayLabel } from '../../src/api/report-display-code';
import { readPm13Code } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { reporterAppearance, reporterCard } from '../../src/components/reporter/appearance';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import { ReporterReportThumbnail } from '../../src/components/reporter/ReporterReportThumbnail';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ActivityIndicator, FlatList, Modal, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { Card } from '../../src/components/Card';
import { EmptyState } from '../../src/components/EmptyState';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import {
  reporterReportsOptions,
  reportItemsFromPages,
  canShowReportPages,
  getReporterProgressReal,
  type OwnReportDto,
} from '../../src/api/reporterApi';
import { passwordSessionIdentity } from '../../src/api/authApi';
import { isReporterSession } from '../../src/api/uploads';
import { Button } from '../../src/components/reporter/Button';
import { useAuthStore } from '../../src/store/auth';
import { REPORTER_REPORT, REPORTER_REPORT_DETAIL } from '../../src/constants/routes';
import { startNewReporterForm } from '../../src/store/uploads';
import { deriveHomeReportProgress, isReportCompleted, isReportInProgress, reportNeedsSupplement } from '../../src/api/reporterProgress';
import { useReporterListProgress } from '../../src/hooks/useReporterListProgress';

const progressColors = { warning: colors.attention, success: colors.positive, info: colors.informative, secondary: colors.secondary, neutral: colors.secondary };

const LOAD_ERROR = 'Không tải được danh sách phản ánh. Vui lòng thử lại.';
const FILTERS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'supplement', label: 'Cần bổ sung' },
  { id: 'in_progress', label: 'Đang xử lý' },
  { id: 'completed', label: 'Hoàn tất' },
] as const;
type TrackFilter = (typeof FILTERS)[number]['id'];

type ScopedSearch = { scope: string | null; value: string };

function normalizeTrackFilter(raw: unknown): TrackFilter {
  if (raw === 'supplement' || raw === 'in_progress' || raw === 'completed') return raw;
  return 'all';
}

export default function ReporterTrackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: string }>();
  const [activeFilter, setActiveFilter] = useState<TrackFilter>(() => normalizeTrackFilter(params.filter));
  const [searchInput, setSearchInput] = useState<ScopedSearch>({ scope: null, value: '' });
  const latestSearch = useRef<ScopedSearch>(searchInput);
  const [filterOpen, setFilterOpen] = useState(false);
  useEffect(() => {
    setActiveFilter(normalizeTrackFilter(params.filter));
  }, [params.filter]);

  const user = useAuthStore((state) => state.user);
  const token = useAuthStore(state => state.token);
  const status = useAuthStore(state => state.status);
  const scope = passwordSessionIdentity(token);
  const enabled = isReporterSession({ user, token, status }) && !!scope;
  const inCurrentSession = useCallback(() => {
    const current = useAuthStore.getState();
    return !!scope && isReporterSession(current) && passwordSessionIdentity(current.token) === scope;
  }, [scope]);
  const search = searchInput.scope === scope ? searchInput.value : '';
  const [debouncedSearchState, setDebouncedSearchState] = useState<ScopedSearch>({ scope: null, value: '' });
  const debouncedSearch = debouncedSearchState.scope === scope ? debouncedSearchState.value : '';
  const trimmedSearch = search.trim();
  const searchPending = trimmedSearch !== debouncedSearch;
  const setSearch = (value: string) => {
    if (!inCurrentSession()) return;
    latestSearch.current = { scope, value };
    setSearchInput(latestSearch.current);
    if (!value.trim()) setDebouncedSearchState({ scope, value: '' });
  };
  useEffect(() => {
    setSearchInput((prev) => (prev.scope === scope ? prev : { scope, value: '' }));
    setDebouncedSearchState((prev) => (prev.scope === scope ? prev : { scope, value: '' }));
  }, [scope]);
  useEffect(() => {
    if (!enabled || !searchPending || !trimmedSearch) return;
    let sessionChanged = false;
    const unsubscribe = useAuthStore.subscribe(() => {
      if (!inCurrentSession()) sessionChanged = true;
    });
    const timer = setTimeout(() => {
      if (!sessionChanged && inCurrentSession() && latestSearch.current.scope === scope && latestSearch.current.value.trim() === trimmedSearch) {
        setDebouncedSearchState({ scope, value: trimmedSearch });
      }
    }, 300);
    return () => { clearTimeout(timer); unsubscribe(); };
  }, [enabled, inCurrentSession, scope, searchPending, trimmedSearch]);
  const hasActiveSearch = Boolean(trimmedSearch);
  const hasActiveFilter = activeFilter !== 'all';
  const query = useInfiniteQuery({ ...reporterReportsOptions(scope ?? 'guest', debouncedSearch), enabled: enabled && !searchPending });
  const { refetch } = query;
  const reports = useMemo(
    () => (enabled && !searchPending && canShowReportPages(query) ? reportItemsFromPages(query.data?.pages) : []),
    [enabled, searchPending, query.isError, query.isFetchNextPageError, query.error, query.data?.pages],
  );

  const { byId: progressById, pending: progressPending, failed: progressFailed, reload } =
    useReporterListProgress(enabled ? scope : null, reports, getReporterProgressReal);
  const inCurrentQuery = useCallback(() => {
    const currentSearch = latestSearch.current.scope === scope ? latestSearch.current.value.trim() : '';
    return inCurrentSession() && currentSearch === debouncedSearch;
  }, [debouncedSearch, inCurrentSession, scope]);
  const load = useCallback(() => {
    if (!enabled || !inCurrentQuery()) return;
    reload();
    void refetch();
  }, [enabled, inCurrentQuery, reload, refetch]);
  useFocusEffect(load);

  const supplementCount = reports.filter(report => reportNeedsSupplement(progressById[report.id])).length;
  const visibleReports = useMemo(() => {
    return reports.filter(report => {
      if (activeFilter === 'all') return true;
      const m13 = progressById[report.id] ?? null;
      const done = isReportCompleted(report, m13);
      const needsSupplement = reportNeedsSupplement(m13);
      if (activeFilter === 'completed') return done;
      if (activeFilter === 'supplement') return needsSupplement;
      return isReportInProgress(report, m13);
    });
  }, [reports, activeFilter, progressById]);

  const [viewableIds, setViewableIds] = useState<ReadonlySet<string>>(() => new Set());
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: { item: OwnReportDto }[] }) => {
    setViewableIds(new Set(viewableItems.map(({ item }) => item.id)));
  }, []);

  const loading = enabled && query.isFetching && !query.isFetchingNextPage;
  const error = query.isError && enabled && !searchPending ? (canShowReportPages(query) ? 'Không tải thêm được. Đang hiển thị phản ánh đã tải; thử tải thêm hoặc làm mới.' : LOAD_ERROR) : null;
  const progressNotice = progressPending ? 'Đang đọc cập nhật phản ánh…'
    : progressFailed ? 'Chưa đọc được cập nhật của một số phản ánh. Hãy làm mới để thử lại.'
    : null;

  const renderReport = ({ item: report }: { item: OwnReportDto }) => {
    const reportCode = readPm13Code(report.reportCode);
    const m13 = progressById[report.id];
    const progress = deriveHomeReportProgress(report, m13);
    return (
      <AnimatedPressable
        style={styles.reportTouch}
        android_ripple={{ color: reporterAppearance.pressed, foreground: true }}
        onPress={() => {
          if (inCurrentQuery()) router.push({ pathname: REPORTER_REPORT_DETAIL, params: { reportId: report.id } });
        }}
        accessibilityRole="button"
        accessibilityLabel={`Xem chi tiết phản ánh gửi lúc ${formatDate(report.createdAt)}`}
      >
        <Card style={styles.reportCard}>
          <View style={styles.thumbnail}>
            <ReporterReportThumbnail report={report} scope={enabled ? scope : null}
              visible={viewableIds.has(report.id)} imageStyle={styles.thumbnailImage}
              fallback={<MaterialIcons name={report.evidence.length ? 'photo-library' : 'image-not-supported'} size={23}
                color={colors.secondary} accessible={false} />} />
          </View>
          <View style={styles.reportCopy}>
            {reportCode
              ? <DisplayCodeText value={reportCode} label={reportCode} style={[typography.caption, styles.reportCode]} />
              : <Text style={[typography.caption, styles.reportCode]}>{reporterDisplayLabel()}</Text>}
            <Text style={[typography.labelLg, styles.description]} numberOfLines={2}>
              {report.description || 'Chưa có mô tả'}
            </Text>
            <View testID="repair-progress" style={styles.progressRow}>
              <MaterialIcons name={progress.tone === 'success' ? 'check-circle' : progress.tone === 'warning' ? 'warning-amber' : 'info-outline'} size={14} color={progressColors[progress.tone]} />
              <Text style={[typography.caption, { color: progressColors[progress.tone], flexShrink: 1 }]}>{progress.label}</Text>
            </View>
            {progress.needsSupplement ? (
              <Text style={[typography.caption, { color: colors.attention }]}>Cần bổ sung thông tin</Text>
            ) : null}
            <Text style={[typography.caption, styles.metaText]}>
              {formatDate(report.createdAt)} · {report.evidence.length} ảnh hiện trường
              {report.supplements.length ? ` · ${report.supplements.length} bổ sung` : ''}
            </Text>
          </View>
          <MaterialIcons name="chevron-right" size={18} color={colors.secondary} />
        </Card>
      </AnimatedPressable>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ReporterHeader title="Phản ánh của tôi" subtitle="" />
      <FlatList
        data={visibleReports}
        keyExtractor={report => report.id}
        renderItem={renderReport}
        onViewableItemsChanged={onViewableItemsChanged}
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={(
          <View style={styles.listHeader}>
            {enabled && supplementCount > 0 ? (
              <Pressable accessibilityRole="button" testID="reporter-supplement-inbox"
                onPress={() => { setSearch(''); setActiveFilter('supplement'); }} style={styles.inbox}>
                <View style={styles.inboxIcon}>
                  <MaterialIcons name="assignment-late" size={22} color={colors.primary} />
                </View>
                <View style={styles.inboxCopy}>
                  <Text style={[typography.labelLg, styles.description]}>Cần bổ sung thông tin</Text>
                  <Text style={[typography.caption, styles.metaText]}>{supplementCount} phản ánh đang chờ bạn bổ sung</Text>
                </View>
                <MaterialIcons name="chevron-right" size={20} color={colors.primary} />
              </Pressable>
            ) : null}

            {enabled ? <View style={styles.searchRow}>
              <View style={styles.searchBox}>
                <MaterialIcons name="search" size={21} color={colors.secondary} />
                <TextInput accessibilityLabel="Nhập đúng mã phản ánh hoặc UUID" placeholder="Nhập mã phản ánh hoặc UUID"
                  value={search} onChangeText={setSearch} returnKeyType="search" autoCorrect={false} autoCapitalize="none" maxLength={80}
                  placeholderTextColor={colors.muted} style={[typography.bodyMd, styles.searchInput]} />
                {search ? <Pressable accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm" onPress={() => setSearch('')}
                  style={styles.clearSearch}><MaterialIcons name="close" size={19} color={colors.secondary} /></Pressable> : null}
              </View>
              <Pressable testID="refresh-reports" accessibilityRole="button" accessibilityLabel="Làm mới phản ánh"
                accessibilityState={{ disabled: loading || searchPending, busy: loading || searchPending }} disabled={loading || searchPending}
                onPress={load} style={styles.utilityButton}>
                {loading ? <ActivityIndicator size="small" color={colors.primary} /> : <MaterialIcons name="refresh" size={22} color={colors.neutral} />}
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Bộ lọc"
                accessibilityState={{ expanded: filterOpen }} onPress={() => setFilterOpen(true)} style={styles.utilityButton}>
                <MaterialIcons name="tune" size={22} color={colors.neutral} />
              </Pressable>
            </View> : null}

            {error ? (
              <View style={styles.errorRow}>
                <MaterialIcons name="error-outline" size={16} color={colors.negative} />
                <Text style={[typography.caption, styles.error]}>{error}</Text>
              </View>
            ) : null}

            {enabled && (query.isPending || searchPending) ? <View style={styles.loadingRow} accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={colors.brandGold} />
              <Text style={[typography.bodyMd, styles.metaText]}>{searchPending ? 'Đang tìm phản ánh…' : 'Đang tải phản ánh…'}</Text>
            </View> : null}
            {!enabled ? <Text>Vui lòng đăng nhập để xem phản ánh của bạn.</Text> : null}
            {enabled && !searchPending && !query.isPending && !error && !hasActiveSearch && !hasActiveFilter && reports.length === 0 && !query.hasNextPage ? (
              <EmptyState
                icon="inbox"
                title="Chưa có phản ánh nào"
                message="Bạn chưa gửi phản ánh nào bằng email này."
                actionLabel="Gửi phản ánh mới"
                onAction={() => { startNewReporterForm(); router.push(REPORTER_REPORT); }}
              />
            ) : null}

            {enabled && (reports.length > 0 || hasActiveFilter || hasActiveSearch) ? (
              <View style={styles.filterRow} testID="reporter-track-filters" accessibilityRole="tablist" accessibilityLabel="Lọc theo trạng thái">
                {FILTERS.map((f) => {
                  const selected = activeFilter === f.id;
                  return (
                    <Pressable
                      key={f.id}
                      testID={`reporter-track-filter-${f.id}`}
                      accessibilityRole="tab"
                      accessibilityState={{ selected }}
                      aria-selected={selected}
                      onPress={() => setActiveFilter(f.id)}
                      style={[styles.filterChip, selected && styles.filterChipActive]}
                    >
                      <Text style={[typography.caption, selected ? styles.filterChipTextActive : styles.filterChipText]}>
                        {f.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {enabled && progressNotice ? <Text accessibilityLiveRegion="polite" style={[typography.caption, styles.metaText]}>
              {progressNotice}
            </Text> : null}
            {enabled && !searchPending && !query.isPending && !error && !progressNotice && (hasActiveSearch || hasActiveFilter) && visibleReports.length === 0 ? (
              hasActiveSearch && !hasActiveFilter ? (
                <EmptyState
                  icon="search"
                  title="Không tìm thấy phản ánh phù hợp"
                  message={query.hasNextPage ? 'Chưa có phản ánh phù hợp trong các trang đã tải.' : 'Kiểm tra mã phản ánh hoặc UUID đã nhập.'}
                  actionLabel="Xóa tìm kiếm"
                  onAction={() => setSearch('')}
                />
              ) : hasActiveSearch && hasActiveFilter ? (
                <EmptyState
                  icon="search"
                  title="Không tìm thấy phản ánh phù hợp"
                  message={query.hasNextPage ? 'Chưa có phản ánh phù hợp trong các trang đã tải.' : 'Kiểm tra mã, UUID hoặc đổi bộ lọc.'}
                  actionLabel="Xem tất cả phản ánh"
                  onAction={() => { setSearch(''); setActiveFilter('all'); }}
                />
              ) : (
                <EmptyState
                  icon="filter-list"
                  title="Không có phản ánh phù hợp"
                  message={query.hasNextPage ? 'Chưa có phản ánh phù hợp trong các trang đã tải.' : 'Không có phản ánh nào thuộc bộ lọc đã chọn.'}
                  actionLabel="Xem tất cả phản ánh"
                  onAction={() => setActiveFilter('all')}
                />
              )
            ) : null}

          </View>
        )}
        ListFooterComponent={enabled && !searchPending && canShowReportPages(query) && query.hasNextPage ? (
          <View style={styles.footer}>
            <Button variant="secondary" title="Tải thêm phản ánh" loading={query.isFetchingNextPage}
              disabled={query.isFetching} onPress={() => { if (inCurrentQuery()) void query.fetchNextPage(); }} />
          </View>
        ) : undefined}
        ItemSeparatorComponent={ReportSeparator}
      />
      {filterOpen ? (
        <Modal transparent animationType="fade" onRequestClose={() => setFilterOpen(false)}>
          <View style={styles.modalBackdrop}>
            <Pressable accessible={false} onPress={() => setFilterOpen(false)} style={StyleSheet.absoluteFill} />
            <SafeAreaView edges={['bottom']} style={styles.sheet} accessibilityViewIsModal>
              <View style={styles.sheetHeader}>
                <Text accessibilityRole="header" style={[typography.titleMd, styles.description]}>Lọc phản ánh</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Đóng bộ lọc" style={styles.utilityButton}
                  onPress={() => setFilterOpen(false)}>
                  <MaterialIcons name="close" size={22} color={colors.secondary} />
                </Pressable>
              </View>
              {FILTERS.map(filter => (
                <Pressable key={filter.id} accessibilityRole="radio" accessibilityState={{ checked: activeFilter === filter.id }}
                  onPress={() => { setActiveFilter(filter.id); setFilterOpen(false); }} style={styles.sheetRow}>
                  <MaterialIcons name={activeFilter === filter.id ? 'radio-button-checked' : 'radio-button-unchecked'} size={20}
                    color={activeFilter === filter.id ? colors.primary : colors.secondary} />
                  <Text style={[typography.bodyMd, styles.description]}>{filter.label}</Text>
                </Pressable>
              ))}
            </SafeAreaView>
          </View>
        </Modal>
      ) : null}
    </SafeAreaView>
  );
}

function ReportSeparator() {
  return <View style={styles.reportSeparator} />;
}

function formatDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 16, paddingBottom: 24 },
  listHeader: { gap: 10, marginBottom: 10 },
  reportSeparator: { height: 8 },
  footer: { marginTop: 10 },
  inbox: { ...reporterCard, borderColor: colors.accentBorder, backgroundColor: colors.accentSubtle, minHeight: 68, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  inboxIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  inboxCopy: { flex: 1, gap: 2 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  searchBox: { flex: 1, minHeight: 48, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 15, backgroundColor: colors.surface },
  searchInput: { flex: 1, minWidth: 0, minHeight: 46, paddingVertical: 8, paddingRight: 6, color: colors.neutral },
  utilityButton: { width: 48, minHeight: 48, borderRadius: 15, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  clearSearch: { minHeight: 48, width: 48, alignItems: 'center', justifyContent: 'center' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  error: { color: colors.negative, flex: 1 },
  reportTouch: { borderRadius: radius.xl, overflow: 'hidden' },
  reportCard: { ...reporterCard, alignItems: 'center', flexDirection: 'row', gap: 10, padding: 9 },
  thumbnail: { width: 68, height: 74, overflow: 'hidden', borderRadius: 13, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  thumbnailImage: { width: '100%', height: '100%' },
  reportCopy: { flex: 1, minWidth: 0, gap: 2 },
  reportCode: { color: colors.accentText },
  progressRow: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  description: { color: colors.neutral, flexShrink: 1 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, padding: 3, ...reporterCard },
  filterChip: { flexGrow: 1, flexBasis: 65, minHeight: 48, paddingHorizontal: 2, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  filterChipActive: { backgroundColor: colors.accentSoft },
  filterChipText: { color: colors.onSurface, textAlign: 'center' },
  filterChipTextActive: { color: colors.primary, textAlign: 'center', fontFamily: 'Roboto-Bold' },
  metaText: { color: colors.secondary },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: { padding: 16, paddingBottom: 28, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: colors.surface },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 },
  sheetRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
});
