import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView, type VideoSource } from 'expo-video';
import { droneB6PreviewHttpStatus, readDroneB6Preview } from '../../api/droneB6Preview';
import { useAuthStore } from '../../store/auth';
import { radius, spacing, warmColors as colors, warmTypography as typography } from '../../design-tokens';
import { Button } from '../Button';
import { DroneSheet } from './DroneSheet';

type Props = {
  videoFileId: string;
  legTitle: string;
  captureScope: () => () => boolean;
  recheckBinding: (signal: AbortSignal) => Promise<boolean>;
  onUnavailable: () => void;
  onClose: () => void;
};

type ViewState = {
  kind: 'LOADING' | 'PENDING' | 'PROCESSING' | 'ABSENT' | 'FAILED' | 'ERROR' | 'CLOSED';
} | { kind: 'READY'; source: VideoSource };

export function DroneB6ClipPreview({
  videoFileId, legTitle, captureScope, recheckBinding, onUnavailable, onClose,
}: Props) {
  const [state, setState] = useState<ViewState>({ kind: 'LOADING' });
  const [attempt, setAttempt] = useState(0);
  const autoRetried = useRef(false);

  useEffect(() => {
    const stillInScope = captureScope();
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && stillInScope();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let interval = 2500;

    let verifiedInitialBinding = false;

    const check = async () => {
      if (!current()) return;
      try {
        if (!verifiedInitialBinding) {
          const bound = await recheckBinding(controller.signal);
          if (!current()) return;
          if (!bound) {
            setState({ kind: 'CLOSED' });
            onUnavailable();
            return;
          }
          verifiedInitialBinding = true;
        }
        const result = await readDroneB6Preview(videoFileId, controller.signal);
        if (!current()) return;
        if (result.status === 'READY') {
          const token = useAuthStore.getState().token;
          if (!token) return onUnavailable();
          setState({
            kind: 'READY',
            source: {
              uri: result.uri,
              headers: { Authorization: `Bearer ${token}`, 'If-Match': result.etag },
              contentType: 'progressive',
              useCaching: false,
            },
          });
          return;
        }
        if (result.status === 'ABSENT') {
          const sameClip = await recheckBinding(controller.signal);
          if (!current()) return;
          if (!sameClip) {
            setState({ kind: 'CLOSED' });
            onUnavailable();
            return;
          }
        }
        setState({ kind: result.status });
        if (result.status === 'PENDING' || result.status === 'PROCESSING') {
          timer = setTimeout(() => void check(), interval);
          interval = Math.min(interval * 2, 15000);
        }
      } catch (error) {
        if (!current()) return;
        const status = droneB6PreviewHttpStatus(error);
        if (status === 401 || status === 403 || status === 404) {
          setState({ kind: 'CLOSED' });
          onUnavailable();
        } else {
          setState({ kind: 'ERROR' });
        }
      }
    };
    void check();
    const appStateSub = AppState.addEventListener?.('change', (nextState) => {
      if (nextState !== 'active' || !current()) return;
      void recheckBinding(controller.signal)
        .then((sameClip) => {
          if (!current()) return;
          if (!sameClip) {
            setState({ kind: 'CLOSED' });
            onUnavailable();
          }
        })
        .catch((error) => {
          if (!current()) return;
          const status = droneB6PreviewHttpStatus(error);
          if (status === 401 || status === 403 || status === 404) {
            setState({ kind: 'CLOSED' });
            onUnavailable();
          }
        });
    });
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
      appStateSub?.remove?.();
    };
  }, [attempt, captureScope, onUnavailable, recheckBinding, videoFileId]);

  const retry = () => {
    setState({ kind: 'LOADING' });
    setAttempt(value => value + 1);
  };
  const handlePlaybackError = () => {
    if (autoRetried.current) {
      setState({ kind: 'ERROR' });
      return;
    }
    autoRetried.current = true;
    retry();
  };

  if (state.kind === 'CLOSED') return null;
  const waiting = state.kind === 'LOADING' || state.kind === 'PENDING' || state.kind === 'PROCESSING';
  return (
    <DroneSheet title={`Xem clip · ${legTitle}`} testID="b6-clip-preview" onClose={onClose}>
      {state.kind === 'READY' ? <PreviewPlayer source={state.source} onError={handlePlaybackError} /> : (
        <View style={styles.notice}>
          {waiting ? <ActivityIndicator color={colors.primary} /> : null}
          <Text accessibilityLiveRegion="polite" style={styles.message}>
            {state.kind === 'LOADING' ? 'Đang đọc bản xem nhanh…'
              : waiting ? 'Máy chủ đang tạo bản xem nhanh.'
              : state.kind === 'ABSENT' ? 'Clip này chưa có bản xem nhanh.'
              : state.kind === 'FAILED' ? 'Máy chủ chưa tạo được bản xem nhanh. Clip đã nộp vẫn được giữ.'
              : 'Không mở được bản xem nhanh. Kiểm tra kết nối rồi thử lại.'}
          </Text>
          {!waiting ? <Button title="Kiểm tra lại" appearance="warm" variant="secondary" onPress={() => {
            autoRetried.current = false;
            retry();
          }} /> : null}
        </View>
      )}
    </DroneSheet>
  );
}

