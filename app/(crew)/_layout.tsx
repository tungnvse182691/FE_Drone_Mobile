import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { Stack, usePathname } from 'expo-router';
import { Keyboard, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNav } from '../../src/components/BottomNav';
import { ProviderInsetScreens } from '../../src/components/SafeAreaScreen';
import { CREW_GROUP_BATCHES, CREW_RECEIVING, CREW_SYNC, CREW_SYNC_DETAILS } from '../../src/constants/routes';
import { warmColors as colors } from '../../src/design-tokens';

const CREW_TABS = [
  { icon: 'home', iconFamily: 'material' as const, label: 'Trang chủ', route: '/(crew)/home' },
  {
    icon: 'assignment',
    iconFamily: 'material' as const,
    label: 'Công việc',
    route: '/(crew)/tasks',
    activePrefixes: [
      '/(crew)/tasks',
      CREW_GROUP_BATCHES,
      '/(crew)/notifications',
      CREW_RECEIVING,
      '/(crew)/wo-detail',
      '/(crew)/task-map',
    ],
  },
  { icon: 'sync', iconFamily: 'material' as const, label: 'Đồng bộ', route: CREW_SYNC, activePrefixes: [CREW_SYNC, CREW_SYNC_DETAILS] },
  { icon: 'person', iconFamily: 'material' as const, label: 'Hồ sơ', route: '/(crew)/profile' },
];

export default function CrewLayout() {
  const pathname = usePathname();
  const normalizedPath = pathname === '/' ? '' : pathname;
  const activeRoute = normalizedPath.startsWith('/(crew)')
    ? normalizedPath
    : `/(crew)${normalizedPath.startsWith('/') ? normalizedPath : `/${normalizedPath}`}`;

  return (
    <ProviderInsetScreens>
      <StatusBar style="dark" />
      <CrewScreenShell hideDock={activeRoute === '/(crew)/task-map'}>
        <View style={styles.stackArea}>
          <Stack screenOptions={{ headerShown: false }} />
        </View>
        <SafeAreaView edges={['bottom']} style={{ backgroundColor: colors.background }}>
          <BottomNav tabs={CREW_TABS} activeRoute={activeRoute} appearance="crew"
            activeColor={colors.primary} />
        </SafeAreaView>
      </CrewScreenShell>
    </ProviderInsetScreens>
  );
}

/** Hold the dock at the unresized bottom so Android clips it during IME resize. */
export function CrewScreenShell({ children, hideDock = false }: { children: React.ReactNode[]; hideDock?: boolean }) {
  const [keyboardVisible, setKeyboardVisible] = React.useState(() => Keyboard.isVisible());
  const [viewport, setViewport] = React.useState({ width: 0, height: 0 });
  const [navigationHeight, setNavigationHeight] = React.useState(0);
  React.useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const dockVisible = !keyboardVisible && !hideDock;
  return <View style={styles.container} onLayout={({ nativeEvent: { layout } }) => {
    setViewport(previous => ({ width: layout.width, height: previous.width === layout.width ? Math.max(previous.height, layout.height) : layout.height }));
  }}>
    <View style={[styles.stackArea, { marginBottom: dockVisible ? navigationHeight : 0 }]}>{children[0]}</View>
    {dockVisible ? <View testID="crew-navigation-dock" pointerEvents="box-none" style={[styles.navigationDock, { height: viewport.height || '100%' }]}>
      <View onLayout={event => setNavigationHeight(event.nativeEvent.layout.height)}>{children[1]}</View>
    </View> : null}
  </View>;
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
