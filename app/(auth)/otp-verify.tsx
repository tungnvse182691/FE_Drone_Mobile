import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../../src/components/Button';
import { colors, radius, spacing, typography } from '../../src/design-tokens';
import {
  verifyReporterOtpReal,
  resendReporterOtpReal,
} from '../../src/api/reporterApi';
import { reporterOtpProblem } from '../../src/api/reporterOtp';
import { endRegistrationOtp, getRegistrationRecovery, replaceRegistrationOtp, subscribeRegistrationRecovery, type ConfirmedRegistration } from '../../src/api/reporterRegistrationRecovery';
import { useReporterStore } from '../../src/store/reporter';
import { buildUserFromActor, useAuthStore } from '../../src/store/auth';
import { isValidReporterOtp, isReporterSession } from '../../src/api/uploads';
import { RoleCode } from '../../src/types/enums';
import { AUTH_REGISTER, REPORTER_HOME } from '../../src/constants/routes';
import { uuidv4 } from '../../src/utils/uuid';

const OTP_LENGTH = 6;
const INVALID_WINDOW = 'Phiên này không còn thông tin xác thực. Nếu đã xác thực email, hãy đăng nhập. Nếu chưa, hãy đăng ký lại bằng email và mật khẩu ban đầu sau khi mã hết hạn.';
const EXPIRED_WINDOW = 'Mã xác thực đã hết hạn. Hãy đăng ký lại bằng email và mật khẩu ban đầu.';

type OtpCommand = { scope: number; key: string } & (
  { kind: 'verify'; code: string } | { kind: 'resend' }
);

// One unresolved OTP command in this process. Never persist OTP or put it in route params.
let pendingOtp: OtpCommand | null = null;
let inFlightOtp: OtpCommand | null = null;
subscribeRegistrationRecovery(() => {
  const next = getRegistrationRecovery();
  if (next.kind !== 'confirmed' || next.end || next.id !== pendingOtp?.scope) pendingOtp = null;
});

function settleTerminalProblem(session: ConfirmedRegistration, error: unknown) {
  const problem = reporterOtpProblem(error);
  if (problem.kind === 'expired' || problem.kind === 'consumed' || problem.kind === 'missing') {
    endRegistrationOtp(session, problem.kind, problem.message);
  }
}

