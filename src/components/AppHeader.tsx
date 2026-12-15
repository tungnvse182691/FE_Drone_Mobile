import React from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { radius, spacing, warmColors, warmTypography, crewCompact, reporterTerrain } from '../design-tokens';
import { crewAdaptiveLayout } from './crew/crewAdaptiveLayout';
import { useAuthStore } from '../store/auth';
import { RoleCode } from '../types/enums';

interface AppHeaderProps {
  title?: string;
  subtitle: string;
  variant?: 'operatorCompact' | 'operatorHero' | 'crewHero';
  showBack?: boolean;
  showProfile?: boolean;
  onBack?: () => void;
  onNotifications?: () => void;
  fallbackRoute?: string;
}

export function AppHeader({ title, subtitle, showBack = false, showProfile = true, onBack, onNotifications, fallbackRoute, variant }: AppHeaderProps) {
  const router = useRouter();
  const role = useAuthStore((state) => state.role);

  const crew = role === RoleCode.REPAIR_CREW;
  const operatorCompact = (variant === 'operatorCompact' || variant === 'operatorHero') && role === RoleCode.DRONE_OPERATOR;
  const compact = crew || operatorCompact;
  const { width, fontScale } = useWindowDimensions();
  const narrowCrew = (crew || operatorCompact) && crewAdaptiveLayout(width, fontScale).compact;
  const compactTitle = title !== undefined;
  const terrain = variant === 'crewHero' || variant === 'operatorHero';
  const stackActions = showBack && onNotifications && showProfile && width / fontScale < 330;

  const handleBack = () => {
    if (onBack) {
      onBack();
    } else if (router.canGoBack()) {
      router.back();
    } else if (fallbackRoute) {
      router.replace(fallbackRoute as any);
    } else {
      router.back();
    }
  };

  const handleAvatarPress = () => {
    if (role === RoleCode.DRONE_OPERATOR) {
      router.push('/(drone)/profile');
    } else if (role === RoleCode.REPAIR_CREW) {
      router.push('/(crew)/profile');
    }
  };

  return (
    <View style={[styles.container, terrain && styles.terrain, stackActions && styles.wrap]}>
      <View style={[styles.group, stackActions && styles.expanded]}>
        {showBack && <Pressable onPress={handleBack} accessibilityRole="button" accessibilityLabel="Quay lại"
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
          <MaterialIcons name="arrow-back" size={22} color={warmColors.neutral} />
        </Pressable>}
        {!compactTitle && <View style={[styles.logoBacking, narrowCrew && styles.smallLogo]}>
          <Image source={require('../../assets/logo_hoanghai_icon.png')} resizeMode="contain"
            style={compact ? styles.logo : styles.defaultLogo} accessibilityLabel="Logo Bê tông Hoàng Hải" />
        </View>}
        <View style={styles.text}>
          {compactTitle ? <>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            {!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
          </> : <>
            <Text accessibilityLabel="BÊ TÔNG HOÀNG HẢI" style={[styles.brand, !compact && styles.defaultBrand, narrowCrew && crewCompact.headerText, terrain && styles.terrainText]}>
              {compact ? 'BÊ TÔNG HOÀNG HẢI' : 'HOÀNG HẢI'}
            </Text>
            <Text accessibilityRole="header" style={[styles.inner, !compact && styles.defaultInner, terrain && styles.terrainText]}>{subtitle}</Text>
          </>}
        </View>
      </View>
      <View style={[styles.actions, stackActions && styles.fullActions]}>
        {onNotifications && <Pressable onPress={onNotifications}
          accessibilityRole="button" accessibilityLabel="Thông báo" style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
          <MaterialIcons name="notifications-none" size={22} color={warmColors.neutral} />
        </Pressable>}
        {showProfile && <Pressable onPress={handleAvatarPress} accessibilityRole="button" accessibilityLabel="Trang cá nhân"
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
          <MaterialIcons name="person-outline" size={22} color={warmColors.neutral} />
        </Pressable>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: 16,
    paddingTop: 16, paddingBottom: 14, backgroundColor: warmColors.background },
  terrain: { backgroundColor: 'transparent', flexWrap: 'wrap' },
  terrainText: { color: reporterTerrain.onHeader },
  wrap: { flexWrap: 'wrap' },
  expanded: { flexBasis: '100%' },
  group: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 },
  text: { flex: 1, minWidth: 0, gap: 4 },
  title: { ...warmTypography.headlineLg, color: warmColors.neutral },
  subtitle: { ...warmTypography.subtitle, color: warmColors.muted },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fullActions: { width: '100%', justifyContent: 'flex-end' },
  action: { width: 48, minHeight: 48, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center',
    backgroundColor: warmColors.surface, borderWidth: 1, borderColor: warmColors.border },
  pressed: { backgroundColor: warmColors.accentSoft },
  logoBacking: { width: 44, height: 44, padding: 3, alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.lg, backgroundColor: warmColors.shell },
  smallLogo: { width: crewCompact.logo, height: crewCompact.logo },
  logo: { width: '100%', height: '100%' },
  defaultLogo: { width: 36, height: 36 },
  brand: { ...warmTypography.labelLg, color: warmColors.muted },
  defaultBrand: { fontSize: 16, fontFamily: 'Sansation' },
  inner: { ...warmTypography.labelLg, fontFamily: 'Roboto-Bold', color: warmColors.neutral },
  defaultInner: { ...warmTypography.caption, color: warmColors.neutral },
});
