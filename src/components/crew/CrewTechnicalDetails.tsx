import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { CrewPressable } from './CrewMotion';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';

/** Compact support metadata. Full source values remain selectable on explicit request. */
export function CrewTechnicalDetails({ rows }: { rows: readonly (readonly [string, string])[] }) {
  const [expanded, setExpanded] = useState(false);
  return <View style={styles.group}>
    {rows.map(([label, value]) => <View key={label} style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text selectable={expanded} numberOfLines={expanded ? undefined : 1} style={styles.value}>
        {expanded || value.length <= 20 || /\s/.test(value) ? value : `${value.slice(0, 8)}…${value.slice(-4)}`}
      </Text>
    </View>)}
    <CrewPressable accessibilityRole="button" accessibilityState={{ expanded }}
      onPress={() => setExpanded(v => !v)} style={styles.toggle}>
      <Text style={styles.toggleText}>{expanded ? 'Thu gọn mã' : 'Xem mã đầy đủ'}</Text>
      <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={20} color={colors.secondary} />
    </CrewPressable>
  </View>;
}
const styles = StyleSheet.create({
  group: { borderRadius: radius.md, backgroundColor: colors.surfaceAlt, paddingHorizontal: spacing.md },
  row: { gap: spacing.xs, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  label: { ...typography.caption, color: colors.secondary },
  value: { ...typography.bodyMd, color: colors.neutral },
  toggle: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  toggleText: { ...typography.labelLg, color: colors.secondary, flexShrink: 1 },
});
