import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { useAuthStore } from '../../src/store/auth';
import {
  getMyPhoneNumberReal,
  getMyProfileReal,
  saveMyProfileSequential,
} from '../../src/api/profileApi';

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
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileEtag, setProfileEtag] = useState<string | null>(null);
  const [currentDisplayName, setCurrentDisplayName] = useState(normalizeName(user?.full_name ?? ''));
  const [draftDisplayName, setDraftDisplayName] = useState(normalizeName(user?.full_name ?? ''));
  const [currentPhoneNumber, setCurrentPhoneNumber] = useState('');
  const [draftPhoneNumber, setDraftPhoneNumber] = useState('');
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [pendingKeys, setPendingKeys] = useState<{ displayNameKey: string; phoneNumberKey: string } | undefined>(
    undefined,
  );

  const loadRemoteProfile = useCallback(async () => {
    setProfileLoading(true);
    setProfileError(null);
    setProfileMessage(null);
    try {
      const [profileRes, phoneRes] = await Promise.all([getMyProfileReal(), getMyPhoneNumberReal()]);
      const name = profileRes.data?.displayName?.trim() || normalizeName(user?.full_name ?? '');
      const phone = phoneRes.data?.phoneNumber?.trim() || '';
      setCurrentDisplayName(name);
      setDraftDisplayName(name);
      setCurrentPhoneNumber(phone);
      setDraftPhoneNumber(phone);
      setProfileEtag(profileRes.etag ?? phoneRes.etag ?? null);
      setPendingKeys(undefined);
    } catch {
      setProfileError('Chưa tải được thông tin hồ sơ từ máy chủ. Bạn có thể thử tải lại.');
    } finally {
      setProfileLoading(false);
    }
  }, [user?.full_name]);

  const handleOpenInfo = () => {
    setInfoVisible(true);
    void loadRemoteProfile();
  };

  const handleSaveProfile = async () => {
    if (profileSaving) return;
    setProfileSaving(true);
    setProfileError(null);
    setProfileMessage(null);
    try {
      const result = await saveMyProfileSequential({
        initialEtag: profileEtag ?? '',
        currentDisplayName,
        nextDisplayName: draftDisplayName,
        currentPhoneNumber,
        nextPhoneNumber: draftPhoneNumber,
        displayNameKey: pendingKeys?.displayNameKey,
        phoneNumberKey: pendingKeys?.phoneNumberKey,
      });
      setCurrentDisplayName(result.displayName);
      setDraftDisplayName(result.displayName);
      setCurrentPhoneNumber(result.phoneNumber);
      setDraftPhoneNumber(result.phoneNumber);
      if (result.latestEtag) setProfileEtag(result.latestEtag);

      if (result.ok) {
        setPendingKeys(undefined);
        setProfileMessage(
          result.savedDisplayName || result.savedPhoneNumber
            ? 'Đã cập nhật hồ sơ thành công.'
            : 'Không có thay đổi cần lưu.',
        );
      } else {
        if (result.uncertainStep && result.idempotencyKeys) {
          setPendingKeys(result.idempotencyKeys);
        } else {
          setPendingKeys(undefined);
        }
        setProfileError(result.message ?? 'Không thể cập nhật hồ sơ lúc này.');
      }
    } finally {
      setProfileSaving(false);
    }
  };

  const handleLogout = () => {
    logout();
    router.replace('/(auth)');
  };

  const shownName = currentDisplayName || normalizeName(user?.full_name ?? '') || 'Phi công hiện trường';

  return (
    <SafeAreaScreen appearance="operator" scroll header={<AppHeader subtitle="Hồ sơ" variant="operatorCompact" />}>
      {/* Avatar & Personal Header */}
      <View style={styles.profileHeader}>
        <View style={styles.avatarCircle}>
          <MaterialIcons name="person" size={40} color={colors.primary} />
        </View>

        <View style={styles.profileIdentity}>
          <Text style={[typography.titleLg, styles.userName]}>{shownName}</Text>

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
          onPress={handleOpenInfo}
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

        <Text style={[typography.caption, styles.versionFootnote]}>RoadGuard • Bê tông Hoàng Hải</Text>
      </View>

      {/* Pilot Profile Edit Modal (shared profileApi, UUID hidden) */}
      <Modal
        visible={infoVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setInfoVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.infoModalCard, { paddingBottom: Math.max(spacing.lg, insets.bottom), marginTop: insets.top }]}>
            <View style={styles.infoModalHeader}>
              <Text style={[typography.titleMd, styles.infoModalTitle]}>Sửa hồ sơ phi công</Text>
              <Pressable
                style={styles.infoModalCloseBtn}
                onPress={() => setInfoVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Đóng"
              >
                <MaterialIcons name="close" size={20} color={colors.secondary} />
              </Pressable>
            </View>

            <ScrollView style={styles.infoModalScroll} contentContainerStyle={styles.infoModalBody} keyboardShouldPersistTaps="handled">
              {profileLoading ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[typography.caption, styles.infoLabel]}>Đang tải hồ sơ…</Text>
                </View>
              ) : null}

              <View style={styles.infoRow}>
                <Text style={[typography.caption, styles.infoLabel]}>Họ và tên</Text>
                <TextInput
                  style={styles.profileInput}
                  accessibilityLabel="Họ và tên"
                  value={draftDisplayName}
                  editable={!profileSaving && !profileLoading}
                  onChangeText={(value) => {
                    setDraftDisplayName(value);
                    setProfileError(null);
                    setProfileMessage(null);
                  }}
                  placeholder="Nhập họ và tên"
                  placeholderTextColor={colors.secondary}
                />
              </View>

              <View style={styles.infoRow}>
                <Text style={[typography.caption, styles.infoLabel]}>Số điện thoại</Text>
                <TextInput
                  style={styles.profileInput}
                  accessibilityLabel="Số điện thoại"
                  keyboardType="phone-pad"
                  value={draftPhoneNumber}
                  editable={!profileSaving && !profileLoading}
                  onChangeText={(value) => {
                    setDraftPhoneNumber(value);
                    setProfileError(null);
                    setProfileMessage(null);
                  }}
                  placeholder="Nhập số điện thoại"
                  placeholderTextColor={colors.secondary}
                />
              </View>

              {employeeCode ? (
                <View style={styles.infoRow}>
                  <Text style={[typography.caption, styles.infoLabel]}>Mã nhân viên</Text>
                  <Text style={[typography.bodyMd, styles.infoValue]}>{employeeCode}</Text>
                </View>
              ) : null}

              <View style={styles.infoRow}>
                <Text style={[typography.caption, styles.infoLabel]}>Vai trò</Text>
                <Text style={[typography.bodyMd, styles.infoValue]}>Phi công hiện trường</Text>
              </View>

              {profileError ? (
                <Text accessibilityRole="alert" style={[typography.caption, styles.errorText]}>
                  {profileError}
                </Text>
              ) : null}
              {profileMessage ? (
                <Text accessibilityLiveRegion="polite" style={[typography.caption, styles.successText]}>
                  {profileMessage}
                </Text>
              ) : null}
            </ScrollView>

            <View style={styles.modalActions}>
              <Pressable
                style={[styles.infoModalSecondaryBtn, (profileLoading || profileSaving) && styles.disabledBtn]}
                disabled={profileLoading || profileSaving}
                onPress={() => void loadRemoteProfile()}
                accessibilityRole="button"
                accessibilityLabel="Tải lại hồ sơ"
              >
                <Text style={[typography.labelLg, styles.infoModalSecondaryText]}>Tải lại</Text>
              </Pressable>
              <Pressable
                style={[styles.infoModalFooterBtn, (profileLoading || profileSaving) && styles.disabledBtn]}
                disabled={profileLoading || profileSaving}
                onPress={() => void handleSaveProfile()}
                accessibilityRole="button"
                accessibilityLabel="Lưu hồ sơ"
              >
                <Text style={[typography.labelLg, styles.infoModalFooterText]}>
                  {profileSaving ? 'Đang lưu…' : 'Lưu thay đổi'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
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
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  infoRow: {
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceAlt,
    paddingBottom: spacing.xs,
    gap: 4,
  },
  infoLabel: {
    color: colors.secondary,
  },
  infoValue: {
    color: colors.neutral,
    fontVariant: ['tabular-nums'],
    fontFamily: 'Roboto-Medium',
  },
  profileInput: {
    ...typography.bodyMd,
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    backgroundColor: colors.surface,
    color: colors.neutral,
  },
  errorText: {
    color: colors.error,
    lineHeight: 19,
  },
  successText: {
    color: colors.success,
    lineHeight: 19,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  infoModalSecondaryBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoModalSecondaryText: {
    color: colors.neutral,
    fontFamily: 'Roboto-Medium',
  },
  infoModalFooterBtn: {
    flex: 2,
    minHeight: 48,
    backgroundColor: colors.primary,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoModalFooterText: {
    color: colors.onPrimary,
    fontFamily: 'Roboto-Medium',
  },
  disabledBtn: {
    opacity: 0.6,
  },
});
