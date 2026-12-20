import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import { useVietnamMidnightRefresh, vietnamDayKey } from '../../src/hooks/useVietnamMidnightRefresh';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, useColorScheme, useWindowDimensions } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { OverviewRoadImage, homeOverviewStyles as overview } from '../../src/components/OverviewRoadImage';
import { OperatorTaskSkeleton } from '../../src/components/drone/OperatorTaskRow';
import { EmptyState } from '../../src/components/EmptyState';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { warmColors as colors, warmTypography as typography } from '../../src/design-tokens';
import { operatorSurveyStatusLabel, type OperatorSurveyTask } from '../../src/api/droneApi';
import {
  loadSurveyHome, surveyHomeDueDay, surveyHomeEligible, surveyHomeMetrics,
  surveyHomeTaskKey, surveyHomeWaiting, type SurveyHomeSnapshot,
} from '../../src/api/droneSurveyHome';
import { useAuthStore } from '../../src/store/auth';
import { DroneMissionArt } from '../../src/components/drone/DroneR4Art';
import { DroneSheet } from '../../src/components/drone/DroneSheet';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { displayCode } from '../../src/utils/display-code';

type HomeScopeFilter =
  | { kind: 'initial' }
  | { kind: 'today' }
  | { kind: 'all' }
  | { kind: 'overdue' }
  | { kind: 'waiting' }
  | { kind: 'nodue' }
  | { kind: 'date'; dayKey: string };

const WEEKDAYS_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

// Calendar arithmetic uses UTC dates to represent Vietnam calendar days.
function startOfWeekMonday(dayKey: string): Date {
  const date = new Date(`${dayKey}T00:00:00Z`);
  return addDays(date, -((date.getUTCDay() + 6) % 7));
}

function addDays(base: Date, days: number): Date {
  const copy = new Date(base.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

function formatMonthYear(date: Date): string {
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `Tháng ${m}/${date.getUTCFullYear()}`;
}

function formatShortDay(dayKey: string): string {
  const parts = dayKey.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dayKey;
}

function dueOrder(value: string | null | undefined) {
  const due = value ? Date.parse(value) : NaN;
  return Number.isFinite(due) ? due : Number.POSITIVE_INFINITY;
}

const dueFormat = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh',
});

function formatDue(value: string | null | undefined) {
  const due = dueOrder(value);
  return Number.isFinite(due) ? `Hạn ${dueFormat.format(due)}` : 'Chưa có hạn';
}

function taskTone(task: OperatorSurveyTask): { bg: string; ink: string } {
  if (task.status === 'SUBMITTED' || task.status === 'COMPLETED') return { bg: colors.shell, ink: colors.positive };
  if (surveyHomeWaiting(task)) return { bg: colors.accentSoft, ink: colors.accentText };
  return { bg: colors.shell, ink: colors.informative };
}

