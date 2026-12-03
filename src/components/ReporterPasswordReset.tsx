import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View, type TextInputInstance } from 'react-native';
import { Button } from './Button';
import { InputField } from './InputField';
import { warmTypography as typography, warmColors as colors, spacing } from '../design-tokens';
import { AuthNotice } from './AuthNotice';
import { useAuthStore } from '../store/auth';
import { bareClient } from '../api/client';
import { clearResetReporterSession, confirmReporterReset, REPORTER_RESET_ACK, reporterResetError, requestReporterReset } from '../api/reporterPasswordReset';

/** Memory-only form. Unmount on dismissal, blur, role/session change. */
export function ReporterPasswordReset({ onComplete }: { onComplete: () => void }) {
  const [email, setEmail] = useState(''), [otp, setOtp] = useState(''), [password, setPassword] = useState('');
  const [requested, setRequested] = useState(false), [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false), [seconds, setSeconds] = useState(0), [invalid, setInvalid] = useState(false);
  const [submitted, setSubmitted] = useState(false), [showPassword, setShowPassword] = useState(false);
  const emailRef = useRef<TextInputInstance>(null), otpRef = useRef<TextInputInstance>(null), passwordRef = useRef<TextInputInstance>(null);
  const emailError = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.trim().length > 254 ? 'Vui lòng nhập email hợp lệ.' : undefined;
  const otpError = !/^[0-9]{6}$/.test(otp) ? 'Nhập đủ 6 chữ số trong mã mới nhất.' : undefined;
  const passwordError = !password.trim() || password.length > 1024 ? 'Nhập mật khẩu mới (tối đa 1024 ký tự).' : undefined;
  const lock = useRef(false), alive = useRef(true), invalidated = useRef(false);
  const initial = useRef(useAuthStore.getState()), environment = useRef(bareClient.defaults.baseURL);
  const valid = () => alive.current && !invalidated.current && initial.current.user === useAuthStore.getState().user &&
    initial.current.token === useAuthStore.getState().token && initial.current.status === useAuthStore.getState().status && environment.current === bareClient.defaults.baseURL;
  useEffect(() => {
    alive.current = true;
    const unsubscribe = useAuthStore.subscribe(() => {
      if (!valid()) { invalidated.current = true; setInvalid(true); setOtp(''); setPassword(''); setEmail(''); setMessage('Phiên đã thay đổi. Đóng rồi mở lại khôi phục mật khẩu.'); }
    });
    return () => { alive.current = false; unsubscribe(); };
  }, []);
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds(s => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  const run = async (confirm: boolean) => {
    if (lock.current || !valid() || (!confirm && seconds > 0)) return;
    setSubmitted(true);
    if (emailError || (confirm && (otpError || passwordError))) {
      (emailError ? emailRef : otpError ? otpRef : passwordRef).current?.focus();
      return;
    }
    lock.current = true; setBusy(true); setMessage('');
    if (!confirm) setSeconds(60);
    try {
      if (confirm) await confirmReporterReset(email, otp, password);
      else await requestReporterReset(email);
      if (!valid()) return;
      if (confirm) {
        setOtp(''); setPassword('');
        clearResetReporterSession(useAuthStore.getState(), initial.current, email);
        onComplete();
      } else {
        setRequested(true);
        setSubmitted(false);
        setOtp('');
        setPassword('');
        setMessage(REPORTER_RESET_ACK);
      }
    } catch (error) {
      if (!valid()) return;
      const status = (error as { response?: { status?: number } }).response?.status;
      if (!confirm && status === 400) setSeconds(0);
      setMessage(reporterResetError(error, confirm ? 'confirm' : 'request'));
    }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  };
  return <View style={{ gap: spacing.md }}>
    <Text style={typography.caption}>Chỉ người phản ánh được tự khôi phục mật khẩu. Nhân viên vui lòng liên hệ quản trị viên.</Text>
    <InputField appearance="warm" inputRef={emailRef} error={submitted ? emailError : undefined} label="Email người phản ánh" value={email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
      onChangeText={value => { if (!busy && !invalid && !requested) setEmail(value); }} />
    {requested ? <>
      <InputField appearance="warm" inputRef={otpRef} error={submitted ? otpError : undefined} label="Mã đặt lại mật khẩu" value={otp} keyboardType="number-pad" autoCorrect={false} onChangeText={value => { if (!busy && !invalid) setOtp(value.replace(/[^0-9]/g, '').slice(0, 6)); }} />
      <InputField appearance="warm" inputRef={passwordRef} error={submitted ? passwordError : undefined} label="Mật khẩu mới" value={password} secureTextEntry={!showPassword} autoCorrect={false} onChangeText={value => { if (!busy && !invalid) setPassword(value); }}
        trailingAction={<Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} onPress={() => setShowPassword(value => !value)} style={{ minWidth: 48, minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.sm }}><Text style={{ ...typography.labelLg, color: colors.accentText }}>{showPassword ? 'Ẩn' : 'Hiện'}</Text></Pressable>} />
      <Button appearance="warm" variant="primary" title="Đổi mật khẩu" onPress={() => void run(true)} disabled={busy || invalid} loading={busy} />
      <Text style={typography.caption}>Dùng mã mới nhất trong email. Máy chủ quyết định thời hạn và giới hạn thử mã.</Text>
    </> : null}
    {message ? <AuthNotice message={message} /> : null}
    <Button appearance="warm" variant={requested ? 'secondary' : 'primary'} title={seconds > 0 ? `Gửi lại sau ${seconds}s` : requested ? 'Gửi mã mới' : 'Gửi mã OTP'} onPress={() => void run(false)} disabled={busy || invalid || seconds > 0} />
    {requested ? <Button appearance="warm" variant="text" title="Đổi email" disabled={busy || invalid || seconds > 0} onPress={() => { setRequested(false); setSubmitted(false); setOtp(''); setPassword(''); setMessage(''); }} /> : null}
  </View>;
}
