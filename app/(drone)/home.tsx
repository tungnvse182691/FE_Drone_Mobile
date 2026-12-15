import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { TerrainHomeHero } from '../../src/components/TerrainHomeHero';
import { operatorTaskVisual, OperatorTaskSkeleton } from '../../src/components/drone/OperatorTaskRow';
import { EmptyState } from '../../src/components/EmptyState';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { warmColors as colors, warmTypography as typography } from '../../src/design-tokens';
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
import { useAuthStore } from '../../src/store/auth';
import { DroneMissionArt, DroneOverviewArt } from '../../src/components/drone/DroneR4Art';
import { DroneSheet } from '../../src/components/drone/DroneSheet';
import { operatorAppearance } from '../../src/components/drone/appearance';

type HomeScopeFilter =
  | { kind: 'initial' }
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
  if (key === 'ACCEPTED') return 'Đã nhận';
  if (key === 'CHECKING') return 'Đang kiểm tra';
  if (key === 'IN_PROGRESS') return 'Đang thực hiện';
  if (isGapState(key)) return 'Cần nộp bù';
  if (key === 'COMPLETED') return 'Đạt độ phủ';
  if (key === 'DECLINED') return 'Đã từ chối';
  if (key === 'CANCELLED') return 'Đã hủy';
  return 'Đang cập nhật';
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

function missionStateTone(state: string): { bg: string; ink: string } {
  const key = state?.toUpperCase();
  if (key === 'COMPLETED') return { bg: colors.shell, ink: colors.positive };
  if (key === 'NEEDS_SUPPLEMENT' || key === 'SUPPLEMENT_REQUIRED' || key === 'COVERAGE_GAP') {
    return { bg: colors.shell, ink: colors.negative };
  }
  if (key === 'OFFERED' || key === 'ASSIGNED' || key === 'REASSIGNED') {
    return { bg: colors.accentSoft, ink: colors.accentText };
  }
  return { bg: colors.shell, ink: colors.informative };
}

