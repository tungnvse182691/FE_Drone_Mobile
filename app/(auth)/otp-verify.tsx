import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { parseOtpExpiry, reporterOtpProblem, routeOtpDeadline } from '../../src/api/reporterOtp';
import { useReporterStore } from '../../src/store/reporter';
import { buildUserFromActor, useAuthStore } from '../../src/store/auth';
import { isValidReporterOtp, isReporterSession } from '../../src/api/uploads';
import { bareClient } from '../../src/api/client';
import { RoleCode } from '../../src/types/enums';
import { AUTH_REGISTER, REPORTER_HOME } from '../../src/constants/routes';
import { uuidv4 } from '../../src/utils/uuid';
import { clearCommandKey, getOrCreateCommandKey } from '../../src/api/idempotency';

const OTP_LENGTH = 6;
const INVALID_WINDOW = 'Chưa xác nhận được thời hạn mã. Vui lòng đăng ký lại.';
const EXPIRED_WINDOW = 'Mã xác thực đã hết hạn. Hãy đăng ký lại bằng email và mật khẩu ban đầu.';

type OtpRoute = {
  intentId?: string;
  email?: string;
  expiresAt?: string;
  expiresAtMs?: string;
  resendAtMs?: string;
};

function readWindow(params: OtpRoute) {
  const expiry = parseOtpExpiry(params.expiresAt);
  const expiresAtMs = routeOtpDeadline(params.expiresAtMs);
  const resendAtMs = routeOtpDeadline(params.resendAtMs);
  if (typeof params.intentId !== 'string' || !params.intentId || expiry === null ||
      expiresAtMs === null || resendAtMs === null) return null;
  return { intentId: params.intentId, expiry, expiresAtMs, resendAtMs };
}

type OtpCommand = { scope: string; key: string } & (
  { kind: 'verify'; code: string } | { kind: 'resend' }
);

// One unresolved OTP command in this process. Never persist OTP or put it in route params.
let pendingOtp: OtpCommand | null = null;

