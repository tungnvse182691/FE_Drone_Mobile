import React from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useAuthStore } from '../../src/store/auth';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { useCrewInbox } from './tasks';
import { crewTaskIsComplete } from '../../src/api/crewApi';
import { radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { createCrewStyles } from '../../src/components/crew/crewTheme';
import { CrewContentTransition, CrewPressable } from '../../src/components/crew/CrewMotion';


const SETTINGS_ROWS = [
  {
    icon: 'badge' as const,
    label: 'Thông tin cá nhân',
    action: 'profile' as const,
  },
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
  const { PERFORMANCE_STATS, colors, isDark, styles } = useStyles();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const inbox = useCrewInbox();
  const completed = inbox.tasks.filter(crewTaskIsComplete).length;
  const displayName = normalizeName(inbox.enabled ? user?.full_name : undefined, 'Chưa có tên tài khoản');
  const logout = useAuthStore((state) => state.logout);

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
      case 'profile':
        Alert.alert(
          'Thông tin cá nhân',
          `Họ tên: ${displayName}\nMã nhân viên: ${user?.employee_code?.trim() || 'Chưa có dữ liệu'}\nVai trò: Kỹ thuật viên sửa chữa\nĐội phụ trách: Chưa có dữ liệu\nTrạng thái hoạt động: Chưa có dữ liệu`,
        );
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
    <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Hồ sơ" />}>
      <CrewContentTransition ready>
      <View style={styles.profileHeader}>
        <View style={styles.identityRow}>
          <View style={styles.avatar} accessibilityLabel="Biểu tượng tài khoản">
            <MaterialIcons name="person" size={32} color={colors.primaryDark} />
          </View>
          <View style={styles.identityText}>
            <Text style={[typography.titleLg, styles.name]}>{displayName}</Text>
            <Text style={[typography.caption, styles.roleText]}>Kỹ thuật viên sửa chữa</Text>
          </View>
        </View>
        <View style={styles.accountDetails}>
          <Text selectable style={[typography.bodyMd, styles.email]}>{inbox.enabled ? user?.phone_or_email ?? 'Chưa có dữ liệu liên hệ' : 'Chưa đăng nhập'}</Text>
          <Text style={[typography.caption, styles.meta]}>
            Mã nhân viên: {user?.employee_code?.trim() || 'Chưa có dữ liệu'}
          </Text>
        </View>
      </View>

      <Card style={styles.statsCard}>
        <View style={styles.statsHeading}><View style={styles.statsHeadingText}><Text style={[typography.titleMd, styles.statsTitle]}>Tiến độ nhiệm vụ</Text></View><CrewPressable accessibilityRole="button" accessibilityLabel="Tải lại thống kê" disabled={!inbox.enabled || inbox.query.isFetching} onPress={() => { void inbox.query.refetch(); }} style={styles.refreshButton}>
            {inbox.query.isFetching ? <ActivityIndicator size="small" color={colors.secondary} /> : <MaterialIcons name="refresh" size={22} color={colors.secondary} />}
          </CrewPressable></View>
        {inbox.error ? <Text accessibilityLiveRegion="polite" style={[typography.bodyMd, { color: colors.secondary }]}>{inbox.error}</Text> :
          inbox.query.isPending && inbox.enabled ? <Text style={[{ color: colors.onSurface }, typography.bodyMd]}>Đang tải thống kê…</Text> :
          !inbox.tasks.length ? <Text style={[{ color: colors.onSurface }, typography.bodyMd]}>Chưa có nhiệm vụ được giao.</Text> : null}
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

      {[
        { title: 'Tài khoản & bảo mật', rows: SETTINGS_ROWS.slice(0, 2) },
        { title: 'Ứng dụng & hỗ trợ', rows: SETTINGS_ROWS.slice(2) },
      ].map(group => <View key={group.title} style={styles.settingsGroup}>
        <Text style={styles.groupTitle}>{group.title}</Text>
        <View style={styles.settingsCard}>
        {group.rows.map((row, index) => (
          <CrewPressable
            key={row.label}
            accessibilityRole="button"
            style={({ pressed }) => [styles.row, index < group.rows.length - 1 && styles.rowBorder, pressed && styles.rowPressed]}
            onPress={() => handleRow(row)}
          >
            <View style={styles.settingIcon}><MaterialIcons name={row.icon} size={22} color={colors.brandGold} /></View>
            <View style={styles.rowText}>
              <Text style={[typography.bodyMd, styles.rowLabel]}>{row.label}</Text>
              {row.subtitle ? <Text style={[typography.caption, styles.rowSubtitle]}>{row.subtitle}</Text> : null}
            </View>
            <MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
          </CrewPressable>
        ))}
        </View>
      </View>)}
        <View style={styles.appearanceRow}>
          <View style={styles.appearanceIcon}><MaterialIcons name={isDark ? "dark-mode" : "light-mode"} size={20} color={colors.accentText} /></View>
          <View style={styles.rowText}>
            <Text style={[typography.bodyMd, styles.rowLabel]}>Giao diện</Text>
            <Text style={[typography.caption, styles.rowSubtitle]}>{isDark ? "Tối" : "Sáng"} · Theo thiết bị</Text>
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
      </CrewContentTransition>
    </SafeAreaScreen>
  );
}

const useStyles = createCrewStyles(({ colors, isDark }) => {
  const PERFORMANCE_STATS = [
    {
      value: '',
      label: 'Hoàn thành',
      color: colors.brandGold,
    },
    {
      value: '',
      label: 'Chưa hoàn thành',
      color: colors.secondary,
    },
    {
      value: '',
      label: 'Đã tải',
      color: colors.neutral,
    },
  ];

  const styles = StyleSheet.create({
    settingsGroup: { marginBottom: spacing.lg, gap: spacing.sm },
    groupTitle: { ...typography.titleMd, color: colors.neutral },
    appearanceRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'center', padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.accentSubtle, marginBottom: spacing.lg },
    appearanceIcon: { paddingRight: spacing.md, borderRightWidth: 1, borderColor: colors.accentBorder },
    profileHeader: {
      padding: spacing.md,
      borderRadius: radius.lg,
      backgroundColor: colors.shell,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: spacing.lg,
    },
    identityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    identityText: { flex: 1, minWidth: 0, gap: spacing.xs },
    accountDetails: { marginTop: spacing.md, gap: spacing.sm },
    avatar: {
      width: 64,
      height: 64,
      flexShrink: 0,
      borderRadius: radius.full,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    name: {
      color: colors.neutral,
    },
    meta: {
      color: colors.secondary,
    },
    email: {
      color: colors.neutral,
    },
    roleText: {
      ...typography.bodyMd,
      color: colors.secondary,
    },
    statsCard: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      marginBottom: spacing.lg,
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
      backgroundColor: `${colors.error}1A`,
    },
    logoutText: {
      color: colors.error,
    },
  });
  return { colors, isDark, PERFORMANCE_STATS, styles };
});
