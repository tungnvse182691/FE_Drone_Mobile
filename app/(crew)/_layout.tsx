import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { Stack, usePathname } from 'expo-router';
import { Keyboard, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNav } from '../../src/components/BottomNav';
import { ProviderInsetScreens } from '../../src/components/SafeAreaScreen';
import { CREW_GROUP_BATCHES, CREW_EXECUTION_TIMELINE, CREW_FIELD_DISCOVERY, CREW_SYNC, CREW_SYNC_DETAILS } from '../../src/constants/routes';
import { warmColors as colors } from '../../src/design-tokens';
import { useFastTrackP1AutoSync } from '../../src/hooks/useFastTrackP1AutoSync';

const CREW_TABS = [
  { icon: 'home', iconFamily: 'material' as const, label: 'Trang chủ', route: '/(crew)/home' },
  {
    icon: 'assignment',
    iconFamily: 'material' as const,
    label: 'Công việc',
    route: '/(crew)/tasks',
    activePrefixes: [
      '/(crew)/tasks',
      '/(crew)/notifications',
      '/(crew)/wo-detail',
      CREW_EXECUTION_TIMELINE,
      CREW_GROUP_BATCHES,
      '/(crew)/navigation',
      '/(crew)/task-map',
      '/(crew)/progress',
      '/(crew)/report-defect',
      '/(crew)/viewfinder',
      '/(crew)/field-review',
      CREW_FIELD_DISCOVERY,
      '/(crew)/complete',
      '/(crew)/repair-correction',
      '/(crew)/receiving',
      '/(crew)/ui-demo',
    ],
  },
  { icon: 'sync', iconFamily: 'material' as const, label: 'Đồng bộ', route: CREW_SYNC, activePrefixes: [CREW_SYNC, CREW_SYNC_DETAILS] },
  { icon: 'person', iconFamily: 'material' as const, label: 'Hồ sơ', route: '/(crew)/profile' },
];

export default function CrewLayout() {
  useFastTrackP1AutoSync();
  const pathname = usePathname();
  const normalizedPath = pathname === '/' ? '' : pathname;
  const activeRoute = normalizedPath.startsWith('/(crew)')
    ? normalizedPath
    : `/(crew)${normalizedPath.startsWith('/') ? normalizedPath : `/${normalizedPath}`}`;

  const detailScreen = activeRoute === CREW_GROUP_BATCHES || activeRoute === '/(crew)/field-review' ||
    activeRoute === CREW_FIELD_DISCOVERY || activeRoute === '/(crew)/wo-detail';
  return (
    <ProviderInsetScreens>
      <StatusBar style="light" />
      <CrewScreenShell hideDock={detailScreen || activeRoute === '/(crew)/viewfinder' || activeRoute === '/(crew)/task-map'}>
        <SafeAreaView edges={detailScreen ? ['bottom'] : []} style={[styles.stackArea, { backgroundColor: colors.surfaceWarm }]}>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="field-discovery" dangerouslySingular={(_name, params) => params?.projectId && params?.id
              ? `${params.projectId}:${params.id}:${params.observationId ?? 'new'}` : undefined} />
            <Stack.Screen name="field-review" dangerouslySingular={(_name, params) => params?.projectId && params?.id
              ? `${params.projectId}:${params.id}:${params.submissionId ?? (params.supplement === '1' ? 'supplement' : 'normal')}` : undefined} />
          </Stack>
        </SafeAreaView>
        <SafeAreaView edges={detailScreen ? [] : ['bottom']} style={{ backgroundColor: colors.surfaceWarm }}>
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
