import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { readOperatorSnapshot, operatorCachedNotice } from '../../src/api/operatorOfflineCache';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, ImageBackground, useWindowDimensions } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { operatorTaskVisual, OperatorTaskSkeleton } from '../../src/components/drone/OperatorTaskRow';
import { EmptyState } from '../../src/components/EmptyState';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { warmColors as colors, warmTypography as typography, reporterTerrain } from '../../src/design-tokens';
import { useAuthStore } from '../../src/store/auth';
import { listOperatorSurveyTasksReal, type SurveyTaskV2ResponseDto } from '../../src/api/droneApi';
import {
  droneB6MissionKey,
  listDroneMissionsM15,
  type DroneMissionSummaryM15,
} from '../../src/api/droneB6Api';

function missionStateLabel(state: string): string {
  const key = state?.toUpperCase();
  if (key === 'OFFERED' || key === 'ASSIGNED' || key === 'REASSIGNED') return 'Chờ tiếp nhận';
  if (key === 'IN_PROGRESS' || key === 'ACCEPTED') return 'Đang thực hiện';
  if (key === 'NEEDS_SUPPLEMENT' || key === 'SUPPLEMENT_REQUIRED') return 'Cần bổ sung';
  if (key === 'COMPLETED') return 'Hoàn tất';
  if (key === 'DECLINED') return 'Đã từ chối';
  if (key === 'CANCELLED') return 'Đã hủy';
  return 'Đang cập nhật';
}
import { operatorSurveyTypeLabel, operatorTaskDisplayCode, operatorTaskStatusLabel, operatorTaskTargetBand } from '../../src/api/operator-task-view';
import { operatorAppearance } from '../../src/components/drone/appearance';

