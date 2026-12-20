import React, { ReactNode, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CameraCapturedPicture, CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { MaterialIcons } from '@expo/vector-icons';
import { GestureDetector, GestureHandlerRootView, usePinchGesture } from 'react-native-gesture-handler';
import { Button } from './Button';
import { locationAtShutter, watchPhotoLocation, type TimedPhotoLocation } from '../api/photoLocation';
import { colors, radius, spacing, typography, warmColors, warmTypography } from '../design-tokens';

interface ViewFinderProps {
  appearance?: 'default' | 'crew';
  active?: boolean;
  taskKey?: string;
  disabled?: boolean;
  disabledReason?: string;
  onCapture: (photo: CameraCapturedPicture, metadata?: CaptureMetadata) => void;
  validateCapture?: (metadata: CaptureMetadata) => string | null;
  /** Crew opt-in; other camera callers keep their existing behavior. */
  freshLocationOnCapture?: boolean;
  onShootingChange?: (shooting: boolean) => void;
  defectType: string;
  showGridGuide?: boolean;
  showReticle?: boolean;
  watermarkContent?: ReactNode;
  hudItems?: ReactNode;
  leftControl?: ReactNode;
  rightControl?: ReactNode;
  flashMode?: 'off' | 'on' | 'auto';
  onCoordsChange?: (coords: Coords | null) => void;
  onLocationStatusChange?: (status: 'locating' | 'ready' | 'unavailable') => void;
  facing?: 'back' | 'front';
  onFacingChange?: (facing: 'back' | 'front') => void;
}

export interface Coords {
  latitude: number;
  longitude: number;
  /** Bán kính sai số GPS (mét, 68%); `null` khi thiết bị không cung cấp. */
  accuracyMeters: number | null;
  source?: string | null;
  acquiredAt?: string | null;
}

export interface CaptureMetadata {
  coordinates: Coords | null;
  capturedAt: string;
}

/** One bounded acquisition. Cleanup suppresses callbacks and further native requests. */
export function watchCaptureLocation(onCoords: (value: Coords | null) => void,
  location: Pick<typeof Location, 'getForegroundPermissionsAsync' | 'requestForegroundPermissionsAsync' | 'getCurrentPositionAsync'> = Location,
  timeoutMs = 12000): () => void {
  let active = true;
  const finish = (value: Coords | null) => {
    if (!active) return;
    active = false; clearTimeout(timer);
    onCoords(value);
  };
  const timer = setTimeout(() => finish(null), timeoutMs);
  const receive = (result: Location.LocationObject) => {
    if (!active) return;
    const { latitude, longitude, accuracy } = result.coords;
    const valid = Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
    finish(valid ? {
      latitude, longitude,
      accuracyMeters: typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null,
    } : null);
  };
  void (async () => {
    try {
      let permission = await location.getForegroundPermissionsAsync();
      if (!active) return;
      if (permission.status !== 'granted') permission = await location.requestForegroundPermissionsAsync();
      if (!active) return;
      if (permission.status !== 'granted') { finish(null); return; }
      receive(await location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: true }));
    } catch { finish(null); }
  })();
  return () => { active = false; clearTimeout(timer); };
}

function asCaptureCoordinates(fix: TimedPhotoLocation): Coords {
  return { latitude: fix.latitude, longitude: fix.longitude, accuracyMeters: fix.accuracyMeters,
    source: 'CAPTURE', acquiredAt: new Date(fix.timestamp).toISOString() };
}

const CAMERA_START_TIMEOUT_MS = 10000;
const ZOOM_STEP = 10;

