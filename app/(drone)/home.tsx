import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import React, { useCallback, useMemo, useRef, useState } from 'react';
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
import type { SurveyTaskV2ResponseDto } from '../../src/api/droneApi';
import {
  droneB6MissionKey,
  listDroneMissionsM15,
  type DroneMissionSummaryM15,
} from '../../src/api/droneB6Api';
import {
  operatorSurveyTypeLabel,
  operatorTaskDisplayCode,
  operatorTaskStatusLabel,
  operatorTaskTargetBand,
} from '../../src/api/operator-task-view';
import { operatorAppearance } from '../../src/components/drone/appearance';

type HomeScopeFilter =
  | { kind: 'all' }
  | { kind: 'gap' }
  | { kind: 'waiting' }
  | { kind: 'nodue' }
  | { kind: 'date'; dayKey: string };

const WEEKDAYS_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

function toLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseMissionDayKey(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return toLocalDayKey(parsed);
}

function startOfWeekMonday(base: Date): Date {
  const copy = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const day = copy.getDay(); // 0 = Sun, 1 = Mon, ...
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function addDays(base: Date, days: number): Date {
  const copy = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function formatMonthYear(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `Tháng ${m}/${date.getFullYear()}`;
}

function formatShortDay(dayKey: string): string {
  const parts = dayKey.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dayKey;
}

function isWaitingState(state: string): boolean {
  const key = state?.toUpperCase();
  return key === 'OFFERED' || key === 'ASSIGNED' || key === 'REASSIGNED';
}

function isGapState(state: string): boolean {
  const key = state?.toUpperCase();
  return key === 'NEEDS_SUPPLEMENT' || key === 'SUPPLEMENT_REQUIRED' || key === 'COVERAGE_GAP';
}

function isTerminalOtherState(state: string): boolean {
  const key = state?.toUpperCase();
  return key === 'COMPLETED' || key === 'DECLINED' || key === 'CANCELLED';
}

function missionStateLabel(state: string): string {
  const key = state?.toUpperCase();
  if (key === 'OFFERED' || key === 'ASSIGNED' || key === 'REASSIGNED') return 'Chờ tiếp nhận';
  if (key === 'IN_PROGRESS' || key === 'ACCEPTED' || key === 'CHECKING') return 'Đang thực hiện';
  if (key === 'NEEDS_SUPPLEMENT' || key === 'SUPPLEMENT_REQUIRED' || key === 'COVERAGE_GAP') return 'Cần bổ sung';
  if (key === 'COMPLETED') return 'Hoàn tất';
  if (key === 'DECLINED') return 'Đã từ chối';
  if (key === 'CANCELLED') return 'Đã hủy';
  return 'Đang cập nhật';
}

function missionStateTone(state: string): { bg: string; ink: string } {
  const key = state?.toUpperCase();
  if (key === 'COMPLETED') return { bg: `${colors.success}14`, ink: colors.success };
  if (key === 'NEEDS_SUPPLEMENT' || key === 'SUPPLEMENT_REQUIRED' || key === 'COVERAGE_GAP') {
    return { bg: `${colors.warning}1A`, ink: colors.warning };
  }
  if (key === 'OFFERED' || key === 'ASSIGNED' || key === 'REASSIGNED') {
    return { bg: colors.accentSoft, ink: colors.accentText };
  }
  return { bg: colors.surfaceAlt, ink: colors.primaryDark };
}

export default function DroneHomeScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const compact = width < 380;
  const user = useAuthStore((state) => state.user);
  const scope = useOperatorReadScope();
  const loadedScope = useRef<string | null>(null);
  const [dataScope, setDataScope] = useState<string | null>(null);
  const [b6Missions, setB6Missions] = useState<DroneMissionSummaryM15[]>([]);
  const [b6Loading, setB6Loading] = useState(true);
  const [b6Error, setB6Error] = useState<string | null>(null);
  const b6Serial = useRef(0);

  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => toLocalDayKey(today), [today]);
  const [weekStart, setWeekStart] = useState<Date>(() => startOfWeekMonday(today));
  const [scopeFilter, setScopeFilter] = useState<HomeScopeFilter>({ kind: 'all' });

  const fetchB6Missions = useCallback(async () => {
    const inScope = scope.capture();
    const request = ++b6Serial.current;
    const isCurrent = () => inScope() && request === b6Serial.current;
    if (!isCurrent()) return;
    if (loadedScope.current !== scope.key) setB6Missions([]);
    loadedScope.current = scope.key;
    setDataScope(scope.key);
    setB6Loading(true);
    setB6Error(null);
    try {
      const page = await listDroneMissionsM15(null, 50);
      if (!isCurrent()) return;
      const deduped = [
        ...new Map(
          (page.items || []).map((item) => [droneB6MissionKey(item.projectId, item.missionId), item]),
        ).values(),
      ];
      setB6Missions(deduped);
    } catch {
      if (!isCurrent()) return;
      setB6Missions([]);
      setB6Error('Không thể tải danh sách chuyến bay. Vui lòng thử lại.');
    } finally {
      if (isCurrent()) setB6Loading(false);
    }
  }, [scope.key, scope.capture]);

  useFocusEffect(
    useCallback(() => {
      void fetchB6Missions();
      return () => {
        b6Serial.current++;
      };
    }, [fetchB6Missions]),
  );

  const weekDays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, idx) => {
        const date = addDays(weekStart, idx);
        const dayKey = toLocalDayKey(date);
        return {
          idx,
          label: WEEKDAYS_SHORT[idx],
          dayNum: String(date.getDate()).padStart(2, '0'),
          dayKey,
          isToday: dayKey === todayKey,
        };
      }),
    [weekStart, todayKey],
  );

  if (!scope.key || dataScope !== scope.key) {
    return (
      <SafeAreaScreen appearance="operator">
        <Text>Đang tải dữ liệu của phiên hiện tại…</Text>
      </SafeAreaScreen>
    );
  }

  const todayMissions = b6Missions.filter((m) => parseMissionDayKey(m.dueAt) === todayKey);
  const waitingMissions = b6Missions.filter((m) => isWaitingState(m.state));
  const gapMissions = b6Missions.filter((m) => isGapState(m.state));
  const noDueMissions = b6Missions.filter((m) => !parseMissionDayKey(m.dueAt) && !isTerminalOtherState(m.state));

  const useTodayProgress = todayMissions.length > 0;
  const progressDone = useTodayProgress
    ? todayMissions.filter((m) => m.state?.toUpperCase() === 'COMPLETED').length
    : b6Missions.filter((m) => m.state?.toUpperCase() === 'COMPLETED').length;
  const progressTotal = useTodayProgress ? todayMissions.length : b6Missions.length;
  const progressRatio = progressTotal > 0 ? Math.min(1, progressDone / progressTotal) : 0;

  let scopedMissions = b6Missions;
  let listHeading = useTodayProgress ? 'Chuyến bay hôm nay' : 'Chuyến bay khảo sát';
  if (scopeFilter.kind === 'gap') {
    scopedMissions = gapMissions;
    listHeading = 'Chuyến cần nộp bù độ phủ';
  } else if (scopeFilter.kind === 'waiting') {
    scopedMissions = waitingMissions;
    listHeading = 'Chuyến chờ tiếp nhận';
  } else if (scopeFilter.kind === 'nodue') {
    scopedMissions = noDueMissions;
    listHeading = 'Chuyến chưa có hạn';
  } else if (scopeFilter.kind === 'date') {
    scopedMissions = b6Missions.filter((m) => parseMissionDayKey(m.dueAt) === scopeFilter.dayKey);
    listHeading =
      scopeFilter.dayKey === todayKey
        ? 'Chuyến bay hôm nay'
        : `Chuyến hạn ngày ${formatShortDay(scopeFilter.dayKey)}`;
  }

  const sortedMissions = [...scopedMissions].sort((a, b) => {
    const aDone = a.state?.toUpperCase() === 'COMPLETED' ? 1 : 0;
    const bDone = b.state?.toUpperCase() === 'COMPLETED' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    const aDue = a.dueAt ? Date.parse(a.dueAt) : Number.POSITIVE_INFINITY;
    const bDue = b.dueAt ? Date.parse(b.dueAt) : Number.POSITIVE_INFINITY;
    return aDue - bDue;
  });

  const firstWaiting = waitingMissions[0] ?? null;
  const firstGap = gapMissions[0] ?? null;

  const toggleFilter = (next: HomeScopeFilter) => {
    setScopeFilter((prev) => {
      if (prev.kind === next.kind) {
        if (prev.kind !== 'date' || (next.kind === 'date' && prev.dayKey === next.dayKey)) {
          return { kind: 'all' };
        }
      }
      return next;
    });
  };

  return (
    <SafeAreaScreen appearance="operator" scroll contentContainerStyle={styles.screenContent}>
      <ImageBackground source={require('../../assets/drone/terrain-hero.jpg')} resizeMode="cover" style={styles.hero}>
        <AppHeader subtitle="Phi công hiện trường" variant="operatorHero" />
        <View style={[styles.greetingHeader, compact && styles.compactGreeting]}>
          <Text style={styles.greetingMeta}>Xin chào,</Text>
          <Text style={[styles.greetingName, compact && styles.compactName]}>
            {user?.full_name?.trim() || 'Phi công'}
          </Text>
        </View>
      </ImageBackground>

      {/* Thẻ Tiến độ hôm nay + 3 bộ lọc tóm tắt (theo RoadGuard-Drone-Preview-390.html) */}
      <View testID="b6-home-progress" style={[styles.panel, compact && styles.compactPanel]}>
        <View style={styles.progressHeader}>
          <Text style={[typography.titleMd, styles.sectionTitle]}>
            {progressTotal > 0 ? 'Tiến độ hôm nay' : 'Lịch bay hôm nay'}
          </Text>
          <Text style={styles.progressCount}>
            {progressTotal > 0 ? `${progressDone}/${progressTotal} chuyến đạt độ phủ` : 'Chưa có chuyến đến hạn'}
          </Text>
        </View>
        {progressTotal > 0 ? (
          <View
            accessibilityRole="progressbar"
            accessibilityLabel={`Tiến độ hôm nay ${progressDone} trên ${progressTotal}`}
            accessibilityValue={{ min: 0, max: progressTotal, now: progressDone }}
            style={styles.progressTrack}
          >
            <View style={[styles.progressFill, { width: `${Math.round(progressRatio * 100)}%` }]} />
          </View>
        ) : null}

        <View style={styles.summaryRow}>
          <AnimatedPressable
            testID="b6-scope-gap"
            onPress={() => toggleFilter({ kind: 'gap' })}
            accessibilityRole="button"
            accessibilityState={{ selected: scopeFilter.kind === 'gap' }}
            accessibilityLabel={`Cần nộp bù: ${gapMissions.length}`}
            style={[styles.statBtn, scopeFilter.kind === 'gap' && styles.statBtnActive]}
          >
            <Text style={[styles.statCount, { color: colors.warning }]}>{gapMissions.length}</Text>
            <Text style={styles.statLabel}>Cần nộp bù</Text>
          </AnimatedPressable>
          <AnimatedPressable
            testID="b6-scope-waiting"
            onPress={() => toggleFilter({ kind: 'waiting' })}
            accessibilityRole="button"
            accessibilityState={{ selected: scopeFilter.kind === 'waiting' }}
            accessibilityLabel={`Chờ nhận: ${waitingMissions.length}`}
            style={[styles.statBtn, scopeFilter.kind === 'waiting' && styles.statBtnActive]}
          >
            <Text style={[styles.statCount, { color: colors.accentText }]}>{waitingMissions.length}</Text>
            <Text style={styles.statLabel}>Chờ nhận</Text>
          </AnimatedPressable>
          <AnimatedPressable
            testID="b6-scope-nodue"
            onPress={() => toggleFilter({ kind: 'nodue' })}
            accessibilityRole="button"
            accessibilityState={{ selected: scopeFilter.kind === 'nodue' }}
            accessibilityLabel={`Chưa có hạn: ${noDueMissions.length}`}
            style={[styles.statBtn, scopeFilter.kind === 'nodue' && styles.statBtnActive]}
          >
            <Text style={[styles.statCount, { color: colors.neutral }]}>{noDueMissions.length}</Text>
            <Text style={styles.statLabel}>Chưa có hạn</Text>
          </AnimatedPressable>
        </View>
      </View>

      {/* Lịch tuần */}
      <View testID="b6-week-calendar" style={[styles.panel, compact && styles.compactPanel]}>
        <View style={styles.calendarTop}>
          <Text style={[typography.titleMd, styles.sectionTitle]}>{formatMonthYear(weekStart)}</Text>
          <View style={styles.weekActions}>
            <AnimatedPressable
              testID="b6-cal-today"
              onPress={() => {
                setWeekStart(startOfWeekMonday(today));
                setScopeFilter({ kind: 'all' });
              }}
              accessibilityRole="button"
              accessibilityLabel="Về tuần hôm nay"
              style={styles.calTodayBtn}
            >
              <Text style={styles.seeAll}>Hôm nay</Text>
            </AnimatedPressable>
            <AnimatedPressable
              testID="b6-cal-prev"
              onPress={() => setWeekStart((prev) => addDays(prev, -7))}
              accessibilityRole="button"
              accessibilityLabel="Tuần trước"
              style={styles.b6IconPress}
            >
              <MaterialIcons name="chevron-left" size={20} color={colors.primaryDark} />
            </AnimatedPressable>
            <AnimatedPressable
              testID="b6-cal-next"
              onPress={() => setWeekStart((prev) => addDays(prev, 7))}
              accessibilityRole="button"
              accessibilityLabel="Tuần sau"
              style={styles.b6IconPress}
            >
              <MaterialIcons name="chevron-right" size={20} color={colors.primaryDark} />
            </AnimatedPressable>
          </View>
        </View>
        <View style={styles.weekRow}>
          {weekDays.map((day) => {
            const hasDue = b6Missions.some(
              (m) => parseMissionDayKey(m.dueAt) === day.dayKey && !isTerminalOtherState(m.state),
            );
            const selected = scopeFilter.kind === 'date' && scopeFilter.dayKey === day.dayKey;
            return (
              <AnimatedPressable
                key={day.dayKey}
                testID={`b6-cal-day-${day.idx}`}
                onPress={() => toggleFilter({ kind: 'date', dayKey: day.dayKey })}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${day.label} ngày ${day.dayNum}`}
                style={[
                  styles.dayBtn,
                  day.isToday && styles.dayBtnToday,
                  selected && styles.dayBtnSelected,
                ]}
              >
                <Text style={[styles.dayWeekday, selected && styles.dayTextSelected]}>{day.label}</Text>
                <Text style={[styles.dayNumber, selected && styles.dayTextSelected]}>{day.dayNum}</Text>
                <View style={[styles.dueDot, !hasDue && styles.dueDotHidden]} />
              </AnimatedPressable>
            );
          })}
        </View>
      </View>

      {/* 2 lối tắt: Nhận chuyến & Nộp clip bù */}
      <View style={[styles.quickLinks, compact && styles.compactQuickLinks]}>
        <AnimatedPressable
          testID="b6-quick-accept"
          onPress={() => {
            if (firstWaiting) {
              router.push({
                pathname: '/(drone)/request-detail',
                params: { projectId: firstWaiting.projectId, missionId: firstWaiting.missionId, mode: 'b6' },
              });
            } else {
              router.push({ pathname: '/(drone)/requests', params: { mode: 'b6' } });
            }
          }}
          accessibilityRole="button"
          accessibilityLabel={`Nhận chuyến${waitingMissions.length > 0 ? ` (${waitingMissions.length})` : ''}`}
          style={[styles.quickLink, styles.quickLinkPrimary]}
        >
          <MaterialIcons name="move-to-inbox" size={18} color={colors.onPrimary} />
          <Text style={styles.quickLinkPrimaryText}>Nhận chuyến</Text>
          {waitingMissions.length > 0 ? (
            <View style={styles.quickBadge}>
              <Text style={styles.quickBadgeText}>{waitingMissions.length}</Text>
            </View>
          ) : null}
        </AnimatedPressable>

        <AnimatedPressable
          testID="b6-quick-supplement"
          disabled={!firstGap}
          onPress={() => {
            if (!firstGap) return;
            router.push({
              pathname: '/(drone)/request-detail',
              params: { projectId: firstGap.projectId, missionId: firstGap.missionId, mode: 'b6' },
            });
          }}
          accessibilityRole="button"
          accessibilityState={{ disabled: !firstGap }}
          accessibilityLabel="Nộp clip bù"
          style={[styles.quickLink, styles.quickLinkSecondary, !firstGap && styles.quickLinkDisabled]}
        >
          <MaterialIcons name="cloud-upload" size={18} color={firstGap ? colors.primaryDark : colors.secondary} />
          <Text style={[styles.quickLinkSecondaryText, !firstGap && styles.quickLinkDisabledText]}>
            Nộp clip bù
          </Text>
        </AnimatedPressable>
      </View>

      {/* Danh sách trạng thái từng chuyến từ M15 */}
      <View style={styles.sectionHeader}>
        <View style={styles.sectionHeading}>
          <Text style={[typography.titleMd, styles.sectionTitle]}>{listHeading}</Text>
          {b6Loading && b6Missions.length > 0 ? (
            <ActivityIndicator size="small" color={colors.brandGold} accessibilityLabel="Đang tải chuyến bay" />
          ) : null}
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
            <Text style={[typography.caption, styles.seeAll]}>Xem tất cả</Text>
            <MaterialIcons name="chevron-right" size={16} color={colors.primaryDark} />
          </AnimatedPressable>
        </View>
      </View>

      {b6Loading && b6Missions.length === 0 ? (
        <OperatorTaskSkeleton />
      ) : b6Error ? (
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
      ) : sortedMissions.length > 0 ? (
        <View style={styles.taskList}>
          {sortedMissions.slice(0, 10).map((mission, idx) => {
            const compositeKey = droneB6MissionKey(mission.projectId, mission.missionId);
            const stateLabel = missionStateLabel(mission.state);
            const tone = missionStateTone(mission.state);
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
                    <View style={[styles.statusChip, { backgroundColor: tone.bg }]}>
                      <Text style={[styles.statusText, { color: tone.ink }]}>{stateLabel}</Text>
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
      ) : (
        <View style={styles.emptyWrap}>
          <EmptyState
            icon="flight-takeoff"
            title="Chưa có chuyến bay"
            message={
              scopeFilter.kind === 'all'
                ? 'Bạn chưa có chuyến bay khảo sát nào được giao trên hệ thống.'
                : 'Không có chuyến bay trong phạm vi đang chọn.'
            }
            actionLabel={scopeFilter.kind === 'all' ? 'Tải lại' : 'Xem tất cả'}
            onAction={() => {
              if (scopeFilter.kind === 'all') void fetchB6Missions();
              else setScopeFilter({ kind: 'all' });
            }}
          />
        </View>
      )}
    </SafeAreaScreen>
  );
}

// Preserved export for legacy unit tests that render OperatorTaskRow directly.
export function OperatorTaskRow({ task, onPress, peerIds = [] }: { task: SurveyTaskV2ResponseDto; onPress: () => void; peerIds?: readonly string[] }) {
  const code = operatorTaskDisplayCode(task.id, null, peerIds);
  const label = operatorTaskStatusLabel(task.status);
  const visual = operatorTaskVisual(task.status);
  const segments = task.scope?.reduce((count, scope) => count + (scope.segmentIds?.length ?? 0), 0) ?? 0;
  return (
    <AnimatedPressable
      onPress={onPress}
      style={styles.taskCard}
      pressedScale={0.985}
      android_ripple={{ color: colors.accentSoft }}
      accessibilityRole="button"
      accessibilityLabel={`Xem nhiệm vụ ${code}, ${operatorSurveyTypeLabel(task.surveyType)}, ${label}`}
    >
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
    </AnimatedPressable>
  );
}

const premium = { navy: colors.neutral, muted: colors.secondary, line: colors.border, soft: colors.shell };
const styles = StyleSheet.create({
  screenContent: { padding: 0, paddingBottom: 24 },
  hero: { backgroundColor: reporterTerrain.header, borderBottomLeftRadius: 20, borderBottomRightRadius: 20, overflow: 'hidden' },
  compactGreeting: { minHeight: 136, paddingHorizontal: 12, paddingTop: 16 },
  compactName: { fontSize: 24, lineHeight: 32 },
  greetingHeader: { gap: 4, padding: 16, paddingTop: 24, minHeight: 152 },
  greetingName: { ...typography.headlineLg, color: reporterTerrain.onHeader },
  greetingMeta: { ...typography.caption, lineHeight: 20, color: reporterTerrain.onHeaderMuted },
  panel: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  compactPanel: { marginHorizontal: 12, padding: 12 },
  progressHeader: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  progressCount: { ...typography.caption, color: colors.secondary, fontWeight: '500' },
  progressTrack: { height: 6, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: 6, backgroundColor: colors.primary },
  summaryRow: { flexDirection: 'row', gap: 8 },
  statBtn: {
    flex: 1,
    minHeight: 56,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.shell,
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  statBtnActive: { borderColor: colors.primary, backgroundColor: colors.accentSoft },
  statCount: { fontFamily: 'Roboto-Medium', fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  statLabel: { ...typography.caption, color: colors.neutral, fontSize: 11 },
  calendarTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  weekActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  calTodayBtn: { minHeight: 48, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center' },
  weekRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
  dayBtn: {
    flex: 1,
    minHeight: 54,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.shell,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 6,
  },
  dayBtnToday: { borderColor: colors.primary },
  dayBtnSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayWeekday: { fontSize: 11, color: colors.secondary, fontWeight: '500' },
  dayNumber: { fontSize: 14, color: colors.neutral, fontWeight: '600', fontVariant: ['tabular-nums'] },
  dayTextSelected: { color: colors.onPrimary },
  dueDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.primary },
  dueDotHidden: { opacity: 0 },
  quickLinks: { flexDirection: 'row', gap: 10, marginHorizontal: 16, marginTop: 12 },
  compactQuickLinks: { marginHorizontal: 12 },
  quickLink: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  quickLinkPrimary: { backgroundColor: colors.primary },
  quickLinkPrimaryText: { ...typography.labelLg, color: colors.onPrimary },
  quickBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  quickBadgeText: { fontSize: 11, fontWeight: '700', color: colors.primary },
  quickLinkSecondary: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  quickLinkSecondaryText: { ...typography.labelLg, color: colors.primaryDark },
  quickLinkDisabled: { opacity: 0.5 },
  quickLinkDisabledText: { color: colors.secondary },
  sectionHeader: {
    marginHorizontal: 16,
    marginTop: 16,
    marginBottom: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: { color: premium.navy, fontWeight: '500' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  b6HeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  b6IconPress: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  seeAllPress: { minHeight: 48, minWidth: 48, paddingHorizontal: 10, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 4 },
  seeAll: { ...typography.caption, color: colors.primaryDark },
  b6ErrorCard: { ...operatorAppearance.card, marginHorizontal: 16, padding: 14, gap: 10 },
  errorText: { ...typography.bodyMd, color: colors.secondary },
  b6RetryBtn: { minHeight: 48, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  b6RetryText: { ...typography.labelLg, color: colors.onPrimary },
  taskList: { gap: 12, paddingHorizontal: 16, paddingBottom: 24 },
  emptyWrap: { paddingHorizontal: 16, paddingBottom: 24 },
  taskCard: { ...operatorAppearance.card, borderRadius: 16, borderColor: premium.line, backgroundColor: colors.surface, padding: 14 },
  taskBody: { gap: 8 },
  taskMetadata: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  taskHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  taskCode: { ...typography.caption, color: premium.muted, fontVariant: ['tabular-nums'] },
  taskTitle: { ...typography.titleMd, fontFamily: 'Roboto-Medium', color: premium.navy, flex: 1 },
  taskScopeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  segmentText: { ...typography.caption, color: premium.muted, lineHeight: 20 },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { ...typography.caption, fontWeight: '500' },
});
