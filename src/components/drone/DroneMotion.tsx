import React, { useEffect, useRef } from 'react';
import { Animated, type StyleProp, type ViewStyle } from 'react-native';

export function DroneContentTransition({
  ready,
  children,
  style,
}: {
  ready: boolean;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const opacity = useRef(new Animated.Value(ready ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(opacity, {
      toValue: ready ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [ready, opacity]);

  return <Animated.View style={[style, { opacity }]}>{children}</Animated.View>;
}
