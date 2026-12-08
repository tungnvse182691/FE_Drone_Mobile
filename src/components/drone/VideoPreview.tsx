import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { OperatorVideoLease } from '../../api/operatorVideoCache';
import { radius, spacing, warmTypography as typography, warmColors } from '../../design-tokens';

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

/** One immutable, authorized local file per mount. Native controls handle play/seek; mute and fullscreen stay lightweight. */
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
  const player = useVideoPlayer({ uri: lease.videoUri }, instance => {
    instance.loop = false;
    instance.timeUpdateEventInterval = 0.5;
    instance.staysActiveInBackground = false;
  }, { seekBackwardIncrement: 5, seekForwardIncrement: 5 });
  const { status, error } = useEvent(player, 'statusChange', { status: player.status });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { muted } = useEvent(player, 'mutedChange', { muted: Boolean(player.muted) });
  const loaded = useEvent(player, 'sourceLoad');
  const progress = useEvent(player, 'timeUpdate');
  const duration = loaded?.duration ?? player.duration;
  const currentTime = progress?.currentTime ?? player.currentTime;
  const [firstFrame, setFirstFrame] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const wasReady = useRef(false);

  useEffect(() => lease.attachPlayer(() => {
    player.pause();
    // Clearing a source does not load an iOS asset. Synchronous detach is required
    // here: replaceAsync could still hold the file when dispose starts deletion.
    player.replace(null, true);
  }), [lease, player]);

  useEffect(() => {
    if (!onMetadata) return;
    const trackSize = loaded?.availableVideoTracks?.[0]?.size;
    if ((typeof duration === 'number' && Number.isFinite(duration) && duration > 0) || (trackSize?.width && trackSize?.height)) {
      onMetadata({
        durationSeconds: typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? duration : 0,
        width: trackSize?.width,
        height: trackSize?.height,
      });
    }
  }, [duration, loaded, onMetadata]);

  useEffect(() => {
    if (status === 'readyToPlay') wasReady.current = true;
    // Seeking can temporarily re-enter loading, including at the end of a file.
    // That is not an initial decoder failure for an already playable source.
    if (wasReady.current || status === 'error') return;
    const timer = setTimeout(() => setTimedOut(true), 20000);
    return () => clearTimeout(timer);
  }, [status]);
  useEffect(() => {
    if (status === 'error' || timedOut) player.pause();
  }, [player, status, timedOut]);

  const toggleMute = () => {
    player.muted = !muted;
  };

  const failed = status === 'error' || Boolean(error) || timedOut;
  const fillsViewport = expanded || immersive;
  return <View style={[styles.container, fillsViewport && styles.viewportContainer]}>
    {failed ? (
      <View style={[styles.errorContainer, fillsViewport && styles.errorCentered]}>
        <View style={styles.errorCard}>
          <MaterialIcons name="error-outline" size={28} color={warmColors.error} />
          <Text accessibilityRole="alert" style={[typography.bodyMd, styles.errorText]}>
            {timedOut ? 'Video đã tải nhưng thiết bị chưa đọc được dữ liệu để phát.' : 'Video đã tải nhưng trình phát của thiết bị không giải mã được tệp. Định dạng có thể không được hỗ trợ hoặc tệp không hợp lệ.'}
            {' Thử mở lại; nếu vẫn lỗi, cần bản xem H.264 tương thích với thiết bị.'}
          </Text>
          {onRetry ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Thử phát lại video"
              onPress={onRetry}
              style={({ pressed }) => [styles.retryButton, pressed && styles.retryButtonPressed]}
            >
              <MaterialIcons name="refresh" size={20} color={warmColors.onPrimary} />
              <Text style={[typography.labelLg, styles.retryButtonText]}>Thử lại</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    ) : <>
      <VideoView
        player={player}
        style={fillsViewport ? styles.viewportVideo : styles.inlineVideo}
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
            <ActivityIndicator size="small" color={warmColors.onPrimary} />
            <Text accessibilityLiveRegion="polite" style={[typography.caption, styles.loadingOverlayText]}>
              Đã tải tệp · Đang kiểm tra khả năng phát trên thiết bị…
            </Text>
          </View>
        ) : (
          <Text accessibilityLiveRegion="polite" style={typography.caption}>
            {status === 'readyToPlay'
              ? `${isPlaying ? 'Đang phát' : 'Đã sẵn sàng · Nhấn phát trên video'} · ${formatVideoDuration(currentTime)} / ${formatVideoDuration(duration)}${firstFrame ? ' · Đã hiển thị hình' : ''}`
              : 'Đã tải tệp · Đang kiểm tra khả năng phát trên thiết bị…'}
          </Text>
        )
      ) : null}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  viewportContainer: { flex: 1, gap: 0, backgroundColor: '#000000', position: 'relative' },
  viewportVideo: { flex: 1, width: '100%', minHeight: 160, backgroundColor: '#000000' },
  inlineVideo: { height: 240, backgroundColor: '#000000' },
  muteButton: { position: 'absolute', top: 4, left: 4, width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, overflow: 'hidden' },
  muteSurface: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.48)' },
  loadingOverlay: { position: 'absolute', left: spacing.md, right: spacing.md, bottom: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: 'rgba(20,15,12,0.78)' },
  loadingOverlayText: { color: warmColors.onPrimary, flexShrink: 1 },
  errorContainer: { padding: spacing.md },
  errorCentered: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#120E0C' },
  errorCard: { width: '100%', maxWidth: 420, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: warmColors.surface, borderWidth: 1, borderColor: warmColors.border, alignItems: 'center', gap: spacing.md },
  errorText: { color: warmColors.neutral, textAlign: 'center' },
  retryButton: { minHeight: 48, paddingHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: warmColors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  retryButtonPressed: { opacity: 0.85 },
  retryButtonText: { color: warmColors.onPrimary },
});
