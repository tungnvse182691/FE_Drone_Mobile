import { Alert, Clipboard, Platform, Text, type StyleProp, type TextStyle } from 'react-native';

/** A short label never becomes the copied value. Full source stays available on demand. */
export function DisplayCodeText({ value, label, style }: { value: string; label: string; style?: StyleProp<TextStyle> }) {
  return <Text style={[style, { fontFamily: Platform?.OS === 'ios' ? 'Menlo' : 'monospace', fontWeight: '700' }]} accessibilityLabel={label} accessibilityHint="Nhấn giữ để xem và sao chép mã đầy đủ"
    onLongPress={() => Alert.alert('Mã đầy đủ', value, [
      { text: 'Đóng', style: 'cancel' }, { text: 'Sao chép', onPress: () => Clipboard.setString(value) },
    ])}>{label}</Text>;
}