export default function OtpVerifyScreen() {
  const router = useRouter();
  const { intentId } = useLocalSearchParams<{ intentId?: string }>();
  const recovery = useSyncExternalStore(subscribeRegistrationRecovery, getRegistrationRecovery, getRegistrationRecovery);
  const session = recovery.kind === 'confirmed' && recovery.intent.intentId === intentId ? recovery : null;
  const window = session?.intent;
  const blocked = session?.end;
  const email = session?.email ?? '';

  const markVerified = useReporterStore((state) => state.markVerified);
  const beginOtp = useAuthStore((state) => state.beginOtp);
  const markOtpVerified = useAuthStore((state) => state.markOtpVerified);
  const login = useAuthStore((state) => state.login);

  const commandScope = session?.id ?? 0;
  const [command, setCommand] = useState<OtpCommand | null>(() => pendingOtp?.scope === commandScope ? pendingOtp : null);
  const [code, setCode] = useState(() => command?.kind === 'verify' ? command.code : '');
  const [error, setError] = useState<string | null>(null);
  const [attemptsExceeded, setAttemptsExceeded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [retryAt, setRetryAt] = useState(0);
  const [verifyRetryAt, setVerifyRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const clock = useRef({ wall: now, monotonic: globalThis.performance?.now() ?? 0, latest: now });
  const currentTime = useCallback(() => {
    const { wall, monotonic, latest } = clock.current;
    const time = Math.max(latest, session?.now() ?? Date.now(), wall + (globalThis.performance?.now() ?? 0) - monotonic);
    clock.current.latest = time;
    return time;
  }, [session]);
  const busy = useRef(false);
  const active = useRef(true);
  const generation = useRef(0);
  const inputRef = useRef<TextInputInstance>(null);

  useFocusEffect(useCallback(() => {
    active.current = true;
    generation.current++;
    setNow(currentTime());
    return () => { active.current = false; generation.current++; };
  }, [currentTime, intentId]));

  const captureAttempt = () => {
    const capturedGeneration = generation.current;
    return () => active.current && generation.current === capturedGeneration && getRegistrationRecovery() === session;
  };

  useEffect(() => {
    const retained = pendingOtp?.scope === commandScope ? pendingOtp : null;
    setCommand(retained);
    setCode(retained?.kind === 'verify' ? retained.code : '');
    setAttemptsExceeded(false);
    setRetryAt(0);
    setVerifyRetryAt(0);
    setError(null);
    setNow(currentTime());
    if (session && !session.end && getRegistrationRecovery() === session && useAuthStore.getState().status !== 'OTP_PENDING') beginOtp();
  }, [session, commandScope, beginOtp, currentTime]);

  const expired = !!window && now >= window.expiresAtMs;
  const intentUnavailable = !window || expired || !!blocked;
  const retainedCommand = command?.scope === commandScope ? command : null;
  const replayVerify = retainedCommand?.kind === 'verify';
  const ticking = !intentUnavailable || (expired && !blocked && replayVerify && verifyRetryAt > now);
  useEffect(() => {
    if (!ticking) return;
    const update = () => setNow(currentTime());
    const timer = setInterval(update, 1000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') update();
    });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [ticking, currentTime]);

  const updateCommand = (next: OtpCommand | null) => {
    if (next || pendingOtp?.scope === commandScope) pendingOtp = next;
    setCommand(next);
  };

  const onProblem = (err: unknown, request: OtpCommand, retrying: boolean) => {
    const time = Math.ceil(currentTime());
    const problem = reporterOtpProblem(err, time);
    setNow(time);
    setError(problem.message);
    if (problem.kind === 'rate') {
      if (problem.retryAt !== null) {
        if (request.kind === 'resend') setRetryAt(problem.retryAt);
        else setVerifyRetryAt(problem.retryAt);
      }
      if (!retrying && request.kind === 'resend') updateCommand(null);
      return;
    }
    if (problem.kind === 'unknown' || problem.kind === 'delivery' || problem.kind === 'conflict') return;
    updateCommand(null);
    if (problem.kind === 'attempts') {
      setAttemptsExceeded(true);
      inputRef.current?.blur();
    }
    if (session && (problem.kind === 'expired' || problem.kind === 'consumed' || problem.kind === 'missing')) {
      endRegistrationOtp(session, problem.kind, problem.message);
      inputRef.current?.blur();
      setCode('');
    }
  };

  const handleVerify = async () => {
    const time = currentTime();
    setNow(time);
    if (busy.current || inFlightOtp?.scope === commandScope || !active.current || !session || !window ||
        getRegistrationRecovery() !== session || blocked || retainedCommand?.kind === 'resend' || verifyRetryAt > time ||
        (!replayVerify && (time >= window.expiresAtMs || attemptsExceeded))) return;
    const finalCode = replayVerify ? retainedCommand.code : code;
    if (!isValidReporterOtp(finalCode)) {
      setError(`Vui lòng nhập đủ ${OTP_LENGTH} số của mã xác thực.`);
      return;
    }

    busy.current = true;
    setLoading(true);
    setError(null);
    const isCurrent = captureAttempt();
    const request: OtpCommand = retainedCommand ?? { kind: 'verify', scope: commandScope, code: finalCode, key: uuidv4() };
    inFlightOtp = request;
    updateCommand(request);
    try {
      const verified = await verifyReporterOtpReal(window.intentId, finalCode, request.key);
      if (!isCurrent()) return;

      const sessionEmail = verified.email || email;
      if (!verified.tokens.user) {
        setError('Máy chủ không trả về thông tin tài khoản. Vui lòng thử lại với cùng yêu cầu.');
        return;
      }
      const sessionUser = buildUserFromActor(
        verified.tokens.user,
        sessionEmail,
        verified.tokens.mustChangePassword,
      );
      if (!sessionUser || sessionUser.role_code !== RoleCode.REPORTER || !verified.tokens.accessToken) {
        setError('Chưa có phiên Reporter hợp lệ. Vui lòng đăng nhập lại.');
        return;
      }
      updateCommand(null);
      endRegistrationOtp(session);
      markOtpVerified();
      login(sessionUser, verified.tokens);
      if (sessionUser.must_change_password) {
        router.replace('/(auth)/force-change-password');
        return;
      }
      if (!isReporterSession(useAuthStore.getState())) return;
      markVerified(sessionEmail);
      router.replace(REPORTER_HOME);
    } catch (err) {
      if (isCurrent()) onProblem(err, request, replayVerify);
      else settleTerminalProblem(session, err);
    } finally {
      if (inFlightOtp === request) inFlightOtp = null;
      busy.current = false;
      setLoading(false);
    }
  };

  const handleResend = async () => {
    const time = currentTime();
    setNow(time);
    if (busy.current || inFlightOtp?.scope === commandScope || !active.current || !session || !window ||
        getRegistrationRecovery() !== session || blocked || replayVerify || time >= window.expiresAtMs ||
        time < Math.max(window.resendAtMs, retryAt)) return;

    busy.current = true;
    setResending(true);
    setError(null);
    const isCurrent = captureAttempt();
    const request: OtpCommand = retainedCommand ?? { kind: 'resend', scope: commandScope, key: uuidv4() };
    inFlightOtp = request;
    updateCommand(request);
    try {
      const response = await resendReporterOtpReal(window.intentId, request.key);
      const focused = isCurrent();
      if (!replaceRegistrationOtp(session, response)) {
        if (focused) setError('Phản hồi gửi lại không xác nhận mã mới. Vui lòng kiểm tra lại yêu cầu này.');
        return;
      }
      if (focused && response.expiresAtMs > currentTime()) inputRef.current?.focus();
    } catch (err) {
      if (isCurrent()) onProblem(err, request, retainedCommand !== null);
      else settleTerminalProblem(session, err);
    } finally {
      if (inFlightOtp === request) inFlightOtp = null;
      busy.current = false;
      setResending(false);
    }
  };

  const expirySeconds = window ? Math.max(0, Math.ceil((window.expiresAtMs - now) / 1000)) : 0;
  const cooldown = window ? Math.max(0, Math.ceil((Math.max(window.resendAtMs, retryAt) - now) / 1000)) : 0;
  const expiryLabel = `${Math.floor(expirySeconds / 60)}:${String(expirySeconds % 60).padStart(2, '0')}`;
  const notice = blocked ? session?.notice : expired ? [EXPIRED_WINDOW, error].filter(Boolean).join(' ') : error ?? (window ? null : INVALID_WINDOW);
  const reopenRegistration = () => router.replace({ pathname: AUTH_REGISTER, params: { otpRecovery: '1' } });
  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Image source={require('../../assets/logo_hoanghai.png')} style={styles.logoImage} resizeMode="contain" />
          <View style={styles.titleBlock}>
            <Text style={[typography.titleLg, styles.title]}>Xác thực phản ánh dân sinh</Text>
            <Text style={[typography.caption, styles.subtitle]}>
              {intentUnavailable ? 'Kiểm tra trạng thái phiên xác thực bên dưới.' :
                `Kiểm tra email ${email || 'của bạn'} để lấy mã xác thực 6 số.`}
            </Text>
            {!intentUnavailable && <Text style={[typography.caption, styles.subtitle]}>Mã còn hiệu lực {expiryLabel}</Text>}
          </View>

          {notice && (
            <View style={styles.errorRow}>
              <MaterialIcons name="error-outline" size={16} color={colors.error} />
              <Text accessibilityRole="alert" style={[typography.caption, styles.error]}>{notice}</Text>
            </View>
          )}

          {intentUnavailable ? <>
            {expired && !blocked && replayVerify &&
              <Button variant="primary" title="Kiểm tra yêu cầu xác thực trước" onPress={handleVerify} loading={loading} disabled={verifyRetryAt > now} />}
            {blocked !== 'consumed' &&
              <Button variant="primary" title="Đăng ký lại" onPress={reopenRegistration} disabled={loading || resending} />}
            <Button variant="primary" title="Về màn đăng nhập" onPress={() => router.replace('/(auth)')} />
          </> : <>
            <Pressable onPress={() => inputRef.current?.focus()} accessibilityRole="button" accessibilityLabel="Nhập mã xác thực 6 số">
              <View style={styles.otpRow}>
                {Array.from({ length: OTP_LENGTH }).map((_, index) => (
                  <View
                    key={index}
                    style={[
                      styles.otpBox,
                      index < code.length ? styles.otpBoxActive : null,
                      index === code.length ? styles.otpBoxFocused : null,
                    ]}
                  >
                    <Text style={styles.otpDigit}>{code[index] ?? ''}</Text>
                  </View>
                ))}
              </View>
            </Pressable>

            <TextInput
              ref={inputRef}
              value={code}
              onChangeText={(text) => {
                if (retainedCommand || attemptsExceeded) return;
                setCode(text.replace(/\D/g, '').slice(0, OTP_LENGTH));
                setError(null);
              }}
              editable={!retainedCommand && !attemptsExceeded}
              keyboardType="number-pad"
              maxLength={OTP_LENGTH}
              autoFocus
              style={styles.hiddenInput}
              testID="otp-input"
            />

            <Button
              variant="primary"
              title={replayVerify ? 'Kiểm tra yêu cầu xác thực trước' : 'Xác nhận OTP'}
              onPress={handleVerify}
              loading={loading}
              disabled={!isValidReporterOtp(code) || loading || resending || attemptsExceeded || retainedCommand?.kind === 'resend' || verifyRetryAt > now}
            />

            <Button
              variant="text"
              title={cooldown > 0 ? `Gửi lại mã sau ${cooldown}s` : 'Gửi lại mã xác thực'}
              onPress={handleResend}
              disabled={cooldown > 0 || loading || replayVerify}
              loading={resending}
            />
          </>}

          <Button
            variant="text"
            title={intentUnavailable ? 'Quay lại màn phản ánh' : 'Quay lại đăng ký'}
            onPress={() => intentUnavailable ? router.replace(REPORTER_HOME) : router.back()}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
  },
  flex: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.screenMargin,
  },
  logoImage: {
    width: 72,
    height: 72,
    alignSelf: 'center',
  },
  titleBlock: {
    alignItems: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.xl,
  },
  title: {
    color: colors.brandGold,
    textAlign: 'center',
  },
  subtitle: {
    color: colors.secondary,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  otpRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  otpBox: {
    flex: 1,
    maxWidth: 46,
    height: 56,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpBoxActive: {
    borderColor: colors.primary,
  },
  otpBoxFocused: {
    borderWidth: 2,
    borderColor: colors.primary,
  },
  otpDigit: {
    ...typography.titleLg,
    color: colors.onSurface,
  },
  hiddenInput: {
    ...typography.titleLg,
    color: 'transparent',
    position: 'absolute',
    opacity: 0,
    height: 1,
    width: 1,
  },
  devHint: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  devHintText: {
    color: colors.secondary,
    textAlign: 'center',
  },
  quickFillBtn: {
    marginTop: 4,
    paddingVertical: 4,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: 'rgba(201,162,39,0.15)',
    borderWidth: 1,
    borderColor: colors.brandGold,
  },
  quickFillBtnPressed: {
    backgroundColor: 'rgba(201,162,39,0.3)',
  },
  quickFillText: {
    ...typography.caption,
    color: colors.primaryDark,
    fontWeight: '700',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  error: {
    color: colors.error,
    flex: 1,
  },
});
