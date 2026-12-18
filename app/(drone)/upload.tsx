import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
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
import { prepareDroneB6File, type B6FilePreparationTiming } from '../../src/api/droneB6FileSource';
import { describeDroneB6Clip, getDroneB6LegUpload, normalizeDroneSupplementAction } from '../../src/api/droneB6LegUpload';
import { isDroneB6MissionEtag } from '../../src/api/droneB6Etag';
import { droneB6StripLabel } from '../../src/api/droneB6Geometry';
import { b6UploadFileName, DroneB6JournalError, hasNativeDroneB6Journal, openDroneB6Journal } from '../../src/api/droneB6Journal';
import {
  attachLegClipM18,
  classifyDroneB6WriteError,
  getDroneB6LegClip,
  getDroneMissionCoverageM19,
  getDroneMissionDetailM16,
  uploadB6MissionFileM25ToM29,
  type AttachLegClipInputM18,
  type B6UploadTiming,
  type B6UploadStepTiming,
  type B6UploadProgress,
  type B6UploadSource,
  type DroneMissionCoverageM19,
  type DroneMissionDetailM16,
} from '../../src/api/droneB6Api';

type B6PickedFile = {
  name: string;
  size: number;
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
  VERIFY: 'Đang chờ máy chủ xác minh…',
  ATTACH: 'Đang gắn clip vào chặng…',
};

const b6AttachRejectionCopy = {
  geometry_changed: {
    title: 'Tuyến bay đã thay đổi',
    message: 'Mở chi tiết chuyến bay để tải lại tuyến và kiểm tra chặng trước khi tiếp tục.',
    detailAction: 'Cập nhật tuyến bay',
  },
  stale_clip: {
    title: 'Cần kiểm tra clip hiện hành',
    message: 'Kiểm tra clip và yêu cầu thay clip trong chi tiết chuyến bay. Nếu vẫn cần thay, hãy dùng MP4 gốc khác với clip cũ.',
    detailAction: 'Mở chi tiết chuyến bay',
  },
  source_conflict: {
    title: 'Không thể dùng video cho chặng này',
    message: 'Mở chi tiết chuyến bay để kiểm tra clip hiện hành và yêu cầu thay clip trước khi tiếp tục.',
    detailAction: 'Mở chi tiết chuyến bay',
  },
  duplicate_source: {
    title: 'Video đã được sử dụng cho chặng khác',
    message: 'Hãy chọn một video MP4 gốc khác của chặng này.',
    detailAction: 'Mở chi tiết chuyến bay',
  },
};
type B6AttachRejection = keyof typeof b6AttachRejectionCopy;

type B6ScreenTimingStep = 'picker' | 'prepareSelectedFile' | 'pickReadTransfer' | 'sendM16' | 'sendReadTransfer' | 'sendCheckpoint' | 'M18';
type B6ScreenTiming = { step: B6ScreenTimingStep; elapsedMs: number; ok: boolean };
const logB6Timing = typeof __DEV__ !== 'undefined' && __DEV__
  ? (sample: B6UploadStepTiming | B6FilePreparationTiming | B6ScreenTiming) => {
    console.info('[B6 upload timing]', sample);
  }
  : undefined;

async function timeB6ScreenStep<T>(step: B6ScreenTimingStep, operation: () => Promise<T>) {
  if (!logB6Timing) return operation();
  const started = uploadRateNow();
  let ok = false;
  try {
    const result = await operation();
    ok = true;
    return result;
  } finally {
    logB6Timing({ step, elapsedMs: uploadRateNow() - started, ok });
  }
}

