import React from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { ComponentProps } from 'react';
import { typography, warmColors, warmTypography, crewCompact } from '../design-tokens';
import { crewAdaptiveLayout } from './crew/crewAdaptiveLayout';


type MatIconName = ComponentProps<typeof MaterialIcons>['name'];

export interface NavTab {
  icon: MatIconName | string;
  iconFamily?: 'material';
  label: string;
  route: string;
  activeRoutes?: string[];
  /** Legacy name used by Crew/Drone. Entries are exact routes, not prefixes. */
  activePrefixes?: string[];
}

interface BottomNavProps {
  tabs: NavTab[];
  activeRoute: string;
  onNavigate?: (route: string) => void;
  appearance?: 'default' | 'reporter' | 'crew';
  activeColor?: string;
}

export function BottomNav({ tabs, activeRoute, onNavigate, appearance = 'default' }: BottomNavProps) {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const narrowCrew = appearance === 'crew' && crewAdaptiveLayout(width, fontScale).compact;
  const isWarm = appearance === 'reporter' || appearance === 'crew';

  const activeIndex = tabs.findIndex(tab =>
    (tab.activeRoutes ?? tab.activePrefixes ?? [tab.route]).includes(activeRoute));

  return (
    <View style={styles.container}>
      {tabs.map((tab, index) => {
        const isActive = index === activeIndex;
        const iconColor = isActive ? warmColors.dockSelected : warmColors.dockText;
        return (
          <Pressable
            key={tab.route}
            style={[styles.tab, appearance === 'reporter' && styles.reporterTab, isActive && styles.activeTab]}
            android_ripple={isWarm ? { color: warmColors.dockActive, foreground: true } : undefined}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected: isActive }}
            onPress={() => onNavigate ? onNavigate(tab.route) : router.push(tab.route)}
          >
            <View style={[styles.iconContainer, appearance === 'reporter' && styles.reporterIcon]}>
              <MaterialIcons name={tab.icon as any} size={narrowCrew ? crewCompact.navIcon : 22} color={iconColor} />
            </View>
            <Text
              style={[isWarm ? warmTypography.labelSm : typography.labelSm, styles.label, narrowCrew && crewCompact.navText, { color: iconColor }]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row', minHeight: 64, padding: 4, marginHorizontal: 12, marginBottom: 8,
    backgroundColor: warmColors.dock, borderRadius: 17,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
    shadowColor: '#19110b', shadowOffset: { width: 0, height: 4 }, shadowRadius: 9,
    shadowOpacity: 0.18, elevation: 6,
  },
  tab: {
    flex: 1, minWidth: 0, minHeight: 52, borderRadius: 12, overflow: 'hidden',
    paddingHorizontal: 1, paddingVertical: 3,
    alignItems: 'center', justifyContent: 'center', gap: 2,
  },
  label: { textAlign: 'center', flexShrink: 1, maxWidth: '100%' },
  iconContainer: { height: 24, alignItems: 'center', justifyContent: 'center' },
  reporterTab: { justifyContent: 'flex-start', paddingVertical: 2 },
  reporterIcon: { height: 28 },
  activeTab: { backgroundColor: warmColors.dockActive },
});
