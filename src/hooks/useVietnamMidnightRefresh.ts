import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Presentation/boundary helper only: YYYY-MM-DD in Asia/Ho_Chi_Minh (UTC+07:00). Never send to BE as wire timestamp. */
export function vietnamDayKey(nowMs: number = Date.now()): string {
  const shifted = new Date(nowMs + VN_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Milliseconds until the next 00:00:01 in UTC+07:00 (bounded >= 1s). */
export function msUntilNextVietnamMidnight(nowMs: number = Date.now()): number {
  const vnNow = nowMs + VN_OFFSET_MS;
  const elapsedInDay = ((vnNow % DAY_MS) + DAY_MS) % DAY_MS;
  return Math.max(1000, DAY_MS - elapsedInDay + 1000);
}

/**
 * B08/B09: Trigger list/permission refresh when crossing 00:00 Vietnam time (UTC+07:00)
 * or returning to foreground (`AppState === 'active'`).
 */
export function useVietnamMidnightRefresh(enabled: boolean, onRefresh: () => void): void {
  const callbackRef = useRef(onRefresh);
  callbackRef.current = onRefresh;
  const lastDayRef = useRef<string>(vietnamDayKey());

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = () => {
      if (disposed) return;
      timer = setTimeout(() => {
        if (disposed) return;
        lastDayRef.current = vietnamDayKey();
        callbackRef.current();
        schedule();
      }, msUntilNextVietnamMidnight());
      if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
        (timer as { unref?: () => void }).unref?.();
      }
    };
    schedule();

    const sub = AppState.addEventListener?.('change', (state) => {
      if (disposed || state !== 'active') return;
      const currentDay = vietnamDayKey();
      if (currentDay !== lastDayRef.current) {
        lastDayRef.current = currentDay;
      }
      callbackRef.current();
    });

    return () => {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
      sub?.remove?.();
    };
  }, [enabled]);
}
