import { operatorTaskDisplayCode } from '../../src/api/operator-task-view';
import { useOperatorReadScope } from '../../src/hooks/useOperatorReadScope';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { operatorAppearance } from '../../src/components/drone/appearance';
import { RecordingDateTimeField } from '../../src/components/drone/RecordingDateTimeField';
import { VideoPreparationStatus, type VideoPreparationState } from '../../src/components/drone/VideoPreparationStatus';
import { UploadTransferRate } from '../../src/components/drone/UploadTransferRate';
import { uploadRateNow, uploadRateSample, type UploadRateSample } from '../../src/components/drone/uploadRate';
import { formatVideoBytes, videoPreparationError } from '../../src/components/drone/fileDisplay';
import { Card } from '../../src/components/Card';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { Button } from '../../src/components/Button';
import { warmColors as colors, radius, warmTypography as typography } from '../../src/design-tokens';
import { cancelOperatorUploadSession, orchestrateDroneUpload, operatorDatasetScope, readOperatorDatasetReadback, reconcileDroneDataset, submitDroneDataset, replayDroneDataset, type DroneDatasetPlan } from '../../src/api/droneDatasetWorkflow';
import { openDroneUploadJournal, type DroneUploadIntent } from '../../src/api/droneTaskJournal';
import { getOperatorSurveyTaskDetailReal, listEligibleOperatorDronesReal, type EligibleDroneDto } from '../../src/api/droneApi';
import { openDroneFileReader, openDroneLocalFiles, type DroneLocalFile } from '../../src/api/droneLocalFiles';
import { openDroneSelectionJournal } from '../../src/api/droneSelectionJournal';
import { openOperatorUploadDraft } from '../../src/api/operatorUploadDraft';
import { useAuthStore } from '../../src/store/auth';
import { uuidv4 } from '../../src/utils/uuid';
import { prepareDroneB6File } from '../../src/api/droneB6FileSource';
import { describeDroneB6Clip, getDroneB6LegUpload } from '../../src/api/droneB6LegUpload';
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

function parseRecordingTime(value: string): Date | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(value);
  if (!parts) return null;
  const [year, month, day, hour, minute] = parts.slice(1).map(Number);
  const date = new Date(value.replace(' ', 'T') + ':00');
  return date.getFullYear() === year && date.getMonth() + 1 === month && date.getDate() === day &&
    date.getHours() === hour && date.getMinutes() === minute ? date : null;
}

function warrantyDateLabel(value: string): string {
  return value.split('-').reverse().join('/');
}

