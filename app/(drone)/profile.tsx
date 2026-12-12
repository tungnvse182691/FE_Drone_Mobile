import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { GroupedObjectList, ObjectRow } from '../../src/components/ObjectRow';
import { useOperatorStyles, type OperatorPalette } from '../../src/components/drone/appearance';
import { radius, spacing } from '../../src/design-tokens';
import { useAuthStore } from '../../src/store/auth';

function normalizeName(name: string): string {
  return name.replace(/\s*\([^)]*\)/g, '').trim();
}

export default function DroneProfileScreen() {
  const { colors, typography, styles } = useOperatorStyles(createStyles);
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
          <MaterialIcons name="person-outline" size={22} color={colors.accentText} accessible={false} />

        </View>

        <View style={styles.profileIdentity}>
          <Text style={[typography.titleLg, styles.userName]}>
            {normalizeName(user?.full_name ?? '') || 'Phi công hiện trường'}
          </Text>

          <Text style={[typography.caption, styles.userSub]}>Phi công hiện trường{employeeCode ? (" · Mã NV: " + employeeCode) : ""}</Text>
        </View>
      </View>

      <GroupedObjectList>
        <ObjectRow icon="person-outline" tone="accent" title="Thông tin cá nhân" onPress={() => setInfoVisible(true)} />
        <ObjectRow icon="lock-outline" tone="neutral" title="Đổi mật khẩu" divider onPress={() => router.push("/(auth)/force-change-password")} />
        <ObjectRow icon="sync" tone="info" title="Hàng đợi trên thiết bị" description="Xem tệp và yêu cầu đã lưu" divider onPress={() => router.push("/(drone)/sync")} />
      </GroupedObjectList>

      {/* Logout Action */}
      <View style={styles.logoutContainer}>
        <Pressable style={styles.logoutBtn} onPress={handleLogout} accessibilityRole="button">
          <MaterialIcons name="logout" size={20} color={colors.error} />
          <Text style={[typography.labelLg, styles.logoutText]}>Đăng xuất tài khoản</Text>
        </Pressable>

      </View>

      {/* Pilot Information Modal */}
      <Modal
        visible={infoVisible}
        transparent
        animationType="none"
        onRequestClose={() => setInfoVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.infoModalCard, { paddingBottom: Math.max(spacing.lg, insets.bottom), marginTop: insets.top }]}>
            <View style={styles.infoModalHeader}>
              <Text accessibilityRole="header" style={[typography.titleMd, styles.infoModalTitle]}>Thông tin phi công</Text>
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

const createStyles = ({ colors, appearance: operatorAppearance }: OperatorPalette) => StyleSheet.create({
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
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    padding: 12,
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatarCircle: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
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
  },
  userSub: {
    color: colors.secondary,
    fontVariant: ['tabular-nums'],
    marginTop: spacing.xs,
  },
  profileIdentity: { flex: 1, minWidth: 0 },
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
