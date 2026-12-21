import React, { type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { colors, radius, spacing, typography, warmColors, warmTypography } from '../design-tokens';

type ButtonVariant = 'primary' | 'secondary' | 'text';

interface ButtonProps {
  appearance?: 'default' | 'warm';
  variant: ButtonVariant;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  title: string;
  icon?: ReactNode;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
  disabledStyle?: StyleProp<ViewStyle>;
  disabledTextStyle?: StyleProp<TextStyle>;
}

const baseButtonStyle = {
  borderRadius: radius.md,
  justifyContent: 'center' as const,
  alignItems: 'center' as const,
  paddingVertical: 12,
  paddingHorizontal: spacing.md,
  minHeight: 48,
};

export function Button({ appearance = 'default', variant, onPress, disabled, loading = false, title, icon, children, style, textStyle, pressedStyle, disabledStyle, disabledTextStyle }: ButtonProps) {
  const hasContent = Array.isArray(children) ? children.length > 0 : children != null;
  const explicitlyDisabled = !!disabled;
  const isDisabled = explicitlyDisabled || !!loading;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        variant === 'primary' && [styles.primary, pressed && !isDisabled && styles.primaryPressed],
        variant === 'secondary' && [styles.secondary, pressed && !isDisabled && styles.secondaryPressed],
        variant === 'text' && styles.text,
        appearance === 'warm' && warmStyles[variant],
        appearance === 'warm' && pressed && !isDisabled && (variant === 'primary' ? warmStyles.primaryPressed : warmStyles.pressed),
        explicitlyDisabled && styles.disabled,
        appearance === 'warm' && explicitlyDisabled && warmStyles.disabled,
        explicitlyDisabled && disabledStyle,
        style,
        pressed && !isDisabled && pressedStyle,
      ]}
    >
      {hasContent && !loading ? children : <View style={styles.content}>
        {icon ? <View style={styles.icon}>{icon}</View> : null}
        <Text
          style={[
            typography.labelLg,
            styles.label,
            variant === 'primary' && styles.primaryText,
            variant === 'secondary' && styles.secondaryText,
            variant === 'text' && styles.textLabel,
            appearance === 'warm' && [warmTypography.labelLg, { color: variant === 'primary' ? warmColors.onPrimary : warmColors.accentText }],
            textStyle,
            explicitlyDisabled && styles.disabledText,
            appearance === 'warm' && explicitlyDisabled && { color: warmColors.disabledText },
            explicitlyDisabled && disabledTextStyle,
          ]}
        >
          {title}
        </Text>
        {loading ? <ActivityIndicator size="small" color={appearance === 'warm' ? (variant === 'primary' ? warmColors.onPrimary : warmColors.accentText) : (variant === 'primary' ? colors.neutral : colors.secondary)} /> : null}
      </View>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: baseButtonStyle,
  content: {
    maxWidth: '100%',
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  icon: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { flexShrink: 1, textAlign: 'center' },
  primary: { backgroundColor: colors.primary },
  primaryPressed: { backgroundColor: colors.primaryDark },
  primaryText: { color: colors.onPrimary },
  secondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.secondary },
  secondaryPressed: { backgroundColor: colors.surfaceAlt },
  secondaryText: { color: colors.neutral },
  text: { backgroundColor: 'transparent' },
  textLabel: { color: colors.secondary },
  disabled: { opacity: 0.5 },
  disabledText: { color: colors.secondary },
});

const warmStyles = StyleSheet.create({
  primary: { backgroundColor: warmColors.primary, borderRadius: radius.lg },
  secondary: { backgroundColor: warmColors.surface, borderColor: warmColors.accentBorder, borderRadius: radius.lg },
  text: { backgroundColor: 'transparent' },
  primaryPressed: { backgroundColor: warmColors.primaryDark },
  pressed: { backgroundColor: warmColors.surfaceHover },
  disabled: { opacity: 1, backgroundColor: warmColors.disabledBg, borderColor: warmColors.border },
});
