import React, { useState } from 'react';
import { KeyboardTypeOptions, StyleSheet, Text, TextInput, View, type TextInputInstance, type StyleProp, type ViewStyle, type TextStyle } from 'react-native';
import { radius, spacing, typography } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';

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
  const { colors } = useRoadGuardTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.container, containerStyle]}>
      {label ? <Text style={[typography.labelLg, styles.label, { color: colors.onSurface }, labelStyle]}>{label}</Text> : null}
      <View
        style={[
          styles.inputRow,
          { backgroundColor: colors.surface, borderColor: error ? colors.error : focused ? colors.focus : colors.border },
          minHeight ? { minHeight } : null,
        ]}
      >
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          accessibilityHint={error}
          style={[
            styles.input,
            { color: colors.onSurface },
            multiline ? styles.inputMultiline : null,
          ]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          secureTextEntry={secureTextEntry}
          keyboardType={keyboardType}
          autoCorrect={autoCorrect}
          autoCapitalize={autoCapitalize ?? 'none'}
          multiline={multiline}
          numberOfLines={numberOfLines ?? (multiline ? 4 : undefined)}
          textAlignVertical={multiline ? 'top' : 'center'}
          autoFocus={autoFocus}
          testID={testID}
          onPressIn={onPressIn}
          onFocus={() => { setFocused(true); onFocus?.(); }}
          onBlur={() => { setFocused(false); onBlur?.(); }}
        />
        {unit ? <Text style={[typography.labelSm, styles.unit, { color: colors.muted }]}>{unit}</Text> : null}
        {trailingAction}
      </View>
      {error ? <Text accessibilityRole="alert" style={[typography.caption, styles.error, { color: colors.error }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: spacing.md,
  },
  label: {
    marginBottom: spacing.sm,
  },
  inputRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.md,
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    ...typography.bodyLg,
  },
  inputMultiline: {
    minHeight: 96,
  },
  unit: {
    paddingHorizontal: spacing.md,
  },
  error: {
    marginTop: spacing.xs,
  },
});