export default function DroneHomeScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const compact = width < 380;
  const user = useAuthStore((state) => state.user);
  const scope = useOperatorReadScope();
  const loadedScope = useRef<string | null>(null);
  const [dataScope, setDataScope] = useState<string | null>(null);
  const [tasks, setTasks] = useState<SurveyTaskV2ResponseDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const requestSerial = useRef(0);
  const [b6Missions, setB6Missions] = useState<DroneMissionSummaryM15[]>([]);
  const [b6Loading, setB6Loading] = useState(false);
  const [b6Error, setB6Error] = useState<string | null>(null);
  const b6Serial = useRef(0);

  const fetchB6Missions = useCallback(async () => {
    const inScope = scope.capture(), request = ++b6Serial.current;
    const isCurrent = () => inScope() && request === b6Serial.current;
    if (!isCurrent()) return;
    setB6Loading(true);
    setB6Error(null);
    try {
      const page = await listDroneMissionsM15(null, 20);
      if (!isCurrent()) return;
      const deduped = [
        ...new Map(
          (page.items || []).map((item) => [droneB6MissionKey(item.projectId, item.missionId), item]),
        ).values(),
      ];
      setB6Missions(deduped);
    } catch {
      if (!isCurrent()) return;
      // Tuyệt đối không tự fallback âm thầm sang /me/survey-tasks khi B6 lỗi.
      setB6Missions([]);
      setB6Error('Không thể tải danh sách chuyến bay. Vui lòng thử lại.');
    } finally {
      if (isCurrent()) setB6Loading(false);
    }
  }, [scope.capture]);

  const fetchTasks = useCallback(async () => {
    const inScope = scope.capture(), request = ++requestSerial.current;
    const isCurrent = () => inScope() && request === requestSerial.current;
    if (!isCurrent()) return;
    if (loadedScope.current !== scope.key) setTasks([]);
    loadedScope.current = scope.key;
    setDataScope(scope.key);
    setLoading(true);
    setLoadError(null);
    try {
      const page = await readOperatorSnapshot('tasks:', () => listOperatorSurveyTasksReal(null, 50));
      if (!isCurrent()) return;
      setTasks([...new Map((page.items || []).map(item => [item.id.toLowerCase(), item])).values()]);
      setHasMore(!!page.nextCursor);
      setLoadError(operatorCachedNotice(page.cachedAt));
    } catch {
      if (!isCurrent()) return;
      setLoadError('Không thể tải danh sách nhiệm vụ. Vui lòng kiểm tra kết nối.');

    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [scope.key, scope.capture]);

  useFocusEffect(
    useCallback(() => {
      void fetchTasks();
      void fetchB6Missions();
      return () => {
        requestSerial.current++;
        b6Serial.current++;
      };
    }, [fetchTasks, fetchB6Missions]),
  );

  if (!scope.key || dataScope !== scope.key) return <SafeAreaScreen appearance="operator"><Text>Đang tải dữ liệu của phiên hiện tại…</Text></SafeAreaScreen>;

  const ongoingCount = tasks.filter(t => ['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS'].includes(t.status?.toUpperCase())).length;
  const submittedCount = tasks.filter(t => t.status?.toUpperCase() === 'SUBMITTED').length;

  return (
    <SafeAreaScreen appearance="operator" scroll contentContainerStyle={styles.screenContent}>
      <ImageBackground source={require('../../assets/drone/terrain-hero.jpg')} resizeMode="cover" style={styles.hero}>
      <AppHeader subtitle="Phi công hiện trường" variant="operatorHero" />
      <View style={[styles.greetingHeader, compact && styles.compactGreeting]}>
        <Text style={styles.greetingMeta}>Xin chào,</Text>
        <Text style={[styles.greetingName, compact && styles.compactName]}>{user?.full_name?.trim() || 'Phi công'}</Text>
      </View>
      </ImageBackground>
      <View style={[styles.overview, compact && styles.compactOverview]}>
      <View style={styles.metrics}>
        {[
          { key: 'loaded', count: tasks.length, label: 'Đã tải', icon: 'download' as const, color: colors.accentText, background: colors.accentSoft },
          { key: 'ongoing', count: ongoingCount, label: 'Đang thực hiện', icon: 'autorenew' as const, color: colors.warning, background: `${colors.warning}0D` },
          { key: 'submitted', count: submittedCount, label: 'Đã nộp', icon: 'check-circle' as const, color: colors.success, background: `${colors.success}0D` },
        ].map(metric => (
          <View key={metric.key} style={[styles.metricColumn, { borderLeftColor: metric.color, backgroundColor: metric.background }, compact && styles.compactMetric]}>
            <View style={styles.metricTopRow}><MaterialIcons name={metric.icon} size={compact ? 18 : 20} color={metric.color} accessible={false} />
            <Text testID={`operator-kpi-${metric.key}`} style={[styles.metricNumber, compact && styles.compactMetricNumber, { color: metric.color }]}>{metric.count}{''}</Text></View>
            <Text style={[styles.metricLabel, compact && styles.compactMetricLabel]}>{metric.label}</Text>
          </View>
        ))}
      </View>
      {hasMore ? <Text style={styles.pageNote}>Số liệu của trang đầu đã tải.</Text> : null}
      </View>
      {/* Section Tasks */}
      <View style={styles.sectionHeader}>
        <View style={styles.sectionHeading}>
          <Text style={[typography.titleMd, styles.sectionTitle]}>Nhiệm vụ khảo sát</Text>
          {loading && tasks.length > 0 ? <ActivityIndicator size="small" color={colors.brandGold} accessibilityLabel="Đang cập nhật nhiệm vụ" /> : null}
        </View>
        <AnimatedPressable
          onPress={() => router.push('/(drone)/requests')}
          accessibilityRole="button"
          accessibilityLabel="Xem tất cả nhiệm vụ khảo sát"
          android_ripple={{ color: colors.accentSoft }}
          pressedScale={0.98}
          style={styles.seeAllPress}
        >
          <Text style={[typography.caption, styles.seeAll]}>Xem tất cả</Text>
          <MaterialIcons name="chevron-right" size={16} color={colors.primaryDark} />
        </AnimatedPressable>
      </View>

      {/* Tasks List */}
      {loadError && tasks.length > 0 ? <View style={styles.errorCard}><Text accessibilityRole="alert" style={styles.errorText}>{loadError}</Text></View> : null}
      {loading && tasks.length === 0 ? (
        <OperatorTaskSkeleton />
      ) : loadError && tasks.length === 0 ? (
        <EmptyState
          icon="error-outline"
          title="Không tải được dữ liệu"
          message={loadError}
          actionLabel="Thử lại"
          onAction={() => void fetchTasks()}
        />
      ) : tasks.length === 0 ? (
        <EmptyState
          icon="flight-takeoff"
          title="Chưa có nhiệm vụ"
          message="Bạn chưa có nhiệm vụ khảo sát nào được giao trên hệ thống."
          actionLabel="Tải lại"
          onAction={() => void fetchTasks()}
        />
      ) : (
        <View style={styles.taskList}>
          {tasks.slice(0, 5).map(task => <OperatorTaskRow key={task.id} task={task} peerIds={tasks.map(item => item.id)}
            onPress={() => router.push({ pathname: '/(drone)/request-detail', params: { taskId: task.id, code: operatorTaskDisplayCode(task.id) } })} />)}
        </View>
      )}

      {/* Chuyến bay khảo sát (theo mẫu preview 2028–2035) */}
      <View style={styles.sectionHeader}>
        <View style={styles.sectionHeading}>
          <Text style={[typography.titleMd, styles.sectionTitle]}>Chuyến bay khảo sát</Text>
          {b6Loading ? <ActivityIndicator size="small" color={colors.brandGold} accessibilityLabel="Đang tải chuyến bay" /> : null}
        </View>
        <View style={styles.b6HeaderActions}>
          <AnimatedPressable
            testID="b6-home-refresh"
            onPress={() => void fetchB6Missions()}
            accessibilityRole="button"
            accessibilityLabel="Làm mới chuyến bay"
            android_ripple={{ color: colors.accentSoft }}
            pressedScale={0.98}
            style={styles.b6IconPress}
          >
            <MaterialIcons name="refresh" size={18} color={colors.primaryDark} />
          </AnimatedPressable>
          <AnimatedPressable
            testID="open-b6-missions"
            onPress={() => router.push({ pathname: '/(drone)/requests', params: { mode: 'b6' } })}
            accessibilityRole="button"
            accessibilityLabel="Xem danh sách chuyến bay"
            android_ripple={{ color: colors.accentSoft }}
            pressedScale={0.98}
            style={styles.seeAllPress}
          >
            <Text style={[typography.caption, styles.seeAll]}>Danh sách chuyến</Text>
            <MaterialIcons name="chevron-right" size={16} color={colors.primaryDark} />
          </AnimatedPressable>
        </View>
      </View>

      {b6Error ? (
        <View style={styles.b6ErrorCard}>
          <Text accessibilityRole="alert" style={styles.errorText}>{b6Error}</Text>
          <AnimatedPressable
            testID="b6-home-retry"
            onPress={() => void fetchB6Missions()}
            accessibilityRole="button"
            accessibilityLabel="Thử lại tải chuyến bay"
            android_ripple={{ color: colors.accentSoft }}
            pressedScale={0.98}
            style={styles.b6RetryBtn}
          >
            <Text style={styles.b6RetryText}>Thử lại</Text>
          </AnimatedPressable>
        </View>
      ) : b6Missions.length > 0 ? (
        <View style={styles.taskList}>
          <View style={styles.b6ProgressCard}>
            <Text style={[typography.caption, styles.sectionTitle]}>Tiến độ hôm nay</Text>
            <Text style={styles.segmentText}>
              {`${b6Missions.filter((m) => m.state?.toUpperCase() === 'COMPLETED').length}/${b6Missions.length} chuyến đạt độ phủ`}
            </Text>
          </View>
          {b6Missions.slice(0, 5).map((mission, idx) => {
            const compositeKey = droneB6MissionKey(mission.projectId, mission.missionId);
            const stateLabel = missionStateLabel(mission.state);
            const title = mission.routeName?.trim() || 'Tuyến khảo sát';
            return (
              <AnimatedPressable
                key={compositeKey}
                testID={`b6-home-mission-${mission.projectId}-${mission.missionId}`}
                onPress={() =>
                  router.push({
                    pathname: '/(drone)/request-detail',
                    params: { projectId: mission.projectId, missionId: mission.missionId, mode: 'b6' },
                  })
                }
                style={styles.taskCard}
                pressedScale={0.985}
                android_ripple={{ color: colors.accentSoft }}
                accessibilityRole="button"
                accessibilityLabel={`Chuyến bay ${idx + 1}, ${title}, ${stateLabel}`}
              >
                <View style={styles.taskBody}>
                  <View style={styles.taskMetadata}>
                    <Text style={styles.taskCode}>{`Chuyến #${idx + 1}`}</Text>
                    <View style={[styles.statusChip, { backgroundColor: colors.surfaceAlt }]}>
                      <Text style={[styles.statusText, { color: colors.primaryDark }]}>{stateLabel}</Text>
                    </View>
                  </View>
                  <View style={styles.taskHeading}>
                    <Text style={styles.taskTitle}>{title}</Text>
                    <MaterialIcons name="chevron-right" size={22} color={colors.primary} accessible={false} />
                  </View>
                  {mission.projectName?.trim() ? (
                    <Text style={styles.segmentText} numberOfLines={1}>Dự án: {mission.projectName}</Text>
                  ) : null}
                  <Text style={styles.segmentText}>{`${mission.legs.length} chặng bay`}</Text>
                </View>
              </AnimatedPressable>
            );
          })}
        </View>
      ) : !b6Loading ? (
        <View style={styles.b6EmptyCard}>
          <Text style={styles.segmentText}>Chưa có chuyến bay nào được giao.</Text>
        </View>
      ) : null}
    </SafeAreaScreen>
  );
}

// Home-only presentation; shared task rows and every navigation callback stay unchanged.
export function OperatorTaskRow({ task, onPress, peerIds = [] }: { task: SurveyTaskV2ResponseDto; onPress: () => void; peerIds?: readonly string[] }) {
  const code = operatorTaskDisplayCode(task.id, null, peerIds);
  const label = operatorTaskStatusLabel(task.status);
  const visual = operatorTaskVisual(task.status);
  const segments = task.scope?.reduce((count, scope) => count + (scope.segmentIds?.length ?? 0), 0) ?? 0;
  return <AnimatedPressable onPress={onPress} style={styles.taskCard} pressedScale={0.985}
    android_ripple={{ color: colors.accentSoft }} accessibilityRole="button"
    accessibilityLabel={`Xem nhiệm vụ ${code}, ${operatorSurveyTypeLabel(task.surveyType)}, ${label}`}>
    <View style={styles.taskBody}>
      <View style={styles.taskMetadata}>
        <Text style={styles.taskCode}>Mã {code}</Text>
      <View style={[styles.statusChip, { backgroundColor: visual.background }]}>
        <View accessible={false} style={[styles.statusDot, { backgroundColor: visual.rail }]} />
        <Text style={[styles.statusText, { color: visual.ink }]}>{label}</Text>
      </View>
      </View>
      <View style={styles.taskHeading}>
        <Text style={styles.taskTitle}>{operatorSurveyTypeLabel(task.surveyType)}</Text>
        <MaterialIcons name="chevron-right" size={22} color={colors.primary} accessible={false} />
      </View>
      {task.projectName?.trim() ? <Text style={styles.segmentText} numberOfLines={2}>Dự án: {task.projectName}</Text> : null}
      <View style={styles.taskScopeRow}>
        <Text style={styles.segmentText}>{operatorTaskTargetBand(task)} · {segments} phân đoạn</Text>
      </View>
    </View>
  </AnimatedPressable>;
}

// Operator presentation reuses the approved warm tokens.
const premium = { navy: colors.neutral, muted: colors.secondary, line: colors.border, soft: colors.shell, onNavy: colors.secondary };
const styles = StyleSheet.create({
  screenContent: { padding: 0 },
  hero: { backgroundColor: reporterTerrain.header, borderBottomLeftRadius: 20, borderBottomRightRadius: 20, overflow: 'hidden' },
  compactGreeting: { minHeight: 136, paddingHorizontal: 12, paddingTop: 16 },
  compactName: { fontSize: 24, lineHeight: 32 },
  compactOverview: { marginHorizontal: 12, marginTop: 12, marginBottom: 12 },
  compactMetric: { padding: 8, gap: 4, minHeight: 80 },
  compactMetricNumber: { fontSize: 24, lineHeight: 30 },
  compactMetricLabel: { fontSize: 11, lineHeight: 16 },
  overview: { marginHorizontal: 16, marginTop: 16, marginBottom: 16, gap: 8 },
  greetingHeader: { gap: 4, padding: 16, paddingTop: 24, minHeight: 160 },
  greetingName: { ...typography.headlineLg, color: reporterTerrain.onHeader },
  greetingMeta: { ...typography.caption, lineHeight: 20, color: reporterTerrain.onHeaderMuted },
  metricTopRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  metrics: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  metricColumn: { flex: 1, minWidth: 0, gap: 4, padding: 12, minHeight: 88, borderRadius: 12, borderWidth: 1, borderColor: colors.border, borderLeftWidth: 2, backgroundColor: colors.shell },
  metricNumber: { fontFamily: 'Roboto-Medium', fontSize: 26, fontWeight: '500', lineHeight: 34, color: colors.neutral, fontVariant: ['tabular-nums'] },
  metricLabel: { ...typography.caption, lineHeight: 18, minHeight: 36, alignSelf: 'stretch', color: colors.neutral },
  pageNote: { ...typography.caption, lineHeight: 18, color: premium.onNavy },
  sectionHeader: { marginHorizontal: 16, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 },
  sectionTitle: { color: premium.navy, fontWeight: '500' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  errorCard: { ...operatorAppearance.card, padding: 12, marginBottom: 12 },
  errorText: { ...typography.bodyMd, color: colors.secondary },
  seeAllPress: { minHeight: 48, minWidth: 48, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'transparent', flexDirection: 'row', alignItems: 'center', gap: 4, overflow: 'hidden' },
  seeAll: { ...typography.caption, color: colors.primaryDark },
  taskList: { gap: 12, paddingHorizontal: 16, paddingBottom: 24 },
  taskCard: { minHeight: 48, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: premium.line, overflow: 'hidden' },
  taskBody: { padding: 12, gap: 8 },
  taskMetadata: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, justifyContent: 'space-between' },
  taskCode: { ...typography.caption, fontFamily: 'Roboto-Medium', color: premium.navy, backgroundColor: premium.soft, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, lineHeight: 18 },
  taskHeading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  taskTitle: { ...typography.titleMd, fontWeight: '500', color: premium.navy, lineHeight: 24, flex: 1, minWidth: 0 },
  taskScopeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, maxWidth: '100%' },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { ...typography.caption, lineHeight: 18, flexShrink: 1 },
  segmentText: { ...typography.caption, color: premium.muted, lineHeight: 18 },
  b6Badge: { ...typography.caption, color: colors.primaryDark, backgroundColor: colors.accentSoft, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  b6HeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  b6IconPress: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, overflow: 'hidden' },
  b6ErrorCard: { ...operatorAppearance.card, marginHorizontal: 16, padding: 12, marginBottom: 16, gap: 8 },
  b6RetryBtn: { alignSelf: 'flex-start', minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 10, backgroundColor: colors.accentSoft },
  b6RetryText: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.primaryDark },
  b6EmptyCard: { marginHorizontal: 16, marginBottom: 24, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  b6ProgressCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.shell },
});
