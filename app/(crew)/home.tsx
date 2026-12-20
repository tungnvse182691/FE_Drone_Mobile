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
import { crewHomeModeTone } from '../../src/components/crew/crewHomeTones';
import { CrewTaskStatus } from '../../src/components/CrewTaskStatus';
import { warmColors as colors, radius, spacing, warmTypography as typography, crewCompact } from '../../src/design-tokens';
import { crewAdaptiveLayout } from '../../src/components/crew/crewAdaptiveLayout';
import { useAuthStore } from '../../src/store/auth';
import { crewTaskDisplayCode } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { useCrewInbox, CrewInboxState, TASK_MODE_CHIP, crewStatusLabel, crewDateTime } from './tasks';
import { crewTaskIsComplete } from '../../src/api/crewApi';
import { crewTaskLocationLabel } from '../../src/utils/crew-task-location';
import { OverviewRoadImage, homeOverviewStyles as overview } from '../../src/components/OverviewRoadImage';
import { CREW_GROUP_BATCHES, CREW_RECEIVING } from '../../src/constants/routes';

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


interface CrewMetric {
  label: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  tone: string;
  background: string;
}

const CREW_METRICS: CrewMetric[] = [
  {
    label: 'Chưa hoàn thành',
    icon: 'list',
    tone: colors.primaryDark,
    background: colors.accentSoft,
  },
  {
    label: 'Hoàn thành',
    icon: 'check-circle-outline',
    tone: colors.success,
    background: `${colors.success}0D`,
  },
];

/** Bỏ phần vai trò trong ngoặc, ví dụ "Nguyễn Văn Tuấn (Kỹ thuật viên)" -> "Nguyễn Văn Tuấn" */
function normalizeName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').replace(/\s*\([^)]*\)/g, '').trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

