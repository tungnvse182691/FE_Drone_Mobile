import { reporterReportCode } from '../../src/api/report-display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { reporterAppearance, reporterCard } from '../../src/components/reporter/appearance';
import { listHistoricalReporterCommands, openHistoricalReporterCommand, type HistoricalReporterCommand } from '../../src/store/reporterRecovery';
import { startNewReporterForm } from '../../src/store/uploads';
import { useReporterDraftScope } from '../../src/store/reporter';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import { OverviewRoadImage } from '../../src/components/OverviewRoadImage';
import { Card } from '../../src/components/Card';
import { ProviderInsetScreens, SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import {
  reporterReportsOptions,
  reportItemsFromPages,
  canShowReportPages,
  getReporterProgressReal,
  downloadReportEvidenceReal,
  type ReporterEvidencePreview,
} from '../../src/api/reporterApi';
import { deriveHomeReportProgress, summarizeReporterReports } from '../../src/api/reporterProgress';
import { useReporterListProgress } from '../../src/hooks/useReporterListProgress';
import { passwordSessionIdentity } from '../../src/api/authApi';
import { isReporterSession } from '../../src/api/uploads';
import { Button } from '../../src/components/Button';
import { useAuthStore } from '../../src/store/auth';
import {
  REPORTER_PROFILE,
  REPORTER_REPORT,
  REPORTER_TRACK,
  REPORTER_REPORT_DETAIL,
  REPORTER_REPORT_SUPPLEMENT,
} from '../../src/constants/routes';

export default function ReporterHomeScreen() {
  const { width, fontScale } = useWindowDimensions();
  const compactOverview = width / fontScale < 310;
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore(state => state.token);
  const status = useAuthStore(state => state.status);
  const scope = passwordSessionIdentity(token);
  const enabled = isReporterSession({ user, token, status }) && !!scope;
  const query = useInfiniteQuery({ ...reporterReportsOptions(scope ?? 'guest'), enabled });
  const { refetch } = query;
  const reports = useMemo(
    () => (enabled && canShowReportPages(query) ? reportItemsFromPages(query.data?.pages) : []),
    [enabled, query.isError, query.isFetchNextPageError, query.error, query.data?.pages],
  );
  const name = enabled ? user?.full_name?.trim().split(/\s+/).at(-1) : undefined;
  const date = new Date().toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
  const activeEmail = enabled ? user?.phone_or_email : null;
  const { byId: progressById, pending: progressPending, failed: progressFailed, reload } =
    useReporterListProgress(enabled ? scope : null, reports, getReporterProgressReal);
  const refresh = useCallback(() => {
    if (!enabled) return;
    reload();
    void refetch();
  }, [enabled, reload, refetch]);
  useFocusEffect(refresh);

  // Per-report first evidence thumbnail (real downloaded private preview, released on cleanup)
  const thumbTargetsKey = useMemo(
    () => JSON.stringify(reports.slice(0, 3).map(r => [r.id, r.evidence?.[0]?.id, r.evidence?.[0]?.fileVersion])),
    [reports],
  );
  const [thumbState, setThumbState] = useState<{
    scope: string;
    targets?: string;
    uris: Record<string, string>;
  }>({ scope: '', uris: {} });
  const thumbPreviewsRef = useRef<ReporterEvidencePreview[]>([]);

  useEffect(() => {
    const releaseAll = () => {
      const owned = thumbPreviewsRef.current;
      thumbPreviewsRef.current = [];
      for (const preview of owned) {
        try { preview.release(); } catch { /* ignore */ }
      }
    };
    if (!enabled || !scope || reports.length === 0 || typeof downloadReportEvidenceReal !== 'function') {
      releaseAll();
      setThumbState({ scope: scope ?? '', uris: {} });
      return releaseAll;
    }
    const controller = new AbortController();
    let active = true;
    const targets = reports.slice(0, 3).filter((r) => Boolean(r.evidence?.[0]?.id));
    if (targets.length === 0) {
      releaseAll();
      setThumbState({ scope, uris: {} });
      return releaseAll;
    }
    void Promise.allSettled(
      targets.map(async (r) => ({
        reportId: r.id,
        preview: await downloadReportEvidenceReal(r.id, r.evidence[0].id, controller.signal),
      })),
    ).then((results) => {
      const loaded: ReporterEvidencePreview[] = [];
      const nextUris: Record<string, string> = {};
      for (const res of results) {
        if (res.status === 'fulfilled' && res.value.preview?.uri) {
          loaded.push(res.value.preview);
          nextUris[res.value.reportId] = res.value.preview.uri;
        }
      }
      if (!active || controller.signal.aborted) {
        for (const p of loaded) {
          try { p.release(); } catch { /* ignore */ }
        }
        return;
      }
      releaseAll();
      thumbPreviewsRef.current = loaded;
      setThumbState({ scope, targets: thumbTargetsKey, uris: nextUris });
    });
    return () => {
      active = false;
      controller.abort();
      releaseAll();
    };
  }, [enabled, scope, thumbTargetsKey]);

  const thumbUris = enabled && thumbState.scope === scope && thumbState.targets === thumbTargetsKey ? thumbState.uris : {};
  const summary = useMemo(() => summarizeReporterReports(reports, progressById), [reports, progressById]);
  const reportIds = useMemo(() => reports.map((item) => item.id), [reports]);
  const summaryReady = enabled && !query.isPending && !query.isError && !query.hasNextPage &&
    !progressPending && !progressFailed;
  const canOpenSupplement = enabled && (summary.needsSupplementCount > 0 || !summaryReady);
  const overviewMessage = progressPending ? 'Đang tải tiến độ phản ánh…'
    : progressFailed ? 'Chưa tải được tiến độ của một số phản ánh.'
    : 'Xem tất cả phản ánh để tải thêm tiến độ.';

  const openSupplementShortcut = useCallback(() => {
    if (summaryReady && summary.supplementReports.length === 1) {
      const target = summary.supplementReports[0];
      router.push({
        pathname: REPORTER_REPORT_SUPPLEMENT,
        params: {
          reportId: target.report.id,
          supplementRequestId: target.requestId,
        },
      });
      return;
    }
    if (canOpenSupplement) {
      router.push({
        pathname: REPORTER_TRACK,
        params: { filter: 'supplement' },
      });
    }
  }, [router, summary.supplementReports, summaryReady, canOpenSupplement]);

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
    }).catch((error) => {
      if (active && current()) setHistoryMessage({
        scope: recoveryScope.key,
        text: error?.message === 'LOCAL_STORAGE_PROTECTION_UNAVAILABLE'
          ? 'Không thể mở kho lưu trữ bảo mật. Hãy dùng ứng dụng trên thiết bị để xem bản nháp.'
          : 'Chưa tải được nội dung gửi trước. Hãy thử lại sau.',
      });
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
    <SafeAreaScreen appearance="reporter" scroll contentContainerStyle={styles.homeScroll}
      header={<ReporterHeader title={name ? `Chào ${name}!` : 'Trang chủ'} subtitle={date} rightAction={
        <Pressable onPress={() => router.push(REPORTER_PROFILE)}
          style={({ pressed }) => [styles.profileBtn, pressed && styles.pressed]}
          accessibilityRole="button" accessibilityLabel="Hồ sơ tài khoản">
          <MaterialIcons name="person-outline" size={22} color={colors.onSurface} />
        </Pressable>
        } />}>
      <View style={styles.homeBody}>
      {enabled && !query.isPending && !query.isError ? (
        <View testID="reporter-home-overview">
        <Card style={styles.overviewCard}>
          <View style={styles.overviewHeader}>
            <OverviewRoadImage testID="reporter-home-overview-art" compact={compactOverview} source={require('../../assets/reporter/terrain-road.png')} />
            <View style={[styles.overviewTitleBlock, compactOverview && styles.overviewTitleCompact]}>
              <Text style={[typography.titleMd, styles.overviewTitle]}>Phản ánh của tôi</Text>
              {summaryReady ? <View style={styles.overviewRatioRow}>
                <Text style={[typography.headlineLg, styles.overviewFraction]}>
                  {summary.completedCount}/{summary.total}
                </Text>
                <Text style={[typography.bodyMd, styles.overviewSub]}>đã hoàn tất</Text>
              </View> : <Text accessibilityLiveRegion="polite" style={[typography.bodyMd, styles.overviewSub]}>
                {overviewMessage}
              </Text>}
              {summaryReady ? (
                <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: Math.max(1, summary.total), now: summary.completedCount }}>
                  <View style={[styles.progressFill, { width: `${Math.round(summary.completionRatio * 100)}%` }]} />
                </View>
              ) : null}
            </View>
          </View>
          {summaryReady ? <>
          <View style={styles.statRow}>
            <Pressable
              testID="reporter-stat-supplement"
              accessibilityRole="button"
              accessibilityLabel={`Cần bổ sung: ${summary.needsSupplementCount}`}
              disabled={summary.needsSupplementCount === 0}
              onPress={openSupplementShortcut}
              style={({ pressed }) => [styles.statTile, pressed && styles.pressed, summary.needsSupplementCount === 0 && styles.statDisabled]}
            >
              <View style={styles.statValueRow}>
                <MaterialIcons name="warning-amber" size={16} color={colors.attention} />
                <Text style={[typography.titleMd, styles.statValue]}>{summary.needsSupplementCount}</Text>
              </View>
              <Text style={[typography.caption, styles.statLabel]}>Cần bổ sung</Text>
            </Pressable>
            <Pressable
              testID="reporter-stat-in-progress"
              accessibilityRole="button"
              accessibilityLabel={`Đang xử lý: ${summary.inProgressCount}`}
              onPress={() => router.push({ pathname: REPORTER_TRACK, params: { filter: 'in_progress' } })}
              style={({ pressed }) => [styles.statTile, styles.statDivider, pressed && styles.pressed]}
            >
              <View style={styles.statValueRow}>
                <MaterialIcons name="schedule" size={16} color={colors.informative} />
                <Text style={[typography.titleMd, styles.statValue]}>{summary.inProgressCount}</Text>
              </View>
              <Text style={[typography.caption, styles.statLabel]}>Đang xử lý</Text>
            </Pressable>
            <Pressable
              testID="reporter-stat-completed"
              accessibilityRole="button"
              accessibilityLabel={`Hoàn tất: ${summary.completedCount}`}
              onPress={() => router.push({ pathname: REPORTER_TRACK, params: { filter: 'completed' } })}
              style={({ pressed }) => [styles.statTile, styles.statDivider, pressed && styles.pressed]}
            >
              <View style={styles.statValueRow}>
                <MaterialIcons name="check-circle" size={16} color={colors.positive} />
                <Text style={[typography.titleMd, styles.statValue]}>{summary.completedCount}</Text>
              </View>
              <Text style={[typography.caption, styles.statLabel]}>Hoàn tất</Text>
            </Pressable>
          </View>
          </> : null}
        </Card>
        </View>
      ) : null}

      <View style={styles.actions}>
        <Pressable
          testID="reporter-action-report"
          accessibilityRole="button"
          accessibilityLabel="Gửi phản ánh"
          onPress={() => { startNewReporterForm(); router.push(REPORTER_REPORT); }}
          style={({ pressed }) => [styles.quickAction, styles.primaryAction, pressed && styles.actionPressed]}
        >
          <MaterialIcons name="photo-camera" size={19} color={colors.onPrimary} />
          <Text style={[typography.labelLg, styles.quickActionLabel, styles.primaryActionText]}>Gửi phản ánh</Text>
        </Pressable>
        <Pressable
          testID="reporter-action-supplement"
          accessibilityRole="button"
          accessibilityLabel={summaryReady && !canOpenSupplement ? 'Bổ sung (chưa có yêu cầu bổ sung)' : 'Bổ sung phản ánh'}
          accessibilityState={{ disabled: !canOpenSupplement }}
          disabled={!canOpenSupplement}
          onPress={openSupplementShortcut}
          style={({ pressed }) => [
            styles.quickAction,
            pressed && styles.actionPressed,
            !canOpenSupplement && styles.shortcutDisabled,
          ]}
        >
          <MaterialIcons name="warning-amber" size={19} color={colors.onSurface} />
          <Text style={[typography.labelLg, styles.quickActionLabel]}>Bổ sung</Text>
          {summaryReady && summary.needsSupplementCount > 0 ? (
            <View style={styles.countBadge} testID="reporter-supplement-badge">
              <Text style={[typography.caption, styles.countBadgeText]}>{summary.needsSupplementCount}</Text>
            </View>
          ) : null}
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
      <View style={styles.sectionRow}>
        <Text style={[typography.titleMd, styles.sectionTitle]}>Phản ánh gần đây</Text>
        {enabled ? <Pressable accessibilityRole="button" accessibilityLabel="Xem tất cả phản ánh"
          onPress={() => router.push(REPORTER_TRACK)} style={styles.seeAllButton}>
          <Text style={[typography.labelLg, styles.seeAllLabel]}>Xem tất cả</Text>
        </Pressable> : null}
        {enabled ? <Pressable accessibilityRole="button" accessibilityLabel="Làm mới phản ánh"
          disabled={query.isFetching} accessibilityState={{ disabled: query.isFetching, busy: query.isFetching }}
          onPress={refresh} style={({ pressed }) => [styles.refreshButton, pressed && styles.pressed]}>
          {query.isFetching && !query.isFetchingNextPage ? <ActivityIndicator size="small" color={colors.secondary} /> : <MaterialIcons name="refresh" size={24} color={colors.secondary} />}
        </Pressable> : null}
      </View>
      {enabled && query.isError ? <Text style={{ color: colors.negative }}>{query.isFetchNextPageError && canShowReportPages(query) ? 'Không tải thêm được. Đang hiển thị phản ánh đã tải; thử tải thêm hoặc làm mới.' : 'Không tải được phản ánh. Vui lòng làm mới để thử lại.'}</Text> : null}
      {enabled && query.isPending ? <View style={styles.loadingRow} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={colors.brandGold} />
        <Text style={[typography.bodyMd, styles.reportDate]}>Đang tải phản ánh…</Text>
      </View> : null}
      {!enabled ? (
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
              {activeEmail
                ? `Bạn chưa có phản ánh nào với email ${activeEmail}.`
                : 'Bạn chưa có phản ánh nào.'}
            </Text>
          </View>
        </Card>
      ) : (
        <View style={styles.reportList}>
          {reports.slice(0, 3).map((report) => {
            const itemProgress = deriveHomeReportProgress(report, progressById[report.id] ?? null);
            const thumbUri = thumbUris[report.id];
            const progressColor = progressColors[itemProgress.tone];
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
                  {thumbUri ? (
                    <Image
                      testID={`reporter-home-thumb-${report.id}`}
                      source={{ uri: thumbUri }}
                      style={styles.thumbImage}
                      resizeMode="cover"
                      accessibilityLabel="Ảnh thu nhỏ hiện trường"
                    />
                  ) : (
                    <View
                      testID={`reporter-home-thumb-empty-${report.id}`}
                      style={styles.thumbEmpty}
                      accessibilityLabel={report.evidence.length > 0 ? 'Chưa tải được ảnh thu nhỏ' : 'Chưa có ảnh hiện trường'}
                    >
                      <MaterialIcons
                        name={itemProgress.needsSupplement ? 'warning-amber' : report.evidence.length > 0 ? 'photo-camera' : 'image-not-supported'}
                        size={22}
                        color={itemProgress.needsSupplement ? colors.attention : colors.secondary}
                      />
                    </View>
                  )}
                  <View style={styles.reportMainCol}>
                    <View style={styles.reportMetaTop}>
                      <DisplayCodeText value={report.id} label={reporterReportCode(report.id, reportIds)} style={[typography.caption, styles.reportCode]} />
                      <View style={[styles.routingChip, itemProgress.needsSupplement && styles.warningChip]}>
                        <Text style={[typography.caption, { color: itemProgress.needsSupplement ? colors.attention : colors.secondary }]}>
                          {itemProgress.needsSupplement
                            ? 'Cần bổ sung'
                            : report.routingStatus === 'ASSIGNED'
                              ? 'Đã phân tuyến'
                              : report.routingStatus === 'UNASSIGNED'
                                ? 'Chưa phân tuyến'
                                : 'Chưa có thông tin phân tuyến'}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.reportHeader}>
                      <Text numberOfLines={2} style={[typography.titleMd, styles.reportDescription]}>
                        {report.description}
                      </Text>
                    </View>
                    <View testID={`reporter-home-progress-${report.id}`} style={styles.itemProgressRow}>
                      <MaterialIcons
                        name="schedule"
                        size={14}
                        color={progressColor}
                      />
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
      {enabled && historyMessage?.scope === recoveryScope.key && history?.scope !== recoveryScope.key ? <Card style={styles.recoveryCard}>
        <Text style={[typography.caption, styles.recoveryCopy]}>{historyMessage.text}</Text>
        <Button appearance="warm" variant="text" title="Thử tải lại bản nháp" onPress={() => setRecoveryAttempt(attempt => attempt + 1)} />
      </Card> : null}
      </View>
    </SafeAreaScreen>
    </ProviderInsetScreens>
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

const progressColors = { warning: colors.attention, success: colors.positive, info: colors.informative, secondary: colors.secondary, neutral: colors.secondary };

const styles = StyleSheet.create({
  homeScroll: { backgroundColor: colors.background, padding: 0, flexGrow: 1 },
  homeBody: { flexGrow: 1, paddingHorizontal: spacing.screenMargin, paddingBottom: spacing.lg, gap: 10 },
  overviewCard: { padding: 0, overflow: 'hidden', borderRadius: 22 },
  overviewHeader: { minHeight: 98, justifyContent: 'center', backgroundColor: colors.hero },
  overviewTitleBlock: { width: '52%', padding: spacing.md, minWidth: 0, gap: 2 },
  overviewTitleCompact: { width: '67%' },
  overviewTitle: { ...typography.labelLg, color: colors.heroInk, fontFamily: 'Roboto-Bold' },
  overviewRatioRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs, flexWrap: 'wrap' },
  overviewFraction: { color: colors.heroInk, fontFamily: 'Roboto-Bold' },
  overviewSub: { color: colors.heroInk },
  progressTrack: { height: 6, maxWidth: 148, marginTop: spacing.xs, borderRadius: radius.full, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radius.full, backgroundColor: colors.primary },
  statRow: { flexDirection: 'row', paddingVertical: 6 },
  statTile: { flex: 1, minHeight: 48, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', gap: 1 },
  statDivider: { borderLeftWidth: 1, borderLeftColor: colors.divider },
  statDisabled: { opacity: 0.6 },
  statValueRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statValue: { color: colors.onSurface, fontFamily: 'Roboto-Bold' },
  statLabel: { color: colors.secondary, textAlign: 'center' },
  profileBtn: { width: 48, height: 48, borderRadius: radius.full, backgroundColor: colors.surface,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  actions: { flexDirection: 'row', gap: 10 },
  shortcutDisabled: { opacity: 0.65 },
  countBadge: { minWidth: 22, minHeight: 22, paddingHorizontal: 6, borderRadius: radius.full, backgroundColor: colors.shell, alignItems: 'center', justifyContent: 'center' },
  countBadgeText: { color: colors.onSurface, fontFamily: 'Roboto-Bold' },
  primaryAction: { backgroundColor: colors.primary, borderColor: colors.primary },
  quickAction: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.sm,
    gap: spacing.sm,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  actionPressed: { opacity: 0.85 },
  quickActionLabel: { color: colors.onSurface, flexShrink: 1 },
  primaryActionText: { color: colors.onPrimary },
  sectionTitle: {
    ...typography.titleMd,
    color: colors.onSurface,
    flex: 1,
  },
  pressed: { backgroundColor: reporterAppearance.pressed },
  recoveryCard: { ...reporterCard, padding: spacing.sm },
  recoveryHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, minHeight: 56, borderRadius: radius.md },
  recoveryText: { flex: 1, minWidth: 0 },
  recoveryTitle: { color: colors.onSurface, fontFamily: 'Roboto-Medium' },
  recoveryCopy: { color: colors.secondary },
  recoveryDetails: { paddingHorizontal: spacing.sm, gap: spacing.sm, paddingBottom: spacing.sm },
  recoveryItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  recoveryResult: { backgroundColor: reporterAppearance.pressed, borderRadius: radius.md, padding: spacing.sm },
  refreshButton: { width: 48, minHeight: 48, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  seeAllButton: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.xs, flexShrink: 1 },
  seeAllLabel: { color: colors.accentText },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: -8 },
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
  reportList: { gap: 10 },
  reportCard: { padding: 12, borderRadius: 20 },
  reportRowLayout: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  thumbImage: { width: 72, height: 78, borderRadius: 15, backgroundColor: colors.shell },
  thumbEmpty: { width: 72, height: 78, borderRadius: 15, backgroundColor: colors.shell, alignItems: 'center', justifyContent: 'center' },
  reportCode: { color: colors.accentText, fontFamily: 'Roboto-Bold' },
  reportMainCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  reportMetaTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  reportHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  reportDescription: { fontFamily: 'Roboto-Bold', flex: 1, color: colors.neutral },
  routingChip: { alignSelf: 'flex-start', backgroundColor: colors.accentSubtle, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  warningChip: { backgroundColor: colors.shell },
  itemProgressRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  reportDate: {
    color: colors.secondary, flexShrink: 1,
  },
});
