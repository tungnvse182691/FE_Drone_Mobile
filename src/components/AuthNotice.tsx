import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { radius, spacing, warmColors as colors, warmTypography as typography } from '../design-tokens';
import { MaterialIcons } from '@expo/vector-icons';

/** Keep support references available without making them the main instruction. */
export function AuthNotice({ message, waiting = false }: { message: string; waiting?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const reference = /\s*Mã đối soát: ([A-Za-z0-9._:-]{1,80})\./.exec(message);
  return <View style={styles.notice}>
    {waiting ? <MaterialIcons name="schedule" size={20} color={colors.accentText} accessibilityElementsHidden importantForAccessibility="no" /> : null}
    <Text accessibilityRole="alert" style={[typography.bodyMd, styles.text]}>{reference ? message.replace(reference[0], '') : message}</Text>
    {reference ? <>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        accessibilityLabel="Chi tiết kỹ thuật" onPress={() => setExpanded(value => !value)} style={styles.details}>
        <Text style={[typography.labelLg, styles.link]}>{expanded ? 'Ẩn chi tiết kỹ thuật' : 'Chi tiết kỹ thuật'}</Text>
      </Pressable>
      {expanded ? <Text selectable style={[typography.caption, styles.text]}>Mã đối soát: {reference[1]}</Text> : null}
    </> : null}
  </View>;
}
const styles = StyleSheet.create({
  notice: { backgroundColor: colors.surfaceWarm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  text: { color: colors.onSurface },
  link: { color: colors.accentText },
  details: { minHeight: 48, justifyContent: 'center' },
});
