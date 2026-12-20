import { operatorCachedNotice, readOperatorSnapshot, type SavedSurveyWork } from '../../src/api/operatorOfflineCache';
import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { DroneSheet } from '../../src/components/drone/DroneSheet';
import { Card } from '../../src/components/Card';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { EmptyState } from '../../src/components/EmptyState';
import { DRONE_REQUESTS, DRONE_REQUEST_DETAIL, DRONE_SURVEY_MAP } from '../../src/constants/routes';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { validateSurveyTask, getOperatorSurveyTaskDetailReal, operatorSurveyStatusLabel, type OperatorSurveyTask } from '../../src/api/droneApi';
import {
  readPendingSurveyResponse,
  respondToSurveyTask,
  surveyResponseAvailable,
  surveyResponseHttpStatus,
  surveyTaskCanRespond,
} from '../../src/api/droneSurveyResponse';
import { useAuthStore } from '../../src/store/auth';
import { SurveyDatasetPanel } from '../../src/components/drone/SurveyDatasetPanel';
import { displayCode } from '../../src/utils/display-code';

function formatOptionalDateTime(iso: string | null | undefined, emptyText: string): string {
  if (!iso) return emptyText;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return emptyText;
  const timeZone = 'Asia/Ho_Chi_Minh';
  const date = parsed.toLocaleDateString('vi-VN', { timeZone });
  const time = parsed.toLocaleTimeString('vi-VN', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `${date} ${time}`;
}

export default function DroneRequestDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<SurveyDetailRouteParams>();
  const { projectId, surveyTaskId } = params;
  if (typeof projectId === 'string' && projectId && typeof surveyTaskId === 'string' && surveyTaskId &&
      !['missionId', 'legId', 'recoveryLegId', 'uploadTargetId'].some(key => key in params)) {
    return <SurveyTaskDetail params={{ projectId, surveyTaskId }} />;
  }
  const showList = () => router.replace(DRONE_REQUESTS);
  return (
    <SafeAreaScreen appearance="operator" header={
      <AppHeader title="Chi tiết chuyến bay" subtitle="" variant="operatorCompact" showBack onBack={showList} />
    }>
      <EmptyState icon="flight" title="Liên kết chuyến bay không còn khả dụng"
        message="Mở chuyến bay từ danh sách hiện tại." actionLabel="Mở danh sách" onAction={showList} />
    </SafeAreaScreen>
  );
}

type SurveyDetailRouteParams = { projectId?: string; surveyTaskId?: string };