function waitForB6CoveragePoll(delayMs: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, delayMs));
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
  const b6Scope = useOperatorReadScope(!b6MissingIdentity ? JSON.stringify([
    'b6-upload', b6ProjectId, b6MissionId, b6LegId, params.uploadTargetId, params.geometryVersion,
    params.parentLegId, b6SupplementAction, params.replacesClipId,
  ]) : '');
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
  const [b6AttachRejection, setB6AttachRejection] = useState<B6AttachRejection | null>(null);
  const [b6AttachAccepted, setB6AttachAccepted] = useState(false);
  const [b6AttachedClipId, setB6AttachedClipId] = useState<string | null>(null);
  const [b6OutcomeUnknown, setB6OutcomeUnknown] = useState(false);
  const [b6CoverageUnavailable, setB6CoverageUnavailable] = useState(false);
  const [b6CoverageReading, setB6CoverageReading] = useState(false);
  const [b6DataScope, setB6DataScope] = useState(b6Scope.key);
  const [b6StatusMessage, setB6StatusMessage] = useState<string | null>(null);
  const [b6ErrorMessage, setB6ErrorMessage] = useState<string | null>(null);
  const [b6Coverage, setB6Coverage] = useState<DroneMissionCoverageM19 | null>(null);
  const [b6RecoveryLoading, setB6RecoveryLoading] = useState(!b6MissingIdentity && hasNativeDroneB6Journal);
  const b6LockRef = useRef(false);
  const b6CoverageRead = useRef(0);
  const b6CoveragePoll = useRef(0);
  const [b6CoveragePollExhausted, setB6CoveragePollExhausted] = useState(false);
  const b6TransferAbort = useRef<AbortController | null>(null);
  useFocusEffect(useCallback(() => {
    return () => {
      b6TransferAbort.current?.abort();
      b6CoveragePoll.current++;
      b6CoverageRead.current++;
    };
  }, [b6Scope.key]));
  const b6PendingAttach = useRef<AttachLegClipInputM18 | null>(null);
  const b6StaleAttach = useRef<AttachLegClipInputM18 | null>(null);
  const b6RejectedVideoChecksums = useRef(new Set<string>());

  useEffect(() => {
    if (b6MissingIdentity || b6DataScope === b6Scope.key) return;
    setB6DataScope(b6Scope.key);
    setB6PickedVideo(null);
    setB6Stage('PREPARE');
    setB6AcknowledgedBytes(0);
    setB6UploadedVideoFileId(null);
    setB6Etag('');
    setB6GeometryVersion('');
    setB6UploadTargetId('');
    setB6NeedsReload(false);
    setB6RouteChanged(false);
    setB6AttachRejection(null);
    setB6AttachAccepted(false);
    setB6AttachedClipId(null);
    setB6OutcomeUnknown(false);
    setB6Paused(false);
    setB6StatusMessage(null);
    setB6ErrorMessage(null);
    setB6Coverage(null);
    setB6CoverageUnavailable(false);
    b6PendingAttach.current = null;
    b6StaleAttach.current = null;
    b6RejectedVideoChecksums.current.clear();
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
        !record.request.telemetryFileId && record.request.geometryVersion === params.geometryVersion &&
        (record.request.replacesClipId ?? '') === (params.replacesClipId ?? '')
      ) {
        if (record.state !== 'REJECTED') setB6AttachAccepted(true);
        else if (record.staleVersion) setB6UploadedVideoFileId(record.request.videoFileId);
      }
    }).catch(error => {
      if (active && isCurrent()) setB6ErrorMessage(b6UploadFailureMessage(error));
    }).finally(() => {
      if (active && isCurrent()) setB6RecoveryLoading(false);
    });
    return () => { active = false; };
  }, [b6MissingIdentity, b6ProjectId, b6MissionId, b6LegId, b6Scope.capture, params.geometryVersion, params.replacesClipId]);

  const canPickDifferentB6Video = b6AttachRejection === 'duplicate_source' && b6PickedVideo !== null;
  const pickB6LocalFile = async () => {
    if (b6LockRef.current || b6RecoveryLoading || b6RecoveryOnly || b6Preparing || b6AttachAccepted ||
        b6PendingAttach.current || b6OutcomeUnknown || b6NeedsReload || b6RouteChanged ||
        (b6AttachRejection && !canPickDifferentB6Video)) return;
    const isCurrent = b6Scope.capture();
    if (!isCurrent()) return;
    b6LockRef.current = true;
    setB6Preparing(true);
    setB6ErrorMessage(null);
    let selectionStartedAt: number | undefined;
    let selectionReady = false;
    try {
      if (canPickDifferentB6Video) {
        const refreshed = await reloadB6MissionVersion();
        if (!isCurrent()) return;
        if (!refreshed) {
          setB6ErrorMessage('Chưa xác nhận được quyền hoặc chặng bay. Hãy kiểm tra lại chuyến bay trước khi chọn video.');
          return;
        }
      }
      const result = await timeB6ScreenStep('picker', () => DocumentPicker.getDocumentAsync({
        type: ['video/mp4'], copyToCacheDirectory: false,
      }));
      if (!isCurrent() || result.canceled || !result.assets?.length) return;
      selectionStartedAt = logB6Timing ? uploadRateNow() : undefined;
      const asset = result.assets[0];
      const name = b6UploadFileName(asset.name.trim());
      if (!/\.mp4$/i.test(name)) throw new Error('b6_original_mp4_required');
      const prepared = await prepareDroneB6File(asset.file, asset.file ? null : new File(asset.uri), () => {
        if (!isCurrent()) throw new Error('b6_upload_scope_changed');
      }, logB6Timing);
      if (!isCurrent()) return;
      if (b6RejectedVideoChecksums.current.has(prepared.checksumSha256)) {
        setB6ErrorMessage('Tệp vừa chọn trùng nội dung với video đã bị từ chối. Hãy chọn một MP4 gốc khác.');
        return;
      }
      const sizeBytes = prepared.source.sizeBytes;
      setB6PickedVideo({
        name, size: sizeBytes, mediaType: 'video/mp4', ...prepared,
        idempotencyKey: uuidv4(), progress: { parts: [] },
      });
      setB6AttachRejection(null);
      setB6UploadedVideoFileId(null);
      setB6AttachedClipId(null);
      b6CoverageRead.current++;
      setB6Coverage(null);
      setB6CoverageUnavailable(false);
      setB6Stage('PREPARE');
      setB6AcknowledgedBytes(0);
      setB6Paused(false);
      setB6StatusMessage(null);
      if (hasNativeDroneB6Journal && b6ProjectId && b6MissionId && b6LegId && b6UploadTargetId && b6GeometryVersion) {
        try {
          const journal = openDroneB6Journal({ projectId: b6ProjectId, missionId: b6MissionId, legId: b6LegId }, () => {
            if (!isCurrent()) throw new Error('b6_upload_scope_changed');
          });
          const saved = await timeB6ScreenStep('pickReadTransfer', () => journal.readTransfer(
            { uploadTargetId: b6UploadTargetId, geometryVersion: b6GeometryVersion },
            { purpose: 'SURVEY_VIDEO', checksumSha256: prepared.checksumSha256, mediaType: 'video/mp4', sizeBytes },
          ));
          const partSize = saved?.progress.session?.partSizeBytes;
          if (isCurrent() && saved && partSize) {
            const bytes = saved.progress.parts.reduce((sum, { partNumber }) =>
              sum + Math.min(partSize, sizeBytes - (partNumber - 1) * partSize), 0);
            setB6AcknowledgedBytes(bytes);
          }
        } catch (error) {
          if (isCurrent()) setB6ErrorMessage(b6UploadFailureMessage(error));
          return;
        }
      }
      selectionReady = isCurrent();
    } catch (error) {
      if (isCurrent()) {
        setB6Stage('PREPARE');
        setB6ErrorMessage((error as Error | null)?.message === 'b6_original_mp4_required'
          ? 'Hãy chọn video MP4 gốc từ thiết bị.'
          : 'Không đọc được tệp đã chọn. Hãy chọn lại đúng video MP4 gốc để tiếp tục.');
      }
    } finally {
      if (selectionStartedAt !== undefined) {
        logB6Timing?.({ step: 'prepareSelectedFile', elapsedMs: uploadRateNow() - selectionStartedAt, ok: selectionReady });
      }
      b6LockRef.current = false;
      setB6Preparing(false);
    }
  };

  const readB6Coverage = async (source: 'initial' | 'manual' | 'poll' = 'manual') => {
    if (!params.projectId || !params.missionId) return;
    const isCurrent = b6Scope.capture();
    if (!isCurrent()) return;
    if (source === 'manual') {
      b6CoveragePoll.current++;
      setB6CoveragePollExhausted(false);
    }
    const read = ++b6CoverageRead.current;
    setB6CoverageReading(true);
    try {
      const coverage = await getDroneMissionCoverageM19(params.projectId, params.missionId);
      if (!isCurrent() || read !== b6CoverageRead.current) return;
      if (coverage.missionId !== params.missionId) throw new Error('b6_coverage_mission_changed');
      setB6Coverage(coverage);
      setB6CoverageUnavailable(false);
      setB6CoveragePollExhausted(false);
      return coverage;
    } catch (error) {
      if (isCurrent() && read === b6CoverageRead.current) {
        const status = (error as { response?: { status?: number } } | null)?.response?.status;
        if (status === 401 || status === 403 || status === 404) {
          b6CoveragePoll.current++;
          setB6Coverage(null);
        }
        setB6CoverageUnavailable(true);
      }
    } finally {
      if (isCurrent() && read === b6CoverageRead.current) setB6CoverageReading(false);
    }
  };

  const pollB6Coverage = useCallback(async (initial: DroneMissionCoverageM19 | undefined, currentClipId?: string) => {
    const isCurrent = b6Scope.capture();
    const poll = ++b6CoveragePoll.current;
    setB6CoveragePollExhausted(false);
    let coverage = initial;
    const expectedClipId = currentClipId ?? b6AttachedClipId;
    if (!expectedClipId) return;
    for (let attempt = 0; attempt < 12; attempt++) {
      if (!isCurrent() || poll !== b6CoveragePoll.current) return;
      const leg = coverage?.legs.find(item => item.legId === b6LegId);
      if (!leg || leg.clipId !== expectedClipId || !['CHECKING', 'VALIDATING'].includes(leg.state?.toUpperCase?.() ?? '')) return;
      await waitForB6CoveragePoll(5000);
      if (!isCurrent() || poll !== b6CoveragePoll.current) return;
      coverage = await readB6Coverage('poll') ?? coverage;
    }
    const finalLeg = coverage?.legs.find(item => item.legId === b6LegId);
    if (isCurrent() && poll === b6CoveragePoll.current && finalLeg?.clipId === expectedClipId &&
        ['CHECKING', 'VALIDATING'].includes(finalLeg.state.toUpperCase())) {
      setB6CoveragePollExhausted(true);
    }
  }, [b6AttachedClipId, b6LegId, b6Scope.capture, readB6Coverage]);

  const clearDeniedB6Coverage = (error: unknown) => {
    const status = (error as { response?: { status?: number } } | null)?.response?.status;
    if (status === 401 || status === 403 || status === 404) {
      b6CoverageRead.current++;
      setB6Coverage(null);
      setB6CoverageUnavailable(true);
    }
  };

  const matchesB6Binding = (mission: DroneMissionDetailM16, geometryVersion: string, uploadTargetId: string) => {
    const upload = getDroneB6LegUpload(mission, params.legId ?? '', null);
    const leg = mission.legs.find(item => item.legId === params.legId);
    return mission.missionId === params.missionId && Boolean(upload) &&
      (!geometryVersion || geometryVersion === mission.route.geometryVersion) &&
      (!uploadTargetId || uploadTargetId === mission.uploadTargetId) &&
      (params.parentLegId || '') === (leg?.parentLegId || '') &&
      b6SupplementAction === upload?.action &&
      (params.replacesClipId || '') === (upload?.replacesClipId || '');
  };

  const reloadB6MissionVersion = async (
    expected = { geometryVersion: b6GeometryVersion, uploadTargetId: b6UploadTargetId },
    rejectedEtag?: string,
  ) => {
    if (!params.projectId || !params.missionId || !params.legId || b6RouteChanged) return null;
    const isCurrent = b6Scope.capture();
    if (!isCurrent()) return null;
    try {
      const { data: mission, etag } = await getDroneMissionDetailM16(params.projectId, params.missionId);
      if (!isCurrent()) return null;
      if (!isDroneB6MissionEtag(etag) || etag === rejectedEtag) throw new Error('b6_etag_required');

      const uploadTargetId = mission.uploadTargetId;
      const geometryVersion = mission.route.geometryVersion;
      if (!matchesB6Binding(mission, expected.geometryVersion || params.geometryVersion || '', expected.uploadTargetId || params.uploadTargetId || '')) {
        setB6Etag('');
        setB6NeedsReload(false);
        setB6RouteChanged(true);
        return null;
      }
      setB6Etag(etag);
      setB6GeometryVersion(geometryVersion);
      setB6UploadTargetId(uploadTargetId);
      setB6NeedsReload(false);
      setB6ErrorMessage(null);
      return { etag, geometryVersion, uploadTargetId, hasPreviousClip: mission.clips.some(clip => clip.legId === params.legId) };
    } catch (error) {
      if (isCurrent()) {
        clearDeniedB6Coverage(error);
        setB6Etag('');
        setB6NeedsReload(true);
      }
      return null;
    }
  };

  const handleB6AttachClip = async () => {
    if (
      b6LockRef.current || b6RecoveryLoading || b6AttachAccepted || b6RouteChanged || b6AttachRejection || b6MissingIdentity ||
      b6DataScope !== b6Scope.key || !params.projectId || !params.missionId || !params.legId
    ) return;
    const isCurrent = b6Scope.capture();
    if (!isCurrent()) return;
    const sendStartedAt = logB6Timing ? uploadRateNow() : undefined;
    const transfer = new AbortController();
    b6TransferAbort.current = transfer;
    const assertCurrent = () => {
      if (!isCurrent() || transfer.signal.aborted) throw new Error('b6_upload_scope_changed');
    };

    const { projectId, missionId, legId } = params;
    const journal = openDroneB6Journal({ projectId, missionId, legId }, assertCurrent);
    let releaseJournal: (() => void) | undefined;
    b6LockRef.current = true;
    setB6Stage(b6PendingAttach.current || b6UploadedVideoFileId || b6RecoveryOnly ? 'ATTACH' : 'PREPARE');
    setB6Submitting(true);
    setB6Paused(false);
    setB6ErrorMessage(null);
    setB6StatusMessage(null);

    const observeAttach = async (request: AttachLegClipInputM18) => {
      const mission = await getDroneMissionDetailM16(projectId, missionId);
      assertCurrent();
      if (mission.data.missionId !== missionId || mission.data.route.geometryVersion !== request.geometryVersion) return 'changed';
      const clip = getDroneB6LegClip(mission.data, legId);
      if (clip && clip.videoFileId === request.videoFileId && clip.clipId !== request.replacesClipId) {
        const coverage = await readB6Coverage();
        assertCurrent();
        const observed = coverage?.missionId === missionId && coverage.legs.some(item => item.legId === legId && item.clipId === clip.clipId);
        if (!observed) return 'unconfirmed';
        await journal.saveAttach({ state: 'ACCEPTED', request });
        assertCurrent();
        b6PendingAttach.current = null;
        setB6OutcomeUnknown(false);
        setB6AttachedClipId(clip.clipId);
        setB6AttachAccepted(true);
        setB6ErrorMessage(null);
        void pollB6Coverage(coverage, clip.clipId);
        return 'accepted';
      }
      return matchesB6Binding(mission.data, request.geometryVersion, b6UploadTargetId || params.uploadTargetId || '') &&
        (params.replacesClipId || '') === (request.replacesClipId || '') ? 'writable' : 'changed';
    };

    const reconcileUnknown = async (request: AttachLegClipInputM18, message: string) => {
      setB6OutcomeUnknown(true);
      try {
        if (await observeAttach(request) === 'accepted') return;
      } catch (error) {
        assertCurrent();
        clearDeniedB6Coverage(error);
      }
      assertCurrent();
      setB6ErrorMessage(message);
    };

    const handleAttachFailure = async (request: AttachLegClipInputM18, error: unknown, exactReplay: boolean, firstAttachment: boolean) => {
      assertCurrent();
      const { kind, status, code, message } = classifyDroneB6WriteError(error);
      clearDeniedB6Coverage(error);
      const rejection = kind === 'REJECTED' && status === 409 &&
        (code === 'stale_clip' || code === 'geometry_changed' || code === 'source_conflict') ? code : null;
      if (kind !== 'PRECONDITION_FAILED' && !rejection && (exactReplay || kind === 'UNKNOWN_OUTCOME')) {
        await reconcileUnknown(request, 'Chưa xác nhận được kết quả gửi. Bạn có thể kiểm tra lại bằng cùng yêu cầu.');
        return;
      }

      // The authorized M18 checks for the exact receipt before testing If-Match.
      const staleVersion = kind === 'PRECONDITION_FAILED' ? true : undefined;
      await journal.saveAttach({ state: 'REJECTED', request, staleVersion });
      assertCurrent();
      b6PendingAttach.current = null;
      setB6OutcomeUnknown(false);
      if (staleVersion) {
        b6StaleAttach.current = request;
        setB6UploadedVideoFileId(request.videoFileId);
        const refreshed = await reloadB6MissionVersion({ geometryVersion: request.geometryVersion, uploadTargetId: b6UploadTargetId }, request.ifMatch);
        assertCurrent();
        setB6ErrorMessage(refreshed
          ? 'Đã tải phiên bản mới của chuyến bay. Bấm gắn clip để gửi yêu cầu mới với video đã xác minh.'
          : 'Chưa đối soát được phiên bản mới. Vui lòng kiểm tra lại chặng bay.');
      } else if (rejection) {
        // M18's published-frame conflict requires a previous clip on this leg.
        const duplicateSource = rejection === 'source_conflict' && firstAttachment;
        if (duplicateSource && b6PickedVideo) b6RejectedVideoChecksums.current.add(b6PickedVideo.checksumSha256);
        setB6AttachRejection(duplicateSource ? 'duplicate_source' : rejection);
      } else if (status === 401 || status === 403 || status === 404) {
        setB6Etag('');
        setB6NeedsReload(true);
        setB6ErrorMessage('Phiên đăng nhập hoặc quyền gắn clip đã thay đổi. Hãy tải lại chuyến bay để kiểm tra.');
      } else {
        setB6ErrorMessage(message);
      }
    };

    try {
      releaseJournal = journal.acquire();
      const previous = await journal.readAttach();
      assertCurrent();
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
        const coverage = await readB6Coverage();
        void pollB6Coverage(coverage);
        return;
      }
      const dispatch = async (request: AttachLegClipInputM18, exactReplay: boolean, firstAttachment = false) => {
        assertCurrent();
        const started = uploadRateNow();
        let result;
        let responseReceived = false;
        try {
          result = await attachLegClipM18(projectId, missionId, legId, request).then(response => {
            responseReceived = true;
            return response;
          }).finally(() => {
            logB6Timing?.({ step: 'M18', elapsedMs: uploadRateNow() - started, ok: responseReceived });
          });
        } catch (error) {
          await handleAttachFailure(request, error, exactReplay, firstAttachment);
          return;
        }
        assertCurrent();
        const receipt = result.data as (typeof result.data & { missionId?: string; videoFileId?: string });
        const receiptValid =
          typeof receipt?.clipId === 'string' &&
          receipt.clipId.trim().length > 0 &&
          receipt.legId === legId &&
          (receipt.missionId == null || receipt.missionId === missionId) &&
          (receipt.videoFileId == null || receipt.videoFileId === request.videoFileId) &&
          (!request.replacesClipId || receipt.clipId !== request.replacesClipId);
        if (!receiptValid) {
          await reconcileUnknown(request, 'Chưa xác nhận được biên nhận đúng chặng. Lệnh đã lưu vẫn được giữ để đối soát.');
          return;
        }
        await journal.saveAttach({ state: result.acceptedPendingCheck ? 'ACCEPTED_PENDING_CHECK' : 'ACCEPTED', request });
        assertCurrent();
        b6PendingAttach.current = null;
        setB6OutcomeUnknown(false);
        setB6AttachedClipId(receipt.clipId);
        setB6AttachAccepted(true);
        const coverage = await readB6Coverage();
        void pollB6Coverage(coverage, receipt.clipId);
      };
      if (pending?.telemetryFileId) {
        setB6Stage('ATTACH');
        setB6ErrorMessage('Lệnh đã lưu có tệp GPS riêng. Vui lòng kiểm tra trạng thái clip của chặng.');
        const coverage = await readB6Coverage();
        void pollB6Coverage(coverage);
        return;
      }
      if (pending) {
        setB6Stage('ATTACH');
        setB6OutcomeUnknown(true);
        let observed;
        try { observed = await observeAttach(pending); }
        catch (error) {
          assertCurrent();
          clearDeniedB6Coverage(error);
          setB6ErrorMessage('Chưa đọc được chuyến bay để đối soát. Yêu cầu đã lưu vẫn được giữ.');
          return;
        }
        if (observed !== 'writable') {
          if (observed !== 'accepted') setB6ErrorMessage('Chưa đối soát được yêu cầu với chặng hiện tại. Lệnh đã lưu vẫn được giữ.');
          return;
        }
        await dispatch(pending, true);
        return;
      }
      const stale = previous?.staleVersion ? previous.request : journal.persistent ? null : b6StaleAttach.current;
      const staleRequest = stale && !stale.telemetryFileId &&
        (stale.replacesClipId || '') === (params.replacesClipId || '') &&
        stale.geometryVersion === (b6GeometryVersion || params.geometryVersion) ? stale : null;
      if (b6RecoveryOnly && !b6UploadedVideoFileId && !staleRequest) {
        setB6ErrorMessage('Không còn yêu cầu nào đang chờ xác nhận. Vui lòng quay lại chi tiết chuyến bay.');
        return;
      }

      if (!b6PickedVideo && !b6UploadedVideoFileId && !staleRequest) {
        setB6ErrorMessage('Hãy chọn video MP4 gốc của chặng bay.');
        return;
      }

      let effectiveGeometryVersion = b6GeometryVersion.trim();
      let effectiveUploadTargetId = b6UploadTargetId.trim();
      let effectiveVideoId = b6UploadedVideoFileId ?? (!b6PickedVideo ? staleRequest?.videoFileId : undefined) ?? '';

      if (!effectiveVideoId && (!isDroneB6MissionEtag(b6Etag) || !effectiveUploadTargetId || !effectiveGeometryVersion)) {
        setB6StatusMessage('Đang tải phiên bản mới nhất của chuyến bay...');
        const started = logB6Timing ? uploadRateNow() : undefined;
        const refreshed = await reloadB6MissionVersion();
        if (started !== undefined) {
          logB6Timing?.({ step: 'sendM16', elapsedMs: uploadRateNow() - started, ok: !!refreshed });
        }
        assertCurrent();
        if (!refreshed || !refreshed.etag) {
          setB6StatusMessage(null);
          setB6ErrorMessage('Chưa lấy được phiên bản mới nhất của chuyến bay. Vui lòng tải lại trước khi nộp.');
          return;
        }
        effectiveGeometryVersion = refreshed.geometryVersion;
        effectiveUploadTargetId = refreshed.uploadTargetId;
      }

      if (!effectiveVideoId && b6PickedVideo) {
        setB6Stage('TRANSFER');
        const context = { uploadTargetId: effectiveUploadTargetId, geometryVersion: effectiveGeometryVersion };
        const { checksumSha256, mediaType, source, size: sizeBytes } = b6PickedVideo;
        const file = { purpose: 'SURVEY_VIDEO' as const, checksumSha256, mediaType, sizeBytes };
        try {
          const upload = await timeB6ScreenStep('sendReadTransfer', () => journal.readTransfer(context, file)) ?? {
            fileName: b6PickedVideo.name, idempotencyKey: b6PickedVideo.idempotencyKey,
            progress: journal.persistent ? { parts: [] } : b6PickedVideo.progress,
          };
          const checkpoint = (progress: B6UploadProgress) => journal.saveTransfer(context, file, { ...upload, progress });
          assertCurrent();
          await timeB6ScreenStep('sendCheckpoint', () => checkpoint(upload.progress));
          assertCurrent();
          setB6Rate(null);
          const uploaded = await uploadB6MissionFileM25ToM29({
            projectId, uploadTargetId: effectiveUploadTargetId, source, checksumSha256, mediaType,
            purpose: file.purpose, fileName: upload.fileName, idempotencyKey: upload.idempotencyKey,
          }, {
            progress: upload.progress, assertCurrent, checkpoint, signal: transfer.signal,
            verificationDelaysMs: journal.persistent ? [1000, 2000, 4000, 8000, 15000] : [],
            onTiming: logB6Timing,
            sendStartedAt,
            onProgress: sample => {
              assertCurrent();
              setB6Stage(sample.phase);
              setB6AcknowledgedBytes(sample.acknowledgedBytes);
              setB6Rate(previous => sample.phase === 'TRANSFER'
                ? uploadRateSample(previous, sample.acknowledgedBytes, sizeBytes, uploadRateNow())
                : null);
            },
          });
          assertCurrent();
          effectiveVideoId = uploaded.fileId;
          setB6UploadedVideoFileId(uploaded.fileId);
        } catch (uploadErr) {
          if (!isCurrent() || transfer.signal.aborted) return;
          setB6Rate(null);
          setB6StatusMessage(null);
          const classifiedUpload = classifyDroneB6WriteError(uploadErr);
          const storageCode = (uploadErr as { storageCode?: string } | null)?.storageCode;
          if (classifiedUpload.status === 403 && !storageCode) {
            clearDeniedB6Coverage(uploadErr);
            setB6Etag('');
            setB6NeedsReload(true);
          }
          setB6ErrorMessage(b6UploadFailureMessage(uploadErr));
          return;
        }
      }

      setB6Stage('ATTACH');
      const refreshed = await reloadB6MissionVersion({
        geometryVersion: effectiveGeometryVersion, uploadTargetId: effectiveUploadTargetId,
      }, staleRequest?.ifMatch);
      assertCurrent();
      setB6StatusMessage(null);
      if (!refreshed) {
        setB6ErrorMessage('Chưa xác nhận được quyền hoặc phiên bản chuyến bay. Video đã xác minh vẫn được giữ.');
        return;
      }
      const request = {
        videoFileId: effectiveVideoId, geometryVersion: refreshed.geometryVersion,
        replacesClipId: params.replacesClipId || null, ifMatch: refreshed.etag, idempotencyKey: uuidv4(),
      };
      await journal.saveAttach({ state: 'PENDING', request });
      assertCurrent();
      b6StaleAttach.current = null;
      b6PendingAttach.current = request;
      await dispatch(request, false, !request.replacesClipId && !refreshed.hasPreviousClip);
    } catch (err) {
      if (!isCurrent() || transfer.signal.aborted) return;
      setB6StatusMessage(null);
      setB6OutcomeUnknown(Boolean(b6PendingAttach.current) || b6OutcomeUnknown);
      setB6ErrorMessage(b6UploadFailureMessage(err));
    } finally {
      releaseJournal?.();
      if (b6TransferAbort.current === transfer) b6TransferAbort.current = null;
      b6LockRef.current = false;
      setB6Submitting(false);
    }
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(drone)/requests');
    }
  };

  const openB6MissionDetail = () => {
    const isCurrent = b6Scope.capture();
    if (!isCurrent() || !b6ProjectId || !b6MissionId) return;
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/(drone)/request-detail', params: { projectId: b6ProjectId, missionId: b6MissionId } });
  };

  if (!b6MissingIdentity && (!b6Scope.key || b6DataScope !== b6Scope.key)) {
    return <SafeAreaScreen appearance="operator"><Text>Cần phiên Operator hợp lệ để chọn tệp.</Text></SafeAreaScreen>;
  }
  const currentLeg = b6Coverage?.legs.find(leg => leg.legId === b6LegId);
  const isStaleReplacedCoverage = Boolean(
    b6Coverage && (
      (params.replacesClipId && (!b6AttachAccepted || currentLeg?.clipId === params.replacesClipId)) ||
      (b6AttachedClipId && currentLeg?.clipId && currentLeg.clipId !== b6AttachedClipId)
    ),
  );
  const validCoverage = isStaleReplacedCoverage ? null : b6Coverage;
  const validCurrentLeg = validCoverage?.legs.find(leg => leg.legId === b6LegId);
  const clipDescription = describeDroneB6Clip(validCurrentLeg?.state, validCurrentLeg?.reason);
  const coverageComplete = Boolean(
    !b6CoverageUnavailable &&
    b6AttachAccepted &&
    validCoverage?.complete &&
    !validCoverage.missingIntervals.length,
  );
  const b6CoverageText = b6CoverageUnavailable
    ? (validCoverage
      ? 'Chưa cập nhật được độ phủ mới (đang giữ kết quả lần trước)'
      : 'Chưa tải được kết quả độ phủ')
    : b6CoveragePollExhausted
      ? 'Đang xử lý trên máy chủ. Cập nhật lại để kiểm tra.'
    : coverageComplete
      ? 'Đã xác nhận đủ độ phủ toàn tuyến'
      : validCurrentLeg
        ? clipDescription.label
        : 'Chờ kết quả kiểm tra độ phủ';
  const acknowledged = b6PickedVideo ? Math.max(0, Math.min(b6AcknowledgedBytes, b6PickedVideo.size)) : 0;
  const size = b6PickedVideo?.size ?? 0;
  const percent = size > 0 ? acknowledged / size * 100 : 0;
  const displayedPercent = Math.floor(percent);
  const activeStage = b6Preparing ? 'PREPARE' : b6Submitting && !b6Paused ? b6Stage : null;
  const transferring = activeStage === 'TRANSFER';
  const busy = b6RecoveryLoading || b6Preparing || b6Submitting;
  const checkingReceipt = b6OutcomeUnknown || (b6RecoveryOnly && !b6UploadedVideoFileId && !b6AttachRejection);
  const attachRejectionCopy = b6AttachRejection ? b6AttachRejectionCopy[b6AttachRejection] : null;
  const showSpinner = busy && !transferring && !b6AttachAccepted;
  const showProgress = !b6AttachAccepted && size > 0 && (transferring || b6Paused || acknowledged > 0);
  const uploadStatus = b6AttachAccepted ? 'Máy chủ đã tiếp nhận clip'
    : b6RecoveryLoading ? 'Đang đọc yêu cầu đã lưu…'
    : activeStage === 'ATTACH' && checkingReceipt ? 'Đang đối soát yêu cầu…'
    : activeStage === 'PREPARE' && b6Submitting ? b6StatusMessage ?? 'Đang chuẩn bị tải lên…'
    : activeStage ? stageLabels[activeStage]
    : b6Submitting && b6Paused ? 'Đang tạm dừng…'
    : b6RouteChanged ? 'Chặng bay đã thay đổi'
    : attachRejectionCopy ? attachRejectionCopy.title
    : b6OutcomeUnknown ? 'Chờ đối soát yêu cầu gắn clip'
    : b6ErrorMessage ? 'Cần kiểm tra lại'
    : b6Paused ? 'Đã tạm dừng'
    : b6UploadedVideoFileId ? 'Máy chủ đã xác minh tệp'
    : acknowledged ? 'Đã khôi phục tiến trình tải'
    : null;
  const targetTitle = params.legDisplay || (params.parentLegId ? 'Chặng con bổ sung' : 'Chặng mục tiêu');
  const targetStrip = params.stripDisplay ? droneB6StripLabel(params.stripDisplay) : null;
  const submitLabel = checkingReceipt ? 'Kiểm tra lại yêu cầu'
    : b6UploadedVideoFileId ? 'Gắn clip vào chặng bay'
    : b6Paused || (acknowledged > 0 && !b6UploadedVideoFileId) ? 'Tiếp tục tải'
    : b6ErrorMessage ? 'Thử lại'
    : 'Gắn clip vào chặng bay';
  const pauseUpload = () => {
    b6TransferAbort.current?.abort();
    setB6Rate(null);
    setB6Paused(true);
    setB6OutcomeUnknown(Boolean(b6PendingAttach.current));
  };
  const action = transferring ? { id: 'b6-pause-upload', title: 'Tạm dừng tải lên', onPress: pauseUpload }
    : busy || b6AttachAccepted ? null
    : b6RouteChanged ? { id: 'b6-back-to-mission', title: 'Quay lại chi tiết chuyến bay', onPress: handleBack }
    : b6NeedsReload && !checkingReceipt ? { id: 'b6-reload-mission', title: 'Tải lại chuyến bay', onPress: reloadB6MissionVersion }
    : attachRejectionCopy ? canPickDifferentB6Video && !b6RecoveryOnly && !checkingReceipt
      ? { id: 'b6-pick-other-video', title: 'Chọn video khác', onPress: pickB6LocalFile }
      : { id: 'b6-back-to-mission', title: attachRejectionCopy.detailAction, onPress: openB6MissionDetail }
    : checkingReceipt || b6PickedVideo || b6UploadedVideoFileId ? { id: 'b6-submit-clip', title: submitLabel, onPress: handleB6AttachClip }
    : null;
  const canPickVideo = !busy && !checkingReceipt && !b6RecoveryOnly && !b6AttachAccepted &&
    !b6RouteChanged && !b6NeedsReload && !b6AttachRejection;
  const readyFiles = Boolean(b6PickedVideo);
  const verifiedVideo = Boolean(b6UploadedVideoFileId);
  const legSteps = [
    {
      title: '1. Chọn video MP4 gốc',
      sub: b6Preparing
        ? 'Đang kiểm tra video…'
        : b6AttachAccepted
          ? 'Đã chọn và gắn video'
          : readyFiles
            ? 'Đã chọn video'
            : verifiedVideo
              ? 'Đã xác minh video đã tải'
              : 'Chờ chọn video từ thiết bị',
      done: readyFiles || verifiedVideo || b6AttachAccepted,
    },
    {
      title: '2. Tải lên và xác minh video',
      sub: verifiedVideo || b6AttachAccepted
        ? 'Đã xác minh toàn vẹn tệp'
        : activeStage === 'VERIFY'
          ? 'Máy chủ đang xác minh'
          : b6Paused
            ? 'Đã tạm dừng tải lên'
            : transferring
              ? 'Đang tải video lên máy chủ'
              : acknowledged > 0
                ? 'Đã lưu tiến trình tải lên'
                : 'Kiểm tra toàn vẹn tệp trước khi gắn',
      done: verifiedVideo || b6AttachAccepted,
    },
    {
      title: '3. Gắn clip vào chặng bay',
      sub: b6AttachAccepted
        ? 'Máy chủ đã tiếp nhận'
        : b6RecoveryLoading || (activeStage === 'ATTACH' && checkingReceipt)
          ? 'Đang đối soát yêu cầu…'
          : activeStage === 'ATTACH'
            ? 'Đang gắn clip vào chặng…'
            : checkingReceipt
              ? 'Chờ đối soát yêu cầu'
              : b6AttachRejection ? 'Máy chủ đã từ chối gắn clip' : 'Chờ gửi lên máy chủ',
      done: b6AttachAccepted,
    },
    {
      title: '4. Kiểm tra GPS và độ phủ',
      sub: b6CoverageText,
      done: coverageComplete,
    },
  ];
  return (
    <SafeAreaScreen
      appearance="operator"
      scroll
      header={<AppHeader title="Gắn clip chặng bay" subtitle={params.legDisplay || ''}
        variant="operatorCompact" showBack showProfile={false} onBack={handleBack} />}
    >
      {b6MissingIdentity ? (
        <Card style={styles.card}>
          <Text style={styles.heading}>Thiếu thông tin chặng bay</Text>
          <Text style={styles.caption}>Vui lòng quay lại chi tiết chuyến bay và chọn đúng chặng cần nộp clip.</Text>
          <Button appearance="warm" variant="secondary" title="Quay lại" onPress={handleBack} />
        </Card>
      ) : (
        <>
          <Card style={[styles.card, styles.b6Facts]}>
            <Text accessibilityRole="header" style={styles.heading}>
              {b6RecoveryOnly ? 'Đối soát clip đã gửi' : params.parentLegId ? 'Chặng con bổ sung' : 'Đối chiếu clip chặng'}
            </Text>
            {(params.legDisplay || targetStrip) && (
              <View style={styles.b6FactLine}>
                <Text style={styles.caption}>Chặng mục tiêu</Text>
                <Text style={styles.fileName}>{[params.legDisplay, targetStrip].filter(Boolean).join(' · ')}</Text>
              </View>
            )}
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
                <View style={styles.rowCopy}>
                  <Text accessibilityRole="header" style={styles.heading}>Video khảo sát (MP4)</Text>
                  <Text style={styles.caption}>Video gốc từ thiết bị</Text>
                </View>
                {canPickVideo && (
                  <AnimatedPressable
                    testID="b6-pick-video"
                    accessibilityRole="button"
                    accessibilityLabel={b6PickedVideo ? 'Đổi video MP4' : 'Chọn video MP4'}
                    onPress={() => void pickB6LocalFile()}
                    android_ripple={{ color: operatorAppearance.pressed }}
                    style={styles.chooseFile}
                  >
                    <MaterialIcons name={b6PickedVideo ? 'swap-horiz' : 'add'} size={20} color={colors.secondary} />
                    <Text style={styles.chooseLabel}>{b6PickedVideo ? 'Đổi tệp' : 'Chọn tệp'}</Text>
                  </AnimatedPressable>
                )}
              </View>
              {b6PickedVideo ? (
                <View style={styles.fileRow}>
                  <MaterialIcons name="insert-drive-file" size={20} color={colors.secondary} />
                  <View style={styles.rowCopy}>
                    <Text numberOfLines={2} ellipsizeMode="middle" style={styles.fileName}>{b6PickedVideo.name}</Text>
                    <Text style={styles.caption}>{formatVideoBytes(b6PickedVideo.size)}</Text>
                  </View>
                </View>
              ) : canPickVideo ? (
                <Text style={styles.caption}>Nếu đang tải dở, hãy chọn lại đúng video MP4 gốc để tiếp tục.</Text>
              ) : null}
            </View>

            {uploadStatus && (
              <View testID="b6-upload-status" style={styles.statusBlock}>
                <View style={styles.row}>
                  {showSpinner && <ActivityIndicator size="small" color={colors.primary} />}
                  {b6AttachAccepted && <MaterialIcons name="check-circle-outline" size={20} color={colors.positive} />}
                  <Text accessibilityLiveRegion="polite" style={[styles.heading, styles.statusHeading]}>{uploadStatus}</Text>
                  {showProgress && <Text style={styles.percentage}>{displayedPercent}%</Text>}
                </View>
                {showProgress && (
                  <>
                    <View testID="b6-transfer-progress" style={styles.progressTrack} accessibilityRole="progressbar"
                      accessibilityLabel="Dung lượng video đã được máy chủ xác nhận"
                      accessibilityValue={{ min: 0, max: 100, now: displayedPercent }}>
                      <View style={[styles.progressFill, { width: `${percent}%` }]} />
                    </View>
                    <View style={styles.progressMetaRow}>
                      <Text style={styles.caption}>Đã xác nhận {formatVideoBytes(acknowledged)} / {formatVideoBytes(size)}</Text>
                      {transferring && <UploadTransferRate sample={b6Rate} compact />}
                    </View>
                  </>
                )}
                {(b6ErrorMessage || (attachRejectionCopy && !b6RouteChanged)) && !b6AttachAccepted && (
                  <Text accessibilityRole="alert" style={styles.error}>{b6ErrorMessage ?? attachRejectionCopy?.message}</Text>
                )}
              </View>
            )}

            {action && (
              <AnimatedPressable
                testID={action.id}
                accessibilityRole="button"
                accessibilityLabel={action.title}
                onPress={() => void action.onPress()}
                android_ripple={{ color: operatorAppearance.pressed }}
                style={action.id === 'b6-pause-upload' ? styles.chooseFile : styles.submitButton}
              >
                {action.id === 'b6-pause-upload' && <MaterialIcons name="pause" size={18} color={colors.secondary} />}
                <Text style={action.id === 'b6-pause-upload' ? styles.chooseLabel : styles.submitLabel}>{action.title}</Text>
              </AnimatedPressable>
            )}
          </Card>

          <Card style={[styles.card, styles.b6PickerCard]}>
            <View testID="b6-leg-timeline" style={styles.b6TimelineBox}>
              <Text accessibilityRole="header" style={styles.heading}>Tiến trình chặng</Text>
              {legSteps.map(step => (
                <View key={step.title} style={styles.b6TimelineItem}>
                  <MaterialIcons
                    name={step.done ? 'check-circle-outline' : 'radio-button-unchecked'}
                    size={20}
                    color={step.done ? colors.positive : colors.accentText}
                  />
                  <View style={styles.b6TimelineCopy}>
                    <Text style={styles.fileName}>{step.title}</Text>
                    <Text style={styles.caption}>{step.sub}</Text>
                  </View>
                </View>
              ))}
            </View>
          </Card>
          {validCoverage || b6CoverageUnavailable || b6AttachAccepted || b6OutcomeUnknown ? (
            <Card style={styles.card}>
              <Text accessibilityRole="header" style={styles.heading}>Đối soát độ phủ</Text>
              <Text style={styles.caption}>
                {b6CoverageUnavailable && !validCoverage
                  ? 'Chưa tải được kết quả độ phủ. Vui lòng thử lại.'
                  : b6CoverageText}
              </Text>
              {!b6CoverageUnavailable && clipDescription.message && <Text style={styles.caption}>{clipDescription.message}</Text>}
              {validCoverage?.missingIntervals.map(gap => (
                <Text key={[gap.stripId, gap.fromM, gap.toM].join(':')} style={styles.caption}>
                  {droneB6StripLabel(gap.stripId)} · {gap.fromM}–{gap.toM} m
                </Text>
              ))}
              {!busy && <AnimatedPressable
                testID="b6-refresh-coverage"
                accessibilityRole="button"
                accessibilityLabel="Cập nhật kết quả độ phủ"
                accessibilityState={{ busy: b6CoverageReading, disabled: b6CoverageReading }}
                disabled={b6CoverageReading}
                onPress={() => void readB6Coverage()}
                android_ripple={{ color: operatorAppearance.pressed }}
                style={b6AttachAccepted ? styles.submitButton : styles.chooseFile}
              >
                <Text style={b6AttachAccepted ? styles.submitLabel : styles.chooseLabel}>{b6CoverageReading ? 'Đang cập nhật…' : 'Cập nhật kết quả độ phủ'}</Text>
              </AnimatedPressable>}
            </Card>
          ) : null}
        </>
      )}
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  card: { ...operatorAppearance.card, borderColor: colors.border, borderRadius: 20, marginBottom: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  contextRow: { paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  heading: { ...typography.titleMd, fontFamily: 'Roboto-Medium', color: colors.neutral, flexShrink: 1 },
  caption: { ...typography.caption, color: colors.secondary, lineHeight: 20 },
  fileIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.shell, alignItems: 'center', justifyContent: 'center' },
  fileRow: { flexDirection: 'row', gap: 12, alignItems: 'center', padding: 12, backgroundColor: colors.surfaceAlt, borderRadius: 10 },
  fileName: { ...typography.labelLg, color: colors.neutral },
  statusBlock: { gap: 6 },
  statusHeading: { flex: 1, minWidth: 0 },
  progressTrack: { height: 8, borderRadius: radius.full, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radius.full, backgroundColor: colors.primary },
  progressMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  percentage: { ...typography.titleMd, color: colors.neutral, fontFamily: 'Roboto-Medium', fontVariant: ['tabular-nums'] },
  error: { ...typography.bodyMd, color: colors.error },
  changeFile: { minHeight: 48, flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center', borderRadius: 12, overflow: 'hidden' },
  chooseFile: {
    minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', gap: 4,
    alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1,
    borderColor: colors.border, backgroundColor: colors.shell, overflow: 'hidden',
  },
  chooseLabel: { ...typography.labelLg, color: colors.secondary, flexShrink: 1, textAlign: 'center' },
  submitButton: {
    minHeight: 48, borderRadius: 24, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 16, paddingVertical: 8, overflow: 'hidden',
  },
  submitLabel: { ...typography.bodyMd, fontFamily: 'Roboto-Medium', color: colors.onPrimary, textAlign: 'center' },
  b6Facts: { backgroundColor: colors.shell, borderRadius: 20 },
  b6FactLine: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8,
    paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  b6PickerCard: { borderRadius: 20 },
  b6PickerBlock: { gap: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  b6TimelineBox: { gap: 8 },
  b6TimelineItem: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, backgroundColor: colors.shell, borderRadius: 12 },
  b6TimelineCopy: { flex: 1, minWidth: 0, gap: 2 },
});
