import React from 'react';
import { Alert, Image, ImageBackground, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, radius, spacing, typography, reporterTerrain, warmColors, warmTypography, crewCompact } from '../design-tokens';
import { crewAdaptiveLayout } from './crew/crewAdaptiveLayout';
import { useAuthStore } from '../store/auth';
import { RoleCode } from '../types/enums';

interface AppHeaderProps {
  children?: React.ReactNode;
  title?: string;
  subtitle: string;
  variant?: 'operatorCompact' | 'operatorHero' | 'crewHero';
  showBack?: boolean;
  showProfile?: boolean;
  onBack?: () => void;
  onNotifications?: () => void;
  fallbackRoute?: string;
}

export function AppHeader({ children, title, subtitle, showBack = false, showProfile = true, onBack, onNotifications, fallbackRoute, variant }: AppHeaderProps) {
  const router = useRouter();
  const role = useAuthStore((state) => state.role);

  const crew = role === RoleCode.REPAIR_CREW;
  const operatorCompact = (variant === 'operatorCompact' || variant === 'operatorHero') && role === RoleCode.DRONE_OPERATOR;
  const compact = crew || operatorCompact;
  const { width, fontScale } = useWindowDimensions();
  const narrowCrew = (crew || operatorCompact) && crewAdaptiveLayout(width, fontScale).compact;
  const surveyActions = operatorCompact && children;
  const actionWidth = (surveyActions ? 96 : 0) + (!compact || onNotifications ? 56 : 0) + (showProfile ? 48 : 0);
  const logoWidth = (crew || operatorCompact) ? (narrowCrew ? crewCompact.logo : 44) : operatorCompact ? 40 : 36;
  const textWidth = width - (narrowCrew ? crewCompact.inset : spacing.md) * 2 - actionWidth - logoWidth - spacing.sm * 2 - (showBack ? 56 : 0);
  // Reserve readable brand space without reducing the user's text size.
  const stackedHeader = textWidth / fontScale < 112;
  const balancedBrand = crew && !stackedHeader && textWidth / fontScale < 190;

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

  const handleNotificationPress = () => {
    Alert.alert(
      'Thông báo hệ thống',
      'Hiện tại không có cảnh báo mới. Tất cả các tuyến đường đang trong tầm kiểm soát.',
      [{ text: 'Đóng' }],
    );
  };

  if (crew) return (
    <View style={styles.crewBar}>
      {showBack ? <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={handleBack} style={styles.crewAction}>
        <MaterialIcons name="arrow-back" size={22} color={reporterTerrain.onHeader} />
      </Pressable> : <View style={[styles.crewLogoBacking, { width: 40, height: 40 }]}>
        <Image source={require('../../assets/logo_hoanghai_icon.png')} style={styles.crewLogo} resizeMode="contain" accessibilityLabel="Logo Bê tông Hoàng Hải" />
      </View>}
      <View style={styles.crewHeading}>
        <Text accessibilityRole="header" style={styles.crewScreenTitle}>{subtitle}</Text>
        {variant === 'crewHero' && title ? (
          <Text numberOfLines={1} ellipsizeMode="tail" accessibilityLabel={title} style={[warmTypography.bodyMd, styles.crewGreeting]}>{title}</Text>
        ) : null}
      </View>
      {onNotifications && <Pressable accessibilityRole="button" accessibilityLabel="Thông báo" onPress={onNotifications} style={styles.crewAction}>
        <MaterialIcons name="notifications-none" size={23} color={reporterTerrain.onHeader} />
      </Pressable>}
    </View>
  );

  if (operatorCompact) return (
    <ImageBackground source={(variant === 'operatorHero') ? undefined : require('../../assets/reporter/terrain-header.png')} resizeMode="cover"
      style={[styles.crewBackground, (variant === 'operatorHero') && styles.crewHeroBackground]}>
      <View style={[styles.container, styles.crewContainer, narrowCrew && styles.narrowCrewContainer, surveyActions ? styles.surveyHeader : null, stackedHeader && styles.stackedContainer]}>
        <View style={[styles.brandGroup, styles.compactBrandGroup, stackedHeader && styles.stackedBrand]}>
          {showBack ? <Pressable onPress={handleBack} accessibilityRole="button" accessibilityLabel="Quay lại"
            style={({ pressed }) => [styles.crewAction, pressed && styles.crewPressed]}>
            <MaterialIcons name="arrow-back" size={narrowCrew ? crewCompact.headerIcon : 24} color={reporterTerrain.onHeader} />
          </Pressable> : null}
          <View style={[styles.crewLogoBacking, narrowCrew && styles.narrowCrewLogo]}><Image source={require('../../assets/logo_hoanghai_icon.png')}
            style={styles.crewLogo} resizeMode="contain" accessibilityLabel="Logo Bê tông Hoàng Hải" /></View>
          <View style={styles.compactBrandText}>
            <Text accessibilityLabel={title ?? "BÊ TÔNG HOÀNG HẢI"} style={[warmTypography.labelLg, styles.crewBrand, narrowCrew && crewCompact.headerText, surveyActions ? styles.surveyBrand : null]}>{title ?? 'BÊ TÔNG HOÀNG HẢI'}</Text>
            <Text style={[warmTypography.bodyMd, styles.crewSubtitle, narrowCrew && crewCompact.headerText, surveyActions ? styles.surveyTitle : null]}>{subtitle}</Text>
          </View>
        </View>
        {surveyActions ? <View style={[styles.surveyActions, stackedHeader && styles.stackedActions]}>{children}</View> : null}
        {onNotifications||showProfile?<View style={[styles.actionGroup, stackedHeader && styles.stackedActions]}>
          {onNotifications ? <Pressable onPress={onNotifications} accessibilityRole="button" accessibilityLabel="Thông báo"
            style={({ pressed }) => [styles.crewAction, pressed && styles.crewPressed]}>
            <MaterialIcons name="notifications-none" size={narrowCrew ? crewCompact.headerIcon : 24} color={reporterTerrain.onHeader} />
          </Pressable> : null}
          {showProfile?<Pressable onPress={handleAvatarPress} accessibilityRole="button" accessibilityLabel="Trang cá nhân"
            style={({ pressed }) => [styles.crewAction, styles.crewAvatar, pressed && styles.crewPressed]}>
            <MaterialIcons name="person" size={narrowCrew ? crewCompact.headerIcon : 24} color={reporterTerrain.onHeader} />
          </Pressable>:null}
        </View>:null}
      </View>
    </ImageBackground>
  );

  return (
    <View style={[styles.container, operatorCompact && styles.operatorContainer, stackedHeader && styles.stackedContainer]}>
      <View style={[styles.brandGroup, compact && styles.compactBrandGroup, stackedHeader && styles.stackedBrand]}>
        {showBack ? (
          <Pressable
            onPress={handleBack}
            style={({ pressed }) => [styles.backButton, crew && styles.compactAvatar, operatorCompact && styles.operatorBackButton, pressed && styles.backButtonPressed]}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            hitSlop={8}
          >
            <MaterialIcons name="arrow-back" size={20} color={colors.neutral} />
          </Pressable>
        ) : null}
        <Image source={require('../../assets/logo_hoanghai_icon.png')} style={[styles.logo, compact && styles.compactLogo, operatorCompact && styles.operatorLogo]} resizeMode="contain" />
        <View style={styles.compactBrandText}>
          <Text accessibilityLabel={crew ? 'BÊ TÔNG HOÀNG HẢI' : 'HOÀNG HẢI'} style={[typography.titleMd, styles.brand, operatorCompact && styles.operatorBrand]}>{crew ? (balancedBrand ? 'BÊ TÔNG\nHOÀNG HẢI' : 'BÊ TÔNG HOÀNG HẢI') : 'HOÀNG HẢI'}</Text>
          <Text style={[typography.caption, styles.subtitle, operatorCompact && styles.operatorSubtitle]}>{subtitle}</Text>
        </View>
      </View>

      <View style={[styles.actionGroup, operatorCompact && styles.operatorActions, stackedHeader && styles.stackedActions]}>
        {!compact || onNotifications ? <Pressable
          style={({ pressed }) => [styles.iconButton, pressed && styles.actionPressed]}
          onPress={onNotifications ?? handleNotificationPress}
          accessibilityRole="button"
          accessibilityLabel="Thông báo"
        >
          <MaterialIcons name="notifications-none" size={20} color={colors.secondary} />
          {!compact ? <View style={styles.dot} /> : null}
        </Pressable> : null}
        {showProfile?<Pressable
          style={({ pressed }) => [styles.avatar, compact && styles.compactAvatar, pressed && styles.actionPressed]}
          onPress={handleAvatarPress}
          accessibilityRole="button"
          accessibilityLabel="Trang cá nhân"
        >
          <MaterialIcons name="person" size={18} color={colors.primaryDark} />
        </Pressable>:null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  surveyHeader: { paddingVertical: 8, paddingRight: 6, minHeight: 64 },
  surveyActions: { flexDirection: 'row', alignItems: 'center' },
  surveyBrand: { fontSize: 11, lineHeight: 16, letterSpacing: 0.4 },
  surveyTitle: { ...warmTypography.titleMd, fontSize: 18, lineHeight: 24, color: reporterTerrain.onHeader, marginTop: 1 },
  crewBackground: { backgroundColor: reporterTerrain.header },
  crewHeroBackground: { backgroundColor: 'transparent' },
  crewContainer: { backgroundColor: 'transparent', borderBottomWidth: 0, paddingVertical: spacing.md, minHeight: 88 },
  narrowCrewContainer: { paddingHorizontal: crewCompact.inset, paddingVertical: spacing.sm, minHeight: 72 },
  narrowCrewLogo: { width: crewCompact.logo, height: crewCompact.logo },
  crewBar: { minHeight: 64, paddingVertical: 8, paddingLeft: 16, paddingRight: 10, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: reporterTerrain.header },
  crewHeading: { flex: 1, minWidth: 0 },
  crewGreeting: { color: reporterTerrain.onHeaderMuted },
  crewScreenTitle: { ...warmTypography.titleLg, fontSize: 20, lineHeight: 26, color: reporterTerrain.onHeader, fontFamily: 'Roboto-Bold' },
  crewLogoBacking: { width: 44, height: 44, padding: 3, borderRadius: radius.lg, backgroundColor: warmColors.shell, flexShrink: 0 },
  crewLogo: { width: '100%', height: '100%' },
  crewBrand: { color: reporterTerrain.onHeader },
  crewSubtitle: { color: reporterTerrain.onHeaderMuted, marginTop: spacing.xs },
  crewAction: { width: 48, minHeight: 48, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  crewAvatar: { backgroundColor: warmColors.primary },
  crewPressed: { backgroundColor: reporterTerrain.headerPressed },
  stackedContainer: { flexWrap: 'wrap', rowGap: spacing.xs },
  stackedBrand: { flexBasis: '100%' },
  stackedActions: { width: '100%', justifyContent: 'flex-end' },
  operatorContainer: { columnGap: 8 },
  operatorLogo: { width: 40, height: 40, flexShrink: 0 },
  operatorBrand: { fontSize: 18, lineHeight: 24 },
  operatorSubtitle: { fontSize: 13, lineHeight: 18 },
  operatorBackButton: { width: 48, height: 48, flexShrink: 0 },
  operatorActions: { flexShrink: 0 },
  compactBrandGroup: { flex: 1, minWidth: 0 },
  compactBrandText: { flex: 1, minWidth: 0 },
  compactLogo: { width: 32, height: 32 },
  compactAvatar: { width: 48, height: 48 },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  brandGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  backButton: {
    width: 48,
    height: 48,
    flexShrink: 0,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  backButtonPressed: {
    opacity: 0.7,
    backgroundColor: colors.border,
  },
  logo: {
    width: 36,
    height: 36,
    flexShrink: 0,
  },
  brand: {
    fontFamily: 'Sansation',
    color: colors.brandGold,
  },
  subtitle: {
    color: colors.secondary,
  },
  actionGroup: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconButton: {
    width: 48,
    height: 48,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 8,
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.error,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionPressed: {
    opacity: 0.7,
    backgroundColor: colors.border,
  },
});