export default function DroneHomeScreen() {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 || fontScale >= 1.35;
  const operator = useAuthStore(state => state.user);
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
  const [scopeFilter, setScopeFilter] = useState<HomeScopeFilter>({ kind: 'initial' });
  const [receivingOpen, setReceivingOpen] = useState(false);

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
      const missions = new Map<string, DroneMissionSummaryM15>();
      const visitedCursors = new Set<string>();
      let cursor: string | null = null;
      do {
        const page = await listDroneMissionsM15(cursor, 50);
        if (!isCurrent()) return;
        for (const item of page.items) {
          const key = droneB6MissionKey(item.projectId, item.missionId);
          if (!missions.has(key)) missions.set(key, item);
        }
        cursor = page.nextCursor ?? null;
        if (cursor) {
          if (visitedCursors.has(cursor)) throw new Error('Repeated M15 cursor');
          visitedCursors.add(cursor);
        }
      } while (cursor);
      setB6Missions([...missions.values()]);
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
  const waitingMissions = b6Missions
    .filter(mission => isWaitingState(mission.state))
    .sort((a, b) => dueOrder(a.dueAt) - dueOrder(b.dueAt));
  const gapMissions = b6Missions.filter((m) => isGapState(m.state));
  const noDueMissions = b6Missions.filter((m) => !parseMissionDayKey(m.dueAt) && !isTerminalOtherState(m.state));

  const progressDone = todayMissions.filter((mission) => mission.state?.toUpperCase() === 'COMPLETED').length;
  const progressTotal = todayMissions.length;
  const hasMissionData = b6Missions.length > 0 || (!b6Loading && !b6Error);
  const progressRatio = progressTotal > 0 ? Math.min(1, progressDone / progressTotal) : 0;

  let scopedMissions = b6Missions;
  let listHeading = 'Chuyến bay khảo sát';
  if (scopeFilter.kind === 'initial' && todayMissions.length > 0) {
    scopedMissions = todayMissions;
    listHeading = 'Chuyến bay hôm nay';
  } else if (scopeFilter.kind === 'gap') {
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
    return dueOrder(a.dueAt) - dueOrder(b.dueAt);
  });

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

  const openMission = (mission: DroneMissionSummaryM15) => {
    router.push({
      pathname: '/(drone)/request-detail',
      params: { projectId: mission.projectId, missionId: mission.missionId, mode: 'b6' },
    });
  };

  return (
    <SafeAreaScreen appearance="operator" scroll contentContainerStyle={styles.screenContent}>
      <TerrainHomeHero testID="operator-home-terrain-hero" source={require('../../assets/drone/terrain-hero.jpg')}
        header={<AppHeader subtitle="Phi công hiện trường" variant="operatorHero" />}
        name={operator?.full_name?.trim()} account={operator?.employee_code?.trim() || operator?.phone_or_email}
        date={new Intl.DateTimeFormat('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }).format(today)} />
      <View testID="b6-home-progress" style={[styles.panel, styles.agenda]}>
        <View style={styles.progressHeader}>
          {!compact && <DroneOverviewArt />}
          <View style={[styles.progressOverview, compact && styles.progressFull]}>
            <Text style={styles.progressTitle}>{progressTotal > 0 ? 'Tiến độ hôm nay' : 'Lịch bay hôm nay'}</Text>
            {hasMissionData && !b6Error && progressTotal > 0 ? (
              <Text style={styles.progressCount} accessibilityLabel={`${progressDone}/${progressTotal} chuyến đạt độ phủ`}>
                <Text style={styles.progressMetric}>{`${progressDone}/${progressTotal}`}</Text>{' chuyến đạt độ phủ'}
              </Text>
            ) : (
              <Text style={styles.progressCount}>
                {b6Error ? 'Chưa cập nhật được lịch bay' : hasMissionData ? 'Chưa có chuyến đến hạn' : 'Đang tải lịch bay…'}
              </Text>
            )}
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
          </View>
        </View>

        {hasMissionData ? <View style={styles.summaryRow}>
          <AnimatedPressable
            testID="b6-scope-gap"
            onPress={() => toggleFilter({ kind: 'gap' })}
            accessibilityRole="button"
            accessibilityState={{ selected: scopeFilter.kind === 'gap' }}
            accessibilityLabel={`Cần nộp bù: ${gapMissions.length}`}
            style={[styles.statBtn, scopeFilter.kind === 'gap' && styles.statBtnActive]}
          >
            <View style={styles.statMetric}>
              <MaterialIcons name="warning-amber" size={13} color={colors.negative} />
              <Text style={styles.statCount}>{gapMissions.length}</Text>
            </View>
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
            <View style={styles.statMetric}>
              <MaterialIcons name="inbox" size={13} color={colors.accentText} />
              <Text style={styles.statCount}>{waitingMissions.length}</Text>
            </View>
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
            <View style={styles.statMetric}>
              <MaterialIcons name="description" size={13} color={colors.neutral} />
              <Text style={styles.statCount}>{noDueMissions.length}</Text>
            </View>
            <Text style={styles.statLabel}>Chưa có hạn</Text>
          </AnimatedPressable>
        </View> : null}
      </View>

      {/* Lịch tuần */}
      <View testID="b6-week-calendar" style={[styles.panel, styles.calendar]}>
        <View style={styles.calendarTop}>
          <Text style={[typography.titleMd, styles.sectionTitle]}>{formatMonthYear(weekStart)}</Text>
          <View style={styles.weekActions}>
            <AnimatedPressable
              testID="b6-cal-today"
              onPress={() => {
                setWeekStart(startOfWeekMonday(today));
                setScopeFilter({ kind: 'date', dayKey: todayKey });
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
            const selected = (scopeFilter.kind === 'date' && scopeFilter.dayKey === day.dayKey)
              || (scopeFilter.kind === 'initial' && day.isToday && todayMissions.length > 0);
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
                  width < 380 && styles.narrowDay,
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

      {/* 2 lối tắt: Nhận chuyến & Nộp clip bù */}
      <View style={styles.quickLinks}>
        <AnimatedPressable
          testID="b6-quick-accept"
          onPress={() => setReceivingOpen(true)}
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
            const dueLabel = formatDue(mission.dueAt);
            return (
              <AnimatedPressable
                key={compositeKey}
                testID={`b6-home-mission-${mission.projectId}-${mission.missionId}`}
                onPress={() => openMission(mission)}
                style={styles.taskCard}
                pressedScale={0.985}
                android_ripple={{ color: colors.accentSoft }}
                accessibilityRole="button"
                accessibilityLabel={`Chuyến bay ${idx + 1}, ${title}, ${stateLabel}`}
              >
                <DroneMissionArt needsCoverage={isGapState(mission.state)} />
                <View style={styles.taskBody}>
                  <View style={styles.taskMetadata}>
                    <View style={[styles.statusChip, { backgroundColor: tone.bg }]}>
                      <MaterialIcons name={isGapState(mission.state) ? 'warning-amber' : 'schedule'} size={13} color={tone.ink} />
                      <Text style={[styles.statusText, { color: tone.ink }]}>{stateLabel}</Text>
                    </View>
                  </View>
                  <Text style={styles.taskTitle}>{title}</Text>
                  {mission.projectName?.trim() ? (
                    <View style={styles.taskFact}>
                      <MaterialIcons name="place" size={13} color={colors.muted} />
                      <Text style={styles.segmentText}>{mission.projectName}</Text>
                    </View>
                  ) : null}
                  <View style={styles.taskFact}>
                    <MaterialIcons name="schedule" size={13} color={colors.muted} />
                    <Text style={styles.segmentText}>{`${dueLabel} · ${mission.legs.length} chặng`}</Text>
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
              if (scopeFilter.kind === 'all' || scopeFilter.kind === 'initial') void fetchB6Missions();
              else setScopeFilter({ kind: 'all' });
            }}
          />
        </View>
      )}
      {receivingOpen && (
        <DroneSheet title="Nhận chuyến" testID="b6-waiting-sheet" onClose={() => setReceivingOpen(false)}>
          {waitingMissions.map((mission, index) => (
            <AnimatedPressable
              key={droneB6MissionKey(mission.projectId, mission.missionId)}
              testID={`b6-waiting-mission-${mission.projectId}-${mission.missionId}`}
              accessibilityRole="button"
              style={[styles.waitingRow, index === 0 && styles.waitingFirst]}
              onPress={() => {
                setReceivingOpen(false);
                openMission(mission);
              }}
            >
              <MaterialIcons name="inbox" size={22} color={colors.accentText} />
              <View style={styles.taskBody}>
                <Text style={styles.taskTitle}>{mission.routeName?.trim() || 'Tuyến khảo sát'}</Text>
                <Text style={styles.segmentText}>{formatDue(mission.dueAt)}</Text>
              </View>
              <MaterialIcons name="chevron-right" size={20} color={colors.accentText} />
            </AnimatedPressable>
          ))}
          {!waitingMissions.length && <Text style={styles.errorText}>Hiện không có chuyến bay chờ tiếp nhận.</Text>}
        </DroneSheet>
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
  taskCode: { ...typography.caption, color: colors.accentText },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  taskHeading: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  taskScopeRow: { flexDirection: 'row', flexWrap: 'wrap' },
  screenContent: { padding: 0, paddingBottom: 36 },
  panel: {
    marginHorizontal: 16, marginBottom: 10, padding: 14, borderRadius: 22,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 8,
  },
  agenda: { padding: 0, overflow: 'hidden', gap: 0 },
  progressHeader: { minHeight: 98, overflow: 'hidden', backgroundColor: colors.hero, justifyContent: 'center' },
  progressOverview: { paddingHorizontal: 16, paddingVertical: 12, width: '57%', gap: 4 },
  progressFull: { width: '100%' },
  progressTitle: { ...typography.labelLg, color: colors.heroInk },
  progressCount: { ...typography.subtitle, color: colors.heroInk },
  progressMetric: { fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  progressTrack: { height: 6, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: 6, backgroundColor: colors.primary },
  summaryRow: { flexDirection: 'row', paddingVertical: 7 },
  statBtn: { flex: 1, minHeight: 48, borderRightWidth: 1, borderRightColor: colors.divider,
    paddingVertical: 4, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center' },
  statBtnActive: { backgroundColor: colors.accentSoft },
  statMetric: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  statCount: { ...typography.titleMd, color: colors.neutral, fontVariant: ['tabular-nums'] },
  statLabel: { ...typography.caption, color: colors.muted, textAlign: 'center' },
  calendar: { paddingVertical: 8, gap: 4 },
  calendarTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  weekActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  calTodayBtn: { minHeight: 48, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center' },
  weekRow: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -9, gap: 1 },
  narrowDay: { flexBasis: '23%' },
  dayBtn: {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: 48,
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
  dayWeekday: { ...typography.caption, color: colors.secondary },
  dayNumber: { fontSize: 14, color: colors.neutral, fontWeight: '600', fontVariant: ['tabular-nums'] },
  dayTextSelected: { color: colors.onPrimary },
  dueDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.primary },
  dueDotSelected: { backgroundColor: colors.onPrimary },
  dueDotHidden: { opacity: 0 },
  quickLinks: { flexDirection: 'row', gap: 10, marginHorizontal: 16, marginTop: 2 },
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
