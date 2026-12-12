import React, { type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { crewCompact, radius, warmTypography } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';
import { crewAdaptiveLayout } from './crew/crewAdaptiveLayout';

type MatIconName = ComponentProps<typeof MaterialIcons>['name'];

export interface NavTab {
  icon: MatIconName | string;
  iconFamily?: 'material';
  label: string;
  route: string;
  activeRoutes?: string[];
  /** Tên cũ cho tập route so khớp chính xác. */
  activePrefixes?: string[];
}

interface BottomNavProps {
  tabs: NavTab[];
  activeRoute: string;
  onNavigate?: (route: string) => void;
  appearance?: 'default' | 'reporter' | 'crew';
  activeColor?: string;
}

export function BottomNav({ tabs, activeRoute, onNavigate, appearance = 'default', activeColor }: BottomNavProps) {
  const router = useRouter();
  const { colors, isDark } = useRoadGuardTheme();
  const { width, fontScale } = useWindowDimensions();
  const narrowCrew = appearance === 'crew' && crewAdaptiveLayout(width, fontScale).compact;
  const activeIndex = tabs.findIndex(tab =>
    (tab.activeRoutes ?? tab.activePrefixes ?? [tab.route]).includes(activeRoute));

  return (
    <View style={[styles.container, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
      {tabs.map((tab, index) => {
        const isActive = index === activeIndex;
        const iconColor = isActive ? (isDark ? colors.accentText : activeColor ?? colors.accentText) : colors.muted;
        return (
          <Pressable
            key={tab.route}
            style={styles.tab}
            android_ripple={{ color: colors.accentSoft }}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected: isActive }}
            onPress={() => {
              if (onNavigate) onNavigate(tab.route);
              else if (activeRoute !== tab.route) router.navigate(tab.route);
            }}
          >
            <View style={[styles.iconContainer, isActive && { backgroundColor: colors.accentSoft }]}>
              <MaterialIcons name={tab.icon as MatIconName} size={narrowCrew ? crewCompact.navIcon : 22} color={iconColor} />
            </View>
            <Text style={[warmTypography.labelSm, styles.label, narrowCrew && crewCompact.navText, isActive && styles.activeLabel, { color: iconColor }]}>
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
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tab: {
    flex: 1,
    minWidth: 0,
    minHeight: 53,
    paddingHorizontal: 2,
    paddingVertical: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  iconContainer: { width: 46, minHeight: 26, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  label: { textAlign: 'center', flexShrink: 1, maxWidth: '100%' },
  activeLabel: { fontFamily: 'Roboto-Bold' },
});
