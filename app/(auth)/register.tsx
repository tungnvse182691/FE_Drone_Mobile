import { useCallback, useRef, useState } from 'react';
import {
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
import { useFocusEffect, useRouter } from 'expo-router';
import { Button } from '../../src/components/Button';
import { InputField } from '../../src/components/InputField';
import { colors, radius, spacing, typography } from '../../src/design-tokens';
import { registerReporterReal, extractProblemCode } from '../../src/api/reporterApi';
import { uuidv4 } from '../../src/utils/uuid';
import { useAuthStore } from '../../src/store/auth';
import { bareClient } from '../../src/api/client';
import { AUTH_OTP_VERIFY } from '../../src/constants/routes';

type ReporterTypeValue = 'CITIZEN' | 'INVESTOR_REPRESENTATIVE';

const REPORTER_TYPES: { value: ReporterTypeValue; label: string; hint: string }[] = [
  { value: 'CITIZEN', label: 'Người dân', hint: 'Phản ánh hư hại trên tuyến đường' },
  {
    value: 'INVESTOR_REPRESENTATIVE',
    label: 'Đại diện Ban QLDA',
    hint: 'Theo dõi phản ánh thuộc dự án phụ trách',
  },
];

const REGISTER_ERRORS: Record<string, string> = {
  validation_error: 'Thông tin đăng ký chưa hợp lệ. Vui lòng kiểm tra họ tên, email và mật khẩu.',
  identity_email_conflict: 'Email này đã có tài khoản. Vui lòng đăng nhập.',
};
const UNKNOWN_REGISTRATION = 'Kết quả đăng ký chưa được xác nhận. Giữ nguyên thông tin khi thử lại trong phiên ứng dụng này.';

// Memory only: uncertain attempts survive screen remount, never disk/routes/logs.
let pendingRegistration: { environment: string; key: string; input: Parameters<typeof registerReporterReal>[0] } | null = null;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ReporterRegisterScreen() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [reporterType, setReporterType] = useState<ReporterTypeValue>('CITIZEN');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  const active = useRef(true);
  const generation = useRef(0);
  useFocusEffect(useCallback(() => {
    active.current = true;
    generation.current++;
    const unsubscribe = useAuthStore.subscribe?.(() => { generation.current++; });
    return () => { active.current = false; generation.current++; unsubscribe?.(); };
  }, []));

  const canSubmit =
    Boolean(displayName.trim()) &&
    email.trim().length <= 254 &&
    EMAIL_PATTERN.test(email.trim()) &&
    Boolean(password.trim());

  const handleRegister = async () => {
    if (busy.current) return;
    if (!canSubmit) {
      setError('Vui lòng nhập họ tên, email hợp lệ và mật khẩu.');
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const input = { email: normalizedEmail, password, displayName: displayName.trim(), reporterType };
    const environment = bareClient.defaults.baseURL ?? '';
    if (pendingRegistration && (pendingRegistration.environment !== environment ||
        JSON.stringify(pendingRegistration.input) !== JSON.stringify(input))) {
      setError('Lần đăng ký trước chưa được xác nhận. Giữ nguyên nội dung để thử lại.');
      return;
    }
    const firstDispatch = pendingRegistration === null;
    const attempt = pendingRegistration ?? { environment, input: Object.freeze(input), key: uuidv4() };
    pendingRegistration = attempt;
    const capturedGeneration = generation.current;
    const { token: capturedToken, status: capturedStatus, user } = useAuthStore.getState();
    const capturedActor = user?.id;
    const isCurrent = () => {
      const live = useAuthStore.getState();
      return active.current && generation.current === capturedGeneration && bareClient.defaults.baseURL === environment &&
        live.token === capturedToken && live.status === capturedStatus && live.user?.id === capturedActor;
    };
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      const intent = await registerReporterReal(attempt.input, attempt.key);
      if (!isCurrent()) return;
      pendingRegistration = null;
      setPassword('');
      router.push({
        pathname: AUTH_OTP_VERIFY,
        params: { intentId: intent.intentId, email: normalizedEmail, resendAfterSeconds: String(intent.resendAfterSeconds) },
      });
    } catch (err) {
      if (!isCurrent()) return;
      const status = (err as { response?: { status?: number } }).response?.status;
      const code = extractProblemCode(err);
      // A replay error cannot resolve an earlier timeout. In particular Candidate3
      // can return validation_error after finding an already persisted intent.
      const definitivelyRejected = firstDispatch &&
        ((status === 400 && code === 'validation_error') ||
         (status === 409 && code === 'identity_email_conflict'));
      if (definitivelyRejected) {
        pendingRegistration = null;
        setError(REGISTER_ERRORS[code]);
      } else if (status === 429) {
        setError(`Đã có quá nhiều yêu cầu đăng ký. Vui lòng chờ rồi thử lại. ${UNKNOWN_REGISTRATION}`);
      } else if (status === 503) {
        setError(`Dịch vụ gửi mã xác thực đang gián đoạn. ${UNKNOWN_REGISTRATION}`);
      } else {
        setError(`${UNKNOWN_REGISTRATION} Hãy đối soát kết quả trước khi đăng ký lại sau khi đóng ứng dụng.`);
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
            <Text style={[typography.titleMd, styles.headerTitle]}>Đăng ký người phản ánh</Text>
          </View>

          <View style={styles.card}>
            <Text style={[typography.caption, styles.intro]}>
              Tài khoản dùng email cá nhân. Mã xác thực sẽ được gửi tới email sau khi đăng ký.
            </Text>

            <InputField
              label="Họ và tên"
              value={displayName}
              onChangeText={(text) => {
                setDisplayName(text);
                if (error) setError(null);
              }}
              placeholder="Nguyễn Văn Dân"
              autoCapitalize="words"
            />
            <InputField
              label="Email"
              value={email}
              onChangeText={(text) => {
                setEmail(text);
                if (error) setError(null);
              }}
              placeholder="ten@gmail.com"
              keyboardType="email-address"
              autoCapitalize="none"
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
                  disabled={loading}
                  onPress={() => setShowPassword(visible => !visible)}
                  style={styles.passwordToggle}
                >
                  <MaterialIcons name={showPassword ? 'visibility-off' : 'visibility'} size={24} color={colors.secondary} />
                </Pressable>
              }
            />

            <Text style={[typography.labelSm, styles.typeLabel]}>BẠN THAM GIA VỚI VAI TRÒ</Text>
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

            {error ? <Text accessibilityRole="alert" style={[typography.caption, styles.error]}>{error}</Text> : null}

            <Button
              variant="primary"
              title="Đăng ký và nhận mã xác thực"
              loading={loading}
              disabled={loading || !canSubmit}
              onPress={handleRegister}
            />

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
  );
}

const styles = StyleSheet.create({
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
    paddingHorizontal: spacing.screenMargin,
    paddingVertical: spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  headerTitle: {
    marginLeft: spacing.sm,
    color: colors.secondary,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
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
    backgroundColor: colors.surfaceAlt,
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
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  loginLinkText: {
    color: colors.primaryDark,
  },
});
