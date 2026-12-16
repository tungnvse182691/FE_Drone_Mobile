import { reporterAppearance, reporterCard } from '../../src/components/reporter/appearance';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import React, { useCallback, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { Card } from '../../src/components/Card';
import { Button } from '../../src/components/reporter/Button';
import { InputField } from '../../src/components/InputField';
import { Toast } from '../../src/components/Toast';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { useAuthStore } from '../../src/store/auth';
import { useReporterStore } from '../../src/store/reporter';
import { startNewReporterForm } from '../../src/store/uploads';
import { reporterReportsOptions, reportItemsFromPages, canShowReportPages } from '../../src/api/reporterApi';
import { fetchProfile, passwordSessionIdentity } from '../../src/api/authApi';
import {
  getMyPhoneNumberReal,
  getMyProfileReal,
  saveMyProfileSequential,
} from '../../src/api/profileApi';
import { isReporterSession } from '../../src/api/uploads';
import { useReporterLogout } from '../../src/components/reporter/logoutTransition';
import { REPORTER_ACCOUNT, REPORTER_REPORT, REPORTER_TRACK } from '../../src/constants/routes';


function normalizeName(fullName?: string | null): string {
  if (!fullName) return 'Người dân';
  return fullName.trim() || 'Người dân';
}

export default function ReporterProfileScreen() {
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
  const [editOpen, setEditOpen] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editEtag, setEditEtag] = useState<string | null>(null);
  const [currentDisplayName, setCurrentDisplayName] = useState('');
  const [nextDisplayName, setNextDisplayName] = useState('');
  const [currentPhoneNumber, setCurrentPhoneNumber] = useState('');
  const [nextPhoneNumber, setNextPhoneNumber] = useState('');
  const [editFeedback, setEditFeedback] = useState<{ type: 'error' | 'success' | 'info'; message: string } | null>(null);

  const openEditProfile = async () => {
    if (editOpen) {
      setEditOpen(false);
      setEditFeedback(null);
      return;
    }
    setEditOpen(true);
    setEditLoading(true);
    setEditFeedback(null);
    try {
      const [me, phone] = await Promise.all([
        getMyProfileReal(),
        getMyPhoneNumberReal().catch(() => ({ data: { phoneNumber: null, phoneNumberConfirmed: false }, etag: null })),
      ]);
      const nameVal = me.data.displayName ?? '';
      const phoneVal = phone.data.phoneNumber ?? '';
      setCurrentDisplayName(nameVal);
      setNextDisplayName(nameVal);
      setCurrentPhoneNumber(phoneVal);
      setNextPhoneNumber(phoneVal);
      setEditEtag(me.etag ?? phone.etag ?? null);
    } catch {
      setEditFeedback({ type: 'error', message: 'Chưa tải được thông tin để chỉnh sửa. Vui lòng thử lại.' });
    } finally {
      setEditLoading(false);
    }
  };

  const handleSaveProfile = async () => {
    if (editSaving) return;
    if (!editEtag) {
      setEditFeedback({ type: 'error', message: 'Thiếu mã phiên bản hồ sơ. Vui lòng tải lại trước khi lưu.' });
      return;
    }
    setEditSaving(true);
    setEditFeedback(null);
    try {
      const result = await saveMyProfileSequential({
        initialEtag: editEtag,
        currentDisplayName,
        nextDisplayName,
        currentPhoneNumber,
        nextPhoneNumber,
      });
      if (result.latestEtag) setEditEtag(result.latestEtag);
      setCurrentDisplayName(result.displayName);
      setNextDisplayName(result.displayName);
      setCurrentPhoneNumber(result.phoneNumber);
      setNextPhoneNumber(result.phoneNumber);
      if (result.ok) {
        setEditFeedback({ type: 'success', message: 'Đã cập nhật hồ sơ thành công.' });
        void refreshProfile();
      } else {
        setEditFeedback({
          type: result.partial ? 'info' : 'error',
          message: result.message ?? 'Chưa thể cập nhật hồ sơ. Vui lòng thử lại.',
        });
      }
    } finally {
      setEditSaving(false);
    }
  };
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
    <SafeAreaScreen appearance="reporter" scroll contentContainerStyle={{ paddingTop: 0 }} header={<ReporterHeader title="Hồ sơ cá nhân" subtitle="" onBack={() => router.canGoBack() ? router.back() : router.replace(REPORTER_ACCOUNT)}
      rightAction={<Pressable testID="refresh-profile" accessibilityRole="button" accessibilityLabel="Làm mới hồ sơ"
        accessibilityState={{ disabled: !enabled || refreshing, busy: refreshing }} disabled={!enabled || refreshing}
        onPress={() => { void refreshProfile(); void refreshReports(); }}
        style={{ width: 48, minHeight: 48, borderRadius: 24, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', opacity: !enabled ? 0.4 : 1 }}>
        {refreshing ? <ActivityIndicator size="small" color={colors.neutral} /> : <MaterialIcons name="refresh" size={24} color={colors.neutral} />}
      </Pressable>} />}>
      <View style={styles.profileHeader}>
        <Image
          source={require('../../assets/reporter/r4-profile-cover.jpg')}
          resizeMode="cover"
          accessible={false}
          pointerEvents="none"
          style={styles.cover}
        />
        <View style={styles.profileBody}>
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
      </View>

      {profile?.username ? <View style={styles.identityDetail}>
        <MaterialIcons name="badge" size={20} color={colors.primary} />
        <View style={styles.menuTextWrap}>
          <Text style={[typography.caption, styles.menuSub]}>Tên đăng nhập</Text>
          <Text style={[typography.bodyMd, styles.menuLabel]}>{profile.username}</Text>
        </View>
      </View> : null}
      {!enabled ? <Text>Vui lòng đăng nhập để xem hồ sơ.</Text> : null}
      {enabled && (profileQuery.isError || reportQuery.isError) ? <Text style={{ color: colors.negative }}>{reportQuery.isFetchNextPageError && canShowReportPages(reportQuery) && !profileQuery.isError ? 'Không tải thêm được. Thống kê hiện chỉ gồm các phản ánh đã tải.' : 'Không tải được dữ liệu. Vui lòng làm mới để thử lại.'}</Text> : null}
      {enabled && (profileQuery.isPending || reportQuery.isPending) ? <Text>Đang tải hồ sơ…</Text> : null}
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

      {enabled ? (
        <>
          <Text style={[typography.titleMd, styles.sectionTitle]}>Chỉnh sửa thông tin</Text>
          <Card style={styles.editCard}>
            <Pressable
              testID="edit-profile-toggle"
              accessibilityRole="button"
              accessibilityState={{ expanded: editOpen }}
              onPress={() => void openEditProfile()}
              style={styles.editHeader}
            >
              <View style={styles.menuIconWrap}>
                <MaterialIcons name="edit" size={22} color={colors.primaryDark} />
              </View>
              <View style={styles.menuTextWrap}>
                <Text style={[typography.bodyMd, styles.menuLabel]}>Sửa hồ sơ</Text>
                <Text style={[typography.caption, styles.menuSub]}>Cập nhật tên hiển thị và số điện thoại</Text>
              </View>
              <MaterialIcons name={editOpen ? 'expand-less' : 'expand-more'} size={22} color={colors.secondary} />
            </Pressable>
            {editOpen ? (
              <View testID="edit-profile-form" style={styles.editForm}>
                {editLoading ? (
                  <View style={styles.editLoadingRow}>
                    <ActivityIndicator size="small" color={colors.brandGold} />
                    <Text style={[typography.caption, styles.menuSub]}>Đang tải thông tin hồ sơ…</Text>
                  </View>
                ) : (
                  <>
                    <InputField
                      appearance="warm"
                      label="Tên hiển thị"
                      value={nextDisplayName}
                      onChangeText={setNextDisplayName}
                      placeholder="Nhập tên hiển thị"
                      testID="profile-display-name-input"
                    />
                    <InputField
                      appearance="warm"
                      label="Số điện thoại"
                      value={nextPhoneNumber}
                      onChangeText={setNextPhoneNumber}
                      placeholder="Nhập số điện thoại (VD: 0901234567)"
                      keyboardType="phone-pad"
                      testID="profile-phone-input"
                    />
                    {editFeedback ? (
                      <Text
                        testID="profile-edit-feedback"
                        accessibilityLiveRegion="polite"
                        style={[
                          typography.caption,
                          { color: editFeedback.type === 'error' ? colors.negative : editFeedback.type === 'success' ? colors.positive : colors.informative },
                        ]}
                      >
                        {editFeedback.message}
                      </Text>
                    ) : null}
                    <View testID="profile-save-btn">
                    <Button
                      variant="primary"
                      title={editSaving ? 'Đang lưu…' : 'Lưu thay đổi'}
                      loading={editSaving}
                      disabled={editSaving}
                      onPress={() => void handleSaveProfile()}
                    />
                    </View>
                  </>
                )}
              </View>
            ) : null}
          </Card>
        </>
      ) : null}

      <Text style={[typography.titleMd, styles.sectionTitle]}>Thao tác nhanh</Text>

      <Card style={styles.menuCard}>
        <AnimatedPressable
          style={styles.menuItem}
          android_ripple={{ color: reporterAppearance.pressed, foreground: true }}
          onPress={() => { startNewReporterForm(); router.push(REPORTER_REPORT); }}
          accessibilityRole="button"
        >
          <View style={styles.menuIconWrap}>
            <MaterialIcons name="add-circle-outline" size={22} color={colors.primaryDark} />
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
          icon={<MaterialIcons name="logout" size={18} color={colors.negative} />}
        />
      </View>

      {toast && <Toast message={toast} type="info" />}
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  profileHeader: {
    ...reporterCard,
    overflow: 'hidden',
    marginBottom: 10,
    backgroundColor: colors.surfaceWarm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cover: { width: '100%', height: 106 },
  identityDetail: { ...reporterCard, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, marginBottom: 10 },
  profileBody: { padding: 14, marginTop: -22, gap: 6 },
  identityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  identityText: { flex: 1, minWidth: 0 },
  avatar: {
    width: 64,
    height: 64,
    borderWidth: 3,
    borderColor: colors.surface,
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
    backgroundColor: colors.positive,
  },
  statusDotYellow: {
    backgroundColor: colors.attention,
  },
  statusTextGreen: {
    flexShrink: 1,
    color: colors.positive,
    fontFamily: 'Roboto-Medium',
  },
  statusTextYellow: {
    flexShrink: 1,
    color: colors.attention,
    fontFamily: 'Roboto-Medium',
  },
  statsRow: {
    ...reporterCard,
    padding: spacing.sm,
    gap: spacing.sm,
    overflow: 'hidden',
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 12,
  },
  statCard: {
    flex: 1,
    minWidth: 80,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    paddingVertical: spacing.md,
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
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    minHeight: 60,
    gap: spacing.sm,
  },
  menuIconWrap: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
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
  editCard: {
    padding: 0,
    marginBottom: spacing.md,
    overflow: 'hidden',
    ...reporterCard,
  },
  editHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    minHeight: 64,
    gap: spacing.sm,
  },
  editForm: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
  },
  editLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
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
  logoutButton: { backgroundColor: `${colors.negative}0D`, borderWidth: 0 },
  logoutWrapper: {
    marginTop: spacing.sm,
    marginBottom: spacing.xl,
  },
});
