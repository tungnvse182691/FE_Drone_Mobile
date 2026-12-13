import React from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { ComponentProps } from 'react';
import { colors, typography, warmColors, warmTypography, crewCompact } from '../design-tokens';
import { crewAdaptiveLayout } from './crew/crewAdaptiveLayout';
import { reporterAppearance } from './reporter/appearance';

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

export function BottomNav({ tabs, activeRoute, onNavigate, appearance = 'default', activeColor = colors.primary }: BottomNavProps) {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const narrowCrew = appearance === 'crew' && crewAdaptiveLayout(width, fontScale).compact;
  const isWarm = appearance === 'reporter' || appearance === 'crew';
  const reporter = appearance === 'reporter';
  const activeIndex = tabs.findIndex(tab =>
    (tab.activeRoutes ?? tab.activePrefixes ?? [tab.route]).includes(activeRoute));

  return (
    <View style={[styles.container, appearance === 'crew' && styles.crewContainer, reporter && styles.reporterContainer]}>
      {tabs.map((tab, index) => {
        const isActive = index === activeIndex;
        const iconColor = isActive ? activeColor : isWarm ? warmColors.secondary : colors.secondary;
        return (
          <Pressable
            key={tab.route}
            style={[styles.tab, isWarm && styles.warmTab, reporter && styles.reporterTab]}
            android_ripple={isWarm ? { color: reporterAppearance.pressed, foreground: true } : undefined}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected: isActive }}
            onPress={() => onNavigate ? onNavigate(tab.route) : router.push(tab.route)}
          >
            <View style={[styles.iconContainer, isActive && styles.activeIcon,
              isWarm && styles.reporterIcon, appearance === 'crew' && isActive && styles.crewActiveIcon,
              reporter && isActive && styles.reporterActiveIcon, reporter && styles.reporterIconSlot, narrowCrew && styles.narrowCrewIcon]}>
              <MaterialIcons name={tab.icon as any} size={narrowCrew ? crewCompact.navIcon : 22} color={iconColor} />
            </View>
            <Text
              style={[isWarm ? warmTypography.labelSm : typography.labelSm, styles.label, reporter && styles.reporterLabel, narrowCrew && crewCompact.navText, { color: iconColor }]}>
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
    flexDirection: 'row',
    minHeight: 64,
    paddingVertical: 8,
    paddingHorizontal: 4,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  tab: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  label: { textAlign: 'center', flexShrink: 1, maxWidth: '100%' },
  narrowCrewIcon: { width: 48, minHeight: 26 },
  iconContainer: { width: 44, minHeight: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  activeIcon: { backgroundColor: `${colors.primary}18` },
  reporterContainer: { backgroundColor: warmColors.surfaceWarm, borderTopColor: reporterAppearance.border },
  crewContainer: { backgroundColor: warmColors.surfaceWarm, borderTopColor: warmColors.border },
  crewActiveIcon: { backgroundColor: warmColors.accentSoft, borderColor: warmColors.accentSoft },
  warmTab: { borderRadius: 12, overflow: 'hidden' },
  reporterTab: { justifyContent: 'flex-start' },
  reporterLabel: { alignSelf: 'stretch', flexShrink: 0 },
  reporterIcon: { width: 56, borderRadius: 999, borderWidth: 1, borderColor: 'transparent' },
  reporterActiveIcon: { backgroundColor: reporterAppearance.pressed, borderColor: reporterAppearance.border },
  reporterIconSlot: { height: 28, borderWidth: 0 },
});
