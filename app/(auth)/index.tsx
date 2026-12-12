import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Modal,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from '../../src/components/Button';
import { InputField } from '../../src/components/InputField';
import { AppHeader } from '../../src/components/AppHeader';
import { LoginMotionView, useLoginMotion } from '../../src/components/login/LoginMotion';
import { StatusBar } from 'expo-status-bar';
import { ReporterPasswordReset } from '../../src/components/ReporterPasswordReset';
import { radius, spacing, warmTypography as typography, type RoadGuardTheme } from '../../src/design-tokens';
import { useRoadGuardTheme } from '../../src/hooks/useRoadGuardTheme';
import { loginReal, extractProblemCode } from '../../src/api/authApi';
import { isReporterSession } from '../../src/api/uploads';
import { buildUserFromActor, useAuthStore } from '../../src/store/auth';
import { useReporterStore } from '../../src/store/reporter';
import { bareClient } from '../../src/api/client';
import { authRateLimit, authRateMessage, captureAuthFailure } from '../../src/api/authRateLimit';
import { useAuthCooldown } from '../../src/hooks/useAuthCooldown';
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
  const cooldown = useAuthCooldown(['login']);
  const loginWait = cooldown.seconds('login');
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
  const { fontScale } = useWindowDimensions();
  const { colors, header } = useRoadGuardTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const motion = useLoginMotion(recoveryFlow !== null);
  const isSubmitDisabled = !phoneOrEmail.trim() || !password.trim() || loginWait > 0;

  const handleLogin = async () => {
    if (busy.current || cooldown.blocked('login')) return;
    busy.current = true;
    const environment = bareClient.defaults.baseURL;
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
      captureAuthFailure('login', environment, err);
      if (!isCurrent()) return;
      const code = extractProblemCode(err);
      if (authRateLimit(err)) {
        setError(authRateMessage('login'));
      } else if ((err as { response?: { status?: number } })?.response?.status === 429) {
        setError('Chưa thể đăng nhập lúc này. Vui lòng chờ rồi thử lại.');
      } else if (code === 'auth_invalid_credentials') {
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
      if (active.current) setLoading(false);
    }
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <SafeAreaView edges={['top', 'left', 'right']} style={{ backgroundColor: header.background }}>
        <AppHeader subtitle="" showProfile={false} />
      </SafeAreaView>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.flex}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <LoginMotionView style={motion.form}>
          <View style={styles.loginCard}>
            {passwordChanged === '1' ? (
              <Text style={[typography.caption, styles.pendingNoticeText]}>Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.</Text>
            ) : null}
            <Text accessibilityRole="header" style={[typography.headlineLg, styles.cardTitle]}>Đăng nhập</Text>

            <InputField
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
            <InputField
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

            <View testID="login-error-slot" style={[styles.errorSlot, { minHeight: Math.ceil(typography.caption.lineHeight * fontScale) + spacing.sm }]}>
            {error ? (
              <View style={styles.errorBox}>
                <MaterialIcons name={loginWait > 0 ? 'schedule' : 'error-outline'} size={16} color={colors.error} />
                <Text accessibilityLiveRegion="polite" style={[typography.caption, styles.errorText]}>{error}</Text>
              </View>
            ) : null}
            </View>

            <Button appearance="warm"
              variant="primary"
              title={loginWait > 0 ? `Thử lại sau ${loginWait} giây` : 'Đăng nhập'}
              onPress={handleLogin}
              loading={loading}
              disabled={isSubmitDisabled}
              style={[styles.submitButton, isSubmitDisabled && styles.submitDisabled]}
              textStyle={styles.submitText}
              disabledTextStyle={styles.submitDisabledText}
              pressedStyle={styles.actionPressed}
            />

            <Button appearance="warm" variant="text" textStyle={styles.linkText} pressedStyle={styles.actionPressed}
              disabledStyle={styles.linkDisabled} disabledTextStyle={styles.linkDisabledText}
              title="Quên mật khẩu?" disabled={loading} onPress={() => setRecoveryFlow('choice')} />
          </View>

          {/* Existing public portal and registration entry points. */}
          <View style={styles.reporterSection}>
            <Pressable
              onPress={() => router.push(REPORTER_HOME)}
              style={({ pressed }) => [styles.reporterCard, pressed && styles.reporterCardPressed]}
              accessibilityRole="button"
              accessibilityLabel="Mở cổng phản ánh dân sinh"
            >
              <View style={styles.reporterIconCircle}>
                <MaterialIcons name="campaign" size={24} color={colors.accentText} />
              </View>
              <View style={styles.reporterCardText}>
                <Text style={[typography.titleMd, styles.reporterCardTitle]}>
                  Cổng phản ánh dân sinh
                </Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color={colors.accentText} />
            </Pressable>

            <Pressable
              onPress={() => router.push(AUTH_REGISTER)}
              style={({ pressed }) => [styles.registerLink, pressed && styles.actionPressed]}
              accessibilityRole="button"
              accessibilityLabel="Đăng ký tài khoản người phản ánh"
            >
              <Text style={[typography.caption, styles.registerLinkText]}>
                Đăng ký người phản ánh
              </Text>
            </Pressable>
          </View>
          </LoginMotionView>
        </ScrollView>
      </KeyboardAvoidingView>
      </SafeAreaView>
      <Modal visible={recoveryFlow !== null} transparent presentationStyle="overFullScreen" statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={() => setRecoveryFlow(null)}>
        <KeyboardAvoidingView style={styles.sheetBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <StatusBar style="light" />
          <SafeAreaView edges={['bottom', 'left', 'right']} accessibilityViewIsModal style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.recoveryContent} keyboardShouldPersistTaps="handled">
          <View style={styles.recoveryCard}>
            <View style={styles.sheetHandle} accessible={false} />
            <Text accessibilityRole="header" style={[typography.titleLg, styles.heading]}>Quên mật khẩu</Text>
            {recoveryFlow === 'choice' && <>
              <Text style={[typography.bodyMd, styles.heading]}>Bạn đang dùng loại tài khoản nào?</Text>
              <Button appearance="warm" variant="secondary" title="Người phản ánh" onPress={() => setRecoveryFlow('reporter')} />
              <Button appearance="warm" variant="secondary" title="Nhân viên" onPress={() => setRecoveryFlow('employee')} />
            </>}
            {recoveryFlow === 'employee' && <Text style={[typography.bodyMd, styles.heading]}>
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
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const createStyles = (colors: RoadGuardTheme['colors']) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  heading: { color: colors.neutral },
  passwordToggle: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  scrollContent: { flexGrow: 1, width: '100%', maxWidth: 440, alignSelf: 'center', padding: spacing.screenMargin },
  loginCard: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: colors.border },
  cardTitle: { ...typography.headlineLg, color: colors.neutral, marginBottom: spacing.md },
  pendingNoticeText: { color: colors.success, flexShrink: 1, marginBottom: spacing.sm },
  errorSlot: { paddingBottom: spacing.sm },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  errorText: { color: colors.error, flex: 1 },
  submitButton: { minHeight: 49, borderRadius: radius.md, width: '100%', backgroundColor: colors.primary },
  submitDisabled: { backgroundColor: colors.disabledBg, borderColor: colors.border },
  submitText: { ...typography.labelLg, color: colors.onPrimary },
  submitDisabledText: { color: colors.disabledText },
  actionPressed: { opacity: 0.84 },
  linkText: { color: colors.accentText },
  linkDisabled: { backgroundColor: 'transparent', borderColor: 'transparent' },
  linkDisabledText: { color: colors.disabledText },
  reporterSection: { marginTop: spacing.sm, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg },
  reporterCard: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, padding: 12 },
  reporterCardPressed: { backgroundColor: colors.accentSoft },
  reporterIconCircle: { width: 40, height: 40, borderRadius: radius.full, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  reporterCardText: { flex: 1, minWidth: 0 },
  reporterCardTitle: { ...typography.titleMd, color: colors.neutral },
  registerLink: { minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingVertical: spacing.sm, borderTopWidth: 1, borderColor: colors.divider },
  registerLinkText: { ...typography.labelLg, color: colors.accentText, textAlign: 'center' },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay },
  sheet: { maxHeight: '92%', backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  sheetHandle: { alignSelf: 'center', width: 35, height: 4, borderRadius: radius.full, backgroundColor: colors.border },
  recoveryContent: { width: '100%', maxWidth: 480, alignSelf: 'center', padding: spacing.screenMargin },
  recoveryCard: { gap: spacing.sm },
});
