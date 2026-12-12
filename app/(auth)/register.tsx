import { useCallback, useRef, useState, useSyncExternalStore, useMemo } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type TextInputInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from '../../src/components/Button';
import { InputField } from '../../src/components/InputField';
import { AuthNotice } from '../../src/components/AuthNotice';
import { radius, spacing, warmTypography as typography, type RoadGuardTheme } from '../../src/design-tokens';
import { useRoadGuardTheme } from '../../src/hooks/useRoadGuardTheme';
import { AppHeader } from '../../src/components/AppHeader';
import { StatusBar } from 'expo-status-bar';
import { registerReporterReal } from '../../src/api/reporterApi';
import {
  endRegistrationOtp,
  getRegistrationRecovery,
  registrationIsLive,
  submitRegistration,
  subscribeRegistrationRecovery,
  type ConfirmedRegistration,
} from '../../src/api/reporterRegistrationRecovery';
import { AUTH_OTP_VERIFY } from '../../src/constants/routes';
import { useAuthCooldown } from '../../src/hooks/useAuthCooldown';

type ReporterTypeValue = 'CITIZEN' | 'INVESTOR_REPRESENTATIVE';

const REPORTER_TYPES: { value: ReporterTypeValue; label: string; hint: string }[] = [
  { value: 'CITIZEN', label: 'Người dân', hint: 'Phản ánh hư hại trên tuyến đường' },
  {
    value: 'INVESTOR_REPRESENTATIVE',
    label: 'Đại diện Ban QLDA',
    hint: 'Theo dõi phản ánh thuộc dự án phụ trách',
  },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ReporterRegisterScreen() {
  const { colors, header } = useRoadGuardTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const { otpRecovery } = useLocalSearchParams<{ otpRecovery?: string }>();
  const recovery = useSyncExternalStore(subscribeRegistrationRecovery, getRegistrationRecovery, getRegistrationRecovery);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const nameRef = useRef<TextInputInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const [reporterType, setReporterType] = useState<ReporterTypeValue>('CITIZEN');
  const [, setTime] = useState(Date.now);
  const active = useRef(true);
  const generation = useRef(0);
  const refreshTime = useCallback(() => setTime(Date.now()), []);
  useFocusEffect(useCallback(() => {
    active.current = true;
    generation.current++;
    refreshTime();
    return () => { active.current = false; generation.current++; };
  }, [refreshTime]));

  const live = recovery.kind === 'confirmed' && registrationIsLive(recovery);
  const cooldown = useAuthCooldown(['register'], live ? recovery.intent.expiresAtMs : recovery.kind === 'unknown' ? recovery.retryAt ?? 0 : 0);
  const registerWait = Math.max(cooldown.seconds('register'), recovery.kind === 'unknown' ? Math.max(0,Math.ceil(((recovery.retryAt ?? 0)-cooldown.now)/1000)) : 0);
  const waitingToRetry = registerWait > 0;

  const loading = recovery.kind === 'registering';
  const consumed = recovery.kind === 'confirmed' && recovery.end === 'consumed';
  const showForm = recovery.kind === 'idle' || (recovery.kind === 'confirmed' && !live && !consumed);
  const originalEmail = recovery.kind === 'confirmed' ? recovery.email : null;
  const normalizedEmail = originalEmail ?? email.trim().toLowerCase();

  const fieldErrors = {
    name: !displayName.trim() ? 'Vui lòng nhập họ và tên.' : undefined,
    email: !normalizedEmail ? 'Vui lòng nhập email.' : normalizedEmail.length > 254 || !EMAIL_PATTERN.test(normalizedEmail) ? 'Email không đúng định dạng (tối đa 254 ký tự).' : undefined,
    password: !password.trim() ? 'Vui lòng nhập mật khẩu.' : undefined,
  };
  const canSubmit = !fieldErrors.name && !fieldErrors.email && !fieldErrors.password;

  const openOtp = (session: ConfirmedRegistration) => {
    if (!active.current || getRegistrationRecovery() !== session || !registrationIsLive(session)) {
      refreshTime();
      return;
    }
    router.push({ pathname: AUTH_OTP_VERIFY, params: { intentId: session.intent.intentId } });
  };

  const handleRegister = async (retry: boolean) => {
    if (!active.current || getRegistrationRecovery().kind === 'registering' || cooldown.blocked('register') || (!retry && !showForm)) return;
    if (!retry && !canSubmit) {
      setSubmitted(true);
      (fieldErrors.name ? nameRef : fieldErrors.email ? emailRef : passwordRef).current?.focus();
      return;
    }
    const capturedGeneration = generation.current;
    const submitted = submitRegistration(registerReporterReal, retry ? undefined : {
      email: normalizedEmail, password, displayName: displayName.trim(), reporterType,
    });
    setShowPassword(false);
    const session = await submitted;
    const latest = getRegistrationRecovery();
    if (active.current && generation.current === capturedGeneration && !('rateLimited' in latest && latest.rateLimited)) setPassword('');
    if (session && generation.current === capturedGeneration) openOtp(session);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: header.background }]} edges={["top", "left", "right"]}>
      <StatusBar style="light" />
      <AppHeader subtitle="" showProfile={false} />
      <SafeAreaView edges={["bottom"]} style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerRow}>
            <Pressable
              onPress={() => router.back()}
              style={styles.backButton}
              accessibilityRole="button"
              accessibilityLabel="Quay lại đăng nhập"
            >
              <MaterialIcons name="arrow-back" size={20} color={colors.secondary} />
            </Pressable>
            <Text accessibilityRole="header" style={[typography.headlineLg, styles.headerTitle]}>Đăng ký người phản ánh</Text>
          </View>

          <View style={styles.card}>
            <Text style={[typography.caption, styles.intro]}>
              {live ? 'Bạn có thể quay lại bước nhập mã xác thực trong phiên này.' :
                consumed ? 'Nếu đã xác thực email, hãy đăng nhập để tiếp tục.' :
                loading ? 'Đang kiểm tra yêu cầu đăng ký…' :
                recovery.kind === 'unknown' ? 'Lần đăng ký trước chưa được xác nhận. Kiểm tra lại sẽ dùng thông tin đã gửi trong phiên này.' :
                originalEmail || otpRecovery === '1' ? 'Dùng email và mật khẩu ban đầu để đăng ký lại sau khi mã hết hạn.' :
                'Tài khoản dùng email cá nhân. Sau khi đăng ký, hãy kiểm tra email để lấy mã xác thực.'}
            </Text>

            {showForm && <>
            <InputField appearance="warm"
              inputRef={nameRef} error={submitted ? fieldErrors.name : undefined}
              label="Họ và tên"
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Nguyễn Văn Dân"
              autoCapitalize="words"
            />
            {originalEmail ? <Text style={[typography.bodyMd, { color: colors.neutral }]}>Email đã nhập: {originalEmail}</Text> : <InputField appearance="warm"
              inputRef={emailRef} error={submitted ? fieldErrors.email : undefined}
              label="Email"
              value={email}
              onChangeText={setEmail}
              placeholder="ten@gmail.com"
              keyboardType="email-address"
              autoCapitalize="none"
            />}
            <InputField appearance="warm"
              inputRef={passwordRef} error={submitted ? fieldErrors.password : undefined}
              label="Mật khẩu"
              value={password}
              onChangeText={setPassword}
              placeholder="Nhập mật khẩu"
              secureTextEntry={!showPassword}
              autoCorrect={false}
              trailingAction={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  disabled={loading}
                  onPress={() => setShowPassword(visible => !visible)}
                  style={styles.passwordToggle}
                >
                  <MaterialIcons name={showPassword ? 'visibility-off' : 'visibility'} size={24} color={colors.secondary} />
                </Pressable>
              }
            />

            <Text style={[typography.caption, styles.intro]}>Máy chủ kiểm tra độ mạnh của mật khẩu theo chính sách hiện hành.</Text>
            <Text style={[typography.labelSm, styles.typeLabel]}>Bạn tham gia với vai trò</Text>
            <View style={styles.typeRow}>
              {REPORTER_TYPES.map((option) => {
                const selected = option.value === reporterType;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() => setReporterType(option.value)}
                    style={[styles.typeCard, selected && styles.typeCardActive]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={option.label}
                  >
                    <MaterialIcons
                      name={selected ? 'radio-button-checked' : 'radio-button-unchecked'}
                      size={18}
                      color={selected ? colors.primaryDark : colors.secondary}
                    />
                    <View style={styles.typeText}>
                      <Text style={[typography.bodyMd, styles.typeTitle]}>{option.label}</Text>
                      <Text style={[typography.caption, styles.typeHint]}>{option.hint}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
            </>}

            {'notice' in recovery && recovery.notice ?
              <AuthNotice message={recovery.notice} waiting={waitingToRetry} /> : null}
            {live && <Button appearance="warm" variant="primary" title="Tiếp tục xác thực" onPress={() => openOtp(recovery)} />}
            {recovery.kind === 'unknown' && <Button appearance="warm" variant="primary" title={waitingToRetry ? `Thử lại sau ${registerWait} giây` : 'Kiểm tra lần đăng ký trước'}
              disabled={waitingToRetry} onPress={() => handleRegister(true)} />}
            {showForm && <Button appearance="warm" variant="primary" disabled={waitingToRetry} title={waitingToRetry ? `Thử lại sau ${registerWait} giây` : originalEmail ? 'Đăng ký lại' : 'Đăng ký và nhận mã xác thực'}
              onPress={() => handleRegister(false)} />}
            {consumed && <Button appearance="warm" variant="secondary" title="Đăng ký tài khoản khác" onPress={() => endRegistrationOtp(recovery)} />}

            <Pressable
              onPress={() => router.replace('/(auth)')}
              style={styles.loginLink}
              accessibilityRole="button"
              accessibilityLabel="Quay về đăng nhập"
            >
              <Text style={[typography.caption, styles.loginLinkText]}>
                Đã có tài khoản? Đăng nhập
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaView>
  );
}

const createStyles = (colors: RoadGuardTheme['colors']) => StyleSheet.create({
  passwordToggle: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  safe: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    width: '100%', maxWidth: 480, alignSelf: 'center',
    paddingHorizontal: spacing.screenMargin,
    paddingVertical: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  backButton: {
    width: 48,
    minHeight: 48,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  headerTitle: {
    flex: 1,
    marginLeft: spacing.sm,
    color: colors.neutral,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  intro: {
    color: colors.secondary,
    marginBottom: spacing.xs,
  },
  typeLabel: {
    color: colors.secondary,
    marginTop: spacing.xs,
  },
  typeRow: {
    gap: spacing.xs,
  },
  typeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.sm,
  },
  typeCardActive: {
    borderColor: colors.primary,
    backgroundColor: colors.accentSoft,
  },
  typeText: {
    flex: 1,
  },
  typeTitle: {
    color: colors.secondary,
  },
  typeHint: {
    color: colors.secondary,
    marginTop: 2,
  },
  error: {
    color: colors.error,
  },
  loginLink: {
    minHeight: 48,
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  loginLinkText: {
    color: colors.primaryDark,
  },
});