function formatVideoTime(seconds: number): string {
  const wholeSeconds = Math.floor(seconds);
  const minutes = Math.floor(wholeSeconds / 60);
  const remainder = String(wholeSeconds % 60).padStart(2, '0');
  if (minutes < 60) return `${minutes}:${remainder}`;
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${remainder}`;
}

function PreviewPlayer({ source, onError }: { source: VideoSource; onError: () => void }) {
  const player = useVideoPlayer(source, instance => {
    instance.loop = false;
    instance.staysActiveInBackground = false;
    instance.timeUpdateEventInterval = 0.25;
  }, { seekBackwardIncrement: 5, seekForwardIncrement: 5 });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const timeUpdate = useEvent(player, 'timeUpdate');
  const sourceInfo = useEvent(player, 'sourceLoad');
  const video = useRef<VideoView>(null);
  const hasOpened = useRef(false);
  const seekTrack = useRef({ width: 0, left: 0 });
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [seekTarget, setSeekTarget] = useState<number | null>(null);
  const [playRequested, setPlayRequested] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const failure = useRef(onError);
  failure.current = onError;
  useEffect(() => {
    if (status === 'error') {
      failure.current();
      return;
    }
    if (status === 'readyToPlay') hasOpened.current = true;
    if (hasOpened.current) return;
    const timer = setTimeout(() => failure.current(), 20000);
    return () => clearTimeout(timer);
  }, [status]);
  useEffect(() => {
    const subscription = player.addListener('playToEnd', () => {
      setPlayRequested(false);
      setSeekTarget(null);
    });
    return () => subscription.remove();
  }, [player]);

  const reportedDuration = sourceInfo?.duration || player.duration;
  const duration = Number.isFinite(reportedDuration) && reportedDuration > 0 ? reportedDuration : 0;
  const canSeek = duration > 0;
  const buffering = status === 'loading';
  const clampTime = (seconds: number) => Math.min(duration, Math.max(0, seconds));
  const currentTime = timeUpdate?.currentTime ?? 0;
  const position = Number.isFinite(currentTime) ? clampTime(currentTime) : 0;
  const visiblePosition = scrubTime ?? seekTarget ?? position;
  // Android reports idle after the clip ends, but the same player can still seek and replay.
  const canControl = status === 'readyToPlay' || (hasOpened.current && status !== 'error');
  const showPause = isPlaying || ((buffering || seekTarget !== null) && playRequested);
  const statusMessage = seekTarget !== null ? 'Đang tải video tại vị trí đã tua…'
    : buffering && hasOpened.current ? 'Đang tải thêm dữ liệu video…'
    : status !== 'readyToPlay' && !hasOpened.current ? 'Đang mở video…' : null;
  const thumbPosition = `${canSeek ? visiblePosition / duration * 100 : 0}%` as const;

  useEffect(() => {
    if (status !== 'readyToPlay' || seekTarget === null || Math.abs(position - seekTarget) > 0.5) return;
    setSeekTarget(null);
  }, [position, seekTarget, status]);
  useEffect(() => {
    if (status !== 'readyToPlay' || seekTarget === null) return;
    // A paused player may not emit an exact time update after a seek.
    const timer = setTimeout(() => setSeekTarget(null), 1500);
    return () => clearTimeout(timer);
  }, [seekTarget, status]);

  const bufferedPosition = timeUpdate?.bufferedPosition ?? player.bufferedPosition;
  const seekTo = (seconds: number) => {
    if (!canSeek || !canControl || !Number.isFinite(seconds)) return;
    const target = clampTime(seconds);
    const hasBufferedData =
      typeof bufferedPosition === 'number' &&
      Number.isFinite(bufferedPosition) &&
      bufferedPosition > 0 &&
      target <= bufferedPosition;
    // Seeking inside an already-buffered range plays immediately without a loading overlay.
    if (hasBufferedData && status === 'readyToPlay') {
      setSeekTarget(null);
    } else {
      setSeekTarget(target);
    }
    player.currentTime = target;
  };
  const seekAt = (pageX: number) => clampTime((pageX - seekTrack.current.left) / seekTrack.current.width * duration);
  const playPause = () => {
    if (showPause) {
      setPlayRequested(false);
      player.pause();
      return;
    }
    if (canSeek && player.currentTime >= duration) seekTo(0);
    setPlayRequested(true);
    player.play();
  };

  const controls = [
    { label: 'Lùi 5 giây', icon: 'replay-5', disabled: !canControl || !canSeek || visiblePosition <= 0, onPress: () => seekTo(visiblePosition - 5) },
    { label: showPause ? 'Tạm dừng' : 'Phát video', icon: showPause ? 'pause' : 'play-arrow', disabled: !canControl, onPress: playPause },
    { label: 'Tiến 5 giây', icon: 'forward-5', disabled: !canControl || !canSeek || visiblePosition >= duration, onPress: () => seekTo(visiblePosition + 5) },
    { label: 'Toàn màn hình', icon: 'fullscreen', disabled: !canControl, onPress: () => {
      setFullscreenError(false);
      void video.current?.enterFullscreen().catch(() => setFullscreenError(true));
    } },
  ] as const;

  return (
    <View>
      <View>
        <VideoView ref={video} player={player} style={styles.video} contentFit="contain" nativeControls={false}
          buttonOptions={{ showSeekBackward: true, showSeekForward: true }}
          allowsPictureInPicture={false} fullscreenOptions={{ enable: true }}
          onFullscreenExit={() => { setSeekTarget(null); setPlayRequested(player.playing); }} />
        {statusMessage ? (
          <View pointerEvents="none" style={styles.playbackStatus}>
            <ActivityIndicator size="small" color={colors.dockSelected} />
            <Text accessibilityLiveRegion="polite" style={styles.playbackMessage}>{statusMessage}</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.time}>{formatVideoTime(visiblePosition)} / {canSeek ? formatVideoTime(duration) : '—'}</Text>
      <View testID="b6-preview-timeline" accessible accessibilityRole="adjustable" accessibilityLabel="Vị trí phát video"
        accessibilityState={{ disabled: !canSeek || !canControl }}
        accessibilityValue={canSeek ? { min: 0, max: Math.ceil(duration), now: Math.floor(visiblePosition), text: `${formatVideoTime(visiblePosition)} trên ${formatVideoTime(duration)}` } : undefined}
        accessibilityActions={[{ name: 'increment', label: 'Tiến 5 giây' }, { name: 'decrement', label: 'Lùi 5 giây' }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === 'increment') seekTo(visiblePosition + 5);
          if (nativeEvent.actionName === 'decrement') seekTo(visiblePosition - 5);
        }}
        onLayout={({ nativeEvent }) => { seekTrack.current.width = nativeEvent.layout.width; }}
        onStartShouldSetResponder={() => canSeek && canControl && seekTrack.current.width > 0}
        onResponderGrant={({ nativeEvent }) => {
          seekTrack.current.left = nativeEvent.pageX - nativeEvent.locationX;
          setScrubTime(seekAt(nativeEvent.pageX));
        }}
        onResponderMove={({ nativeEvent }) => setScrubTime(seekAt(nativeEvent.pageX))}
        onResponderRelease={({ nativeEvent }) => { setScrubTime(null); seekTo(seekAt(nativeEvent.pageX)); }}
        onResponderTerminate={() => setScrubTime(null)}
        onResponderTerminationRequest={() => false}
        style={styles.timeline}>
        <View pointerEvents="none" style={styles.timelineTrack}>
          <View style={[styles.timelineFill, { width: thumbPosition }]} />
          {canSeek ? <View style={[styles.timelineThumb, { left: thumbPosition }]} /> : null}
        </View>
      </View>
      <View style={styles.controls}>
        {controls.map(({ label, icon, onPress, disabled }, index) => (
          <Pressable key={index} accessibilityRole="button" accessibilityLabel={label}
            accessibilityState={{ disabled }} disabled={disabled}
            onPress={onPress} style={({ pressed }) => [styles.control, index === 1 && styles.controlPrimary,
              (disabled || pressed) && styles.controlDimmed]}>
            <MaterialIcons name={icon} size={24} color={index === 1 ? colors.onPrimary : colors.neutral} />
          </Pressable>
        ))}
      </View>
      {fullscreenError ? (
        <Text accessibilityLiveRegion="polite" style={[styles.message, styles.fullscreenError]}>
          Không mở được chế độ toàn màn hình.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  video: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.lg, backgroundColor: colors.neutral },
  playbackStatus: { position: 'absolute', left: spacing.sm, right: spacing.sm, bottom: spacing.sm,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.dock },
  playbackMessage: { ...typography.bodyMd, flexShrink: 1, color: colors.dockText },
  fullscreenError: { marginTop: spacing.sm },
  time: { ...typography.bodyMd, color: colors.neutral, marginTop: spacing.sm, fontVariant: ['tabular-nums'] },
  timeline: { minHeight: 48, justifyContent: 'center' },
  timelineTrack: { height: 6, borderRadius: radius.full, backgroundColor: colors.border },
  timelineFill: { height: '100%', borderRadius: radius.full, backgroundColor: colors.primary },
  timelineThumb: { position: 'absolute', top: -5, width: 16, height: 16, borderRadius: radius.full, marginLeft: -8, backgroundColor: colors.primary },
  controls: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  control: { flex: 1, minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg, backgroundColor: colors.shell },
  controlPrimary: { backgroundColor: colors.primary },
  controlDimmed: { opacity: 0.55 },
  notice: { alignItems: 'center', paddingVertical: 16, gap: 12 },
  message: { ...typography.bodyMd, color: colors.secondary, textAlign: 'center' },
});
