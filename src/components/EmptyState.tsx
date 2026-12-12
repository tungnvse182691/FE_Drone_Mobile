import React, { type ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { radius, spacing, typography } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';
import { Button } from './Button';

type IconName = ComponentProps<typeof MaterialIcons>['name'];

interface EmptyStateProps {
  icon: IconName;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ icon, title, message, actionLabel, onAction }: EmptyStateProps) {
  const { colors, tones } = useRoadGuardTheme();
  return (
    <View style={styles.container}>
      <View style={[styles.icon, { backgroundColor: tones.neutral.background }]}>
        <MaterialIcons name={icon} size={22} color={tones.neutral.foreground} accessible={false} />
      </View>
      <Text accessibilityRole="header" style={[typography.titleMd, styles.center, { color: colors.onSurface }]}>{title}</Text>
      <Text style={[typography.bodyMd, styles.center, { color: colors.muted }]}>{message}</Text>
      {actionLabel && onAction ? <Button variant="secondary" title={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', paddingVertical: spacing.lg, paddingHorizontal: spacing.md, gap: spacing.sm },
  icon: { width: 40, height: 40, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
});
