import { reporterCard } from '../../src/components/reporter/appearance';
import { ReporterProfileArt } from '../../src/components/reporter/ReporterR4Art';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { Button } from '../../src/components/reporter/Button';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { useAuthStore } from '../../src/store/auth';
import { RoleCode } from '../../src/types/enums';
import { isReporterSession } from '../../src/api/uploads';
import { useReporterLogout } from '../../src/components/reporter/logoutTransition';
import {
  AUTH_REGISTER,
  AUTH_FORCE_CHANGE_PASSWORD,
  REPORTER_PROFILE,
  REPORTER_UPLOADS,
} from '../../src/constants/routes';

const ROLE_LABELS: Record<RoleCode, string> = {
  [RoleCode.REPAIR_CREW]: 'Đội sửa chữa hiện trường',
  [RoleCode.DRONE_OPERATOR]: 'Phi công drone khảo sát',
  [RoleCode.REPORTER]: 'Người dân phản ánh',
  [RoleCode.PROJECT_MANAGER]: 'Quản lý dự án',
  [RoleCode.SUPERVISOR]: 'Giám sát viên',
};

export default function ReporterAccountScreen() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const status = useAuthStore((state) => state.status);
  const logout = useAuthStore((state) => state.logout);
  const reporterSession = isReporterSession({ user, token, status });
  const leaving = useReporterLogout(state => state.leaving);

  const roleLabel = user ? ROLE_LABELS[user.role_code] ?? 'Người dùng' : 'Khách';

  const signOut = () => {
    if (useReporterLogout.getState().leaving) return;
    useReporterLogout.getState().setLeaving(true);
    logout();
    router.replace('/(auth)');
  };

  if (leaving) return null;

  if (!reporterSession) return (
    <SafeAreaScreen appearance="reporter" scroll contentContainerStyle={{ paddingTop: 0 }} header={<ReporterHeader title="Tài khoản" subtitle="" />}>
      <View style={styles.card}>
        <Text style={typography.labelLg}>Khách</Text>
        <Text style={[typography.caption, styles.sectionText]}>
          Đăng nhập để sử dụng hồ sơ phản ánh và các chức năng bảo mật tài khoản.
        </Text>
        <Button variant="primary" title="Đăng nhập" onPress={() => router.push('/(auth)')} />
        <Button variant="secondary" title="Đăng ký" onPress={() => router.push(AUTH_REGISTER)} />
      </View>
    </SafeAreaScreen>
  );

  return (
    <SafeAreaScreen appearance="reporter" scroll contentContainerStyle={{ paddingTop: 0 }} header={<ReporterHeader title="Tài khoản" subtitle={roleLabel} />}>
      <View style={[styles.card, styles.identityCard]}>
        <ReporterProfileArt />
        <View style={styles.identityBody}>
          <View style={styles.identityRow}>
            <View style={styles.avatar}>
              <MaterialIcons name="person" size={32} color={colors.primary} />
            </View>
            <View style={styles.identityText}>
              <Text style={[typography.titleLg, styles.name]}>{user?.full_name || 'Người phản ánh'}</Text>
              <Text style={[typography.caption, styles.meta]}>{user?.phone_or_email || roleLabel}</Text>
            </View>
          </View>
          <AnimatedPressable style={styles.profileLink} accessibilityRole="button" onPress={() => router.push(REPORTER_PROFILE)}>
            <Text style={[typography.labelLg, styles.profileLinkText]}>Xem hồ sơ phản ánh</Text>
            <MaterialIcons name="chevron-right" size={20} color={colors.primary} />
          </AnimatedPressable>
        </View>
      </View>

      <Text style={[typography.titleMd, styles.sectionTitle]}>Tài khoản và bảo mật</Text>
      <View style={styles.actionGroup}>
        <AnimatedPressable style={styles.actionRow} android_ripple={{ color: colors.surfaceAlt }}
          accessibilityRole="button" onPress={() => router.push(AUTH_FORCE_CHANGE_PASSWORD)}>
          <View style={styles.actionIcon}><MaterialIcons name="lock-outline" size={22} color={colors.brandGold} /></View>
          <Text style={[typography.bodyMd, styles.actionLabel]}>Đổi mật khẩu</Text>
          <MaterialIcons name="chevron-right" size={22} color={colors.secondary} />
        </AnimatedPressable>
        <View style={styles.actionDivider} />
        <AnimatedPressable style={styles.actionRow} android_ripple={{ color: colors.surfaceAlt }}
          accessibilityRole="button" onPress={() => router.push(REPORTER_UPLOADS)}>
          <View style={styles.actionIcon}><MaterialIcons name="photo-library" size={22} color={colors.brandGold} /></View>
          <Text style={[typography.bodyMd, styles.actionLabel]}>Trạng thái ảnh</Text>
          <MaterialIcons name="chevron-right" size={22} color={colors.secondary} />
        </AnimatedPressable>
      </View>
      <AnimatedPressable style={styles.logout} accessibilityRole="button" onPress={signOut}>
        <MaterialIcons name="logout" size={22} color={colors.error} />
        <Text style={[typography.labelLg, styles.logoutLabel]}>Đăng xuất</Text>
      </AnimatedPressable>
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: spacing.cardPadding,
    gap: spacing.sm,
    marginBottom: spacing.lg,
    ...reporterCard,
  },
  identityCard: { ...reporterCard, padding: 0, gap: 0, overflow: 'hidden', marginBottom: 12 },
  identityBody: { paddingHorizontal: spacing.cardPadding, paddingBottom: spacing.md, gap: spacing.sm },
  identityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  identityText: { flex: 1, minWidth: 0, paddingVertical: spacing.sm, gap: spacing.xs },
  profileLink: {
    alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', minHeight: 48,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.sm,
    borderRadius: radius.full, backgroundColor: colors.accentSubtle,
  },
  profileLinkText: { color: colors.primary, flexShrink: 1 },
  avatar: {
    width: 72,
    height: 72,
    marginTop: -28,
    borderWidth: 3,
    borderColor: colors.surface,
    flexShrink: 0,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { ...typography.titleLg, color: colors.neutral },
  meta: { color: colors.secondary },
  sectionTitle: { ...typography.titleLg, color: colors.neutral, marginBottom: spacing.sm },
  sectionText: { color: colors.secondary },
  actionGroup: { ...reporterCard, overflow: 'hidden', marginBottom: spacing.lg },
  actionRow: { minHeight: 60, padding: 10, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actionIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { ...typography.bodyLg, color: colors.neutral, flex: 1, fontFamily: 'Roboto-Medium' },
  actionDivider: { height: 1, backgroundColor: colors.border, marginLeft: 64 },
  logout: { minHeight: 52, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.sm },
  logoutLabel: { color: colors.error },
});
