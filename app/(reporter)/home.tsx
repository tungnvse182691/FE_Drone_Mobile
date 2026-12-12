import { reporterReportCode } from '../../src/api/report-display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { getReporterAppearance, reporterListStyles } from '../../src/components/reporter/appearance';
import { listHistoricalReporterCommands, openHistoricalReporterCommand, type HistoricalReporterCommand } from '../../src/store/reporterRecovery';
import { startNewReporterForm } from '../../src/store/uploads';
import { useReporterDraftScope } from '../../src/store/reporter';
import React, { useCallback, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import { Card } from '../../src/components/Card';
import { ProviderInsetScreens, SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { roadGuardThemes, type RoadGuardTheme, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { useRoadGuardTheme } from '../../src/hooks/useRoadGuardTheme';
import { reporterReportsOptions, reportItemsFromPages, canShowReportPages } from '../../src/api/reporterApi';
import { passwordSessionIdentity } from '../../src/api/authApi';
import { isReporterSession } from '../../src/api/uploads';
import { Button } from '../../src/components/Button';
import { useAuthStore } from '../../src/store/auth';
import { REPORTER_PROFILE, REPORTER_REPORT, REPORTER_TRACK, REPORTER_REPORT_DETAIL } from '../../src/constants/routes';

export default function ReporterHomeScreen() {
  const theme = useRoadGuardTheme();
  const { colors, header, isDark, tones } = theme;
  const styles = isDark ? darkStyles : lightStyles;
  const { width, fontScale } = useWindowDimensions();
  const compactRows = width / Math.max(fontScale, 1) < 350;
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
  const activeEmail = enabled ? user?.phone_or_email : null;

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
    <SafeAreaScreen appearance="reporter" scroll contentContainerStyle={styles.homeScroll} header={
      <ReporterHeader title="Cổng phản ánh dân sinh" rightAction={
        <Pressable onPress={() => router.push(REPORTER_PROFILE)}
          style={({ pressed }) => [styles.profileBtn, pressed && styles.profileBtnPressed]}
          accessibilityRole="button" accessibilityLabel="Hồ sơ tài khoản">
          <MaterialIcons name="person-outline" size={22} color={header.accent} />
        </Pressable>
      } />
    }>
      <View style={styles.homeBody}>
        <View style={styles.actions}>
          <ActionCard icon="add-circle" primary title="Gửi phản ánh"
            description="Ảnh hiện trường · Mô tả · Vị trí"
            onPress={() => { startNewReporterForm(); router.push(REPORTER_REPORT); }}
            testID="reporter-action-report" />
          <ActionCard icon="search" title="Phản ánh của tôi"
            onPress={() => router.push(REPORTER_TRACK)}
            testID="reporter-action-track" />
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
        reports.length > 0 ? <View style={styles.list}>
          {reports.map((report, index) => {
            const routing = report.routingStatus === 'ASSIGNED' ? 'Đã phân tuyến'
              : report.routingStatus === 'UNASSIGNED' ? 'Chưa phân tuyến' : 'Chưa có thông tin phân tuyến';
            return <AnimatedPressable
              key={report.id}
              style={styles.reportTouch}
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
                  <Text numberOfLines={compactRows ? undefined : 2} style={[typography.labelLg, styles.reportDescription]}>{report.description}</Text>
                  <View style={styles.reportFooter}>
                    <DisplayCodeText value={report.id} label={reporterReportCode(report.id, reportIds)} style={[typography.caption, styles.reportDate]} />
                    <Text style={[typography.caption, styles.reportDate]}>{formatDate(report.createdAt)}</Text>
                  </View>
                  <Text style={[typography.caption, styles.reportDate]}>{report.evidence.length} ảnh hiện trường</Text>
                </View>
                <View style={[styles.reportTail, compactRows && styles.compactTail]}>
                  <Text style={[typography.caption, styles.routingValue]}>{routing}</Text>
                  <MaterialIcons name="chevron-right" size={18} color={colors.secondary} accessible={false} />
                </View>
              </View>
            </AnimatedPressable>;
          })}
        </View> : null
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
  description?: string;
  onPress: () => void;
  testID?: string;
}

function ActionCard({ icon, title, description, onPress, testID, primary }: ActionCardProps) {
  const { colors, isDark } = useRoadGuardTheme();
  const styles = isDark ? darkStyles : lightStyles;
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
          {description ? <Text style={[typography.caption, styles.actionDescription, primary && styles.primaryActionText]}>{description}</Text> : null}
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

function createStyles(theme: RoadGuardTheme) {
  const { colors, header, tones } = theme;
  const reporterAppearance = getReporterAppearance(theme);
  const reporterCard = reporterAppearance.card;
  return StyleSheet.create({
    homeScroll: { backgroundColor: colors.background, padding: 0, paddingBottom: 0, flexGrow: 1 },
    homeBody: { flexGrow: 1, backgroundColor: colors.background, paddingHorizontal: spacing.screenMargin, paddingTop: spacing.sm, paddingBottom: spacing.lg },
    profileBtn: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
    profileBtnPressed: { backgroundColor: header.pressed },
    actions: { gap: spacing.sm, marginBottom: spacing.md },
    primaryAction: { backgroundColor: colors.primary, borderColor: colors.primary },
    actionWrapper: {
      borderRadius: radius.lg,
      overflow: 'hidden',
    },
    actionPressed: {
      opacity: 0.85,
    },
    actionCard: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 64,
      padding: spacing.sm + spacing.xs,
      gap: spacing.sm + spacing.xs,
      ...reporterCard,
    },
    actionIcon: {
      width: 40,
      height: 40,
      borderRadius: radius.full,
      backgroundColor: tones.accent.background,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryActionText: { color: colors.onPrimary },
    primaryActionIcon: { backgroundColor: colors.overlay },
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
    ...reporterListStyles(theme),
    reportTail: { width: '33%', flexShrink: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
    routingValue: { color: colors.neutral, flexShrink: 1, textAlign: 'right', fontFamily: 'Roboto-Medium' },
    reportDescription: { color: colors.neutral },
    loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
    reportFooter: {
      columnGap: spacing.xs + 2,
      flexWrap: 'wrap',
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    reportDate: {
      color: colors.secondary,
    },
  });
}

const lightStyles = createStyles(roadGuardThemes.light);
const darkStyles = createStyles(roadGuardThemes.dark);
