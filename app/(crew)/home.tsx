import React, { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Modal, Pressable, StyleSheet, Text, View, useColorScheme, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { OverviewRoadImage } from '../../src/components/OverviewRoadImage';
import { Card } from '../../src/components/Card';
import { CrewPressable, CrewContentTransition } from '../../src/components/crew/CrewMotion';
import { CrewHomeTaskPressable } from '../../src/components/crew/CrewHomeTaskPressable';
import { crewHomeModeTone } from '../../src/components/crew/crewHomeTones';
import { CrewTaskStatus } from '../../src/components/CrewTaskStatus';
import { warmColors as colors, reporterTerrain, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { crewAdaptiveLayout } from '../../src/components/crew/crewAdaptiveLayout';
import { useAuthStore } from '../../src/store/auth';
import { crewTaskDisplayCode } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { useCrewInbox, CrewInboxState, CrewReceivingChoices, TASK_MODE_CHIP, crewStatusLabel, crewDateTime } from './tasks';
import { crewAssignmentCanOpen, crewTaskIsComplete, type CrewTask } from '../../src/api/crewApi';
import { crewTaskLocationLabel } from '../../src/utils/crew-task-location';
import { crewTaskOpenParam } from '../../src/utils/crewTaskOpenTrace';
import { CREW_NOTIFICATIONS } from '../../src/constants/routes';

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
  const { inset } = crewAdaptiveLayout(width, fontScale);
  const dark = useColorScheme?.() === 'dark';
  const narrowWeek = width < 384 || fontScale > 1;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);
  const todayDay = vietnamDayIndex(now);
  const [filter, setFilter] = useState<'all' | 'capture' | 'overdue' | 'undated'>('all');
  const stacked = width / fontScale < 260;
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDetail, setSelectedDetail] = useState<{ id: string; projectId: string } | null>(null);
  const [reduceMotion, setReduceMotion] = useState(true);
  const [receivingOpen, setReceivingOpen] = useState(false);
  const closeTaskSheet = () => { setSelectedDetail(null); setReceivingOpen(false); };
  const openTask = (task: CrewTask) => {
    if (inbox.usingLegacy) {
      closeTaskSheet();
      router.push({ pathname: '/(crew)/wo-detail', params: { id: task.id, projectId: task.projectId, ...crewTaskOpenParam('home') } });
    } else {
      setSelectedDetail({ id: task.id, projectId: task.projectId });
    }
  };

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

  const allTasks = useMemo(() => inbox.tasks.filter(t =>
    !t.isHistory && !['DECLINED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'AWAITING_REPLACEMENT'].includes(t.status.toUpperCase())
  ), [inbox.tasks]);
  const openTasks = useMemo(() => allTasks.filter((t) => !crewTaskIsComplete(t)), [allTasks]);
  // M01 is a loaded inbox. A submission is not a final review decision.
  const submittedTasks = useMemo(() => allTasks.filter(t =>
    t.status.toUpperCase() === 'SUBMITTED' || crewTaskIsComplete(t)
  ), [allTasks]);
  const lists = useMemo(() => {
    const capture = openTasks.filter(t => ['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUPPLEMENTREQUIRED'].includes(t.status.toUpperCase()));
    return {
      all: openTasks,
      offered: openTasks.filter(t => !t.isHistory && ['OFFERED', 'NEWASSIGNED', 'ASSIGNED'].includes(t.status.toUpperCase())),
      capture,
      overdue: capture.filter(t => Date.parse(t.due_label) < now),
      undated: capture.filter(t => !Number.isFinite(Date.parse(t.due_label))),
    };
  }, [openTasks, now]);
  const waitingAcceptCount = lists.offered.length;
  const showFilter = (next: typeof filter) => {
    setSelectedDay(null);
    setFilter(selectedDay === null && filter === next ? 'all' : next);
  };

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
    if (selectedDay === null) return lists[filter];
    return allTasks.filter((t) => {
      const due = Date.parse(t.due_label);
      return Number.isFinite(due) && vietnamDayIndex(due) === selectedDay;
    });
  }, [allTasks, lists, filter, selectedDay]);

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
      submittedTasks.filter((t) => {
        const due = Date.parse(t.due_label);
        return Number.isFinite(due) && vietnamDayIndex(due) === todayDay;
      }).length,
    [submittedTasks, todayDay],
  );

  const progressTotal = todayAllCount;
  const progressDone = todayDoneCount;
  const progressPct = progressTotal > 0 ? Math.round((progressDone / progressTotal) * 100) : 0;

  const displayName = normalizeName(inbox.enabled ? user?.full_name : undefined, 'Chưa có tên tài khoản');
  const progressKnown = !inbox.error && !inbox.query.isPending;
  const dateLabel = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
  const headings = { all: 'Nhiệm vụ được giao', capture: 'Chọn việc để chụp', overdue: 'Việc quá hạn', undated: 'Việc chưa có hạn' };
  const listHeading = selectedDay === null ? headings[filter] : selectedDay === todayDay ? 'Việc hôm nay' : `Việc ngày ${dayIndexToShortDate(selectedDay)}`;

  return (
    <View style={styles.screen}>
      <SafeAreaScreen
        appearance="crew"
        scroll
        header={<AppHeader title={inbox.enabled && user?.full_name?.trim() ? `Chào ${displayName}!` : 'Trang chủ'}
          subtitle={dateLabel} onNotifications={() => router.push(CREW_NOTIFICATIONS)} />}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={[styles.body, { paddingHorizontal: inset }]}>
          <Card style={styles.agendaCard}>
            <View testID="crew-home-agenda" style={styles.agenda}>
              <OverviewRoadImage testID="crew-home-agenda-art" fullBleed source={require('../../assets/reporter/terrain-road.png')} />
              <View pointerEvents="none" style={[styles.agendaScrim, dark && styles.agendaDarkScrim]} />
              <View style={styles.agendaTop}>
                <Text style={[typography.headlineLg, styles.agendaText]}>Tiến độ hôm nay</Text>
                <Text style={[typography.bodyLg, styles.agendaText]} accessibilityLabel={progressKnown ? `${progressDone}/${progressTotal} đã nộp` : undefined}>
                  {progressKnown ? <><Text style={styles.agendaCount}>{progressDone}/{progressTotal}</Text> đã nộp</> : '—'}
                </Text>
                {progressKnown ? <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: progressPct }}>
                  <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
                </View> : null}
              </View>
              <View style={[styles.summaryPanel, dark && styles.summaryPanelDark]}>
                <View style={styles.summaryRow}>
                  {([
                    ['today', 'Hôm nay', todayAllCount, 'event'],
                    ['overdue', 'Quá hạn', lists.overdue.length, 'schedule'],
                    ['undated', 'Chưa có hạn', lists.undated.length, 'description'],
                  ] as const).map(([key, label, count, icon], index) => {
                    const selected = key === 'today' ? selectedDay === todayDay : selectedDay === null && filter === key;
                    return (
                      <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected }}
                        accessibilityLabel={label} style={[styles.summaryCell, index > 0 && styles.summaryDivider, selected && styles.summarySelected]}
                        onPress={() => {
                          if (key !== 'today') return showFilter(key);
                          setWeekOffset(0);
                          setFilter('all');
                          setSelectedDay(selected ? null : todayDay);
                        }}>
                        <Text style={[typography.titleMd, styles.summaryNum, key === 'overdue' && count > 0 && styles.summaryUrgent]}>
                          {inbox.error || inbox.query.isPending ? '—' : String(count)}
                        </Text>
                        <Text style={[typography.caption, styles.summaryLbl, key === 'today' && styles.summaryAccent]}>
                          <MaterialIcons name={icon} size={13} color={key === 'overdue' ? styles.summaryUrgent.color : styles.summaryAccent.color} />{' '}{label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {progressKnown && <Text style={[typography.caption, styles.scopeNote]}>Thống kê trong các nhiệm vụ đã tải</Text>}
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
                    setFilter('all');
                    setSelectedDay(todayDay);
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
                const highlighted = isSelected || (isToday && selectedDay === null && filter === 'all');
                return (
                  <Pressable
                    key={dayIdx}
                    accessibilityRole="button"
                    accessibilityLabel={`${isToday ? 'Hôm nay, ' : ''}${WEEKDAY_LABELS[i]} ${dayIndexToShortDate(dayIdx)}`}
                    accessibilityState={{ selected: isSelected }}
                    style={[
                      styles.dayCell,
                      isToday && styles.dayCellToday,
                      highlighted && styles.dayCellSelected,
                    ]}
                    onPress={() => { setFilter('all'); setSelectedDay((prev) => (prev === dayIdx ? null : dayIdx)); }}
                  >
                    <Text style={[typography.caption, styles.dayDow, highlighted && styles.dayTextSelected]}>
                      {!narrowWeek && i < 6 ? `Thứ ${i + 2}` : WEEKDAY_LABELS[i]}
                    </Text>
                    <Text style={[typography.labelLg, styles.dayNum, highlighted && styles.dayTextSelected]}>
                      {dayIndexToDayNumber(dayIdx)}
                    </Text>
                    <View style={[styles.dueDot, !hasDue && styles.dueDotHidden, highlighted && styles.dueDotSelected]} />
                  </Pressable>
                );
              })}
            </View>
          </Card>

          {/* 2 Compact Quick Links side-by-side: Nhận việc + Chụp ảnh */}
          <View testID="crew-home-actions" style={[styles.quickLinksRow, stacked && styles.stack]}>
            <CrewPressable
              style={({ pressed }) => [styles.quickLink, styles.quickLinkPrimary, pressed && styles.pressed]}
              onPress={() => setReceivingOpen(true)}
              accessibilityState={{ selected: receivingOpen, expanded: receivingOpen }}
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
              onPress={() => showFilter('capture')}
              accessibilityState={{ selected: selectedDay === null && filter === 'capture' }}
              accessibilityRole="button"
              accessibilityLabel="Chọn nhiệm vụ để chụp ảnh"
            >
              <MaterialIcons name="photo-camera" size={20} color={colors.neutral} />
              <Text style={[typography.labelLg, styles.quickLinkSecondaryText]}>Chụp ảnh</Text>
            </CrewPressable>
          </View>

          {/* Section Header: Compact Task List */}
          <View style={[styles.sectionHeader, stacked && styles.stack]}>
            <Text style={[typography.titleMd, styles.sectionTitle, stacked && { flex: 0 }]}>{listHeading}</Text>
            <CrewPressable
              onPress={() => router.push('/(crew)/tasks')}
              accessibilityRole="button"
              accessibilityLabel="Xem tất cả nhiệm vụ"
              hitSlop={8}
              style={({ pressed }) => [styles.seeAllButton, stacked && { alignSelf: 'flex-end' }, pressed && styles.pressed]}
            >
              <View style={styles.seeAllWrap}>
                <Text style={[typography.labelLg, styles.seeAll]}>Xem tất cả</Text>
                <MaterialIcons name="chevron-right" size={16} color={colors.accentText} />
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
              {(selectedDay !== null || filter !== 'all') && dayTasks.length === 0 && !inbox.query.isPending && !inbox.error ? (
                <Card style={styles.emptyDayCard}>
                  <Text style={[typography.bodyMd, styles.muted]}>
                    {selectedDay === null ? 'Không có nhiệm vụ phù hợp trong danh sách đã tải.' : `Không có nhiệm vụ hạn ngày ${dayIndexToShortDate(activeDay)}.`}
                  </Text>
                </Card>
              ) : null}
              {dayTasks.map((task) => {
                const tone = crewHomeModeTone(task.task_mode);
                const canOpen = inbox.usingLegacy ? crewAssignmentCanOpen(task) : Boolean(task.projectId && task.version);
                return (
                  <CrewHomeTaskPressable
                    key={task.assignmentId || task.id}
                    testID={`crew-home-task-${task.id}`}
                    disabled={!canOpen}
                    onPress={() => {
                      if (canOpen) {
                        openTask(task);
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !canOpen }}
                    android_ripple={{ color: '#1A1D2029', foreground: true }}
                    style={({ pressed }) => [styles.taskCardTouch, pressed && styles.pressed]}
                  >
                    <Card style={styles.taskCard}>
                      <View style={[styles.modeTile, { backgroundColor: dark ? colors.accentSubtle : tone.background }]}>
                        <MaterialIcons name={tone.icon} size={26} color={dark ? colors.accentText : tone.foreground} accessibilityLabel={TASK_MODE_CHIP[task.task_mode].label} />
                      </View>
                      <View style={styles.taskInfo}>
                        <View style={styles.taskIdentity}>
                          <DisplayCodeText value={task.wo_code || task.id} style={[typography.labelSm, styles.woCodeText]}
                            label={crewTaskDisplayCode(task, inbox.tasks)} />
                          <CrewTaskStatus status={task.status} label={crewStatusLabel(task.status)} />
                        </View>
                        <Text style={[typography.titleMd, styles.taskTitle]}>{task.title || 'Nhiệm vụ hiện trường'}</Text>
                        <View style={styles.locationRow}>
                          <MaterialIcons name="place" size={14} color={colors.secondary} />
                          <Text style={[typography.caption, styles.locationText]}>{crewTaskLocationLabel(task)}</Text>
                        </View>
                        <View style={styles.taskCardFooter}>
                          {task.due_label ? <View style={styles.dueWrap}>
                            <MaterialIcons name="schedule" size={13} color={task.due_urgency === 'urgent' ? colors.error : colors.secondary} />
                            <Text style={[typography.caption, styles.dueText, task.due_urgency === 'urgent' && styles.dueTextUrgent]}>
                              {crewDateTime(task.due_label)}
                            </Text>
                          </View> : null}
                          <View style={styles.actionPrompt}>
                            <Text style={[typography.caption, styles.actionPromptText]}>Chi tiết</Text>
                            <MaterialIcons name="chevron-right" size={16} color={colors.accentText} />
                          </View>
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
      {selectedDetail || receivingOpen ? (
        <Modal
          visible
          transparent
          animationType={reduceMotion ? 'none' : 'slide'}
          onRequestClose={closeTaskSheet}
        >
          <View style={styles.modalRoot}>
            <Pressable
              style={StyleSheet.absoluteFill}
              accessible={false}
              onPress={closeTaskSheet}
            />
            {selectedDetail ? (() => {
              const { CrewR4TaskWorkflowPanel } = require('../../src/components/crew/CrewR4TaskWorkflowPanel') as typeof import('../../src/components/crew/CrewR4TaskWorkflowPanel');
              return (
                <CrewR4TaskWorkflowPanel
                  projectId={selectedDetail.projectId}
                  taskId={selectedDetail.id}
                  presentation="sheet"
                  onClose={closeTaskSheet}
                />
              );
            })() : <CrewReceivingChoices tasks={lists.offered} hasMore={!!inbox.query.hasNextPage} loading={!!inbox.query.isPending}
              unavailable={!!inbox.error} onClose={closeTaskSheet}
              onSelect={openTask} />}
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  scrollContent: { padding: 0, paddingBottom: 24 },
  body: { gap: 12 },
  agendaCard: { padding: 0, borderRadius: 22, overflow: 'hidden' },
  agenda: { backgroundColor: reporterTerrain.header, padding: spacing.sm },
  agendaScrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(28,20,14,0.25)' },
  agendaDarkScrim: { backgroundColor: 'rgba(28,20,14,0.36)' },
  agendaTop: { paddingTop: spacing.sm, paddingHorizontal: spacing.sm, paddingBottom: 48, gap: spacing.xs },
  agendaText: { color: reporterTerrain.onHeader },
  agendaCount: { color: '#FFDFB2', fontFamily: 'Roboto-Bold', fontSize: 32, lineHeight: 38, fontVariant: ['tabular-nums'] },
  progressTrack: { height: 9, width: '55%', marginTop: spacing.xs, borderRadius: radius.full, borderWidth: 1,
    borderColor: 'rgba(255,240,221,0.42)', backgroundColor: 'rgba(255,240,221,0.24)', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radius.full, backgroundColor: '#FFDFB2' },
  summaryPanel: { padding: spacing.xs, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,249,240,0.48)',
    backgroundColor: 'rgba(255,240,221,0.88)', overflow: 'hidden' },
  summaryPanelDark: { backgroundColor: 'rgba(244,222,192,0.88)' },
  summaryRow: { flexDirection: 'row' },
  summaryCell: { flex: 1, minWidth: 0, minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: spacing.xs },
  summaryDivider: { borderLeftWidth: 1, borderLeftColor: 'rgba(91,58,35,0.20)' },
  summarySelected: { backgroundColor: 'rgba(184,60,8,0.09)' },
  summaryNum: { color: '#21160F', fontVariant: ['tabular-nums'] },
  summaryUrgent: { color: '#A3263E' },
  summaryLbl: { color: '#4D453E', textAlign: 'center' },
  summaryAccent: { color: '#9B3107' },
  scopeNote: { color: '#4D453E', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  calendarCard: { gap: 2, padding: 9, borderRadius: 22 },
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
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  quickLinksRow: { flexDirection: 'row', gap: 10 },
  quickLink: {
    flex: 1,
    minHeight: 48,
    borderRadius: 16,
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
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: -2, marginBottom: -6 },
  sectionTitle: { color: colors.neutral, flex: 1 },
  seeAllButton: { minHeight: 48, justifyContent: 'center' },
  seeAllWrap: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  seeAll: { color: colors.accentText },
  taskList: { gap: 10 },
  taskCardTouch: { borderRadius: 20 },
  taskCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 20 },
  modeTile: { width: 56, height: 68, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  taskInfo: { flex: 1, gap: 3, minWidth: 0 },
  taskIdentity: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 6, rowGap: 2 },
  woCodeText: { color: colors.accentText, flexShrink: 1 },
  dueWrap: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  dueText: { color: colors.secondary, flexShrink: 1 },
  dueTextUrgent: { color: colors.error, fontFamily: 'Roboto-Medium' },
  taskTitle: { color: colors.neutral, fontSize: 16, lineHeight: 20 },
  taskCardFooter: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  locationText: { color: colors.secondary, flex: 1 },
  actionPrompt: { flexDirection: 'row', alignItems: 'center', gap: 1, marginLeft: 'auto' },
  actionPromptText: { color: colors.accentText },
  emptyDayCard: { padding: spacing.md, alignItems: 'center' },
  muted: { color: colors.secondary },
  loadingCard: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: 10 },
  loadingLine: { height: 14, borderRadius: 4, backgroundColor: '#D8DEE3' },
  pressed: { opacity: 0.85 },
  modalRoot: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay },
});