export default function CrewHomeScreen() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const inbox = useCrewInbox();
  const { width, fontScale } = useWindowDimensions();
  const { compact, inset, stackedHomeMetrics: stackedMetrics } = crewAdaptiveLayout(width, fontScale);
  const stackedHeading = (width - spacing.screenMargin * 2 - spacing.md * 2) / fontScale < 240;
  const dark = useColorScheme?.() === 'dark';
  const narrowWeek = width < 384 || fontScale > 1;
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
  const open = inbox.tasks.filter(t => !crewTaskIsComplete(t));
  const tasks = selectedDay === null ? open : inbox.tasks.filter(t => dueDay(t) === selectedDay);
  const today = inbox.tasks.filter(t => dueDay(t) === todayDay);
  const done = today.filter(t => crewTaskIsComplete(t) || t.status?.toUpperCase() === 'SUBMITTED').length;
  const known = inbox.enabled && !inbox.error && !inbox.query.isPending;
  const displayName = normalizeName(inbox.enabled ? user?.full_name : undefined, (inbox.enabled && user?.employee_code?.trim() || 'Chưa có tên tài khoản'));
  const dateLabel = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
  return (
    <View style={styles.screen}>
      <SafeAreaScreen appearance="crew" scroll contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}><AppHeader subtitle={dateLabel} title={`Chào ${displayName}!`} variant="crewHero" /></View>
        <View style={[styles.body, { paddingHorizontal: inset }]}>
        <View testID="crew-home-terrain-hero" style={[overview.card, overview.body]}>
          <OverviewRoadImage testID="crew-home-agenda-art" source={require('../../assets/reporter/terrain-road.png')} />
          <View style={overview.heading}>
            <Text style={overview.title}>Tiến độ hôm nay</Text>
            {known && !today.length ? <Text style={overview.description}>Chưa có việc đến hạn hôm nay</Text> : null}
            {known && today.length > 0 ? <Text style={overview.description}><Text style={overview.metric}>{done}/{today.length}</Text> đã nộp</Text> : null}
            {known && today.length > 0 ? <View style={overview.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: today.length, now: done }}>
              <View style={[overview.progressFill, { width: `${100 * done / today.length}%` }]} />
            </View> : null}
          </View>
          <View style={[overview.panel, dark && overview.darkPanel]}>
        <View style={styles.metricRow}>
          {CREW_METRICS.map((metric, index) => (
            <View key={metric.label} style={[overview.statCell, index > 0 && overview.statDivider, stackedMetrics && styles.stackedMetric]}>
              <View style={styles.metricTopRow}>
                <MaterialIcons name={metric.icon} size={compact ? 21 : 23} color={metric.tone} importantForAccessibility="no" />
                <Text style={[overview.statCount, { color: metric.tone }]}>
                  {inbox.error || inbox.query.isPending ? '—' : String(index === 0 ? open.length : inbox.tasks.filter(crewTaskIsComplete).length)}
                </Text>
              </View>
              <Text style={[overview.statLabel]}>{metric.label}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.scopeNote}>Thống kê trong các nhiệm vụ đã tải</Text>
        </View>
        </View>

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
                      {!narrowWeek && i < 6 ? `Thứ ${i + 2}` : WEEKDAY_LABELS[i]}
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
        <View testID="crew-home-actions" style={[styles.quickActions, compact && styles.compactSection]}>
        <CrewPressable accessibilityRole="button" accessibilityLabel="Lô đo và nhóm sửa chữa" onPress={() => router.push(CREW_GROUP_BATCHES)}
          style={({ pressed }) => [styles.receivingBtn, compact && styles.compactAction, pressed && styles.receivingBtnPressed]}>
          <MaterialIcons name="assignment" size={22} color={colors.neutral} />
          <Text style={[typography.labelLg, styles.receivingBtnText]}>Lô đo và nhóm sửa chữa</Text>
          <MaterialIcons name="chevron-right" size={18} color={colors.secondary} />
        </CrewPressable>
        {/* Nút inline Chọn nhiệm vụ để chụp ảnh */}
        <CrewPressable
          style={({ pressed }) => [styles.captureBtn, compact && styles.compactAction, pressed && styles.captureBtnPressed]}
          onPress={() => router.push('/(crew)/tasks')}
          accessibilityRole="button"
          accessibilityLabel="Chọn nhiệm vụ để chụp ảnh"
        >
          <View style={[styles.actionIcon, compact && styles.compactActionIcon]}><MaterialIcons name="photo-camera" size={compact ? 22 : 26} color={colors.onPrimary} /></View>
          <Text style={[typography.labelLg, styles.captureBtnText, compact && crewCompact.text]}>Chọn nhiệm vụ để chụp ảnh</Text>
          <MaterialIcons name="chevron-right" size={24} color={colors.onPrimary} />
        </CrewPressable>

        {/* Nút inline Nhận việc (ACK) — C-11 */}
        <CrewPressable
          style={({ pressed }) => [styles.receivingBtn, compact && styles.compactAction, pressed && styles.receivingBtnPressed]}
          onPress={() => router.push(CREW_RECEIVING)}
          accessibilityRole="button"
          accessibilityLabel="Nhận việc cần xác nhận"
        >
          <View style={[styles.actionIcon, styles.secondaryActionIcon, compact && styles.compactActionIcon]}><MaterialIcons name="inbox" size={compact ? 22 : 26} color={colors.neutral} /></View>
          <Text style={[typography.labelLg, styles.receivingBtnText, compact && crewCompact.text]}>
            Nhận việc cần xác nhận
          </Text>
          <MaterialIcons name="chevron-right" size={18} color={colors.secondary} />
        </CrewPressable>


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
        {known && selectedDay !== null && !tasks.length ? <Text style={typography.bodyMd}>Không có nhiệm vụ đến hạn ngày này.</Text> : null}
        <CrewContentTransition ready={!inbox.query.isPending}>
        <View style={styles.taskList}>
          {tasks.map((task) => {
            const tone = crewHomeModeTone(task.task_mode);
            return (
              <CrewHomeTaskPressable
                key={task.id}
                disabled={!task.projectId || !task.version}
                onPress={() => router.push({ pathname: '/(crew)/wo-detail', params: { id: task.id, projectId: task.projectId, ...crewTaskOpenParam('home') } })}
                accessibilityRole="button"
                accessibilityState={{ disabled: !task.projectId || !task.version }}
                android_ripple={{ color: '#1A1D2029', foreground: true }}
                style={({ pressed }) => [styles.taskCardTouch, pressed && styles.taskCardPressed]}
              >
                <Card style={[styles.taskCard, compact && { padding: crewCompact.inset }, { borderLeftWidth: 2, borderLeftColor: tone.border }]}>
                  <View style={styles.taskIdentity}>
                    <DisplayCodeText value={task.wo_code || task.id} style={[typography.labelSm, styles.woCodeText]} label={crewTaskDisplayCode(task, inbox.tasks)} />
                    <CrewTaskStatus status={task.status} label={crewStatusLabel(task.status)} />
                  </View>
                  {/* Hàng 1: Chip chế độ + Hạn xử lý */}
                  <View style={styles.taskCardHeader}>
                    <View
                      style={[
                        styles.modeChip,
                        { backgroundColor: tone.background },
                      ]}
                    >
                      <Text
                        style={[
                          typography.labelSm,
                          styles.modeChipText,
                          { color: tone.foreground },
                        ]}
                      >
                        {TASK_MODE_CHIP[task.task_mode].label}
                      </Text>
                    </View>

                    {task.due_label ? (
                      <View style={styles.dueWrap}>
                        <MaterialIcons
                          name={task.due_urgency === 'urgent' ? 'alarm' : 'access-time'}
                          size={13}
                          color={task.due_urgency === 'urgent' ? colors.error : colors.secondary}
                        />
                        <Text
                          style={[
                            typography.caption,
                            styles.dueText,
                            task.due_urgency === 'urgent' && styles.dueTextUrgent,
                          ]}
                        >
                          {crewDateTime(task.due_label)}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Hàng 2: Tiêu đề công việc 16px rõ nét ngoài nắng */}
                  <Text style={[typography.titleMd, styles.taskTitle]}>
                    {task.title || 'Nhiệm vụ hiện trường'}
                  </Text>

                  {/* Hàng 3: Dòng tuyến • trạm • lý trình kèm icon near-me */}
                  <View style={styles.locationRow}>
                    <Text style={[typography.bodyMd, styles.locationText]}>
                      {crewTaskLocationLabel(task)}
                    </Text>
                  </View>

                  {!task.projectId || !task.version ? <Text style={typography.caption}>Chưa đủ thông tin dự án hoặc phiên bản để mở nhiệm vụ. Hãy tải lại danh sách.</Text> : null}
                  {/* Hàng 4: Footer thẻ với mã WO nhỏ + khoảng cách + chevron */}
                  <View style={styles.taskCardFooter}>
                    <View style={styles.footerLeftMeta}>
                      {task.distance_label ? (
                        <Text style={[typography.caption, styles.distanceText]}>
                          • {task.distance_label}
                        </Text>
                      ) : null}
                    </View>

                    <View style={styles.actionPrompt}>
                      <Text style={[typography.caption, styles.actionPromptText]}>Chi tiết</Text>
                      <MaterialIcons name="chevron-right" size={18} color={colors.secondary} />
                    </View>
                  </View>
                </Card>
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
  scopeNote: { color: '#4D453E', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  calendarCard: { marginVertical: spacing.sm, gap: 2, padding: 9, borderRadius: 22 },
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
  compactSection: { marginBottom: spacing.md },
  compactAction: { minHeight: 52, paddingVertical: spacing.sm, gap: spacing.sm },
  compactActionIcon: { minWidth: 32 },
  compactSectionTitle: { fontSize: 18, lineHeight: 24 },
  scrollContent: { padding: 0 },
  body: { padding: spacing.screenMargin },
  quickActions: { flexDirection: 'column', gap: spacing.sm, marginBottom: spacing.lg },
  actionIcon: { minWidth: 40, alignItems: 'center', paddingRight: spacing.sm, borderRightWidth: 1, borderRightColor: 'rgba(255,249,243,0.5)' },
  secondaryActionIcon: { borderRightColor: colors.border },
  taskIdentity: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 },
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
  metricTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },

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
    fontSize: 20,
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

  /* Capture Button */
  captureBtn: {
    alignSelf: 'stretch',
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    backgroundColor: colors.primary,
    minHeight: 58,
    borderRadius: radius.lg,
    paddingHorizontal: 12,
  },
  captureBtnPressed: {
    opacity: 0.84,
  },
  captureBtnText: {
    color: colors.onPrimary,
    flex: 1,
    textAlign: 'left',
    lineHeight: 22,
  },

  /* Receiving (ACK) Button — C-11 */
  receivingBtn: {
    alignSelf: 'stretch',
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    backgroundColor: colors.accentSubtle,
    minHeight: 58,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
  },
  receivingBtnText: {
    color: colors.neutral,
    flex: 1,
    textAlign: 'left',
    lineHeight: 22,
  },
  receivingBtnPressed: { backgroundColor: '#EDF0F3' },

  /* Task List & Card */
  taskList: {
    gap: 12,
    paddingBottom: spacing.xl,
  },
  taskCardTouch: {
    minHeight: 48,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  taskCardPressed: {
    opacity: 0.92,
  },
  taskCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.cardPadding,
    elevation: 0,
    shadowOpacity: 0,
  },
  taskCardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: radius.full,
    maxWidth: '100%',
    flexShrink: 1,
  },
  modeChipText: {
    letterSpacing: 0.2,
    fontSize: 12,
    lineHeight: 18,
    flexShrink: 1,
  },
  dueWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 1,
  },
  dueText: {
    color: colors.secondary,
    flexShrink: 1,
  },
  dueTextUrgent: {
    color: colors.error,
    fontFamily: 'Roboto-Medium',
  },
  taskTitle: {
    color: colors.neutral,
    fontSize: 16,
    lineHeight: 22,
    marginBottom: 6,
    fontFamily: 'Roboto-Medium',
    fontWeight: '400',
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: spacing.sm,
  },
  locationText: {
    color: colors.secondary,
    flex: 1,
    fontSize: 13,
  },
  taskCardFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceAlt,
  },
  footerLeftMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    alignItems: 'center',
    flexShrink: 1,
  },
  woCodeText: {
    color: colors.neutral,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: 'Roboto-Medium',
  },
  distanceText: {
    color: colors.secondary,
  },
  actionPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  actionPromptText: {
    color: colors.secondary,
    fontSize: 12,
  },
  loadingCard: { minHeight: 140, padding: spacing.md, gap: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  loadingLine: { height: 16, borderRadius: radius.sm, backgroundColor: colors.border },
});