type B6UploadRouteParams = {
  mode?: string;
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
  const params = useLocalSearchParams<
    { code?: string; taskId?: string; projectId?: string } & B6UploadRouteParams
  >();
  const isB6Mode = params.mode === 'b6';
  const isB6VideoReplacement = params.supplementAction === 'REPLACE_VIDEO';
  const b6LegacyRequest = params.supplementAction === 'REPLACE_TELEMETRY';
  const b6RecoveryOnly = params.recoverPendingClip === 'yes';
  const b6Scope = useOperatorReadScope(isB6Mode ? `b6-upload:${params.projectId}:${params.missionId}:${params.legId}` : '');
  const [b6PickedVideo, setB6PickedVideo] = useState<B6PickedFile | null>(null);
  const [b6UploadedVideoFileId, setB6UploadedVideoFileId] = useState<string | null>(null);
  const [b6Etag, setB6Etag] = useState(params.etag ?? '');
  const [b6GeometryVersion, setB6GeometryVersion] = useState(params.geometryVersion ?? '');
  const [b6UploadTargetId, setB6UploadTargetId] = useState(params.uploadTargetId ?? '');
  const [b6Preparing, setB6Preparing] = useState(false);
  const [b6Timing, setB6Timing] = useState<B6UploadTiming | null>(null);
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
  const [b6RecoveryLoading, setB6RecoveryLoading] = useState(isB6Mode && hasNativeDroneB6Journal);
  const b6LockRef = useRef(false);
  const b6TransferAbort = useRef<AbortController | null>(null);
  useFocusEffect(useCallback(() => {
    return () => { b6TransferAbort.current?.abort(); };
  }, [b6Scope.key]));
  const b6PendingAttach = useRef<AttachLegClipInputM18 | null>(null);

  useEffect(() => {
    if (!isB6Mode || b6DataScope === b6Scope.key) return;
    setB6DataScope(b6Scope.key);
    setB6PickedVideo(null);
    setB6Timing(null);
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
  }, [isB6Mode, b6DataScope, b6Scope.key]);

  const { projectId: b6ProjectId, missionId: b6MissionId, legId: b6LegId } = params;
  const b6MissingIdentity = !b6ProjectId || !b6MissionId || !b6LegId;

  useEffect(() => {
    if (!isB6Mode || !b6ProjectId || !b6MissionId || !b6LegId) return;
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
  }, [isB6Mode, b6ProjectId, b6MissionId, b6LegId, b6Scope.capture, params.geometryVersion, params.replacesClipId]);

  const pickB6LocalFile = async () => {
    if (b6LockRef.current || b6RecoveryLoading || b6RecoveryOnly || b6Preparing || b6AttachAccepted ||
        b6PendingAttach.current || b6RouteChanged || b6LegacyRequest) return;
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
      setB6PickedVideo({
        name, size: prepared.source.sizeBytes, mediaType: 'video/mp4', ...prepared,
        preparationSeconds: Math.floor((uploadRateNow() - startedAt) / 1000),
        idempotencyKey: uuidv4(), progress: { parts: [] },
      });
      setB6UploadedVideoFileId(null);
      setB6Timing(null);
      setB6Rate(null);
      setB6StatusMessage(null);
    } catch (error) {
      if (isCurrent()) {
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
        (params.supplementAction || '') !== upload.action ||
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
      if (pending?.telemetryFileId || b6LegacyRequest) {
        setB6ErrorMessage('PM cần cập nhật yêu cầu sang thay MP4 gốc.');
        await readB6Coverage();
        return;
      }
      if (pending) {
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
          setB6Timing(null);
          const uploaded = await uploadB6MissionFileM25ToM29({
            projectId, uploadTargetId: effectiveUploadTargetId, source, checksumSha256, mediaType,
            purpose: file.purpose, fileName: upload.fileName, idempotencyKey: upload.idempotencyKey,
          }, {
            progress: upload.progress, assertCurrent, checkpoint, signal: transfer.signal,
            verificationDelaysMs: journal.persistent ? [1000, 2000, 4000, 8000, 15000] : [],
            onProgress: sample => {
              setB6Timing(sample);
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

  const scope = useOperatorReadScope(isB6Mode ? '' : (params.taskId ?? ''));

  const [uploadProgress, setUploadProgress] = useState(0);
  const [transferPhase, setTransferPhase] = useState<'UPLOAD' | 'VERIFY' | null>(null);
  const [rateSample, setRateSample] = useState<UploadRateSample | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const sending = useRef(false);
  const uploadAbort = useRef<AbortController | null>(null);
  const [pausePending, setPausePending] = useState(false);
  const [uploadIntents, setUploadIntents] = useState<DroneUploadIntent[]>([]);
  const [videoFile, setVideoFile] = useState<DroneLocalFile | null>(null);
  const videoName = videoFile?.name ?? 'Chưa chọn tệp';
  const [recordedAt, setRecordedAt] = useState('');
  // Retain legacy draft references without selecting or uploading them again.
  // Prepared dataset commands keep their original body through exact replay.
  const legacyDraft = useRef<{telemetryKey:string|null;timeOffset:string}>({telemetryKey:null,timeOffset:''});
  const [draftMessage, setDraftMessage] = useState<string | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const savingDraft = useRef(false);
  const [journalReady, setJournalReady] = useState(false);
  const [transferMessage, setTransferMessage] = useState<string | null>(null);
  const [pendingDataset, setPendingDataset] = useState<DroneUploadIntent | null>(null);
  const warrantyError = pendingDataset?.status === 'FAILED' && pendingDataset.error?.field === 'recordedAt' &&
    pendingDataset.error.code === 'survey_outside_warranty' ? pendingDataset.error : null;
  const canCorrectWarranty = warrantyError?.reconciled === true;
  const datasetLocksDraft = !!pendingDataset && !canCorrectWarranty;
  const recordedDate = parseRecordingTime(recordedAt);
  const rejectedRecordedAt = pendingDataset?.body?.recordedAt;
  const recordingTimeNeedsCorrection = Boolean(warrantyError && typeof rejectedRecordedAt === 'string' &&
    recordedDate?.getTime() === Date.parse(rejectedRecordedAt));
  const warrantyRange = warrantyError?.warrantyStartDate && warrantyError.warrantyEndDate
    ? ` Khoảng bảo hành ${warrantyDateLabel(warrantyError.warrantyStartDate)} – ${warrantyDateLabel(warrantyError.warrantyEndDate)}.`
    : warrantyError?.warrantyStartDate ? ` Bắt đầu bảo hành ${warrantyDateLabel(warrantyError.warrantyStartDate)}.`
    : warrantyError?.warrantyEndDate ? ` Hết hạn bảo hành ${warrantyDateLabel(warrantyError.warrantyEndDate)}.` : '';
  const recordedAtError = warrantyError && (!recordedDate || recordingTimeNeedsCorrection)
    ? `Thời gian ghi hình bị từ chối vì nằm ngoài thời hạn bảo hành.${warrantyRange}` : null;
  const datasetAccepted = pendingDataset?.status === 'DATASET_CONFIRMED';
  const datasetNeedsReplay = pendingDataset?.status === 'DATASET_UNKNOWN' ||
    (pendingDataset?.status === 'FAILED' && pendingDataset.error?.status === 401);
  const datasetNeedsReconciliation = !!pendingDataset && !pendingDataset.error?.reconciled &&
    [403, 404, 409, 412, 422].includes(pendingDataset.error?.status ?? 0);
  const [received, setReceived] = useState(false);
  const [verifiedFiles, setVerifiedFiles] = useState<string[]>([]);
  const [savedFiles, setSavedFiles] = useState<(DroneLocalFile & {availability: string})[]>([]);
  const [filesExpanded, setFilesExpanded] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [eligibleDrones, setEligibleDrones] = useState<EligibleDroneDto[]>([]);
  const [eligibleCursor, setEligibleCursor] = useState<string | null>(null);
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [eligibleError, setEligibleError] = useState<string | null>(null);
  const [selectedDroneId, setSelectedDroneId] = useState<string | null>(null);
  const selectedDroneIdRef = useRef<string | null>(null);
  const [selectionProjectId, setSelectionProjectId] = useState<string | null>(params.projectId ?? null);
  const selectionJournalRef = useRef<Awaited<ReturnType<typeof openDroneSelectionJournal>> | null>(null);
  const selectionLoadedRef = useRef(false);
  const eligibleRequest = useRef(0);
  const [copying, setCopying] = useState(false);
  const [preparation, setPreparation] = useState<VideoPreparationState | null>(null);
  const currentUploads = uploadIntents.filter(item => item.uploadId && item.status !== 'VERIFIED' && item.error?.code !== 'upload_cancelled');
  const selectedUpload = videoFile ? currentUploads.find(item =>
    item.taskId === params.taskId && item.projectId === videoFile.projectId &&
    item.localFileId === videoFile.key && item.sizeBytes === videoFile.size &&
    item.checksumSha256 === videoFile.checksumSha256 && item.purpose === 'SURVEY_VIDEO' &&
    !item.cancelRequest) : undefined;
  const retainedVerification = videoFile ? uploadIntents.find(item =>
    item.uploadId && ['VERIFY_PENDING', 'VERIFIED'].includes(item.status) &&
    item.taskId === params.taskId && item.projectId === videoFile.projectId &&
    item.localFileId === videoFile.key && item.localUri === videoFile.uri &&
    item.sizeBytes === videoFile.size && item.checksumSha256 === videoFile.checksumSha256 &&
    item.purpose === 'SURVEY_VIDEO' && item.cancelRequest?.phase !== 'UNKNOWN') : undefined;
  const verificationPending = !received && !datasetAccepted && !submitError &&
    (transferPhase === 'VERIFY' || selectedUpload?.status === 'VERIFY_PENDING');
  const verificationMessage = 'Tệp đã tải lên. Máy chủ đang xác minh; bấm kiểm tra để tiếp tục nộp khi tệp hợp lệ.';
  const picking = useRef(false);
  const mounted = useRef(true);
  const setSelectedDrone = (value: string | null) => {
    selectedDroneIdRef.current = value;
    setSelectedDroneId(value);
  };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => () => uploadAbort.current?.abort(), [scope.key]);

  useEffect(() => {
    let active = true;
    const isCurrent = scope.capture();
    setSelectionProjectId(params.projectId ?? null);
    if (!params.taskId || params.projectId || !isCurrent()) return () => { active = false; };
    void getOperatorSurveyTaskDetailReal(params.taskId).then(detail => {
      const actor = useAuthStore.getState().user?.id;
      if (active && isCurrent() && detail.data.id === params.taskId && detail.data.operatorId === actor && detail.data.projectId) {
        setSelectionProjectId(detail.data.projectId);
      }
    }).catch(() => { /* selection remains unavailable until the task source is verified */ });
    return () => { active = false; };
  }, [params.taskId, params.projectId, scope.key, scope.capture]);

  useEffect(() => {
    let disposed = false;
    selectionLoadedRef.current = false;
    setSelectedDrone(null);
    selectionJournalRef.current?.close();
    selectionJournalRef.current = null;
    if (!params.taskId || !selectionProjectId || !scope.key) {
      selectionLoadedRef.current = true;
      return () => { disposed = true; };
    }
    void (async () => {
      try {
        const journal = await openDroneSelectionJournal(params.taskId!, selectionProjectId);
        if (disposed || !scope.capture()()) { journal.close(); return; }
        selectionJournalRef.current = journal;
        const saved = await journal.read();
        if (!disposed && scope.capture()()) setSelectedDrone(saved?.droneId ?? null);
      } catch (error) {
        if (!disposed && scope.capture()() && (error as Error).message !== 'drone_selection_session_changed') {
          setEligibleError('Chưa khôi phục được máy bay đã chọn trong phiên này. Hãy tải lại danh sách.');
        }
      } finally {
        if (!disposed) selectionLoadedRef.current = true;
      }
    })();
    return () => {
      disposed = true;
      selectionJournalRef.current?.close();
      selectionJournalRef.current = null;
    };
  }, [params.taskId, selectionProjectId, scope.key, scope.capture]);

  const refreshFiles = async () => {
    const isCurrent = scope.capture();
    if (!isCurrent() || !params.taskId) return;
    let runtime: Awaited<ReturnType<typeof openDroneLocalFiles>> | undefined;
    try {
      runtime = await openDroneLocalFiles(params.taskId);
      if (!isCurrent()) return;
      const files = await runtime.list();
      if (isCurrent()) { setSavedFiles(files.filter(file=>file.kind==='VIDEO')); setFileError(null); }
    } catch { if (isCurrent()) setFileError('Không đọc được tệp đã lưu. Dữ liệu cũ vẫn được giữ.'); }
    finally { runtime?.close(); }
  };
  const loadEligibleDrones = async (append = false) => {
    const isCurrent = scope.capture();
    if (!isCurrent() || !params.taskId || (append && !eligibleCursor)) return;
    const request = ++eligibleRequest.current;
    setEligibleLoading(true);
    setEligibleError(null);
    try {
      const page = await listEligibleOperatorDronesReal(params.taskId, append ? eligibleCursor : null, 25);
      if (!isCurrent() || request !== eligibleRequest.current) return;
      setEligibleDrones(previous => {
        const next = append ? [...previous, ...page.items] : page.items;
        const seen = new Set<string>();
        return next.filter(item => !seen.has(item.id) && seen.add(item.id));
      });
      setEligibleCursor(page.nextCursor);

      // A refresh starts at page one, but a saved selection may be on a later
      // page. Verify the selected id with bounded read-only traversal before
      // clearing it; absence from page one is not proof that the server revoked
      // the drone. Keep the visible cursor on page one so the existing “Tải
      // thêm” affordance remains intact.
      let selectedStillEligible = page.items.some(item => item.id === selectedDroneIdRef.current);
      let verifyCursor = page.nextCursor;
      let verifyPages = 0;
      const MAX_SELECTION_VERIFY_PAGES = 20;
      if (!append && selectionLoadedRef.current && selectedDroneIdRef.current) {
        while (verifyCursor && verifyPages < MAX_SELECTION_VERIFY_PAGES) {
          const verifyPage = await listEligibleOperatorDronesReal(params.taskId, verifyCursor, 25);
          if (!isCurrent() || request !== eligibleRequest.current) return;
          selectedStillEligible = selectedStillEligible || verifyPage.items.some(item => item.id === selectedDroneIdRef.current);
          verifyCursor = verifyPage.nextCursor;
          verifyPages += 1;
          if (selectedStillEligible || !verifyCursor) break;
        }
      }
      if (!append && selectionLoadedRef.current && selectedDroneIdRef.current &&
          !selectedStillEligible && !verifyCursor) {
        setSelectedDrone(null);
        void selectionJournalRef.current?.clear();
      }
    } catch (error) {
      if (!isCurrent() || request !== eligibleRequest.current) return;
      const status = (error as { response?: { status?: number } }).response?.status;
      setEligibleError(status === 403 ? 'Bạn không có quyền đọc danh sách máy bay của nhiệm vụ này.' :
        status === 404 ? 'Không tìm thấy nhiệm vụ để đọc máy bay đủ điều kiện.' :
        'Chưa đọc được danh sách máy bay đủ điều kiện. Tải lại để thử lại.');
    } finally {
      if (isCurrent() && request === eligibleRequest.current) setEligibleLoading(false);
    }
  };
  const selectDrone = async (drone: EligibleDroneDto) => {
    const isCurrent = scope.capture();
    if (!isCurrent() || sending.current) return;
    const journal = selectionJournalRef.current;
    if (!journal) {
      setEligibleError('Chưa xác minh được phạm vi nhiệm vụ để lưu lựa chọn máy bay.');
      return;
    }
    try {
      await journal.save({ droneId: drone.id, serialNo: drone.serialNo });
      if (isCurrent()) setSelectedDrone(drone.id);
    } catch (error) {
      if (isCurrent()) setEligibleError((error as Error).message === 'drone_selection_session_changed'
        ? 'Phiên Operator đã thay đổi. Hãy tải lại nhiệm vụ.'
        : 'Không lưu được lựa chọn máy bay trong phiên này.');
    }
  };
  const selectFile = (file: DroneLocalFile) => {
    setDraftMessage(null);
    if (file.kind === 'VIDEO') {
      setVideoFile(file);
      setTransferPhase(null); setTransferMessage(null);
    }
  };
  const restoreFile = async (key: string) => {
    const isCurrent = scope.capture();
    if (!isCurrent() || !params.taskId || picking.current || sending.current || draftLoading) return;
    picking.current = true; setCopying(true); setPreparation({stage:'RESTORE'});
    let runtime: Awaited<ReturnType<typeof openDroneLocalFiles>> | undefined;
    try {
      runtime = await openDroneLocalFiles(params.taskId);
      if (!isCurrent()) return;
      const files = await runtime.list();
      if (!isCurrent()) return;
      const file = files.find(f => f.key === key);
      if (!file || file.kind!=='VIDEO' || !['LOCAL_READY','LOCAL_UNHASHED'].includes(file.availability)) throw Error('file_unavailable');
      const ready = file.availability === 'LOCAL_UNHASHED' ? await runtime.rehash(key) : file;
      if (!isCurrent()) return;
      selectFile(ready); setSubmitError(null); setPreparation({stage:'READY',name:ready.name,size:ready.size});
    } catch { if (isCurrent()) setPreparation(previous=>({...previous,stage:'ERROR',error:'Chưa kiểm tra được tệp đã lưu. Tệp và lịch sử vẫn được giữ; thử lại hoặc chọn lại tệp nguồn.'})); }
    finally {
      runtime?.close(); picking.current = false;
      if (mounted.current) setCopying(false);
      if (mounted.current && !isCurrent()) setPreparation(null);
      if (isCurrent()) await refreshFiles();
    }
  };

  const [previewScope, setPreviewScope] = useState(scope.key);
  const restoreDraft = async () => {
    const isCurrent = scope.capture();
    if (!isCurrent() || !params.taskId) return;
    setDraftLoading(true);
    let draft: Awaited<ReturnType<typeof openOperatorUploadDraft>> | undefined;
    let files: Awaited<ReturnType<typeof openDroneLocalFiles>> | undefined;
    let journal: Awaited<ReturnType<typeof openDroneUploadJournal>> | undefined;
    try {
      draft = await openOperatorUploadDraft(params.taskId); if (!isCurrent()) return;
      let saved = await draft.read(); if (!isCurrent()) return;
      files = await openDroneLocalFiles(params.taskId); if (!isCurrent()) return;
      const local = await files.list(); if (!isCurrent()) return;
      // Older app versions saved the upload journal, but not the form at send
      // time. Recover only an unambiguous exact local source; never guess a date.
      if (!saved?.videoKey) {
        journal = await openDroneUploadJournal(params.taskId); if (!isCurrent()) return;
        const uploads = await journal.read('upload'); if (!isCurrent()) return;
        const candidates = uploads.filter(item => item.taskId === params.taskId &&
          ['PREPARED','SESSION_CREATED','PARTS_IN_PROGRESS','COMPLETE_UNKNOWN','VERIFY_PENDING','VERIFIED'].includes(item.status) &&
          !item.cancelRequest);
        const recover = () => {
          const matching = candidates.filter(item => item.purpose === 'SURVEY_VIDEO');
          if (matching.length !== 1) return null;
          const item = matching[0];
          return local.find(file => file.key === item.localFileId && file.taskId === item.taskId &&
            file.projectId === item.projectId && file.size === item.sizeBytes &&
            file.checksumSha256 === item.checksumSha256 && file.availability === 'LOCAL_READY' &&
            file.kind === 'VIDEO')?.key ?? null;
        };
        const videoKey = recover();
        if (videoKey) saved = {recordedAt:saved?.recordedAt ?? '',timeOffset:saved?.timeOffset ?? '',
          videoKey,telemetryKey:saved?.telemetryKey ?? null,savedAt:saved?.savedAt ?? ''};
      }
      if (!saved) return;
      {
        const file = local.find(f => f.key === saved.videoKey && f.kind === 'VIDEO' && ['LOCAL_READY','LOCAL_UNHASHED'].includes(f.availability));
        if (file) {
          const ready = file.availability === 'LOCAL_UNHASHED' ? await files.rehash(file.key) : file;
          if (!isCurrent()) return;
          selectFile(ready);
        }
      }
      setRecordedAt(saved.recordedAt);
      legacyDraft.current={telemetryKey:saved.telemetryKey,timeOffset:saved.timeOffset};
      const missing = saved.videoKey && !local.some(f => f.key === saved.videoKey && f.kind==='VIDEO' && ['LOCAL_READY','LOCAL_UNHASHED'].includes(f.availability));
      setDraftMessage(missing ? 'Đã mở nháp. Có tệp chưa đầy đủ; chọn lại tệp nguồn.' :
        !saved.recordedAt && saved.videoKey ? 'Đã khôi phục tệp. Chọn thời gian ghi hình để tiếp tục gửi.' :
        'Đã khôi phục thông tin trên thiết bị. Bấm nộp để tiếp tục hoặc kiểm tra kết quả.');
    } catch { if (isCurrent()) setDraftMessage('Chưa mở được nháp. Dữ liệu đã lưu vẫn được giữ.'); }
    finally { draft?.close(); files?.close(); journal?.close(); if (isCurrent()) setDraftLoading(false); }
  };
  const saveDraft = async () => {
    const isCurrent = scope.capture();
    if (!isCurrent() || !params.taskId || savingDraft.current || draftLoading || sending.current || copying || datasetLocksDraft) return;
    savingDraft.current = true;
    let draft: Awaited<ReturnType<typeof openOperatorUploadDraft>> | undefined;
    try {
      draft = await openOperatorUploadDraft(params.taskId); if (!isCurrent()) return;
      await draft.save({recordedAt,videoKey:videoFile?.key ?? null,...legacyDraft.current});
      if (isCurrent()) setDraftMessage('Đã lưu nháp trên máy. Chưa gửi lên máy chủ.');
    } catch { if (isCurrent()) setDraftMessage('Chưa lưu được nháp. Giữ màn này và thử lại.'); }
    finally { draft?.close(); savingDraft.current = false; }
  };
  useEffect(() => {
    setPreviewScope(scope.key);
    setVideoFile(null); setRecordedAt(''); legacyDraft.current={telemetryKey:null,timeOffset:''}; setJournalReady(false); setPendingDataset(null); setReceived(false); setVerifiedFiles([]); setTransferMessage(null); setTransferPhase(null);
    void readDatasetIntent();
    setUploadProgress(0); setSubmitError(null);
    setSavedFiles([]); setFileError(null);
    setPreparation(picking.current ? {stage:'WAIT'} : null);
    setDraftMessage(null); void restoreDraft();
    eligibleRequest.current++;
    setEligibleDrones([]); setEligibleCursor(null); setEligibleError(null); setSelectedDrone(null);
    // Copy ownership outlives scope changes. Keep its action lock;
    // the old continuation must never publish its file into the new scope.
    void refreshFiles();
    void loadEligibleDrones();
  }, [scope.key]);

  // Chọn video 4K RGB từ thẻ nhớ SD
  const handlePickVideo = async () => {
    const isCurrent = scope.capture();
    if (!isCurrent() || picking.current || sending.current) return;
    if (!params.taskId) { setSubmitError('Chọn nhiệm vụ máy chủ trước khi lưu tệp.'); return; }
    picking.current = true; setCopying(true); setPreparation({stage:'PICK'});
    let runtime: Awaited<ReturnType<typeof openDroneLocalFiles>> | undefined;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['video/*', 'video/mp4'],
        copyToCacheDirectory: false,
      });
      if (!isCurrent()) return;
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        setPreparation({stage:'OPEN',name:asset.name,size:asset.size});
        runtime = await openDroneLocalFiles(params.taskId);
        if (!isCurrent()) return;
        const file = await runtime.preserve('VIDEO',asset,event=>{if(isCurrent())setPreparation(event);});
        if (!isCurrent()) return;
        selectFile(file); setSubmitError(null); setPreparation({stage:'READY',name:file.name,size:file.size});
      } else setPreparation(null);
    } catch (error) { if (isCurrent()) setPreparation(previous=>({...previous,stage:'ERROR',error:videoPreparationError(error)})); }
    finally {
      runtime?.close(); picking.current = false;
      if (mounted.current) setCopying(false);
      if (mounted.current && !isCurrent()) setPreparation(null);
      if (isCurrent()) await refreshFiles();
    }
  };

  const readDatasetIntent = async () => {
    const isCurrent=scope.capture(); if(!isCurrent() || !params.taskId)return;
    let journal: Awaited<ReturnType<typeof openDroneUploadJournal>> | undefined;
    try {journal=await openDroneUploadJournal(params.taskId);if(!isCurrent())return;
      const items=await journal.read('dataset');
      const uploads=await journal.read('upload');
      if(isCurrent()){
        const active = items.find(item => !['FAILED', 'CONFLICT'].includes(item.status));
        const latestRejection = items.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
        setUploadIntents(uploads);
        setPendingDataset(active ?? latestRejection ?? null);
        setJournalReady(true);
      }
    } catch {if(isCurrent()){setJournalReady(false);setSubmitError('Chưa đọc được lịch sử nộp. Tệp cũ vẫn được giữ.');}}
    finally {journal?.close();}
  };
  const confirmDataset = async (intent: DroneUploadIntent, isCurrent:()=>boolean) => {
    if(!isCurrent())throw Error('operator_session_changed');
    const datasetId=intent.receipt?.datasetId;
    const owner=operatorDatasetScope();
    if(typeof datasetId!=='string'||!owner)throw Error('dataset_receipt_missing');
    try {
      const result=await readOperatorDatasetReadback(owner,datasetId);
      if(!isCurrent())throw Error('operator_session_changed');
      if(result.dataset.surveyTaskId!==params.taskId)throw Error('dataset_task_mismatch');
      setReceived(true);setTransferMessage('Máy chủ đã nhận bộ dữ liệu. Phạm vi phủ được đánh giá riêng.');
    } catch {
      if (isCurrent()) setTransferMessage('Máy chủ đã nhận bộ dữ liệu. Chưa đọc lại được kết quả.');
    }
  };
  const storageFailureMessage = 'Dịch vụ lưu tệp từ chối phần tải lên. Thử tiếp tục gửi từ phiên hiện tại.';
  const submitFailure = (error: unknown) => {
    const failure = error as { message?: string; code?: string; response?: { status?: number } } | null;
    const status = failure?.response?.status;
    const code = failure?.message;
    if (code === 'drone_storage_part_rejected') return storageFailureMessage;
    if (failure?.code === 'ERR_NETWORK' || failure?.code === 'ECONNABORTED' || (error as Error | null)?.name === 'AbortError' ||
        code === 'Network request failed' || code === 'Failed to fetch')
      return 'Kết nối bị gián đoạn hoặc mất quá lâu để phản hồi. Kiểm tra mạng rồi thử lại. Video và tiến trình đã lưu vẫn được giữ.';
    if (status === 401) return 'Cần phiên đăng nhập hợp lệ. Sau khi khôi phục phiên, hãy gửi lại yêu cầu đã lưu.';
    if (status === 403) return 'Bạn không còn quyền nộp dữ liệu cho nhiệm vụ này.';
    if (status === 404) return 'Không tìm thấy nhiệm vụ hoặc bộ dữ liệu.';
    if (status === 409 || status === 412) return 'Trạng thái nhiệm vụ đã thay đổi hoặc có xung đột. Kiểm tra lại nhiệm vụ.';
    if (status === 422) return 'Máy chủ từ chối thông tin bộ dữ liệu. Kiểm tra lại nhiệm vụ và bản nháp.';
    return code==='drone_upload_paused'?'Đã dừng gửi. Tệp và các phần đã tải vẫn được giữ.':
      code==='drone_upload_cancel_pending'?'Yêu cầu hủy chưa có kết quả. Chọn “Đối soát hủy” để kiểm tra trạng thái phiên.':
      code==='drone_upload_intent_pending'?'Nhiệm vụ có phiên tải chưa hoàn tất. Dùng đúng video của phiên đó hoặc hủy phiên trước khi gửi video khác.':
      code==='drone_upload_failed'||code==='drone_upload_state_FAILED'?'Phiên tải chưa hoàn tất. Video vẫn được giữ trên thiết bị. Kiểm tra phiên trong mục Đồng bộ.':
      code==='drone_upload_metadata_mismatch'?'Máy chủ chưa xác nhận tệp khớp với video đã chọn. Bộ dữ liệu chưa được nộp.':
      code==='drone_upload_verify_pending'?'Máy chủ đang xác minh tệp. Bấm tiếp tục để đọc lại, không tải lại tệp.':
      code==='drone_upload_assignment_changed'?'Trạng thái hoặc người thực hiện nhiệm vụ đã thay đổi. Kiểm tra lại nhiệm vụ trước khi tiếp tục.':
      code==='drone_file_content_changed'||code==='drone_file_size_changed'?'Bản sao video bị thiếu hoặc đã thay đổi. Phiên tải và các phần đã xác nhận vẫn được giữ. Kiểm tra tệp trước khi tiếp tục.':
      code==='drone_file_name_invalid'?'Tên tệp không hợp lệ: tối đa 255 ký tự và không chứa đường dẫn hay ký tự đặc biệt (/ \\ : * ? " < > |). Đổi tên tệp trên thiết bị rồi chọn lại.':
      code==='recorded_at_invalid'?'Chọn ngày và giờ ghi hình để tiếp tục.':
      code==='drone_dataset_intent_not_dispatchable'?'Đã có yêu cầu nộp. Đọc lại trạng thái hoặc gửi lại yêu cầu đã lưu.':
      code==='operator_session_changed'?'Phiên đã thay đổi. Mở lại nhiệm vụ để tiếp tục.':
      'Chưa hoàn tất gửi dữ liệu. Tệp và yêu cầu đã lưu vẫn được giữ để tiếp tục an toàn.';
  };
  const handleStartSubmitDataset = async () => {
    const isCurrent=scope.capture();
    if(!mounted.current||!isCurrent()||sending.current||savingDraft.current||copying||draftLoading||!params.taskId||!videoFile?.checksumSha256||!selectedDroneId||datasetLocksDraft||recordingTimeNeedsCorrection||!journalReady)return;
    const controller = new AbortController();
    uploadAbort.current = controller;
    if (typeof __DEV__ !== 'undefined' && __DEV__) console.info('[OperatorUploadAction]', 'SUBMIT_PRESSED');
    setPausePending(false);
    sending.current=true;setSubmitting(true);setSubmitError(null);setReceived(false);setTransferPhase(null);setTransferMessage('Đang chuẩn bị gửi…');
    const guard=()=>{
      if(!isCurrent()||!mounted.current)throw Error('operator_session_changed');
      if(controller.signal.aborted)throw Error('drone_upload_paused');
    };
    try {
      if(!recordedDate)throw Error('recorded_at_invalid');
      // Persist the form before the first upload HTTP request. Logout must not
      // leave a durable transfer with only volatile file/date selections.
      const draft = await openOperatorUploadDraft(params.taskId);
      try {
        guard();
        await draft.save({recordedAt,videoKey:videoFile.key,...legacyDraft.current});
        guard();
      } finally { draft.close(); }
      if (videoFile.taskId !== params.taskId || videoFile.kind !== 'VIDEO') throw Error('drone_file_task_invalid');
      const showVerification = () => {
        guard();setRateSample(null);setTransferPhase('VERIFY');setUploadProgress(100);
        setTransferMessage('Đã tải video · Đang chờ máy chủ xác minh');
      };
      const showUpload = () => {
        setTransferPhase('UPLOAD');setTransferMessage('Đang tải video…');
      };
      if (retainedVerification || selectedUpload?.status === 'VERIFY_PENDING') showVerification();
      else {
        setRateSample(null);setUploadProgress(0);
      }
      const upload = await orchestrateDroneUpload({
        taskId:params.taskId,projectId:videoFile.projectId,targetId:params.taskId,
        file:{id:videoFile.key,uri:videoFile.uri,name:videoFile.name,sizeBytes:videoFile.size,checksumSha256:videoFile.checksumSha256,purpose:'SURVEY_VIDEO',mediaType:'video/mp4'},
        ...(retainedVerification ? {resumeVerificationKey:retainedVerification.key} : {openReader:(signal?:AbortSignal)=>{
          guard();showUpload();return openDroneFileReader(videoFile,signal);
        }}),
        signal:controller.signal,
        timing:{},
        onVerificationPending:showVerification,onProgress:(sent,total)=>{
          if(isCurrent()&&mounted.current&&!controller.signal.aborted){
            showUpload();setUploadProgress(Math.floor(sent*100/total));
            const now=uploadRateNow();setRateSample(previous=>uploadRateSample(previous,sent,total,now));
          }
        },
      });
      guard();
      const videoId = upload.fileId!;
      setVerifiedFiles(previous=>[...new Set([...previous,videoFile.key])]);setUploadProgress(100);setTransferPhase(null);setTransferMessage('Máy chủ đã xác minh video');
      const current=await getOperatorSurveyTaskDetailReal(params.taskId,undefined,{requireFreshEtag:true});guard();
      if(current.data.id!==params.taskId||current.data.operatorId!==useAuthStore.getState().user?.id||
          !['ACCEPTED','IN_PROGRESS'].includes(current.data.status)||current.data.projectId!==videoFile.projectId||
          !current.data.version||current.etag!==`"${current.data.version}"`)throw Error('drone_upload_assignment_changed');
      // Selection remains server rooted; refresh every page before submission.
      let cursor: string|null=null,eligible=false,pages=0;
      do {const page=await listEligibleOperatorDronesReal(params.taskId,cursor,100);guard();eligible=page.items.some(item=>item.id===selectedDroneId);cursor=page.nextCursor;pages++;}while(!eligible&&cursor&&pages<20);
      if(!eligible)throw Error('drone_device_unavailable');
      const plan: DroneDatasetPlan={taskId:params.taskId,projectId:current.data.projectId,ifMatch:current.etag,payload:{videoFileIds:[videoId],telemetryFileIds:[],deviceId:selectedDroneId,recordedAt:recordedDate.toISOString(),scope:current.data.scope,pairs:[{videoFileId:videoId,telemetryFileId:null,timeOffsetMilliseconds:0}]}};
      setTransferPhase(null);setTransferMessage('Đang nộp bộ dữ liệu…');
      const result=await submitDroneDataset(plan);guard();setPendingDataset(result);await confirmDataset(result,isCurrent);
    } catch(error) {if(isCurrent()&&mounted.current){
      if((error as Error).message==='drone_upload_verify_pending') {
        setSubmitError(null);setTransferPhase('VERIFY');setUploadProgress(100);setTransferMessage(verificationMessage);
      } else {setSubmitError(submitFailure(error));setTransferMessage('Tệp và tiến trình đã lưu trên thiết bị.');}
    }}
    finally {
      try { if (isCurrent() && mounted.current) await readDatasetIntent(); }
      finally {
        uploadAbort.current = null;
        sending.current = false;
        if (mounted.current) { setSubmitting(false); setPausePending(false); }
      }
    }
  };
  const handlePauseUpload = () => {
    if (!uploadAbort.current || uploadAbort.current.signal.aborted) return;
    if (typeof __DEV__ !== 'undefined' && __DEV__) console.info('[OperatorUploadAction]', 'PAUSE_PRESSED');
    setPausePending(true);
    uploadAbort.current.abort();
  };
  const handleCancelUpload = (intent: DroneUploadIntent) => {
    const isCurrent=scope.capture();
    if(!isCurrent()||sending.current||!intent.uploadId)return;
    const reconcile=intent.cancelRequest?.phase==='UNKNOWN';
    Alert.alert(reconcile?'Kiểm tra kết quả hủy?':'Hủy phiên tải lên?', reconcile?'Gửi lại yêu cầu hủy cho cùng phiên và đọc kết quả từ máy chủ. Tệp gốc và nháp vẫn được giữ trên thiết bị.':'Các phần trên máy chủ sẽ không được nộp. Tệp gốc và nháp vẫn được giữ trên thiết bị.',[
      {text:'Giữ phiên',style:'cancel'},
      {text:reconcile?'Đối soát hủy':'Hủy tải lên',style:reconcile?'default':'destructive',onPress:()=>{void (async()=>{
        if(!isCurrent()||sending.current)return;
        sending.current=true;setSubmitting(true);setCancelling(true);setSubmitError(null);setTransferPhase(null);setTransferMessage('Đang xử lý yêu cầu hủy…');
        try {
          await cancelOperatorUploadSession(intent.taskId,intent.uploadId!);
          if(isCurrent())setTransferMessage(null);
        } catch(error) {
          if(isCurrent()) {
            setTransferMessage(null);
            setSubmitError((error as Error).message==='upload_not_cancellable'?'Máy chủ không cho hủy ở trạng thái hiện tại. Hãy kiểm tra trạng thái phiên để tiếp tục.':'Chưa xác nhận được kết quả hủy. Chọn “Đối soát hủy” để kiểm tra lại đúng phiên.');
          }
        } finally {sending.current=false;if(mounted.current){setCancelling(false);if(isCurrent()){setSubmitting(false);await readDatasetIntent();}}}
      })();}},
    ]);
  };
  const handleRetainedDataset = async (replay=false) => {
    const isCurrent=scope.capture();if(!isCurrent()||sending.current||!pendingDataset)return;
    sending.current=true;setSubmitting(true);setSubmitError(null);setTransferPhase(null);setTransferMessage('Đang đọc lại kết quả nộp…');
    try {
      let intent=pendingDataset;
      if(replay)intent=await replayDroneDataset({taskId:intent.taskId,projectId:intent.projectId,ifMatch:intent.ifMatch!,payload:intent.body as unknown as DroneDatasetPlan['payload']});
      else if(intent.status==='PREPARED')intent=await submitDroneDataset({taskId:intent.taskId,projectId:intent.projectId,ifMatch:intent.ifMatch!,payload:intent.body as unknown as DroneDatasetPlan['payload']});
      if(!isCurrent())return;
      setPendingDataset(intent);await confirmDataset(intent,isCurrent);
    }catch(error){if(isCurrent())setSubmitError(submitFailure(error));}
    finally{sending.current=false;if(isCurrent()&&mounted.current){setSubmitting(false);await readDatasetIntent();}}
  };

  const handleDatasetReconciliation = async () => {
    const isCurrent = scope.capture();
    if (!isCurrent() || sending.current || !pendingDataset) return;
    sending.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setTransferMessage('Đang kiểm tra lại nhiệm vụ…');
    try {
      const result = await reconcileDroneDataset(pendingDataset.taskId, pendingDataset.key);
      if (!isCurrent()) return;
      setPendingDataset(result);
      setTransferMessage(result.error?.field === 'recordedAt'
        ? 'Nhiệm vụ còn hiệu lực. Kiểm tra lại thời gian ghi hình.'
        : 'Đã đọc lại nhiệm vụ. Kiểm tra trạng thái trong chi tiết nhiệm vụ.');
    } catch (error) {
      if (isCurrent()) {
        setSubmitError(submitFailure(error));
        setTransferMessage('Chưa kiểm tra lại được nhiệm vụ. Tệp và bản nháp đã lưu trên máy.');
      }
    } finally {
      sending.current = false;
      if (isCurrent() && mounted.current) setSubmitting(false);
    }
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(drone)/home');
    }
  };

  if (isB6Mode) {
    if (!b6Scope.key || b6DataScope !== b6Scope.key) {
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
    const checkedFiles = Boolean(b6UploadedVideoFileId);
    const preparationSeconds = b6PickedVideo?.preparationSeconds ?? 0;
    const legSteps = [
      { title: '1. Chọn video MP4 gốc',
        sub: b6Preparing ? 'Đang chuẩn bị video…' : preparationSeconds > 0 ? 'Đã chuẩn bị trong ' + preparationSeconds + ' giây'
          : readyFiles ? 'Đã chọn video' : 'Chờ chọn video từ thiết bị', done: readyFiles },
      { title: '2. Tải lên và xác minh video', sub: checkedFiles ? 'Đã xác minh toàn vẹn tệp'
          : b6Timing?.phase === 'VERIFY' ? 'Máy chủ đang xác minh'
          : b6Timing ? 'Đã truyền ' + b6Timing.acknowledgedParts + '/' + b6Timing.totalParts + ' phần'
          : 'Kiểm tra toàn vẹn tệp trước khi gắn', done: checkedFiles },
      { title: '3. Gắn clip vào chặng bay', sub: b6AttachAccepted ? 'Máy chủ đã tiếp nhận' : b6OutcomeUnknown ? 'Chờ đối soát yêu cầu' : 'Chờ gửi lên máy chủ', done: b6AttachAccepted },
      { title: '4. Kiểm tra GPS và độ phủ', sub: b6CoverageText, done: Boolean(b6Coverage?.complete && !b6Coverage.missingIntervals.length) },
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
              {b6LegacyRequest ? (
                <Text style={styles.caption}>PM cần cập nhật yêu cầu sang thay MP4 gốc.</Text>
              ) : isB6VideoReplacement ? (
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
                    disabled={b6RecoveryLoading || b6RecoveryOnly || b6Submitting || b6Preparing || b6LegacyRequest || b6AttachAccepted || b6RouteChanged || b6OutcomeUnknown}
                    onPress={() => void pickB6LocalFile()}
                    android_ripple={{ color: operatorAppearance.pressed }}
                    style={styles.chooseFile}
                  >
                    <MaterialIcons name={b6PickedVideo ? 'swap-horiz' : 'add'} size={20} color={colors.secondary} />
                    <Text style={styles.chooseLabel}>{b6Preparing ? 'Đang chuẩn bị…' : b6PickedVideo ? 'Đổi tệp' : 'Chọn tệp'}</Text>
                  </AnimatedPressable>
                </View>
                {b6PickedVideo ? (
                  <View style={styles.fileRow}>
                    <MaterialIcons name="insert-drive-file" size={20} color={colors.secondary} />
                    <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                      <Text numberOfLines={2} ellipsizeMode="middle" style={styles.b6FileName}>
                        {b6PickedVideo.name}
                      </Text>
                      <Text style={styles.caption}>
                        {formatVideoBytes(b6PickedVideo.size)} · {b6UploadedVideoFileId ? 'Đã xác minh trên máy chủ' : 'Sẵn sàng tải lên'}
                      </Text>
                    </View>
                  </View>
                ) : (
                  <Text style={styles.caption}>Nếu đang tải dở, hãy chọn lại đúng video MP4 gốc để tiếp tục.</Text>
                )}
              </View>

              {b6Submitting && b6Timing?.phase === 'TRANSFER' && <UploadTransferRate sample={b6Rate} />}
              {b6Submitting && !b6Paused ? (
                <AnimatedPressable accessibilityRole="button" testID="b6-pause-upload" style={styles.chooseFile}
                  onPress={() => {
                    b6TransferAbort.current?.abort();
                    setB6Paused(true);
                    setB6OutcomeUnknown(Boolean(b6PendingAttach.current));
                    setB6StatusMessage('Đã tạm dừng. Dữ liệu đã lưu được giữ để tiếp tục khi bạn chọn.');
                  }}>
                  <MaterialIcons name="pause" size={18} color={colors.secondary} />
                  <Text style={styles.chooseLabel}>Tạm dừng</Text>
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
                accessibilityLabel="Gắn clip vào chặng bay"
                disabled={b6RecoveryLoading || b6Submitting || b6Preparing || b6LegacyRequest || b6AttachAccepted || b6RouteChanged}
                onPress={() => void handleB6AttachClip()}
                style={[styles.b6SubmitBtn, (b6RecoveryLoading || b6Submitting || b6Preparing || b6LegacyRequest || b6AttachAccepted || b6RouteChanged) && styles.b6Disabled]}
              >
                <Text style={styles.b6SubmitBtnText}>
                  {b6RecoveryLoading ? 'Đang đọc yêu cầu đã lưu...' : b6Submitting ? 'Đang xử lý…'
                    : b6OutcomeUnknown || b6RecoveryOnly ? 'Kiểm tra lại yêu cầu' : b6Paused ? 'Tiếp tục tải clip' : 'Gắn clip vào chặng bay'}
                </Text>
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
                {legSteps.map(step => (
                  <View key={step.title} style={styles.b6TimelineItem}>
                    <MaterialIcons name={step.done ? 'check-circle-outline' : 'radio-button-unchecked'} size={20}
                      color={step.done ? colors.positive : colors.accentText} />
                    <View style={styles.b6TimelineCopy}>
                      <Text style={styles.b6FileName}>{step.title}</Text>
                      <Text style={styles.caption}>{step.sub}</Text>
                    </View>
                  </View>
                ))}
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

  if (!scope.key || previewScope !== scope.key) return <SafeAreaScreen appearance="operator"><Text>Cần phiên Operator hợp lệ để chọn tệp.</Text></SafeAreaScreen>;

  const submitRequirement = copying ? ''
    : draftLoading ? 'Đang khôi phục bản nháp, vui lòng chờ.'
    : !videoFile?.checksumSha256 ? 'Chọn video MP4 trước khi nộp.'
    : !selectedDroneId ? 'Chọn máy bay thực hiện khảo sát trước khi nộp.'
    : !recordedAt.trim() ? 'Nhập thời gian ghi hình theo tệp video trước khi nộp.'
    : !recordedDate ? 'Kiểm tra lại thời gian ghi hình.'
    : recordingTimeNeedsCorrection ? 'Sửa thời gian ghi hình trước khi nộp lại.'
    : !journalReady ? 'Chưa mở được lịch sử nộp. Hãy mở lại màn này để thử lại; bản nháp vẫn được giữ.'
    : null;

  const videoCard = () => {
    const file = videoFile;
    const showPreparation = preparation && (preparation.stage !== 'READY' || !file || (!verifiedFiles.includes(file.key) && !verificationPending));
    return <Card style={styles.card}>
      <View style={styles.row}>
        <View style={styles.fileIcon}><MaterialIcons name="videocam" size={24} color={colors.secondary}/></View>
        <View style={{flex:1,gap:3}}><Text style={styles.heading}>Video MP4</Text><Text style={styles.caption}>Bắt buộc · 4K RGB</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Chọn video MP4" accessibilityState={{disabled:copying||submitting||draftLoading}} disabled={copying||submitting||draftLoading} onPress={handlePickVideo} android_ripple={{color:operatorAppearance.pressed}} style={styles.chooseFile}>
          <MaterialIcons name={file?'swap-horiz':'add'} size={20} color={colors.secondary}/><Text style={styles.chooseLabel}>{file?'Đổi tệp':'Chọn tệp'}</Text>
        </Pressable>
      </View>
      {showPreparation?<VideoPreparationStatus state={preparation}/>:null}
      {file&&(!showPreparation||preparation?.stage==='ERROR')?<View style={styles.fileRow}><MaterialIcons name="insert-drive-file" size={22} color={colors.secondary}/><View style={{flex:1,gap:4,minWidth:0}}>
        <Text testID="selected-video" numberOfLines={2} ellipsizeMode="middle" style={typography.bodyMd}>{videoName}</Text>
        <Text style={styles.caption}>{formatVideoBytes(file.size)} · {verifiedFiles.includes(file.key)?'Máy chủ đã xác minh tệp':verificationPending?'Đã tải lên · Chờ máy chủ xác minh':'Đã lưu trên thiết bị'}</Text>
      </View></View>:!preparation?<Text style={styles.caption}>Chọn video từ thiết bị để bắt đầu.</Text>:null}
    </Card>;
  };
  return <SafeAreaScreen appearance="operator" scroll header={<AppHeader
    title="Dữ liệu khảo sát"
    subtitle={params.taskId ? `Nhiệm vụ ${operatorTaskDisplayCode(params.taskId)}` : 'Chọn nhiệm vụ để tiếp tục'}
    variant="operatorCompact" showBack showProfile={false} onBack={handleBack}
  />}>
    {!submitting&&!received&&!datasetLocksDraft?<>
    {!params.taskId?<Button appearance="warm" title="Chọn nhiệm vụ từ máy chủ" variant="secondary"
      onPress={()=>router.push({ pathname: '/(drone)/requests', params: { mode: 'legacy' } })}/>:null}
    <Card style={styles.card}>
      <View style={styles.row}><Text style={styles.heading}>Máy bay</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Tải lại máy bay đủ điều kiện" disabled={eligibleLoading||datasetLocksDraft} onPress={()=>void loadEligibleDrones()} android_ripple={{color:operatorAppearance.pressed}} style={styles.iconButton}>
          {eligibleLoading?<ActivityIndicator color={colors.secondary}/>:<MaterialIcons name="refresh" size={22} color={colors.secondary}/>}
        </Pressable>
      </View>
      {eligibleError?<Text accessibilityRole="alert" style={styles.error}>{eligibleError}</Text>:null}
      {!eligibleLoading&&!eligibleError&&!eligibleDrones.length?<Text style={styles.caption}>Chưa có máy bay đủ điều kiện.</Text>:null}
      <View accessibilityRole="radiogroup" style={{gap:8}}>{eligibleDrones.map(drone=><Pressable key={drone.id} accessibilityRole="radio" accessibilityLabel={`Máy bay ${drone.serialNo}`} accessibilityState={{checked:selectedDroneId===drone.id}} onPress={()=>void selectDrone(drone)} style={[styles.option,selectedDroneId===drone.id&&styles.selected]}>
        <MaterialIcons name={selectedDroneId===drone.id?'radio-button-checked':'radio-button-unchecked'} size={22} color={colors.secondary}/><Text style={{...typography.bodyMd,flex:1}}>{drone.serialNo}</Text>
      </Pressable>)}</View>
      {eligibleCursor?<Button appearance="warm" style={styles.secondaryAction} title="Tải thêm máy bay" variant="secondary" disabled={eligibleLoading} loading={eligibleLoading} onPress={()=>void loadEligibleDrones(true)}/>:null}
    </Card>
    {videoCard()}
    <Card style={styles.card}>
      <AnimatedPressable testID="saved-files-toggle" accessibilityRole="button" accessibilityLabel="Tệp đã lưu trên thiết bị" accessibilityState={{expanded:filesExpanded}} onPress={()=>{setFilesExpanded(!filesExpanded);if(!filesExpanded)void refreshFiles();}} android_ripple={{color:operatorAppearance.pressed}} style={styles.savedFilesToggle}>
        <MaterialIcons name="folder-open" size={22} color={colors.secondary}/>
        <Text style={styles.heading}>Tệp đã lưu ({savedFiles.length})</Text>
        <View style={styles.disclosureAction}><Text style={styles.chooseLabel}>{filesExpanded?'Thu gọn':'Mở'}</Text><MaterialIcons name={filesExpanded?'expand-less':'expand-more'} size={22} color={colors.secondary}/></View>
      </AnimatedPressable>
      {filesExpanded?<>
        <Text style={styles.caption}>Video tối đa 8,6 GB</Text>
        {savedFiles.map(file=><View key={file.key} style={styles.savedFile}>
          <View style={{flex:1,minWidth:0,gap:4}}><Text numberOfLines={2} ellipsizeMode="middle" style={typography.bodyMd}>{file.name}</Text><Text style={styles.caption}>{file.availability==='LOCAL_READY'?'Sẵn sàng sử dụng':file.availability==='LOCAL_UNHASHED'?'Cần kiểm tra tệp':file.availability==='INCOMPLETE'?'Bản sao chưa đầy đủ':'Không tìm thấy tệp'}</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Dùng tệp đã lưu: ${file.name}`} accessibilityState={{disabled:submitting||copying||draftLoading||!['LOCAL_READY','LOCAL_UNHASHED'].includes(file.availability)}} disabled={submitting||copying||draftLoading||!['LOCAL_READY','LOCAL_UNHASHED'].includes(file.availability)} onPress={()=>void restoreFile(file.key)} android_ripple={{color:operatorAppearance.pressed}} style={styles.chooseFile}><Text style={styles.chooseLabel}>Dùng tệp</Text></Pressable>
        </View>)}
        {!savedFiles.length?<Text style={styles.caption}>Chưa có tệp đã lưu.</Text>:null}
      </>:null}
      {fileError?<Text accessibilityRole="alert" style={styles.error}>{fileError}</Text>:null}
    </Card>
    </>:null}
    {!submitting&&!received&&(!datasetLocksDraft||warrantyError)?<Card style={styles.card}><Text style={styles.heading}>Thời gian ghi hình</Text>
      <RecordingDateTimeField key={`${scope.key}:${params.taskId}`} value={recordedAt} error={recordedAtError} disabled={submitting||datasetLocksDraft||draftLoading} onChangeText={v=>{setRecordedAt(v);setDraftMessage(null);setSubmitError(null);}}/>
      <Text style={styles.caption}>Chọn theo thời điểm quay video · giờ địa phương.</Text>
      {!datasetLocksDraft?<Button appearance="warm" style={styles.secondaryAction} title="Lưu nháp trên máy" variant="secondary" disabled={submitting||copying||draftLoading||!params.taskId} onPress={()=>void saveDraft()}/>:null}
      {draftMessage?<Text accessibilityLiveRegion="polite" style={styles.caption}>{draftMessage}</Text>:null}
    </Card>:null}
    {transferMessage||pendingDataset||verificationPending?<View testID="dataset-transfer-card" accessibilityLiveRegion="polite"><Card style={[styles.card,styles.transferCard,received&&styles.transferComplete]}>
      <View style={styles.row}>
        <View style={[styles.transferIcon,received&&styles.completeIcon]}><MaterialIcons name={received?'check-circle-outline':'cloud-upload'} size={28} color={received?colors.success:colors.primary}/></View>
        <View style={styles.transferCopy}><Text style={styles.heading}>{datasetAccepted||received?'Đã gửi dữ liệu':verificationPending?'Chờ máy chủ xác minh':cancelling?'Đang xử lý yêu cầu hủy':submitting?'Đang gửi khảo sát':pendingDataset?'Yêu cầu nộp đã lưu':'Cần tiếp tục gửi'}</Text>{videoFile?<Text numberOfLines={1} ellipsizeMode="middle" style={styles.caption}>{videoName}</Text>:null}</View>
      </View>
      <View style={styles.transferStatus}>
        {submitting&&transferPhase!=='UPLOAD'?<ActivityIndicator size="small" color={colors.primary}/>:null}
        <Text accessibilityRole={submitError&&transferMessage&&!submitting?'alert':undefined} style={styles.noticeText}>{(transferMessage&&!submitting?submitError:null)??transferMessage??(verificationPending?verificationMessage:datasetAccepted?'Máy chủ đã nhận bộ dữ liệu. Đọc lại kết quả để kiểm tra trạng thái mới nhất.':datasetNeedsReconciliation?'Máy chủ đã từ chối yêu cầu. Kiểm tra lại nhiệm vụ trước khi tiếp tục.':canCorrectWarranty?'Tệp và bản nháp đã lưu. Sửa thời gian ghi hình trước khi nộp lại.':'Đọc lại kết quả để kiểm tra trạng thái mới nhất.')}</Text>
        {submitting&&transferPhase!==null?<Text style={styles.percentage}>{uploadProgress}%</Text>:null}
      </View>
      {submitting&&transferPhase!==null?<View accessibilityRole="progressbar" accessibilityLabel="Tiến trình tải tệp" accessibilityValue={{min:0,max:100,now:uploadProgress}} style={styles.progressTrack}><View style={[styles.progressFill,{width:`${uploadProgress}%`}]}/></View>:null}
      {submitting&&transferPhase==='UPLOAD'&&!pausePending?<UploadTransferRate sample={rateSample}/>:null}
      {submitting&&transferPhase==='UPLOAD'?<Button appearance="warm" title={pausePending?'Đang dừng…':'Dừng tải lên'} variant="secondary" disabled={pausePending} onPress={handlePauseUpload}/>:null}
    {pendingDataset&&!submitting?<View style={styles.recoveryActions}>
      {datasetAccepted?<Button appearance="warm" title="Đọc lại kết quả nộp" variant="secondary" onPress={()=>void handleRetainedDataset()}/>:datasetNeedsReplay?<Button appearance="warm" title="Gửi lại đúng yêu cầu đã lưu" variant="secondary" onPress={()=>void handleRetainedDataset(true)}/>:pendingDataset.status==='PREPARED'?<Button appearance="warm" title="Tiếp tục nộp yêu cầu đã lưu" variant="secondary" onPress={()=>void handleRetainedDataset()}/>:datasetNeedsReconciliation?<Button appearance="warm" title="Kiểm tra lại nhiệm vụ" variant="secondary" onPress={()=>void handleDatasetReconciliation()}/>:null}
    </View>:null}
    </Card></View>:null}
    {!submitting&&!pendingDataset?currentUploads.filter(item=>!(verificationPending&&item===selectedUpload)).map(item=><Card key={item.key} style={styles.card}>
      <Text style={styles.heading}>{item.cancelRequest?.phase==='UNKNOWN'?'Chưa xác nhận hủy':item.status==='VERIFY_PENDING'?'Chờ máy chủ xác minh':item.status==='FAILED'||currentUploads.length>1?'Phiên tải lên cần kiểm tra':'Phiên tải lên hiện tại'}</Text>
      <Text numberOfLines={2} style={styles.caption}>{String(item.body.fileName??'Tệp khảo sát')}</Text>
      <Text style={styles.caption}>{item.parts.length} phần tệp đã tải. Tệp gốc vẫn ở thiết bị.</Text>
      {item.cancelRequest?.phase!=='UNKNOWN'&&item.error?.code==='part_transport_unknown'?<Text style={styles.caption}>{item.error.status===403?storageFailureMessage:'Lần tải trước bị gián đoạn. Bấm tiếp tục gửi để khôi phục tiến trình.'}</Text>:null}
      {item.status!=='VERIFY_PENDING'||item.cancelRequest?.phase==='UNKNOWN'?<Button appearance="warm" title={item.cancelRequest?.phase==='UNKNOWN'?'Đối soát hủy':'Hủy phiên tải lên'} variant="secondary" onPress={()=>handleCancelUpload(item)}/>:null}
    </Card>):null}
    {!submitting&&!pendingDataset&&!currentUploads.length&&uploadIntents.some(item=>item.status==='FAILED'&&item.cancelRequest?.phase==='CONFIRMED'&&item.error?.code==='upload_cancelled')?<Text style={styles.caption}>Phiên trước đã hủy. Có thể dùng lại video đã lưu để tải lên.</Text>:null}
    {!submitting?<>
    {!datasetLocksDraft?<>
      {submitRequirement?<View testID="dataset-submit-requirement" accessibilityLiveRegion="polite" style={styles.notice}><MaterialIcons name="info-outline" size={20} color={colors.secondary}/><Text style={styles.noticeText}>{submitRequirement}</Text></View>:null}
      <Button appearance="warm" title={verificationPending?'Kiểm tra và tiếp tục nộp':'Nộp bộ dữ liệu 4K RGB'} variant="primary" style={styles.primaryAction} disabled={submitRequirement!==null} onPress={()=>void handleStartSubmitDataset()}/>
    </>:null}
    {submitError&&!transferMessage?<Text accessibilityRole="alert" style={styles.error}>{submitError}</Text>:null}
    </>:null}
  </SafeAreaScreen>;
}
const styles=StyleSheet.create({
  input:{...typography.bodyMd,borderWidth:1,borderColor:colors.border,borderRadius:10,padding:14,color:colors.secondary,minHeight:52},
  progressTrack:{height:5,borderRadius:4,backgroundColor:colors.border,overflow:'hidden'},
  progressFill:{height:5,backgroundColor:colors.primary},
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
});
