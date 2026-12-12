import { getReporterAppearance } from '../../src/components/reporter/appearance';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import React, { useCallback, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { Card } from '../../src/components/Card';
import { Button } from '../../src/components/reporter/Button';
import { Toast } from '../../src/components/Toast';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { roadGuardThemes, type RoadGuardTheme, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { useRoadGuardTheme } from '../../src/hooks/useRoadGuardTheme';
import { useAuthStore } from '../../src/store/auth';
import { useReporterStore } from '../../src/store/reporter';
import { startNewReporterForm } from '../../src/store/uploads';
import { reporterReportsOptions, reportItemsFromPages, canShowReportPages } from '../../src/api/reporterApi';
import { fetchProfile, passwordSessionIdentity } from '../../src/api/authApi';
import { isReporterSession } from '../../src/api/uploads';
import { useReporterLogout } from '../../src/components/reporter/logoutTransition';
import { REPORTER_ACCOUNT, REPORTER_REPORT, REPORTER_TRACK } from '../../src/constants/routes';


function normalizeName(fullName?: string | null): string {
  if (!fullName) return 'Người dân';
  return fullName.trim() || 'Người dân';
}

export default function ReporterProfileScreen() {
  const theme = useRoadGuardTheme();
  const { colors, header, isDark } = theme;
  const styles = isDark ? darkStyles : lightStyles;
  const reporterAppearance = getReporterAppearance(theme);
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const clearSession = useReporterStore((state) => state.clearSession);
  const leaving = useReporterLogout(state => state.leaving);

  const token = useAuthStore(state => state.token);
  const status = useAuthStore(state => state.status);
  const scope = passwordSessionIdentity(token);
  const enabled = isReporterSession({ user, token, status }) && !!scope;
  const [toast] = useState<string | null>(null);
  const reportQuery = useInfiniteQuery({ ...reporterReportsOptions(scope ?? 'guest'), enabled });
  const profileQuery = useQuery({
    queryKey: ['reporter-profile', scope], enabled, retry: false, gcTime: 0,
    queryFn: async ({ signal }) => {
      const profile = await fetchProfile(signal);
      if (profile.userId !== user?.id || profile.roleCode !== 'REPORTER') throw new Error('profile_identity_mismatch');
      return profile;
    },
  });
  const { refetch: refreshReports } = reportQuery;
  const { refetch: refreshProfile } = profileQuery;
  useFocusEffect(useCallback(() => {
    if (enabled) { void refreshReports(); void refreshProfile(); }
  }, [enabled, refreshReports, refreshProfile]));
  const reports = enabled ? reportItemsFromPages(reportQuery.data?.pages) : [];
  const profile = enabled && !profileQuery.isError ? profileQuery.data : undefined;
  const activeEmail = profile?.email;
  // GET /profile has no emailVerified/OTP claim. Do not invent one from an email.
  const isActive = profile?.status === 'ACTIVE';
  const countAvailable = enabled && !!reportQuery.data && canShowReportPages(reportQuery);
  const totalReports = reports.length;
  const totalEvidence = reports.reduce((sum, r) => sum + r.evidence.length, 0);
  const totalSupplements = reports.reduce((sum, r) => sum + r.supplements.length, 0);

  const handleLogout = () => {
    Alert.alert(
      'Đăng xuất',
      'Bạn có chắc chắn muốn đăng xuất khỏi ứng dụng phản ánh?',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Đăng xuất',
          style: 'destructive',
          onPress: () => {
            if (useReporterLogout.getState().leaving) return;
            useReporterLogout.getState().setLeaving(true);
            logout();
            clearSession();
            router.replace('/(auth)');
          },
        },
      ],
    );
  };

  const displayName = profile ? normalizeName(profile.displayName) : 'Chưa tải hồ sơ';
  const refreshing = enabled && (profileQuery.isFetching || (reportQuery.isFetching && !reportQuery.isFetchingNextPage));

  if (leaving) return null;

  return (
    <SafeAreaScreen appearance="reporter" scroll header={<ReporterHeader title="Hồ sơ cá nhân" onBack={() => router.canGoBack() ? router.back() : router.replace(REPORTER_ACCOUNT)}
      rightAction={<Pressable testID="refresh-profile" accessibilityRole="button" accessibilityLabel="Làm mới hồ sơ"
        accessibilityState={{ disabled: !enabled || refreshing, busy: refreshing }} disabled={!enabled || refreshing}
        onPress={() => { void refreshProfile(); void refreshReports(); }}
        style={{ width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', opacity: !enabled ? 0.4 : 1 }}>
        {refreshing ? <ActivityIndicator size="small" color={header.text} /> : <MaterialIcons name="refresh" size={24} color={header.text} />}
      </Pressable>} />}>
      <View style={styles.profileHeader}>
        <View style={styles.identityRow}>
          <View style={styles.avatar}>
            <MaterialIcons name="person" size={32} color={colors.secondary} />
          </View>
          <View style={styles.identityText}>
            <Text style={[typography.titleMd, styles.name]}>{displayName}</Text>
            <Text style={[typography.bodyMd, styles.email]}>
              {activeEmail || 'Chưa có dữ liệu hồ sơ'}
            </Text>
          </View>
        </View>

        <View style={styles.statusPill}>
          <View style={[styles.statusDot, isActive ? styles.statusDotGreen : styles.statusDotYellow]} />
          <Text style={[typography.caption, isActive ? styles.statusTextGreen : styles.statusTextYellow]}>
            {profile ? (profile.status === 'ACTIVE' ? 'Tài khoản đang hoạt động' : 'Tài khoản chưa ở trạng thái hoạt động') : 'Chưa xác nhận trạng thái tài khoản'}
          </Text>
        </View>
      </View>

      {!enabled ? <Text style={[typography.bodyMd, styles.email]}>Vui lòng đăng nhập để xem hồ sơ.</Text> : null}
      {enabled && (profileQuery.isError || reportQuery.isError) ? <Text style={{ color: colors.error }}>{reportQuery.isFetchNextPageError && canShowReportPages(reportQuery) && !profileQuery.isError ? 'Không tải thêm được. Thống kê hiện chỉ gồm các phản ánh đã tải.' : 'Không tải được dữ liệu. Vui lòng làm mới để thử lại.'}</Text> : null}
      {enabled && (profileQuery.isPending || reportQuery.isPending) ? <Text style={[typography.bodyMd, styles.email]}>Đang tải hồ sơ…</Text> : null}
      <Text style={[typography.caption, styles.statsCaption]}>Trong các phản ánh đã tải</Text>
      <Card style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={[typography.headlineLg, styles.statValue]}>{countAvailable ? totalReports : '—'}</Text>
          <Text style={[typography.caption, styles.statLabel]}>Phản ánh đã tải</Text>
        </View>
        <View style={[styles.statCard, styles.statDivider]}>
          <Text style={[typography.headlineLg, styles.statValuePrimary]}>{countAvailable ? totalEvidence : '—'}</Text>
          <Text style={[typography.caption, styles.statLabel]}>Ảnh hiện trường</Text>
        </View>
        <View style={[styles.statCard, styles.statDivider]}>
          <Text style={[typography.headlineLg, styles.statValueSuccess]}>{countAvailable ? totalSupplements : '—'}</Text>
          <Text style={[typography.caption, styles.statLabel]}>Bổ sung</Text>
        </View>
      </Card>

      {enabled && reportQuery.hasNextPage ? <Button variant="secondary" title="Tải thêm phản ánh" loading={reportQuery.isFetchingNextPage} disabled={reportQuery.isFetching} onPress={() => void reportQuery.fetchNextPage()} /> : null}
      <Text style={[typography.titleMd, styles.sectionTitle]}>Thao tác nhanh</Text>

      <Card style={styles.menuCard}>
        <AnimatedPressable
          style={styles.menuItem}
          android_ripple={{ color: reporterAppearance.pressed, foreground: true }}
          onPress={() => { startNewReporterForm(); router.push(REPORTER_REPORT); }}
          accessibilityRole="button"
        >
          <View style={styles.menuIconWrap}>
            <MaterialIcons name="add-circle-outline" size={22} color={colors.accentText} />
          </View>
          <View style={styles.menuTextWrap}>
            <Text style={[typography.bodyMd, styles.menuLabel]}>Gửi phản ánh khuyết tật mới</Text>
            <Text style={[typography.caption, styles.menuSub]}>Chụp ảnh và ghi nhận vị trí hư hại</Text>
          </View>
          <MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
        </AnimatedPressable>

        <View style={styles.divider} />

        <AnimatedPressable
          style={styles.menuItem}
          android_ripple={{ color: reporterAppearance.pressed, foreground: true }}
          onPress={() => router.push(REPORTER_TRACK)}
          accessibilityRole="button"
        >
          <View style={styles.menuIconWrap}>
            <MaterialIcons name="description" size={22} color={colors.primaryDark} />
          </View>
          <View style={styles.menuTextWrap}>
            <Text style={[typography.bodyMd, styles.menuLabel]}>Phản ánh của tôi</Text>
            <Text style={[typography.caption, styles.menuSub]}>Xem cập nhật đã công bố</Text>
          </View>
          <MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
        </AnimatedPressable>
      </Card>

      <Text style={[typography.titleMd, styles.sectionTitle]}>Quyền riêng tư</Text>
      <Card style={styles.menuCard}>
        <AnimatedPressable
          style={styles.menuItem}
          android_ripple={{ color: reporterAppearance.pressed, foreground: true }}
          onPress={() =>
            Alert.alert(
              'Chính sách quyền riêng tư',
              'Bản nháp, lệnh đang gửi và ảnh liên quan được lưu trên thiết bị để bạn tiếp tục theo đúng tài khoản và môi trường. Chỉ gửi nội dung bạn có quyền chia sẻ; không đưa thông tin riêng tư không cần thiết vào ảnh hoặc mô tả.',
            )
          }
          accessibilityRole="button"
        >
          <View style={styles.menuIconWrap}>
            <MaterialIcons name="security" size={22} color={colors.secondary} />
          </View>
          <View style={styles.menuTextWrap}>
            <Text style={[typography.bodyMd, styles.menuLabel]}>Chính sách bảo mật & Quyền riêng tư</Text>
            <Text style={[typography.caption, styles.menuSub]}>Lưu ý khi gửi ảnh và thông tin cá nhân</Text>
          </View>
          <MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
        </AnimatedPressable>
      </Card>

      <View style={styles.logoutWrapper}>
        <Button
          variant="secondary"
          title="Đăng xuất tài khoản"
          style={styles.logoutButton}
          onPress={handleLogout}
          icon={<MaterialIcons name="logout" size={18} color={colors.error} />}
        />
      </View>

      {toast && <Toast message={toast} type="info" />}
    </SafeAreaScreen>
  );
}

function createStyles(theme: RoadGuardTheme) {
  const { colors } = theme;
  const reporterAppearance = getReporterAppearance(theme);
  const reporterCard = reporterAppearance.card;
  return StyleSheet.create({
    profileHeader: {
      ...reporterCard,
      padding: spacing.md,
      gap: spacing.md,
      marginBottom: spacing.md,
      backgroundColor: colors.surfaceWarm,
      borderWidth: 1,
      borderColor: colors.border,
    },
    identityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    identityText: { flex: 1, minWidth: 0 },
    avatar: {
      width: 48,
      height: 48,
      borderRadius: radius.full,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    name: {
      color: colors.neutral,
      ...typography.titleLg,
      marginBottom: 2,
    },
    email: {
      color: colors.secondary,
      marginBottom: spacing.xs,
    },
    statusPill: {
      alignSelf: 'flex-start',
      maxWidth: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: 4,
      borderRadius: radius.full,
      backgroundColor: colors.surfaceAlt,
      marginTop: 4,
    },
    statusDot: {
      flexShrink: 0,
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    statusDotGreen: {
      backgroundColor: colors.success,
    },
    statusDotYellow: {
      backgroundColor: colors.warning,
    },
    statusTextGreen: {
      flexShrink: 1,
      color: colors.success,
      fontFamily: 'Roboto-Medium',
    },
    statusTextYellow: {
      flexShrink: 1,
      color: colors.warning,
      fontFamily: 'Roboto-Medium',
    },
    statsRow: {
      ...reporterCard,
      padding: spacing.sm,
      gap: spacing.sm,
      overflow: 'hidden',
      flexDirection: 'row',
      flexWrap: 'wrap',
      marginBottom: spacing.lg,
    },
    statCard: {
      flex: 1,
      minWidth: 80,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: spacing.xs,
      alignItems: 'center',
      paddingVertical: spacing.sm,
    },
    statsCaption: { color: colors.secondary, marginBottom: spacing.sm },
    statDivider: { backgroundColor: colors.surfaceAlt },
    statValue: {
      color: colors.neutral,
      fontFamily: 'Roboto-Medium',
    },
    statValuePrimary: {
      color: colors.brandGold,
      fontFamily: 'Roboto-Medium',
    },
    statValueSuccess: {
      color: colors.neutral,
      fontFamily: 'Roboto-Medium',
    },
    statLabel: {
      textAlign: 'center',
      color: colors.secondary,
      marginTop: 2,
    },
    sectionTitle: {
      ...typography.titleLg,
      color: colors.neutral,
      marginBottom: spacing.sm,
    },
    menuCard: {
      padding: 0,
      marginBottom: spacing.md,
      overflow: 'hidden',
      ...reporterCard,
    },
    menuItem: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      paddingVertical: 10,
      minHeight: 68,
      gap: 12,
    },
    menuIconWrap: {
      width: 40,
      height: 40,
      borderRadius: radius.full,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    menuTextWrap: {
      flex: 1,
    },
    menuLabel: {
      ...typography.bodyLg,
      color: colors.neutral,
      fontFamily: 'Roboto-Medium',
    },
    menuSub: {
      color: colors.secondary,
      marginTop: 2,
    },
    divider: {
      height: 1,
      backgroundColor: colors.border,
      marginLeft: 56,
    },
    logoutButton: { backgroundColor: `${colors.error}0D`, borderWidth: 0 },
    logoutWrapper: {
      marginTop: spacing.sm,
      marginBottom: spacing.xl,
    },
  });
}

const lightStyles = createStyles(roadGuardThemes.light);
const darkStyles = createStyles(roadGuardThemes.dark);
