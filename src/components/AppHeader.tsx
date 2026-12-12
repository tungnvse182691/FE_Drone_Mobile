import React, { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { spacing, typography } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';
import { useAuthStore } from '../store/auth';
import { RoleCode } from '../types/enums';

interface AppHeaderProps {
  subtitle: string;
  variant?: 'operatorCompact' | 'operatorHero' | 'crewHero';
  showBack?: boolean;
  showProfile?: boolean;
  onBack?: () => void;
  onNotifications?: () => void;
  fallbackRoute?: string;
}

interface RoadGuardHeaderProps {
  title?: string;
  onBack?: () => void;
  onNotifications?: () => void;
  onProfile?: () => void;
  rightAction?: ReactNode;
  backTestID?: string;
  markTestID?: string;
}

export function RoadGuardHeader({ title, onBack, onNotifications, onProfile, rightAction, backTestID, markTestID }: RoadGuardHeaderProps) {
  const { colors, header } = useRoadGuardTheme();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / Math.max(1, fontScale) <= 360;
  const split = !!onBack && !!onNotifications && (!!onProfile || !!rightAction) && width / Math.max(1, fontScale) < 340;

  return (
    <View>
      <View style={[styles.bar, { backgroundColor: header.background, borderBottomColor: header.border }, compact && styles.compactBar, split && styles.wrappedBar]}>
        <View style={[styles.brand, split && styles.wrappedBrand]}>
          {onBack ? <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            testID={backTestID}
            style={({ pressed }) => [styles.action, pressed && { backgroundColor: header.pressed }]}
          >
            <MaterialIcons name="arrow-back" size={22} color={header.text} />
          </Pressable> : null}
          <View testID={markTestID} accessible={false} style={[styles.mark, compact && styles.compactMark, { backgroundColor: header.mark }]}>
            <MaterialIcons name="map" size={compact ? 18 : 20} color={header.onMark} />
          </View>
          <View style={styles.wordmark}>
            <Text style={[compact ? styles.compactProduct : styles.product, { color: header.text }]}>RoadGuard</Text>
            <Text style={[styles.company, { color: header.accent }]}>HOÀNG HẢI</Text>
          </View>
        </View>
        {onNotifications || onProfile || rightAction ? (
          <View style={[styles.actions, split && styles.wrappedActions]}>
            {onNotifications ? <Pressable
              onPress={onNotifications}
              accessibilityRole="button"
              accessibilityLabel="Thông báo"
              style={({ pressed }) => [styles.action, pressed && { backgroundColor: header.pressed }]}
            >
              <MaterialIcons name="notifications-none" size={22} color={header.text} />
            </Pressable> : null}
            {onProfile ? <Pressable
              onPress={onProfile}
              accessibilityRole="button"
              accessibilityLabel="Trang cá nhân"
              style={({ pressed }) => [styles.action, pressed && { opacity: 0.72 }]}
            >
              <View style={[styles.avatar, { backgroundColor: header.avatar, borderColor: header.border }]}>
                <MaterialIcons name="person-outline" size={21} color={header.accent} />
              </View>
            </Pressable> : null}
            {rightAction}
          </View>
        ) : null}
      </View>
      {title ? <Text accessibilityRole="header" style={[styles.title, { color: colors.onSurface, backgroundColor: colors.canvas }, compact && styles.compactTitle]}>{title}</Text> : null}
    </View>
  );
}

export function AppHeader({ subtitle, showBack = false, showProfile = true, onBack, onNotifications, fallbackRoute, variant }: AppHeaderProps) {
  const router = useRouter();
  const role = useAuthStore(state => state.role);
  const profileRoute = role === RoleCode.DRONE_OPERATOR ? '/(drone)/profile'
    : role === RoleCode.REPAIR_CREW ? '/(crew)/profile' : null;

  const handleBack = () => {
    if (onBack) onBack();
    else if (router.canGoBack()) router.back();
    else if (fallbackRoute) router.replace(fallbackRoute as Href);
    else router.back();
  };

  const title = variant === 'operatorHero' || variant === 'crewHero' ? undefined : subtitle;

  return <RoadGuardHeader
    title={title}
    onBack={showBack ? handleBack : undefined}
    onNotifications={onNotifications}
    onProfile={showProfile && profileRoute ? () => router.push(profileRoute) : undefined}
  />;
}

const styles = StyleSheet.create({
  bar: {
    minHeight: 61,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    gap: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  compactBar: { paddingHorizontal: 12, gap: spacing.xs },
  wrappedBar: { flexWrap: 'wrap' },
  brand: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  wrappedBrand: { flexBasis: '100%' },
  actions: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
  wrappedActions: { width: '100%', justifyContent: 'flex-end' },
  mark: { width: 34, height: 34, borderRadius: 9, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  compactMark: { width: 28, height: 28 },
  wordmark: { flex: 1, minWidth: 0, gap: 2 },
  product: { fontFamily: 'Roboto-Bold', fontSize: 16, lineHeight: 18 },
  compactProduct: { fontFamily: 'Roboto-Bold', fontSize: 14, lineHeight: 17 },
  company: { fontFamily: 'Roboto-Medium', fontSize: 10, lineHeight: 12, letterSpacing: 1.1 },
  action: { width: 48, minHeight: 48, flexShrink: 0, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  avatar: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  title: { ...typography.headlineLg, paddingHorizontal: spacing.screenMargin, paddingTop: spacing.sm, paddingBottom: spacing.xs },
  compactTitle: { paddingHorizontal: 12 },
});
