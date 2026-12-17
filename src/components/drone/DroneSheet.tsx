import React, { type ReactNode } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { warmColors as colors, warmTypography as typography } from '../../design-tokens';

interface DroneSheetProps {
  title: string;
  testID: string;
  onClose: () => void;
  children: ReactNode;
}

export function DroneSheet({ title, testID, onClose, children }: DroneSheetProps) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'android' ? 'height' : 'padding'} style={styles.overlay}>
        <Pressable importantForAccessibility="no" accessible={false} onPress={onClose} style={StyleSheet.absoluteFill} />
        <View testID={testID} accessibilityViewIsModal
          style={[styles.sheet, { marginBottom: Math.max(8, insets.bottom) }]}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            <Pressable style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng">
              <MaterialIcons name="close" size={22} color={colors.neutral} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
            style={styles.scroller} contentContainerStyle={styles.content}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: colors.overlay },
  sheet: { width: '95%', maxWidth: 370, maxHeight: '89%', borderRadius: 26, overflow: 'hidden', backgroundColor: colors.surface },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8, paddingHorizontal: 18 },
  title: { ...typography.titleLg, color: colors.neutral, flex: 1 },
  close: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: colors.shell },
  scroller: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 10, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 18 },
});
