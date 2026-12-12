import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { CrewPressable } from './CrewMotion';
import { radius, spacing, warmTypography as typography } from '../../design-tokens';
import { createCrewStyles } from './crewTheme';

/** Compact support metadata. Full source values remain selectable on explicit request. */
export function CrewTechnicalDetails({ rows }: { rows: readonly (readonly [string, string])[] }) {
  const { colors, styles } = useStyles();
  const [expanded, setExpanded] = useState(false);
  return <View style={styles.group}>
    {expanded ? rows.map(([label, value]) => <View key={label} style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text selectable style={styles.value}>{value}</Text>
    </View>) : null}
    <CrewPressable accessibilityRole="button" accessibilityState={{ expanded }}
      onPress={() => setExpanded(v => !v)} style={styles.toggle}>
      <Text style={styles.toggleText}>{expanded ? 'Ẩn thông tin kỹ thuật' : 'Xem mã kỹ thuật'}</Text>
      <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={20} color={colors.secondary} />
    </CrewPressable>
  </View>;
}

const useStyles = createCrewStyles(({ colors, tones }) => {
  const styles = StyleSheet.create({
    group: { borderRadius: radius.md, backgroundColor: colors.surfaceAlt, paddingHorizontal: spacing.md },
    row: { gap: spacing.xs, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    label: { ...typography.caption, color: colors.secondary },
    value: { ...typography.caption, color: colors.neutral },
    toggle: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    toggleText: { ...typography.labelLg, color: colors.secondary, flexShrink: 1 },
  });
  return { colors, styles };
});
