import { useCallback, useRef, useState } from 'react';
import {
  Image,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from '../../src/components/Button';
import { InputField } from '../../src/components/InputField';
import { ReporterPasswordReset } from '../../src/components/ReporterPasswordReset';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { loginReal, extractProblemCode } from '../../src/api/authApi';
import { isReporterSession } from '../../src/api/uploads';
import { buildUserFromActor, useAuthStore } from '../../src/store/auth';
import { useReporterStore } from '../../src/store/reporter';
import { bareClient } from '../../src/api/client';
import {
  AUTH_REGISTER,
  REPORTER_HOME,
  ROLE_HOMES,
} from '../../src/constants/routes';

export default function LoginScreen() {
  const [phoneOrEmail, setPhoneOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const login = useAuthStore((state) => state.login);
  const router = useRouter();
  const { passwordChanged } = useLocalSearchParams<{ passwordChanged?: string }>();
  const busy = useRef(false);
  const active = useRef(true);
  const generation = useRef(0);
  useFocusEffect(useCallback(() => {
    active.current = true;
    generation.current++;
    const unsubscribe = useAuthStore.subscribe?.(() => { generation.current++; });
    return () => { active.current = false; generation.current++; unsubscribe?.(); setShowPassword(false); setRecoveryFlow(null); };
  }, []));
  const captureAttempt = () => {
    const attempt = generation.current;
    const environment = bareClient.defaults.baseURL;
    const { token, user, status } = useAuthStore.getState();
    return () => {
      const live = useAuthStore.getState();
      return active.current && generation.current === attempt && bareClient.defaults.baseURL === environment &&
        live.token === token && live.user?.id === user?.id && live.status === status;
    };
  };

  const [recoveryFlow, setRecoveryFlow] = useState<'choice' | 'reporter' | 'employee' | null>(null);
  const isSubmitDisabled = !phoneOrEmail.trim() || !password.trim();

  const handleLogin = async () => {
    if (busy.current) return;
    busy.current = true;
    const isCurrent = captureAttempt();
    setLoading(true);
    setShowPassword(false);
    setError(null);
    try {
      // Wire: `AuthTokenResponseDto` camelCase trần — map sang `User` domain ở đây.
      const response = await loginReal(phoneOrEmail, password);
      if (!isCurrent()) return;
      if (!response.user) {
        setError('Máy chủ không trả về thông tin tài khoản. Vui lòng thử lại.');
        return;
      }
      const loggedUser = buildUserFromActor(
        response.user,
        phoneOrEmail.trim().toLowerCase(),
        response.mustChangePassword,
      );
      if (!loggedUser) {
        setError('Tài khoản không có vai trò hợp lệ cho ứng dụng di động.');
        return;
      }
      if (!response.accessToken) {
        setError('Chưa có phiên đăng nhập hợp lệ. Vui lòng thử lại.');
        return;
      }
      login(loggedUser, response);
      if (loggedUser.must_change_password) {
        router.replace('/(auth)/force-change-password');
        return;
      }
      if (isReporterSession(useAuthStore.getState())) {
        const reporter = useReporterStore.getState();
        reporter.markVerified(loggedUser.phone_or_email);
        // AuthGuard restores only an exact-owned draft before choosing the destination.
        return;
      }
      const home = ROLE_HOMES[loggedUser.role_code];
      if (home) {
        router.replace(home as any);
      }
    } catch (err: unknown) {
      if (!isCurrent()) return;
      const code = extractProblemCode(err);
      if (code === 'auth_invalid_credentials') {
        setError('Sai tài khoản hoặc mật khẩu.');
      } else if (code === 'auth_account_locked' || code === 'auth_account_disabled') {
        setError('Tài khoản đã bị khoá. Vui lòng liên hệ quản trị viên.');
      } else if (code === 'auth_password_change_required') {
        // Candidate3 normally returns 200 + mustChangePassword; handle explicit 403 too.
        useAuthStore.getState().beginForcedPasswordChange(phoneOrEmail);
        setPassword('');
        router.replace('/(auth)/force-change-password');
      } else {
        setError('Không kết nối được máy chủ. Kiểm tra mạng và thử lại.');
      }
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Brand asset and form hierarchy; authentication flow stays unchanged. */}
          <View style={styles.header}>
            <View style={styles.logoCircle}>
              <Image
                source={require('../../assets/logo_hoanghai_icon.png')}
                style={styles.logoImage}
                resizeMode="contain"
              />
            </View>
            <Text style={styles.brandTitle}>BÊ TÔNG HOÀNG HẢI</Text>
            <Text style={[typography.caption, styles.subtitle]}>
              Hệ thống quản lý bảo hành & sửa chữa hạ tầng đường bộ
            </Text>
          </View>

          {/* Form giữ nguyên Auth API; Card tách nhẹ khỏi nền. */}
          <View style={styles.loginCard}>
            {passwordChanged === '1' ? (
              <Text style={[typography.caption, styles.pendingNoticeText]}>Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.</Text>
            ) : null}
            <Text accessibilityRole="header" style={[typography.headlineLg, styles.cardTitle]}>Đăng nhập</Text>

            <InputField appearance="warm"
              containerStyle={styles.loginField}
              label="Email hoặc Số điện thoại"
              value={phoneOrEmail}
              onChangeText={(text) => {
                setPhoneOrEmail(text);
                if (error) setError(null);
              }}
              placeholder="Email hoặc SĐT"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <InputField appearance="warm"
              containerStyle={styles.loginField}
              label="Mật khẩu"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                if (error) setError(null);
              }}
              placeholder="Nhập mật khẩu"
              secureTextEntry={!showPassword}
              autoCorrect={false}
              trailingAction={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  accessibilityState={{ disabled: loading }}
                  disabled={loading}
                  onPress={() => setShowPassword(visible => !visible)}
                  style={({ pressed }) => [styles.passwordToggle, pressed && styles.reporterCardPressed]}
                >
                  <MaterialIcons name={showPassword ? 'visibility-off' : 'visibility'} size={24} color={colors.secondary} />
                </Pressable>
              }
            />

            {error ? (
              <View style={styles.errorBox}>
                <MaterialIcons name="error-outline" size={16} color={colors.error} />
                <Text style={[typography.caption, styles.errorText]}>{error}</Text>
              </View>
            ) : null}

            <Button appearance="warm"
              variant="primary"
              title="Đăng nhập"
              onPress={handleLogin}
              loading={loading}
              disabled={isSubmitDisabled}
              style={styles.submitButton}
            />

            <Button appearance="warm" variant="text" title="Quên mật khẩu?" disabled={loading} onPress={() => setRecoveryFlow('choice')} />
            {isSubmitDisabled ? (
              <Text style={[typography.caption, styles.disabledReason]}>
                Vui lòng nhập tài khoản và mật khẩu để tiếp tục
              </Text>
            ) : null}
          </View>

          {/* Existing public portal and registration entry points. */}
          <View style={styles.reporterSection}>
            <Text style={[typography.caption, styles.reporterDividerText]}>
              Bạn là người dân muốn phản ánh hư hại đường bộ?
            </Text>
            <Pressable
              onPress={() => router.push(REPORTER_HOME)}
              style={({ pressed }) => [styles.reporterCard, pressed && styles.reporterCardPressed]}
              accessibilityRole="button"
              accessibilityLabel="Mở cổng phản ánh dân sinh"
            >
              <View style={styles.reporterIconCircle}>
                <MaterialIcons name="campaign" size={24} color={colors.brandGold} />
              </View>
              <View style={styles.reporterCardText}>
                <Text style={[typography.titleMd, styles.reporterCardTitle]}>
                  Cổng phản ánh dân sinh
                </Text>
                <Text style={[typography.caption, styles.reporterCardSubtitle]}>
                  Xem cổng phản ánh · Đăng nhập để gửi
                </Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color={colors.brandGold} />
            </Pressable>

            <Pressable
              onPress={() => router.push(AUTH_REGISTER)}
              style={styles.registerLink}
              accessibilityRole="button"
              accessibilityLabel="Đăng ký tài khoản người phản ánh"
            >
              <Text style={[typography.caption, styles.registerLinkText]}>
                Chưa có tài khoản? Đăng ký người phản ánh
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <Modal visible={recoveryFlow !== null} statusBarTranslucent animationType="fade" onRequestClose={() => setRecoveryFlow(null)}>
        <SafeAreaView style={styles.safe}>
          <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.recoveryContent} keyboardShouldPersistTaps="handled">
          <View style={[styles.loginCard, styles.recoveryCard]}>
            <Text style={typography.titleMd}>Quên mật khẩu</Text>
            {recoveryFlow === 'choice' && <>
              <Text style={typography.bodyMd}>Bạn đang dùng loại tài khoản nào?</Text>
              <Button appearance="warm" variant="secondary" title="Người phản ánh" onPress={() => setRecoveryFlow('reporter')} />
              <Button appearance="warm" variant="secondary" title="Nhân viên" onPress={() => setRecoveryFlow('employee')} />
            </>}
            {recoveryFlow === 'employee' && <Text style={typography.bodyMd}>
              Nhân viên hãy liên hệ quản trị viên hoặc giám sát viên phụ trách để được đặt lại mật khẩu.
            </Text>}
            {recoveryFlow === 'reporter' && <ReporterPasswordReset onComplete={() => {
              setPassword(''); setRecoveryFlow(null); setError(null);
              router.replace({ pathname: '/(auth)', params: { passwordChanged: '1' } });
            }} />}
            {recoveryFlow !== null && recoveryFlow !== 'choice' &&
              <Button appearance="warm" variant="text" title="Đổi loại tài khoản" onPress={() => setRecoveryFlow('choice')} />}
            <Button appearance="warm" variant="secondary" title="Đóng" onPress={() => setRecoveryFlow(null)} />
          </View>
          </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  passwordToggle: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  safe: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
    position: 'relative',
  },
  flex: {
    flex: 1,
  },
  recoveryContent: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    paddingHorizontal: spacing.screenMargin,
    paddingVertical: spacing.lg,
  },
  recoveryCard: { gap: spacing.sm },
  scrollContent: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: 20,
    paddingVertical: spacing.md,
  },
  header: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  logoCircle: { width: 104, height: 104, alignItems: 'center', justifyContent: 'center' },
  logoImage: { width: 96, height: 96 },
  brandTitle: { ...typography.titleLg, color: colors.neutral, textAlign: 'center', },
  subtitle: {
    color: colors.secondary,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  loginCard: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: colors.border, },
  loginField: { marginBottom: 12 },
  cardTitle: {
    color: colors.neutral,
    marginBottom: spacing.sm,
  },
  pendingNoticeText: {
    color: colors.info,
    flexShrink: 1,
    marginBottom: spacing.sm,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  errorText: {
    color: colors.error,
    flex: 1,
  },
  submitButton: {
    minHeight: 54,
    borderRadius: radius.lg,
    marginTop: spacing.xs,
    width: '100%',
  },
  disabledReason: {
    color: colors.secondary,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  reporterSection: {
    gap: spacing.sm,
  },
  reporterDividerText: {
    color: colors.secondary,
    textAlign: 'center',
  },
  reporterCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.cardPadding,
  },
  reporterCardPressed: {
    backgroundColor: colors.surfaceAlt,
  },
  reporterIconCircle: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reporterCardText: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  reporterCardTitle: {
    color: colors.neutral,
  },
  reporterCardSubtitle: {
    color: colors.secondary,
  },
  registerLink: {
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  registerLinkText: {
    color: colors.primaryDark,
  },
});
