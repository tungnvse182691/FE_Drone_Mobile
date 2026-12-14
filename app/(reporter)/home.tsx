import { reporterReportCode } from '../../src/api/report-display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { reporterAppearance, reporterCard } from '../../src/components/reporter/appearance';
import { listHistoricalReporterCommands, openHistoricalReporterCommand, type HistoricalReporterCommand } from '../../src/store/reporterRecovery';
import { startNewReporterForm } from '../../src/store/uploads';
import { useReporterDraftScope } from '../../src/store/reporter';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ActivityIndicator, Image, ImageBackground, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import { Card } from '../../src/components/Card';
import { ProviderInsetScreens, SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { warmColors as colors, reporterTerrain, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import {
  reporterReportsOptions,
  reportItemsFromPages,
  canShowReportPages,
  getReporterProgressReal,
  downloadReportEvidenceReal,
  type ReporterEvidencePreview,
  type ReporterProgressResponseDto,
} from '../../src/api/reporterApi';
import { deriveHomeReportProgress, summarizeReporterReports } from '../../src/api/reporterProgress';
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
  const router = useRouter();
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
  const activeEmail = enabled ? user?.phone_or_email : null;

  // Per-report M13 progress (real data, scoped to active session, never fabricated)
  const reportIdsKey = useMemo(() => reports.map((r) => r.id).join(','), [reports]);
  const [progressState, setProgressState] = useState<{
    scope: string;
    byId: Record<string, ReporterProgressResponseDto>;
  }>({ scope: '', byId: {} });

  useEffect(() => {
    if (!enabled || !scope || reports.length === 0 || typeof getReporterProgressReal !== 'function') {
      setProgressState({ scope: scope ?? '', byId: {} });
      return;
    }
    const controller = new AbortController();
    let active = true;
    const targets = reports.slice(0, 20);
    void Promise.allSettled(
      targets.map(async (r) => ({ id: r.id, data: await getReporterProgressReal(r.id, controller.signal) })),
    ).then((results) => {
      if (!active || controller.signal.aborted) return;
      const next: Record<string, ReporterProgressResponseDto> = {};
      for (const res of results) {
        if (res.status === 'fulfilled' && res.value.data) {
          next[res.value.id] = res.value.data;
        }
      }
      setProgressState({ scope, byId: next });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [enabled, scope, reportIdsKey]);

  const progressById = useMemo(
    () => (progressState.scope === scope ? progressState.byId : {}),
    [progressState, scope],
  );

  // Per-report first evidence thumbnail (real downloaded private preview, released on cleanup)
  const thumbTargetsKey = useMemo(
    () => reports.slice(0, 10).map((r) => `${r.id}:${r.evidence?.[0]?.id ?? ''}`).join(','),
    [reports],
  );
  const [thumbState, setThumbState] = useState<{
    scope: string;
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
    const targets = reports.slice(0, 10).filter((r) => Boolean(r.evidence?.[0]?.id));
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
      setThumbState({ scope, uris: nextUris });
    });
    return () => {
      active = false;
      controller.abort();
      releaseAll();
    };
  }, [enabled, scope, thumbTargetsKey]);

  const thumbUris = thumbState.scope === scope ? thumbState.uris : {};
  const summary = useMemo(() => summarizeReporterReports(reports, progressById), [reports, progressById]);
  const reportIds = useMemo(() => reports.map((item) => item.id), [reports]);

  const openSupplementShortcut = useCallback(() => {
    if (summary.supplementReports.length === 1) {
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
    if (summary.supplementReports.length > 1) {
      router.push({
        pathname: REPORTER_TRACK,
        params: { filter: 'supplement' },
      });
    }
  }, [router, summary.supplementReports]);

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
      <ImageBackground source={require('../../assets/reporter/terrain-road.png')} resizeMode="cover" style={styles.hero}>
        <ReporterHeader title="Cổng phản ánh dân sinh" variant="hero" rightAction={
          <Pressable onPress={() => router.push(REPORTER_PROFILE)}
            style={({ pressed }) => [styles.profileBtn, pressed && styles.profileBtnPressed]}
            accessibilityRole="button" accessibilityLabel="Hồ sơ tài khoản">
            <MaterialIcons name="person" size={28} color={reporterTerrain.onHeader} />
          </Pressable>
        } />
        <View style={styles.heroContent}>
          <Text accessibilityRole="header" style={styles.heroTitle}>Cổng phản ánh{'\n'}dân sinh</Text>
        <ActionCard
          icon="add-circle"
          primary
          title="Gửi phản ánh"
          description="Ảnh hiện trường · Mô tả · Vị trí"
          onPress={() => { startNewReporterForm(); router.push(REPORTER_REPORT); }}
          testID="reporter-action-report"
        />
        </View>
      </ImageBackground>
      <View style={styles.homeBody}>
      {enabled && !query.isPending && !query.isError ? (
        <View testID="reporter-home-overview">
        <Card style={styles.overviewCard}>
          <View style={styles.overviewHeader}>
            <View style={styles.overviewTitleBlock}>
              <Text style={[typography.titleMd, styles.overviewTitle]}>Phản ánh của tôi</Text>
              <View style={styles.overviewRatioRow}>
                <Text style={[typography.headlineLg, styles.overviewFraction]}>
                  {summary.completedCount}/{summary.total}
                </Text>
                <Text style={[typography.bodyMd, styles.overviewSub]}>đã hoàn tất</Text>
              </View>
            </View>
            <MaterialIcons name="assignment-turned-in" size={28} color={colors.primary} />
          </View>
          <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: Math.max(1, summary.total), now: summary.completedCount }}>
            <View style={[styles.progressFill, { width: `${Math.round(summary.completionRatio * 100)}%` }]} />
          </View>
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
                <MaterialIcons name="warning-amber" size={16} color={colors.warning} />
                <Text style={[typography.titleMd, styles.statValue]}>{summary.needsSupplementCount}</Text>
              </View>
              <Text style={[typography.caption, styles.statLabel]}>Cần bổ sung</Text>
            </Pressable>
            <Pressable
              testID="reporter-stat-in-progress"
              accessibilityRole="button"
              accessibilityLabel={`Đang xử lý: ${summary.inProgressCount}`}
              onPress={() => router.push({ pathname: REPORTER_TRACK, params: { filter: 'in_progress' } })}
              style={({ pressed }) => [styles.statTile, pressed && styles.pressed]}
            >
              <View style={styles.statValueRow}>
                <MaterialIcons name="schedule" size={16} color={colors.info} />
                <Text style={[typography.titleMd, styles.statValue]}>{summary.inProgressCount}</Text>
              </View>
              <Text style={[typography.caption, styles.statLabel]}>Đang xử lý</Text>
            </Pressable>
            <Pressable
              testID="reporter-stat-completed"
              accessibilityRole="button"
              accessibilityLabel={`Hoàn tất: ${summary.completedCount}`}
              onPress={() => router.push({ pathname: REPORTER_TRACK, params: { filter: 'completed' } })}
              style={({ pressed }) => [styles.statTile, pressed && styles.pressed]}
            >
              <View style={styles.statValueRow}>
                <MaterialIcons name="check-circle" size={16} color={colors.success} />
                <Text style={[typography.titleMd, styles.statValue]}>{summary.completedCount}</Text>
              </View>
              <Text style={[typography.caption, styles.statLabel]}>Hoàn tất</Text>
            </Pressable>
          </View>
        </Card>
        </View>
      ) : null}

      <View style={styles.actions}>
        <Pressable
          testID="reporter-action-supplement"
          accessibilityRole="button"
          accessibilityLabel={summary.needsSupplementCount > 0 ? `Bổ sung (${summary.needsSupplementCount} phản ánh cần bổ sung)` : 'Bổ sung (chưa có yêu cầu bổ sung)'}
          accessibilityState={{ disabled: summary.needsSupplementCount === 0 }}
          disabled={summary.needsSupplementCount === 0}
          onPress={openSupplementShortcut}
          style={({ pressed }) => [
            styles.actionWrapper,
            pressed && styles.actionPressed,
            summary.needsSupplementCount === 0 && styles.shortcutDisabled,
          ]}
        >
          <Card style={styles.actionCard}>
            <View style={[styles.actionIcon, summary.needsSupplementCount > 0 && styles.supplementIconBg]}>
              <MaterialIcons name="add-photo-alternate" size={26} color={summary.needsSupplementCount > 0 ? colors.warning : colors.secondary} />
            </View>
            <View style={styles.actionText}>
              <View style={styles.shortcutTitleRow}>
                <Text style={[typography.titleMd, styles.actionTitle]}>Bổ sung</Text>
                {summary.needsSupplementCount > 0 ? (
                  <View style={styles.countBadge} testID="reporter-supplement-badge">
                    <Text style={[typography.caption, styles.countBadgeText]}>{summary.needsSupplementCount}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[typography.bodyMd, styles.actionDescription]}>
                {summary.needsSupplementCount > 0
                  ? `${summary.needsSupplementCount} phản ánh đang chờ bổ sung`
                  : 'Chưa có yêu cầu bổ sung'}
              </Text>
            </View>
            <MaterialIcons name="chevron-right" size={22} color={colors.secondary} />
          </Card>
        </Pressable>

        <ActionCard
          icon="search"
          title="Phản ánh của tôi"
          description="Xem cập nhật và bổ sung thông tin"
          onPress={() => router.push(REPORTER_TRACK)}
          testID="reporter-action-track"
        />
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
          {reports.map((report) => {
            const itemProgress = deriveHomeReportProgress(report, progressById[report.id] ?? null);
            const thumbUri = thumbUris[report.id];
            const progressColor = colors[itemProgress.tone];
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
                        color={itemProgress.needsSupplement ? colors.warning : colors.secondary}
                      />
                    </View>
                  )}
                  <View style={styles.reportMainCol}>
                    <View style={styles.reportMetaTop}>
                      <DisplayCodeText value={report.id} label={reporterReportCode(report.id, reportIds)} style={typography.caption} />
                      <View style={[styles.routingChip, itemProgress.needsSupplement && styles.warningChip]}>
                        <Text style={[typography.caption, { color: itemProgress.needsSupplement ? colors.warning : colors.secondary }]}>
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
                      <MaterialIcons name="chevron-right" size={18} color={colors.secondary} />
                    </View>
                    <View testID={`reporter-home-progress-${report.id}`} style={styles.itemProgressRow}>
                      <MaterialIcons
                        name={itemProgress.tone === 'success' ? 'check-circle' : itemProgress.tone === 'warning' ? 'warning-amber' : 'schedule'}
                        size={14}
                        color={progressColor}
                      />
                      <Text style={[typography.caption, { color: progressColor, flexShrink: 1 }]}>
                        {itemProgress.label}
                      </Text>
                    </View>
                    {itemProgress.ratio !== null ? (
                      <View style={styles.miniProgressTrack}>
                        <View style={[styles.miniProgressFill, { width: `${Math.round(itemProgress.ratio * 100)}%`, backgroundColor: progressColor }]} />
                      </View>
                    ) : null}
                  </View>
                </View>
                <View style={styles.reportFooter}>
                  <Text style={[typography.caption, styles.reportDate]}>{formatDate(report.createdAt)}</Text>
                  <MaterialIcons name="photo-library" size={12} color={colors.secondary} />
                  <Text style={[typography.caption, styles.reportDate]}>
                    {report.evidence.length} ảnh hiện trường
                  </Text>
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

const styles = StyleSheet.create({
  homeScroll: { backgroundColor: reporterTerrain.header, padding: 0, paddingBottom: 0, flexGrow: 1 },
  hero: { backgroundColor: reporterTerrain.header },
  heroContent: { paddingHorizontal: spacing.md, paddingBottom: spacing.lg, gap: spacing.lg },
  heroTitle: { ...typography.headlineLg, fontSize: 32, lineHeight: 42, color: reporterTerrain.onHeader, paddingTop: spacing.md, paddingBottom: spacing.lg },
  homeBody: { flexGrow: 1, backgroundColor: colors.background, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.md, paddingTop: spacing.lg, paddingBottom: spacing.lg },
  overviewCard: { ...reporterCard, gap: spacing.sm, marginBottom: spacing.md },
  overviewHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  overviewTitleBlock: { flex: 1, minWidth: 0, gap: 2 },
  overviewTitle: { color: colors.onSurface, fontFamily: 'Roboto-Bold' },
  overviewRatioRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs, flexWrap: 'wrap' },
  overviewFraction: { color: colors.primary, fontFamily: 'Roboto-Bold' },
  overviewSub: { color: colors.secondary },
  progressTrack: { height: 7, borderRadius: radius.full, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radius.full, backgroundColor: colors.primary },
  statRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  statTile: { flex: 1, minHeight: 52, borderRadius: radius.md, backgroundColor: colors.surfaceAlt, paddingVertical: spacing.xs, paddingHorizontal: spacing.xs, alignItems: 'center', justifyContent: 'center', gap: 2 },
  statDisabled: { opacity: 0.6 },
  statValueRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statValue: { color: colors.onSurface, fontFamily: 'Roboto-Bold' },
  statLabel: { color: colors.secondary, textAlign: 'center' },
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
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  shortcutDisabled: { opacity: 0.65 },
  shortcutTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  supplementIconBg: { backgroundColor: colors.accentSubtle },
  countBadge: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: radius.full, backgroundColor: colors.warning, alignItems: 'center', justifyContent: 'center' },
  countBadgeText: { color: colors.onPrimary, fontFamily: 'Roboto-Bold' },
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
    gap: spacing.sm,
    ...reporterCard,
  },
  reportRowLayout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  thumbImage: {
    width: 60,
    height: 60,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  thumbEmpty: {
    width: 60,
    height: 60,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  warningChip: { backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.warning },
  itemProgressRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  miniProgressTrack: { height: 5, borderRadius: radius.full, backgroundColor: colors.border, overflow: 'hidden', marginTop: 2 },
  miniProgressFill: { height: '100%', borderRadius: radius.full },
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
  },
});
