import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, ScrollView, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useAuthStore } from '../../src/store/auth';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { Button } from '../../src/components/Button';
import { useCrewInbox } from './tasks';
import { crewTaskIsComplete } from '../../src/api/crewApi';
import {
  getMyPhoneNumberReal,
  getMyProfileReal,
  saveMyProfileSequential,
} from '../../src/api/profileApi';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { CrewContentTransition, CrewPressable } from '../../src/components/crew/CrewMotion';

const PERFORMANCE_STATS = [
  {
    label: 'Hoàn thành',
    color: colors.brandGold,
  },
  {
    label: 'Chưa hoàn thành',
    color: colors.secondary,
  },
  {
    label: 'Đã tải',
    color: colors.neutral,
  },
];

const SETTINGS_ROWS = [
  {
    icon: 'lock-outline' as const,
    label: 'Đổi mật khẩu',
    action: 'password' as const,
  },
  {
    icon: 'sync' as const,
    label: 'Cài đặt đồng bộ',
    subtitle: 'Xem hàng đợi và trạng thái xác nhận',
    action: 'sync' as const,
    route: '/(crew)/sync',
  },
  {
    icon: 'help-outline' as const,
    label: 'Trợ giúp và hỗ trợ kỹ thuật',
    action: 'help' as const,
  },
];

/** Bỏ phần vai trò trong ngoặc, ví dụ "Nguyễn Văn Tuấn (Kỹ thuật viên)" -> "Nguyễn Văn Tuấn" */
function normalizeName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').replace(/\s*\([^)]*\)/g, '').trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

