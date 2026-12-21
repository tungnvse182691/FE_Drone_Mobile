import { useState, type ComponentProps } from 'react';
import { StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { warmTypography } from '../../design-tokens';

type Props = Pick<ComponentProps<typeof TextInput>, 'value' | 'onChangeText' | 'placeholder' | 'secureTextEntry' | 'keyboardType' | 'autoCapitalize' | 'autoCorrect'> & {
  label: string;
  trailingAction?: React.ReactNode;
};

/** Login-only palette. Shared Warm Minimalism inputs and recovery stay untouched. */
export function CinematicLoginField({ label, trailingAction, ...props }: Props) {
  const [focused, setFocused] = useState(false);
  const { fontScale } = useWindowDimensions();
  // Keep native text measurement from resizing the row as the user types.
  const height = Math.max(48, Math.ceil(warmTypography.bodyLg.lineHeight * fontScale) + 16);
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <View style={[styles.row, { height: height + 2 }, focused && styles.focused]}>
      <TextInput {...props} accessibilityLabel={label} autoCapitalize={props.autoCapitalize ?? 'none'}
        multiline={false} numberOfLines={1} textAlignVertical="center"
        placeholderTextColor="#CEC2B9" selectionColor="#FFB676" cursorColor="#FFB676"
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={[styles.input, { height }]} />
      {trailingAction}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  field: { marginBottom: 8, gap: 4 },
  label: { ...warmTypography.titleMd, color: '#FFF6ED' },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#B6A08D', borderRadius: 8, backgroundColor: 'rgba(52,41,33,0.88)' },
  focused: { borderColor: '#FFB676', backgroundColor: '#403126' },
  input: { ...warmTypography.bodyLg, color: '#FFF6ED', flex: 1, minWidth: 0, paddingHorizontal: 14, paddingVertical: 0, includeFontPadding: false },
});
