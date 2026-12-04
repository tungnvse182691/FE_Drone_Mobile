import { useCallback, useRef } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Keyboard } from 'react-native';
import { useFocusEffect } from 'expo-router';

export const LoginMotionView = Animated.View;

/** Static until the OS preference is known. Native-driver entrances, no ambient loop. */
export function useLoginMotion(paused = false) {
  const background = useRef(new Animated.Value(1)).current;
  const brand = useRef(new Animated.Value(1)).current;
  const form = useRef(new Animated.Value(1)).current;
  useFocusEffect(useCallback(() => {
    let alive = true;
    let preferenceChanged = false;
    let reduced = true;
    let foreground = AppState.currentState === 'active';
    let keyboard = Keyboard.isVisible();
    let animation: Animated.CompositeAnimation | undefined;
    const settle = () => {
      animation?.stop();
      for (const value of [background, brand, form]) {
        value.stopAnimation();
        value.setValue(1);
      }
    };
    const enter = () => {
      settle();
      if (!alive || paused || reduced || !foreground || keyboard) return;
      for (const value of [background, brand, form]) value.setValue(0);
      animation = Animated.parallel([
        Animated.timing(background, { toValue: 1, duration: 450, useNativeDriver: true, isInteraction: false }),
        Animated.timing(brand, { toValue: 1, duration: 400, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }),
        Animated.timing(form, { toValue: 1, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }),
      ]);
      animation.start();
    };
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      preferenceChanged = true;
      reduced = value;
      if (alive) enter();
    });
    const app = AppState.addEventListener('change', value => {
      foreground = value === 'active';
      // Resume statically: never replay an entrance while returning to an input.
      settle();
    });
    const shown = Keyboard.addListener('keyboardDidShow', () => { keyboard = true; settle(); });
    const hidden = Keyboard.addListener('keyboardDidHide', () => { keyboard = false; });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (!alive || preferenceChanged) return;
      reduced = value;
      enter();
    }).catch(settle);
    return () => {
      alive = false;
      settle();
      motion.remove(); app.remove(); shown.remove(); hidden.remove();
    };
  }, [background, brand, form, paused]));
  return {
    background: { opacity: background },
    brand: { opacity: brand, transform: [{ scale: brand.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) }] },
    form: { opacity: form, transform: [{ translateY: form.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] },
  };
}
