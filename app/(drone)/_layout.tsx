import { StatusBar } from 'expo-status-bar';
import { useRoadGuardTheme } from '../../src/hooks/useRoadGuardTheme';
import React from 'react';
import { Stack, useNavigation, usePathname } from 'expo-router';
import { Keyboard, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomNav } from '../../src/components/BottomNav';
import { operatorTabAction } from '../../src/navigation/operatorTabNavigation';

const DRONE_TABS = [
  { icon: 'home', iconFamily: 'material' as const, label: 'Trang chủ', route: '/(drone)/home' },
  {
    icon: 'flight-takeoff',
    iconFamily: 'material' as const,
    label: 'Khảo sát',
    route: '/(drone)/requests',
    activePrefixes: [
      '/(drone)/requests',
      '/(drone)/request-detail',
      '/(drone)/request-decline',
      '/(drone)/work-package',
      '/(drone)/log',
    ],
  },
  {
    icon: 'sync',
    iconFamily: 'material' as const,
    label: 'Đồng bộ',
    route: '/(drone)/sync',
    activePrefixes: ['/(drone)/sync', '/(drone)/upload'],
  },
  { icon: 'person', iconFamily: 'material' as const, label: 'Hồ sơ', route: '/(drone)/profile' },
];

export default function DroneLayout() {
  const { colors } = useRoadGuardTheme();
  const navigation = useNavigation();
  const navigateOperatorTab = React.useCallback((route: string) => {
    // In a layout this navigation belongs to the parent. Read its current child
    // stack at tap time; never reset the auth/role navigator or queue a stale snapshot.
    const state = navigation.getState()?.routes.find(item => item.name === '(drone)')?.state;
    if (!state || state.stale !== false) return;
    const action = operatorTabAction(state, route);
    if (action) navigation.dispatchSync(action);
  }, [navigation]);
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = React.useState(() => Keyboard.isVisible());
  const [viewport, setViewport] = React.useState({ width: 0, height: 0 });
  const [navigationHeight, setNavigationHeight] = React.useState(0);
  React.useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const pathname = usePathname();
  const normalizedPath = pathname === '/' ? '' : pathname;
  const activeRoute = normalizedPath.startsWith('/(drone)')
    ? normalizedPath
    : `/(drone)${normalizedPath.startsWith('/') ? normalizedPath : `/${normalizedPath}`}`;
  const focusedMap = activeRoute === '/(drone)/survey-map';

  return (
    <View style={[styles.container, { backgroundColor: colors.canvas }]} onLayout={({ nativeEvent: { layout } }) => {
      setViewport(previous => {
        // Preserve the full viewport during an IME resize, but not the small
        // system-bar correction Android delivers after a cold start.
        const shrink = previous.height - layout.height;
        const keyboardResize = previous.width === layout.width && shrink > insets.top + insets.bottom;
        const height = keyboardResize ? previous.height : layout.height;
        return previous.width === layout.width && previous.height === height ? previous : { width: layout.width, height };
      });
    }}>
      <StatusBar style="light" />
      <View style={[styles.stackArea, { marginBottom: keyboardVisible || focusedMap ? 0 : navigationHeight }]}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.canvas } }} />
      </View>
      {!keyboardVisible && !focusedMap ? <View testID="operator-navigation-dock" pointerEvents="box-none"
        style={[styles.navigationDock, { height: viewport.height || '100%' }]}>
        <SafeAreaView edges={['bottom']} style={{ backgroundColor: colors.surface }} onLayout={event => setNavigationHeight(event.nativeEvent.layout.height)}>
          <BottomNav tabs={DRONE_TABS} activeRoute={activeRoute} appearance="crew" activeColor={colors.primary} onNavigate={navigateOperatorTab} />
        </SafeAreaView>
      </View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
  },
  navigationDock: { position: 'absolute', top: 0, left: 0, right: 0, justifyContent: 'flex-end' },
  stackArea: {
    flex: 1,
  },
});
