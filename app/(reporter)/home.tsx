import { reporterAppearance, reporterCard } from '../../src/components/reporter/appearance';
import { listHistoricalReporterCommands, openHistoricalReporterCommand, type HistoricalReporterCommand } from '../../src/store/reporterRecovery';
import { startNewReporterForm } from '../../src/store/uploads';
import { useReporterDraftScope } from '../../src/store/reporter';
import React, { useCallback, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import { Card } from '../../src/components/Card';
import { ProviderInsetScreens, SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { warmColors as colors, reporterTerrain, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { reporterReportsOptions, reportItemsFromPages, canShowReportPages } from '../../src/api/reporterApi';
import { publishedRepairProgress } from '../../src/api/reporterProgress';
import { passwordSessionIdentity } from '../../src/api/authApi';
import { isReporterSession } from '../../src/api/uploads';
import { Button } from '../../src/components/Button';
import { useAuthStore } from '../../src/store/auth';
import { REPORTER_PROFILE, REPORTER_REPORT, REPORTER_TRACK, REPORTER_REPORT_DETAIL } from '../../src/constants/routes';
import { OverviewRoadImage, homeOverviewStyles as overview } from '../../src/components/OverviewRoadImage';
import { ReporterReportThumbnail } from '../../src/components/reporter/ReporterReportThumbnail';

export default function ReporterHomeScreen() {
  const dark = useColorScheme?.() === 'dark';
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
  const activeEmail = enabled ? user?.phone_or_email : null;
  const dateLabel = new Date().toLocaleDateString('vi-VN', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
  const published = reports.filter(item => publishedRepairProgress(item.repairProgress));
  const summary = {
    completedCount: published.filter(item => item.repairProgress?.status === 'ACCEPTED').length,
    inProgressCount: published.filter(item => item.repairProgress?.status === 'IN_PROGRESS').length,
    total: reports.length,
  };
  const summaryReady = enabled && !query.isPending && !query.isError && !query.hasNextPage;
  const statusesKnown = summary.total > 0 && published.length === summary.total;

  const recoveryScope = useReporterDraftScope();
  const [history, setHistory] = useState<{ scope: string; rows: HistoricalReporterCommand[] } | null>(null);
  const [historyMessage, setHistoryMessage] = useState<{ scope: string; text: string } | null>(null);
  const [expandedHistoryScope, setExpandedHistoryScope] = useState<string | null>(null);
  const historyExpanded = expandedHistoryScope === recoveryScope.key;
  const [checking, setChecking] = useState(false);
  const [recoveryAttempt, setRecoveryAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    const current = recoveryScope.capture();
    setHistory(null); setHistoryMessage(null); setChecking(false); setExpandedHistoryScope(null);
    if (enabled) void listHistoricalReporterCommands().then(rows => {
      if (active && current()) setHistory({ scope: recoveryScope.key, rows });
    }).catch(() => {
      if (active && current()) setHistoryMessage({ scope: recoveryScope.key, text: 'Chưa tải được nội dung gửi trước. Ảnh và nội dung vẫn được giữ trên máy.' });
    });
    return () => { active = false; recoveryScope.invalidate(); };
  }, [enabled, recoveryScope.key, recoveryAttempt]));
  const inspect = async (id: string) => {
    if (checking || history?.scope !== recoveryScope.key) return;
    const current = recoveryScope.capture();
    setChecking(true);
    try {
      const result = await openHistoricalReporterCommand(id, current);
      if (result.isCurrent()) router.push(result.kind === 'supplement'
        ? { pathname: '/(reporter)/report-supplement', params: { reportId: result.reportId! } }
        : REPORTER_REPORT);
    } catch {
      if (current()) setHistoryMessage({ scope: recoveryScope.key, text: 'Chưa kiểm tra được lúc này. Nội dung và ảnh vẫn được giữ trên máy. Hãy thử lại sau.' });
    } finally { if (current()) setChecking(false); }
  };

  return (
    <ProviderInsetScreens>
    <SafeAreaScreen appearance="reporter" scroll contentContainerStyle={styles.homeScroll}>
      <ReporterHeader title={user?.full_name ? `Chào ${user.full_name.trim().split(/\s+/).at(-1)}!` : 'Trang chủ'} subtitle={dateLabel} rightAction={
          <Pressable onPress={() => router.push(REPORTER_PROFILE)}
            style={({ pressed }) => [styles.profileBtn, pressed && styles.profileBtnPressed]}
            accessibilityRole="button" accessibilityLabel="Hồ sơ tài khoản">
            <MaterialIcons name="person-outline" size={22} color={colors.onSurface} />
          </Pressable>
        } />
      <View style={styles.homeBody}>
      {enabled && !query.isPending && !query.isError ? (
        <View testID="reporter-home-overview">
          <Card style={overview.card}>
            <View style={overview.body}>
              <OverviewRoadImage testID="reporter-home-overview-art" source={require('../../assets/reporter/terrain-road.png')} />
              <View style={overview.heading}>
                <Text style={overview.title}>Phản ánh của tôi</Text>
                <Text accessibilityLiveRegion="polite" style={overview.description}>
                  {summaryReady && statusesKnown ? <><Text style={overview.metric}>{summary.completedCount}/{summary.total}</Text> đã hoàn tất</> : summaryReady ? `${published.length}/${summary.total} phản ánh có tiến độ công bố` : 'Mở danh sách để xem thêm phản ánh.'}
                </Text>
                {summaryReady && statusesKnown ? <View style={overview.progressTrack}><View style={[overview.progressFill, { width: `${summary.total ? Math.round(summary.completedCount / summary.total * 100) : 0}%` }]} /></View> : null}
              </View>
              {summaryReady ? <View style={[overview.panel, overview.stats, dark && overview.darkPanel]}>
                <View style={overview.statCell}><Text style={overview.statCount}>{summary.total}</Text><Text style={overview.statLabel}>Đã gửi</Text></View>
                <View style={[overview.statCell, overview.statDivider]}><Text style={overview.statCount}>{summary.inProgressCount}</Text><Text style={overview.statLabel}>Đang sửa</Text></View>
                <View style={[overview.statCell, overview.statDivider]}><Text style={overview.statCount}>{summary.completedCount}</Text><Text style={overview.statLabel}>Đã nghiệm thu</Text></View>
              </View> : null}
            </View>
          </Card>
        </View>
      ) : null}
      <View style={styles.actions}>
        <Pressable testID="reporter-action-report" accessibilityRole="button" accessibilityLabel="Gửi phản ánh" onPress={() => { startNewReporterForm(); router.push(REPORTER_REPORT); }} style={({ pressed }) => [styles.quickAction, styles.primaryAction, pressed && styles.actionPressed]}>
          <MaterialIcons name="photo-camera" size={19} color={colors.onPrimary} /><Text style={[typography.labelLg, styles.primaryActionText]}>Gửi phản ánh</Text>
        </Pressable>
        <Pressable testID="reporter-action-track" accessibilityRole="button" accessibilityLabel="Phản ánh của tôi" onPress={() => router.push(REPORTER_TRACK)} style={({ pressed }) => [styles.quickAction, pressed && styles.actionPressed]}>
          <MaterialIcons name="search" size={19} color={colors.onSurface} /><Text style={[typography.labelLg, styles.quickActionLabel]}>Phản ánh của tôi</Text>
        </Pressable>
      </View>

      {enabled && history?.scope === recoveryScope.key && history.rows.length ? <Card style={styles.recoveryCard}>
        {history.rows.length > 1 ? <Pressable testID="reporter-recovery-toggle" accessibilityRole="button"
          accessibilityLabel="Nội dung đã lưu" accessibilityState={{ expanded: historyExpanded }}
          onPress={() => setExpandedHistoryScope(historyExpanded ? null : recoveryScope.key)}
          style={({ pressed }) => [styles.recoveryHeader, pressed && styles.pressed]}>
          <MaterialIcons name="history" size={22} color={colors.secondary} />
          <View style={styles.recoveryText}>
            <Text style={[typography.bodyMd, styles.recoveryTitle]}>Nội dung đã lưu</Text>
            <Text style={[typography.caption, styles.hintText]}>{history.rows.length} mục có thể tiếp tục</Text>
          </View>
          <MaterialIcons name={historyExpanded ? 'expand-less' : 'expand-more'} size={24} color={colors.secondary} />
        </Pressable> : null}
        {historyExpanded || history.rows.length === 1 ? <View style={historyExpanded ? styles.recoveryDetails : undefined}>
          {history.rows.map((command, index) => {
            const label = command.started === false ? 'Tiếp tục bản nháp' : 'Tiếp tục bản đang gửi';
            const saved = new Date(command.updatedAt);
            const type = command.kind === 'supplement' ? 'Bổ sung ảnh' : 'Phản ánh';
            const detail = Number.isNaN(saved.getTime()) ? type
              : `${type} · ${saved.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
            return <Pressable key={command.id}
            testID={`reporter-recovery-${command.id}`} accessibilityRole="button"
            accessibilityLabel={`${label}, ${detail}${history.rows.length > 1 ? `, mục ${index + 1}` : ''}`}
            accessibilityState={{ disabled: checking, busy: checking }} disabled={checking}
            style={({ pressed }) => [historyExpanded ? styles.recoveryItem : styles.recoveryHeader, pressed && styles.pressed]}
            onPress={() => void inspect(command.id)}>
            <MaterialIcons name={command.kind === 'supplement' ? 'add-photo-alternate' : 'description'} size={20} color={colors.secondary} />
            <View style={styles.recoveryText}>
              <Text style={[typography.bodyMd, styles.recoveryTitle]}>{checking ? 'Đang kiểm tra…' : label}</Text>
              <Text style={[typography.caption, styles.recoveryCopy]}>{detail}</Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
          </Pressable>;
          })}
          {historyMessage?.scope === recoveryScope.key ? <View style={styles.recoveryResult} testID="reporter-recovery-result" accessibilityLiveRegion="polite">
            <Text style={[typography.caption, styles.recoveryCopy]}>{historyMessage.text}</Text>
          </View> : null}
        </View> : null}
      </Card> : null}
      {enabled && historyMessage?.scope === recoveryScope.key && history?.scope !== recoveryScope.key ? <Card style={styles.recoveryCard}>
        <Text style={[typography.caption, styles.recoveryCopy]}>{historyMessage.text}</Text>
        <Button appearance="warm" variant="text" title="Thử tải lại bản nháp" onPress={() => setRecoveryAttempt(attempt => attempt + 1)} />
      </Card> : null}
      <View style={styles.sectionRow}>
        <Text style={[typography.titleMd, styles.sectionTitle]}>Phản ánh gần đây</Text>
        {enabled ? <Pressable accessibilityRole="button" accessibilityLabel="Làm mới phản ánh"
          disabled={query.isFetching} accessibilityState={{ disabled: query.isFetching, busy: query.isFetching }}
          onPress={() => void query.refetch()} style={({ pressed }) => [styles.refreshButton, pressed && styles.pressed]}>
          {query.isFetching && !query.isFetchingNextPage ? <ActivityIndicator size="small" color={colors.secondary} /> : <MaterialIcons name="refresh" size={24} color={colors.secondary} />}
        </Pressable> : null}
      </View>
      {enabled && query.isError ? <Text style={{ color: colors.error }}>{query.isFetchNextPageError && canShowReportPages(query) ? 'Không tải thêm được. Đang hiển thị phản ánh đã tải; thử tải thêm hoặc làm mới.' : 'Không tải được phản ánh. Vui lòng làm mới để thử lại.'}</Text> : null}
      {enabled && query.isPending ? <View style={styles.loadingRow} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={colors.brandGold} />
        <Text style={[typography.bodyMd, styles.reportDate]}>Đang tải phản ánh…</Text>
      </View> : null}
      {!activeEmail ? (
        <Card style={styles.hintCard}>
          <View style={styles.hintRow}>
            <MaterialIcons name="mail-outline" size={20} color={colors.secondary} />
            <Text style={[typography.bodyMd, styles.hintText]}>
              Đăng nhập để gửi và xem phản ánh của bạn.
            </Text>
          </View>
        </Card>
      ) : !query.isPending && !query.isError && reports.length === 0 ? (
        <Card style={styles.hintCard}>
          <View style={styles.hintRow}>
            <MaterialIcons name="inbox" size={20} color={colors.secondary} />
            <Text style={[typography.bodyMd, styles.hintText]}>
              Bạn chưa có phản ánh nào với email {activeEmail}.
            </Text>
          </View>
        </Card>
      ) : (
        <View style={styles.reportList}>
          {reports.slice(0, 3).map((report) => {
            const itemProgress = deriveReporterHomeProgress(report);
            const progressColor = itemProgress.tone === 'warning'
              ? colors.warning
              : itemProgress.tone === 'success'
                ? colors.success
                : itemProgress.tone === 'info'
                  ? colors.info
                  : colors.secondary;
            return (
            <AnimatedPressable
              key={report.id}
              onPress={() =>
                router.push({
                  pathname: REPORTER_REPORT_DETAIL,
                  params: { reportId: report.id },
                })
              }
              accessibilityRole="button"
              accessibilityLabel={`Xem chi tiết phản ánh gửi lúc ${formatDate(report.createdAt)}`}
            >
              <Card style={styles.reportCard}>
                <View style={styles.reportRowLayout}>
                  <ReporterReportThumbnail report={report} scope={enabled ? scope : null} imageStyle={styles.thumbImage}
                    testID={`reporter-home-thumb-${report.id}`}
                    fallback={<View style={styles.thumbEmpty}><MaterialIcons name="photo-camera" size={22} color={colors.secondary} /></View>} />
                  <View style={styles.reportMainCol}>
                    <View style={styles.reportMetaTop}>
                      <Text style={[typography.caption, styles.reportCode]}>Phản ánh hiện trường</Text>
                      {itemProgress.needsSupplement ? (
                        <View style={[styles.routingChip, styles.warningChip]}>
                          <Text style={[typography.caption, styles.warningText]}>Cần bổ sung</Text>
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.reportHeader}>
                      <Text numberOfLines={2} style={[typography.titleMd, styles.reportDescription]}>
                        {report.description || 'Chưa có mô tả'}
                      </Text>
                    </View>
                    <View testID={`reporter-home-progress-${report.id}`} style={styles.itemProgressRow}>
                      <MaterialIcons name={itemProgress.icon} size={14} color={progressColor} />
                      <Text style={[typography.caption, styles.reportDate]}>
                        {formatDate(report.createdAt)} · {itemProgress.label} · {report.evidence.length} ảnh hiện trường
                      </Text>
                    </View>
                  </View>
                </View>
              </Card>
            </AnimatedPressable>
            );
          })}
        </View>
      )}
      {enabled && query.hasNextPage ? <Button appearance="warm" variant="secondary" title="Tải thêm phản ánh" loading={query.isFetchingNextPage} disabled={query.isFetching} onPress={() => void query.fetchNextPage()} /> : null}
      </View>
    </SafeAreaScreen>
    </ProviderInsetScreens>
  );
}

interface ActionCardProps {
  icon: 'add-circle' | 'search';
  primary?: boolean;
  title: string;
  description: string;
  onPress: () => void;
  testID?: string;
}

function ActionCard({ icon, title, description, onPress, testID, primary }: ActionCardProps) {
  return (
    <AnimatedPressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.actionWrapper, pressed && styles.actionPressed]}
    >
      <Card style={[styles.actionCard, primary && styles.primaryAction]}>
        <View style={[styles.actionIcon, primary && styles.primaryActionIcon]}>
          <MaterialIcons name={icon} size={26} color={primary ? colors.onPrimary : colors.accentText} />
        </View>
        <View style={styles.actionText}>
          <Text style={[typography.titleMd, styles.actionTitle, primary && styles.primaryActionText]}>{title}</Text>
          <Text style={[typography.bodyMd, styles.actionDescription, primary && styles.primaryActionText]}>{description}</Text>
        </View>
        <MaterialIcons name="chevron-right" size={22} color={primary ? colors.onPrimary : colors.secondary} />
      </Card>
    </AnimatedPressable>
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

function deriveReporterHomeProgress(report: {
  repairProgress?: { status: string; publishedAt: string } | null;
  routingStatus: string | null;
}) {
  const published = publishedRepairProgress(report.repairProgress);
  if (published) {
    return {
      label: published.label,
      tone: published.tone,
      icon: published.tone === 'success' ? 'check-circle' as const : 'construction' as const,
      needsSupplement: false,
    };
  }
  const routing = report.routingStatus?.toUpperCase();
  if (routing === 'SUPPLEMENT_REQUIRED' || routing === 'REQUEST_SUPPLEMENT') {
    return { label: 'Cần bổ sung', tone: 'warning' as const, icon: 'warning-amber' as const, needsSupplement: true };
  }
  if (routing === 'ASSIGNED') {
    return { label: 'Đã phân tuyến', tone: 'info' as const, icon: 'route' as const, needsSupplement: false };
  }
  if (routing === 'UNASSIGNED') {
    return { label: 'Chưa phân tuyến', tone: 'secondary' as const, icon: 'schedule' as const, needsSupplement: false };
  }
  return { label: 'Chưa cập nhật', tone: 'secondary' as const, icon: 'schedule' as const, needsSupplement: false };
}

const styles = StyleSheet.create({
  homeScroll: { backgroundColor: reporterTerrain.header, padding: 0, paddingBottom: 0, flexGrow: 1 },
  hero: { backgroundColor: reporterTerrain.header, minHeight: 224, maxHeight: 276, overflow: 'hidden' },
  heroImage: { opacity: 0.88 },
  heroContent: { paddingHorizontal: spacing.md, paddingBottom: spacing.md, gap: spacing.md },
  heroTitle: { ...typography.headlineLg, fontSize: 30, lineHeight: 38, color: reporterTerrain.onHeader, paddingTop: spacing.sm, paddingBottom: spacing.md },
  homeBody: { flexGrow: 1, backgroundColor: colors.background, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.md, paddingTop: spacing.lg, paddingBottom: spacing.lg },
  profileBtn: {
    width: 48,
    minHeight: 48,
    backgroundColor: colors.primary,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileBtnPressed: {
    opacity: 0.7,
    backgroundColor: reporterTerrain.headerPressed,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
    marginBottom: spacing.lg,
  },
  quickAction: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    gap: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  quickActionLabel: { color: colors.onSurface, flexShrink: 1 },
  primaryAction: { backgroundColor: colors.primary, borderColor: colors.primary },
  actionWrapper: {
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  actionPressed: {
    opacity: 0.85,
  },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    ...reporterCard,
  },
  actionIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: reporterAppearance.pressed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionText: { color: colors.onPrimary },
  primaryActionIcon: { backgroundColor: colors.primaryDark },
  actionText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  actionTitle: {
    color: colors.onSurface,
  },
  actionDescription: {
    color: colors.secondary,
  },
  sectionTitle: {
    ...typography.titleLg,
    color: colors.onSurface,
    flex: 1,
  },
  pressed: { backgroundColor: reporterAppearance.pressed },
  recoveryCard: { ...reporterCard, padding: spacing.sm, marginBottom: spacing.md },
  recoveryHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, minHeight: 56, borderRadius: radius.md },
  recoveryText: { flex: 1, minWidth: 0 },
  recoveryTitle: { color: colors.onSurface, fontFamily: 'Roboto-Medium' },
  recoveryCopy: { color: colors.secondary },
  recoveryDetails: { paddingHorizontal: spacing.sm, gap: spacing.sm, paddingBottom: spacing.sm },
  recoveryItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  recoveryResult: { backgroundColor: reporterAppearance.pressed, borderRadius: radius.md, padding: spacing.sm },
  refreshButton: { width: 48, minHeight: 48, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  hintCard: {
    ...reporterCard,
    backgroundColor: colors.surfaceAlt,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  hintText: {
    flex: 1,
    color: colors.secondary,
  },
  reportList: {
    gap: spacing.md,
  },
  reportCard: {
    padding: spacing.sm,
    ...reporterCard,
  },
  reportRowLayout: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  thumbImage: { width: 72, height: 78, borderRadius: radius.md, backgroundColor: colors.shell },
  thumbEmpty: { width: 72, height: 78, borderRadius: radius.md, backgroundColor: colors.shell, alignItems: 'center', justifyContent: 'center' },
  reportMainCol: { flex: 1, minWidth: 0, gap: spacing.xs },
  reportMetaTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.xs },
  reportCode: { color: colors.secondary },
  reportHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  reportDescription: { fontFamily: 'Roboto-Bold', flex: 1, color: colors.neutral },
  routingChip: { alignSelf: 'flex-start', backgroundColor: colors.accentSubtle, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  warningChip: { backgroundColor: colors.shell },
  warningText: { color: colors.warning },
  itemProgressRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  reportFooter: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
    columnGap: spacing.sm,
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  reportDate: {
    color: colors.secondary,
    flex: 1,
    minWidth: 0,
  },
});
