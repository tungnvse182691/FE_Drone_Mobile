import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { AccessibilityInfo, ActivityIndicator, Animated, AppState, Easing, StyleSheet, Text, View } from 'react-native';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { UploadTransferRate } from '../../src/components/drone/UploadTransferRate';
import { uploadRateNow, uploadRateSample, type UploadRateSample } from '../../src/components/drone/uploadRate';
import { formatVideoBytes } from '../../src/components/drone/fileDisplay';
import { Card } from '../../src/components/Card';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { Button } from '../../src/components/Button';
import { warmColors as colors, radius, warmTypography as typography } from '../../src/design-tokens';
import { uuidv4 } from '../../src/utils/uuid';
import { prepareDroneB6File } from '../../src/api/droneB6FileSource';
import { describeDroneB6Clip, getDroneB6LegUpload, normalizeDroneSupplementAction } from '../../src/api/droneB6LegUpload';
import { isDroneB6MissionEtag } from '../../src/api/droneB6Etag';
import { b6UploadFileName, DroneB6JournalError, hasNativeDroneB6Journal, openDroneB6Journal } from '../../src/api/droneB6Journal';
import {
  attachLegClipM18,
  classifyDroneB6WriteError,
  getDroneMissionCoverageM19,
  getDroneMissionDetailM16,
  uploadB6MissionFileM25ToM29,
  type AttachLegClipInputM18,
  type B6UploadTiming,
  type B6UploadProgress,
  type B6UploadSource,
  type DroneMissionCoverageM19,
} from '../../src/api/droneB6Api';

type B6PickedFile = {
  name: string;
  size: number;
  preparationSeconds: number;
  mediaType: string;
  source: B6UploadSource;
  checksumSha256: string;
  idempotencyKey: string;
  progress: B6UploadProgress;
};

type B6UploadStage = 'PREPARE' | B6UploadTiming['phase'] | 'ATTACH';

const stageLabels: Record<B6UploadStage, string> = {
  PREPARE: 'Đang kiểm tra video…',
  TRANSFER: 'Đang tải video lên…',
  VERIFY: 'Đang chờ máy chủ xác minh.',
  ATTACH: 'Đang gắn clip vào chặng…',
};

const shimmerWidth = 44;

function UploadShimmer({ width }: { width: number }) {
  const [position] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const shimmer = Animated.loop(Animated.timing(position, {
      toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    }));
    let mounted = true;
    let reduceMotion = true;
    let motionChanged = false;
    const sync = (state = AppState.currentState) => {
      shimmer.stop();
      position.setValue(0);
      if (!reduceMotion && (!state || state === 'active')) shimmer.start();
    };
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => {
      motionChanged = true;
      reduceMotion = enabled;
      sync();
    });
    const app = AppState.addEventListener('change', sync);
    void AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (!mounted || motionChanged) return;
      reduceMotion = enabled;
      sync();
    }).catch(() => {});
    return () => {
      mounted = false;
      motion.remove();
      app.remove();
      shimmer.stop();
    };
  }, [position]);

  return (
    <Animated.View pointerEvents="none" style={[styles.shimmer, {
      transform: [{ translateX: position.interpolate({ inputRange: [0, 1], outputRange: [-shimmerWidth, width] }) }],
    }]}>
      <View style={styles.shimmerCore} />
    </Animated.View>
  );
}

function UploadProgress({ acknowledged, total, transferring, rate }: {
  acknowledged: number; total: number; transferring: boolean; rate: UploadRateSample | null;
}) {
  const [fillWidth, setFillWidth] = useState(0);
  const percent = Math.floor(acknowledged * 100 / total);
  return (
    <View testID="b6-transfer-progress" style={styles.progressBlock}>
      <View style={styles.progressHeading}>
        {transferring && (
          <View style={styles.progressTitle}>
            {acknowledged === 0 && <ActivityIndicator size="small" color={colors.primary} />}
            <Text style={styles.heading}>{stageLabels.TRANSFER}</Text>
          </View>
        )}
        <Text style={styles.percentage}>{percent}%</Text>
      </View>
      <View style={styles.progressTrack} accessibilityRole="progressbar"
        accessibilityLabel="Dung lượng video đã tải" accessibilityValue={{ min: 0, max: 100, now: percent }}>
        <View style={[styles.progressFill, { width: `${acknowledged * 100 / total}%` }]}
          onLayout={event => setFillWidth(event.nativeEvent.layout.width)}>
          {transferring && fillWidth > 0 && <UploadShimmer width={fillWidth} />}
        </View>
      </View>
      <View style={styles.progressDetails}>
        <Text style={styles.caption}>{formatVideoBytes(acknowledged)} / {formatVideoBytes(total)}</Text>
        {transferring && <UploadTransferRate sample={rate} />}
      </View>
    </View>
  );
}