export default function DroneHomeScreen() {
  const router = useRouter();
  const dark = useColorScheme?.() === 'dark';
  const { width, fontScale } = useWindowDimensions();
  const operator = useAuthStore(state => state.user);
  const firstName = operator?.full_name?.trim().split(/\s+/).at(-1);
  const scope = useOperatorReadScope();
  const request = useRef<AbortController | null>(null);
  const focused = useRef(false);
  const [result, setResult] = useState<{ scope: string; data?: SurveyHomeSnapshot; error?: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const [today, setToday] = useState(() => new Date());
  const todayKey = vietnamDayKey(today.getTime());
  const currentWeek = useMemo(() => startOfWeekMonday(todayKey), [todayKey]);
  const [selectedWeek, setSelectedWeek] = useState<Date | null>(null);
  const weekStart = selectedWeek ?? currentWeek;
  const [scopeFilter, setScopeFilter] = useState<HomeScopeFilter>({ kind: 'initial' });
  const [receivingScope, setReceivingScope] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const inScope = scope.capture();
    if (!focused.current || !scope.key || !inScope() || !operator?.id) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const isCurrent = () => inScope() && !controller.signal.aborted;
    const key = scope.key;
    const now = new Date();
    setToday(now);
    setLoading(true);
    setResult(null);
    try {
      const data = await loadSurveyHome({ actorId: operator.id, isCurrent }, vietnamDayKey(now.getTime()), controller.signal);
      if (isCurrent()) setResult({ scope: key, data });
    } catch {
      if (isCurrent()) setResult({ scope: key, error: 'Không thể tải danh sách chuyến bay. Vui lòng thử lại.' });
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [operator?.id, scope.key, scope.capture]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    void refresh();
    return () => {
      focused.current = false;
      request.current?.abort();
    };
  }, [refresh]));

  useVietnamMidnightRefresh(Boolean(scope.key), () => void refresh());

  const weekDays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, idx) => {
        const date = addDays(weekStart, idx);
        const dayKey = date.toISOString().slice(0, 10);
        return {
          idx,
          label: WEEKDAYS_SHORT[idx],
          dayNum: String(date.getUTCDate()).padStart(2, '0'),
          dayKey,
          isToday: dayKey === todayKey,
        };
      }),
    [weekStart, todayKey],
  );

  const current = result?.scope === scope.key ? result : null;
  const snapshot = current?.data;
  const tasks = snapshot?.tasks ?? [];
  const metrics = snapshot ? surveyHomeMetrics(snapshot, todayKey) : null;
  const todayTasks = metrics?.today ?? [];
  const waitingTasks = [...(metrics?.waiting ?? [])].sort((a, b) => dueOrder(a.dueAt) - dueOrder(b.dueAt));
  const overdueTasks = metrics?.overdue;
  const overdueIds = new Set(overdueTasks?.map(surveyHomeTaskKey));
  const noDueTasks = metrics?.noDue ?? [];
  const progressDone = metrics?.progress?.submitted ?? 0;
  const progressTotal = metrics?.progress?.total ?? 0;
  const progressRatio = progressTotal ? progressDone / progressTotal : 0;
  const partial = metrics !== null && (metrics.progress === null || metrics.overdue === null);
  const loadError = current?.error;
  const hasTaskData = metrics !== null;
  const isLoading = loading || current === null;
  const receivingOpen = Boolean(scope.key && receivingScope === scope.key);

  let scopedTasks = tasks;
  let listHeading = 'Chuyến bay khảo sát';
  if (scopeFilter.kind === 'today' || (scopeFilter.kind === 'initial' && todayTasks.length > 0)) {
    scopedTasks = todayTasks;
    listHeading = 'Chuyến bay hôm nay';
  } else if (scopeFilter.kind === 'overdue') {
    scopedTasks = overdueTasks ?? [];
    listHeading = 'Chuyến quá hạn';
  } else if (scopeFilter.kind === 'waiting') {
    scopedTasks = waitingTasks;
    listHeading = 'Chuyến chờ tiếp nhận';
  } else if (scopeFilter.kind === 'nodue') {
    scopedTasks = noDueTasks;
    listHeading = 'Chuyến chưa có hạn';
  } else if (scopeFilter.kind === 'date') {
    scopedTasks = tasks.filter((m) => surveyHomeDueDay(m) === scopeFilter.dayKey);
    listHeading =
      scopeFilter.dayKey === todayKey
        ? 'Chuyến bay hôm nay'
        : `Chuyến hạn ngày ${formatShortDay(scopeFilter.dayKey)}`;
  }

  const sortedTasks = [...scopedTasks].sort((a, b) => dueOrder(a.dueAt) - dueOrder(b.dueAt));
  const visibleTasks = scopeFilter.kind === 'all' || (scopeFilter.kind === 'initial' && !todayTasks.length)
    ? sortedTasks.slice(0, 10) : sortedTasks;
  const hasSubmittedTasks = tasks.some(task => task.status === 'SUBMITTED');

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

  const openTask = (mission: OperatorSurveyTask) => {
    router.push({
      pathname: '/(drone)/request-detail',
      params: { projectId: mission.projectId, surveyTaskId: mission.id },
    });
  };

  return (
    <SafeAreaScreen appearance="operator" scroll contentContainerStyle={styles.screenContent}
      header={<AppHeader title={firstName ? `Chào ${firstName}!` : 'Trang chủ'} variant="operatorCompact"
        subtitle={new Intl.DateTimeFormat('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }).format(today)} />}>
      <Card style={[overview.card, styles.overviewCard]}>
        <View testID="survey-home-progress" style={overview.body}>
          <OverviewRoadImage testID="operator-home-progress-art" showDrone source={require('../../assets/drone/terrain-hero.jpg')} />
          <View style={[overview.heading, styles.overviewHeading]}>
            <Text style={overview.title}>{progressTotal > 0 ? 'Tiến độ hôm nay' : 'Lịch hạn hôm nay'}</Text>
            {hasTaskData && !loadError && progressTotal > 0 ? (
              <Text style={overview.description} accessibilityLabel={`${progressDone}/${progressTotal} chuyến đến hạn đã nộp dữ liệu`}>
                <Text style={overview.metric}>{`${progressDone}/${progressTotal}`}</Text>{' chuyến đến hạn đã nộp dữ liệu'}
              </Text>
            ) : (
              <Text style={overview.description}>
                {loadError ? 'Chưa cập nhật được lịch hạn' : metrics?.progress === null ? 'Chưa xác minh được tiến độ hôm nay' : hasTaskData ? 'Chưa có chuyến đến hạn' : 'Đang tải lịch hạn…'}
              </Text>
            )}
            {progressTotal > 0 ? (
              <View
                accessibilityRole="progressbar"
                accessibilityLabel={`Tiến độ hôm nay ${progressDone} trên ${progressTotal}`}
                accessibilityValue={{ min: 0, max: progressTotal, now: progressDone }}
                style={overview.progressTrack}
              >
                <View style={[overview.progressFill, { width: `${Math.round(progressRatio * 100)}%` }]} />
              </View>
            ) : null}
          </View>
          {hasTaskData ? <View style={[overview.panel, overview.stats, dark && overview.darkPanel]}>
            <AnimatedPressable
              testID="survey-scope-gap"
              disabled={!overdueTasks}
              onPress={() => { if (overdueTasks) toggleFilter({ kind: 'overdue' }); }}
              accessibilityRole="button"
              accessibilityState={{ selected: scopeFilter.kind === 'overdue', disabled: !overdueTasks }}
              accessibilityLabel={`Quá hạn: ${overdueTasks?.length ?? '—'}`}
              style={[overview.statCell, scopeFilter.kind === 'overdue' && overview.statSelected]}
            >
              <View style={overview.statMetric}>
                <MaterialIcons name="warning-amber" size={16} color={colors.negative} />
                <Text style={overview.statCount}>{overdueTasks?.length ?? '—'}</Text>
              </View>
              <Text style={overview.statLabel}>Quá hạn</Text>
            </AnimatedPressable>
            <AnimatedPressable
              testID="survey-scope-waiting"
              onPress={() => toggleFilter({ kind: 'waiting' })}
              accessibilityRole="button"
              accessibilityState={{ selected: scopeFilter.kind === 'waiting' }}
              accessibilityLabel={`Chờ nhận: ${waitingTasks.length}`}
              style={[overview.statCell, overview.statDivider, scopeFilter.kind === 'waiting' && overview.statSelected]}
            >
              <View style={overview.statMetric}>
                <MaterialIcons name="inbox" size={16} color={colors.accentText} />
                <Text style={overview.statCount}>{waitingTasks.length}</Text>
              </View>
              <Text style={overview.statLabel}>Chờ nhận</Text>
            </AnimatedPressable>
            <AnimatedPressable
              testID="survey-scope-nodue"
              onPress={() => toggleFilter({ kind: 'nodue' })}
              accessibilityRole="button"
              accessibilityState={{ selected: scopeFilter.kind === 'nodue' }}
              accessibilityLabel={`Chưa có hạn: ${noDueTasks.length}`}
              style={[overview.statCell, overview.statDivider, scopeFilter.kind === 'nodue' && overview.statSelected]}
            >
              <View style={overview.statMetric}>
                <MaterialIcons name="description" size={16} color={colors.neutral} />
                <Text style={overview.statCount}>{noDueTasks.length}</Text>
              </View>
              <Text style={overview.statLabel}>Chưa có hạn</Text>
            </AnimatedPressable>
          </View> : null}
        </View>
      </Card>

      {partial && (
        <View style={styles.errorCard}>
          <Text accessibilityRole="alert" style={styles.errorText}>Chưa xác minh đủ dữ liệu đã nộp.</Text>
          <AnimatedPressable testID="survey-home-retry-metrics" accessibilityRole="button"
            onPress={() => void refresh()} style={styles.retryBtn}>
            <Text style={styles.retryText}>Thử lại</Text>
          </AnimatedPressable>
        </View>
      )}
      {/* Lịch hạn theo tuần */}
      <View testID="survey-week-calendar" style={[styles.panel, styles.calendar]}>
        <View style={styles.calendarTop}>
          <Text style={[typography.titleMd, styles.sectionTitle]}>{formatMonthYear(weekStart)}</Text>
          <View style={styles.weekActions}>
            <AnimatedPressable
              testID="survey-cal-today"
              onPress={() => {
                setSelectedWeek(null);
                setScopeFilter({ kind: 'today' });
              }}
              accessibilityRole="button"
              accessibilityLabel="Về tuần hôm nay"
              style={styles.calTodayBtn}
            >
              <Text style={styles.seeAll}>Hôm nay</Text>
            </AnimatedPressable>
            <AnimatedPressable
              testID="survey-cal-prev"
              onPress={() => setSelectedWeek(prev => addDays(prev ?? currentWeek, -7))}
              accessibilityRole="button"
              accessibilityLabel="Tuần trước"
              style={styles.iconPress}
            >
              <MaterialIcons name="chevron-left" size={20} color={colors.primaryDark} />
            </AnimatedPressable>
            <AnimatedPressable
              testID="survey-cal-next"
              onPress={() => setSelectedWeek(prev => addDays(prev ?? currentWeek, 7))}
              accessibilityRole="button"
              accessibilityLabel="Tuần sau"
              style={styles.iconPress}
            >
              <MaterialIcons name="chevron-right" size={20} color={colors.primaryDark} />
            </AnimatedPressable>
          </View>
        </View>
        <View style={styles.weekRow}>
          {weekDays.map((day) => {
            const hasDue = tasks.some(
              (m) => surveyHomeDueDay(m) === day.dayKey && surveyHomeEligible(m),
            );
            const selected = (scopeFilter.kind === 'date' && scopeFilter.dayKey === day.dayKey)
              || (scopeFilter.kind === 'today' && day.isToday)
              || (scopeFilter.kind === 'initial' && day.isToday && todayTasks.length > 0);
            return (
              <AnimatedPressable
                key={day.dayKey}
                testID={`survey-cal-day-${day.idx}`}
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
                <View style={[styles.dueDot, selected && styles.dueDotSelected, !hasDue && styles.dueDotHidden]} />
              </AnimatedPressable>
            );
          })}
        </View>
      </View>

      <View style={[styles.quickLinks, width / fontScale < 270 && styles.quickLinksStack]}>
        <AnimatedPressable
          testID="survey-quick-accept"
          disabled={!hasTaskData}
          onPress={() => setReceivingScope(scope.key)}
          accessibilityRole="button"
          accessibilityLabel={`Nhận chuyến${waitingTasks.length > 0 ? ` (${waitingTasks.length})` : ''}`}
          style={[styles.quickLink, styles.quickLinkPrimary]}
        >
          <MaterialIcons name="move-to-inbox" size={18} color={colors.onPrimary} />
          <Text style={styles.quickLinkPrimaryText}>Nhận chuyến</Text>
          {waitingTasks.length > 0 ? (
            <View style={styles.quickBadge}>
              <Text style={styles.quickBadgeText}>{waitingTasks.length}</Text>
            </View>
          ) : null}
        </AnimatedPressable>

        <AnimatedPressable
          testID="survey-quick-supplement"
          disabled={!hasSubmittedTasks}
          onPress={() => {
            if (hasSubmittedTasks) router.push({ pathname: '/(drone)/requests', params: { filter: 'submitted' } });
          }}
          accessibilityRole="button"
          accessibilityState={{ disabled: !hasSubmittedTasks }}
          accessibilityLabel="Xem chuyến đã nộp"
          style={[styles.quickLink, styles.quickLinkSecondary, !hasSubmittedTasks && styles.quickLinkDisabled]}
        >
          <MaterialIcons name="fact-check" size={18} color={hasSubmittedTasks ? colors.primaryDark : colors.secondary} />
          <Text style={[styles.quickLinkSecondaryText, !hasSubmittedTasks && styles.quickLinkDisabledText]}>
            Xem chuyến đã nộp
          </Text>
        </AnimatedPressable>
      </View>

      {/* Danh sách chuyến bay */}
      <View style={styles.sectionHeader}>
        <View style={styles.sectionHeading}>
          <Text style={[typography.titleMd, styles.sectionTitle]}>{listHeading}</Text>
          {isLoading && tasks.length > 0 ? (
            <ActivityIndicator size="small" color={colors.brandGold} accessibilityLabel="Đang tải chuyến bay" />
          ) : null}
        </View>
        <View style={styles.headerActions}>
          <AnimatedPressable
            testID="survey-home-refresh"
            onPress={() => void refresh()}
            accessibilityRole="button"
            accessibilityLabel="Làm mới chuyến bay"
            android_ripple={{ color: colors.accentSoft }}
            pressedScale={0.98}
            style={styles.iconPress}
          >
            <MaterialIcons name="refresh" size={18} color={colors.primaryDark} />
          </AnimatedPressable>
          <AnimatedPressable
            testID="open-survey-tasks"
            onPress={() => router.push('/(drone)/requests')}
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

      {isLoading && tasks.length === 0 ? (
        <OperatorTaskSkeleton />
      ) : loadError ? (
        <View style={styles.errorCard}>
          <Text accessibilityRole="alert" style={styles.errorText}>{loadError}</Text>
          <AnimatedPressable
            testID="survey-home-retry"
            onPress={() => void refresh()}
            accessibilityRole="button"
            accessibilityLabel="Thử lại tải chuyến bay"
            android_ripple={{ color: colors.accentSoft }}
            pressedScale={0.98}
            style={styles.retryBtn}
          >
            <Text style={styles.retryText}>Thử lại</Text>
          </AnimatedPressable>
        </View>
      ) : scopeFilter.kind === 'overdue' && !overdueTasks ? null : visibleTasks.length > 0 ? (
        <View style={styles.taskList}>
          {visibleTasks.map((mission, idx) => {
            const compositeKey = surveyHomeTaskKey(mission);
            const stateLabel = operatorSurveyStatusLabel(mission.status);
            const tone = taskTone(mission);
            const title = mission.projectName?.trim() || 'Tuyến khảo sát';
            const dueLabel = formatDue(mission.dueAt);
            return (
              <AnimatedPressable
                key={compositeKey}
                testID={`survey-home-mission-${mission.projectId}-${mission.id}`}
                onPress={() => openTask(mission)}
                style={styles.taskCard}
                pressedScale={0.985}
                android_ripple={{ color: colors.accentSoft }}
                accessibilityRole="button"
                accessibilityLabel={`Chuyến bay ${idx + 1}, ${title}, ${stateLabel}`}
              >
                <DroneMissionArt needsCoverage={overdueIds.has(surveyHomeTaskKey(mission))} />
                <View style={styles.taskBody}>
                  <View style={styles.taskMetadata}>
                    <View style={[styles.statusChip, { backgroundColor: tone.bg }]}>
                      <MaterialIcons name="schedule" size={13} color={tone.ink} />
                      <Text style={[styles.statusText, { color: tone.ink }]}>{stateLabel}</Text>
                    </View>
                    {overdueIds.has(surveyHomeTaskKey(mission)) ? (
                      <View style={[styles.statusChip, { backgroundColor: colors.shell }]}>
                        <MaterialIcons name="error-outline" size={13} color={colors.negative} />
                        <Text style={[styles.statusText, { color: colors.negative }]}>
                          Quá hạn
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.taskTitle}>{title}</Text>
                  <Text style={styles.segmentText}>Mã nhiệm vụ · {displayCode(mission.id)}</Text>
                  <View style={styles.taskFact}>
                    <MaterialIcons name="schedule" size={13} color={colors.muted} />
                    <Text style={styles.segmentText}>{dueLabel}</Text>
                  </View>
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
              (scopeFilter.kind === 'all' || scopeFilter.kind === 'initial')
                ? 'Bạn chưa có chuyến bay khảo sát nào được giao trên hệ thống.'
                : 'Không có chuyến bay trong phạm vi đang chọn.'
            }
            actionLabel={scopeFilter.kind === 'all' || scopeFilter.kind === 'initial' ? 'Tải lại' : 'Xem tất cả'}
            onAction={() => {
              if (scopeFilter.kind === 'all' || scopeFilter.kind === 'initial') void refresh();
              else setScopeFilter({ kind: 'all' });
            }}
          />
        </View>
      )}
      {receivingOpen && hasTaskData && (
        <DroneSheet title="Nhận chuyến" testID="survey-waiting-sheet" onClose={() => setReceivingScope(null)}>
          {waitingTasks.map((mission, index) => (
            <AnimatedPressable
              key={surveyHomeTaskKey(mission)}
              testID={`survey-waiting-mission-${mission.projectId}-${mission.id}`}
              accessibilityRole="button"
              style={[styles.waitingRow, index === 0 && styles.waitingFirst]}
              onPress={() => {
                setReceivingScope(null);
                openTask(mission);
              }}
            >
              <MaterialIcons name="inbox" size={22} color={colors.accentText} />
              <View style={styles.taskBody}>
                <Text style={styles.taskTitle}>{mission.projectName?.trim() || 'Tuyến khảo sát'}</Text>
                <Text style={styles.segmentText}>Mã nhiệm vụ · {displayCode(mission.id)}</Text>
                <Text style={styles.segmentText}>
                  {[
                    formatDue(mission.dueAt),
                    overdueIds.has(surveyHomeTaskKey(mission)) ? 'Quá hạn' : null,
                  ].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <MaterialIcons name="chevron-right" size={20} color={colors.accentText} />
            </AnimatedPressable>
          ))}
          {!waitingTasks.length && <Text style={styles.errorText}>Hiện không có chuyến bay chờ tiếp nhận.</Text>}
        </DroneSheet>
      )}
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  screenContent: { padding: 0, paddingBottom: 36 },
  panel: {
    marginHorizontal: 16, marginBottom: 10, padding: 14, borderRadius: 22,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 8,
  },
  overviewCard: { marginHorizontal: 16, marginBottom: 10 },
  overviewHeading: { minHeight: 112 },
  calendar: { paddingVertical: 8, gap: 4 },
  calendarTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  weekActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  calTodayBtn: { minHeight: 48, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center' },
  weekRow: { flexDirection: 'row', marginHorizontal: -12 },
  dayBtn: {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: 0,
    minHeight: 48,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    paddingVertical: 4,
  },
  dayBtnToday: { borderColor: colors.accentBorder },
  dayBtnSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayWeekday: { ...typography.caption, color: colors.secondary, textAlign: 'center' },
  dayNumber: { fontSize: 14, color: colors.neutral, fontWeight: '600', fontVariant: ['tabular-nums'], textAlign: 'center' },
  dayTextSelected: { color: colors.onPrimary },
  dueDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.primary },
  dueDotSelected: { backgroundColor: colors.onPrimary },
  dueDotHidden: { opacity: 0 },
  quickLinks: { flexDirection: 'row', gap: 10, marginHorizontal: 16, marginTop: 2 },
  quickLinksStack: { flexDirection: 'column' },
  quickLink: {
    flex: 1,
    minHeight: 48,
    borderRadius: 16,
    paddingHorizontal: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  quickLinkPrimary: { backgroundColor: colors.primary },
  quickLinkPrimaryText: { ...typography.labelLg, color: colors.onPrimary, flexShrink: 1 },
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
  quickLinkSecondaryText: { ...typography.labelLg, color: colors.neutral, flexShrink: 1 },
  quickLinkDisabled: { opacity: 0.5 },
  quickLinkDisabledText: { color: colors.secondary },
  sectionHeader: {
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 2,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: { color: colors.neutral, fontWeight: '500' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  iconPress: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  seeAllPress: { minHeight: 48, minWidth: 48, paddingHorizontal: 10, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 4 },
  seeAll: { ...typography.caption, color: colors.primaryDark },
  errorCard: { ...operatorAppearance.card, marginHorizontal: 16, padding: 14, gap: 10 },
  errorText: { ...typography.bodyMd, color: colors.secondary },
  retryBtn: { minHeight: 48, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  retryText: { ...typography.labelLg, color: colors.onPrimary },
  taskList: { gap: 10, paddingHorizontal: 16, paddingBottom: 24 },
  emptyWrap: { paddingHorizontal: 16, paddingBottom: 24 },
  taskCard: { ...operatorAppearance.card, borderRadius: 20, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 14 },
  taskBody: { flex: 1, minWidth: 0, gap: 3 },
  taskMetadata: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  taskTitle: { ...typography.titleMd, color: colors.neutral },
  taskFact: { flexDirection: 'row', alignItems: 'flex-start', gap: 5 },
  segmentText: { ...typography.subtitle, color: colors.muted, flexShrink: 1 },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  statusText: { ...typography.labelSm, flexShrink: 1 },
  waitingRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12,
    borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.shell },
  waitingFirst: { borderColor: colors.accentBorder, backgroundColor: colors.accentSubtle },
});
