import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { bareClient } from '../api/client';
import { authCooldownRevision, authCooldownUntil, subscribeAuthCooldown, type AuthAction } from '../api/authRateLimit';

/** One deadline clock per screen, shared by its actions and any OTP business deadline. */
export function useAuthCooldown(actions: readonly AuthAction[], extraDeadline = 0, currentTime: () => number = Date.now) {
  useSyncExternalStore(subscribeAuthCooldown, authCooldownRevision, authCooldownRevision);
  const [, update] = useState(0);
  const refresh = useCallback(() => update(value => value + 1), []);
  const environment = bareClient.defaults.baseURL;
  const now = currentTime();
  const until = Math.max(extraDeadline, ...actions.map(action => authCooldownUntil(action, environment)));
  const ticking = until > now;
  useEffect(() => {
    if (!ticking) return;
    let mounted = true;
    const tick = () => { if (mounted) update(value => value + 1); };
    const timer = setInterval(tick, 1000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') tick(); });
    return () => { mounted = false; clearInterval(timer); subscription.remove(); };
  }, [until, ticking, environment]);
  return {
    now,
    refresh,
    seconds: (action: AuthAction) => Math.max(0, Math.ceil((authCooldownUntil(action, environment) - now) / 1000)),
    blocked: (action: AuthAction) => authCooldownUntil(action, environment) > currentTime(),
  };
}
