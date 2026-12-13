import React, { useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';
import { radius, reporterTerrain, spacing, warmColors as colors, warmTypography as typography } from '../../design-tokens';

const MAX_ZOOM = 4;
const DOUBLE_TAP_ZOOM = 2;

function limitOffset(offset: number, image: number, viewport: number, zoom: number) {
  'worklet';
  const edge = Math.max(0, (image * zoom - viewport) / 2);
  return Math.min(edge, Math.max(-edge, offset));
}

export function ReporterPhotoViewer({ uri, onClose, onError }: { uri: string; onClose: () => void; onError: () => void }) {
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [photo, setPhoto] = useState({ width: 0, height: 0 });
  const ready = viewport.width > 0 && viewport.height > 0 && photo.width > 0 && photo.height > 0;
  const fit = ready ? Math.min(viewport.width / photo.width, viewport.height / photo.height) : 0;
  const imageWidth = photo.width * fit;
  const imageHeight = photo.height * fit;
  const { width, height } = viewport;
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const pinchStart = useSharedValue({ scale: 1, x: 0, y: 0, focalX: 0, focalY: 0 });
  const panStart = useSharedValue({ x: 0, y: 0 });
  const pinching = useSharedValue(false);

  const toggleZoom = (atX: number, atY: number) => {
    'worklet';
    const zoom = scale.value > 1 ? 1 : DOUBLE_TAP_ZOOM;
    x.value = limitOffset(atX * (1 - zoom), imageWidth, width, zoom);
    y.value = limitOffset(atY * (1 - zoom), imageHeight, height, zoom);
    scale.value = zoom;
  };
  const pinch = usePinchGesture({
    enabled: ready,
    onActivate: event => {
      'worklet';
      pinching.value = true;
      pinchStart.value = { scale: scale.value, x: x.value, y: y.value, focalX: event.focalX, focalY: event.focalY };
    },
    onUpdate: event => {
      'worklet';
      const start = pinchStart.value;
      const zoom = Math.min(MAX_ZOOM, Math.max(1, start.scale * event.scale));
      const ratio = zoom / start.scale;
      x.value = limitOffset(event.focalX - width / 2 - (start.focalX - width / 2 - start.x) * ratio, imageWidth, width, zoom);
      y.value = limitOffset(event.focalY - height / 2 - (start.focalY - height / 2 - start.y) * ratio, imageHeight, height, zoom);
      scale.value = zoom;
    },
    onDeactivate: () => {
      'worklet';
      pinching.value = false;
    },
  });
  const pan = usePanGesture({
    enabled: ready, maxPointers: 1, minDistance: 6,
    onActivate: event => {
      'worklet';
      panStart.value = { x: x.value - event.translationX, y: y.value - event.translationY };
    },
    onUpdate: event => {
      'worklet';
      if (pinching.value || scale.value <= 1 || event.numberOfPointers !== 1) return;
      x.value = limitOffset(panStart.value.x + event.translationX, imageWidth, width, scale.value);
      y.value = limitOffset(panStart.value.y + event.translationY, imageHeight, height, scale.value);
    },
  });
  const doubleTap = useTapGesture({
    enabled: ready, numberOfTaps: 2, maxDistance: 12,
    onDeactivate: event => {
      'worklet';
      if (!event.canceled) toggleZoom(event.x - width / 2, event.y - height / 2);
    },
  });
  const gestures = useSimultaneousGestures(pinch, pan, doubleTap);
  const transform = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <Modal visible presentationStyle="fullScreen" onRequestClose={onClose} animationType="fade">
      <GestureHandlerRootView style={styles.root}>
        <SafeAreaProvider>
          <SafeAreaView style={styles.shell} edges={['top', 'bottom', 'left', 'right']}>
            <View testID="evidence-viewer-toolbar" style={styles.toolbar}>
              <Pressable testID="close-evidence-viewer" accessibilityRole="button" accessibilityLabel="Quay lại chi tiết phản ánh"
                onPress={onClose} style={styles.back}>
                <MaterialIcons name="arrow-back" size={24} color={reporterTerrain.onHeader} />
                <Text style={[typography.labelLg, styles.headerText]}>Quay lại</Text>
              </Pressable>
              <Pressable style={styles.zoom} testID="zoom-evidence-viewer" disabled={!ready} accessibilityRole="button"
                accessibilityState={{ disabled: !ready }} accessibilityLabel="Đổi mức thu phóng ảnh"
                onPress={() => scheduleOnUI(toggleZoom, 0, 0)}>
                <MaterialIcons name="zoom-in" size={24} color={reporterTerrain.onHeader} />
              </Pressable>
            </View>
            <GestureDetector gesture={gestures}>
              <View collapsable={false} testID="evidence-viewer-canvas" style={styles.canvas}
                onLayout={({ nativeEvent: { layout } }) => {
                  if (layout.width === width && layout.height === height) return;
                  scale.value = 1;
                  x.value = 0;
                  y.value = 0;
                  setViewport({ width: layout.width, height: layout.height });
                }}>
                <Animated.View style={[styles.photoLayer, transform]}>
                  <Image testID="evidence-full-image" source={{ uri }} resizeMode="contain" style={styles.image}
                    accessibilityLabel="Ảnh hiện trường đầy đủ" onError={onError}
                    onLoad={({ nativeEvent: { source } }) => setPhoto({ width: source.width, height: source.height })} />
                </Animated.View>
              </View>
            </GestureDetector>
          </SafeAreaView>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  shell: { flex: 1, backgroundColor: reporterTerrain.header },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs, paddingHorizontal: spacing.xs },
  back: { minHeight: 48, minWidth: 48, flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, borderRadius: radius.md },
  headerText: { color: reporterTerrain.onHeader },
  zoom: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  canvas: { flex: 1, minHeight: 0, backgroundColor: colors.background, overflow: 'hidden' },
  photoLayer: { flex: 1 },
  image: { flex: 1, width: '100%' },
});
