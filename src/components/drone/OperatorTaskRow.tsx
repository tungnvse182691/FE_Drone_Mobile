import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GroupedObjectList, ObjectRow } from '../ObjectRow';
import { useOperatorStyles, type OperatorPalette } from './appearance';
import { radius, spacing, type RoadGuardTone } from '../../design-tokens';
import type { SurveyTaskV2ResponseDto } from '../../api/droneApi';
import { formatOperatorTaskDeadline, operatorSurveyTypeLabel, operatorTaskDisplayCode, operatorTaskStatusLabel, operatorTaskTargetBand } from '../../api/operator-task-view';

interface OperatorTaskRowProps {
  task: SurveyTaskV2ResponseDto;
  onPress: () => void;
  peerIds?: readonly string[];
  divider?: boolean;
}

function taskTone(status: string): RoadGuardTone {
  const key = status?.replace(/_/g, '').toUpperCase();
  if (['NEWASSIGNED', 'REASSIGNED', 'SUPPLEMENTREQUIRED', 'POSTPONED'].includes(key)) return 'warning';
  if (key === 'SUBMITTED') return 'info';
  if (key === 'COMPLETED') return 'success';
  if (['REJECTED', 'CANCELLED'].includes(key)) return 'danger';
  if (['ACCEPTED', 'INPROGRESS'].includes(key)) return 'accent';
  return 'neutral';
}

export function OperatorTaskRow({ task, onPress, peerIds = [], divider }: OperatorTaskRowProps) {
  const { typography, styles } = useOperatorStyles(createStyles);
  const label = operatorTaskStatusLabel(task.status);
  const code = operatorTaskDisplayCode(task.id, null, peerIds);
  const title = operatorSurveyTypeLabel(task.surveyType);
  const deadline = formatOperatorTaskDeadline(task.dueAt);
  const segments = task.scope?.reduce((count, scope) => count + (scope.segmentIds?.length ?? 0), 0) ?? 0;
  const status = task.status?.replace(/_/g, '').toUpperCase();
  const icon = status === 'COMPLETED' ? 'check-circle-outline'
    : status === 'SUBMITTED' ? 'task-alt'
    : status === 'SUPPLEMENTREQUIRED' ? 'error-outline'
    : status === 'ACCEPTED' || status === 'INPROGRESS' ? 'flight-takeoff' : 'schedule';
  const project = task.projectName?.trim();

  return <ObjectRow icon={icon} tone={taskTone(task.status)} title={title}
    description={`Mã ${code}${project ? ` · Dự án: ${project}` : ''}`} value={label}
    divider={divider} onPress={onPress}
    accessibilityLabel={`Xem nhiệm vụ ${code}, ${title}, ${label}${deadline ? `, hạn nộp ${deadline}` : ''}`}>
    <Text style={[typography.caption, styles.metadata]}>
      Phạm vi: {operatorTaskTargetBand(task)} · {segments} phân đoạn
      {deadline ? <Text testID="operator-task-deadline">{' · Hạn nộp '}{deadline}</Text> : null}
    </Text>
  </ObjectRow>;
}

export function OperatorTaskSkeleton() {
  const { styles } = useOperatorStyles(createStyles);
  return <View accessibilityRole="progressbar" accessibilityLabel="Đang tải nhiệm vụ">
    <GroupedObjectList>
      {[0, 1].map(key => <View key={key} style={[styles.skeletonRow, key > 0 && styles.skeletonDivider]}>
        <View style={styles.skeletonGlyph} />
        <View style={styles.skeletonCopy}><View style={styles.skeletonTitle} /><View style={styles.skeletonLine} /></View>
      </View>)}
    </GroupedObjectList>
  </View>;
}

const createStyles = ({ colors }: OperatorPalette) => StyleSheet.create({
  metadata: { color: colors.muted },
  skeletonRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', padding: spacing.sm, gap: 12 },
  skeletonDivider: { borderTopColor: colors.divider, borderTopWidth: StyleSheet.hairlineWidth },
  skeletonGlyph: { width: 40, height: 40, borderRadius: radius.full, backgroundColor: colors.surfaceAlt },
  skeletonCopy: { flex: 1, gap: spacing.sm },
  skeletonTitle: { width: '65%', height: 13, borderRadius: radius.sm, backgroundColor: colors.border },
  skeletonLine: { width: '45%', height: 9, borderRadius: radius.sm, backgroundColor: colors.border },
});