function SurveyTaskDetail({ params }: { params: SurveyDetailRouteParams & { projectId: string; surveyTaskId: string } }) {
  const router = useRouter();
  const { projectId, surveyTaskId } = params;
  const hasSurveyTask = Boolean(projectId && surveyTaskId);
  const surveyScope = useOperatorReadScope(hasSurveyTask ? `survey-v2:${projectId}:${surveyTaskId}` : '');
  const actorId = useAuthStore(state => state.user?.id ?? '');
  const [surveyResult, setSurveyResult] = useState<{
    key: string; work?: SavedSurveyWork | null; cachedAt?: string | null; data?: OperatorSurveyTask; etag?: string | null; error?: { message: string; canRetry: boolean };
  } | null>(null);
  const [surveyResponse, setSurveyResponse] = useState<{
    key: string; pending?: boolean; replayEtag?: string | null; busy?: boolean; ready?: boolean; message?: string;
  } | null>(null);
  const [surveyDecline, setSurveyDecline] = useState<{ key: string; reason: string } | null>(null);
  const surveyRead = useRef<AbortController | null>(null);
  const surveyFocus = useRef<AbortController | null>(null);
  const surveyAction = useRef<object | null>(null);
  const loadSurveyTask = useCallback(async () => {
    const inScope = surveyScope.capture();
    if (!hasSurveyTask || !surveyScope.key || !inScope()) return;
    const key = surveyScope.key;
    surveyRead.current?.abort();
    const controller = new AbortController();
    surveyRead.current = controller;
    const isCurrent = () => inScope() && !controller.signal.aborted;
    setSurveyResult(null);
    try {
      const { data, etag, cachedAt, work } = await readOperatorSnapshot(
        'survey-detail:' + projectId + ':' + surveyTaskId,
        () => getOperatorSurveyTaskDetailReal({ actorId, isCurrent }, projectId, surveyTaskId, controller.signal),
        isCurrent,
      );
      validateSurveyTask(data, actorId);
      if (data.id.toLowerCase() !== surveyTaskId.toLowerCase() ||
          data.projectId.toLowerCase() !== projectId.toLowerCase()) throw new Error('survey_task_scope_invalid');
      if (isCurrent()) setSurveyResult({ key, data, etag, cachedAt, work });
    } catch (error) {
      if (!isCurrent()) return;
      const status = (error as { response?: { status?: number } })?.response?.status;
      const denied = status === 401 || status === 403 || status === 404;
      setSurveyResult({ key, error: {
        message: denied ? 'Nhiệm vụ không còn khả dụng trong phiên này.' : 'Không tải được chi tiết chuyến bay. Vui lòng thử lại.',
        canRetry: !denied,
      } });
    }
  }, [actorId, projectId, hasSurveyTask, surveyScope.capture, surveyScope.key, surveyTaskId]);
  const surveyAuthority = useCallback(() => {
    const scopeKey = surveyScope.key;
    const focus = surveyFocus.current;
    const inScope = surveyScope.capture();
    if (!hasSurveyTask || !focus || !scopeKey || !inScope()) return null;
    return { actorId, projectId, taskId: surveyTaskId, scopeKey,
      signal: focus.signal, isCurrent: () => surveyFocus.current === focus && inScope() };
  }, [actorId, projectId, hasSurveyTask, surveyScope.capture, surveyScope.key, surveyTaskId]);
  useFocusEffect(useCallback(() => {
    if (!hasSurveyTask) return;
    const focus = new AbortController();
    surveyFocus.current = focus;
    setSurveyResponse(null);
    setSurveyDecline(null);
    void loadSurveyTask();
    const authority = surveyAuthority();
    if (authority && surveyResponseAvailable) {
      const key = authority.scopeKey;
      void readPendingSurveyResponse(authority).then(pending => {
        if (authority.isCurrent()) setSurveyResponse({ key, ready: true, pending: !!pending, replayEtag: pending?.replayEtag });
      }).catch(() => {
        if (authority.isCurrent()) setSurveyResponse({ key, message: 'Không đọc được phản hồi đã lưu trên thiết bị.' });
      });
    }
    return () => {
      focus.abort();
      surveyFocus.current = null;
      surveyRead.current?.abort();
    };
  }, [hasSurveyTask, loadSurveyTask, surveyAuthority]));

  async function handleSurveyResponse(operation?: 'accept' | 'decline') {
    const authority = surveyAuthority();
    if (!authority || surveyAction.current) return;
    const key = authority.scopeKey;
    const current = surveyResult?.key === key ? surveyResult : null;
    const response = surveyResponse?.key === key ? surveyResponse : null;
    if (!current || current.cachedAt || current.error?.canRetry || !response?.ready) return;
    let etag: string | undefined;
    if (operation) {
      if (response.pending || !current?.data || !surveyTaskCanRespond(current.data, current.etag)) return;
      etag = current.etag;
    } else if (!response.pending || !response.replayEtag) {
      return;
    }
    const reason = surveyDecline?.key === key ? surveyDecline.reason.trim() : '';
    if (operation === 'decline' && (!reason || reason.length > 1000)) return;
    const action = {};
    surveyAction.current = action;
    setSurveyResponse({ ...response, busy: true, message: undefined });
    setSurveyDecline(null);
    try {
      const receipt = await respondToSurveyTask(authority, operation && etag
        ? { operation, etag, reason }
        : undefined);
      if (!authority.isCurrent()) return;
      setSurveyResult({ key, ...receipt });
      setSurveyResponse({ key, ready: true });
    } catch (error) {
      if (!authority.isCurrent()) return;
      const status = surveyResponseHttpStatus(error);
      const denied = status === 401 || status === 403 || status === 404;
      if (denied) setSurveyResult({ key, error: { canRetry: false, message: 'Nhiệm vụ không còn khả dụng trong phiên này.' } });
      const checked = await readPendingSurveyResponse(authority).then(pending => ({ pending }), () => null);
      if (!authority.isCurrent()) return;
      const pending = checked?.pending;
      const stale = status === 409 || status === 412 || status === 428 ||
        (error instanceof Error && error.message === 'survey_response_stale');
      const pendingMessage = denied
        ? 'Chưa xác nhận được phản hồi trước đó. Phản hồi vẫn được lưu trên thiết bị.'
        : 'Chưa xác nhận được phản hồi. Hãy kiểm tra trạng thái chuyến bay trước khi thử lại.';
      setSurveyResponse({ key, ready: !!checked, pending: !!pending, replayEtag: pending?.replayEtag, message: !checked
        ? 'Không đọc được phản hồi đã lưu trên thiết bị.'
        : pending ? pendingMessage : denied ? undefined : stale
          ? 'Thông tin chuyến bay đã thay đổi. Vui lòng kiểm tra lại trước khi gửi.'
          : 'Không gửi được phản hồi. Vui lòng thử lại.' });
      if (!denied && (stale || pending)) void loadSurveyTask();
    } finally {
      if (surveyAction.current === action) surveyAction.current = null;
    }
  }

  const handleBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(DRONE_REQUESTS);
  };

  const result = surveyResult?.key === surveyScope.key ? surveyResult : null;
  const response = surveyResponse?.key === surveyScope.key ? surveyResponse : null;
  const decline = surveyDecline?.key === surveyScope.key ? surveyDecline : null;
  const awaitingResponse = Boolean(result?.data && surveyTaskCanRespond(result.data, result.etag));
  const canRespond = Boolean(!result?.cachedAt && awaitingResponse &&
    response?.ready && !response.pending);
  return (
    <SafeAreaScreen appearance="operator" scroll header={
      <AppHeader title="Chi tiết chuyến bay" subtitle="" variant="operatorCompact" showBack onBack={handleBack} />
    }>
      {!hasSurveyTask || !surveyScope.key ? (
        <EmptyState icon="error-outline" title="Không đọc được chuyến bay"
          message="Vui lòng quay lại danh sách để chọn chuyến bay trong phiên hiện tại."
          actionLabel="Quay lại danh sách" onAction={handleBack} />
      ) : result?.error ? (
        <EmptyState icon="error-outline" title="Không đọc được chuyến bay" message={result.error.message}
          actionLabel={result.error.canRetry ? 'Thử lại' : 'Quay lại danh sách'}
          onAction={result.error.canRetry ? () => void loadSurveyTask() : handleBack} />
      ) : result?.data ? (
        <>
        <Card style={[styles.heroCard, styles.surveyHeroCard]}>
          <View style={styles.surveyOverview}>
            <View style={styles.headerTitleRow}>
              <Text style={styles.taskCodeLabel}>Mã nhiệm vụ · {displayCode(result.data.id)}</Text>
              <View style={styles.statusChip}>
                <Text style={styles.statusChipText}>{operatorSurveyStatusLabel(result.data.status)}</Text>
              </View>
            </View>
            <Text accessibilityRole="header" style={styles.surveyRouteTitle}>{result.data.projectName?.trim() || 'Chuyến bay khảo sát'}</Text>
            <View style={styles.surveyFactsBox}>
              <View style={styles.surveyFactRow}>
                <Text style={styles.techLabel}>Hạn hoàn thành</Text>
                <Text style={styles.techValue}>{formatOptionalDateTime(result.data.dueAt, 'Chưa có hạn')}</Text>
              </View>
            </View>
          </View>
          {canRespond && (
            <View style={styles.surveyActionGap}>
              <AnimatedPressable testID="survey-accept-task" accessibilityRole="button" disabled={response?.busy}
                onPress={() => void handleSurveyResponse('accept')} style={styles.surveyPrimaryBtn}>
                <Text style={styles.surveyPrimaryBtnText}>{response?.busy ? 'Đang gửi…' : 'Nhận chuyến bay'}</Text>
              </AnimatedPressable>
              <AnimatedPressable testID="survey-open-decline" accessibilityRole="button" disabled={response?.busy}
                onPress={() => setSurveyDecline({ key: result.key, reason: '' })} style={styles.surveySecondaryBtn}>
                <Text style={styles.surveySecondaryBtnText}>Từ chối chuyến bay</Text>
              </AnimatedPressable>
            </View>
          )}
          {result.cachedAt ? (
            <View style={styles.surveyActionGap}>
              <Text style={styles.techNote}>{operatorCachedNotice(result.cachedAt)}</Text>
              {result.work && (
                <>
                  <Text style={styles.techValue}>Gói công việc · {result.work.segmentCount} đoạn</Text>
                  <Text style={styles.techNote}>{result.work.bands.map(band =>
                    band === 'SURFACE' ? 'Mặt đường' : band === 'LEFT_EDGE' ? 'Mép trái' : 'Mép phải').join(' · ')}</Text>
                  {result.work.access && <Text style={styles.techNote}>
                    Điểm tiếp cận · {result.work.access[1]}, {result.work.access[0]}
                  </Text>}
                  <Text style={styles.techNote}>{operatorCachedNotice(result.work.cachedAt ?? null)}</Text>
                </>
              )}
              <Text style={styles.techNote}>Kết nối mạng để xem bản đồ tuyến bay.</Text>
            </View>
          ) : (
            <View style={styles.surveyActionGap}>
              <AnimatedPressable testID="survey-open-map" accessibilityRole="button"
                onPress={() => {
                  if (surveyAuthority()?.isCurrent()) router.push({ pathname: DRONE_SURVEY_MAP,
                    params: { projectId: result.data!.projectId, surveyTaskId: result.data!.id } });
                }} style={styles.surveySecondaryBtn}>
                <Text style={styles.surveySecondaryBtnText}>Bản đồ tuyến bay</Text>
              </AnimatedPressable>
              {!result.data.supplementTaskId ? null : (
                <AnimatedPressable accessibilityRole="button" testID="survey-open-supplement"
                  onPress={() => {
                    const child = result.data?.supplementTaskId;
                    if (child && surveyAuthority()?.isCurrent()) router.push({ pathname: DRONE_REQUEST_DETAIL,
                      params: { projectId, surveyTaskId: child } });
                  }} style={styles.surveySecondaryBtn}>
                  <Text style={styles.surveySecondaryBtnText}>Mở nhiệm vụ bổ sung</Text>
                </AnimatedPressable>
              )}
            </View>
          )}
        </Card>
        {!result.cachedAt && <SurveyDatasetPanel key={result.key} authorize={surveyAuthority} etag={result.etag ?? null}
          writable={result.data.status === 'ACCEPTED' || result.data.status === 'IN_PROGRESS'}
          onSubmitted={() => void loadSurveyTask()} />}
        </>
      ) : (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[typography.caption, styles.loadingText]}>Đang đọc chi tiết chuyến bay…</Text>
        </View>
      )}
      {result && !result.cachedAt && !result.error?.canRetry && response?.ready && response.pending && response.replayEtag && (
        <AnimatedPressable testID="survey-reconcile-response" accessibilityRole="button" disabled={response.busy}
          onPress={() => void handleSurveyResponse()} style={styles.surveySecondaryBtn}>
          <Text style={styles.surveySecondaryBtnText}>{response.busy ? 'Đang đối soát…' : 'Đối soát phản hồi'}</Text>
        </AnimatedPressable>
      )}
      {(response?.message || response?.pending) && (
        <Text accessibilityRole="alert" style={styles.techNote}>
          {response.message ?? 'Chưa xác nhận được phản hồi trước đó.'}
        </Text>
      )}
      {canRespond && decline && (
        <DroneSheet title="Từ chối chuyến bay" testID="survey-decline-sheet" onClose={() => setSurveyDecline(null)}>
          <Text style={styles.techNote}>Lý do từ chối</Text>
          <TextInput testID="survey-decline-reason" value={decline.reason}
            onChangeText={reason => setSurveyDecline({ key: decline.key, reason })}
            maxLength={1000} accessibilityLabel="Lý do từ chối" placeholder="Nhập lý do từ chối"
            placeholderTextColor={colors.secondary} multiline style={styles.surveyInput} />
          <AnimatedPressable testID="survey-decline-task" accessibilityRole="button"
            disabled={response?.busy || !decline.reason.trim()} onPress={() => void handleSurveyResponse('decline')}
            style={styles.surveyPrimaryBtn}>
            <Text style={styles.surveyPrimaryBtnText}>Xác nhận từ chối</Text>
          </AnimatedPressable>
        </DroneSheet>
      )}
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  loading: { alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xl, gap: spacing.sm },
  loadingText: { color: colors.secondary },
  heroCard: { ...operatorAppearance.card, borderRadius: 16, borderColor: colors.border, marginBottom: 12, padding: 16 },
  codeLabel: { color: colors.neutral, fontFamily: 'Roboto-Medium', fontVariant: ['tabular-nums'], backgroundColor: colors.shell, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5, overflow: 'hidden', lineHeight: 18 },
  techLabel: { ...typography.caption, color: colors.secondary, lineHeight: 20, flexBasis: 124, flexGrow: 1 },
  techValue: { ...typography.bodyMd, color: colors.neutral, lineHeight: 22, flexBasis: 156, flexGrow: 1, flexShrink: 1, fontVariant: ['tabular-nums'] },
  techNote: { ...typography.caption, color: colors.secondary, lineHeight: 20 },
  surveyActionGap: { gap: 10, marginTop: 8 },
  surveyInput: { ...typography.bodyMd, minHeight: 82, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, color: colors.neutral, backgroundColor: colors.shell, textAlignVertical: 'top' },
  surveyPrimaryBtn: { minHeight: 48, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  surveyPrimaryBtnText: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.onPrimary },
  surveySecondaryBtn: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.shell, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  surveySecondaryBtnText: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.neutral },
  surveyHeroCard: { padding: 0, borderRadius: 22, overflow: 'hidden' },
  surveyOverview: { padding: 15, gap: 10 },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  taskCodeLabel: { ...typography.caption, color: colors.neutral, fontFamily: 'Roboto-Medium', fontVariant: ['tabular-nums'], flexShrink: 1 },
  statusChip: { alignSelf: 'flex-start', backgroundColor: colors.shell, borderRadius: radius.full, paddingHorizontal: 9, paddingVertical: 5 },
  statusChipText: { ...typography.caption, color: colors.neutral, flexShrink: 1 },
  surveyRouteTitle: { ...typography.labelLg, color: colors.neutral },
  surveyFactsBox: { gap: 0 },
  surveyFactRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', paddingVertical: 9, columnGap: 8, rowGap: 4,
    borderBottomWidth: 1, borderBottomColor: colors.border },
});
