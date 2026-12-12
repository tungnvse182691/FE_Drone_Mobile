import { reporterReportCode } from '../../src/api/report-display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { getReporterAppearance, reporterListStyles } from '../../src/components/reporter/appearance';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import React, { useCallback } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { EmptyState } from '../../src/components/EmptyState';
import { roadGuardThemes, type RoadGuardTheme, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { useRoadGuardTheme } from '../../src/hooks/useRoadGuardTheme';
import { reporterReportsOptions, reportItemsFromPages, canShowReportPages } from '../../src/api/reporterApi';
import { passwordSessionIdentity } from '../../src/api/authApi';
import { isReporterSession } from '../../src/api/uploads';
import { Button } from '../../src/components/reporter/Button';
import { useAuthStore } from '../../src/store/auth';
import { REPORTER_REPORT, REPORTER_REPORT_DETAIL } from '../../src/constants/routes';
import { startNewReporterForm } from '../../src/store/uploads';
import { publishedRepairProgress } from '../../src/api/reporterProgress';

const LOAD_ERROR = 'Không tải được danh sách phản ánh. Vui lòng thử lại.';

export default function ReporterTrackScreen() {
  const theme = useRoadGuardTheme();
  const { colors, header, isDark, tones } = theme;
  const styles = isDark ? darkStyles : lightStyles;
  const { width, fontScale } = useWindowDimensions();
  const compactRows = width / Math.max(fontScale, 1) < 350;
  const reporterAppearance = getReporterAppearance(theme);
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore(state => state.token);
  const status = useAuthStore(state => state.status);
  const scope = passwordSessionIdentity(token);
  const enabled = isReporterSession({ user, token, status }) && !!scope;
  const query = useInfiniteQuery({ ...reporterReportsOptions(scope ?? 'guest'), enabled });
  const { refetch } = query;
  useFocusEffect(useCallback(() => { if (enabled) void refetch(); }, [enabled, refetch]));
  const reports = enabled && canShowReportPages(query) ? reportItemsFromPages(query.data?.pages) : [];
  const reportIds = reports.map(report => report.id);
  const loading = enabled && query.isFetching && !query.isFetchingNextPage;
  const error = query.isError && enabled ? (canShowReportPages(query) ? 'Không tải thêm được. Đang hiển thị phản ánh đã tải; thử tải thêm hoặc làm mới.' : LOAD_ERROR) : null;
  const load = () => { if (enabled) void query.refetch(); };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ReporterHeader title="Phản ánh của tôi" rightAction={
        <Pressable testID="refresh-reports" accessibilityRole="button" accessibilityLabel="Làm mới phản ánh"
          accessibilityState={{ disabled: !enabled || loading, busy: loading }} disabled={!enabled || loading}
          onPress={load} style={styles.refreshButton}>
          {loading ? <ActivityIndicator size="small" color={header.text} /> : <MaterialIcons name="refresh" size={24} color={header.text} />}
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
        {!enabled ? <Text style={[typography.bodyMd, styles.metaText]}>Vui lòng đăng nhập để xem phản ánh của bạn.</Text> : null}
        {enabled && !query.isPending && !error && reports.length === 0 ? (
          <EmptyState
            icon="inbox"
            title="Chưa có phản ánh nào"
            message="Bạn chưa gửi phản ánh nào bằng email này."
            actionLabel="Gửi phản ánh mới"
            onAction={() => { startNewReporterForm(); router.push(REPORTER_REPORT); }}
          />
        ) : null}

        {reports.length > 0 ? <View style={styles.list}>
          {reports.map((report, index) => {
            const progress = publishedRepairProgress(report.repairProgress);
            const routing = report.routingStatus === 'ASSIGNED' ? 'Đã phân tuyến'
              : report.routingStatus === 'UNASSIGNED' ? 'Chưa phân tuyến' : 'Chưa có thông tin phân tuyến';
            const progressTone = progress ? (progress.tone === 'success' ? tones.success : progress.tone === 'secondary' ? tones.neutral : tones.info) : null;
            return <AnimatedPressable
              key={report.id}
              style={styles.reportTouch}
              android_ripple={{ color: reporterAppearance.pressed, foreground: true }}
              onPress={() => router.push({ pathname: REPORTER_REPORT_DETAIL, params: { reportId: report.id } })}
              accessibilityRole="button"
              accessibilityLabel={`Xem chi tiết phản ánh gửi lúc ${formatDate(report.createdAt)}`}
            >
              {index > 0 ? <View style={styles.rowDivider} /> : null}
              <View style={[styles.reportRow, compactRows && styles.compactRow]}>
                <View style={styles.reportGlyph}>
                  <MaterialIcons name="description" size={20} color={tones.accent.foreground} accessible={false} />
                </View>
                <View style={styles.reportCopy}>
                  <Text style={[typography.labelLg, styles.description]} numberOfLines={compactRows ? undefined : 2}>
                    {report.description || 'Chưa có mô tả'}
                  </Text>
                  <View style={styles.metaRow}>
                    <DisplayCodeText value={report.id} label={reporterReportCode(report.id, reportIds)} style={[typography.caption, styles.metaText]} />
                    <Text style={[typography.caption, styles.metaText]}>{formatDate(report.createdAt)}</Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={[typography.caption, styles.metaText]}>{report.evidence.length} ảnh hiện trường</Text>
                    {report.supplements.length > 0 ? <Text style={[typography.caption, styles.metaText]}>· {report.supplements.length} bổ sung</Text> : null}
                  </View>
                  {progress && progressTone ? <View testID="repair-progress" style={[styles.progressChip, { backgroundColor: progressTone.background }]}>
                    <MaterialIcons name={progress.tone === 'success' ? 'check-circle' : 'construction'} size={15} color={progressTone.foreground} accessible={false} />
                    <Text style={[typography.caption, { color: progressTone.foreground, flexShrink: 1 }]}>{progress.label}</Text>
                  </View> : null}
                </View>
                <View style={[styles.reportTail, compactRows && styles.compactTail]}>
                  <Text style={[typography.caption, styles.routingValue]}>{routing}</Text>
                  <MaterialIcons name="chevron-right" size={18} color={colors.secondary} accessible={false} />
                </View>
              </View>
            </AnimatedPressable>;
          })}
        </View> : null}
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

function createStyles(theme: RoadGuardTheme) {
  const { colors, header, tones } = theme;
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: header.background },
    content: { padding: spacing.screenMargin, paddingBottom: spacing.xl, gap: spacing.sm },
    refreshButton: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    ...reporterListStyles(theme),
    reportTail: { width: '33%', flexShrink: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
    routingValue: { color: colors.neutral, flexShrink: 1, textAlign: 'right', fontFamily: 'Roboto-Medium' },
    progressChip: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.sm, paddingHorizontal: spacing.xs + 2, paddingVertical: 2, maxWidth: '100%' },
    errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: tones.danger.background, borderRadius: radius.md, padding: spacing.sm + spacing.xs },
    error: { color: colors.error, flex: 1 },
    description: { color: colors.neutral },
    loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
    metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    metaText: { color: colors.secondary },
  });
}

const lightStyles = createStyles(roadGuardThemes.light);
const darkStyles = createStyles(roadGuardThemes.dark);
