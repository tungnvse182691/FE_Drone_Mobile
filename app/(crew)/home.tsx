import React from 'react';
import { ImageBackground, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { CrewPressable, CrewContentTransition } from '../../src/components/crew/CrewMotion';
import { CrewHomeTaskPressable } from '../../src/components/crew/CrewHomeTaskPressable';
import { crewHomeModeTone } from '../../src/components/crew/crewHomeTones';
import { CrewTaskStatus } from '../../src/components/CrewTaskStatus';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { useAuthStore } from '../../src/store/auth';
import { useCrewInbox, CrewInboxState, TASK_MODE_CHIP, crewStatusLabel, crewDateTime, crewTaskCodePreview } from './tasks';
import { crewTaskIsComplete } from '../../src/api/crewApi';
import { crewTaskLocationLabel } from '../../src/utils/crew-task-location';
import { CREW_RECEIVING } from '../../src/constants/routes';

interface CrewMetric {
  label: string;
  value: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  valueColor: string;
  iconColor: string;
  iconBg: string;

}

const CREW_METRICS: CrewMetric[] = [
  {
    label: 'Chưa hoàn thành',
    value: '',
    icon: 'build',
    valueColor: colors.primaryDark,
    iconColor: '#6B5219',
    iconBg: '#FEF9E7',
  },
  {
    label: 'Hoàn thành',
    value: '',
    icon: 'check-circle',
    valueColor: colors.success,
    iconColor: '#2F9E44',
    iconBg: '#E9F7EC',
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
  const stackedHeading = (width - spacing.screenMargin * 2 - spacing.md * 2) / fontScale < 240;
  const stackedMetrics = (width - spacing.screenMargin * 2 - spacing.md * 2 - spacing.sm) / (2 * fontScale) < 120;
  const tasks = inbox.tasks.filter(t => !crewTaskIsComplete(t));
  const displayName = normalizeName(inbox.enabled ? user?.full_name : undefined, 'Chưa có tên tài khoản');
  const employeeCode = inbox.enabled ? user?.employee_code?.trim() || 'Chưa có mã nhân viên' : 'Chưa đăng nhập';

  return (
    <View style={styles.screen}>
      <SafeAreaScreen appearance="crew" scroll contentContainerStyle={styles.scrollContent}>
        <ImageBackground testID="crew-home-terrain-hero" source={require('../../assets/reporter/terrain-road.png')} resizeMode="cover"
          style={[styles.heroImage, { minHeight: Math.max(240, Math.min(width * 0.66, 320)) }]} imageStyle={styles.heroImageRadius}>
        <View style={styles.heroScrim}>
        <AppHeader subtitle="Đội sửa chữa" variant="crewHero" />
        <View style={styles.heroSection}>
          <View style={styles.heroTextCol}>
            <Text style={[typography.caption, styles.heroSub]}>Xin chào,</Text>
            <Text style={[typography.headlineLg, styles.heroName]}>{displayName}</Text>
          </View>
          <View style={styles.badgeWrapper}>
            <Text style={[typography.labelSm, styles.badgeText]}>{employeeCode}</Text>
          </View>
        </View>

        </View>
        </ImageBackground>
        <View style={styles.body}>
        <View style={styles.overview}>
        <View style={styles.metricRow}>
          {CREW_METRICS.map((metric, index) => (
            <View key={metric.label} style={[styles.metricCard, stackedMetrics && styles.stackedMetric, index === 0 ? styles.metricPending : styles.metricDone]}>
              <Text style={[typography.headlineLg, styles.metricValue, index === 0 ? styles.metricPendingValue : styles.metricDoneValue]}>
                {inbox.error || inbox.query.isPending ? '—' : String(index === 0 ? tasks.length : inbox.tasks.filter(crewTaskIsComplete).length)}
              </Text>
              <Text style={[typography.caption, styles.metricLabel]}>{metric.label}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.overviewNote}>Thống kê trong các nhiệm vụ đã tải</Text>
        </View>

        <View testID="crew-home-actions" style={styles.quickActions}>
        {/* Nút inline Chọn nhiệm vụ để chụp ảnh */}
        <CrewPressable
          style={({ pressed }) => [styles.captureBtn, pressed && styles.captureBtnPressed]}
          onPress={() => router.push('/(crew)/tasks')}
          accessibilityRole="button"
          accessibilityLabel="Chọn nhiệm vụ để chụp ảnh"
        >
          <View style={styles.actionIcon}><MaterialIcons name="photo-camera" size={26} color={colors.onPrimary} /></View>
          <Text style={[typography.labelLg, styles.captureBtnText]}>Chọn nhiệm vụ để chụp ảnh</Text>
          <MaterialIcons name="chevron-right" size={24} color={colors.onPrimary} />
        </CrewPressable>

        {/* Nút inline Nhận việc (ACK) — C-11 */}
        <CrewPressable
          style={({ pressed }) => [styles.receivingBtn, pressed && styles.receivingBtnPressed]}
          onPress={() => router.push(CREW_RECEIVING)}
          accessibilityRole="button"
          accessibilityLabel="Nhận việc cần xác nhận"
        >
          <View style={[styles.actionIcon, styles.secondaryActionIcon]}><MaterialIcons name="inbox" size={26} color={colors.neutral} /></View>
          <Text style={[typography.labelLg, styles.receivingBtnText]}>
            Nhận việc cần xác nhận
          </Text>
          <MaterialIcons name="chevron-right" size={18} color={colors.secondary} />
        </CrewPressable>


        </View>

        {/* SECTION HEADER: Danh sách việc */}
        <View style={styles.taskSectionSummary}>
        <View style={[styles.sectionHeader, stackedHeading && styles.stackedSectionHeader]}>
          <Text style={[typography.titleMd, styles.sectionTitle, stackedHeading && styles.stackedSectionTitle]}>Nhiệm vụ chưa hoàn thành</Text>
          <CrewPressable
            onPress={() => router.push('/(crew)/tasks')}
            accessibilityRole="button"
            accessibilityLabel="Xem tất cả nhiệm vụ"
            hitSlop={8}
            style={({ pressed }) => [styles.seeAllButton, stackedHeading && styles.stackedSeeAll, pressed && styles.pressedText]}
          >
            <View style={styles.seeAllWrap}>
              <Text style={[typography.labelLg, styles.seeAll]}>Xem tất cả</Text>
              <MaterialIcons name="chevron-right" size={18} color={colors.brandGold} />
            </View>
          </CrewPressable>
        </View>
        </View>
        {/* LIST CÔNG VIỆC: Card thoáng, chip chế độ, mã nhiệm vụ thật, chevron phải */}
        {inbox.enabled && inbox.query.isPending && tasks.length === 0 ? <View testID="crew-home-loading"
          accessible accessibilityRole="progressbar" accessibilityLabel="Đang tải danh sách nhiệm vụ" style={styles.taskList}>
          {[0, 1].map(key => <View key={key} style={styles.loadingCard} importantForAccessibility="no-hide-descendants">
            <View style={[styles.loadingLine, { width: '35%' }]} />
            <View style={[styles.loadingLine, { width: '75%', height: 20 }]} />
            <View style={[styles.loadingLine, { width: '55%' }]} />
          </View>)}
        </View> : null}
        <CrewContentTransition ready={!inbox.query.isPending}>
        <View style={styles.taskList}>
          {tasks.map((task) => {
            const tone = crewHomeModeTone(task.task_mode);
            return (
              <CrewHomeTaskPressable
                key={task.id}
                disabled={!task.projectId || !task.version}
                onPress={() => router.push({ pathname: '/(crew)/wo-detail', params: { id: task.id, projectId: task.projectId } })}
                accessibilityRole="button"
                accessibilityState={{ disabled: !task.projectId || !task.version }}
                android_ripple={{ color: '#1A1D2029', foreground: true }}
                style={({ pressed }) => [styles.taskCardTouch, pressed && styles.taskCardPressed]}
              >
                <Card style={[styles.taskCard, { borderLeftWidth: 2, borderLeftColor: tone.border }]}>
                  <View style={styles.taskIdentity}>
                    <Text accessibilityLabel={task.wo_code || task.id} style={[typography.labelSm, styles.woCodeText]}>{crewTaskCodePreview(task.wo_code || task.id)}</Text>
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
        <CrewInboxState inbox={inbox} presentation="home" />
        </View>
      </SafeAreaScreen>
    </View>
  );
}

const styles = StyleSheet.create({
  scrollContent: { padding: 0 },
  body: { padding: spacing.screenMargin },
  overview: { marginBottom: spacing.lg, gap: spacing.sm },
  heroImage: { backgroundColor: '#35241C', borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg, overflow: 'hidden' },
  heroImageRadius: { borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
  heroScrim: { flex: 1, backgroundColor: 'rgba(28,20,14,0.08)' },
  overviewNote: { ...typography.caption, color: colors.secondary, fontSize: 12, lineHeight: 18 },
  quickActions: { flexDirection: 'column', gap: spacing.sm, marginBottom: spacing.lg },
  actionIcon: { minWidth: 40, alignItems: 'center', paddingRight: spacing.sm, borderRightWidth: 1, borderRightColor: 'rgba(255,249,243,0.5)' },
  secondaryActionIcon: { borderRightColor: colors.border },
  taskIdentity: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 },
  screen: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
  },

  /* Hero Section */
  heroSection: {
    flexDirection: 'column',
    gap: spacing.sm,
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.screenMargin,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
  },
  heroTextCol: {
    minWidth: 0,
  },
  heroSub: {
    color: '#EAD8CA',
    marginBottom: 2,
  },
  heroName: {
    color: '#FFFFFF',
    fontSize: 28,
    lineHeight: 36,
    fontFamily: 'Roboto-Bold',
  },
  badgeWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    maxWidth: '100%',
  },
  badgeText: {
    color: '#EAD8CA',
    fontSize: 12,
    lineHeight: 18,
    flexShrink: 1,
  },

  /* Metrics Row */
  metricRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  metricCard: {
    flex: 1,
    minWidth: 0,
    gap: 4,
    padding: spacing.md,
    borderLeftWidth: 3,
    backgroundColor: colors.surfaceWarm,
    borderRadius: 12,
  },
  stackedMetric: { flexBasis: '100%' },
  metricPending: { borderLeftColor: colors.warning, backgroundColor: colors.accentSubtle },
  metricDone: { borderLeftColor: colors.success, backgroundColor: '#EFF7EF' },
  metricPendingValue: { color: colors.primaryDark },
  metricDoneValue: { color: colors.success },
  metricTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  metricLabel: {
    color: colors.neutral,
    fontFamily: 'Roboto',
    fontSize: 15,
    lineHeight: 22,
  },
  metricIconBox: {
    width: 28,
    height: 28,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricValue: {
    color: '#FFFFFF',
    fontSize: 32,
    lineHeight: 40,
    fontVariant: ['tabular-nums'],
    fontFamily: 'Roboto-Medium',
  },
  metricSub: {
    color: colors.secondary,
    fontSize: 11,
    marginTop: 2,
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
  woCodeBadge: {
    maxWidth: '100%',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: radius.sm,
    backgroundColor: '#F1F3F5',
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
  taskStatus: { width: '100%' },
  loadingCard: { minHeight: 140, padding: spacing.md, gap: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  loadingLine: { height: 16, borderRadius: radius.sm, backgroundColor: colors.border },
});
