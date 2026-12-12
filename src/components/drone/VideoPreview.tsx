import { useOperatorStyles, type OperatorPalette } from './appearance';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView, type VideoSource } from 'expo-video';
import type { OperatorVideoLease } from '../../api/operatorVideoCache';
import { radius, spacing } from '../../design-tokens';

export const formatVideoDuration = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours > 0
    ? `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${mins}:${String(secs).padStart(2, '0')}`;
};

export type VideoPreviewMetadata = {
  durationSeconds: number;
  width?: number;
  height?: number;
};

/** Keep the same native player across layout and fullscreen changes. */
export function VideoPreview({
  lease,
  expanded = false,
  immersive = false,
  onMetadata,
  onRetry,
}: {
  lease: OperatorVideoLease;
  expanded?: boolean;
  immersive?: boolean;
  onMetadata?: (meta: VideoPreviewMetadata) => void;
  onRetry?: () => void;
}) {
  const { colors, terrain, typography, styles } = useOperatorStyles(createStyles);
  const source: VideoSource = lease.streamHeaders
    ? { uri: lease.videoUri, headers: lease.streamHeaders, contentType: 'progressive', useCaching: false }
    : { uri: lease.videoUri };
  const player = useVideoPlayer(source, instance => {
    instance.loop = false;
    instance.staysActiveInBackground = false;
  }, { seekBackwardIncrement: 5, seekForwardIncrement: 5 });
  const { status, error } = useEvent(player, 'statusChange', { status: player.status });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { muted } = useEvent(player, 'mutedChange', { muted: Boolean(player.muted) });
  const loaded = useEvent(player, 'sourceLoad');
  const progress = useEvent(player, 'timeUpdate');
  const duration = loaded?.duration ?? player.duration;
  const currentTime = progress?.currentTime ?? player.currentTime;
  const trackSize = player.videoTrack?.size ?? loaded?.availableVideoTracks?.[0]?.size;
  const [viewport, setViewport] = useState<{ width: number; height: number } | null>(null);
  const [firstFrame, setFirstFrame] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [nativeFailure, setNativeFailure] = useState(false);
  const wasReady = useRef(false);
  const fillsViewport = expanded || immersive;

  useEffect(() => {
    // The full-screen viewer relies on native controls. Only the inline caption needs JS time updates.
    player.timeUpdateEventInterval = fillsViewport ? 0 : 0.5;
  }, [player, fillsViewport]);

  useEffect(() => lease.attachPlayer(() => {
    player.pause();
    // Clearing a source does not load an iOS asset. Synchronous detach is required
    // here: replaceAsync could still hold the file when dispose starts deletion.
    player.replace(null, true);
  }), [lease, player]);

  useEffect(() => {
    if (!onMetadata) return;
    if ((typeof duration === 'number' && Number.isFinite(duration) && duration > 0) || (trackSize?.width && trackSize?.height)) {
      onMetadata({
        durationSeconds: typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? duration : 0,
        width: trackSize?.width,
        height: trackSize?.height,
      });
    }
  }, [duration, trackSize?.width, trackSize?.height, onMetadata]);

  useEffect(() => {
    if (status === 'readyToPlay') wasReady.current = true;
    // Seeking can temporarily re-enter loading, including at the end of a file.
    // That is not an initial decoder failure for an already playable source.
    if (wasReady.current || nativeFailure || timedOut || status === 'error') return;
    const timer = setTimeout(() => setTimedOut(true), 20000);
    return () => clearTimeout(timer);
  }, [nativeFailure, status, timedOut]);
  useEffect(() => {
    if (status === 'error' || error) setNativeFailure(true);
  }, [status, error]);
  useEffect(() => {
    if (nativeFailure || timedOut) {
      player.pause();
      player.replace(null, true);
    }
  }, [player, nativeFailure, timedOut]);

  const toggleMute = () => {
    player.muted = !muted;
  };

  const failed = nativeFailure || status === 'error' || Boolean(error) || timedOut;
  const ratio = trackSize && trackSize.width > 0 && trackSize.height > 0 ? trackSize.width / trackSize.height : undefined;
  // Expo's track size may be encoded dimensions before rotation. Allow both
  // orientations and let the native player apply rotation and contain fitting.
  const longSideRatio = ratio ? Math.max(ratio, 1 / ratio) : undefined;
  const fitted = viewport && longSideRatio ? {
    width: Math.min(viewport.width, viewport.height * longSideRatio),
    height: Math.min(viewport.height, viewport.width * longSideRatio),
  } : null;
  const loadingText = lease.streamHeaders ? 'Đang mở video…' : 'Đang chuẩn bị phát video…';
  return <View style={[styles.container, fillsViewport && styles.viewportContainer, immersive && styles.immersive]}
    onLayout={fillsViewport ? ({ nativeEvent: { layout: { width, height } } }) => {
      if (width > 0 && height > 0) setViewport(previous => previous?.width === width && previous.height === height ? previous : { width, height });
    } : undefined}>
    {failed ? (
      <View style={[styles.errorContainer, fillsViewport && styles.errorCentered]}>
        <View style={styles.errorCard}>
          <MaterialIcons name="error-outline" size={28} color={colors.error} />
          <Text accessibilityRole="alert" style={[typography.bodyMd, styles.errorText]}>
            {timedOut ? 'Video phản hồi quá lâu. Kiểm tra kết nối rồi thử lại.' : 'Thiết bị chưa phát được video. Kiểm tra kết nối và thử lại; nếu vẫn lỗi, thiết bị có thể không hỗ trợ định dạng video.'}
          </Text>
          {onRetry ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Thử phát lại video"
              onPress={onRetry}
              style={({ pressed }) => [styles.retryButton, pressed && styles.retryButtonPressed]}
            >
              <MaterialIcons name="refresh" size={20} color={colors.onPrimary} />
              <Text style={[typography.labelLg, styles.retryButtonText]}>Thử lại</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    ) : <>
      <VideoView
        player={player}
        style={fillsViewport ? fitted ?? styles.viewportVideo : styles.inlineVideo}
        contentFit="contain"
        nativeControls
        fullscreenOptions={{ enable: !expanded }}
        allowsPictureInPicture={false}
        onFirstFrameRender={() => setFirstFrame(true)}
      />
      {fillsViewport ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
          onPress={toggleMute}
          style={({ pressed }) => [styles.muteButton, pressed && { opacity: 0.7 }]}
        >
          <View pointerEvents="none" style={styles.muteSurface}>
            <MaterialIcons name={muted ? 'volume-off' : 'volume-up'} size={22} color="#FFFFFF" />
          </View>
        </Pressable>
      ) : null}
      {!immersive && (!expanded || status !== 'readyToPlay') ? (
        expanded ? (
          <View pointerEvents="none" style={styles.loadingOverlay}>
            <ActivityIndicator size="small" color={terrain.onHeader} />
            <Text accessibilityLiveRegion="polite" style={[typography.caption, styles.loadingOverlayText]}>
              {loadingText}
            </Text>
          </View>
        ) : (
          <Text accessibilityLiveRegion="polite" style={typography.caption}>
            {status === 'readyToPlay'
              ? `${isPlaying ? 'Đang phát' : 'Đã sẵn sàng · Nhấn phát trên video'} · ${formatVideoDuration(currentTime)} / ${formatVideoDuration(duration)}${firstFrame ? ' · Đã hiển thị hình' : ''}`
              : loadingText}
          </Text>
        )
      ) : null}
    </>}
  </View>;
}

const createStyles = ({ colors, terrain }: OperatorPalette) => StyleSheet.create({
  container: { gap: spacing.sm },
  viewportContainer: { flex: 1, gap: 0, position: 'relative', alignItems: 'center', justifyContent: 'center' },
  immersive: { backgroundColor: '#000000' },
  viewportVideo: { flex: 1, width: '100%' },
  inlineVideo: { height: 240, backgroundColor: '#000000' },
  muteButton: { position: 'absolute', top: 4, left: 4, width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, overflow: 'hidden' },
  muteSurface: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.48)' },
  loadingOverlay: { position: 'absolute', left: spacing.md, right: spacing.md, bottom: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: 'rgba(20,15,12,0.78)' },
  loadingOverlayText: { color: terrain.onHeader, flexShrink: 1 },
  errorContainer: { padding: spacing.md },
  errorCentered: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#120E0C' },
  errorCard: { width: '100%', maxWidth: 420, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', gap: spacing.md },
  errorText: { color: colors.neutral, textAlign: 'center' },
  retryButton: { minHeight: 48, paddingHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  retryButtonPressed: { opacity: 0.85 },
  retryButtonText: { color: colors.onPrimary },
});
