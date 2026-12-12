import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { radius, spacing, warmTypography as typography } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';
import { MaterialIcons } from '@expo/vector-icons';

/** Keep support references available without making them the main instruction. */
export function AuthNotice({ message, waiting = false }: { message: string; waiting?: boolean }) {
  const { colors } = useRoadGuardTheme();
  const [expanded, setExpanded] = useState(false);
  const reference = /\s*Mã đối soát: ([A-Za-z0-9._:-]{1,80})\./.exec(message);
  return <View style={[styles.notice, { backgroundColor: colors.surfaceWarm, borderColor: colors.border }]}>
    {waiting ? <MaterialIcons name="schedule" size={20} color={colors.accentText} accessibilityElementsHidden importantForAccessibility="no" /> : null}
    <Text accessibilityRole="alert" style={[typography.bodyMd, { color: colors.onSurface }]}>{reference ? message.replace(reference[0], '') : message}</Text>
    {reference ? <>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        accessibilityLabel="Chi tiết kỹ thuật" onPress={() => setExpanded(value => !value)} style={styles.details}>
        <Text style={[typography.labelLg, { color: colors.accentText }]}>{expanded ? 'Ẩn chi tiết kỹ thuật' : 'Chi tiết kỹ thuật'}</Text>
      </Pressable>
      {expanded ? <Text selectable style={[typography.caption, { color: colors.onSurface }]}>Mã đối soát: {reference[1]}</Text> : null}
    </> : null}
  </View>;
}
const styles = StyleSheet.create({
  notice: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  details: { minHeight: 48, justifyContent: 'center' },
});
