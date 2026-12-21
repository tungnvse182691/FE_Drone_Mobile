import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { warmColors as colors, warmTypography as typography } from '../../design-tokens';
import type { CrewTask } from '../../api/crewApi';

export function crewWorkTitle(task: CrewTask) {
  switch (task.rawMode || task.task_mode) {
    case 'MEASURE_ONLY': return 'Đo kiểm hiện trường';
    case 'NORMAL': return 'Sửa chữa theo kế hoạch';
    case 'CONDITIONAL_FT': return 'Sửa chữa nhanh có điều kiện';
    case 'INSPECT_AND_REPAIR': return 'Đo kiểm và xem xét sửa chữa';
    case 'INSPECT_ONLY': return 'Kiểm tra hiện trường';
    default: return 'Nhiệm vụ hiện trường';
  }
}

export function CrewTaskSummary({ task, location, deadline, children }: {
  task: CrewTask; location: string; deadline: string; children?: React.ReactNode;
}) {
  const urgent = task.due_urgency === 'urgent';
  return <View style={card.body}>
    <Text style={card.title}>{crewWorkTitle(task)}</Text>
    <View style={card.line}>
      <MaterialIcons name="place" size={15} color={colors.secondary} />
      <Text style={card.meta}>{location}{task.distance_label && task.distance_label !== '—' ? ` · ${task.distance_label}` : ''}</Text>
    </View>
    {children}
    <View style={[card.line, card.footer]}>
      <MaterialIcons name={urgent ? 'alarm' : 'access-time'} size={15} color={urgent ? colors.error : colors.secondary} />
      <Text style={[card.meta, { flex: 1 }, urgent && { color: colors.error }]}>{task.due_label && task.due_label !== '—' ? `Hạn  ${deadline}` : 'Chưa có thời hạn'}</Text>
      {!task.isHistory && <MaterialIcons name="chevron-right" size={19} color={colors.primaryDark} />}
    </View>
  </View>;
}

export const card = StyleSheet.create({
  frame: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, overflow: 'hidden' },
  identity: { paddingHorizontal: 15, paddingTop: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 6, minHeight: 50 },
  code: { ...typography.labelSm, color: colors.secondary, flexShrink: 1, fontSize: 13 },
  body: { paddingHorizontal: 15, paddingBottom: 12, gap: 5 },
  title: { ...typography.titleMd, color: colors.neutral, fontSize: 16, lineHeight: 22, fontFamily: 'Roboto-Bold' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { ...typography.bodyMd, fontSize: 13, lineHeight: 18, color: colors.secondary, flexShrink: 1 },
  footer: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, marginTop: 7 },
});
