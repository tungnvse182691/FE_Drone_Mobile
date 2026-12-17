import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView, type VideoSource } from 'expo-video';
import { droneB6PreviewHttpStatus, readDroneB6Preview } from '../../api/droneB6Preview';
import { useAuthStore } from '../../store/auth';
import { warmColors as colors, warmTypography as typography } from '../../design-tokens';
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

    const check = async () => {
      if (!current()) return;
      try {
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
          if (!sameClip) return onUnavailable();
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
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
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

/** Progressive private playback with native controls, as in the previous Operator player. */
function PreviewPlayer({ source, onError }: { source: VideoSource; onError: () => void }) {
  const player = useVideoPlayer(source, instance => {
    instance.loop = false;
    instance.staysActiveInBackground = false;
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const failure = useRef(onError);
  failure.current = onError;
  useEffect(() => {
    if (status === 'error') {
      failure.current();
      return;
    }
    if (status === 'readyToPlay') return;
    const timer = setTimeout(() => failure.current(), 20000);
    return () => clearTimeout(timer);
  }, [status]);

  return (
    <View>
      <VideoView player={player} style={styles.video} contentFit="contain" nativeControls
        allowsPictureInPicture={false} fullscreenOptions={{ enable: true }} />
      {status !== 'readyToPlay' ? (
        <Text accessibilityLiveRegion="polite" style={styles.message}>Đang mở video…</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  video: { width: '100%', aspectRatio: 16 / 9, borderRadius: 12, backgroundColor: colors.neutral },
  notice: { alignItems: 'center', paddingVertical: 16, gap: 12 },
  message: { ...typography.bodyMd, color: colors.secondary, textAlign: 'center' },
});