export default function OtpVerifyScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<OtpRoute>();
  const { intentId, expiresAt, expiresAtMs, resendAtMs } = params;
  const email = typeof params.email === 'string' ? params.email : '';

  const markVerified = useReporterStore((state) => state.markVerified);
  const beginOtp = useAuthStore((state) => state.beginOtp);
  const markOtpVerified = useAuthStore((state) => state.markOtpVerified);
  const login = useAuthStore((state) => state.login);

  const [window, setWindow] = useState(() => readWindow(params));
  const environment = bareClient.defaults.baseURL;
  const commandScope = window ? JSON.stringify([environment, window.intentId, window.expiry]) : '';
  const [command, setCommand] = useState<OtpCommand | null>(() => pendingOtp?.scope === commandScope ? pendingOtp : null);
  const [code, setCode] = useState(() => command?.kind === 'verify' ? command.code : '');
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<'missing' | 'consumed' | 'expired' | null>(null);
  const [attemptsExceeded, setAttemptsExceeded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [retryAt, setRetryAt] = useState(0);
  const [verifyRetryAt, setVerifyRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const clock = useRef({ wall: now, monotonic: globalThis.performance?.now() ?? 0, latest: now });
  const currentTime = useCallback(() => {
    const { wall, monotonic, latest } = clock.current;
    const time = Math.max(latest, Date.now(), wall + (globalThis.performance?.now() ?? 0) - monotonic);
    clock.current.latest = time;
    return time;
  }, []);
  const busy = useRef(false);
  const active = useRef(true);
  const generation = useRef(0);
  const inputRef = useRef<TextInputInstance>(null);

  useFocusEffect(useCallback(() => {
    active.current = true;
    generation.current++;
    const unsubscribe = useAuthStore.subscribe?.(() => { generation.current++; });
    return () => { active.current = false; generation.current++; unsubscribe?.(); };
  }, [intentId, expiresAt, expiresAtMs, resendAtMs, environment]));

  const captureAttempt = () => {
    const capturedGeneration = generation.current;
    const { token, user, status } = useAuthStore.getState();
    return () => {
      const live = useAuthStore.getState();
      return active.current && generation.current === capturedGeneration &&
        bareClient.defaults.baseURL === environment && live.token === token &&
        live.user?.id === user?.id && live.status === status;
    };
  };

  useEffect(() => {
    const next = readWindow({ intentId, expiresAt, expiresAtMs, resendAtMs });
    const scope = next ? JSON.stringify([environment, next.intentId, next.expiry]) : '';
    const retained = pendingOtp?.scope === scope ? pendingOtp : null;
    setWindow(next);
    setCommand(retained);
    setCode(retained?.kind === 'verify' ? retained.code : '');
    setBlocked(null);
    setAttemptsExceeded(false);
    setRetryAt(0);
    setVerifyRetryAt(0);
    setError(null);
    setNow(currentTime());
    if (next && !useAuthStore.getState().token) beginOtp();
  }, [intentId, expiresAt, expiresAtMs, resendAtMs, environment, beginOtp, currentTime]);

  const expired = window !== null && now >= window.expiresAtMs;
  const intentUnavailable = !window || expired || blocked !== null;
  const retainedCommand = command?.scope === commandScope ? command : null;
  const resendKeyScope = `reporter:resend:${commandScope}`;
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
    if (request.kind === 'resend') clearCommandKey(resendKeyScope);
    if (problem.kind === 'attempts') {
      setAttemptsExceeded(true);
      inputRef.current?.blur();
    }
    if (problem.kind === 'expired' || problem.kind === 'consumed' || problem.kind === 'missing') {
      setBlocked(problem.kind);
      inputRef.current?.blur();
      setCode('');
    }
  };

  const handleVerify = async () => {
    const time = currentTime();
    setNow(time);
    if (busy.current || !active.current || !window || blocked || retainedCommand?.kind === 'resend' || verifyRetryAt > time ||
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
      clearCommandKey(resendKeyScope);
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
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  const handleResend = async () => {
    const time = currentTime();
    setNow(time);
    if (busy.current || !active.current || !window || blocked || replayVerify || time >= window.expiresAtMs ||
        time < Math.max(window.resendAtMs, retryAt)) return;

    busy.current = true;
    setResending(true);
    setError(null);
    const isCurrent = captureAttempt();
    const request: OtpCommand = retainedCommand ?? { kind: 'resend', scope: commandScope, key: getOrCreateCommandKey(resendKeyScope) };
    updateCommand(request);
    try {
      const response = await resendReporterOtpReal(window.intentId, request.key);
      if (!isCurrent()) return;
      const expiry = parseOtpExpiry(response.expiresAt);
      if (expiry === null || expiry <= window.expiry) {
        setError('Phản hồi gửi lại không xác nhận mã mới. Vui lòng kiểm tra lại yêu cầu này.');
        return;
      }
      updateCommand(null);
      clearCommandKey(resendKeyScope);
      setWindow({ intentId: response.intentId, expiry, expiresAtMs: response.expiresAtMs, resendAtMs: response.resendAtMs });
      router.setParams({
        expiresAt: response.expiresAt,
        expiresAtMs: String(response.expiresAtMs),
        resendAtMs: String(response.resendAtMs),
      });
      setRetryAt(0);
      setAttemptsExceeded(false);
      setCode('');
      if (response.expiresAtMs > currentTime()) inputRef.current?.focus();
    } catch (err) {
      if (isCurrent()) onProblem(err, request, retainedCommand !== null);
    } finally {
      busy.current = false;
      setResending(false);
    }
  };

  const expirySeconds = window ? Math.max(0, Math.ceil((window.expiresAtMs - now) / 1000)) : 0;
  const cooldown = window ? Math.max(0, Math.ceil((Math.max(window.resendAtMs, retryAt) - now) / 1000)) : 0;
  const expiryLabel = `${Math.floor(expirySeconds / 60)}:${String(expirySeconds % 60).padStart(2, '0')}`;
  const notice = blocked ? error : expired ? [EXPIRED_WINDOW, error].filter(Boolean).join(' ') : error ?? (window ? null : INVALID_WINDOW);
  const recovery = () => router.replace({ pathname: AUTH_REGISTER, params: { otpRecovery: '1', recoveryEmail: email } });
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
              <Button variant="primary" title="Đăng ký lại" onPress={recovery} disabled={loading || resending} />}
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
            title="Quay lại màn phản ánh"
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