export default function CrewProfileScreen() {
  const router = useRouter();
  const dark = useColorScheme?.() === 'dark';
  const user = useAuthStore((state) => state.user);
  const inbox = useCrewInbox();
  const completed = inbox.tasks.filter(crewTaskIsComplete).length;
  const displayName = normalizeName(inbox.enabled ? user?.full_name : undefined, 'Chưa có tên tài khoản');
  const initials = inbox.enabled && user?.full_name?.trim()
    ? displayName.split(/\s+/u).slice(-2).map((word) => Array.from(word)[0]).join('').toLocaleUpperCase('vi-VN')
    : undefined;
  const logout = useAuthStore((state) => state.logout);

  const [editOpen, setEditOpen] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileEtag, setProfileEtag] = useState<string>('');
  const [initialName, setInitialName] = useState('');
  const [draftName, setDraftName] = useState('');
  const [initialPhone, setInitialPhone] = useState('');
  const [draftPhone, setDraftPhone] = useState('');
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadEditableProfile = useCallback(async () => {
    setLoadingProfile(true);
    setProfileError(null);
    setProfileMessage(null);
    try {
      const [me, phone] = await Promise.all([getMyProfileReal(), getMyPhoneNumberReal()]);
      const nameVal = (me.data?.displayName ?? user?.full_name ?? '').trim();
      const phoneVal = (phone.data?.phoneNumber ?? '').trim();
      setInitialName(nameVal);
      setDraftName(nameVal);
      setInitialPhone(phoneVal);
      setDraftPhone(phoneVal);
      setProfileEtag(me.etag ?? phone.etag ?? '');
    } catch {
      setProfileError('Không tải được thông tin hồ sơ từ máy chủ. Vui lòng thử lại.');
    } finally {
      setLoadingProfile(false);
    }
  }, [user?.full_name]);

  const handleOpenEditProfile = () => {
    setEditOpen(true);
    void loadEditableProfile();
  };

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    setProfileError(null);
    setProfileMessage(null);
    const result = await saveMyProfileSequential({
      initialEtag: profileEtag,
      currentDisplayName: initialName,
      nextDisplayName: draftName,
      currentPhoneNumber: initialPhone,
      nextPhoneNumber: draftPhone,
    });
    setSavingProfile(false);
    if (result.latestEtag) {
      setProfileEtag(result.latestEtag);
    }
    if (result.savedDisplayName) {
      setInitialName(result.displayName);
      setDraftName(result.displayName);
      useAuthStore.setState((state) =>
        state.user ? { user: { ...state.user, full_name: result.displayName } } : state,
      );
    }
    if (result.savedPhoneNumber) {
      setInitialPhone(result.phoneNumber);
      setDraftPhone(result.phoneNumber);
    }
    if (result.ok) {
      setProfileMessage('Đã cập nhật hồ sơ thành công.');
      return;
    }
    setProfileError(result.message ?? 'Chưa thể cập nhật hồ sơ. Vui lòng thử lại.');
  };

  const handleLogout = () => {
    logout();
    router.replace('/(auth)');
  };

  const confirmLogout = () => {
    Alert.alert(
      'Đăng xuất?',
      'Bạn muốn đăng xuất khỏi tài khoản hiện tại?',
      [
        { text: 'Hủy', style: 'cancel' },
        { text: 'Đăng xuất', style: 'destructive', onPress: handleLogout },
      ],
      { cancelable: true },
    );
  };

  const handleRow = (row: (typeof SETTINGS_ROWS)[number]) => {
    switch (row.action) {
      case 'sync':
        router.push(row.route);
        return;
      case 'password':
        router.push('/(auth)/force-change-password');
        return;
      case 'help':
        Alert.alert(
          'Trợ giúp và hỗ trợ kỹ thuật',
          'Chưa có thông tin liên hệ hỗ trợ được cấu hình. Vui lòng liên hệ người quản lý dự án.',
        );
        return;
    }
  };

  return (
    <SafeAreaScreen appearance="crew" scroll header={<AppHeader title="Hồ sơ" subtitle="" showProfile={false} />}>
      <CrewContentTransition ready>
      <View style={styles.profileHeader}>
        <Image
          source={dark ? require('../../assets/crew/r4-profile-dark.png') : require('../../assets/crew/r4-profile-light.png')}
          resizeMode="cover"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.cover}
        />
        <View style={styles.profileContent}>
          <View style={styles.identityControls}>
            <View style={styles.avatar} accessible={false}>
              {initials ? <Text style={styles.avatarText}>{initials}</Text> : <MaterialIcons name="person" size={34} color={colors.accentText} />}
            </View>
            <CrewPressable
              accessibilityRole="button"
              accessibilityLabel="Sửa hồ sơ"
              onPress={handleOpenEditProfile}
              style={({ pressed }) => [styles.editButton, pressed && styles.rowPressed]}
            >
              <MaterialIcons name="edit" size={17} color={colors.accentText} />
              <Text style={styles.editLabel}>Sửa hồ sơ</Text>
            </CrewPressable>
          </View>
          <Text style={styles.name}>{displayName}</Text>
          <Text style={styles.roleText}>Kỹ thuật viên sửa chữa</Text>
        </View>
      </View>

      <Card style={styles.statsCard}>
        <View style={styles.statsHeading}><View style={styles.statsHeadingText}><Text style={[typography.titleMd, styles.statsTitle]}>Tiến độ nhiệm vụ</Text></View><CrewPressable accessibilityRole="button" accessibilityLabel="Tải lại thống kê" disabled={!inbox.enabled || inbox.query.isFetching} onPress={() => { void inbox.query.refetch(); }} style={styles.refreshButton}>
            {inbox.query.isFetching ? <ActivityIndicator size="small" color={colors.secondary} /> : <MaterialIcons name="refresh" size={22} color={colors.secondary} />}
          </CrewPressable></View>
        {inbox.error ? <Text accessibilityLiveRegion="polite" style={[typography.bodyMd, { color: colors.secondary }]}>{inbox.error}</Text> :
          inbox.query.isPending && inbox.enabled ? <Text style={typography.bodyMd}>Đang tải thống kê…</Text> :
          !inbox.tasks.length ? <Text style={typography.bodyMd}>Chưa có nhiệm vụ được giao.</Text> : null}
        <View style={styles.statsRow}>
          {PERFORMANCE_STATS.map((stat, idx) => (
            <React.Fragment key={stat.label}>
              <View style={[styles.statCol, idx === 0 && styles.completedStat]}>
                <Text style={[typography.titleLg, styles.statNumber, { color: stat.color }]}>
                  {inbox.error || inbox.query.isPending ? '—' : String(idx === 0 ? completed : idx === 1 ? inbox.tasks.length - completed : inbox.tasks.length)}
                </Text>
                <Text style={[typography.labelSm, styles.statLabel]}>{stat.label}</Text>
              </View>
            </React.Fragment>
          ))}
        </View>
        <Text style={[typography.caption, styles.statsCaption]}>
          {inbox.query.hasNextPage && !inbox.error
            ? 'Chỉ tính nhiệm vụ đã tải. Còn dữ liệu chưa tải.'
            : 'Chỉ tính nhiệm vụ đã tải, không phải toàn bộ lịch sử.'}
        </Text>
      </Card>

      <View style={styles.settingsGroup}>
        <Text style={styles.groupTitle}>Thông tin cá nhân</Text>
        <View style={styles.settingsCard}>
          <View style={[styles.row, styles.rowBorder]}>
            <View style={styles.settingIcon}><MaterialIcons name="person-outline" size={20} color={colors.accentText} /></View>
            <View style={styles.rowText}>
              <Text style={[typography.caption, styles.rowSubtitle]}>Tài khoản đăng nhập</Text>
              <Text selectable style={[typography.labelLg, styles.rowLabel]}>
                {inbox.enabled ? user?.phone_or_email ?? 'Chưa có dữ liệu liên hệ' : 'Chưa đăng nhập'}
              </Text>
            </View>
          </View>
          <View style={styles.row}>
            <View style={styles.settingIcon}><MaterialIcons name="badge" size={20} color={colors.accentText} /></View>
            <View style={styles.rowText}>
              <Text style={[typography.caption, styles.rowSubtitle]}>Mã nhân viên</Text>
              <Text selectable style={[typography.labelLg, styles.rowLabel]}>{user?.employee_code?.trim() || 'Chưa có dữ liệu'}</Text>
            </View>
          </View>
        </View>
      </View>
      <View style={styles.settingsGroup}>
        <Text style={styles.groupTitle}>Tùy chọn</Text>
        <View style={styles.settingsCard}>
          {SETTINGS_ROWS.map((row, index) => (
            <CrewPressable
              key={row.label}
              accessibilityRole="button"
              style={({ pressed }) => [styles.row, index < SETTINGS_ROWS.length - 1 && styles.rowBorder, pressed && styles.rowPressed]}
              onPress={() => handleRow(row)}
            >
              <View style={styles.settingIcon}><MaterialIcons name={row.icon} size={20} color={colors.accentText} /></View>
              <View style={styles.rowText}>
                <Text style={[typography.labelLg, styles.rowLabel]}>{row.label}</Text>
                {row.subtitle ? <Text style={[typography.caption, styles.rowSubtitle]}>{row.subtitle}</Text> : null}
              </View>
              <MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
            </CrewPressable>
          ))}
        </View>
      </View>

      <CrewPressable
        accessibilityRole="button"
        style={({ pressed }) => [styles.logoutBtn, pressed && styles.logoutPressed]}
        onPress={confirmLogout}
      >
        <MaterialIcons name="logout" size={18} color={colors.error} />
        <Text style={[typography.labelLg, styles.logoutText]}>Đăng xuất</Text>
      </CrewPressable>

      <Text style={[typography.caption, styles.footer]}>
        RoadGuard • Bê tông Hoàng Hải
      </Text>
      </CrewContentTransition>

      <Modal
        visible={editOpen}
        animationType="slide"
        transparent
        onRequestClose={() => { if (!savingProfile) setEditOpen(false); }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={[typography.titleMd, styles.modalTitle]}>Sửa hồ sơ</Text>
              <CrewPressable
                accessibilityRole="button"
                accessibilityLabel="Đóng sửa hồ sơ"
                disabled={savingProfile}
                onPress={() => setEditOpen(false)}
                style={styles.modalCloseBtn}
              >
                <MaterialIcons name="close" size={22} color={colors.secondary} />
              </CrewPressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.modalBody}>
              {loadingProfile ? (
                <View style={styles.modalLoading}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={[typography.bodyMd, styles.meta]}>Đang tải hồ sơ…</Text>
                </View>
              ) : (
                <>
                  <View style={styles.fieldGroup}>
                    <Text style={[typography.labelSm, styles.fieldLabel]}>Tên hiển thị</Text>
                    <TextInput
                      accessibilityLabel="Tên hiển thị"
                      value={draftName}
                      onChangeText={setDraftName}
                      editable={!savingProfile}
                      placeholder="Nhập tên hiển thị"
                      placeholderTextColor={colors.secondary}
                      style={styles.input}
                    />
                  </View>
                  <View style={styles.fieldGroup}>
                    <Text style={[typography.labelSm, styles.fieldLabel]}>Số điện thoại</Text>
                    <TextInput
                      accessibilityLabel="Số điện thoại"
                      value={draftPhone}
                      onChangeText={setDraftPhone}
                      editable={!savingProfile}
                      keyboardType="phone-pad"
                      placeholder="Ví dụ: +84901234567"
                      placeholderTextColor={colors.secondary}
                      style={styles.input}
                    />
                  </View>
                  <Text style={[typography.caption, styles.meta]}>
                    Vai trò: Kỹ thuật viên sửa chữa
                  </Text>
                  {profileError ? (
                    <Text accessibilityLiveRegion="polite" style={[typography.bodyMd, styles.errorText]}>
                      {profileError}
                    </Text>
                  ) : null}
                  {profileMessage ? (
                    <Text accessibilityLiveRegion="polite" style={[typography.bodyMd, styles.successText]}>
                      {profileMessage}
                    </Text>
                  ) : null}
                  <View style={styles.modalActions}>
                    <Button
                      appearance="warm"
                      variant="secondary"
                      title="Tải lại"
                      disabled={loadingProfile || savingProfile}
                      onPress={() => { void loadEditableProfile(); }}
                      style={styles.modalActionBtn}
                    />
                    <Button
                      appearance="warm"
                      variant="primary"
                      title="Lưu thay đổi"
                      loading={savingProfile}
                      disabled={loadingProfile || savingProfile}
                      onPress={() => { void handleSaveProfile(); }}
                      style={styles.modalActionBtn}
                    />
                  </View>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  settingsGroup: { marginBottom: spacing.md, gap: spacing.sm },
  groupTitle: { ...typography.titleMd, color: colors.neutral },
  profileHeader: {
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    marginBottom: spacing.md,
  },
  cover: { width: '100%', height: 106 },
  profileContent: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  identityControls: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.sm },
  avatar: {
    width: 80,
    height: 80,
    marginTop: -34,
    flexShrink: 0,
    borderRadius: radius.full,
    borderWidth: 4,
    borderColor: colors.surface,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { ...typography.titleLg, color: colors.accentText },
  editButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexShrink: 1,
    gap: spacing.xs, minHeight: 48, paddingHorizontal: spacing.sm,
    borderRadius: radius.full, borderWidth: 1, borderColor: colors.accentBorder,
    backgroundColor: colors.accentSubtle,
  },
  editLabel: { ...typography.labelLg, color: colors.accentText, flexShrink: 1 },
  name: { ...typography.headlineLg, color: colors.neutral },
  meta: { color: colors.secondary },
  roleText: { ...typography.bodyMd, color: colors.secondary },
  statsCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: spacing.md,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  statsHeading: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm, gap: spacing.sm },
  statsHeadingText: { flex: 1, gap: 2 },
  statsTitle: { color: colors.neutral },
  statsCaption: { color: colors.secondary, marginTop: spacing.sm },
  refreshButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full },
  statCol: {
    flex: 1,
    minWidth: 72,
    alignItems: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceWarm,
  },
  completedStat: { backgroundColor: colors.accentSubtle },
  statLabel: {
    color: colors.secondary,
    marginTop: spacing.xs,
    textAlign: 'center',
    ...typography.caption,
  },
  statNumber: { fontSize: 32, lineHeight: 40, color: colors.secondary, fontVariant: ['tabular-nums'] },
  settingsCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
  settingIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentSubtle, borderRadius: radius.lg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    minHeight: 64,
    borderRadius: radius.md,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  rowPressed: {
    backgroundColor: colors.surfaceAlt,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowLabel: {
    color: colors.neutral,
  },
  rowSubtitle: {
    color: colors.secondary,
    marginTop: 2,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.error,
  },
  logoutPressed: {
    backgroundColor: colors.accentSubtle,
  },
  logoutText: {
    color: colors.error,
  },
  footer: {
    color: colors.secondary,
    textAlign: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  modalTitle: {
    color: colors.neutral,
  },
  modalCloseBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
  },
  modalBody: {
    gap: spacing.md,
    paddingBottom: spacing.md,
  },
  modalLoading: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  fieldGroup: {
    gap: spacing.xs,
  },
  fieldLabel: {
    color: colors.neutral,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    color: colors.neutral,
    backgroundColor: colors.surfaceWarm,
    ...typography.bodyMd,
  },
  errorText: {
    color: colors.error,
  },
  successText: {
    color: colors.success,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  modalActionBtn: {
    flex: 1,
  },
});
