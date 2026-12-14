import { reporterReportCode } from '../../src/api/report-display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { reporterAppearance, reporterCard } from '../../src/components/reporter/appearance';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { Card } from '../../src/components/Card';
import { EmptyState } from '../../src/components/EmptyState';
import { warmColors as colors, reporterTerrain, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import {
  reporterReportsOptions,
  reportItemsFromPages,
  canShowReportPages,
  getReporterProgressReal,
  type ReporterProgressResponseDto,
} from '../../src/api/reporterApi';
import { passwordSessionIdentity } from '../../src/api/authApi';
import { isReporterSession } from '../../src/api/uploads';
import { Button } from '../../src/components/reporter/Button';
import { useAuthStore } from '../../src/store/auth';
import { REPORTER_REPORT, REPORTER_REPORT_DETAIL } from '../../src/constants/routes';
import { startNewReporterForm } from '../../src/store/uploads';
import { isReportCompleted, publishedRepairProgress, reportNeedsSupplement } from '../../src/api/reporterProgress';

const LOAD_ERROR = 'Không tải được danh sách phản ánh. Vui lòng thử lại.';
type TrackFilter = 'all' | 'supplement' | 'in_progress' | 'completed';

function normalizeTrackFilter(raw: unknown): TrackFilter {
  if (raw === 'supplement' || raw === 'in_progress' || raw === 'completed') return raw;
  return 'all';
}

export default function ReporterTrackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: string }>();
  const [activeFilter, setActiveFilter] = useState<TrackFilter>(() => normalizeTrackFilter(params.filter));
  useEffect(() => {
    setActiveFilter(normalizeTrackFilter(params.filter));
  }, [params.filter]);

  const user = useAuthStore((state) => state.user);
  const token = useAuthStore(state => state.token);
  const status = useAuthStore(state => state.status);
  const scope = passwordSessionIdentity(token);
  const enabled = isReporterSession({ user, token, status }) && !!scope;
  const query = useInfiniteQuery({ ...reporterReportsOptions(scope ?? 'guest'), enabled });
  const { refetch } = query;
  useFocusEffect(useCallback(() => { if (enabled) void refetch(); }, [enabled, refetch]));
  const reports = useMemo(
    () => (enabled && canShowReportPages(query) ? reportItemsFromPages(query.data?.pages) : []),
    [enabled, query.isError, query.isFetchNextPageError, query.error, query.data?.pages],
  );

  const reportIdsKey = useMemo(() => reports.map((r) => r.id).join(','), [reports]);
  const [progressState, setProgressState] = useState<{ scope: string; byId: Record<string, ReporterProgressResponseDto> }>({ scope: '', byId: {} });
  useEffect(() => {
    if (!enabled || !scope || reports.length === 0 || activeFilter === 'all' || typeof getReporterProgressReal !== 'function') {
      return;
    }
    const controller = new AbortController();
    let active = true;
    void Promise.allSettled(
      reports.slice(0, 20).map(async (r) => ({ id: r.id, data: await getReporterProgressReal(r.id, controller.signal) })),
    ).then((results) => {
      if (!active || controller.signal.aborted) return;
      const next: Record<string, ReporterProgressResponseDto> = {};
      for (const res of results) {
        if (res.status === 'fulfilled' && res.value.data) next[res.value.id] = res.value.data;
      }
      setProgressState({ scope, byId: next });
    });
    return () => { active = false; controller.abort(); };
  }, [enabled, scope, reportIdsKey, activeFilter]);

  const progressById = progressState.scope === scope ? progressState.byId : {};
  const visibleReports = useMemo(() => {
    if (activeFilter === 'all') return reports;
    return reports.filter((r) => {
      const m13 = progressById[r.id] ?? null;
      const done = isReportCompleted(r, m13);
      const supp = !done && reportNeedsSupplement(m13);
      if (activeFilter === 'completed') return done;
      if (activeFilter === 'supplement') return supp;
      return !done && !supp;
    });
  }, [reports, activeFilter, progressById]);

  const loading = enabled && query.isFetching && !query.isFetchingNextPage;
  const error = query.isError && enabled ? (canShowReportPages(query) ? 'Không tải thêm được. Đang hiển thị phản ánh đã tải; thử tải thêm hoặc làm mới.' : LOAD_ERROR) : null;
  const load = () => { if (enabled) void query.refetch(); };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ReporterHeader title="Phản ánh của tôi" rightAction={
        <Pressable testID="refresh-reports" accessibilityRole="button" accessibilityLabel="Làm mới phản ánh"
          accessibilityState={{ disabled: !enabled || loading, busy: loading }} disabled={!enabled || loading}
          onPress={load} style={styles.refreshButton}>
          {loading ? <ActivityIndicator size="small" color={reporterTerrain.onHeader} /> : <MaterialIcons name="refresh" size={24} color={reporterTerrain.onHeader} />}
        </Pressable>
      } />
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        showsVerticalScrollIndicator={false}
      >
        {error ? (
          <View style={styles.errorRow}>
            <MaterialIcons name="error-outline" size={16} color={colors.error} />
            <Text style={[typography.caption, styles.error]}>{error}</Text>
          </View>
        ) : null}

        {enabled && query.isPending ? <View style={styles.loadingRow} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={colors.brandGold} />
          <Text style={[typography.bodyMd, styles.metaText]}>Đang tải phản ánh…</Text>
        </View> : null}
        {!enabled ? <Text>Vui lòng đăng nhập để xem phản ánh của bạn.</Text> : null}
        {enabled && !query.isPending && !error && reports.length === 0 ? (
          <EmptyState
            icon="inbox"
            title="Chưa có phản ánh nào"
            message="Bạn chưa gửi phản ánh nào bằng email này."
            actionLabel="Gửi phản ánh mới"
            onAction={() => { startNewReporterForm(); router.push(REPORTER_REPORT); }}
          />
        ) : null}

        {enabled && reports.length > 0 ? (
          <View style={styles.filterRow} testID="reporter-track-filters">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'supplement', label: 'Cần bổ sung' },
                { id: 'in_progress', label: 'Đang xử lý' },
                { id: 'completed', label: 'Hoàn tất' },
              ] as const
            ).map((f) => {
              const selected = activeFilter === f.id;
              return (
                <Pressable
                  key={f.id}
                  testID={`reporter-track-filter-${f.id}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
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

        {enabled && !query.isPending && !error && reports.length > 0 && visibleReports.length === 0 ? (
          <EmptyState
            icon="filter-list"
            title="Không có phản ánh phù hợp"
            message="Không có phản ánh nào thuộc bộ lọc đang chọn."
            actionLabel="Xem tất cả phản ánh"
            onAction={() => setActiveFilter('all')}
          />
        ) : null}

        <View style={styles.list}>
          {visibleReports.map((report) => {
            const progress = publishedRepairProgress(report.repairProgress);
            return (
            <AnimatedPressable
              key={report.id}
              style={styles.reportTouch}
              android_ripple={{ color: reporterAppearance.pressed, foreground: true }}
              onPress={() =>
                router.push({ pathname: REPORTER_REPORT_DETAIL, params: { reportId: report.id } })
              }
              accessibilityRole="button"
              accessibilityLabel={`Xem chi tiết phản ánh gửi lúc ${formatDate(report.createdAt)}`}
            >
              <Card style={styles.reportCard}>
                <DisplayCodeText value={report.id} label={reporterReportCode(report.id, reports.map(item => item.id))} style={typography.caption} />
                <View style={styles.reportHeader}>
                  <Text style={[typography.titleMd, styles.description]} numberOfLines={2}>
                    {report.description || 'Chưa có mô tả'}
                  </Text>
                  <MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
                </View>
                <View style={styles.routingChip}>
                  <Text style={[typography.caption, styles.metaText]}>
                    {report.routingStatus === 'UNASSIGNED' ? 'Chưa phân tuyến' : report.routingStatus === 'ASSIGNED' ? 'Đã phân tuyến' : 'Chưa có thông tin phân tuyến'}
                  </Text>
                </View>
                {progress ? <View testID="repair-progress" style={[styles.progressChip, { borderColor: colors[progress.tone] }]}>
                  <MaterialIcons name={progress.tone === 'success' ? 'check-circle' : 'construction'} size={16} color={colors[progress.tone]} />
                  <Text style={[typography.caption, { color: colors[progress.tone], flexShrink: 1 }]}>{progress.label}</Text>
                </View> : null}
                <View style={styles.metaRow}>
                  <Text style={[typography.caption, styles.reportDate]}>{formatDate(report.createdAt)}</Text>
                  <MaterialIcons name="photo-library" size={14} color={colors.secondary} />
                  <Text style={[typography.caption, styles.metaText]}>
                    {report.evidence.length} ảnh hiện trường
                  </Text>
                  {report.supplements.length > 0 ? (
                    <Text style={[typography.caption, styles.metaText]}>
                      · {report.supplements.length} bổ sung
                    </Text>
                  ) : null}
                </View>
              </Card>
            </AnimatedPressable>
          );})}
        </View>
        {enabled && query.hasNextPage ? <Button variant="secondary" title="Tải thêm phản ánh" loading={query.isFetchingNextPage} disabled={query.isFetching} onPress={() => void query.fetchNextPage()} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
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
  safe: { flex: 1, backgroundColor: reporterTerrain.header },
  content: { padding: spacing.screenMargin, paddingBottom: spacing.xl, gap: spacing.sm },
  refreshButton: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  routingChip: { alignSelf: 'flex-start', backgroundColor: colors.accentSubtle, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full },
  progressChip: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderWidth: 1, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 6, maxWidth: '100%' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.sm },
  error: { color: colors.error, flex: 1 },
  list: { gap: spacing.md, marginTop: spacing.sm },
  reportTouch: { borderRadius: radius.xl, overflow: 'hidden' },
  reportCard: {
    gap: spacing.sm,
    ...reporterCard,
  },
  reportHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  reportDate: { color: colors.secondary, marginRight: spacing.xs },
  description: { color: colors.neutral, flex: 1, fontFamily: 'Roboto-Bold' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.xs },
  filterChip: { minHeight: 40, paddingHorizontal: spacing.sm, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  filterChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterChipText: { color: colors.onSurface },
  filterChipTextActive: { color: colors.onPrimary, fontFamily: 'Roboto-Bold' },
  metaRow: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  metaText: { color: colors.secondary },
});
