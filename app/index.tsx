import { useEffect } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthStore } from '../src/store/auth';
import { ROLE_HOMES } from '../src/constants/routes';
import { spacing } from '../src/design-tokens';
import { useRoadGuardTheme } from '../src/hooks/useRoadGuardTheme';

export default function RootIndex() {
  const { colors } = useRoadGuardTheme();
  const user = useAuthStore((state) => state.user);
  const authReady = useAuthStore((state) => state.authReady);
  // Keep access tokens in memory; RootLayout restores the same server session.
  const token = useAuthStore((state) => state.token);
  const router = useRouter();

  useEffect(() => {
    if (authReady === false) return;
    if (!user || !token) {
      router.replace('/(auth)');
      return;
    }

    if (user.must_change_password) {
      router.replace('/(auth)/force-change-password');
      return;
    }

    const home = ROLE_HOMES[user.role_code];
    router.replace(home ? (home as any) : ('/(auth)' as any));
  }, [authReady, user, token]);

  return (
    <View style={[styles.loading, { backgroundColor: colors.canvas }]}>
      <Image
        source={require('../assets/logo_hoanghai.png')}
        style={styles.loadingLogo}
        resizeMode="contain"
      />
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  loadingLogo: {
    width: 148,
    height: 80,
  },
});
