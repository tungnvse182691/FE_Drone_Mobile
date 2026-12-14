import React, { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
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
import { CREW_NOTIFICATIONS, CREW_RECEIVING } from '../../src/constants/routes';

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
  const { compact, inset } = crewAdaptiveLayout(width, fontScale);
  const [todayDay] = useState(() => vietnamDayIndex(Date.now()));
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDetail, setSelectedDetail] = useState<{ id: string; projectId: string } | null>(null);
  const [reduceMotion, setReduceMotion] = useState(true);

  useEffect(() => {
    let active = true;
    const check = AccessibilityInfo?.isReduceMotionEnabled;
    if (typeof check === 'function') {
      void check()
        .then((v) => {
          if (active) setReduceMotion(v);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, []);

  const allTasks = inbox.tasks;
  const openTasks = useMemo(() => allTasks.filter((t) => !crewTaskIsComplete(t)), [allTasks]);
  const doneTasks = useMemo(() => allTasks.filter(crewTaskIsComplete), [allTasks]);
  const waitingAcceptCount = useMemo(
    () => openTasks.filter((t) => t.acceptanceOutcome === 'PENDING' || t.status.toUpperCase() === 'OFFERED').length,
    [openTasks],
  );

  const dueDaysWithTasks = useMemo(() => {
    const set = new Set<number>();
    for (const task of allTasks) {
      const due = Date.parse(task.due_label);
      if (Number.isFinite(due)) set.add(vietnamDayIndex(due));
    }
    return set;
  }, [allTasks]);

  const weekStart = mondayOfWeek(todayDay) + weekOffset * 7;
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => weekStart + i),
    [weekStart],
  );

  const activeDay = selectedDay ?? todayDay;
  const dayTasks = useMemo(() => {
    if (selectedDay === null) return openTasks;
    return allTasks.filter((t) => {
      const due = Date.parse(t.due_label);
      return Number.isFinite(due) && vietnamDayIndex(due) === selectedDay;
    });
  }, [allTasks, openTasks, selectedDay]);

  const todayAllCount = useMemo(
    () =>
      allTasks.filter((t) => {
        const due = Date.parse(t.due_label);
        return Number.isFinite(due) && vietnamDayIndex(due) === todayDay;
      }).length,
    [allTasks, todayDay],
  );
  const todayDoneCount = useMemo(
    () =>
      doneTasks.filter((t) => {
        const due = Date.parse(t.due_label);
        return Number.isFinite(due) && vietnamDayIndex(due) === todayDay;
      }).length,
    [doneTasks, todayDay],
  );

  const progressTotal = todayAllCount > 0 ? todayAllCount : allTasks.length;
  const progressDone = todayAllCount > 0 ? todayDoneCount : doneTasks.length;
  const progressPct = progressTotal > 0 ? Math.round((progressDone / progressTotal) * 100) : 0;

  const displayName = normalizeName(inbox.enabled ? user?.full_name : undefined, 'Chưa có tên tài khoản');
  const employeeCode = inbox.enabled ? user?.employee_code?.trim() || 'Chưa có mã nhân viên' : 'Chưa đăng nhập';
  const listHeading = selectedDay === null ? 'Nhiệm vụ được giao' : selectedDay === todayDay ? 'Việc hôm nay' : `Việc ngày ${dayIndexToShortDate(selectedDay)}`;

  return (
    <View style={styles.screen}>
      <SafeAreaScreen
        appearance="crew"
        scroll
        header={<AppHeader subtitle="Đội sửa chữa" onNotifications={() => router.push(CREW_NOTIFICATIONS)} />}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={[styles.body, { paddingHorizontal: inset }]}>
          {/* Compact identity row matching RoadGuard-Crew-Preview-390.html */}
          <View style={styles.topIdentity}>
            <Text style={[typography.titleLg, styles.greeting, compact && crewCompact.headline]} numberOfLines={1}>
              {displayName}
            </Text>
            <Text style={[typography.caption, styles.subhead]}>{employeeCode}</Text>
          </View>

          {/* Compact Today Progress Card */}
          <Card style={styles.agendaCard}>
            <View style={styles.agendaTop}>
              <Text style={[typography.titleMd, styles.agendaTitle]}>Tiến độ hôm nay</Text>
              <Text style={[typography.labelSm, styles.agendaRatio]}>
                {inbox.error || inbox.query.isPending ? '—' : `${progressDone}/${progressTotal} hoàn thành`}
              </Text>
            </View>
            <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: progressPct }}>
              <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
            </View>
            <View style={styles.summaryRow}>
              <View style={styles.summaryCell}>
                <Text style={[typography.titleMd, styles.summaryNum]}>
                  {inbox.error || inbox.query.isPending ? '—' : String(todayAllCount)}
                </Text>
                <Text style={[typography.caption, styles.summaryLbl]}>Hôm nay</Text>
              </View>
              <View style={styles.summaryCell}>
                <Text style={[typography.titleMd, styles.summaryNum, { color: colors.primaryDark }]}>
                  {inbox.error || inbox.query.isPending ? '—' : String(openTasks.length)}
                </Text>
                <Text style={[typography.caption, styles.summaryLbl]}>Đang mở</Text>
              </View>
              <View style={styles.summaryCell}>
                <Text style={[typography.titleMd, styles.summaryNum, { color: colors.success }]}>
                  {inbox.error || inbox.query.isPending ? '—' : String(doneTasks.length)}
                </Text>
                <Text style={[typography.caption, styles.summaryLbl]}>Hoàn thành</Text>
              </View>
            </View>
          </Card>

          {/* Compact Week Calendar */}
          <Card style={styles.calendarCard}>
            <View style={styles.calendarHeader}>
              <Text style={[typography.labelLg, styles.calendarTitle]}>
                {dayIndexToMonthTitle(weekDays[3])}
              </Text>
              <View style={styles.weekActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Về hôm nay"
                  style={styles.todayBtn}
                  onPress={() => {
                    setWeekOffset(0);
                    setSelectedDay(null);
                  }}
                >
                  <Text style={[typography.labelSm, styles.todayBtnText]}>Hôm nay</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tuần trước"
                  style={styles.weekIconBtn}
                  onPress={() => setWeekOffset((w) => w - 1)}
                >
                  <MaterialIcons name="chevron-left" size={20} color={colors.neutral} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tuần sau"
                  style={styles.weekIconBtn}
                  onPress={() => setWeekOffset((w) => w + 1)}
                >
                  <MaterialIcons name="chevron-right" size={20} color={colors.neutral} />
                </Pressable>
              </View>
            </View>
            <View style={styles.weekStrip} accessibilityLabel="Lịch theo hạn nhiệm vụ">
              {weekDays.map((dayIdx, i) => {
                const isToday = dayIdx === todayDay;
                const isSelected = selectedDay === dayIdx;
                const hasDue = dueDaysWithTasks.has(dayIdx);
                return (
                  <Pressable
                    key={dayIdx}
                    accessibilityRole="button"
                    accessibilityLabel={`${isToday ? 'Hôm nay, ' : ''}${WEEKDAY_LABELS[i]} ${dayIndexToShortDate(dayIdx)}`}
                    accessibilityState={{ selected: isSelected }}
                    style={[
                      styles.dayCell,
                      isToday && styles.dayCellToday,
                      isSelected && styles.dayCellSelected,
                    ]}
                    onPress={() => setSelectedDay((prev) => (prev === dayIdx ? null : dayIdx))}
                  >
                    <Text style={[typography.caption, styles.dayDow, isSelected && styles.dayTextSelected]}>
                      {WEEKDAY_LABELS[i]}
                    </Text>
                    <Text style={[typography.labelLg, styles.dayNum, isSelected && styles.dayTextSelected]}>
                      {dayIndexToDayNumber(dayIdx)}
                    </Text>
                    <View style={[styles.dueDot, !hasDue && styles.dueDotHidden, isSelected && styles.dueDotSelected]} />
                  </Pressable>
                );
              })}
            </View>
          </Card>

          {/* 2 Compact Quick Links side-by-side: Nhận việc + Chụp ảnh */}
          <View testID="crew-home-actions" style={styles.quickLinksRow}>
            <CrewPressable
              style={({ pressed }) => [styles.quickLink, styles.quickLinkPrimary, pressed && styles.pressed]}
              onPress={() => router.push(CREW_RECEIVING)}
              accessibilityRole="button"
              accessibilityLabel="Nhận việc"
            >
              <MaterialIcons name="inbox" size={20} color={colors.onPrimary} />
              <Text style={[typography.labelLg, styles.quickLinkPrimaryText]}>Nhận việc</Text>
              {waitingAcceptCount > 0 ? (
                <View style={styles.waitingBadge}>
                  <Text style={[typography.caption, styles.waitingBadgeText]}>{waitingAcceptCount}</Text>
                </View>
              ) : null}
            </CrewPressable>

            <CrewPressable
              style={({ pressed }) => [styles.quickLink, styles.quickLinkSecondary, pressed && styles.pressed]}
              onPress={() => router.push('/(crew)/tasks')}
              accessibilityRole="button"
              accessibilityLabel="Chọn nhiệm vụ để chụp ảnh"
            >
              <MaterialIcons name="photo-camera" size={20} color={colors.neutral} />
              <Text style={[typography.labelLg, styles.quickLinkSecondaryText]}>Chụp ảnh</Text>
            </CrewPressable>
          </View>

          {/* Section Header: Compact Task List */}
          <View style={styles.sectionHeader}>
            <Text style={[typography.titleMd, styles.sectionTitle]}>{listHeading}</Text>
            <CrewPressable
              onPress={() => router.push('/(crew)/tasks')}
              accessibilityRole="button"
              accessibilityLabel="Xem tất cả nhiệm vụ"
              hitSlop={8}
              style={({ pressed }) => [styles.seeAllButton, pressed && styles.pressed]}
            >
              <View style={styles.seeAllWrap}>
                <Text style={[typography.labelLg, styles.seeAll]}>Xem tất cả</Text>
                <MaterialIcons name="chevron-right" size={18} color={colors.brandGold} />
              </View>
            </CrewPressable>
          </View>

          <CrewInboxState inbox={inbox} presentation="home" />

          {inbox.enabled && inbox.query.isPending && dayTasks.length === 0 ? (
            <View
              testID="crew-home-loading"
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel="Đang tải danh sách nhiệm vụ"
              style={styles.taskList}
            >
              {[0, 1].map((key) => (
                <View key={key} style={styles.loadingCard} importantForAccessibility="no-hide-descendants">
                  <View style={[styles.loadingLine, { width: '35%' }]} />
                  <View style={[styles.loadingLine, { width: '75%', height: 18 }]} />
                </View>
              ))}
            </View>
          ) : null}

          <CrewContentTransition ready={!inbox.query.isPending}>
            <View style={styles.taskList}>
              {selectedDay !== null && dayTasks.length === 0 && !inbox.query.isPending && !inbox.error ? (
                <Card style={styles.emptyDayCard}>
                  <Text style={[typography.bodyMd, styles.muted]}>
                    Không có nhiệm vụ hạn ngày {dayIndexToShortDate(activeDay)}.
                  </Text>
                </Card>
              ) : null}
              {dayTasks.map((task) => {
                const tone = crewHomeModeTone(task.task_mode);
                const canOpen = Boolean(task.projectId && task.version);
                return (
                  <CrewHomeTaskPressable
                    key={task.assignmentId || task.id}
                    disabled={!canOpen}
                    onPress={() => {
                      if (canOpen) {
                        setSelectedDetail({ id: task.id, projectId: task.projectId });
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !canOpen }}
                    android_ripple={{ color: '#1A1D2029', foreground: true }}
                    style={({ pressed }) => [styles.taskCardTouch, pressed && styles.pressed]}
                  >
                    <Card style={[styles.taskCard, { borderLeftWidth: 3, borderLeftColor: tone.border }]}>
                      <View style={styles.taskIdentity}>
                        <DisplayCodeText
                          value={task.wo_code || task.id}
                          style={[typography.labelSm, styles.woCodeText]}
                          label={crewTaskDisplayCode(task, inbox.tasks)}
                        />
                        <CrewTaskStatus status={task.status} label={crewStatusLabel(task.status)} />
                      </View>
                      <View style={styles.taskCardHeader}>
                        <View style={[styles.modeChip, { backgroundColor: tone.background }]}>
                          <Text style={[typography.labelSm, styles.modeChipText, { color: tone.foreground }]}>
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
                      <Text style={[typography.titleMd, styles.taskTitle]} numberOfLines={2}>
                        {task.title || 'Nhiệm vụ hiện trường'}
                      </Text>
                      <View style={styles.taskCardFooter}>
                        <Text style={[typography.caption, styles.locationText]} numberOfLines={1}>
                          {crewTaskLocationLabel(task)}
                        </Text>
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

      {/* Unified Bottom Sheet matching app/(crew)/tasks.tsx */}
      {selectedDetail ? (
        <Modal
          visible
          transparent
          animationType={reduceMotion ? 'none' : 'slide'}
          onRequestClose={() => setSelectedDetail(null)}
        >
          <View style={styles.modalRoot}>
            <Pressable
              style={StyleSheet.absoluteFill}
              accessibilityRole="button"
              accessibilityLabel="Đóng chi tiết nhiệm vụ"
              onPress={() => setSelectedDetail(null)}
            />
            {(() => {
              const { CrewR4TaskWorkflowPanel } = require('../../src/components/crew/CrewR4TaskWorkflowPanel') as typeof import('../../src/components/crew/CrewR4TaskWorkflowPanel');
              return (
                <CrewR4TaskWorkflowPanel
                  projectId={selectedDetail.projectId}
                  taskId={selectedDetail.id}
                  presentation="sheet"
                  onClose={() => setSelectedDetail(null)}
                />
              );
            })()}
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceAlt },
  scrollContent: { padding: 0, paddingBottom: 24 },
  body: { paddingTop: spacing.sm, gap: spacing.sm },
  topIdentity: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  greeting: { color: colors.neutral, flex: 1 },
  subhead: { color: colors.secondary },
  agendaCard: { gap: spacing.xs, padding: spacing.sm + 4 },
  agendaTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  agendaTitle: { color: colors.neutral },
  agendaRatio: { color: colors.primaryDark },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: colors.primary },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4 },
  summaryCell: { flex: 1, alignItems: 'center' },
  summaryNum: { color: colors.neutral, fontVariant: ['tabular-nums'] },
  summaryLbl: { color: colors.secondary },
  calendarCard: { gap: spacing.xs, padding: spacing.sm + 2 },
  calendarHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calendarTitle: { color: colors.neutral },
  weekActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  todayBtn: { minHeight: 40, paddingHorizontal: 8, justifyContent: 'center' },
  todayBtnText: { color: colors.primaryDark },
  weekIconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  weekStrip: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
  dayCell: {
    flex: 1,
    minHeight: 54,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  dayCellToday: { borderColor: colors.primary, backgroundColor: colors.accentSoft },
  dayCellSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayDow: { color: colors.secondary, fontSize: 11 },
  dayNum: { color: colors.neutral, fontVariant: ['tabular-nums'] },
  dayTextSelected: { color: colors.onPrimary },
  dueDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.primaryDark },
  dueDotHidden: { opacity: 0 },
  dueDotSelected: { backgroundColor: colors.onPrimary },
  quickLinksRow: { flexDirection: 'row', gap: spacing.sm },
  quickLink: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
  },
  quickLinkPrimary: { backgroundColor: colors.primary },
  quickLinkPrimaryText: { color: colors.onPrimary },
  quickLinkSecondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  quickLinkSecondaryText: { color: colors.neutral },
  waitingBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  waitingBadgeText: { color: colors.onPrimary, fontSize: 11 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  sectionTitle: { color: colors.neutral, flex: 1 },
  seeAllButton: { minHeight: 48, justifyContent: 'center' },
  seeAllWrap: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  seeAll: { color: colors.brandGold },
  taskList: { gap: spacing.sm },
  taskCardTouch: { borderRadius: radius.lg },
  taskCard: { gap: 6, padding: spacing.sm + 4 },
  taskIdentity: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  woCodeText: { color: colors.neutral, flexShrink: 1 },
  taskCardHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  modeChip: { paddingVertical: 2, paddingHorizontal: 8, borderRadius: radius.full },
  modeChipText: { fontSize: 12, lineHeight: 16 },
  dueWrap: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  dueText: { color: colors.secondary },
  dueTextUrgent: { color: colors.error, fontFamily: 'Roboto-Medium' },
  taskTitle: { color: colors.neutral, fontSize: 15, lineHeight: 20 },
  taskCardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 4, borderTopWidth: 1, borderTopColor: colors.surfaceAlt },
  locationText: { color: colors.secondary, flex: 1 },
  actionPrompt: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  actionPromptText: { color: colors.secondary },
  emptyDayCard: { padding: spacing.md, alignItems: 'center' },
  muted: { color: colors.secondary },
  loadingCard: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: 10 },
  loadingLine: { height: 14, borderRadius: 4, backgroundColor: '#D8DEE3' },
  pressed: { opacity: 0.85 },
  modalRoot: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#1A1D2080' },
});
