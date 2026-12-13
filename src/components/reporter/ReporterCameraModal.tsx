import type { RefObject } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { CameraView } from 'expo-camera';
import { radius, reporterTerrain, spacing, warmColors as colors, warmTypography as typography } from '../../design-tokens';

interface ReporterCameraModalProps {
  visible: boolean;
  cameraRef: RefObject<CameraView | null>;
  ready: boolean;
  preparing: boolean;
  photoNumber: number;
  maxPhotos: number;
  onReady: () => void;
  onClose: () => void;
  onCapture: () => void;
}

export function ReporterCameraModal({
  visible, cameraRef, ready, preparing, photoNumber, maxPhotos, onReady, onClose, onCapture,
}: ReporterCameraModalProps) {
  const disabled = !ready || preparing;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView testID="camera-controls" style={styles.shell} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Đóng camera">
            <MaterialIcons name="close" size={24} color={reporterTerrain.onHeader} />
          </Pressable>
          <Text style={[typography.titleMd, styles.title]}>Ảnh {photoNumber}/{maxPhotos}</Text>
          <View style={styles.close} />
        </View>
        <View style={styles.viewfinder}>
          <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" onCameraReady={onReady} />
          {preparing ? <View testID="camera-processing-status" style={styles.processing}>
            <Text accessibilityLiveRegion="polite" style={[typography.bodyMd, styles.processingText]}>
              Đang chuẩn bị ảnh
            </Text>
          </View> : null}
        </View>
        <SafeAreaView testID="camera-footer" style={styles.footer} edges={['bottom']}>
          <Pressable
            onPress={onCapture}
            disabled={disabled}
            style={({ pressed }) => [styles.shutter, disabled && styles.shutterDisabled, pressed && styles.shutterPressed]}
            accessibilityRole="button"
            accessibilityLabel="Chụp ảnh"
            accessibilityState={{ disabled, busy: preparing }}
            testID="camera-shutter"
          >
            <MaterialIcons name="photo-camera" size={30} color={disabled ? colors.disabledText : colors.onPrimary} />
          </Pressable>
        </SafeAreaView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: reporterTerrain.header },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { color: reporterTerrain.onHeader },
  viewfinder: { flex: 1, backgroundColor: colors.background },
  processing: { position: 'absolute', top: spacing.md, left: spacing.md, right: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceWarm, padding: spacing.sm },
  processingText: { color: colors.onSurface, textAlign: 'center' },
  footer: { alignItems: 'center', backgroundColor: colors.shell, paddingVertical: spacing.md },
  shutter: { width: 72, height: 72, borderRadius: radius.full, borderWidth: 3, borderColor: colors.accentBorder, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  shutterDisabled: { borderColor: colors.border, backgroundColor: colors.disabledBg },
  shutterPressed: { backgroundColor: colors.primaryDark },
});
