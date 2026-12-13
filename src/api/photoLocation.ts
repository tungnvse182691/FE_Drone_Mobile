import { useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Location from 'expo-location';
import { hasUsableCoordinate } from '../types/position';
import type { PhotoGps } from '../utils/photoGps';

export type TimedPhotoLocation = PhotoGps & { timestamp: number };

// A fix belongs to this preview only and must have been acquired near the shutter.
const MAX_SHUTTER_FIX_AGE_MS = 5000;
export function locationAtShutter(fix: TimedPhotoLocation | null, shutterAt: number): TimedPhotoLocation | null {
  return fix && fix.timestamp <= shutterAt && shutterAt - fix.timestamp <= MAX_SHUTTER_FIX_AGE_MS ? fix : null;
}

export function watchPhotoLocation(onFix: (fix: TimedPhotoLocation | null) => void, isCurrent: () => boolean,
  { mayShowUserSettingsDialog = true, initialWaitMs = 12000 } = {}): () => void {
  const startedAt = Date.now();
  let active = true;
  let subscription: Location.LocationSubscription | undefined;
  let latest = -Infinity;
  const current = () => active && isCurrent();
  const stop = () => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    subscription?.remove();
  };
  const unavailable = () => { if (current()) onFix(null); stop(); };
  const timer = setTimeout(() => { if (current()) onFix(null); }, initialWaitMs);
  void (async () => {
    try {
      if (!current()) return stop();
      let permission = await Location.getForegroundPermissionsAsync();
      if (!current()) return stop();
      if (permission.status !== 'granted') permission = await Location.requestForegroundPermissionsAsync();
      if (!current() || permission.status !== 'granted') return unavailable();
      if (!mayShowUserSettingsDialog && Location.hasServicesEnabledAsync && !await Location.hasServicesEnabledAsync()) return unavailable();
      if (!current()) return stop();
      const created = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog,
        timeInterval: 1000, distanceInterval: 0 }, result => {
        if (!current()) return stop();
        const { timestamp, coords: { latitude, longitude, accuracy } } = result;
        if (!Number.isFinite(timestamp) || timestamp < startedAt || timestamp <= latest || timestamp > Date.now() ||
            !hasUsableCoordinate(latitude, longitude)) return;
        latest = timestamp;
        clearTimeout(timer);
        onFix({ timestamp, latitude, longitude,
          accuracyMeters: typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null });
      }, unavailable);
      if (current()) subscription = created; else created.remove();
    } catch { unavailable(); }
  })();
  return stop;
}

/** The Reporter primary uses the latest preview fix. Closing, blur and background discard it. */
export function useReporterPhotoLocation(enabled: boolean, key: string, bindScope: () => () => boolean) {
  const bind = useRef(bindScope);
  bind.current = bindScope;
  const sample = useRef<{ key: string; fix: TimedPhotoLocation; isCurrent: () => boolean } | null>(null);
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    const isCurrent = bind.current();
    let stop: (() => void) | undefined;
    const onState = (state: string | null | undefined) => {
      if (state === 'active' && stop) return;
      stop?.(); stop = undefined; sample.current = null;
      if (state !== 'active' || !isCurrent()) return;
      stop = watchPhotoLocation(fix => { sample.current = fix ? { key, fix, isCurrent } : null; }, isCurrent);
    };
    const lifecycle = AppState.addEventListener('change', onState);
    onState(AppState.currentState);
    return () => { stop?.(); sample.current = null; lifecycle.remove(); };
  }, [enabled, key]));
  return (shutterAt: number): PhotoGps | null => {
    const current = sample.current;
    const fix = enabled && AppState.currentState === 'active' && current?.key === key && current.isCurrent()
      ? locationAtShutter(current.fix, shutterAt) : null;
    return fix ? { latitude: fix.latitude, longitude: fix.longitude, accuracyMeters: fix.accuracyMeters } : null;
  };
}
