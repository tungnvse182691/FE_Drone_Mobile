import React, { type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { radius, spacing, typography } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';

type ButtonVariant = 'primary' | 'secondary' | 'text';

export interface ButtonProps {
  appearance?: 'default' | 'warm';
  variant: ButtonVariant;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  title: string;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
  disabledStyle?: StyleProp<ViewStyle>;
  disabledTextStyle?: StyleProp<TextStyle>;
  progressPercent?: number;
  progressAccessibilityLabel?: string;
}

export function Button({ variant, onPress, disabled, loading = false, title, icon, style, textStyle, pressedStyle,
  disabledStyle, disabledTextStyle, progressPercent, progressAccessibilityLabel }: ButtonProps) {
  const { colors } = useRoadGuardTheme();
  const explicitlyDisabled = !!disabled;
  const isDisabled = explicitlyDisabled || !!loading;
  const isPrimary = variant === 'primary';
  const isSecondary = variant === 'secondary';
  const foreground = isPrimary ? colors.onPrimary : isSecondary ? colors.onSurface : colors.accentText;
  const indicatorColor = explicitlyDisabled ? colors.disabledText : foreground;
  const progress = progressPercent !== undefined && Number.isFinite(progressPercent)
    ? Math.max(0, Math.min(100, Math.floor(progressPercent)))
    : undefined;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        isPrimary && { backgroundColor: pressed && !isDisabled ? colors.primaryDark : colors.primary },
        isSecondary && [styles.outline, { backgroundColor: colors.surface, borderColor: colors.border }],
        pressed && !isDisabled && !isPrimary && { backgroundColor: colors.surfaceHover },
        explicitlyDisabled && styles.disabled,
        explicitlyDisabled && { backgroundColor: colors.disabledBg, borderColor: colors.border },
        explicitlyDisabled && disabledStyle,
        style,
        pressed && !isDisabled && pressedStyle,
      ]}
    >
      <View style={styles.content}>
        {icon ? <View style={styles.icon}>{icon}</View> : null}
        <Text style={[
          typography.labelLg,
          styles.label,
          { color: foreground },
          textStyle,
          explicitlyDisabled && styles.disabledText,
          explicitlyDisabled && { color: colors.disabledText },
          explicitlyDisabled && disabledTextStyle,
        ]}>{title}</Text>
        {loading && progress === undefined ? <ActivityIndicator size="small" color={indicatorColor} /> : null}
      </View>
      {loading && progress !== undefined ? (
        <View accessibilityRole="progressbar" accessibilityLabel={progressAccessibilityLabel ?? title}
          accessibilityValue={{ min: 0, max: 100, now: progress }} style={styles.progress}>
          <View style={[styles.track, { backgroundColor: indicatorColor + '35' }]}>
            <View style={[styles.progressFill, { backgroundColor: indicatorColor, width: `${progress}%` }]} />
          </View>
          <Text style={[typography.labelSm, { color: indicatorColor }]}>{progress}%</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 49, borderRadius: radius.md, justifyContent: 'center', alignItems: 'center', paddingVertical: 10, paddingHorizontal: spacing.md, gap: spacing.xs },
  outline: { borderWidth: 1 },
  content: { maxWidth: '100%', minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  icon: { flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1, textAlign: 'center', fontFamily: 'Roboto-Bold' },
  disabled: { borderWidth: 1 },
  disabledText: { fontFamily: 'Roboto-Medium' },
  progress: { width: '100%', maxWidth: 270, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  track: { flex: 1, height: 5, borderRadius: radius.full, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radius.full },
});
