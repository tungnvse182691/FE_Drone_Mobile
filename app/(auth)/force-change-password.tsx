import { useEffect, useRef, useState } from 'react';
import {
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Button } from '../../src/components/Button';
import { InputField } from '../../src/components/InputField';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import {
  changePasswordReal, forcedChangePasswordReal, passwordValidationMessage,
  passwordFailureMessage, passwordSessionIdentity, preparePasswordAttempt, type PasswordAttempt,
} from '../../src/api/authApi';
import { useAuthStore } from '../../src/store/auth';

export default function ForceChangePasswordScreen() {
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const oldRef = useRef<TextInputInstance>(null), newRef = useRef<TextInputInstance>(null), confirmRef = useRef<TextInputInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const fieldErrors = {
    old: !oldPassword.trim() ? 'Vui lòng nhập mật khẩu hiện tại.' : oldPassword.length > 1024 ? 'Mật khẩu tối đa 1024 ký tự.' : undefined,
    next: !newPassword.trim() ? 'Vui lòng nhập mật khẩu mới.' : newPassword.length < 6 || newPassword.length > 1024 ? 'Mật khẩu cần từ 6 đến 1024 ký tự.' : newPassword === oldPassword ? 'Mật khẩu mới phải khác mật khẩu hiện tại.' : undefined,
    confirm: !confirmPassword ? 'Vui lòng xác nhận mật khẩu mới.' : confirmPassword !== newPassword ? 'Mật khẩu xác nhận chưa khớp.' : undefined,
  };

  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const status = useAuthStore((state) => state.status);
  const forcedUsername = useAuthStore((state) => state.forcedChangeUsername);
  const attempt = useRef<PasswordAttempt | null>(null);
  const busy = useRef(false);
  const logout = useAuthStore((state) => state.logout);
  const router = useRouter();

  const hasSession = !!user && !!token && (status === 'AUTHENTICATED' || status === 'REFRESHING');
  const isForced = user?.must_change_password === true || !!forcedUsername;

  const revealInput = () => {
    const input = [oldRef.current, newRef.current, confirmRef.current].find(field => field?.isFocused());
    if (input) {
      scrollRef.current?.scrollResponderScrollNativeHandleToKeyboard(input, spacing.lg, true);
    }
  };
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', revealInput);
    return () => show.remove();
  }, []);

  const handleChangePassword = async () => {
    if (busy.current) return;
    const validation = passwordValidationMessage(oldPassword, newPassword, confirmPassword);
    if (validation) {
      setSubmitted(true); setError(null);
      (fieldErrors.old ? oldRef : fieldErrors.next ? newRef : confirmRef).current?.focus();
      return;
    }
    if (!hasSession && !forcedUsername) {
      setError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
      return;
    }
    const identity = passwordSessionIdentity(token);
    if (hasSession && !identity) { setError('Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.'); return; }
    const snapshot = { identity, userId: user?.id, forcedUsername };
    const stillOwnsForm = () => {
      const current = useAuthStore.getState();
      return passwordSessionIdentity(current.token) === snapshot.identity && current.user?.id === snapshot.userId &&
        current.forcedChangeUsername === snapshot.forcedUsername;
    };
    busy.current = true;
    setLoading(true);
    setError(null);
    const command = preparePasswordAttempt(attempt.current, {
      identity: hasSession ? identity! : forcedUsername!, mode: hasSession ? 'session' : 'forced',
      username: hasSession ? user!.phone_or_email : forcedUsername!,
      currentPassword: oldPassword, newPassword, confirmPassword,
    });
    attempt.current = command;
    try {
      if (command.mode === 'session') {
        await changePasswordReal(token!, command.currentPassword, command.newPassword, command.key);
      } else {
        await forcedChangePasswordReal({
          username: command.username, currentPassword: command.currentPassword,
          newPassword: command.newPassword, confirmPassword: command.confirmPassword, operationId: command.key,
        });
      }
      attempt.current = null;
      setOldPassword(''); setNewPassword(''); setConfirmPassword('');
      if (!stillOwnsForm()) return;
      // Candidate3 revokes sessions/security stamp on either password mutation.
      logout();
      router.replace({ pathname: '/(auth)', params: { passwordChanged: '1' } });
    } catch (caught) {
      if (stillOwnsForm()) setError(passwordFailureMessage(caught));
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <SafeAreaView style={styles.flex} edges={isForced ? ['top', 'left', 'right', 'bottom'] : ['left', 'right', 'bottom']}>
        <StatusBar style="dark" />
        {!isForced && (
          <SafeAreaView edges={['top']} style={styles.header}>
            <Pressable
              style={styles.backButton}
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
            >
              <MaterialIcons name="arrow-back" size={24} color={colors.neutral} />
            </Pressable>
          </SafeAreaView>
        )}
        <ScrollView ref={scrollRef} onLayout={revealInput} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Image
            source={require('../../assets/logo_hoanghai_icon.png')}
            style={styles.logoImage}
            resizeMode="contain"
          />
          <Text style={[typography.titleMd, styles.brand]}>BÊ TÔNG HOÀNG HẢI</Text>
          <Text style={[typography.headlineLg, styles.title]}>Đổi mật khẩu</Text>
          <Text style={[typography.caption, styles.subtitle]}>
            {isForced
              ? 'Bạn phải đổi mật khẩu trước khi sử dụng ứng dụng'
              : 'Nhập mật khẩu hiện tại và mật khẩu mới để cập nhật'}
          </Text>

          <View style={styles.form}>
            <InputField appearance="warm"
              inputRef={oldRef} error={submitted ? fieldErrors.old : undefined}
              label="Mật khẩu cũ"
              value={oldPassword}
              onChangeText={setOldPassword}
              onFocus={revealInput}
              placeholder="Mật khẩu cũ"
              secureTextEntry={!showPassword}
            />
            <InputField appearance="warm"
              inputRef={newRef} error={submitted ? fieldErrors.next : undefined}
              label="Mật khẩu mới"
              value={newPassword}
              onChangeText={setNewPassword}
              onFocus={revealInput}
              placeholder="Mật khẩu mới"
              secureTextEntry={!showPassword}
            />
            <Text style={[typography.caption, styles.hintText]}>Tối thiểu 6 ký tự</Text>
            <InputField appearance="warm"
              inputRef={confirmRef} error={submitted ? fieldErrors.confirm : undefined}
              label="Xác nhận mật khẩu mới"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              onFocus={revealInput}
              placeholder="Xác nhận mật khẩu mới"
              secureTextEntry={!showPassword}
            />

            <Pressable
              style={styles.showPasswordRow}
              onPress={() => setShowPassword((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            >
              <MaterialIcons
                name={showPassword ? 'visibility-off' : 'visibility'}
                size={18}
                color={colors.secondary}
              />
              <Text style={[typography.caption, styles.showPasswordText]}>
                {showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              </Text>
            </Pressable>

            {error ? <Text style={[typography.caption, styles.error]}>{error}</Text> : null}
            <Button appearance="warm"
              variant="primary"
              title="Đổi mật khẩu"
              onPress={handleChangePassword}
              loading={loading}
            />
            <Button appearance="warm"
              variant="secondary"
              title={isForced ? 'Hủy & Quay lại Đăng nhập' : 'Quay lại'}
              onPress={() => {
                if (isForced) {
                  logout();
                  router.replace('/(auth)');
                } else {
                  router.back();
                }
              }}
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    </KeyboardAvoidingView>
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
  header: {
    minHeight: 56,
    // SafeAreaView adds the top inset to this padding (once, in this header).
    paddingTop: spacing.sm,
    paddingHorizontal: spacing.screenMargin,
  },
  backButton: {
    minWidth: 48,
    minHeight: 48,
    alignSelf: 'flex-start',
    backgroundColor: colors.surface, borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    flexGrow: 1,
    width: '100%', maxWidth: 480, alignSelf: 'center',
    padding: spacing.screenMargin,
  },
  logoImage: {
    width: 80,
    height: 80,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  brand: {
    color: colors.brandGold,
    textAlign: 'center',
  },
  title: {
    color: colors.neutral,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  subtitle: {
    color: colors.secondary,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
  },
  form: {
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: 22, padding: spacing.md, gap: spacing.sm,
  },
  hintText: {
    color: colors.secondary,
    marginTop: -4,
  },
  showPasswordRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
  showPasswordText: {
    color: colors.secondary,
  },
  error: {
    color: colors.error,
  },
});