function b6UploadFailureMessage(error: unknown): string {
  if (error instanceof DroneB6JournalError) {
    return error.message === 'b6_journal_busy'
      ? 'Chặng bay đang được xử lý ở màn hình khác.'
      : 'Không mở hoặc lưu được tiến trình được bảo vệ. Vui lòng kiểm tra bộ nhớ trên thiết bị và thử lại.';
  }
  const failure = error as { message?: string; storageCode?: string; response?: { status?: number } } | null;
  const code = failure?.message ?? '';
  if (code === 'b6_upload_session_expired' || code === 'b6_upload_verification_expired') {
    return 'Phiên tải video đã hết hạn. Tiến trình đã lưu vẫn được giữ. Hãy kiểm tra lại chuyến bay trước khi bắt đầu lần tải mới.';
  }
  if (code === 'b6_part_url_unavailable' || failure?.storageCode === 'RequestExpired' || failure?.storageCode === 'ExpiredToken') {
    return 'Đường tải một phần video đã hết hạn hoặc chưa sẵn sàng. Thử lại để lấy đường tải mới cho phần còn thiếu.';
  }
  if (failure?.storageCode && failure.response?.status === 403) {
    return 'Đường tải video bị từ chối. Tiến trình đã lưu vẫn được giữ.';
  }
  if (failure?.response?.status === 401 || failure?.response?.status === 403) {
    return 'Phiên đăng nhập hoặc quyền tải video đã thay đổi. Kiểm tra lại tài khoản trước khi tiếp tục.';
  }
  if (code === 'b6_upload_verification_pending') {
    return 'Tệp đã tải lên nhưng máy chủ chưa xác minh xong. Chưa gắn clip; vui lòng thử lại sau ít giây.';
  }
  if (code === 'b6_upload_completion_conflict' || code === 'b6_upload_session_version_invalid') {
    return 'Chưa chốt được phiên bản hiện tại của lượt tải. Các phần đã lưu vẫn được giữ. Bấm thử lại để đối soát với máy chủ.';
  }
  if (code.startsWith('b6_upload_verification_')) {
    return 'Tệp chưa vượt qua bước xác minh toàn vẹn của máy chủ. Vui lòng chọn lại tệp hợp lệ và thử lại.';
  }
  if (code.startsWith('b6_file_metadata_')) {
    return 'Thông tin đối chiếu tệp trên máy chủ không khớp. Vui lòng chọn lại tệp và thử lại.';
  }
  if (code === 'b6_etag_required') {
    return 'Chưa lấy được phiên bản mới nhất của chuyến bay. Vui lòng tải lại chuyến bay trước khi nộp.';
  }
  return 'Quá trình tải tệp bị gián đoạn. Tệp đã chọn vẫn được giữ; bấm thử lại để tiếp tục.';
}

type B6UploadRouteParams = {
  projectId?: string;
  missionId?: string;
  legId?: string;
  legDisplay?: string;
  stripDisplay?: string;
  parentLegId?: string;
  uploadTargetId?: string;
  geometryVersion?: string;
  etag?: string;
  supplementAction?: string;
  replacesClipId?: string;
  recoverPendingClip?: string;
};

