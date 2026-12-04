import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { useAuthStore } from '../../src/store/auth';

function normalizeName(name: string): string {
  return name.replace(/\s*\([^)]*\)/g, '').trim();
}

export default function DroneProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const employeeCode = user?.employee_code?.trim() || '';

  const [infoVisible, setInfoVisible] = useState(false);
  const handleLogout = () => {
    logout();
    router.replace('/(auth)');
  };

  return (
    <SafeAreaScreen appearance="operator" scroll header={<AppHeader subtitle="Hồ sơ" variant="operatorCompact" />}>
      {/* Avatar & Personal Header */}
      <View style={styles.profileHeader}>
        <View style={styles.avatarCircle}>
          <MaterialIcons name="person" size={40} color={colors.primary} />

        </View>

        <View style={styles.profileIdentity}>
          <Text style={[typography.titleLg, styles.userName]}>
            {normalizeName(user?.full_name ?? '') || 'Phi công hiện trường'}
          </Text>

          {employeeCode ? <Text style={[typography.caption, styles.userSub]}>Mã NV: {employeeCode}</Text> : null}

          <View style={styles.roleChip}>
            <Text style={styles.roleChipText}>Phi công hiện trường</Text>
          </View>
        </View>
      </View>

      {/* Settings Menu List */}
      <Text style={[typography.labelSm, styles.sectionLabel]}>Cài đặt hệ thống</Text>
      <Card style={styles.menuCard}>
        <Pressable
          style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: operatorAppearance.pressed }]}
          android_ripple={{ color: operatorAppearance.pressed }}
          onPress={() => setInfoVisible(true)}
          accessibilityRole="button"
        >
          <View style={styles.menuItemLeft}>
            <MaterialIcons name="person" size={18} color={colors.secondary} />
            <Text style={[typography.bodyMd, styles.menuItemTitle]}>Thông tin cá nhân</Text>
          </View>
          <MaterialIcons name="chevron-right" size={16} color={colors.secondary} />
        </Pressable>

        <View style={styles.menuDivider} />

        <Pressable
          style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: operatorAppearance.pressed }]}
          android_ripple={{ color: operatorAppearance.pressed }}
          onPress={() => router.push('/(auth)/force-change-password')}
          accessibilityRole="button"
        >
          <View style={styles.menuItemLeft}>
            <MaterialIcons name="lock" size={18} color={colors.secondary} />
            <Text style={[typography.bodyMd, styles.menuItemTitle]}>Đổi mật khẩu</Text>
          </View>
          <MaterialIcons name="chevron-right" size={16} color={colors.secondary} />
        </Pressable>

        <View style={styles.menuDivider} />

        <Pressable
          style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: operatorAppearance.pressed }]}
          android_ripple={{ color: operatorAppearance.pressed }}
          onPress={() => router.push('/(drone)/sync')}
          accessibilityRole="button"
        >
          <View style={styles.menuItemLeft}>
            <MaterialIcons name="sync" size={18} color={colors.secondary} />
            <View style={{ flex: 1 }}>
              <Text style={[typography.bodyMd, styles.menuItemTitle]}>Hàng đợi trên thiết bị</Text>
              <Text style={[typography.caption, styles.menuSubText]}>Xem tệp và yêu cầu đã lưu</Text>
            </View>
          </View>
          <MaterialIcons name="chevron-right" size={18} color={colors.secondary} />
        </Pressable>
      </Card>

      {/* Logout Action */}
      <View style={styles.logoutContainer}>
        <Pressable style={styles.logoutBtn} onPress={handleLogout} accessibilityRole="button">
          <MaterialIcons name="logout" size={20} color={colors.error} />
          <Text style={[typography.labelLg, styles.logoutText]}>Đăng xuất tài khoản</Text>
        </Pressable>

        <Text style={[typography.caption, styles.versionFootnote]}>
          RoadGuard • Bê tông Hoàng Hải
        </Text>
      </View>

      {/* Pilot Information Modal */}
      <Modal
        visible={infoVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setInfoVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.infoModalCard, { paddingBottom: Math.max(spacing.lg, insets.bottom), marginTop: insets.top }]}>
            <View style={styles.infoModalHeader}>
              <Text style={[typography.titleMd, styles.infoModalTitle]}>Thông tin phi công</Text>
              <Pressable
                style={styles.infoModalCloseBtn}
                onPress={() => setInfoVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Đóng"
              >
                <MaterialIcons name="close" size={20} color={colors.secondary} />
              </Pressable>
            </View>

            <ScrollView style={styles.infoModalScroll} contentContainerStyle={styles.infoModalBody}>
              <View style={styles.infoRow}>
                <Text style={[typography.caption, styles.infoLabel]}>Họ và tên</Text>
                <Text style={[typography.bodyMd, styles.infoValue]}>
                  {normalizeName(user?.full_name ?? '') || 'Phi công hiện trường'}
                </Text>
              </View>

              {employeeCode ? <View style={styles.infoRow}>
                <Text style={[typography.caption, styles.infoLabel]}>Mã nhân viên</Text>
                <Text style={[typography.bodyMd, styles.infoValue]}>{employeeCode}</Text>
              </View> : null}
              <View style={styles.infoRow}>
                <Text style={[typography.caption, styles.infoLabel]}>Vai trò</Text>
                <Text style={[typography.bodyMd, styles.infoValue]}>Phi công hiện trường</Text>
              </View>

            </ScrollView>

            <Pressable
              style={styles.infoModalFooterBtn}
              onPress={() => setInfoVisible(false)}
              accessibilityRole="button"
            >
              <Text style={[typography.labelLg, styles.infoModalFooterText]}>Đóng</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  toast: {
    backgroundColor: colors.neutral,
    padding: spacing.sm,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  toastText: {
    color: colors.surface,
    fontSize: 12,
    flex: 1,
  },
  profileHeader: {
    alignItems: 'center',
    padding: 20,
    marginBottom: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatarCircle: {
    width: 64,
    height: 64,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
    marginBottom: 12,
  },
  verifiedCheck: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 22,
    height: 22,
    borderRadius: radius.full,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },
  userName: {
    color: colors.neutral,
    fontSize: 20,
    lineHeight: 28,
    textAlign: 'center',
  },
  userSub: {
    color: colors.secondary,
    fontVariant: ['tabular-nums'],
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  profileIdentity: { alignSelf: 'stretch', minWidth: 0, alignItems: 'center' },
  roleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.shell,
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    marginTop: spacing.sm,
  },
  roleChipText: {
    color: colors.secondary,
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 18,
    fontFamily: 'Roboto',
  },
  statsCard: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: spacing.md,
    marginBottom: spacing.sm,
    ...operatorAppearance.card,
  },
  statItem: {
    alignItems: 'center',
    flex: 1,
  },
  statNumber: {
    color: colors.neutral,
  },
  statSuccess: {
    color: colors.success,
  },
  statLabel: {
    color: colors.secondary,
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: 32,
    backgroundColor: colors.border,
  },
  deviceCard: {
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  deviceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: spacing.xs,
  },
  deviceTitle: {
    color: colors.secondary,
  },
  deviceList: {
    gap: 8,
  },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surfaceAlt,
    padding: spacing.xs,
    borderRadius: radius.sm,
  },
  deviceName: {
    color: colors.neutral,
    fontSize: 13,
    flex: 1,
  },
  menuCard: {
    ...operatorAppearance.card,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 0,
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
  menuItem: {
    minHeight: 64,
    gap: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  menuItemLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  menuItemTitle: {
    flexShrink: 1,
    color: colors.neutral,
  },
  menuSubText: {
    color: colors.secondary,
    marginTop: 4,
  },
  menuDivider: {
    height: 1,
    backgroundColor: colors.divider,
    marginHorizontal: 16,
  },
  sectionLabel: {
    color: colors.neutral,
    fontSize: 16,
    lineHeight: 24,
    marginBottom: spacing.sm,
  },
  logoutContainer: {
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  logoutBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
  },
  logoutText: {
    color: colors.error,
    fontFamily: 'Roboto-Medium',
  },
  versionFootnote: {
    textAlign: 'center',
    color: colors.secondary,
    marginTop: spacing.sm,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  infoModalScroll: { flexShrink: 1 },
  infoModalCard: {
    maxHeight: '90%',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  infoModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: spacing.sm,
  },
  infoModalTitle: {
    color: colors.neutral,
    flexShrink: 1,
    fontFamily: 'Roboto-Medium',
  },
  infoModalCloseBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  infoModalBody: {
    gap: spacing.sm,
  },
  infoRow: {
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceAlt,
    paddingBottom: spacing.xs,
  },
  infoLabel: {
    color: colors.secondary,
    marginBottom: 2,
  },
  infoValue: {
    color: colors.neutral,
    fontVariant: ['tabular-nums'],
    fontFamily: 'Roboto-Medium',
  },
  infoModalFooterBtn: {
    minHeight: 48,
    backgroundColor: colors.primary,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  infoModalFooterText: {
    color: colors.onPrimary,
    fontFamily: 'Roboto-Medium',
  },
});
