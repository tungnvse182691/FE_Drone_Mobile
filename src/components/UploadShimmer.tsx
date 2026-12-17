import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, StyleSheet, View } from 'react-native';
import { radius } from '../design-tokens';

const shimmerWidth = 44;

export function UploadShimmer({ width }: { width: number }) {
  const [position] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const shimmer = Animated.loop(Animated.timing(position, {
      toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    }));
    let mounted = true;
    let reduceMotion = true;
    let motionChanged = false;
    const sync = (state = AppState.currentState) => {
      shimmer.stop();
      position.setValue(0);
      if (!reduceMotion && (!state || state === 'active')) shimmer.start();
    };
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => {
      motionChanged = true;
      reduceMotion = enabled;
      sync();
    });
    const app = AppState.addEventListener('change', sync);
    void AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (!mounted || motionChanged) return;
      reduceMotion = enabled;
      sync();
    }).catch(() => {});
    return () => {
      mounted = false;
      motion.remove();
      app.remove();
      shimmer.stop();
    };
  }, [position]);

  return (
    <Animated.View pointerEvents="none" style={[styles.shimmer, {
      transform: [{ translateX: position.interpolate({ inputRange: [0, 1], outputRange: [-shimmerWidth, width] }) }],
    }]}>
      <View style={styles.core} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  shimmer: { position: 'absolute', top: 0, bottom: 0, left: 0, width: shimmerWidth, borderRadius: radius.full,
    backgroundColor: 'rgba(255,255,255,0.20)', paddingHorizontal: 8 },
  core: { flex: 1, borderRadius: radius.full, backgroundColor: 'rgba(255,255,255,0.21)' },
});
