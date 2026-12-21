import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { MaterialIcons } from '@expo/vector-icons';
import { Card } from '../Card';
import { operatorAppearance } from './appearance';
import { warmColors as colors, warmTypography as typography } from '../../design-tokens';
import type { SurveyTaskV2ResponseDto } from '../../api/droneApi';
import { formatOperatorTaskDeadline, operatorSurveyTypeLabel, operatorTaskDisplayCode, operatorTaskStatusLabel, operatorTaskTargetBand } from '../../api/operator-task-view';

interface OperatorTaskRowProps {
  task: SurveyTaskV2ResponseDto;
  onPress: () => void;
  peerIds?: readonly string[];
}

// Operator-only palette: unknown wire values remain neutral, never successful.
export function operatorTaskVisual(status: string) {
  const key = status?.replace(/_/g, '').toUpperCase();
  if (key === 'SUPPLEMENTREQUIRED') return { background: colors.accentSoft, ink: colors.primaryDark };
  if (['NEWASSIGNED', 'REASSIGNED', 'POSTPONED'].includes(key)) return { background: '#FFF4D6', ink: '#915000' };
  if (['SUBMITTED', 'COMPLETED'].includes(key)) return { background: '#E5F4EB', ink: '#216C50' };
  if (['REJECTED', 'CANCELLED'].includes(key)) return { background: '#FDECEC', ink: '#A42626' };
  if (['ACCEPTED', 'INPROGRESS'].includes(key)) return { background: '#EAF1FF', ink: '#295DA1' };
  return { background: colors.surfaceAlt, ink: colors.secondary };
}

// Presentation only: status and scope remain sourced from the assigned task DTO.
export function OperatorTaskRow({ task, onPress, peerIds = [] }: OperatorTaskRowProps) {
  const label = task.status?.replace(/_/g, '').toUpperCase() === 'NEWASSIGNED' ? 'Chờ nhận' : operatorTaskStatusLabel(task.status);
  const code = operatorTaskDisplayCode(task.id, null, peerIds);
  const deadline = formatOperatorTaskDeadline(task.dueAt);
  const segments = task.scope?.reduce((count, scope) => count + (scope.segmentIds?.length ?? 0), 0) ?? 0;
  const status = task.status?.toUpperCase();
  const scope = [task.projectName?.trim(), operatorTaskTargetBand(task), `${segments} phân đoạn`].filter(Boolean).join(' · ');
  const visual = operatorTaskVisual(task.status);
  const icon = status === 'COMPLETED' ? 'check-circle-outline'
    : status === 'SUBMITTED' ? 'task-alt'
    : ['SUPPLEMENT_REQUIRED', 'SUPPLEMENTREQUIRED'].includes(status) ? 'error-outline'
    : ['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS'].includes(status) ? 'flight-takeoff'
    : ['CANCELLED', 'REJECTED'].includes(status) ? 'cancel'
    : ['NEW_ASSIGNED', 'NEWASSIGNED', 'REASSIGNED', 'POSTPONED'].includes(status) ? 'schedule' : 'help-outline';

  return <AnimatedPressable onPress={onPress} style={styles.touch} pressedScale={0.985}
    android_ripple={{ color: operatorAppearance.pressed }}
    accessibilityRole="button" accessibilityLabel={`Xem nhiệm vụ ${code}, ${operatorSurveyTypeLabel(task.surveyType)}, ${label}, ${scope}${deadline ? `, hạn nộp ${deadline}` : ''}`}>
    <Card style={styles.card}>
      <View style={styles.body}>
        <View style={styles.metadata}>
          <View style={styles.inline}>
            <MaterialIcons name="tag" size={15} color={colors.secondary} />
            <Text style={styles.code}>{code}</Text>
          </View>
          <View style={[styles.status, { backgroundColor: visual.background }]}>
            <MaterialIcons testID="operator-status-icon" name={icon} size={15} color={visual.ink} />
            <Text style={[styles.statusText, { color: visual.ink }]}>{label}</Text>
          </View>
        </View>
        <Text style={styles.title}>{operatorSurveyTypeLabel(task.surveyType)}</Text>
        <View style={styles.inline}>
          <MaterialIcons name="place" size={15} color={colors.secondary} />
          <Text style={styles.metaText}>{scope}</Text>
          {!deadline && <MaterialIcons name="chevron-right" size={20} color={colors.primary} />}
        </View>
        {deadline && <View style={styles.footer}>
          <MaterialIcons name="schedule" size={15} color={colors.secondary} />
          <Text testID="operator-task-deadline" style={styles.metaText}>Hạn nộp <Text style={styles.deadline}>{deadline}</Text></Text>
          <MaterialIcons name="chevron-right" size={20} color={colors.primary} />
        </View>}
      </View>
    </Card>
  </AnimatedPressable>;
}

export function OperatorTaskSkeleton() {
  return <View accessibilityRole="progressbar" accessibilityLabel="Đang tải nhiệm vụ" style={styles.skeletonGroup}>
    {[0, 1].map(key => <View key={key} style={styles.skeletonCard}>
      <View style={styles.skeletonTitle} /><View style={styles.skeletonLine} />
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  touch: { minHeight: 48, borderRadius: 16, overflow: 'hidden' },
  card: { ...operatorAppearance.card, borderRadius: 16, borderColor: colors.border, padding: 0, overflow: 'hidden' },
  body: { paddingHorizontal: 14, paddingVertical: 12, gap: 5 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 6, borderTopWidth: 1, borderTopColor: colors.border, marginTop: 6, paddingTop: 10 },
  title: { ...typography.titleMd, fontSize: 16, lineHeight: 23, color: colors.neutral },
  status: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99, maxWidth: '100%' },
  statusText: { ...typography.caption, fontFamily: 'Roboto-Medium', lineHeight: 18, flexShrink: 1 },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  code: { ...typography.caption, fontFamily: 'Roboto-Medium', fontVariant: ['tabular-nums'], color: colors.secondary, flexShrink: 1 },
  metaText: { ...typography.caption, fontSize: 13, lineHeight: 19, color: colors.secondary, flex: 1 },
  deadline: { fontFamily: 'Roboto-Medium', fontVariant: ['tabular-nums'], color: colors.neutral },
  skeletonGroup: { gap: 12 },
  skeletonCard: { borderRadius: 12, padding: 16, gap: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  skeletonTitle: { width: '70%', height: 24, borderRadius: 4, backgroundColor: colors.border },
  skeletonLine: { width: '45%', height: 18, borderRadius: 4, backgroundColor: colors.border },
});
