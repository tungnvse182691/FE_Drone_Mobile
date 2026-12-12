import React, { type ComponentProps, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { radius, spacing, typography, type RoadGuardTone } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';

export function GroupedObjectList({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useRoadGuardTheme();
  return <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }, style]}>{children}</View>;
}

interface ObjectRowProps {
  icon: ComponentProps<typeof MaterialIcons>['name'];
  title: string;
  description?: string;
  value?: string;
  tone?: RoadGuardTone;
  onPress?: () => void;
  testID?: string;
  accessibilityLabel?: string;
  children?: ReactNode;
  divider?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function ObjectRow({ icon, title, description, value, tone = 'neutral', onPress, testID, accessibilityLabel, children, divider, style }: ObjectRowProps) {
  const { colors, tones } = useRoadGuardTheme();
  const semantic = tones[tone];
  const content = <>
    {divider ? <View style={[styles.divider, { backgroundColor: colors.divider }]} /> : null}
    <View style={[styles.glyph, { backgroundColor: semantic.background }]}>
      <MaterialIcons name={icon} size={20} color={semantic.foreground} accessible={false} />
    </View>
    <View style={styles.copy}>
      <Text style={[typography.labelLg, { color: colors.onSurface }]}>{title}</Text>
      {description ? <Text style={[typography.caption, { color: colors.muted }]}>{description}</Text> : null}
      {children}
    </View>
    {value || onPress ? <View style={styles.tail}>
      {value ? <Text style={[typography.caption, styles.value, { color: semantic.foreground }]}>{value}</Text> : null}
      {onPress ? <MaterialIcons name="chevron-right" size={18} color={colors.muted} accessible={false} /> : null}
    </View> : null}
  </>;

  return onPress
    ? <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} testID={testID}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceHover }, style]}>{content}</Pressable>
    : <View style={[styles.row, style]} testID={testID}>{content}</View>;
}

const styles = StyleSheet.create({
  group: { borderRadius: radius.lg, borderWidth: 1, overflow: 'hidden' },
  row: { minHeight: 68, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 },
  divider: { position: 'absolute', left: 64, right: 12, top: 0, height: StyleSheet.hairlineWidth },
  glyph: { width: 40, height: 40, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  copy: { flex: 1, minWidth: 0, gap: spacing.xs },
  tail: { maxWidth: '34%', flexDirection: 'row', alignItems: 'center' },
  value: { flexShrink: 1, fontFamily: 'Roboto-Medium', textAlign: 'right' },
});
