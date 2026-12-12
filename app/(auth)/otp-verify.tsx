import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../../src/components/Button';
import { AuthNotice } from '../../src/components/AuthNotice';
import { radius, spacing, warmTypography as typography, type RoadGuardTheme } from '../../src/design-tokens';
import { useRoadGuardTheme } from '../../src/hooks/useRoadGuardTheme';
import { AppHeader } from '../../src/components/AppHeader';
import { StatusBar } from 'expo-status-bar';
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
import { bareClient } from '../../src/api/client';
import { captureAuthFailure } from '../../src/api/authRateLimit';
import { useAuthCooldown } from '../../src/hooks/useAuthCooldown';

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
  const { colors, header } = useRoadGuardTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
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
  const clock = useRef({ wall: Date.now(), monotonic: globalThis.performance?.now() ?? 0, latest: Date.now() });
  const currentTime = useCallback(() => {
    const { wall, monotonic, latest } = clock.current;
    const time = Math.max(latest, session?.now() ?? Date.now(), wall + (globalThis.performance?.now() ?? 0) - monotonic);
    clock.current.latest = time;
    return time;
  }, [session]);
  const cooldown = useAuthCooldown(['verify','resend'], !blocked ? window?.expiresAtMs ?? 0 : 0, currentTime);
  const { now, refresh } = cooldown;
  const verifyWait = cooldown.seconds('verify');
  const busy = useRef(false);
  const active = useRef(true);
  const generation = useRef(0);
  const inputRef = useRef<TextInputInstance>(null);

  useFocusEffect(useCallback(() => {
    active.current = true;
    generation.current++;
    refresh();
    return () => { active.current = false; generation.current++; };
  }, [refresh, intentId]));

  const captureAttempt = () => {
    const capturedGeneration = generation.current;
    return () => active.current && generation.current === capturedGeneration && getRegistrationRecovery() === session;
  };

  useEffect(() => {
    const retained = pendingOtp?.scope === commandScope ? pendingOtp : null;
    setCommand(retained);
    setCode(retained?.kind === 'verify' ? retained.code : '');
    setAttemptsExceeded(false);
    setError(null);
    refresh();
    if (session && !session.end && getRegistrationRecovery() === session && useAuthStore.getState().status !== 'OTP_PENDING') beginOtp();
  }, [session, commandScope, beginOtp, refresh]);

  const expired = !!window && now >= window.expiresAtMs;
  const intentUnavailable = !window || expired || !!blocked;
  const retainedCommand = command?.scope === commandScope ? command : null;
  const replayVerify = retainedCommand?.kind === 'verify';

  const updateCommand = (next: OtpCommand | null) => {
    if (next || pendingOtp?.scope === commandScope) pendingOtp = next;
    setCommand(next);
  };

  const onProblem = (err: unknown, request: OtpCommand, retrying: boolean) => {
    const time = Math.ceil(currentTime());
    const problem = reporterOtpProblem(err, time);
    refresh();
    setError(problem.message);
    if (problem.kind === 'rate') {
      // A fresh 429 was rejected before processing. An earlier uncertain command still needs exact replay.
      if (!retrying) updateCommand(null);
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
    refresh();
    if (busy.current || inFlightOtp?.scope === commandScope || !active.current || !session || !window ||
        getRegistrationRecovery() !== session || blocked || retainedCommand?.kind === 'resend' || cooldown.blocked('verify') ||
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
    const environment = bareClient.defaults.baseURL;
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
      captureAuthFailure('verify', environment, err);
      if (!replayVerify && reporterOtpProblem(err).kind === 'rate' && pendingOtp === request) pendingOtp = null;
      if (isCurrent()) onProblem(err, request, replayVerify);
      else settleTerminalProblem(session, err);
    } finally {
      if (inFlightOtp === request) inFlightOtp = null;
      busy.current = false;
      if (active.current) setLoading(false);
    }
  };

  const handleResend = async () => {
    const time = currentTime();
    refresh();
    if (busy.current || inFlightOtp?.scope === commandScope || !active.current || !session || !window ||
        getRegistrationRecovery() !== session || blocked || replayVerify || time >= window.expiresAtMs ||
        time < window.resendAtMs || cooldown.blocked('resend')) return;

    busy.current = true;
    setResending(true);
    setError(null);
    const isCurrent = captureAttempt();
    const environment = bareClient.defaults.baseURL;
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
      captureAuthFailure('resend', environment, err);
      if (!retainedCommand && reporterOtpProblem(err).kind === 'rate' && pendingOtp === request) pendingOtp = null;
      if (isCurrent()) onProblem(err, request, retainedCommand !== null);
      else settleTerminalProblem(session, err);
    } finally {
      if (inFlightOtp === request) inFlightOtp = null;
      busy.current = false;
      if (active.current) setResending(false);
    }
  };

  const expirySeconds = window ? Math.max(0, Math.ceil((window.expiresAtMs - now) / 1000)) : 0;
  const resendWait = Math.max(cooldown.seconds('resend'), window ? Math.max(0,Math.ceil((window.resendAtMs - now)/1000)) : 0);
  const expiryLabel = `${Math.floor(expirySeconds / 60)}:${String(expirySeconds % 60).padStart(2, '0')}`;
  const notice = blocked ? session?.notice : expired ? [EXPIRED_WINDOW, error].filter(Boolean).join(' ') : error ?? (window ? null : INVALID_WINDOW);
  const reopenRegistration = () => router.replace({ pathname: AUTH_REGISTER, params: { otpRecovery: '1' } });
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: header.background }]} edges={["top", "left", "right"]}>
      <StatusBar style="light" />
      <AppHeader subtitle="" showProfile={false} />
      <SafeAreaView edges={["bottom"]} style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.titleBlock}>
            <Text accessibilityRole="header" style={[typography.headlineLg, styles.title]}>Xác thực email</Text>
            <Text style={[typography.caption, styles.subtitle]}>
              {intentUnavailable ? 'Kiểm tra trạng thái phiên xác thực bên dưới.' :
                `Kiểm tra email ${email || 'của bạn'} để lấy mã xác thực 6 số.`}
            </Text>
            {!intentUnavailable && <Text style={[typography.caption, styles.subtitle]}>Mã còn hiệu lực {expiryLabel}</Text>}
          </View>

          {notice ? <AuthNotice message={notice} waiting={verifyWait > 0 || cooldown.seconds('resend') > 0} /> : null}

          {intentUnavailable ? <>
            {expired && !blocked && replayVerify &&
              <Button appearance="warm" variant="primary" title={verifyWait > 0 ? `Thử lại sau ${verifyWait} giây` : 'Kiểm tra yêu cầu xác thực trước'} onPress={handleVerify} loading={loading} disabled={verifyWait > 0} />}
            {blocked !== 'consumed' &&
              <Button appearance="warm" variant="primary" title="Đăng ký lại" onPress={reopenRegistration} disabled={loading || resending} />}
            <Button appearance="warm" variant="secondary" title="Về màn đăng nhập" onPress={() => router.replace('/(auth)')} />
          </> : <>
            <View style={styles.otpField}>
              <View style={styles.otpRow} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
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
              caretHidden
              selectTextOnFocus
              style={styles.hiddenInput}
              testID="otp-input"
              accessibilityLabel="Mã xác thực 6 số"
              textContentType="oneTimeCode"
            />
            </View>

            <Button appearance="warm"
              variant="primary"
              title={verifyWait > 0 ? `Thử lại sau ${verifyWait} giây` : replayVerify ? 'Kiểm tra yêu cầu xác thực trước' : 'Xác nhận OTP'}
              onPress={handleVerify}
              loading={loading}
              disabled={!isValidReporterOtp(code) || loading || resending || attemptsExceeded || retainedCommand?.kind === 'resend' || verifyWait > 0}
            />

            <Button appearance="warm"
              variant="text"
              title={resendWait > 0 ? `Gửi lại sau ${resendWait} giây` : 'Gửi lại mã xác thực'}
              onPress={handleResend}
              disabled={resendWait > 0 || loading || replayVerify}
              loading={resending}
            />
          </>}

          <Button appearance="warm"
            variant="text"
            title={intentUnavailable ? 'Quay lại màn phản ánh' : 'Quay lại đăng ký'}
            onPress={() => intentUnavailable ? router.replace(REPORTER_HOME) : router.back()}
          />
        </ScrollView>
      </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaView>
  );
}

const createStyles = (colors: RoadGuardTheme['colors']) => StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
  },
  flex: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    width: '100%', maxWidth: 480, alignSelf: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.screenMargin,
    paddingVertical: spacing.md,
  },
  titleBlock: {
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  title: {
    color: colors.neutral,
    textAlign: 'left',
  },
  subtitle: {
    color: colors.secondary,
    textAlign: 'left',
    marginTop: spacing.xs,
  },
  otpField: {
    marginBottom: spacing.sm,
  },
  otpRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  otpBox: {
    flex: 1,
    maxWidth: 46,
    minHeight: 56,
    paddingVertical: 8,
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
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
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
