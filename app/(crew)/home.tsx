import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { CrewPressable } from '../../src/components/crew/CrewMotion';
import { CrewHomeTaskPressable } from '../../src/components/crew/CrewHomeTaskPressable';
import { CrewTaskStatus } from '../../src/components/CrewTaskStatus';
import { GroupedObjectList } from '../../src/components/ObjectRow';
import { radius, spacing, typography } from '../../src/design-tokens';
import { createCrewStyles } from '../../src/components/crew/crewTheme';
import { crewTaskDisplayCode } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { useCrewInbox, CrewInboxState, TASK_MODE_CHIP, crewStatusLabel, crewDateTime } from './tasks';
import { crewTaskIsComplete } from '../../src/api/crewApi';
import { crewTaskLocationLabel } from '../../src/utils/crew-task-location';
import { CREW_RECEIVING, CREW_TASKS } from '../../src/constants/routes';

export default function CrewHomeScreen() {
  const router = useRouter();
  const inbox = useCrewInbox();
  const { styles, colors, tones } = useStyles();
  const tasks = inbox.tasks.filter(task => !crewTaskIsComplete(task));
  const countsPending = !!inbox.error || !!inbox.query.isPending;
  const quickActions = [
    { label: 'Chọn nhiệm vụ để chụp ảnh', icon: 'photo-camera' as const, route: CREW_TASKS, tone: tones.accent },
    { label: 'Nhận việc cần xác nhận', icon: 'inbox' as const, route: CREW_RECEIVING, tone: tones.info },
  ];

  return (
    <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Công việc" />}>
      <View testID="crew-home-actions" style={styles.actions}>
        <GroupedObjectList>
          {quickActions.map((action, index) => (
            <CrewPressable key={action.route} onPress={() => router.push(action.route)}
              accessibilityRole="button" accessibilityLabel={action.label}
              style={({ pressed }) => [styles.action, index > 0 && styles.divider, pressed && styles.pressed]}>
              <View style={[styles.glyph, { backgroundColor: action.tone.background }]}>
                <MaterialIcons name={action.icon} size={20} color={action.tone.foreground} />
              </View>
              <Text style={styles.actionLabel}>{action.label}</Text>
              <MaterialIcons name="chevron-right" size={18} color={colors.muted} />
            </CrewPressable>
          ))}
        </GroupedObjectList>
      </View>

      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Nhiệm vụ được giao</Text>
        <CrewPressable onPress={() => router.push(CREW_TASKS)} accessibilityRole="button"
          accessibilityLabel="Xem tất cả nhiệm vụ" style={styles.sectionAction}>
          <Text style={styles.link}>Xem tất cả</Text>
        </CrewPressable>
      </View>
      <Text style={styles.summary}>Đã tải · {countsPending ? '—' : tasks.length} chưa hoàn thành · {countsPending ? '—' : inbox.tasks.length - tasks.length} hoàn thành</Text>
      {inbox.enabled && inbox.query.isPending && tasks.length === 0 ? (
        <View testID="crew-home-loading" accessible accessibilityRole="progressbar" accessibilityLabel="Đang tải danh sách nhiệm vụ">
          <GroupedObjectList>
            {[0, 1].map(key => <View key={key} style={[styles.action, key > 0 && styles.divider]} importantForAccessibility="no-hide-descendants">
              <View style={styles.skeletonGlyph} />
              <View style={styles.copy}>
                <View style={[styles.skeletonLine, { width: '70%' }]} />
                <View style={[styles.skeletonLine, { width: '48%' }]} />
              </View>
            </View>)}
          </GroupedObjectList>
        </View>
      ) : null}
      <CrewInboxState inbox={inbox} presentation="home" />

      {tasks.length ? <GroupedObjectList>
        {tasks.map((task, index) => {
          const disabled = !task.projectId || !task.version;
          const mode = TASK_MODE_CHIP[task.task_mode];
          const tone = task.task_mode === 'MEASURE_ONLY' ? tones.info
            : task.task_mode === 'INSPECT_AND_REPAIR' || task.task_mode === 'CONDITIONAL_FT' ? tones.accent : tones.neutral;
          return (
            <CrewHomeTaskPressable key={task.assignmentId || task.id} disabled={disabled}
              onPress={() => router.push({ pathname: '/(crew)/wo-detail', params: { id: task.id, projectId: task.projectId } })}
              accessibilityRole="button" accessibilityState={{ disabled }}
              style={({ pressed }) => [styles.taskRow, index > 0 && styles.divider, pressed && styles.pressed]}>
              <View style={[styles.glyph, { backgroundColor: tone.background }]}>
                <MaterialIcons name={task.task_mode === 'MEASURE_ONLY' ? 'straighten' : 'build'} size={19} color={tone.foreground} />
              </View>
              <View style={styles.copy}>
                <Text style={styles.taskTitle}>{task.title || 'Nhiệm vụ hiện trường'}</Text>
                <DisplayCodeText value={task.wo_code || task.id} style={styles.code} label={crewTaskDisplayCode(task, inbox.tasks)} />
                <Text style={styles.meta}>{[mode.label, crewTaskLocationLabel(task), task.distance_label !== '—' ? task.distance_label : null].filter(Boolean).join(' · ')}</Text>
                {task.due_label && task.due_label !== '—' ? <Text style={[styles.meta, task.due_urgency === 'urgent' && { color: colors.error }]}>Hạn {crewDateTime(task.due_label)}</Text> : null}
                {disabled ? <Text style={styles.meta}>Chưa đủ thông tin dự án hoặc phiên bản để mở nhiệm vụ. Hãy tải lại danh sách.</Text> : null}
              </View>
              <View style={styles.tail}>
                <CrewTaskStatus status={task.status} label={crewStatusLabel(task.status)} />
                {!disabled ? <MaterialIcons name="chevron-right" size={18} color={colors.muted} /> : null}
              </View>
            </CrewHomeTaskPressable>
          );
        })}
      </GroupedObjectList> : null}
    </SafeAreaScreen>
  );
}

const useStyles = createCrewStyles(({ colors, tones }) => ({
  colors, tones,
  styles: StyleSheet.create({
    actions: { marginBottom: spacing.sm },
    action: { minHeight: 68, paddingHorizontal: 12, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 12 },
    actionLabel: { ...typography.labelLg, color: colors.onSurface, flex: 1 },
    glyph: { width: 40, height: 40, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.divider },
    pressed: { backgroundColor: colors.surfaceHover },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    sectionTitle: { ...typography.titleMd, color: colors.onSurface, flexShrink: 1 },
    sectionAction: { minHeight: 48, justifyContent: 'center' },
    link: { ...typography.labelLg, color: colors.accentText },
    summary: { ...typography.caption, color: colors.muted, marginBottom: spacing.sm },
    taskRow: { minHeight: 68, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 },
    copy: { flex: 1, minWidth: 0, gap: 3 },
    taskTitle: { ...typography.labelLg, color: colors.onSurface },
    code: { ...typography.labelSm, color: colors.accentText },
    meta: { ...typography.caption, color: colors.muted },
    tail: { maxWidth: '34%', flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
    skeletonGlyph: { width: 40, height: 40, borderRadius: radius.full, backgroundColor: colors.border },
    skeletonLine: { height: 10, borderRadius: radius.sm, backgroundColor: colors.border },
  }),
}));