export function ViewFinder({
  appearance = 'default',
  active: screenActive = true,
  taskKey = '',
  disabled = false,
  disabledReason,
  onCapture,
  validateCapture,
  freshLocationOnCapture = false,
  onShootingChange,
  defectType,
  showGridGuide,
  showReticle,
  watermarkContent,
  hudItems,
  leftControl,
  rightControl,
  flashMode = 'off',
  onCoordsChange,
  onLocationStatusChange,
  facing: initialFacing = 'back',
  onFacingChange,
}: ViewFinderProps) {
  const crew = appearance === 'crew';
  const followsForeground = crew || freshLocationOnCapture;
  const CameraContainer = crew ? GestureHandlerRootView : View;
  const HudContainer = crew ? ScrollView : React.Fragment;
  const [permission, requestPermission] = useCameraPermissions();
  const [coords, setCoords] = useState<Coords | null>(null);
  const [foreground, setForeground] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
  const [locationRetry, setLocationRetry] = useState(0);
  const active = screenActive && (!followsForeground || foreground);
  const [readySession, setReadySession] = useState('');
  const [startFailure, setStartFailure] = useState<{ session: string; message: string } | null>(null);
  const [cameraRetry, setCameraRetry] = useState(0);
  const [lens, setLens] = useState<{ taskKey: string; facing: 'back' | 'front' } | null>(null);
  const [shooting, setShooting] = useState(false);
  const [captureError, setCaptureError] = useState('');
  const mounted = useRef(true), captureLock = useRef(false);
  const latestFix = useRef<{ session: string; fix: TimedPhotoLocation } | null>(null);
  const cameraRef = useRef<CameraView>(null);
  const facing = crew && !onFacingChange && lens?.taskKey === taskKey ? lens.facing : initialFacing;
  const cameraIdentity = `${taskKey}:${facing}:${cameraRetry}`;
  const activeRef = useRef(active);
  const generation = useRef({ active, cameraIdentity, value: 0 });
  if (generation.current.active !== active || generation.current.cameraIdentity !== cameraIdentity) {
    generation.current = { active, cameraIdentity, value: generation.current.value + 1 };
  }
  const cameraSession = `${cameraIdentity}:${generation.current.value}`;
  const [previewSession, setPreviewSession] = useState(cameraSession);
  const [zoomSetting, setZoomSetting] = useState({ session: cameraSession, percent: 0 });
  const switchingFrom = useRef('');
  const pinchStart = useRef<{ session: string; percent: number } | null>(null);
  const currentSession = useRef(cameraSession);
  currentSession.current = cameraSession;
  activeRef.current = active;
  const cameraReady = active && readySession === cameraSession;
  const cameraStartError = startFailure?.session === cameraSession ? startFailure.message : '';
  const zoomPercent = zoomSetting.session === cameraSession ? zoomSetting.percent : 0;
  const isCurrentCamera = () => mounted.current && activeRef.current && currentSession.current === cameraSession &&
    switchingFrom.current !== cameraSession;
  const zoomEnabled = crew && cameraReady && !disabled && !shooting;
  const updateZoom = (value: number, relative = false) => {
    if (!zoomEnabled || captureLock.current || !isCurrentCamera() || !Number.isFinite(value)) return;
    setZoomSetting(previous => {
      const delta = relative && previous.session === cameraSession ? previous.percent : 0;
      const percent = Math.max(0, Math.min(100, Math.round(delta + value)));
      return previous.session === cameraSession && previous.percent === percent ? previous : { session: cameraSession, percent };
    });
  };
  const pinch = usePinchGesture({
    enabled: zoomEnabled,
    runOnJS: true,
    onActivate: () => {
      if (zoomEnabled && !captureLock.current && isCurrentCamera()) {
        pinchStart.current = { session: cameraSession, percent: zoomPercent };
      }
    },
    onUpdate: ({ scale }) => {
      const start = pinchStart.current;
      if (start?.session === cameraSession && scale > 0) updateZoom(start.percent + Math.log2(scale) * 35);
    },
    onFinalize: () => {
      if (pinchStart.current?.session === cameraSession) pinchStart.current = null;
    },
  });
  useEffect(() => { mounted.current=true; return () => { mounted.current=false; activeRef.current=false; }; }, []);

  useEffect(() => {
    if (!followsForeground) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') activeRef.current = false;
      setForeground(state === 'active');
    });
    return () => subscription.remove();
  }, [followsForeground]);

  useEffect(() => {
    if (!crew) return;
    // CameraX cleanup unbinds a shared provider. Remove the old native view in
    // this commit before allowing the next lens or retry to create its view.
    setPreviewSession(cameraSession);
    setCaptureError('');
  }, [crew, cameraSession]);

  useEffect(() => {
    if (!crew || !active || !permission?.granted || previewSession !== cameraSession || cameraReady || cameraStartError) return;
    const timer = setTimeout(() => {
      if (isCurrentCamera()) setStartFailure({ session: cameraSession, message: 'Camera chưa sẵn sàng. Thử lại camera hoặc đổi máy ảnh.' });
    }, CAMERA_START_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [crew, active, permission?.granted, previewSession, cameraSession, cameraReady, cameraStartError]);

  useEffect(() => {
    if (!active || freshLocationOnCapture) return;
    return watchCaptureLocation(next => { setCoords(next); onCoordsChange?.(next); });
  }, [active, onCoordsChange, freshLocationOnCapture]);

  useEffect(() => {
    latestFix.current = null;
    if (!active || !freshLocationOnCapture || !permission?.granted) return;
    const session = cameraSession;
    const isCurrent = () => mounted.current && activeRef.current && currentSession.current === session;
    setCoords(null); onCoordsChange?.(null); onLocationStatusChange?.('locating');
    return watchPhotoLocation(fix => {
      latestFix.current = fix ? { session, fix } : null;
      const next = fix ? asCaptureCoordinates(fix) : null;
      setCoords(next); onCoordsChange?.(next);
      onLocationStatusChange?.(next ? 'ready' : 'unavailable');
    }, isCurrent, { mayShowUserSettingsDialog: false });
  }, [active, cameraSession, onCoordsChange, onLocationStatusChange, freshLocationOnCapture, locationRetry, permission?.granted]);

  useEffect(() => {
    if (!active) { setReadySession(''); setCaptureError(''); setShooting(false); captureLock.current=false; }
  }, [active]);

  useEffect(() => () => {
    captureLock.current = false;
    if (mounted.current) setShooting(false);
    onShootingChange?.(false);
  }, [cameraSession, onShootingChange]);

  if (!permission) {
    return <View style={styles.container} />;
  }

  if (!permission.granted) {
    return (
      <View style={[styles.permissionContainer, crew && { backgroundColor: warmColors.background }]}>
        <MaterialIcons name="photo-camera" size={48} color={crew ? warmColors.secondary : colors.secondary} />
        <Text style={[typography.bodyMd, styles.permissionText, crew && [warmTypography.bodyMd, { color: warmColors.secondary }]]}>
          Cần quyền truy cập camera để chụp ảnh nghiệm thu
        </Text>
        <Button appearance={crew ? 'warm' : 'default'} variant="primary" title="Cấp quyền camera" onPress={requestPermission} />
      </View>
    );
  }

  const cameraControlDisabled = disabled || shooting || (!cameraReady && !cameraStartError);
  const switchLens = () => {
    if (cameraControlDisabled || captureLock.current || !isCurrentCamera()) return;
    switchingFrom.current = cameraSession;
    const next = facing === 'back' ? 'front' : 'back';
    if (onFacingChange) onFacingChange(next);
    else setLens({ taskKey, facing: next });
  };
  const retryCamera = () => {
    if (cameraControlDisabled || captureLock.current || !isCurrentCamera()) return;
    switchingFrom.current = cameraSession;
    setCameraRetry(value => value + 1);
  };
  const handleCapture = async () => {
    if (disabled || !cameraReady || captureLock.current || !isCurrentCamera() || pinchStart.current?.session === cameraSession) {
      return;
    }
    const capturedSession = cameraSession;
    const capturedGeneration = generation.current.value;
    captureLock.current=true;setShooting(true);onShootingChange?.(true);setCaptureError('');
    try {
      const shutterAt = Date.now();
      const sample = latestFix.current;
      const fix = freshLocationOnCapture && sample?.session === capturedSession ? locationAtShutter(sample.fix, shutterAt) : null;
      const captureCoords = fix ? asCaptureCoordinates(fix) : null;
      const capturedAt = new Date(shutterAt).toISOString();
      const metadata = { coordinates: captureCoords, capturedAt };
      const validationError = validateCapture?.(metadata);
      if (validationError) {
        setCaptureError(validationError);
        return;
      }
      const photo = await cameraRef.current?.takePictureAsync();
      if (photo && mounted.current && activeRef.current && currentSession.current === capturedSession && generation.current.value === capturedGeneration) {
        onCapture(photo, freshLocationOnCapture ? metadata : undefined);
      }
    } catch {
      if (mounted.current && activeRef.current && currentSession.current === capturedSession && generation.current.value === capturedGeneration) setCaptureError('Camera không chụp được ảnh. Đóng rồi mở lại camera và thử lại.');
    } finally {
      if (generation.current.value === capturedGeneration) {
        captureLock.current=false;
        if (mounted.current) { setShooting(false); onShootingChange?.(false); }
      }
    }
  };

  return (
    <CameraContainer style={styles.container}>
      {active && (!crew || previewSession === cameraSession) ? <CameraView
        key={cameraSession}
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing={facing}
        flash={flashMode}
        zoom={crew ? zoomPercent / 100 : undefined}
        onCameraReady={() => {
          if (!isCurrentCamera()) return;
          setReadySession(cameraSession); setCaptureError(''); setStartFailure(null);
        }}
        onMountError={() => {
          if (!isCurrentCamera()) return;
          setReadySession('');
          setStartFailure({ session: cameraSession, message: crew
            ? 'Camera không khởi động được. Thử lại camera hoặc đổi máy ảnh.'
            : 'Camera không khởi động được. Đóng rồi mở lại camera và kiểm tra quyền truy cập.' });
        }}
      /> : null}
      {crew ? <GestureDetector gesture={pinch}>
        <View collapsable={false} style={StyleSheet.absoluteFill} />
      </GestureDetector> : null}
      <View style={[StyleSheet.absoluteFill, styles.overlay]} pointerEvents={crew ? 'box-none' : undefined}>
        {showGridGuide && (
          <View style={styles.gridGuide} pointerEvents="none">
            <View style={[styles.gridLineH, styles.gridLineH1]} />
            <View style={[styles.gridLineH, styles.gridLineH2]} />
            <View style={[styles.gridLineV, styles.gridLineV1]} />
            <View style={[styles.gridLineV, styles.gridLineV2]} />
          </View>
        )}

        {showReticle && (
          <View style={[styles.reticle, crew && { borderColor: warmColors.accentBorder, backgroundColor: 'rgba(196,77,10,0.12)' }]} pointerEvents="none">
            <MaterialIcons name="image" size={48} color={crew ? warmColors.accentBorder : 'rgba(129, 140, 248, 0.8)'} />
          </View>
        )}

        <HudContainer {...(crew ? { style: styles.crewHud, contentContainerStyle: { gap: spacing.sm, paddingBottom: spacing.sm }, showsVerticalScrollIndicator: false } : {})}>
        <View style={styles.topBar}>
          {defectType ? <Text style={[typography.labelSm, styles.defectLabel, crew && warmTypography.labelSm]}>{defectType.toUpperCase()}</Text> : null}
        </View>

        {watermarkContent ?? (
          <View style={styles.gpsWatermark} pointerEvents="none">
            <MaterialIcons name="location-on" size={14} color={colors.onPrimary} />
            <Text style={[typography.caption, styles.watermarkText]}>
              {coords
                ? `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`
                : 'Đang lấy GPS...'}
            </Text>
          </View>
        )}

        {hudItems}
        {freshLocationOnCapture && active && !shooting ? <Pressable accessibilityRole="button" accessibilityLabel="Lấy lại GPS" style={[styles.locationRetry, crew && { minHeight: 48, backgroundColor: 'rgba(36,29,25,0.88)', borderColor: warmColors.muted, borderWidth: 1, borderRadius: radius.lg }]} onPress={() => setLocationRetry(value => value + 1)}>
          <Text style={[typography.labelSm, styles.watermarkText, crew && warmTypography.labelSm]}>Lấy lại GPS</Text>
        </Pressable> : null}
        {captureError || cameraStartError || disabledReason || !active || !cameraReady || (shooting && freshLocationOnCapture) ? <Text accessibilityLiveRegion="polite" style={[styles.captureStatus, crew && warmTypography.caption]}>{disabledReason || captureError || cameraStartError || (!active ? 'Camera đang tạm dừng.' : !cameraReady ? 'Đang khởi động camera…' : 'Đang chụp ảnh…')}</Text> : null}
        {crew && cameraStartError && active ? <Pressable accessibilityRole="button" accessibilityLabel="Thử lại camera"
          disabled={cameraControlDisabled} style={[styles.locationRetry, styles.crewRetry]} onPress={retryCamera}>
          <Text style={[warmTypography.labelSm, styles.watermarkText]}>Thử lại camera</Text>
        </Pressable> : null}
        </HudContainer>

        <View pointerEvents="box-none">
        {crew ? <View style={styles.zoomBar}>
          <Pressable accessibilityRole="button" accessibilityLabel="Thu nhỏ" disabled={!zoomEnabled || zoomPercent === 0}
            style={({ pressed }) => [styles.cameraControl, (!zoomEnabled || zoomPercent === 0) && styles.cameraControlDisabled, pressed && styles.cameraControlPressed]}
            onPress={() => updateZoom(-ZOOM_STEP, true)}>
            <MaterialIcons name="remove" size={22} color={colors.onPrimary} />
          </Pressable>
          <Text accessibilityLabel={`Mức thu phóng ${zoomPercent}%`} style={[warmTypography.labelSm, styles.zoomValue]}>{zoomPercent}%</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Phóng to" disabled={!zoomEnabled || zoomPercent === 100}
            style={({ pressed }) => [styles.cameraControl, (!zoomEnabled || zoomPercent === 100) && styles.cameraControlDisabled, pressed && styles.cameraControlPressed]}
            onPress={() => updateZoom(ZOOM_STEP, true)}>
            <MaterialIcons name="add" size={22} color={colors.onPrimary} />
          </Pressable>
        </View> : null}
        <View style={styles.bottomBar}>
          <View style={styles.bottomSideLeft}>{leftControl ?? (crew ? <Pressable accessibilityRole="button"
            accessibilityLabel="Đổi máy ảnh trước/sau" accessibilityValue={{ text: facing === 'back' ? 'Máy ảnh sau' : 'Máy ảnh trước' }}
            disabled={cameraControlDisabled}
            style={({ pressed }) => [styles.cameraControl, cameraControlDisabled && styles.cameraControlDisabled, pressed && styles.cameraControlPressed]}
            onPress={switchLens}>
            <MaterialIcons name="flip-camera-android" size={22} color={colors.onPrimary} />
          </Pressable> : null)}</View>
          <Pressable
            style={({ pressed }) => [styles.shutter, crew && { backgroundColor: warmColors.primary, width: 64, height: 64 }, (disabled || shooting || !cameraReady) && styles.shutterDisabled, pressed && cameraReady && !disabled && (crew ? { backgroundColor: warmColors.primaryDark } : styles.shutterPressed)]}
            onPress={handleCapture}
            disabled={disabled || shooting || !cameraReady}
            accessibilityRole="button"
            accessibilityState={{ disabled: disabled || shooting || !cameraReady, busy: shooting }}
            accessibilityLabel={disabled || !cameraReady ? (disabledReason || captureError || cameraStartError || 'Camera chưa sẵn sàng') : 'Chụp ảnh'}
            testID="capture-button"
          >
            <MaterialIcons name="photo-camera" size={24} color={colors.onPrimary} />
          </Pressable>
          <View style={styles.bottomSideRight}>{rightControl ?? null}</View>
        </View>
        </View>
      </View>
    </CameraContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.neutral,
    overflow: 'hidden',
    borderRadius: radius.lg,
  },
  permissionContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.surfaceAlt,
  },
  permissionText: {
    color: colors.secondary,
    textAlign: 'center',
  },
  captureStatus: {
    alignSelf: 'center',
    maxWidth: '92%',
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    color: colors.onPrimary,
    backgroundColor: 'rgba(15, 20, 28, 0.82)',
    textAlign: 'center',
  },
  locationRetry: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.secondary,
  },
  overlay: {
    flex: 1,
    justifyContent: 'space-between',
    padding: spacing.md,
  },
  crewHud: { flexGrow: 0, flexShrink: 1, maxHeight: '60%' },
  crewRetry: { minHeight: 48, backgroundColor: 'rgba(36,29,25,0.88)' },
  zoomBar: { flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.sm,
    borderRadius: radius.full, backgroundColor: 'rgba(26,29,32,0.82)' },
  zoomValue: { minWidth: 42, textAlign: 'center', color: colors.onPrimary, fontVariant: ['tabular-nums'] },
  cameraControl: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, backgroundColor: colors.neutral },
  cameraControlDisabled: { opacity: 0.5 },
  cameraControlPressed: { backgroundColor: warmColors.primaryDark },
  gridGuide: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.25,
  },
  gridLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: colors.onPrimary,
  },
  gridLineH1: {
    top: '33.33%',
  },
  gridLineH2: {
    top: '66.66%',
  },
  gridLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: colors.onPrimary,
  },
  gridLineV1: {
    left: '33.33%',
  },
  gridLineV2: {
    left: '66.66%',
  },
  reticle: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 112,
    height: 112,
    marginLeft: -56,
    marginTop: -56,
    borderRadius: radius.xl,
    borderWidth: 2,
    borderColor: 'rgba(99, 102, 241, 0.7)',
    backgroundColor: 'rgba(30, 27, 75, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBar: {
    alignSelf: 'flex-start',
  },
  defectLabel: {
    color: colors.onPrimary,
    backgroundColor: 'rgba(26, 29, 32, 0.6)',
    borderRadius: radius.full,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  ruler: {
    alignItems: 'center',
  },
  rulerLine: {
    width: '100%',
    height: 2,
    backgroundColor: colors.onPrimary,
    opacity: 0.8,
  },
  rulerMarks: {
    position: 'absolute',
    top: 2,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  rulerTick: {
    width: 2,
    backgroundColor: colors.onPrimary,
    opacity: 0.8,
  },
  rulerTickMajor: {
    height: 16,
  },
  rulerTickMinor: {
    height: 8,
  },
  gpsWatermark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(26, 29, 32, 0.6)',
    borderRadius: radius.sm,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  watermarkText: {
    color: colors.onPrimary,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bottomSideLeft: {
    flex: 1,
    alignItems: 'flex-start',
  },
  bottomSideRight: {
    flex: 1,
    alignItems: 'flex-end',
  },
  shutter: {
    width: 56,
    height: 56,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterPressed: {
    backgroundColor: colors.primaryDark,
  },
  shutterDisabled: {
    backgroundColor: '#64748B',
    opacity: 0.65,
  },
});
