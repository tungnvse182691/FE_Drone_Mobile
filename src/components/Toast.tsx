import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { radius, spacing, typography, type RoadGuardTone } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';

type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastProps {
  type: ToastType;
  message: string;
  duration?: number;
}

const toastTone: Record<ToastType, RoadGuardTone> = { success: 'success', error: 'danger', warning: 'warning', info: 'info' };

export function Toast({ type, message, duration = 3000 }: ToastProps) {
  const { header, tones } = useRoadGuardTheme();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), duration);
    return () => clearTimeout(timer);
  }, [type, message, duration]);

  if (!visible) return null;
  return (
    <View style={[styles.toast, { backgroundColor: header.background, borderColor: header.border }]} accessibilityLiveRegion="polite">
      <View style={[styles.dot, { backgroundColor: tones[toastTone[type]].background }]} />
      <Text style={[typography.bodyMd, styles.message, { color: header.text }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    top: spacing.md,
    left: spacing.screenMargin,
    right: spacing.screenMargin,
    zIndex: 100,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  dot: { width: 8, height: 8, borderRadius: radius.full },
  message: { flex: 1 },
});
