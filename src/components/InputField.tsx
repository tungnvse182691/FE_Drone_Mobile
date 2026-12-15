import React from 'react';
import { KeyboardTypeOptions, StyleSheet, Text, TextInput, View, type TextInputInstance, type StyleProp, type ViewStyle, type TextStyle } from 'react-native';
import { colors, radius, spacing, typography, warmColors, warmTypography } from '../design-tokens';

interface InputFieldProps {
  containerStyle?: StyleProp<ViewStyle>;
  appearance?: 'default' | 'warm';
  inputRef?: React.Ref<TextInputInstance>;
  label?: string;
  labelStyle?: StyleProp<TextStyle>;
  value: string;
  onChangeText: (text: string) => void;
  error?: string;
  placeholder?: string;
  secureTextEntry?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autoCorrect?: boolean;
  multiline?: boolean;
  numberOfLines?: number;
  autoFocus?: boolean;
  testID?: string;
  unit?: string;
  minHeight?: number;
  onPressIn?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  trailingAction?: React.ReactNode;
}

export function InputField({
  containerStyle,
  appearance = 'default',
  inputRef,
  label,
  labelStyle,
  value,
  onChangeText,
  error,
  placeholder,
  secureTextEntry,
  keyboardType,
  autoCapitalize,
  autoCorrect,
  multiline,
  numberOfLines,
  autoFocus,
  testID,
  unit,
  minHeight,
  onPressIn,
  onFocus,
  onBlur,
  trailingAction,
}: InputFieldProps) {
  const warm = appearance === 'warm';
  return (
    <View style={[styles.container, containerStyle]}>
      {label ? <Text style={[typography.labelLg, styles.label, warm && warmStyles.label, labelStyle]}>{label}</Text> : null}
      <View
        style={[
          styles.inputRow,
          warm && warmStyles.row,
          !!error && styles.inputRowError,
          minHeight ? { minHeight } : null,
        ]}
      >
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          accessibilityHint={error}
          style={[
            styles.input,
            warm && warmStyles.input,
            multiline ? styles.inputMultiline : null,
          ]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={warm ? warmColors.muted : colors.secondary}
          secureTextEntry={secureTextEntry}
          keyboardType={keyboardType}
          autoCorrect={autoCorrect}
          autoCapitalize={autoCapitalize ?? (secureTextEntry ? 'none' : 'none')}
          multiline={multiline}
          numberOfLines={numberOfLines ?? (multiline ? 4 : undefined)}
          textAlignVertical={multiline ? 'top' : 'center'}
          autoFocus={autoFocus}
          testID={testID}
          onPressIn={onPressIn}
          onFocus={onFocus}
          onBlur={onBlur}
        />
        {unit ? <Text style={[typography.labelSm, styles.unit]}>{unit}</Text> : null}
        {trailingAction}
      </View>
      {error ? <Text accessibilityRole="alert" style={[typography.caption, styles.error, warm && [warmTypography.caption, { color: warmColors.negative }]]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: spacing.md,
  },
  label: {
    color: colors.secondary,
    marginBottom: spacing.sm,
  },
  inputRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  inputRowError: {
    borderColor: colors.error,
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    ...typography.bodyLg,
    color: colors.onSurface,
  },
  inputMultiline: {
    minHeight: 96,
  },
  unit: {
    paddingHorizontal: spacing.md,
    color: colors.secondary,
  },
  error: {
    color: colors.error,
    marginTop: spacing.xs,
  },
});

const warmStyles = StyleSheet.create({
  label: { ...warmTypography.labelLg, color: warmColors.secondary },
  row: { backgroundColor: warmColors.shell, borderColor: warmColors.border, borderRadius: 14 },
  input: { ...warmTypography.bodyLg, color: warmColors.onSurface },
});
