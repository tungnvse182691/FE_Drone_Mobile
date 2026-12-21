import React, { useEffect, useState } from 'react';
import { useColorScheme, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { crewTaskOpenParam } from '../../src/utils/crewTaskOpenTrace';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { CrewPressable, CrewContentTransition } from '../../src/components/crew/CrewMotion';
import { CrewHomeTaskPressable } from '../../src/components/crew/CrewHomeTaskPressable';
import { card, CrewTaskSummary } from '../../src/components/crew/CrewTaskSummary';
import { CrewTaskStatus } from '../../src/components/CrewTaskStatus';
import { warmColors as colors, radius, spacing, warmTypography as typography, crewCompact } from '../../src/design-tokens';
import { crewAdaptiveLayout } from '../../src/components/crew/crewAdaptiveLayout';
import { crewTaskDisplayCode } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { useCrewInbox, CrewInboxState, crewStatusLabel, crewDateTime } from './tasks';
import { crewTaskIsComplete } from '../../src/api/crewApi';
import { crewTaskLocationLabel } from '../../src/utils/crew-task-location';
import { OverviewRoadImage, homeOverviewStyles as overview } from '../../src/components/OverviewRoadImage';
import { CREW_GROUP_BATCHES, CREW_RECEIVING, CREW_NOTIFICATIONS } from '../../src/constants/routes';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function vietnamDayIndex(ms: number): number {
  return Math.floor((ms + VN_OFFSET_MS) / DAY_MS);
}

function dayIndexToShortDate(dayIndex: number): string {
  const d = new Date(dayIndex * DAY_MS);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

function dayIndexToDayNumber(dayIndex: number): string {
  return String(new Date(dayIndex * DAY_MS).getUTCDate());
}

function dayIndexToMonthTitle(dayIndex: number): string {
  const d = new Date(dayIndex * DAY_MS);
  return `Tháng ${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
}

function mondayOfWeek(dayIndex: number): number {
  const dow = new Date(dayIndex * DAY_MS).getUTCDay(); // 0=Sun..6=Sat
  const offsetFromMonday = dow === 0 ? 6 : dow - 1;
  return dayIndex - offsetFromMonday;
}


const CREW_METRICS = [
  { label: 'Chưa hoàn thành', tone: colors.primaryDark },
  { label: 'Hoàn thành', tone: colors.success },
];

export default function CrewHomeScreen() {
  const router = useRouter();
  const inbox = useCrewInbox();
  const displayName = inbox.enabled ? inbox.user?.full_name?.trim().replace(/\s+/g, ' ') : undefined;
  const { width, fontScale } = useWindowDimensions();
  const { compact, inset, stackedHomeMetrics: stackedMetrics } = crewAdaptiveLayout(width, fontScale);
  const stackedHeading = (width - spacing.screenMargin * 2 - spacing.md * 2) / fontScale < 240;
  const dark = useColorScheme?.() === 'dark';
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);
  const todayDay = vietnamDayIndex(now);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const weekStart = mondayOfWeek(todayDay) + weekOffset * 7;
  const weekDays = Array.from({ length: 7 }, (_, i) => weekStart + i);
  const dueDay = (task: typeof inbox.tasks[number]) => vietnamDayIndex(Date.parse(task.due_label));
  const dueDaysWithTasks = new Set(inbox.tasks.map(dueDay).filter(Number.isFinite));
  const open = inbox.tasks.filter(t => !t.isHistory && ['NEWASSIGNED', 'ACCEPTED', 'INPROGRESS', 'SUPPLEMENTREQUIRED', 'SUBMITTED'].includes(t.status?.toUpperCase()));
  const tasks = selectedDay === null ? open : inbox.tasks.filter(t => dueDay(t) === selectedDay);
  const today = inbox.tasks.filter(t => dueDay(t) === todayDay);
  const done = today.filter(t => crewTaskIsComplete(t) || t.status?.toUpperCase() === 'SUBMITTED').length;
  const known = inbox.enabled && !inbox.error && !inbox.query.isPending;
  const dateLabel = `${dayIndexToShortDate(todayDay)}/${new Date(todayDay * DAY_MS).getUTCFullYear()}`;
  return (
    <View style={styles.screen}>
      <SafeAreaScreen appearance="crew" scroll contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <AppHeader subtitle="Trang chủ" variant="crewHero" title={displayName ? `Chào ${displayName}!` : undefined}
            onNotifications={() => router.push(CREW_NOTIFICATIONS)} />
        </View>
        <View testID="crew-home-terrain-hero" style={[overview.card, overview.body]}>
          <OverviewRoadImage testID="crew-home-agenda-art" source={require('../../assets/reporter/terrain-road.png')} />
          <View style={[overview.heading, { paddingBottom: 12 }]}>
            <Text style={[overview.description, { fontSize: 14 }]}>Hôm nay, {dateLabel}</Text>
            <Text style={[overview.title, { fontSize: 21, lineHeight: 27 }]}>{!known ? 'Tiến độ hôm nay' : !today.length ? 'Không có việc đến hạn' : `${done}/${today.length} việc đến hạn đã nộp`}</Text>
            {known && today.length > 0 ? <View style={overview.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: today.length, now: done }}>
              <View style={[overview.progressFill, { width: `${100 * done / today.length}%` }]} />
            </View> : null}
          </View>
          <View style={[styles.metricRow, { paddingHorizontal: 8, paddingBottom: 8 }]}>
            {CREW_METRICS.map((metric, index) => (
              <CrewPressable key={metric.label} accessibilityRole="button" accessibilityHint="Thống kê trong các nhiệm vụ đã tải"
                onPress={() => router.push({ pathname: '/(crew)/tasks', params: { segment: index ? 'done' : 'active' } })}
                style={[overview.statCell, overview.panel, dark && overview.darkPanel, overview.statMetric, { alignContent: 'center' }, stackedMetrics && styles.stackedMetric]}>
                <Text style={[overview.statCount, { color: metric.tone, fontSize: 19 }]}>{known ? String(index ? inbox.tasks.filter(crewTaskIsComplete).length : open.length) : '—'}</Text>
                <Text style={overview.statLabel}>{metric.label}</Text>
              </CrewPressable>
            ))}
          </View>
        </View>

        <View style={[styles.body, { paddingHorizontal: inset }]}>
          {/* Compact Week Calendar */}
          <Card style={styles.calendarCard}>
            <View style={styles.calendarHeader}>
              <Text style={[typography.labelLg, styles.calendarTitle]}>
                {dayIndexToMonthTitle(weekDays[3])}
              </Text>
              <View style={styles.weekActions}>
                <CrewPressable
                  accessibilityRole="button"
                  accessibilityLabel="Về hôm nay"
                  style={styles.todayBtn}
                  onPress={() => {
                    setWeekOffset(0);
                    setSelectedDay(todayDay);
                  }}
                >
                  <Text style={[typography.labelSm, styles.todayBtnText]}>Hôm nay</Text>
                </CrewPressable>
                <CrewPressable
                  accessibilityRole="button"
                  accessibilityLabel="Tuần trước"
                  style={styles.weekIconBtn}
                  onPress={() => { setSelectedDay(null); setWeekOffset(w => w - 1); }}
                >
                  <MaterialIcons name="chevron-left" size={20} color={colors.neutral} />
                </CrewPressable>
                <CrewPressable
                  accessibilityRole="button"
                  accessibilityLabel="Tuần sau"
                  style={styles.weekIconBtn}
                  onPress={() => { setSelectedDay(null); setWeekOffset(w => w + 1); }}
                >
                  <MaterialIcons name="chevron-right" size={20} color={colors.neutral} />
                </CrewPressable>
              </View>
            </View>
            <View style={styles.weekStrip} accessibilityLabel="Lịch theo hạn nhiệm vụ">
              {weekDays.map((dayIdx, i) => {
                const isToday = dayIdx === todayDay;
                const isSelected = selectedDay === dayIdx;
                const hasDue = dueDaysWithTasks.has(dayIdx);
                const highlighted = isSelected || (isToday && selectedDay === null);
                return (
                  <CrewPressable
                    key={dayIdx}
                    accessibilityRole="button"
                    accessibilityLabel={`${isToday ? 'Hôm nay, ' : ''}${WEEKDAY_LABELS[i]} ${dayIndexToShortDate(dayIdx)}`}
                    accessibilityState={{ selected: isSelected }}
                    style={[
                      styles.dayCell,
                      isToday && styles.dayCellToday,
                      highlighted && styles.dayCellSelected,
                    ]}
                    onPress={() => { setSelectedDay((prev) => (prev === dayIdx ? null : dayIdx)); }}
                  >
                    <Text style={[typography.caption, styles.dayDow, highlighted && styles.dayTextSelected]}>
                      {WEEKDAY_LABELS[i]}
                    </Text>
                    <Text style={[typography.labelLg, styles.dayNum, highlighted && styles.dayTextSelected]}>
                      {dayIndexToDayNumber(dayIdx)}
                    </Text>
                    <View style={[styles.dueDot, !hasDue && styles.dueDotHidden, highlighted && styles.dueDotSelected]} />
                  </CrewPressable>
                );
              })}
            </View>
          </Card>
        <View testID="crew-home-actions" style={[styles.quickActions, width / fontScale < 300 && { flexDirection: 'column' }]}>
          {([
            ['layers', 'Lô đo &\nnhóm sửa chữa', 'Lô đo và nhóm sửa chữa', CREW_GROUP_BATCHES],
            ['photo-camera', 'Chụp ảnh\nnhiệm vụ', 'Chọn nhiệm vụ để chụp ảnh', '/(crew)/tasks'],
            ['move-to-inbox', 'Chờ\nxác nhận', 'Nhận việc cần xác nhận', CREW_RECEIVING],
          ] as const).map(([icon, label, accessibilityLabel, route], index) => (
            <CrewPressable key={route} accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={() => router.push(route)}
              style={({ pressed }) => [styles.tile, index === 1 && styles.captureTile, pressed && styles.pressedText]}>
              <MaterialIcons name={icon} size={22} color={colors.primaryDark} />
              <Text style={[styles.tileLabel, index === 1 && { color: colors.primaryDark }]}>{label}</Text>
            </CrewPressable>
          ))}
        </View>

        {/* SECTION HEADER: Danh sách việc */}
        <View style={styles.taskSectionSummary}>
        <View style={[styles.sectionHeader, stackedHeading && styles.stackedSectionHeader]}>
          <Text style={[typography.titleMd, styles.sectionTitle, compact && styles.compactSectionTitle, stackedHeading && styles.stackedSectionTitle]}>{selectedDay === null ? 'Nhiệm vụ được giao' : `Việc ngày ${dayIndexToShortDate(selectedDay)}`}</Text>
          <CrewPressable
            onPress={() => router.push('/(crew)/tasks')}
            accessibilityRole="button"
            accessibilityLabel="Xem tất cả nhiệm vụ"
            hitSlop={8}
            style={({ pressed }) => [styles.seeAllButton, stackedHeading && styles.stackedSeeAll, pressed && styles.pressedText]}
          >
            <View style={styles.seeAllWrap}>
              <Text style={[typography.labelLg, styles.seeAll, compact && crewCompact.text]}>Xem tất cả</Text>
              <MaterialIcons name="chevron-right" size={18} color={colors.brandGold} />
            </View>
          </CrewPressable>
        </View>
        </View>
        <CrewInboxState inbox={inbox} presentation="home" />
        {/* LIST CÔNG VIỆC: Card thoáng, chip chế độ, mã nhiệm vụ thật, chevron phải */}
        {inbox.enabled && inbox.query.isPending && tasks.length === 0 ? <View testID="crew-home-loading"
          accessible accessibilityRole="progressbar" accessibilityLabel="Đang tải danh sách nhiệm vụ" style={styles.taskList}>
          {[0, 1].map(key => <View key={key} style={styles.loadingCard} importantForAccessibility="no-hide-descendants">
            <View style={[styles.loadingLine, { width: '35%' }]} />
            <View style={[styles.loadingLine, { width: '75%', height: 20 }]} />
            <View style={[styles.loadingLine, { width: '55%' }]} />
          </View>)}
        </View> : null}
        {known && selectedDay === null && inbox.tasks.length > 0 && !tasks.length ? <Text style={typography.bodyMd}>Không có nhiệm vụ chưa hoàn thành trong danh sách đã tải.</Text> : null}
        {known && selectedDay !== null && !tasks.length ? <Text style={typography.bodyMd}>Không có nhiệm vụ đến hạn ngày này.</Text> : null}
        <CrewContentTransition ready={!inbox.query.isPending}>
        <View style={styles.taskList}>
          {tasks.map((task) => {
            return (
              <CrewHomeTaskPressable
                key={task.assignmentId || task.id}
                disabled={!task.projectId || !task.version}
                onPress={() => router.push({ pathname: '/(crew)/wo-detail', params: { id: task.id, projectId: task.projectId, ...crewTaskOpenParam('home') } })}
                accessibilityRole="button"
                accessibilityState={{ disabled: !task.projectId || !task.version }}
                android_ripple={{ color: '#1A1D2029', foreground: true }}
                style={({ pressed }) => [card.frame, pressed && styles.pressedText]}
              >
                <View style={card.identity}>
                  <DisplayCodeText value={task.wo_code || task.id} style={card.code} label={crewTaskDisplayCode(task, inbox.tasks)} />
                  <CrewTaskStatus status={task.status} label={crewStatusLabel(task.status)} />
                </View>
                <CrewTaskSummary task={task} location={crewTaskLocationLabel(task)} deadline={crewDateTime(task.due_label)}>
                  {!task.projectId || !task.version ? <Text style={typography.caption}>Chưa đủ thông tin dự án hoặc phiên bản để mở nhiệm vụ. Hãy tải lại danh sách.</Text> : null}
                </CrewTaskSummary>
              </CrewHomeTaskPressable>
            );
          })}
        </View>
        </CrewContentTransition>
        </View>
      </SafeAreaScreen>
    </View>
  );
}

const styles = StyleSheet.create({
  calendarCard: { marginVertical: 12, gap: 2, padding: 9, borderRadius: 16, borderColor: colors.border, borderWidth: 1 },
  calendarHeader: { paddingLeft: 6, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  calendarTitle: { color: colors.neutral, fontFamily: 'Roboto-Medium', fontSize: 16 },
  weekActions: { flexDirection: 'row', alignItems: 'center' },
  todayBtn: { minHeight: 48, paddingHorizontal: 6, justifyContent: 'center' },
  todayBtnText: { color: colors.accentText },
  weekIconBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  weekStrip: { flexDirection: 'row', marginHorizontal: -7 },
  dayCell: {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: 0,
    minHeight: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  dayCellToday: { borderColor: colors.primary, backgroundColor: colors.accentSubtle },
  dayCellSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayDow: { color: colors.secondary, fontSize: 11, textAlign: 'center' },
  dayNum: { color: colors.neutral, fontVariant: ['tabular-nums'] },
  dayTextSelected: { color: colors.onPrimary },
  dueDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.primaryDark },
  dueDotHidden: { opacity: 0 },
  dueDotSelected: { backgroundColor: colors.onPrimary },
  header: { backgroundColor: colors.neutral },
  compactSectionTitle: { fontSize: 18, lineHeight: 24 },
  scrollContent: { padding: 0 },
  body: { paddingBottom: spacing.screenMargin },
  quickActions: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  tile: { flex: 1, minHeight: 86, alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  captureTile: { backgroundColor: colors.accentSubtle, borderColor: colors.accentBorder },
  tileLabel: { ...typography.labelSm, fontSize: 13, lineHeight: 18, color: colors.neutral, textAlign: 'center' },
  screen: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
  },

  /* Metrics Row */
  metricRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  stackedMetric: { flexBasis: '100%', minHeight: 0 },
  /* Section Header */
  taskSectionSummary: {
    marginBottom: spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 0,
  },
  sectionTitle: {
    color: colors.neutral,
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    fontSize: 18,
    lineHeight: 28,
    fontFamily: 'Roboto-Bold',
  },
  stackedSectionHeader: { flexDirection: 'column', alignItems: 'stretch', gap: 0 },
  stackedSectionTitle: { flex: 0 },
  seeAllButton: { flexShrink: 0, minHeight: 48, justifyContent: 'center' },
  stackedSeeAll: { alignSelf: 'flex-end' },
  seeAllWrap: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  seeAll: {
    color: colors.brandGold,
  },
  pressedText: {
    opacity: 0.7,
  },

  /* Assignment list */
  taskList: {
    gap: 12,
    paddingBottom: spacing.xl,
  },
  loadingCard: { minHeight: 140, padding: spacing.md, gap: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  loadingLine: { height: 16, borderRadius: radius.sm, backgroundColor: colors.border },
});