export default function DroneUploadScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<B6UploadRouteParams>();
  const { projectId: b6ProjectId, missionId: b6MissionId, legId: b6LegId } = params;
  const b6MissingIdentity = [b6ProjectId, b6MissionId, b6LegId].some(id => typeof id !== 'string' || !id);
  const b6SupplementAction = normalizeDroneSupplementAction(params.supplementAction ?? '');
  const isB6VideoReplacement = b6SupplementAction === 'REPLACE_VIDEO';
  const b6RecoveryOnly = params.recoverPendingClip === 'yes';
  const b6Scope = useOperatorReadScope(!b6MissingIdentity ? `b6-upload:${params.projectId}:${params.missionId}:${params.legId}` : '');
  const [b6PickedVideo, setB6PickedVideo] = useState<B6PickedFile | null>(null);
  const [b6UploadedVideoFileId, setB6UploadedVideoFileId] = useState<string | null>(null);
  const [b6Etag, setB6Etag] = useState(params.etag ?? '');
  const [b6GeometryVersion, setB6GeometryVersion] = useState(params.geometryVersion ?? '');
  const [b6UploadTargetId, setB6UploadTargetId] = useState(params.uploadTargetId ?? '');
  const [b6Preparing, setB6Preparing] = useState(false);
  const [b6Stage, setB6Stage] = useState<B6UploadStage>('PREPARE');
  const [b6AcknowledgedBytes, setB6AcknowledgedBytes] = useState(0);
  const [b6Rate, setB6Rate] = useState<UploadRateSample | null>(null);
  const [b6Submitting, setB6Submitting] = useState(false);
  const [b6Paused, setB6Paused] = useState(false);
  const [b6NeedsReload, setB6NeedsReload] = useState(false);
  const [b6RouteChanged, setB6RouteChanged] = useState(false);
  const [b6AttachAccepted, setB6AttachAccepted] = useState(false);
  const [b6OutcomeUnknown, setB6OutcomeUnknown] = useState(false);
  const [b6CoverageUnavailable, setB6CoverageUnavailable] = useState(false);
  const [b6DataScope, setB6DataScope] = useState(b6Scope.key);
  const [b6StatusMessage, setB6StatusMessage] = useState<string | null>(null);
  const [b6ErrorMessage, setB6ErrorMessage] = useState<string | null>(null);
  const [b6Coverage, setB6Coverage] = useState<DroneMissionCoverageM19 | null>(null);
  const [b6RecoveryLoading, setB6RecoveryLoading] = useState(!b6MissingIdentity && hasNativeDroneB6Journal);
  const b6LockRef = useRef(false);
  const b6TransferAbort = useRef<AbortController | null>(null);
  useFocusEffect(useCallback(() => {
    return () => { b6TransferAbort.current?.abort(); };
  }, [b6Scope.key]));
  const b6PendingAttach = useRef<AttachLegClipInputM18 | null>(null);

  useEffect(() => {
    if (b6MissingIdentity || b6DataScope === b6Scope.key) return;
    setB6DataScope(b6Scope.key);
    setB6PickedVideo(null);
    setB6Stage('PREPARE');
    setB6AcknowledgedBytes(0);
    setB6Rate(null);
    setB6UploadedVideoFileId(null);
    setB6Etag('');
    setB6GeometryVersion('');
    setB6UploadTargetId('');
    setB6NeedsReload(false);
    setB6RouteChanged(false);
    setB6AttachAccepted(false);
    setB6OutcomeUnknown(false);
    setB6Paused(false);
    setB6StatusMessage(null);
    setB6ErrorMessage(null);
    setB6Coverage(null);
    setB6CoverageUnavailable(false);
    b6PendingAttach.current = null;
  }, [b6MissingIdentity, b6DataScope, b6Scope.key]);

  useEffect(() => {
    if (b6MissingIdentity || !b6ProjectId || !b6MissionId || !b6LegId) return;
    const isCurrent = b6Scope.capture();
    if (!isCurrent()) return;
    let active = true;
    const journal = openDroneB6Journal({ projectId: b6ProjectId, missionId: b6MissionId, legId: b6LegId }, () => {
      if (!isCurrent() || !active) throw new Error('b6_upload_scope_changed');
    });
    if (!journal.persistent) {
      setB6RecoveryLoading(false);
      return;
    }
    setB6RecoveryLoading(true);
    void journal.readAttach().then(record => {
      if (!active || !isCurrent() || !record) return;
      if (record.state === 'PENDING') {
        b6PendingAttach.current = record.request;
        setB6Stage('ATTACH');
        setB6OutcomeUnknown(true);
        setB6ErrorMessage('Có yêu cầu đã lưu trên thiết bị. Bấm kiểm tra lại để xác nhận kết quả gửi.');
      } else if (
        record.state !== 'REJECTED' && !record.request.telemetryFileId && record.request.geometryVersion === params.geometryVersion &&
        (record.request.replacesClipId ?? '') === (params.replacesClipId ?? '')
      ) {
        setB6AttachAccepted(true);
        setB6StatusMessage(record.state === 'ACCEPTED_PENDING_CHECK'
          ? 'Đã tiếp nhận — clip đang kiểm tra độ phủ, chưa phải kết luận đạt.'
          : 'Đã gắn clip cho chặng.');
      }
    }).catch(error => {
      if (active && isCurrent()) setB6ErrorMessage(b6UploadFailureMessage(error));
    }).finally(() => {
      if (active && isCurrent()) setB6RecoveryLoading(false);
    });
    return () => { active = false; };
  }, [b6MissingIdentity, b6ProjectId, b6MissionId, b6LegId, b6Scope.capture, params.geometryVersion, params.replacesClipId]);

  const pickB6LocalFile = async () => {
    if (b6LockRef.current || b6RecoveryLoading || b6RecoveryOnly || b6Preparing || b6AttachAccepted ||
        b6PendingAttach.current || b6RouteChanged) return;
    const isCurrent = b6Scope.capture();
    if (!isCurrent()) return;
    b6LockRef.current = true;
    setB6Preparing(true);
    setB6ErrorMessage(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ['video/mp4'], copyToCacheDirectory: false });
      if (!isCurrent() || result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      const name = b6UploadFileName(asset.name.trim());
      if (!/\.mp4$/i.test(name)) throw new Error('b6_original_mp4_required');
      const startedAt = uploadRateNow();
      const prepared = await prepareDroneB6File(asset.file, asset.file ? null : new File(asset.uri), () => {
        if (!isCurrent()) throw new Error('b6_upload_scope_changed');
      });
      if (!isCurrent()) return;
      const sizeBytes = prepared.source.sizeBytes;
      const preparedInSeconds = Math.floor((uploadRateNow() - startedAt) / 1000);
      setB6PickedVideo({
        name, size: sizeBytes, mediaType: 'video/mp4', ...prepared,
        preparationSeconds: preparedInSeconds,
        idempotencyKey: uuidv4(), progress: { parts: [] },
      });
      setB6UploadedVideoFileId(null);
      setB6Stage('PREPARE');
      setB6AcknowledgedBytes(0);
      setB6Paused(false);
      setB6Rate(null);
      setB6StatusMessage(null);
      if (hasNativeDroneB6Journal && b6ProjectId && b6MissionId && b6LegId && b6UploadTargetId && b6GeometryVersion) {
        try {
          const journal = openDroneB6Journal({ projectId: b6ProjectId, missionId: b6MissionId, legId: b6LegId }, () => {
            if (!isCurrent()) throw new Error('b6_upload_scope_changed');
          });
          const saved = await journal.readTransfer(
            { uploadTargetId: b6UploadTargetId, geometryVersion: b6GeometryVersion },
            { purpose: 'SURVEY_VIDEO', checksumSha256: prepared.checksumSha256, mediaType: 'video/mp4', sizeBytes },
          );
          const partSize = saved?.progress.session?.partSizeBytes;
          if (isCurrent() && saved && partSize) {
            const bytes = saved.progress.parts.reduce((sum, { partNumber }) =>
              sum + Math.min(partSize, sizeBytes - (partNumber - 1) * partSize), 0);
            setB6AcknowledgedBytes(bytes);
          }
        } catch (error) {
          if (isCurrent()) setB6ErrorMessage(b6UploadFailureMessage(error));
        }
      }
    } catch (error) {
      if (isCurrent()) {
        setB6Stage('PREPARE');
        setB6ErrorMessage((error as Error | null)?.message === 'b6_original_mp4_required'
          ? 'Hãy chọn video MP4 gốc từ thiết bị.'
          : 'Không đọc được tệp đã chọn. Hãy chọn lại đúng video MP4 gốc để tiếp tục.');
      }
    } finally {
      b6LockRef.current = false;
      setB6Preparing(false);
    }
  };

  const readB6Coverage = async () => {
    if (!params.projectId || !params.missionId) return;
    const isCurrent = b6Scope.capture();
    if (!isCurrent()) return;
    try {
      const coverage = await getDroneMissionCoverageM19(params.projectId, params.missionId);
      if (!isCurrent()) return;
      setB6Coverage(coverage);
      setB6CoverageUnavailable(false);
      return coverage;
    } catch {
      if (isCurrent()) setB6CoverageUnavailable(true);
    }
  };

  const reloadB6MissionVersion = async () => {
    if (!params.projectId || !params.missionId || !params.legId || b6RouteChanged) return null;
    const isCurrent = b6Scope.capture();
    if (!isCurrent()) return null;
    try {
      const { data: mission, etag } = await getDroneMissionDetailM16(params.projectId, params.missionId);
      if (!isCurrent()) return null;
      if (!isDroneB6MissionEtag(etag)) throw new Error('b6_etag_required');

      const upload = getDroneB6LegUpload(mission, params.legId, null);
      const leg = mission.legs.find((item) => item.legId === params.legId);
      const uploadTargetId = mission.uploadTargetId;
      const geometryVersion = mission.route.geometryVersion;
      if (
        mission.missionId !== params.missionId || !upload ||
        (b6GeometryVersion && b6GeometryVersion !== geometryVersion) ||
        (b6UploadTargetId && b6UploadTargetId !== uploadTargetId) ||
        (params.parentLegId || '') !== (leg?.parentLegId || '') ||
        b6SupplementAction !== upload.action ||
        (params.replacesClipId || '') !== (upload.replacesClipId || '')
      ) {
        setB6Etag('');
        setB6NeedsReload(false);
        setB6RouteChanged(true);
        return null;
      }
      setB6Etag(etag);
      setB6GeometryVersion(geometryVersion);
      setB6UploadTargetId(uploadTargetId);
      setB6NeedsReload(false);
      return { etag, geometryVersion, uploadTargetId };
    } catch {
      if (isCurrent()) {
        setB6Etag('');
        setB6NeedsReload(true);
      }
      return null;
    }
  };

  const handleB6AttachClip = async () => {
    if (
      b6LockRef.current || b6RecoveryLoading || b6AttachAccepted || b6RouteChanged || b6MissingIdentity ||
      b6DataScope !== b6Scope.key || !params.projectId || !params.missionId || !params.legId
    ) return;
    const isCurrent = b6Scope.capture();
    if (!isCurrent()) return;
    const transfer = new AbortController();
    b6TransferAbort.current = transfer;
    const assertCurrent = () => {
      if (!isCurrent() || transfer.signal.aborted) throw new Error('b6_upload_scope_changed');
    };

    const { projectId, missionId, legId } = params;
    const journal = openDroneB6Journal({ projectId, missionId, legId }, assertCurrent);
    let releaseJournal: (() => void) | undefined;
    let replaying = false;
    b6LockRef.current = true;
    setB6Stage(b6PendingAttach.current || b6UploadedVideoFileId || b6RecoveryOnly ? 'ATTACH' : 'PREPARE');
    setB6Submitting(true);
    setB6Paused(false);
    setB6ErrorMessage(null);
    setB6StatusMessage(null);

    const observeAttach = async (request: AttachLegClipInputM18) => {
      const [mission, coverage] = await Promise.all([
        getDroneMissionDetailM16(projectId, missionId), readB6Coverage(),
      ]);
      assertCurrent();
      if (mission.data.missionId !== missionId || mission.data.route.geometryVersion !== request.geometryVersion) return 'changed';
      const clip = mission.data.clips.find(item => item.legId === legId);
      if (clip && clip.videoFileId === request.videoFileId && clip.clipId !== request.replacesClipId) {
        const observed = coverage?.missionId === missionId && coverage.legs.some(item => item.legId === legId && item.clipId === clip.clipId);
        if (!observed) return 'unconfirmed';
        await journal.saveAttach({ state: 'ACCEPTED', request });
        assertCurrent();
        b6PendingAttach.current = null;
        setB6OutcomeUnknown(false);
        setB6AttachAccepted(true);
        setB6ErrorMessage(null);
        setB6StatusMessage('Đã ghi nhận clip trên chặng. Xem kết quả ở phần đối soát độ phủ.');
        return 'accepted';
      }
      const target = getDroneB6LegUpload(mission.data, legId, coverage ?? null);
      return target && (target.replacesClipId ?? null) === (request.replacesClipId ?? null) ? 'writable' : 'changed';
    };

    try {
      releaseJournal = journal.acquire();
      const previous = await journal.readAttach();
      const pending = previous?.state === 'PENDING'
        ? previous.request
        : journal.persistent ? null : b6PendingAttach.current;
      b6PendingAttach.current = pending;
      if (
        previous && previous.state !== 'PENDING' && previous.state !== 'REJECTED' && !previous.request.telemetryFileId &&
        previous.request.geometryVersion === b6GeometryVersion &&
        (previous.request.replacesClipId ?? '') === (params.replacesClipId ?? '')
      ) {
        setB6AttachAccepted(true);
        setB6StatusMessage('Đã tiếp nhận clip cho chặng. Xem kết quả ở phần đối soát độ phủ.');
        await readB6Coverage();
        return;
      }
      const dispatch = async (request: AttachLegClipInputM18) => {
        assertCurrent();
        const result = await attachLegClipM18(projectId, missionId, legId, request);
        assertCurrent();
        await journal.saveAttach({ state: result.acceptedPendingCheck ? 'ACCEPTED_PENDING_CHECK' : 'ACCEPTED', request });
        assertCurrent();
        b6PendingAttach.current = null;
        setB6OutcomeUnknown(false);
        setB6AttachAccepted(true);
        setB6StatusMessage(
          result.acceptedPendingCheck
            ? 'Đã tiếp nhận — clip đang kiểm tra độ phủ, chưa phải kết luận đạt.'
            : 'Đã gắn clip cho chặng.',
        );
        await readB6Coverage();
      };
      if (pending?.telemetryFileId) {
        setB6Stage('ATTACH');
        setB6ErrorMessage('Lệnh đã lưu có tệp GPS riêng. Vui lòng kiểm tra trạng thái clip của chặng.');
        await readB6Coverage();
        return;
      }
      if (pending) {
        setB6Stage('ATTACH');
        replaying = true;
        let observed;
        try { observed = await observeAttach(pending); }
        catch (error) {
          if (isCurrent() && !transfer.signal.aborted) setB6ErrorMessage(b6UploadFailureMessage(error));
          return;
        }
        if (observed !== 'writable') {
          if (observed !== 'accepted') setB6ErrorMessage('Chưa đối soát được yêu cầu với chặng hiện tại. Lệnh đã lưu vẫn được giữ.');
          return;
        }
        await dispatch(pending);
        return;
      }
      if (b6RecoveryOnly) {
        setB6ErrorMessage('Không còn yêu cầu nào đang chờ xác nhận. Vui lòng quay lại chi tiết chuyến bay.');
        return;
      }

      if (!b6PickedVideo && !b6UploadedVideoFileId) {
        setB6ErrorMessage('Hãy chọn video MP4 gốc của chặng bay.');
        return;
      }

      let effectiveEtag = b6Etag.trim();
      let effectiveGeometryVersion = b6GeometryVersion.trim();
      let effectiveUploadTargetId = b6UploadTargetId.trim();

      if (previous?.state === 'REJECTED' || !isDroneB6MissionEtag(effectiveEtag) || !effectiveUploadTargetId || !effectiveGeometryVersion) {
        setB6StatusMessage('Đang tải phiên bản mới nhất của chuyến bay...');
        const refreshed = await reloadB6MissionVersion();
        assertCurrent();
        if (!refreshed || !refreshed.etag) {
          setB6StatusMessage(null);
          setB6ErrorMessage('Chưa lấy được phiên bản mới nhất của chuyến bay. Vui lòng tải lại trước khi nộp.');
          return;
        }
        effectiveEtag = refreshed.etag;
        effectiveGeometryVersion = refreshed.geometryVersion;
        effectiveUploadTargetId = refreshed.uploadTargetId;
      }

      if (!effectiveUploadTargetId) {
        setB6StatusMessage(null);
        setB6ErrorMessage('Thiếu đích tải tệp hợp lệ của chuyến bay. Vui lòng tải lại chuyến bay.');
        return;
      }

      let effectiveVideoId = b6UploadedVideoFileId ?? '';
      if (!effectiveVideoId && b6PickedVideo) {
        setB6Stage('TRANSFER');
        const context = { uploadTargetId: effectiveUploadTargetId, geometryVersion: effectiveGeometryVersion };
        const { checksumSha256, mediaType, source, size: sizeBytes } = b6PickedVideo;
        const file = { purpose: 'SURVEY_VIDEO' as const, checksumSha256, mediaType, sizeBytes };
        try {
          const upload = await journal.readTransfer(context, file) ?? {
            fileName: b6PickedVideo.name, idempotencyKey: b6PickedVideo.idempotencyKey,
            progress: journal.persistent ? { parts: [] } : b6PickedVideo.progress,
          };
          const checkpoint = (progress: B6UploadProgress) => journal.saveTransfer(context, file, { ...upload, progress });
          await checkpoint(upload.progress);
          setB6Rate(null);
          const uploaded = await uploadB6MissionFileM25ToM29({
            projectId, uploadTargetId: effectiveUploadTargetId, source, checksumSha256, mediaType,
            purpose: file.purpose, fileName: upload.fileName, idempotencyKey: upload.idempotencyKey,
          }, {
            progress: upload.progress, assertCurrent, checkpoint, signal: transfer.signal,
            verificationDelaysMs: journal.persistent ? [1000, 2000, 4000, 8000, 15000] : [],
            onProgress: sample => {
              assertCurrent();
              setB6Stage(sample.phase);
              setB6AcknowledgedBytes(sample.acknowledgedBytes);
              if (sample.phase === 'TRANSFER') {
                setB6Rate(previous => uploadRateSample(previous, sample.acknowledgedBytes, sizeBytes, uploadRateNow()));
              }
            },
          });
          assertCurrent();
          effectiveVideoId = uploaded.fileId;
          setB6UploadedVideoFileId(uploaded.fileId);
        } catch (uploadErr) {
          if (!isCurrent() || transfer.signal.aborted) return;
          setB6StatusMessage(null);
          setB6ErrorMessage(b6UploadFailureMessage(uploadErr));
          return;
        }
      }

      setB6Stage('ATTACH');
      const request = {
        videoFileId: effectiveVideoId, geometryVersion: effectiveGeometryVersion,
        replacesClipId: params.replacesClipId || null, ifMatch: effectiveEtag, idempotencyKey: uuidv4(),
      };
      await journal.saveAttach({ state: 'PENDING', request });
      b6PendingAttach.current = request;
      await dispatch(request);
    } catch (err) {
      if (!isCurrent() || transfer.signal.aborted) return;
      const pending = b6PendingAttach.current;
      const classified = classifyDroneB6WriteError(err);
      setB6StatusMessage(null);
      if (err instanceof DroneB6JournalError) {
        setB6OutcomeUnknown(Boolean(pending));
        setB6ErrorMessage(b6UploadFailureMessage(err));
      } else if (!replaying && (classified.kind === 'PRECONDITION_FAILED' || classified.code === 'stale_clip')) {
        if (pending && !(await recordB6Outcome(journal, 'REJECTED', pending))) return;
        setB6OutcomeUnknown(false);
        const refreshed = await reloadB6MissionVersion();
        if (!isCurrent()) return;
        if (classified.code === 'stale_clip') setB6RouteChanged(true);
        setB6ErrorMessage(
          refreshed && classified.code !== 'stale_clip'
            ? 'Phiên bản chuyến bay đã thay đổi và vừa được cập nhật mới nhất. Vui lòng bấm nộp lại để tiếp tục.'
            : 'Thông tin chuyến bay đã thay đổi. Vui lòng kiểm tra lại chặng bay.',
        );
      } else if (pending && (replaying || classified.kind === 'UNKNOWN_OUTCOME')) {
        setB6OutcomeUnknown(true);
        setB6ErrorMessage('Chưa rõ máy chủ đã nhận clip. Đang đọc lại chuyến bay và độ phủ để đối soát.');
        const observed = await observeAttach(pending).catch(() => null);
        if (isCurrent() && !transfer.signal.aborted && observed !== 'accepted') {
          setB6ErrorMessage('Chưa xác nhận được kết quả gửi. Bạn có thể kiểm tra lại bằng cùng yêu cầu.');
        }
      } else {
        if (pending && !(await recordB6Outcome(journal, 'REJECTED', pending))) return;
        setB6OutcomeUnknown(false);
        setB6ErrorMessage(classified.message);
      }
    } finally {
      releaseJournal?.();
      if (b6TransferAbort.current === transfer) b6TransferAbort.current = null;
      b6LockRef.current = false;
      setB6Submitting(false);
    }
  };

  const recordB6Outcome = async (
    journal: ReturnType<typeof openDroneB6Journal>,
    state: 'ACCEPTED' | 'REJECTED',
    request: AttachLegClipInputM18,
  ) => {
    try {
      await journal.saveAttach({ state, request });
      b6PendingAttach.current = null;
      return true;
    } catch (error) {
      setB6OutcomeUnknown(true);
      setB6ErrorMessage(b6UploadFailureMessage(error));
      return false;
    }
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(drone)/requests');
    }
  };

  if (!b6MissingIdentity && (!b6Scope.key || b6DataScope !== b6Scope.key)) {
    return <SafeAreaScreen appearance="operator"><Text>Cần phiên Operator hợp lệ để chọn tệp.</Text></SafeAreaScreen>;
  }
  const currentLeg = b6Coverage?.legs.find(leg => leg.legId === b6LegId);
  const clipDescription = describeDroneB6Clip(currentLeg?.state, currentLeg?.reason);
  const b6CoverageText = b6Coverage?.complete && !b6Coverage.missingIntervals.length
    ? 'Đã xác nhận đủ độ phủ toàn tuyến'
    : b6CoverageUnavailable ? 'Chưa tải được kết quả độ phủ'
    : currentLeg ? clipDescription.label
    : 'Chờ kết quả kiểm tra độ phủ';
  const readyFiles = Boolean(b6PickedVideo);
  const checkedFiles = Boolean(b6UploadedVideoFileId || b6AttachAccepted || (b6OutcomeUnknown && !b6PendingAttach.current?.telemetryFileId));
  const acknowledged = b6PickedVideo ? Math.min(b6AcknowledgedBytes, b6PickedVideo.size) : 0;
  const transferred = checkedFiles || Boolean(b6PickedVideo && acknowledged === b6PickedVideo.size);
  const activeStage = b6Preparing ? 'PREPARE' : b6Submitting && !b6Paused ? b6Stage : null;
  const transferring = activeStage === 'TRANSFER';
  const uploadStatus = activeStage ? stageLabels[activeStage]
    : b6AttachAccepted ? 'Máy chủ đã tiếp nhận clip.'
    : b6OutcomeUnknown ? 'Chờ đối soát yêu cầu gắn clip.'
    : b6Paused ? 'Đã tạm dừng.'
    : b6ErrorMessage ? 'Tiến trình đã lưu.'
    : checkedFiles ? 'Đã xác minh trên máy chủ.'
    : acknowledged ? 'Đã khôi phục tiến trình tải.'
    : null;
  const submitLabel = b6RecoveryLoading ? 'Đang đọc yêu cầu đã lưu…'
    : b6Submitting ? (transferring ? 'Đang gửi video…' : activeStage ? stageLabels[activeStage] : 'Đang tạm dừng…')
    : b6AttachAccepted ? 'Đã tiếp nhận clip'
    : b6OutcomeUnknown || b6RecoveryOnly ? 'Kiểm tra lại yêu cầu'
    : b6Paused || (acknowledged > 0 && !checkedFiles) ? 'Tiếp tục tải'
    : 'Gắn clip vào chặng bay';
  const preparationSeconds = b6PickedVideo?.preparationSeconds ?? 0;
  const legSteps: { stage: B6UploadStage; title: string; sub: string; done: boolean }[] = [
    { stage: 'PREPARE', title: '1. Chọn video MP4 gốc',
      sub: preparationSeconds > 0 ? `Đã chuẩn bị trong ${preparationSeconds} giây`
        : readyFiles || checkedFiles ? 'Đã có video' : 'Chờ chọn video từ thiết bị', done: readyFiles || checkedFiles },
    { stage: 'TRANSFER', title: '2. Tải video lên máy chủ',
      sub: transferred ? 'Đã truyền đủ dung lượng' : acknowledged ? `Đã ghi nhận ${formatVideoBytes(acknowledged)}` : 'Chờ tải video', done: transferred },
    { stage: 'VERIFY', title: '3. Chờ máy chủ xác minh',
      sub: checkedFiles ? 'Đã xác minh toàn vẹn tệp' : 'Chờ xác minh tệp đã tải', done: checkedFiles },
    { stage: 'ATTACH', title: '4. Gắn clip vào chặng',
      sub: b6AttachAccepted ? 'Máy chủ đã tiếp nhận' : b6OutcomeUnknown ? 'Chờ đối soát yêu cầu' : 'Chờ gắn clip đã xác minh', done: b6AttachAccepted },
  ];
  return (
    <SafeAreaScreen
      appearance="operator"
      scroll
      header={<AppHeader title="Gắn clip chặng bay" subtitle={params.legDisplay || ''}
        variant="operatorCompact" showBack showProfile={false} onBack={() => router.back()} />}
    >
      {b6MissingIdentity ? (
        <Card style={styles.card}>
          <Text style={styles.heading}>Thiếu thông tin chặng bay</Text>
          <Text style={styles.caption}>Vui lòng quay lại chi tiết chuyến bay và chọn đúng chặng cần nộp clip.</Text>
          <Button appearance="warm" variant="secondary" title="Quay lại" onPress={() => router.back()} />
        </Card>
      ) : (
        <>
          <Card style={[styles.card, styles.b6Facts]}>
            <Text style={styles.heading}>
              {b6RecoveryOnly ? 'Đối soát clip đã gửi' : params.parentLegId ? 'Chặng con bổ sung' : 'Đối chiếu clip chặng'}
            </Text>
            {(params.legDisplay || params.stripDisplay) && <View style={styles.b6FactLine}>
              <Text style={styles.caption}>Chặng mục tiêu</Text>
              <Text style={styles.b6FileName}>{[params.legDisplay, params.stripDisplay && `Dải ${params.stripDisplay}`].filter(Boolean).join(' · ')}</Text>
            </View>}
            {isB6VideoReplacement ? (
              <Text style={styles.caption}>Chọn MP4 gốc mới cho chặng được yêu cầu thay clip.</Text>
            ) : null}
          </Card>

          <Card style={[styles.card, styles.b6PickerCard]}>
            <View style={styles.b6PickerBlock}>
              <View style={styles.row}>
                <View style={styles.fileIcon}>
                  <MaterialIcons name="videocam" size={24} color={colors.secondary} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.heading}>Video khảo sát (MP4)</Text>
                  <Text style={styles.caption}>Video gốc từ thiết bị</Text>
                </View>
                <AnimatedPressable
                  testID="b6-pick-video"
                  accessibilityRole="button"
                  accessibilityLabel="Chọn tệp video khảo sát"
                  disabled={b6RecoveryLoading || b6RecoveryOnly || b6Submitting || b6Preparing || b6AttachAccepted || b6RouteChanged || b6OutcomeUnknown}
                  onPress={() => void pickB6LocalFile()}
                  android_ripple={{ color: operatorAppearance.pressed }}
                  style={styles.chooseFile}
                >
                  <MaterialIcons name={b6PickedVideo ? 'swap-horiz' : 'add'} size={20} color={colors.secondary} />
                  <Text style={styles.chooseLabel}>{b6PickedVideo ? 'Đổi tệp' : 'Chọn tệp'}</Text>
                </AnimatedPressable>
              </View>
              {b6PickedVideo ? (
                <View style={styles.fileRow}>
                  <MaterialIcons name="insert-drive-file" size={20} color={colors.secondary} />
                  <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                    <Text numberOfLines={2} ellipsizeMode="middle" style={styles.b6FileName}>
                      {b6PickedVideo.name}
                    </Text>
                    <Text style={styles.caption}>{formatVideoBytes(b6PickedVideo.size)}</Text>
                  </View>
                </View>
              ) : (
                <Text style={styles.caption}>Nếu đang tải dở, hãy chọn lại đúng video MP4 gốc để tiếp tục.</Text>
              )}
            </View>

            {uploadStatus && !transferring && (
              <View style={styles.row}>
                {activeStage && <ActivityIndicator size="small" color={colors.primary} />}
                <Text style={styles.heading}>{uploadStatus}</Text>
              </View>
            )}
            {b6PickedVideo && (transferring || acknowledged > 0) && (
              <UploadProgress acknowledged={acknowledged} total={b6PickedVideo.size} transferring={transferring} rate={b6Rate} />
            )}
            {transferring ? (
              <AnimatedPressable accessibilityRole="button" testID="b6-pause-upload" style={styles.chooseFile}
                onPress={() => {
                  b6TransferAbort.current?.abort();
                  setB6Paused(true);
                  setB6OutcomeUnknown(Boolean(b6PendingAttach.current));
                }}>
                <MaterialIcons name="pause" size={18} color={colors.secondary} />
                <Text style={styles.chooseLabel}>Tạm dừng tải lên</Text>
              </AnimatedPressable>
            ) : null}
            {b6NeedsReload && !b6RouteChanged ? (
              <AnimatedPressable
                testID="b6-reload-mission"
                accessibilityRole="button"
                accessibilityLabel="Tải lại phiên bản chuyến bay"
                disabled={b6Submitting}
                onPress={() => void reloadB6MissionVersion()}
                style={styles.chooseFile}
              >
                <MaterialIcons name="refresh" size={18} color={colors.secondary} />
                <Text style={styles.chooseLabel}>Tải lại phiên bản chuyến bay</Text>
              </AnimatedPressable>
            ) : null}

            <AnimatedPressable
              testID="b6-submit-clip"
              accessibilityRole="button"
              accessibilityLabel={submitLabel}
              disabled={b6RecoveryLoading || b6Submitting || b6Preparing || b6AttachAccepted || b6RouteChanged}
              onPress={() => void handleB6AttachClip()}
              style={[styles.b6SubmitBtn, (b6RecoveryLoading || b6Submitting || b6Preparing || b6AttachAccepted || b6RouteChanged) && styles.b6Disabled]}
            >
              <Text style={styles.b6SubmitBtnText}>{submitLabel}</Text>
            </AnimatedPressable>
          </Card>

          {b6RouteChanged ? (
            <Card style={styles.card}>
              <Text style={styles.caption}>Hãy quay lại chi tiết chuyến bay để kiểm tra trước khi nộp.</Text>
            </Card>
          ) : null}
          {b6ErrorMessage ? (
            <Card style={styles.card}>
              <Text accessibilityRole="alert" style={styles.error}>{b6ErrorMessage}</Text>
            </Card>
          ) : null}
          {b6StatusMessage ? (
            <Card style={styles.card}>
              <Text style={styles.caption}>{b6StatusMessage}</Text>
            </Card>
          ) : null}
          <Card style={[styles.card, styles.b6PickerCard]}>
            <View testID="b6-leg-timeline" style={styles.b6TimelineBox}>
              <Text accessibilityRole="header" style={styles.heading}>Tiến trình chặng</Text>
              {legSteps.map(step => {
                const active = activeStage === step.stage;
                const failed = Boolean(!activeStage && b6ErrorMessage && !b6AttachAccepted && b6Stage === step.stage);
                return (
                  <View key={step.stage} style={styles.b6TimelineItem}>
                    {active ? <ActivityIndicator size="small" color={colors.primary} /> : (
                      <MaterialIcons name={failed ? 'error-outline' : step.done ? 'check-circle-outline' : 'radio-button-unchecked'}
                        size={20} color={failed ? colors.error : step.done ? colors.positive : colors.secondary} />
                    )}
                    <View style={styles.b6TimelineCopy}>
                      <Text style={[styles.b6FileName, active && styles.activeStep]}>{step.title}</Text>
                      <Text style={failed ? styles.stepError : styles.caption}>
                        {failed ? 'Cần kiểm tra bước này' : active ? stageLabels[step.stage]
                          : b6Paused && step.stage === 'TRANSFER' ? 'Đã tạm dừng' : step.sub}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </Card>
          {b6Coverage || b6AttachAccepted || b6OutcomeUnknown ? (
            <Card style={styles.card}>
              <Text style={styles.heading}>Đối soát độ phủ</Text>
              <Text style={styles.caption}>
                {b6CoverageUnavailable ? 'Chưa tải được kết quả độ phủ. Vui lòng thử lại.' : b6CoverageText}
              </Text>
              {clipDescription.message && <Text style={styles.caption}>{clipDescription.message}</Text>}
              {b6Coverage?.missingIntervals.map(gap => (
                <Text key={[gap.stripId, gap.fromM, gap.toM].join(':')} style={styles.caption}>
                  Dải {gap.stripId} · {gap.fromM}–{gap.toM} m
                </Text>
              ))}
              <AnimatedPressable
                testID="b6-refresh-coverage"
                accessibilityRole="button"
                onPress={() => void readB6Coverage()}
                style={styles.chooseFile}
              >
                <Text style={styles.chooseLabel}>Kiểm tra độ phủ</Text>
              </AnimatedPressable>
            </Card>
          ) : null}
        </>
      )}
    </SafeAreaScreen>
  );
}

const styles=StyleSheet.create({
  input:{...typography.bodyMd,borderWidth:1,borderColor:colors.border,borderRadius:10,padding:14,color:colors.secondary,minHeight:52},
  progressBlock:{gap:6},
  progressHeading:{flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:8},
  progressTitle:{flex:1,flexDirection:'row',alignItems:'center',gap:8},
  progressTrack:{height:8,borderRadius:radius.full,backgroundColor:colors.border,overflow:'hidden'},
  progressFill:{height:'100%',borderRadius:radius.full,backgroundColor:colors.primary,overflow:'hidden'},
  progressDetails:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',alignItems:'center',gap:6},
  shimmer:{position:'absolute',top:0,bottom:0,left:0,width:shimmerWidth,borderRadius:radius.full,
    backgroundColor:'rgba(255,255,255,0.20)',paddingHorizontal:8},
  shimmerCore:{flex:1,borderRadius:radius.full,backgroundColor:'rgba(255,255,255,0.21)'},
  card:{...operatorAppearance.card,borderColor:colors.border,marginBottom:16,gap:12},
  row:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:10},
  heading:{...typography.titleMd,fontFamily:'Roboto-Medium',color:colors.neutral,flex:1,minWidth:0},
  caption:{...typography.caption,color:colors.secondary,lineHeight:20},
  iconButton:{minHeight:48,minWidth:48,alignItems:'center',justifyContent:'center',padding:6,gap:4,borderWidth:1,borderColor:colors.border,borderRadius:radius.full,backgroundColor:colors.surfaceAlt,overflow:'hidden'},
  fileIcon:{width:40,height:40,borderRadius:12,backgroundColor:colors.shell,alignItems:'center',justifyContent:'center'},
  chooseFile:{minHeight:48,minWidth:64,maxWidth:'100%',paddingHorizontal:12,paddingVertical:8,flexDirection:'row',gap:4,alignItems:'center',justifyContent:'center',borderRadius:12,borderWidth:1,borderColor:colors.border,backgroundColor:colors.shell,overflow:'hidden'},
  chooseLabel:{...typography.labelLg,color:colors.secondary},
  fileRow:{flexDirection:'row',gap:12,alignItems:'center',padding:12,backgroundColor:colors.surfaceAlt,borderRadius:10},
  option:{minHeight:52,borderWidth:1,borderColor:colors.border,borderRadius:12,padding:12,flexDirection:'row',alignItems:'center',gap:12},
  selected:{borderColor:colors.neutral,backgroundColor:colors.accentSoft},
  savedFile:{flexDirection:'row',alignItems:'center',gap:12,borderTopWidth:1,borderTopColor:colors.border,paddingTop:12},
  savedFilesToggle:{flexDirection:'row',alignItems:'center',gap:10,minHeight:48,width:'100%',borderRadius:12},
  disclosureAction:{flexDirection:'row',alignItems:'center',gap:4,flexShrink:0,minHeight:48},
  notice:{flexDirection:'row',alignItems:'center',gap:10,padding:14,borderRadius:12,backgroundColor:colors.surfaceAlt,marginBottom:16},
  noticeText:{...typography.caption,color:colors.secondary,lineHeight:20,flex:1},
  error:{...typography.bodyMd,color:colors.error,marginVertical:8},
  primaryAction:{minHeight:52,borderRadius:12},
  secondaryAction:{alignSelf:'flex-start',maxWidth:'100%',borderRadius:12,borderColor:colors.border,backgroundColor:colors.shell},
  recoveryActions:{gap:12},
  transferCard:{padding:20,gap:20},
  transferCopy:{flex:1,gap:4},
  transferIcon:{width:52,height:52,borderRadius:16,backgroundColor:operatorAppearance.pressed,alignItems:'center',justifyContent:'center'},
  transferStatus:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:12,padding:14,borderRadius:12,backgroundColor:colors.shell},
  percentage:{...typography.titleMd,color:colors.neutral,fontFamily:'Roboto-Medium',fontVariant:['tabular-nums']},
  transferComplete:{borderColor:colors.success},
  completeIcon:{backgroundColor:colors.surfaceAlt},
  b6Facts:{backgroundColor:colors.shell,borderRadius:20},
  b6FactLine:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:8,
    paddingVertical:8,borderBottomWidth:1,borderBottomColor:colors.border},
  b6FileName:{...typography.labelLg,color:colors.neutral},
  b6PickerCard:{borderRadius:20},
  b6PickerBlock:{gap:8,paddingBottom:12,borderBottomWidth:1,borderBottomColor:colors.border},
  b6SubmitBtn:{minHeight:48,borderRadius:24,backgroundColor:colors.primary,alignItems:'center',justifyContent:'center',paddingHorizontal:16},
  b6SubmitBtnText:{...typography.bodyMd,fontFamily:'Roboto-Medium',color:colors.onPrimary,textAlign:'center'},
  b6Disabled:{opacity:0.65},
  b6TimelineBox:{gap:8},
  b6TimelineItem:{flexDirection:'row',alignItems:'center',gap:10,padding:8,backgroundColor:colors.shell,borderRadius:12},
  b6TimelineCopy:{flex:1,minWidth:0,gap:2},
  activeStep:{color:colors.primary},
  stepError:{...typography.caption,color:colors.error,lineHeight:20},
});
