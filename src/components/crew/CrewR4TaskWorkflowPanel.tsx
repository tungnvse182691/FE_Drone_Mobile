import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CrewFieldParentRejectionRecovery, CrewFieldPointWorkflow } from './CrewFieldPointWorkflow';
import { isFieldPointParent } from '../../api/crewFieldPointParent';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { SafeAreaScreen } from '../SafeAreaScreen';
import { AppHeader } from '../AppHeader';
import { Card } from '../Card';
import { Button } from '../Button';
import { InputField } from '../InputField';
import { ViewFinder, type CaptureMetadata } from '../ViewFinder';
import type { CameraCapturedPicture, CameraType } from 'expo-camera';
import { CrewTaskStatus } from '../CrewTaskStatus';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';
import { detectCrewR4Online, useCrewR4TaskFlow, type CrewR4SubmissionProgress, type UseCrewR4TaskFlowState } from '../../hooks/useCrewR4TaskFlow';
import {
  classifyCrewR4Error,
  downloadCrewR4EvidenceContent,
  calculatePotholeVolumeM3,
  computeSignedMaxCapturedAt,
  crewFastTrackSectionAtPoint,
  crewGpsDistanceMeters,
  classifyNormalPhotoDistance,
  evaluateFastTrackEligibilityR4,
  isCrewR4IntegerMeasurement,
  isCrewR4MeasurementField,
  readCrewR4Measurements,
  validateCrewPhotoSet,
  type CrewR4Incident,
  type CrewR4MeasurementField,
  type CrewR4TaskDetail,
  type M07Receipt,
  type M07ResultEntry,
  type M08ProgressResponse,
} from '../../api/crewTaskR4Api';
import {
  canCrewR4SubmitIncidentVerification, crewR4CurrentConditionError, crewR4IncidentAllowsOriginal,
  findCrewR4IncidentCandidate, isCrewR4IncidentOpen,
} from '../../api/crewR4Incidents';
import type { CrewR4StoredBundleRecord } from '../../api/crewTaskR4BundleStore';
import {
  crewR4WorkCaptureLocationError, crewR4WorkPhotoError, crewR4WorkPhotoMax, isCrewR4LegacyRepairDraft,
  type CrewR4PhotoProgress, type CrewR4PhotoTransferProgress, type CrewR4WorkDraft, type CrewR4WorkFields,
} from '../../api/crewR4WorkDraft';
import { DEFECT_TYPE_OPTIONS, defectTypeLabel } from '../../constants/defect-types';
import { displayCode, readCrewTaskCode, readPm13Code } from '../../utils/display-code';
import { CREW_SYNC } from '../../constants/routes';
import { crewTaskKindPresentation, crewTaskScopeLabel } from './crewHomeTones';
import { CrewSubmissionProgress } from './CrewSubmissionProgress';
import { CrewTaskMap } from './CrewTaskMap';
import { getFieldInspectionTaskDetailReal, isCrewResourceId, validateCrewTaskDetail } from '../../api/crewApi';
import { currentQueueIdentity, sameQueueIdentity } from '../../offline/upload-queue';
import { useAuthStore } from '../../store/auth';
import { RoleCode } from '../../types/enums';

const INCIDENT_STATUS_LABEL: Record<CrewR4Incident['state'], string> = {
  OPEN: 'Đã báo sự cố. Chờ PM yêu cầu xác minh.',
  VERIFY_REQUIRED: 'Cần chụp ảnh hiện trạng.',
  REVIEW_REQUIRED: 'Đã gửi ảnh hiện trạng. Chờ PM xem xét.',
  CONCLUDED: 'PM đã kết luận sự cố.',
  RECOVERED: 'Máy chủ đã tiếp nhận lại hồ sơ gốc.',
};

function CrewR4WorkCamera({ onClose, shooting, ...props }: React.ComponentProps<typeof ViewFinder> & {
  onClose: () => void;
  shooting: boolean;
}) {
  const [flashOn, setFlashOn] = useState(false);
  const [facing, setFacing] = useState<CameraType>('back');
  const controlsDisabled = !!props.disabled || shooting;
  const flashDisabled = controlsDisabled || facing === 'front';

  return <SafeAreaView style={styles.cameraScreen}>
    <View style={styles.cameraHeader}>
      <Button appearance="warm" variant="secondary" title="Đóng máy ảnh" disabled={controlsDisabled} onPress={onClose} />
    </View>
    <View style={styles.camera}>
      <ViewFinder
    {...props}
    facing={facing}
    onFacingChange={next => { setFlashOn(false); setFacing(next); }}
    flashMode={flashOn && facing === 'back' ? 'on' : 'off'}
    showGridGuide
    rightControl={
      <Pressable accessibilityRole="button" accessibilityLabel={flashOn ? 'Tắt đèn flash' : 'Bật đèn flash'}
        accessibilityState={{ selected: flashOn, disabled: flashDisabled }} disabled={flashDisabled}
        onPress={() => setFlashOn(value => !value)}
        style={[styles.flashButton, flashOn && styles.flashOn, flashDisabled && styles.flashDisabled]}>
        <MaterialIcons name={flashOn ? 'flash-on' : 'flash-off'} size={22} color={colors.onPrimary} />
      </Pressable>
    }
      />
    </View>
  </SafeAreaView>;
}

type ReadWorkPhoto = NonNullable<UseCrewR4TaskFlowState['readWorkPhotoPreview']>;
type ReadLocalPhoto = (rowKey: string, captureOriginId: string, isActive?: () => boolean) => ReturnType<ReadWorkPhoto>;

function CrewLocalPhotoPreview({ read, rowKey, captureOriginId, label, onClose, onRemove, thumbnail }: {
  read: ReadLocalPhoto;
  rowKey: string;
  captureOriginId: string;
  label: string;
  onClose: () => void;
  onRemove?: () => void;
  thumbnail?: string | null;
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [result, setResult] = useState<{
    read: typeof read; rowKey: string; captureOriginId: string; uri: string | null;
  } | null>(null);
  const [loadedImage, setLoadedImage] = useState<typeof result>(null);
  const shown = result && result.read === read && result.rowKey === rowKey && result.captureOriginId === captureOriginId
    ? result : null;
  useEffect(() => {
    let active = true;
    void read(rowKey, captureOriginId, () => active).then((uri) => {
      if (active) setResult({ read, rowKey, captureOriginId, uri });
    }, () => {
      if (active) setResult({ read, rowKey, captureOriginId, uri: null });
    });
    return () => { active = false; };
  }, [read, rowKey, captureOriginId]);
  const keepFrame = thumbnail !== undefined;
  const fullSizeVisible = !!shown && loadedImage === shown;
  const fullImage = shown?.uri ? (
    <Image source={{ uri: shown.uri }} accessibilityLabel={label} resizeMode="contain"
      accessible={keepFrame ? fullSizeVisible : undefined}
      style={keepFrame ? [styles.photoTileImage, !fullSizeVisible && styles.localPhotoLoading] : styles.localPhotoImage}
      fadeDuration={keepFrame ? 0 : undefined}
      onLoad={keepFrame ? () => setLoadedImage(shown) : undefined}
      onError={() => setResult((current) => current === shown ? { ...shown, uri: null } : current)} />
  ) : null;
  const loading = !shown || (keepFrame && !!shown.uri && !fullSizeVisible);
  return (
    <View style={styles.photoPanel}>
      {keepFrame ? (
        <View style={[styles.localPhotoImage, styles.localPhotoFrame]}>
          {!fullSizeVisible && thumbnail ? <Image source={{ uri: thumbnail }} resizeMode="contain" accessible={false}
            style={styles.photoTileImage} testID="crew-submitted-preview-thumbnail" /> : null}
          {fullImage}
          {loading && !thumbnail ? <ActivityIndicator color={colors.secondary} accessibilityLabel="Đang đọc ảnh trên máy" /> : null}
          {shown && !shown.uri && !thumbnail ? <MaterialIcons name="broken-image" size={22} color={colors.secondary} accessible={false} /> : null}
        </View>
      ) : loading ? <ActivityIndicator color={colors.secondary} accessibilityLabel="Đang đọc ảnh trên máy" /> : fullImage}
      {shown && !shown.uri ? <Text accessibilityRole="alert" style={[typography.caption, styles.errorText]}>
        {thumbnail ? 'Chưa mở được ảnh gốc trên máy.' : 'Chưa đọc được ảnh đã lưu trên máy.'}
      </Text> : null}
      <Button appearance="warm" variant="text" title="Đóng ảnh" onPress={onClose} />
      {onRemove ? confirmRemove ? (
        <>
          <Text style={[typography.bodyMd, styles.title]}>Bỏ {label.toLowerCase()} khỏi hồ sơ này?</Text>
          <Button appearance="warm" variant="secondary" title="Xác nhận bỏ ảnh" onPress={onRemove} />
          <Button appearance="warm" variant="text" title="Giữ ảnh" onPress={() => setConfirmRemove(false)} />
        </>
      ) : <Button appearance="warm" variant="text" title="Bỏ ảnh này" onPress={() => setConfirmRemove(true)} /> : null}
    </View>
  );
}

// The decoder receives one verified JPEG at a time. The page has no network or storage access,
// and only a small, metadata-free JPEG crosses back to React for the mounted row.
const THUMBNAIL_DOCUMENT = { html: `<!doctype html><meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; img-src blob:">` };
const JPEG_DATA_PREFIX = 'data:image/jpeg;base64,';
const THUMBNAIL_MAX_LENGTH = 180_000;

function thumbnailScript(request: number, base64: string): string {
  return `(() => {
    let url;
    const image = new Image();
    const canvas = document.createElement('canvas');
    function finish(uri) {
      image.onload = image.onerror = null;
      if (url) URL.revokeObjectURL(url);
      image.removeAttribute('src');
      canvas.width = canvas.height = 0;
      window.ReactNativeWebView.postMessage(JSON.stringify({ request: ${request}, uri }));
    }
    try {
      url = URL.createObjectURL(new Blob([Uint8Array.from(atob(${JSON.stringify(base64)}), c => c.charCodeAt(0))], { type: 'image/jpeg' }));
      image.onerror = () => finish(null);
      image.onload = () => {
        let uri = null;
        try {
          const width = image.naturalWidth, height = image.naturalHeight;
          const scale = Math.min(1, 320 / Math.max(width, height));
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          uri = canvas.toDataURL('image/jpeg', 0.78);
        } catch {}
        finish(uri);
      };
      image.src = url;
    } catch { finish(null); }
  })(); true;`;
}

type ThumbnailRequest = {
  request: number; captureId: string; read: ReadWorkPhoto; scope: string;
  decoder: WebView<{}>; reading?: ReturnType<ReadWorkPhoto>; skipDecode?: boolean;
};
type ThumbnailImages = Readonly<Record<string, string | null>>;
const NO_THUMBNAILS: ThumbnailImages = {};

function useCrewWorkThumbnails(scope: string | null, rowKey: string, captureIds: readonly string[],
  paused: boolean, read?: ReadWorkPhoto) {
  const view = useRef<WebView<{}>>(null);
  const requestNumber = useRef(0);
  const pending = useRef<ThumbnailRequest | null>(null);
  const [ready, setReady] = useState<{ scope: string; view: WebView<{}> | null } | null>(null);
  const [failedScope, setFailedScope] = useState<string | null>(null);
  const [handoffRevision, setHandoffRevision] = useState(0);
  const [result, setResult] = useState<{ scope: string; read: ReadWorkPhoto; images: ThumbnailImages } | null>(null);
  const images = scope && result?.scope === scope && result.read === read ? result.images : NO_THUMBNAILS;
  const next = captureIds.find(id => !Object.hasOwn(images, id));
  useEffect(() => () => { pending.current = null; }, [scope]);
  useEffect(() => {
    setResult(current => {
      if (!current || current.scope !== scope || current.read !== read) return null;
      const entries = Object.entries(current.images);
      const kept = entries.filter(([id]) => captureIds.includes(id));
      return kept.length === entries.length ? current : { ...current, images: Object.fromEntries(kept) };
    });
  }, [scope, read, captureIds]);

  useEffect(() => {
    const decoder = ready?.view;
    if (paused || !scope || !next || !read || ready?.scope !== scope || !decoder || decoder !== view.current || pending.current) return;
    const job: ThumbnailRequest = { request: ++requestNumber.current, captureId: next, read, scope, decoder };
    const releaseHandoff = () => {
      pending.current = null;
      setHandoffRevision(revision => revision + 1);
    };
    const fail = () => {
      if (pending.current !== job) return;
      if (job.skipDecode) { releaseHandoff(); return; }
      pending.current = null;
      setResult(current => ({ scope, read, images: {
        ...(current?.scope === scope && current.read === read ? current.images : NO_THUMBNAILS), [next]: null,
      } }));
    };
    pending.current = job;
    job.reading = read(rowKey, next);
    void job.reading.then(uri => {
      job.reading = undefined;
      if (pending.current !== job || view.current !== decoder) return;
      if (job.skipDecode) { releaseHandoff(); return; }
      if (!uri?.startsWith(JPEG_DATA_PREFIX)) { fail(); return; }
      try { decoder.injectJavaScript(thumbnailScript(job.request, uri.slice(JPEG_DATA_PREFIX.length))); }
      catch { fail(); }
    }, fail);
  }, [scope, rowKey, ready, read, next, result, paused, handoffRevision]);

  const readPreview = useCallback<ReadLocalPhoto>(async (row, id, isActive) => {
    if (!read) throw Error('crew_signed_photo_required');
    const job = pending.current;
    const reading = job?.reading;
    if (job && reading && job.scope === scope && job.read === read && row === rowKey) {
      job.skipDecode = true;
      if (job.captureId === id) return reading;
      // Let the single active vault read settle before starting a different full-size read.
      await reading.catch(() => undefined);
      if (isActive?.() === false || view.current !== job.decoder) throw Error('crew_r4_session_changed');
    }
    return read(row, id);
  }, [read, rowKey, scope]);

  const failure = () => {
    pending.current = null;
    setFailedScope(scope);
  };
  const decoder = Platform.OS !== 'web' && scope && read && (next || pending.current) && failedScope !== scope ? (
    <View style={styles.thumbnailDecoder} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView<{}> key={scope} ref={view} source={THUMBNAIL_DOCUMENT} testID="crew-thumbnail-decoder"
        originWhitelist={['*']} onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
        cacheEnabled={false} domStorageEnabled={false} allowFileAccess={false} mixedContentMode="never"
        setSupportMultipleWindows={false} onError={failure} onRenderProcessGone={failure} onContentProcessDidTerminate={failure}
        onLoad={() => setReady({ scope, view: view.current })}
        onMessage={({ nativeEvent: { data } }) => {
          const job = pending.current;
          if (!job || ready?.scope !== scope || ready.view !== view.current) return;
          if (data.length > THUMBNAIL_MAX_LENGTH + 100) { failure(); return; }
          try {
            const message = JSON.parse(data);
            if (message?.request !== job.request) return;
            const uri = typeof message.uri === 'string' && message.uri.length <= THUMBNAIL_MAX_LENGTH &&
              /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(message.uri) ? message.uri : null;
            pending.current = null;
            setResult(current => ({
              scope, read, images: {
                ...(current?.scope === scope && current.read === read ? current.images : NO_THUMBNAILS),
                ...(job.read === read && captureIds.includes(job.captureId) ? { [job.captureId]: uri } : {}),
              },
            }));
          } catch { failure(); }
        }} />
    </View>
  ) : null;
  return { images, decoder, readPreview };
}

const WORK_PHOTO_GAP = spacing.sm;

type ManualPhotoUpload = { phase: 'running'; progress?: CrewR4PhotoProgress }
  | { phase: 'verified' }
  | { phase: 'retry'; message: string; verifying: boolean };

function CrewWorkPhotoGrid({ photos, images, phaseLabel, gridWidth = 0, onPreview, disabled, photoProgress,
  onUpload, uploadDisabled, manualUploads }: {
  photos: readonly { captureOriginId: string }[];
  images: ThumbnailImages;
  phaseLabel: string;
  gridWidth?: number;
  onPreview?: (id: string, label: string) => void;
  disabled: boolean;
  photoProgress?: CrewR4PhotoTransferProgress['photoProgress'];
  onUpload?: (id: string) => void;
  uploadDisabled?: boolean;
  manualUploads?: Readonly<Record<string, ManualPhotoUpload>>;
}) {
  if (!photos.length) return null;
  // Give the touchable and its image the same measured bounds, including on wrapped rows.
  const width = Math.max(48, Math.floor((gridWidth - 2 * WORK_PHOTO_GAP) / 3));
  const measuredTile = gridWidth > 0 ? { width, height: Math.max(48, Math.round(width / 1.38)) } : undefined;
  return (
    <View style={styles.photoGrid} testID="crew-work-photo-grid">
      {photos.map(({ captureOriginId }, index) => {
        const label = `Ảnh ${phaseLabel} ${index + 1}`;
        const uri = images[captureOriginId];
        const manual = manualUploads?.[captureOriginId];
        const progress = photoProgress?.[captureOriginId] ?? (manual?.phase === 'running'
          ? manual.progress ?? { phase: 'transferring' as const } : undefined);
        const percent = progress?.phase === 'transferring' ? progress.percent : undefined;
        const verifying = progress?.phase === 'verifying';
        const progressText = verifying ? 'Chờ xác nhận' : percent === undefined ? 'Đang tải ảnh' : `Đang tải ảnh, ${percent}%`;
        const accessibilityValue = progress ? { text: progressText } : undefined;
        const tile = <>
          <MaterialIcons name="image" size={22} color={colors.secondary} accessible={false} />
          {uri ? <Image source={{ uri }} resizeMode="cover" resizeMethod="resize" resizeMultiplier={1}
            accessible={false} style={styles.photoTileImage} testID="crew-work-thumbnail" /> : null}
          {progress ? (
            <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.photoProgressOverlay}>
              <View style={styles.photoProgressBadge}>
                <ActivityIndicator size="small" color={colors.onPrimary} />
                {verifying || percent !== undefined ? (
                  <Text style={styles.photoProgressText}>{verifying ? 'Chờ xác nhận' : `${percent}%`}</Text>
                ) : null}
              </View>
            </View>
          ) : null}
          <View style={styles.photoTileBadge}><Text style={[typography.caption, styles.title]}>{index + 1}</Text></View>
        </>;
        const tileSize = onUpload ? styles.photoTileInColumn : measuredTile;
        const tileBounds = onUpload && measuredTile ? { height: measuredTile.height } : undefined;
        const preview = onPreview ? (
          <Pressable key={captureOriginId} accessibilityRole="button" accessibilityLabel={`Xem ${label.toLowerCase()}`}
            accessibilityState={{ disabled, busy: !!progress }} accessibilityValue={accessibilityValue} disabled={disabled}
            style={({ pressed }) => [styles.photoTile, tileSize, tileBounds, pressed && styles.pressed]}
            onPress={() => onPreview(captureOriginId, label)}>
            {tile}
          </Pressable>
        ) : <View key={captureOriginId} accessible accessibilityLabel={label}
          accessibilityState={{ busy: !!progress }} accessibilityValue={accessibilityValue}
          style={[styles.photoTile, tileSize, tileBounds]}>{tile}</View>;
        if (!onUpload) return preview;

        const retry = manual?.phase === 'retry';
        const blocked = uploadDisabled || manual?.phase === 'running';
        const title = retry ? (manual.verifying ? 'Kiểm tra lại' : 'Thử tải lại') : progress ? 'Đang tải' : 'Tải ảnh';
        const actionLabel = retry ? `${title} ${label.toLowerCase()}` : `Tải ${label.toLowerCase()}`;
        return (
          <View key={captureOriginId} style={[styles.photoTileColumn, measuredTile && { width: measuredTile.width }]}>
            {preview}
            {manual?.phase === 'verified' ? (
              <Text accessibilityLabel={`${label} đã tải`} style={[styles.photoUploadControl, styles.photoUploadText]}>
                Đã tải
              </Text>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel={actionLabel}
                accessibilityHint={retry ? manual.message : undefined} disabled={blocked}
                accessibilityState={{ disabled: blocked, busy: !!progress }}
                style={({ pressed }) => [styles.photoUploadControl, pressed && styles.pressed]}
                onPress={() => onUpload(captureOriginId)}>
                <Text style={[styles.photoUploadText, blocked && styles.muted]}>{title}</Text>
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
}

const SUBMITTED_PHOTO_PHASES = [
  { phase: 'before', label: 'lúc ghi nhận' },
  { phase: 'condition', label: 'điều kiện' },
  { phase: 'after', label: 'sau sửa' },
] as const;

function CrewSubmittedPhotos({ scope, load, read }: {
  scope: string;
  load: NonNullable<UseCrewR4TaskFlowState['readSubmittedPhotos']>;
  read: NonNullable<UseCrewR4TaskFlowState['readSubmittedPhotoPreview']>;
}) {
  type SubmittedPhoto = Awaited<ReturnType<typeof load>>[number];
  const [result, setResult] = useState<{ load: typeof load; photos: SubmittedPhoto[] | null } | null>(null);
  const [selected, setSelected] = useState<{ key: string; label: string } | null>(null);
  const [gridWidth, setGridWidth] = useState(0);
  const [previewReadBusy, setPreviewReadBusy] = useState(false);
  const activePreviewRead = useRef<{
    key: string; read: ReadLocalPhoto; reader: { isActive?: () => boolean }; promise: ReturnType<ReadLocalPhoto>;
  } | null>(null);
  const shown = result?.load === load ? result : null;
  useEffect(() => () => { activePreviewRead.current = null; }, []);
  useEffect(() => {
    let active = true;
    setSelected(null);
    void load().then((photos) => { if (active) setResult({ load, photos }); },
      () => { if (active) setResult({ load, photos: null }); });
    return () => { active = false; };
  }, [load]);

  const { rounds, photosByKey, photoKeys } = useMemo(() => {
    const byRound = new Map<number, SubmittedPhoto[]>();
    for (const photo of shown?.photos ?? []) {
      const photos = byRound.get(photo.round);
      if (photos) photos.push(photo);
      else byRound.set(photo.round, [photo]);
    }
    const photosByKey = new Map<string, SubmittedPhoto>();
    const rounds = [...byRound].sort(([a], [b]) => a - b).map(([round, photos]) => ({
      round,
      groups: SUBMITTED_PHOTO_PHASES.flatMap(({ phase, label }) => {
        const keys = photos.filter(photo => photo.phase === phase).map(photo => {
          const key = JSON.stringify([photo.id, photo.captureOriginId]);
          photosByKey.set(key, photo);
          return key;
        });
        return keys.length ? [{ phase, label, keys }] : [];
      }),
    }));
    return { rounds, photosByKey, photoKeys: [...photosByKey.keys()] };
  }, [shown]);
  const readPhoto = useCallback<ReadWorkPhoto>(async (_, key) => {
    const photo = photosByKey.get(key);
    if (!photo) throw Error('crew_signed_photo_required');
    return read(photo.id, photo.captureOriginId);
  }, [photosByKey, read]);
  const { images, decoder, readPreview } = useCrewWorkThumbnails(gridWidth > 0 ? scope : null, scope,
    photoKeys, !!selected || previewReadBusy, readPhoto);
  const readSelectedPhoto = useCallback<ReadLocalPhoto>(async (row, key, isActive) => {
    while (isActive?.() !== false) {
      const running = activePreviewRead.current;
      if (running) {
        if (running.key === key && running.read === readPreview) {
          running.reader.isActive = isActive;
          return running.promise;
        }
        // A verified vault read already started. Only the selection still on screen can follow it.
        await running.promise.catch(() => undefined);
        continue;
      }
      const reader = { isActive };
      const promise = readPreview(row, key, () => reader.isActive?.() !== false);
      const request = { key, read: readPreview, reader, promise };
      activePreviewRead.current = request;
      setPreviewReadBusy(true);
      try {
        return await promise;
      } finally {
        if (activePreviewRead.current === request) {
          activePreviewRead.current = null;
          setPreviewReadBusy(false);
        }
      }
    }
    throw Error('crew_r4_session_changed');
  }, [readPreview]);

  if (!shown) return <ActivityIndicator color={colors.secondary} accessibilityLabel="Đang đọc ảnh hồ sơ" />;
  if (!shown.photos) return <Text accessibilityRole="alert" style={[typography.caption, styles.errorText]}>Chưa đọc được ảnh hồ sơ trên máy.</Text>;
  if (!photoKeys.length) return <Text style={[typography.caption, styles.muted]}>Thiết bị này chưa có ảnh hồ sơ đã đối soát.</Text>;
  const columns = Math.min(3, Math.max(1, Math.floor((gridWidth + WORK_PHOTO_GAP) / (48 + WORK_PHOTO_GAP))));
  const tileWidth = Math.floor((gridWidth - (columns - 1) * WORK_PHOTO_GAP) / columns);
  const tileSize = gridWidth > 0 ? { width: tileWidth, height: tileWidth } : { height: undefined, aspectRatio: 1 };
  return (
    <View style={styles.subPanel}>
      <View style={styles.workPhotoSection} testID="crew-submitted-photo-gallery"
        onLayout={({ nativeEvent }) => setGridWidth(nativeEvent.layout.width)}>
        <Text accessibilityRole="header" style={[typography.titleMd, styles.title]}>Ảnh hồ sơ</Text>
        {rounds.map(({ round, groups }) => (
          <View key={round} style={styles.submittedPhotoRound}>
            <Text accessibilityRole="header" style={[typography.labelLg, styles.title]}>Vòng {round}</Text>
            {groups.map(({ phase, label, keys }) => (
              <View key={phase} style={styles.submittedPhotoGroup}>
                <Text accessibilityRole="header" style={[typography.caption, styles.muted]}>Ảnh {label}</Text>
                <View style={styles.photoGrid}>
                  {keys.map((key, index) => {
                    const name = `Ảnh ${label} ${index + 1}, vòng ${round}`;
                    const uri = images[key];
                    return (
                      <Pressable key={key} accessibilityRole="button" accessibilityLabel={`Xem ${name.toLowerCase()}`}
                        accessibilityHint={uri === null ? 'Chưa hiển thị được ảnh thu nhỏ' : undefined}
                        style={({ pressed }) => [styles.photoTile, tileSize, pressed && styles.pressed]}
                        onPress={() => setSelected({ key, label: name })}>
                        {uri ? <Image source={{ uri }} resizeMode="cover" accessible={false}
                          style={styles.photoTileImage} testID="crew-submitted-thumbnail" />
                          : <MaterialIcons name={uri === null ? 'broken-image' : 'image'} size={22} color={colors.secondary} accessible={false} />}
                        <View style={styles.photoTileBadge}><Text style={[typography.caption, styles.title]}>{index + 1}</Text></View>
                      </Pressable>
                    );
                  })}
                </View>
                {selected && keys.includes(selected.key) ? <CrewLocalPhotoPreview key={selected.key} read={readSelectedPhoto}
                  rowKey={scope} captureOriginId={selected.key} label={selected.label} thumbnail={images[selected.key] ?? null}
                  onClose={() => setSelected(null)} /> : null}
              </View>
            ))}
          </View>
        ))}
      </View>
      {decoder}
    </View>
  );
}

function CrewInFlightBytes({ bytes }: { bytes?: number }) {
  if (!bytes) return null;
  const unit = bytes >= 1_000_000 ? 'MB' : bytes >= 1000 ? 'KB' : 'B';
  const scale = unit === 'MB' ? 1_000_000 : unit === 'KB' ? 1000 : 1;
  const size = (bytes / scale).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  return <Text style={[typography.caption, styles.muted]}>{size} {unit} đang truyền, chờ xác nhận</Text>;
}

function formatDateTimeVn(value?: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa có hạn';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(value));
  } catch {
    return 'Chưa có hạn';
  }
}

function r4StateLabel(state: string, fallback = 'Đang cập nhật'): string {
  const map: Record<string, string> = {
    OFFERED: 'Chờ nhận nhiệm vụ',
    NEWASSIGNED: 'Chờ nhận nhiệm vụ',
    AWAITING_REPLACEMENT: 'Chờ phân công thay thế',
    ACCEPTED: 'Đã nhận nhiệm vụ',
    INPROGRESS: 'Đang thực hiện',
    IN_PROGRESS: 'Đang thực hiện',
    SUPPLEMENTREQUIRED: 'Cần sửa lại',
    QUEUED: 'Chờ đồng bộ',
    SUBMITTED: 'Chờ duyệt kết quả',
    COMPLETED: 'Hoàn thành nhiệm vụ',
    DECLINED: 'Đã từ chối',
    REJECTED: 'Đã từ chối',
    CANCELLED: 'Đã hủy',
  };
  return map[state.toUpperCase()] ?? fallback;
}

function r4KindLabel(kind: string): string {
  const map: Record<string, string> = {
    SURVEY: 'Khảo sát tuyến',
    MEASURE: 'Đo kiểm hiện trường',
    FIELD: 'Xác minh hiện trường',
    NORMAL: 'Sửa chữa theo kế hoạch',
  };
  return map[kind.toUpperCase()] ?? 'Nhiệm vụ hiện trường';
}

function r4KindIcon(kind: string): keyof typeof MaterialIcons.glyphMap {
  switch (kind.toUpperCase()) {
    case 'SURVEY':
      return 'explore';
    case 'MEASURE':
      return 'straighten';
    case 'FIELD':
      return 'fact-check';
    case 'NORMAL':
      return 'construction';
    default:
      return 'assignment';
  }
}

export type CrewR4ActionDescriptor =
  | { kind: 'accept'; label: 'Nhận nhiệm vụ'; allowDecline: boolean }
  | { kind: 'prepare_offline'; label: 'Chuẩn bị ngoại tuyến' }
  | {
      kind: 'work';
      label:
        | 'Xem yêu cầu sửa lại'
        | 'Mở chuyến khảo sát'
        | 'Xem gói sửa chữa'
        | 'Xác minh điểm'
        | 'Đo tại hiện trường';
    }
  | { kind: 'sync_queue'; label: 'Xem hàng đợi'; route: string }
  | { kind: 'timeline'; label: 'Xem nhật ký' }
  | { kind: 'none'; label: null };

/**
 * Pure state-to-CTA resolver matching RoadGuard-Crew-Preview-390.html lines 2913–2924.
 * Exactly ONE primary action per task state.
 */
export function resolveCrewR4PrimaryAction(
  detail: Pick<CrewR4TaskDetail, 'state' | 'kind' | 'actions'> & Partial<Pick<CrewR4TaskDetail, 'assignmentId' | 'transferCount'>>,
  bundleRecord: Pick<CrewR4StoredBundleRecord, 'offlineReady'> & Partial<Pick<CrewR4StoredBundleRecord, 'assignmentId' | 'round'>> | null,
  progress: Pick<M08ProgressResponse, 'reworkDefectIds'> & Partial<Pick<M08ProgressResponse, 'round'>> | null = null,
): CrewR4ActionDescriptor {
  const upperState = detail.state.toUpperCase();
  const upperKind = detail.kind.toUpperCase();
  const actions = detail.actions ?? [];

  if (upperState === 'OFFERED' && actions.includes('ACCEPT')) {
    return {
      kind: 'accept',
      label: 'Nhận nhiệm vụ',
      allowDecline: (detail.transferCount ?? 0) === 0 && actions.includes('DECLINE'),
    };
  }

  const editable = ['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUPPLEMENTREQUIRED'].includes(upperState);
  if (editable && (actions.includes('DOWNLOAD') || actions.includes('WORK'))) {
    if (!bundleRecord?.offlineReady ||
      (bundleRecord.assignmentId != null && detail.assignmentId !== bundleRecord.assignmentId) ||
      (progress?.round != null && progress.round !== bundleRecord.round)) {
      return { kind: 'prepare_offline', label: 'Chuẩn bị ngoại tuyến' };
    }
    if (!actions.includes('WORK')) return { kind: 'timeline', label: 'Xem nhật ký' };
    if (upperState === 'SUPPLEMENTREQUIRED' || (progress?.reworkDefectIds?.length ?? 0) > 0) {
      return { kind: 'work', label: 'Xem yêu cầu sửa lại' };
    }
    if (upperKind === 'SURVEY') {
      return { kind: 'work', label: 'Mở chuyến khảo sát' };
    }
    if (upperKind === 'NORMAL') {
      return { kind: 'work', label: 'Xem gói sửa chữa' };
    }
    if (upperKind === 'FIELD') {
      return { kind: 'work', label: 'Xác minh điểm' };
    }
    return { kind: 'work', label: 'Đo tại hiện trường' };
  }

  if (upperState === 'QUEUED') {
    return { kind: 'sync_queue', label: 'Xem hàng đợi', route: CREW_SYNC };
  }

  if (upperState === 'DECLINED' || upperState === 'REJECTED') {
    return { kind: 'none', label: null };
  }

  return { kind: 'timeline', label: 'Xem nhật ký' };
}

function buildTimelineSteps(
  detail: CrewR4TaskDetail,
  bundleRecord: CrewR4StoredBundleRecord | null,
  progress: M08ProgressResponse | null,
) {
  const steps: Array<{ label: string; at?: string | null }> = [{ label: 'PM giao nhiệm vụ', at: detail.assignedAt }];
  const upper = detail.state.toUpperCase();
  if (['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUPPLEMENTREQUIRED', 'SUBMITTED', 'COMPLETED'].includes(upper)) {
    steps.push({ label: 'Crew đã nhận việc' });
  }
  if (bundleRecord?.offlineReady) steps.push({ label: 'Đã lưu gói ngoại tuyến trên máy', at: bundleRecord.downloadedAt });
  if (progress?.timing?.finishedAt) steps.push({ label: 'Hoàn tất tại hiện trường', at: progress.timing.finishedAt });
  if (progress?.submitted) steps.push({ label: 'Máy chủ đã nhận hồ sơ hoàn tất', at: progress.timing?.receivedAt });
  if (upper === 'SUPPLEMENTREQUIRED') {
    steps.push({ label: 'PM yêu cầu sửa lại' });
  }
  if (['DECLINED', 'REJECTED', 'CANCELLED', 'COMPLETED'].includes(upper) || (upper === 'SUBMITTED' && !progress?.submitted)) {
    steps.push({ label: r4StateLabel(detail.state) });
  }
  if (progress?.routeReleased) steps.push({ label: 'Máy chủ xác nhận đã mở tuyến' });
  return steps;
}

export interface CrewR4TaskWorkflowPanelProps {
  projectId: string;
  taskId: string;
  presentation?: 'screen' | 'sheet';
  reduceMotion?: boolean;
  recoveryScope?: string;
  onClose?: () => void;
  flowOverride?: UseCrewR4TaskFlowState;
}

const REJECTION_REASON_LABELS: Readonly<Record<string, string | undefined>> = {
  assignment_revoked: 'Phân công hiện tại đã bị thu hồi.',
  file_not_ready: 'Tệp chưa được xác minh.',
  gps_invalid: 'GPS của ảnh không hợp lệ.',
  idempotency_conflict: 'Mã hồ sơ đã được dùng với nội dung khác.',
  normal_photo_outside: 'Ảnh sau sửa cách điểm giao trên 120 m.',
  photo_set_incomplete: 'Bộ ảnh thiếu hoặc không hợp lệ.',
  photo_set_locked: 'Máy chủ đã khóa bộ ảnh của hồ sơ này.',
  policy_mismatch: 'Phiên bản chính sách không khớp nhiệm vụ.',
  source_mismatch: 'Ảnh không khớp nguồn của nhiệm vụ.',
  validation_error: 'Thông tin hồ sơ không đáp ứng yêu cầu.',
};

const EMPTY_WORK_FIELDS: CrewR4WorkFields = {
  defectCode: 'POTHOLE', lengthMm: '', widthMm: '', depthMm: '', maxOpeningMm: '', lengthM: '',
  fieldOutcome: null, fastTrackEnabled: false, checklist: {}, note: '', showDiscoveryMeasurements: false,
};

const MEASUREMENT_LABELS = {
  lengthMm: 'Chiều dài (mm)',
  widthMm: 'Chiều rộng (mm)',
  depthMm: 'Chiều sâu (mm)',
  lengthM: 'Chiều dài vết nứt (m)',
  maxOpeningMm: 'Bề rộng khe nứt tối đa (mm)',
  areaM2: 'Diện tích (m²)',
} satisfies Record<CrewR4MeasurementField, string>;

const MEASUREMENT_ERRORS = {
  required: 'Bắt buộc nhập.',
  integer: 'Nhập số nguyên dương theo đơn vị mm.',
  decimal: 'Nhập số lớn hơn 0, tối đa 28 chữ số.',
  less_than_width: 'Chiều dài phải lớn hơn hoặc bằng chiều rộng.',
};

const FAST_TRACK_CHECK_LABELS: Readonly<Partial<Record<string, string>>> = {
  SAFE: 'Đủ điều kiện an toàn để sửa nhanh',
  LOCALIZED: 'Hư hỏng cục bộ',
  BASE_SOUND: 'Đã xác minh nền đường phù hợp',
  NO_JOINT_DAMAGE: 'Không ảnh hưởng khe nối',
  METHOD_READY: 'Có phương án sửa được phép',
  SINGLE: 'Vết nứt đơn',
  NO_SPALL: 'Không bong vỡ mép vết nứt',
  NO_STEP: 'Không chênh cao hai bên vết nứt',
  STABLE: 'Vết nứt ổn định',
  TREATMENT_NEEDED: 'Vết nứt cần được xử lý',
};

function receiptMeasurementReason(receipt: M07Receipt | undefined): string | null {
  if (receipt?.code !== 'validation_error' || !Array.isArray(receipt.issues)) return null;
  const missing: string[] = [];
  const invalid: string[] = [];
  for (const { section, field, reason } of receipt.issues) {
    if (section !== 'measurements' || !isCrewR4MeasurementField(field)) continue;
    (reason === 'required' ? missing : invalid).push(MEASUREMENT_LABELS[field]);
  }
  const messages = [];
  if (missing.length) messages.push(`Thiếu số đo: ${missing.join(', ')}.`);
  if (invalid.length) messages.push(`Số đo chưa hợp lệ: ${invalid.join(', ')}.`);
  return messages.join(' ') || null;
}

export function CrewR4TaskWorkflowPanel({
  projectId,
  taskId,
  presentation = 'screen',
  reduceMotion,
  recoveryScope,
  onClose,
  flowOverride,
}: CrewR4TaskWorkflowPanelProps) {
  const router = useRouter();
  const hookFlow = useCrewR4TaskFlow(flowOverride ? '' : projectId, flowOverride ? '' : taskId);
  const source = flowOverride ?? hookFlow;
  const cachedTask = source.bundleRecord?.bundle.task;
  const currentTask = source.detail;
  const staleBundle = source.bundleRecord?.offlineReady && currentTask && (
    !cachedTask || cachedTask.crewId !== currentTask.crewId ||
    cachedTask.projectId !== currentTask.projectId || cachedTask.taskId !== currentTask.taskId ||
    cachedTask.assignmentId !== currentTask.assignmentId ||
    source.bundleRecord.assignmentId !== currentTask.assignmentId || cachedTask.version !== currentTask.version ||
    cachedTask.revisionId !== currentTask.revisionId ||
    (currentTask.round != null && source.bundleRecord.round !== currentTask.round)
  );
  const flow = staleBundle ? { ...source, bundleRecord: null } : source;
  const [linkOnline, setLinkOnline] = useState(() => detectCrewR4Online());
  const online = linkOnline && (flow.access === undefined || flow.access === 'server');
  useEffect(() => {
    const update = () => setLinkOnline(detectCrewR4Online());
    globalThis.addEventListener?.('online', update);
    globalThis.addEventListener?.('offline', update);
    return () => {
      globalThis.removeEventListener?.('online', update);
      globalThis.removeEventListener?.('offline', update);
    };
  }, []);
  const [downloadProgress, setDownloadProgress] = useState<{ done: number; total: number } | null>(null);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [submittedPhotosScope, setSubmittedPhotosScope] = useState<string | null>(null);
  const [openReferenceScope, setOpenReferenceScope] = useState<string | null>(null);
  const [referenceGridWidth, setReferenceGridWidth] = useState(0);
  const [referencePreview, setReferencePreview] = useState<{ scope: string; fileId: string; failed?: boolean } | null>(null);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [cameraPhase, setCameraPhase] = useState<'before' | 'after' | null>(null);
  const [cameraShooting, setCameraShooting] = useState(false);
  const [conditionSelection, setConditionSelection] = useState<string | null>(null);
  const [conditionCamera, setConditionCamera] = useState<string | null>(null);
  const [conditionDraft, setConditionDraft] = useState<{
    scope: string; captureIds: string[]; locked: boolean;
  } | null>(null);
  const [conditionError, setConditionError] = useState<{ scope: string; message: string } | null>(null);
  const [conditionBusy, setConditionBusy] = useState(false);
  const [conditionShooting, setConditionShooting] = useState(false);
  const [conditionTransfer, setConditionTransfer] = useState<{
    scope: string; progress: CrewR4PhotoTransferProgress;
  } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoLock = useRef(false);
  const [selectedRow, setSelectedRow] = useState<string | null>(null);
  const fieldReturnPoint = useRef<{ scope: string; key: string } | null>(null);
  const [surveyRow, setSurveyRow] = useState(0);
  const [discoveryRow, setDiscoveryRow] = useState(0);
  const [loadedDraft, setLoadedDraft] = useState<{ scope: string; value: CrewR4WorkDraft | null } | null>(null);
  const [loadedFields, setLoadedFields] = useState<{ scope: string; value: CrewR4WorkFields } | null>(null);
  const [touchedMeasurements, setTouchedMeasurements] = useState<{
    scope: string;
    fields: Partial<Record<CrewR4MeasurementField, boolean>>;
  } | null>(null);
  const [fastTrackDisclosure, setFastTrackDisclosure] = useState<{ scope: string; expanded: boolean } | null>(null);
  const fieldsRef = useRef(loadedFields);
  const fieldWrites = useRef<Promise<boolean> | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [draftReadFailure, setDraftReadFailure] = useState<string | null>(null);
  const [draftReadRevision, setDraftReadRevision] = useState(0);
  const [photoPreview, setPhotoPreview] = useState<{ scope: string; captureOriginId: string; label?: string } | null>(null);
  const [workPhotoGridWidth, setWorkPhotoGridWidth] = useState(0);
  const [manualPhotoUploads, setManualPhotoUploads] = useState<Record<string, ManualPhotoUpload>>({});
  const manualPhotoLocks = useRef(new Set<string>());
  const [submissionProgress, setSubmissionProgress] = useState<{ scope: string; progress: CrewR4SubmissionProgress | null } | null>(null);
  const [workAction, setWorkAction] = useState<'submit' | 'finish' | null>(null);
  const openedRecovery = useRef(false);
  const [recoveryNotice, setRecoveryNotice] = useState(false);

  const detail = flow.detail;
  const storedTaskCode = detail ? readCrewTaskCode(detail.taskCode) : undefined;
  const codeLabel = detail
    ? (storedTaskCode ? displayCode(storedTaskCode, { prefix: 'FIELD' }) : crewTaskKindPresentation({ rawMode: detail.kind, title: '' }).label)
    : 'Chi tiết nhiệm vụ';
  const submittedScope = JSON.stringify([flow.workSessionScope, projectId, taskId, detail?.assignmentId,
    detail?.revisionId, detail?.round, detail?.state, detail?.version]);
  const primaryAction = detail
    ? resolveCrewR4PrimaryAction(detail, flow.bundleRecord, flow.progress)
    : null;
  const upperState = (detail?.state ?? '').toUpperCase();
  const upperKind = (detail?.kind ?? '').toUpperCase();
  const taskScopeLabel = detail && (upperState !== 'COMPLETED' || upperKind === 'NORMAL')
    ? crewTaskScopeLabel(detail) : null;
  const editable = ['ACCEPTED', 'IN_PROGRESS', 'INPROGRESS', 'SUPPLEMENTREQUIRED'].includes(upperState);
  const submittedPhotosAvailable = ['SUBMITTED', 'COMPLETED', 'SUPPLEMENTREQUIRED'].includes(upperState);
  const bundleTask = flow.bundleRecord?.bundle.task;
  const offlineReady = flow.bundleRecord?.offlineReady && primaryAction?.kind !== 'prepare_offline' &&
    detail && bundleTask && bundleTask.projectId === projectId && bundleTask.taskId === taskId &&
    bundleTask.crewId === detail.crewId && bundleTask.assignmentId === detail.assignmentId &&
    bundleTask.version === detail.version && bundleTask.revisionId === detail.revisionId &&
    (detail.round == null || flow.bundleRecord.round === detail.round);
  const dueMs = detail?.endsAt ? Date.parse(detail.endsAt) : NaN;
  const isOverdue = Number.isFinite(dueMs) && dueMs < Date.now() &&
    !['SUBMITTED', 'COMPLETED', 'DECLINED', 'REJECTED', 'CANCELLED'].includes(upperState);
  const refCount = flow.bundleRecord?.bundle.evidenceRefs.length ?? 0;
  const showReferenceButton =
    editable &&
    offlineReady &&
    ['MEASURE', 'FIELD'].includes(upperKind) &&
    refCount > 0;
  const referenceScope = JSON.stringify([submittedScope, detail?.crewId, detail?.revisionId, flow.bundleRecord?.bundle.snapshotId, flow.bundleRecord?.round]);
  const referenceOpen = openReferenceScope === referenceScope;
  useEffect(() => {
    setOpenReferenceScope(null);
    setReferencePreview(null);
  }, [referenceScope, showReferenceButton]);
  const fieldWorkspace = upperKind === 'FIELD' && primaryAction?.kind === 'work' && workspaceOpen;
  const sectionCount = flow.bundleRecord?.bundle.route.sections.length ?? 0;

  const bundle = flow.bundleRecord?.bundle;
  const progress = flow.progress?.taskId === taskId && flow.progress.assignmentId === detail?.assignmentId &&
    flow.progress.round === flow.bundleRecord?.round
    ? flow.progress : null;
  const readback = detail && flow.progress?.taskId === taskId && flow.progress.assignmentId === detail.assignmentId &&
    (detail.round == null || detail.round === flow.progress.round) ? flow.progress : null;
  const incidents = readback?.incidents ?? [];
  const incidentsOpen = incidents.some(isCrewR4IncidentOpen);
  const conditionScopeFor = (incident: CrewR4Incident) =>
    JSON.stringify([flow.workSessionScope, projectId, taskId, detail?.assignmentId, bundle?.round, bundle?.snapshotId,
      incident.incidentId, incident.verificationAttemptId]);
  const canOpenCondition = online && !!flow.bundleRecord?.offlineReady && !!bundle && bundle.round === readback?.round &&
    !!detail?.actions.includes('WORK') && !!flow.readConditionDraft;
  const conditionIncident = canOpenCondition
    ? incidents.find((incident) => conditionScopeFor(incident) === conditionSelection && canCrewR4SubmitIncidentVerification(incident))
    : undefined;
  const conditionScope = conditionIncident ? conditionScopeFor(conditionIncident) : null;
  const activeConditionDraft = conditionScope && conditionDraft?.scope === conditionScope ? conditionDraft : null;
  const activeConditionTransfer = conditionBusy && conditionTransfer?.scope === conditionScope ? conditionTransfer.progress : null;
  const activeConditionError = conditionScope && conditionError?.scope === conditionScope ? conditionError.message : null;
  const conditionCameraOpen = !!conditionScope && conditionCamera === conditionScope;
  const conditionContextRef = useRef(conditionScope);
  conditionContextRef.current = conditionScope;
  const conditionLock = useRef(false);

  useEffect(() => {
    if (conditionScope) return;
    setConditionCamera(null);
    setConditionSelection(null);
    setConditionDraft(null);
    setConditionError(null);
  }, [conditionScope]);

  useEffect(() => {
    if (!conditionCameraOpen) setConditionShooting(false);
  }, [conditionCameraOpen]);

  useEffect(() => {
    if (!conditionIncident || !conditionScope || !flow.readConditionDraft) return;
    let active = true;
    void flow.readConditionDraft(conditionIncident).then((draft) => {
      if (active) setConditionDraft({ scope: conditionScope, ...draft });
    }, (error) => {
      if (active) setConditionError({ scope: conditionScope, message: crewR4WorkPhotoError(error) });
    });
    return () => { active = false; };
  }, [conditionScope, conditionIncident, flow.readConditionDraft]);

  const changeConditionDraft = async (change: () => Promise<void>, closeCameraAfter = false) => {
    if (!conditionScope || !conditionIncident || !flow.readConditionDraft || conditionLock.current) return;
    conditionLock.current = true;
    setConditionBusy(true);
    setConditionError(null);
    try {
      await change();
      if (closeCameraAfter && conditionContextRef.current === conditionScope) setConditionCamera(null);
    } catch (error) {
      if (conditionContextRef.current === conditionScope) {
        setConditionError({ scope: conditionScope, message: crewR4WorkPhotoError(error) });
      }
    } finally {
      try {
        if (conditionContextRef.current === conditionScope) {
          const draft = await flow.readConditionDraft(conditionIncident);
          if (conditionContextRef.current === conditionScope) setConditionDraft({ scope: conditionScope, ...draft });
        }
      } catch (error) {
        if (conditionContextRef.current === conditionScope) {
          setConditionError({ scope: conditionScope, message: crewR4WorkPhotoError(error) });
        }
      } finally {
        conditionLock.current = false;
        setConditionBusy(false);
      }
    }
  };
  const pointChoices = (upperKind === 'FIELD' || upperKind === 'NORMAL' ? bundle?.verificationTargets ?? [] : [])
    .map((item, idx) => ({ pointId: item.pointId, key: `point:${item.pointId}`, label: item.note || `Điểm xác minh ${idx + 1}` }))
    .filter(({ pointId }) => !progress || progress.pendingVerificationTargetIds.includes(pointId));
  const repairChoices = (upperKind === 'NORMAL' ? bundle?.approvedItems ?? [] : [])
    .map((item, idx) => ({ defectId: item.defectId, key: `repair:${item.defectId}`, label: `Hạng mục sửa chữa ${idx + 1}` }))
    .filter(({ defectId }) => !progress || progress.pendingDefectIds.includes(defectId) || progress.reworkDefectIds.includes(defectId));
  const choices = [
    ...pointChoices,
    ...repairChoices,
    ...(upperKind === 'MEASURE' ? [
      ...(bundle?.defects ?? []).map((item, idx) => ({ key: `defect:${item.defectId}`,
        label: `${defectTypeLabel(item.code)} · ${readPm13Code(item.defectCode) ?? `Lỗi ${idx + 1}`}` })),
      { key: 'new-defect', label: 'Đo lỗi mới' },
    ] : []),
    ...(upperKind === 'NORMAL' || upperKind === 'FIELD' ? [{ key: 'new-defect', label: 'Ghi nhận lỗi mới' }] : []),
  ];
  const selectedChoice = choices.find((item) => item.key === selectedRow)?.key ??
    (upperKind === 'FIELD' ? (pointChoices.length === 1 ? pointChoices[0].key : '') : (choices.length === 1 ? choices[0].key : ''));
  useEffect(() => {
    if (!recoveryScope || openedRecovery.current || !detail || flow.busy) return;
    let parts: unknown;
    try { parts = JSON.parse(recoveryScope); } catch { return; }
    if (!Array.isArray(parts) || parts.length !== 4 || typeof parts[3] !== 'string') return;
    if (!bundle && primaryAction?.kind === 'prepare_offline') return;
    openedRecovery.current = true;
    if (!bundle || parts[0] !== detail.assignmentId || parts[1] !== bundle.snapshotId || parts[2] !== bundle.round) {
      setRecoveryNotice(true);
      return;
    }
    const requestedRow = parts[3];
    const indexedRow = /^(survey|new-defect):(0|[1-9]\d*)$/.exec(requestedRow);
    const index = indexedRow ? Number(indexedRow[2]) : -1;
    if (primaryAction?.kind === 'work') {
      if (indexedRow?.[1] === 'survey' && upperKind === 'SURVEY' && Number.isSafeInteger(index)) {
        setSurveyRow(index);
        setWorkspaceOpen(true);
        return;
      }
      if (indexedRow?.[1] === 'new-defect' && Number.isSafeInteger(index) && choices.some(choice => choice.key === 'new-defect')) {
        setSelectedRow('new-defect');
        setDiscoveryRow(index);
        setWorkspaceOpen(true);
        return;
      }
      if (choices.some(choice => choice.key === requestedRow && choice.key !== 'new-defect')) {
        setSelectedRow(requestedRow);
        setWorkspaceOpen(true);
        return;
      }
    }
    setTimelineOpen(true);
    if (online) void flow.loadProgress?.();
  }, [recoveryScope, detail, bundle, choices, flow.busy, flow.loadProgress, primaryAction?.kind, online, upperKind]);
  const rowKey = upperKind === 'SURVEY' ? `survey:${surveyRow}`
    : selectedChoice === 'new-defect' ? `new-defect:${discoveryRow}` : selectedChoice;
  const isSurvey = upperKind === 'SURVEY';
  const showReturnToTask = workspaceOpen && !isSurvey;
  const isNewDiscovery = isSurvey || selectedChoice === 'new-defect';
  const isRegularRepair = upperKind === 'NORMAL' && rowKey.startsWith('repair:');
  const rowScope = JSON.stringify([flow.workSessionScope, projectId, taskId, detail?.crewId, detail?.assignmentId, bundle?.snapshotId, bundle?.round, rowKey]);
  const photoUploadKey = (id: string) => JSON.stringify([rowScope, detail?.version, bundle?.task.revisionId, id]);
  const cameraTaskKey = `${rowScope}:${cameraPhase}`;
  useEffect(() => { setPhotoPreview(null); }, [rowScope, workspaceOpen]);
  const rowSubmission = submissionProgress?.scope === rowScope ? submissionProgress : null;
  const activePhotoProgress = workAction === 'submit' && rowSubmission?.progress?.phase !== 'submitting'
    ? rowSubmission?.progress?.photoProgress : undefined;
  const sendingWork = workAction !== null;
  const draftLoaded = loadedDraft?.scope === rowScope;
  const fieldsLoaded = loadedFields?.scope === rowScope;
  const fields = fieldsLoaded ? loadedFields.value : EMPTY_WORK_FIELDS;
  const { defectCode, lengthMm, widthMm, depthMm, maxOpeningMm, lengthM, fieldOutcome, fastTrackEnabled, checklist, note, showDiscoveryMeasurements } = fields;
  const workDraft = draftLoaded ? loadedDraft.value : null;
  const beforePhotos = workDraft?.captures.filter((photo) => photo.phase === 'before').map((photo) => photo.evidence) ?? [];
  const afterPhotos = workDraft?.captures.filter((photo) => photo.phase === 'after').map((photo) => photo.evidence) ?? [];
  const isVerification = rowKey.startsWith('point:');
  const existingDefect = bundle?.defects?.find((item) => rowKey === `defect:${item.defectId}` || rowKey === `repair:${item.defectId}`);
  const normalDistances = rowKey.startsWith('repair:') && existingDefect?.point
    ? afterPhotos.map((photo) => photo.capture ? crewGpsDistanceMeters(existingDefect.point, photo.capture) : NaN)
    : [];
  const blockedNormalPhoto = normalDistances.some((distance) => classifyNormalPhotoDistance(distance) === 'BLOCKED_OUTSIDE');
  const warnNormalPhoto = normalDistances.some((distance) => classifyNormalPhotoDistance(distance) === 'WARNING');
  const selectedCode = existingDefect?.code ?? defectCode;
  const measurementScope = JSON.stringify([rowScope, selectedCode]);
  const pinnedRules = bundle?.measurementRules;
  const requiresPinnedMeasurements = pinnedRules != null && !!rowKey && (isNewDiscovery || upperKind === 'MEASURE');
  const pinnedMeasurements = requiresPinnedMeasurements ? readCrewR4Measurements(pinnedRules, selectedCode, fields) : null;
  let pinnedMeasurementError: string | null = null;
  if (requiresPinnedMeasurements && !pinnedMeasurements) {
    pinnedMeasurementError = 'Chưa có quy tắc số đo được hỗ trợ cho loại lỗi này.';
  } else if (pinnedMeasurements && Object.keys(pinnedMeasurements.issues).length > 0) {
    pinnedMeasurementError = 'Kiểm tra các ô số đo trước khi gửi.';
  }
  const showMeasurements = requiresPinnedMeasurements
    ? !!pinnedMeasurements?.fields.length : upperKind === 'MEASURE' || (isNewDiscovery && showDiscoveryMeasurements);
  const fastTrackRule = upperKind === 'FIELD' ? undefined
    : bundle?.policy?.rules?.find((rule) => rule.code === selectedCode && rule.mode === 'CONDITIONAL');
  const checkIds = fastTrackRule?.checkIds ?? [];
  const measurementsAreOptional = isNewDiscovery && !requiresPinnedMeasurements && upperKind !== 'MEASURE' && upperKind !== 'FIELD';
  const FastTrackGroup = isSurvey ? View : Card;
  const fastTrackExpanded = isSurvey || measurementsAreOptional || (fastTrackDisclosure?.scope === measurementScope
    ? fastTrackDisclosure.expanded : fastTrackEnabled);
  const pending = workDraft?.submission && !workDraft.terminal;
  const submissionError = rowSubmission && !sendingWork && !flow.busy ? flow.error : null;
  const verificationPending = submissionError?.code === 'crew_r4_verification_pending';
  const rejected = workDraft?.submission?.receipts?.find((receipt) => receipt.status === 'REJECTED');
  const incidentCandidate = online && bundle && progress && workDraft?.submission && !workDraft.terminal &&
    workDraft.repair?.mode === 'FAST_TRACK' && findCrewR4IncidentCandidate({
      bundle, progress, submission: workDraft.submission, lockedBeforeCaptureIds: workDraft.repair.beforeCaptureIds,
      repairCompletedAt: workDraft.repair.completedAt,
    });
  const canConfirmLostBefore = online && Array.isArray(progress?.incidents) && workDraft?.repair?.mode === 'FAST_TRACK' &&
    !!workDraft.repair.completedAt && (submissionError?.code === 'crew_r4_locked_before_unreadable' ||
      submissionError?.code === 'crew_r4_retry_file_check_required');
  const canRecoverOriginal = online && progress && rejected?.recoveryAction === 'CHECK_BEFORE_SOURCE' &&
    !workDraft?.terminal && workDraft?.submission?.entries.some((entry) => crewR4IncidentAllowsOriginal(progress, entry));
  const rejectionReason = rejected?.code === 'gps_invalid' && isNewDiscovery
    ? 'Kiểm tra GPS của ảnh và vị trí ghi nhận trong phạm vi tuyến được giao.'
    : receiptMeasurementReason(rejected) ?? (rejected?.code && Object.hasOwn(REJECTION_REASON_LABELS, rejected.code)
      ? REJECTION_REASON_LABELS[rejected.code] : null);
  const legacyRepair = !workDraft?.submission && isCrewR4LegacyRepairDraft(workDraft);
  const repair = workDraft?.repair;
  const repairMode = repair?.mode ?? (isRegularRepair ? 'NORMAL' : upperKind !== 'FIELD' && fastTrackEnabled ? 'FAST_TRACK' : undefined);
  const recoveringCapture = !!workDraft?.pendingCapture || draftReadFailure === rowScope;
  const readingWorkDraft = !isSurvey && !!rowKey && !!flow.readWorkDraft && !recoveringCapture && (!draftLoaded || !fieldsLoaded);
  const photoLocked = !!pending || !!workDraft?.terminal || legacyRepair || recoveringCapture;
  const photoActionsReady = draftLoaded && fieldsLoaded && !!rowKey && !photoLocked && !flow.busy && !photoBusy && !sendingWork;
  const beforePhotoLabel = repairMode ? 'trước sửa' : upperKind === 'NORMAL' && isVerification ? 'tái xác minh' : 'hiện trường';
  const beforeMax = bundle ? crewR4WorkPhotoMax(bundle, rowKey, 'before', repairMode) : 5;
  const afterMax = bundle ? crewR4WorkPhotoMax(bundle, rowKey, 'after', repairMode) : 5;
  const canCaptureBefore = photoActionsReady && !repair && beforePhotos.length < beforeMax;
  const canCaptureAfter = photoActionsReady && !!repair?.completedAt && afterPhotos.length < afterMax;
  const workCaptureIds = useMemo(() => workDraft?.captures.map(photo => photo.evidence.captureOriginId) ?? [], [workDraft]);
  const showSurveyPhotoGrid = !!flow.uploadWorkPhoto || !!activePhotoProgress;
  const rowPhotoUploads = Object.fromEntries(workCaptureIds.map(id => [id, manualPhotoUploads[photoUploadKey(id)]]));
  const { images: workThumbnails, decoder: thumbnailDecoder, readPreview: readWorkPhoto } = useCrewWorkThumbnails(
    workspaceOpen && (!isSurvey || !!flow.uploadWorkPhoto) && primaryAction?.kind === 'work' ? rowScope : null,
    rowKey, workCaptureIds, photoPreview?.scope === rowScope || sendingWork || flow.busy || photoBusy,
    flow.readWorkPhotoPreview,
  );

  useEffect(() => {
    if (!workspaceOpen || !rowKey || !flow.readWorkDraft || primaryAction?.kind !== 'work') return;
    let current = true;
    const readWorkDraft = flow.readWorkDraft;
    void Promise.resolve(fieldWrites.current).then(() => Promise.all([readWorkDraft(rowKey), flow.readWorkFields?.(rowKey) ?? null])).then(([value, fields]) => {
      if (!current) return;
      setDraftReadFailure(null);
      setLoadedDraft({ scope: rowScope, value });
      if (fieldsRef.current?.scope !== rowScope) {
        const activeFields = { scope: rowScope, value: fields ?? EMPTY_WORK_FIELDS };
        fieldsRef.current = activeFields;
        setLoadedFields(activeFields);
      }
    }, (error) => {
      if (current) {
        setDraftReadFailure(rowScope);
        setWorkspaceError(flow.describeWorkPhotoError?.(error) ?? 'Chưa thể đọc hồ sơ đã lưu trên thiết bị.');
      }
    });
    return () => { current = false; };
  }, [workspaceOpen, rowKey, rowScope, draftReadRevision, primaryAction?.kind, flow.readWorkDraft, flow.readWorkFields, flow.describeWorkPhotoError]);

  const queueFieldWrite = (value: CrewR4WorkFields) => {
    const saveWorkFields = flow.saveWorkFields;
    if (!saveWorkFields) return;
    const write = Promise.resolve(fieldWrites.current).then(async () => {
      try {
        await saveWorkFields(rowKey, value);
        return true;
      } catch {
        setWorkspaceError('Không thể lưu nội dung nháp trên thiết bị. Hãy thử lại trước khi rời hồ sơ.');
        return false;
      }
    });
    fieldWrites.current = write;
    void write.then((saved) => {
      if (saved && fieldWrites.current === write) fieldWrites.current = null;
    });
  };

  const updateFields = (patch: Partial<CrewR4WorkFields>) => {
    const current = fieldsRef.current;
    if (current?.scope !== rowScope || photoLock.current || flow.busy || photoLocked || (repair && Object.keys(patch).some((key) => key !== 'note'))) return;
    const value = { ...current.value, ...patch };
    const activeFields = { scope: rowScope, value };
    fieldsRef.current = activeFields;
    setLoadedFields(activeFields);
    setWorkspaceError(null);
    queueFieldWrite(value);
  };

  const ensureFieldsSaved = async () => {
    if (!fieldWrites.current || await fieldWrites.current) return true;
    const current = fieldsRef.current;
    if (current?.scope !== rowScope) return false;
    queueFieldWrite(current.value);
    return (await fieldWrites.current) !== false;
  };

  const afterFieldsSaved = async (action: () => void) => {
    if (!fieldWrites.current || await ensureFieldsSaved()) action();
  };

  const autoVolumeM3 = useMemo(() => {
    if (selectedCode !== 'POTHOLE') return null;
    const l = Number(lengthMm);
    const w = Number(widthMm);
    const d = Number(depthMm);
    if (![l, w, d].every((value) => Number.isInteger(value) && value > 0 && value <= 2_147_483_647) || l < w) {
      return null;
    }
    try {
      return calculatePotholeVolumeM3(l, w, d);
    } catch {
      return null;
    }
  }, [selectedCode, lengthMm, widthMm, depthMm]);

  const isCrack = selectedCode.endsWith('_CRACK');
  let measurementFields: readonly CrewR4MeasurementField[] = pinnedMeasurements?.fields ?? [];
  if (!requiresPinnedMeasurements && showMeasurements) {
    if (selectedCode === 'POTHOLE') measurementFields = ['lengthMm', 'widthMm', 'depthMm'];
    else if (isCrack) measurementFields = ['lengthM', 'maxOpeningMm'];
  }
  const displayedVolume = requiresPinnedMeasurements ? pinnedMeasurements?.measurements?.volumeM3 : autoVolumeM3;
  const positiveMeasurement = (value: string) =>
    /^\d{1,9}(?:\.\d{1,9})?$/.test(value.trim()) && Number(value) > 0;
  const measurements = requiresPinnedMeasurements ? pinnedMeasurements?.measurements : selectedCode === 'POTHOLE'
    ? { lengthMm: Number(lengthMm), widthMm: Number(widthMm), depthMm: Number(depthMm), volumeM3: autoVolumeM3 ?? undefined }
    : isCrack ? { lengthM: lengthM.trim(), maxOpeningMm: maxOpeningMm.trim() } : undefined;
  const measurementValid = requiresPinnedMeasurements ? !pinnedMeasurementError : selectedCode === 'POTHOLE' ? autoVolumeM3 != null
    : !isCrack || (positiveMeasurement(lengthM) && positiveMeasurement(maxOpeningMm));
  const beforeForCheck = beforePhotos.map((photo) => ({ ...photo, fileId: photo.captureOriginId }));
  const afterForCheck = afterPhotos.map((photo) => ({ ...photo, fileId: photo.captureOriginId }));
  const fastTrackSection = bundle?.route.centerline && crewFastTrackSectionAtPoint(bundle, existingDefect?.point ?? beforePhotos[0]?.capture, !existingDefect);
  const fastTrackPreview = bundle && showMeasurements && !pinnedMeasurementError && beforePhotos.length >= 3
    ? evaluateFastTrackEligibilityR4({
        policy: bundle.policy,
        code: selectedCode,
        measurements: { ...measurements, checklist },
        fastTrackWindows: bundle.fastTrackWindows,
        sectionId: fastTrackSection?.sectionId ?? null,
        warrantyEndsAt: fastTrackSection?.warrantyEndsAt ?? null,
        expectedRevisionId: bundle.task.revisionId,
        beforePhotos: beforeForCheck,
      })
    : null;

  const selectRow = (row: string) => {
    setSelectedRow(row);
    setCameraPhase(null);
    setWorkspaceError(null);
  };

  const updatePhotoDraft = async (update: () => Promise<CrewR4WorkDraft>, retryPendingCapture = false) => {
    if (photoLock.current || !rowKey) return;
    photoLock.current = true;
    setPhotoBusy(true);
    setWorkspaceError(null);
    try {
      const value = await update();
      setLoadedDraft({ scope: rowScope, value });
      setCameraPhase(null);
    } catch (error) {
      if (retryPendingCapture) {
        setCameraPhase(null);
        setDraftReadFailure(rowScope);
      }
      setWorkspaceError(flow.describeWorkPhotoError?.(error) ?? 'Không thể cập nhật bộ ảnh hiện trường.');
    } finally {
      photoLock.current = false;
      setPhotoBusy(false);
    }
  };

  const capturePhoto = (photo: CameraCapturedPicture, metadata?: CaptureMetadata) => {
    const captureWorkPhoto = flow.captureWorkPhoto;
    if (!captureWorkPhoto || !cameraPhase || (cameraPhase === 'before' ? !canCaptureBefore : !canCaptureAfter)) return;
    void updatePhotoDraft(() => captureWorkPhoto(photo, metadata, cameraPhase, cameraPhase === 'after' && repair?.mode === 'FAST_TRACK', rowKey), true);
  };

  const removePhoto = (captureOriginId: string) => {
    const removeWorkPhoto = flow.removeWorkPhoto;
    if (!photoActionsReady || !removeWorkPhoto) return;
    void updatePhotoDraft(() => removeWorkPhoto(rowKey, captureOriginId));
  };

  const uploadPhoto = (captureOriginId: string) => {
    const upload = flow.uploadWorkPhoto;
    const key = photoUploadKey(captureOriginId);
    if (!upload || !online || !photoActionsReady || !workCaptureIds.includes(captureOriginId) ||
      manualPhotoLocks.current.has(key) || manualPhotoUploads[key]?.phase === 'verified') return;
    manualPhotoLocks.current.add(key);
    const publish = (state: ManualPhotoUpload) => setManualPhotoUploads(current => ({ ...current, [key]: state }));
    publish({ phase: 'running' });
    void upload(rowKey, captureOriginId, progress => {
      publish({ phase: 'running', progress: progress.photoProgress?.[captureOriginId] });
    }).then(() => {
      publish({ phase: 'verified' });
    }, failure => {
      const error = classifyCrewR4Error(failure);
      publish({ phase: 'retry', verifying: error.code === 'crew_r4_verification_pending', message: error.message });
    }).finally(() => { manualPhotoLocks.current.delete(key); });
  };

  const surveyCaptures = isSurvey ? workDraft?.captures : undefined;
  const surveyPhotoIndex = photoPreview?.scope === rowScope
    ? surveyCaptures?.findIndex(({ evidence }) => evidence.captureOriginId === photoPreview.captureOriginId) ?? -1 : -1;
  const surveyPhoto = surveyCaptures?.[surveyPhotoIndex];
  const surveyPhotoPhase = surveyPhoto?.phase === 'after' ? 'sau sửa' : repairMode ? 'trước sửa' : 'hiện trường';
  const surveyPhotoLabel = `Ảnh ${surveyPhotoPhase} ${surveyPhotoIndex + 1}/${surveyCaptures?.length ?? 0}`;
  const viewSurveyPhoto = (index: number) => {
    const capture = surveyCaptures?.[index];
    if (!capture || !flow.readWorkPhotoPreview || sendingWork || photoBusy) return;
    setPhotoPreview({ scope: rowScope, captureOriginId: capture.evidence.captureOriginId });
  };
  const openWorkPhoto = flow.readWorkPhotoPreview ? (captureOriginId: string, label: string) => {
    Keyboard.dismiss();
    setPhotoPreview({ scope: rowScope, captureOriginId, label });
  } : undefined;
  const workPhotoSelection = !isSurvey && workspaceOpen && primaryAction?.kind === 'work' && photoPreview?.scope === rowScope && photoPreview.label
    ? workDraft?.captures.find(({ evidence }) => evidence.captureOriginId === photoPreview.captureOriginId) : null;
  const canRemovePreview = !!workPhotoSelection && photoActionsReady && !!flow.removeWorkPhoto &&
    (workPhotoSelection.phase === 'after' || !repair);

  const confirmBefore = () => {
    const confirmBeforePhotos = flow.confirmBeforePhotos;
    if (!photoActionsReady || !confirmBeforePhotos || !repairMode || repair || beforePhotos.length < 3 ||
      beforePhotos.length > beforeMax || (repairMode === 'FAST_TRACK' && !fastTrackPreview?.canStart)) return;
    void afterFieldsSaved(() => { void updatePhotoDraft(() => confirmBeforePhotos(rowKey, repairMode)); });
  };

  const markRepairCompleted = () => {
    const completeRepair = flow.completeRepair;
    if (!photoActionsReady || !completeRepair || !repair || repair.completedAt) return;
    void updatePhotoDraft(() => completeRepair(rowKey));
  };

  const handleSubmitWorkspace = async (options?: { allowLockedBeforeCancellation?: boolean; recoverIncidentOriginal?: boolean }) => {
    if (!bundle || !workDraft || workDraft.terminal || !rowKey || (rejected && !options?.recoverIncidentOriginal) ||
      legacyRepair || recoveringCapture || photoLock.current) return;
    if (!await ensureFieldsSaved()) return;
    setWorkspaceError(null);
    const submit = async (entries: M07ResultEntry[]) => {
      let reporting = true;
      setPhotoPreview(null);
      setWorkAction('submit');
      setSubmissionProgress({ scope: rowScope, progress: null });
      const sent = await flow.submitWorkResult({ entries, rowKey, skipFinalize: upperKind === 'SURVEY' || isNewDiscovery,
        ...options,
        onProgress: progress => { if (reporting) setSubmissionProgress({ scope: rowScope, progress }); },
      }).finally(() => {
        reporting = false;
        setWorkAction(null);
      });
      if (sent) {
        setSubmissionProgress(null);
        if (upperKind === 'SURVEY') setSurveyRow((index) => index + 1);
        if (selectedChoice === 'new-defect') setDiscoveryRow((index) => index + 1);
        selectRow(selectedChoice === 'new-defect' ? selectedChoice : '');
      } else if (flow.readWorkDraft) {
        void flow.readWorkDraft(rowKey).then((value) => setLoadedDraft({ scope: rowScope, value }), () => {});
      }
    };
    if (workDraft.submission) {
      await submit(workDraft.submission.entries);
      return;
    }
    const beforeCheck = validateCrewPhotoSet(beforeForCheck, { requireGps: true, max: beforeMax });
    if (!beforeCheck.ok) {
      setWorkspaceError('Cần đủ 3–5 ảnh hiện trường có GPS hợp lệ trước khi nộp.');
      return;
    }

    const common = { clientResultId: workDraft.clientResultId, before: beforePhotos, note: note.trim() || null };
    let entry: M07ResultEntry;
    if (isVerification) {
      const targetId = rowKey.slice('point:'.length);
      if (upperKind === 'FIELD' && !fieldOutcome) {
        setWorkspaceError('Chọn kết quả xác minh cho điểm được giao.');
        return;
      }
      entry = {
        ...common,
        kind: 'VERIFICATION',
        verificationTargetId: targetId,
        ...(upperKind === 'NORMAL' ? { round: bundle.round } : { outcome: fieldOutcome ?? undefined }),
      };
    } else if (repairMode) {
      if (!repair?.completedAt) {
        setWorkspaceError('Xác nhận bộ ảnh trước và đánh dấu đã sửa xong trước khi nộp.');
        return;
      }
      const afterCheck = validateCrewPhotoSet(afterForCheck, {
        ...(repairMode === 'FAST_TRACK' ? { forbidGps: true } : { requireGps: true }),
        max: afterMax,
      });
      const performedAt = computeSignedMaxCapturedAt(beforePhotos);
      const finishedAt = computeSignedMaxCapturedAt(afterPhotos);
      if (!afterCheck.ok || !performedAt || !finishedAt || afterPhotos.some((photo) =>
        Date.parse(photo.capture?.capturedAt ?? photo.capturedAt ?? '') < Date.parse(performedAt))) {
        setWorkspaceError(repairMode === 'FAST_TRACK' ? 'Cần 3–5 ảnh sau sửa chụp sau bộ ảnh trước và không gắn GPS.' :
          'Cần 3–5 ảnh sau sửa có GPS, chụp sau khi hoàn tất bộ ảnh trước.');
        return;
      }
      if (repairMode === 'FAST_TRACK') {
        if (!measurementValid || !fastTrackPreview?.canStart) {
          setWorkspaceError('Sửa nhanh cần số đo và bộ ảnh đáp ứng chính sách đã tải về.');
          return;
        }
        entry = {
          ...common, kind: 'FAST_TRACK', code: selectedCode, after: afterPhotos, performedAt, finishedAt,
          ...(existingDefect ? { defectId: existingDefect.defectId } : { localDefectId: workDraft.localDefectId }),
          point: beforePhotos[0].capture,
          measurements: { ...measurements, checklist },
        };
      } else {
        if (!existingDefect) {
          setWorkspaceError('Chọn hạng mục sửa chữa đã giao.');
          return;
        }
        if (blockedNormalPhoto) {
          setWorkspaceError('Bộ ảnh vẫn được giữ trên thiết bị. Thay ảnh sau sửa chụp cách điểm giao hơn 120 m để gửi.');
          return;
        }
        entry = { ...common, kind: 'NORMAL', defectId: existingDefect.defectId, round: bundle.round, after: afterPhotos, performedAt, finishedAt };
      }
    } else {
      if (pinnedMeasurementError) {
        setWorkspaceError(pinnedMeasurementError);
        return;
      }
      if (upperKind === 'MEASURE' && !measurementValid) {
        setWorkspaceError('Nhập đủ số đo hợp lệ trước khi gửi.');
        return;
      }
      entry = {
        ...common, kind: 'OBSERVATION', code: selectedCode,
        ...(existingDefect ? { defectId: existingDefect.defectId } : { localDefectId: workDraft.localDefectId }),
        point: beforePhotos[0].capture,
        ...(showMeasurements && measurementValid ? { measurements } : {}),
      };
    }
    await submit([entry]);
  };

  const openMap = () => {
    void afterFieldsSaved(() => {
      Keyboard.dismiss();
      setMapOpen(true);
    });
  };

  const visibleReferences = showReferenceButton && referenceOpen ? bundle?.evidenceRefs.flatMap(({ fileId }, index) => {
    const uri = flow.bundleRecord?.verifiedEvidence?.[fileId]?.localPath;
    return uri?.startsWith('file://') ? [{ fileId, uri, label: `Ảnh đối chiếu ${index + 1}` }] : [];
  }) ?? [] : [];
  const selectedReference = referencePreview?.scope === referenceScope
    ? visibleReferences.find(({ fileId }) => fileId === referencePreview.fileId) : undefined;
  const referenceColumns = Math.min(3, Math.max(1, Math.floor((referenceGridWidth + WORK_PHOTO_GAP) / (48 + WORK_PHOTO_GAP))));
  const referenceTileWidth = Math.floor((referenceGridWidth - (referenceColumns - 1) * WORK_PHOTO_GAP) / referenceColumns);
  const referenceTileSize = referenceGridWidth > 0
    ? { width: referenceTileWidth, minWidth: 0, height: Math.max(48, Math.round(referenceTileWidth / 1.38)) }
    : undefined;
  const referencePhotos = showReferenceButton ? (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Xem ảnh đối chiếu của quản lý"
        accessibilityState={{ expanded: referenceOpen }}
        style={({ pressed }) => [styles.referenceLink, pressed && styles.pressed]}
        onPress={() => setOpenReferenceScope(referenceOpen ? null : referenceScope)}
      >
        <MaterialIcons name="photo-library" size={22} color={colors.primaryDark} />
        <View style={styles.headerTextCol}>
          <Text style={[typography.labelLg, styles.title]}>Ảnh đối chiếu</Text>
          <Text style={[typography.caption, styles.muted]}>
            PM gửi ({refCount} ảnh) · Không tính vào bộ ảnh
          </Text>
        </View>
        <MaterialIcons name={referenceOpen ? 'expand-less' : 'expand-more'} size={18} color={colors.secondary} />
      </Pressable>
      {referenceOpen && visibleReferences.length ? (
        <View style={styles.photoGrid} onLayout={({ nativeEvent }) => setReferenceGridWidth(nativeEvent.layout.width)}>
          {visibleReferences.map(({ fileId, uri, label }) => (
            <Pressable key={fileId} accessibilityRole="button" accessibilityLabel={`Xem ${label.toLowerCase()}`}
              style={({ pressed }) => [styles.photoTile, referenceTileSize, pressed && styles.pressed]}
              onPress={() => setReferencePreview({ scope: referenceScope, fileId })}>
              <Image source={{ uri }} resizeMode="contain" resizeMethod="resize"
                accessibilityLabel={label} accessible={false} style={styles.photoTileImage} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  ) : null;

  const toggleTimeline = () => {
    setTimelineOpen(!timelineOpen);
    if (!timelineOpen && online && !flow.busy && !sendingWork) void flow.loadProgress?.();
  };

  const openCamera = (phase: 'before' | 'after') => {
    void afterFieldsSaved(() => {
      Keyboard.dismiss();
      setCameraPhase(phase);
    });
  };

  const closeCamera = () => {
    if (!photoBusy && !cameraShooting) setCameraPhase(null);
  };

  const foreground = mapOpen ? (
    <CrewTaskMap projectId={projectId} taskId={taskId} onBack={() => setMapOpen(false)} />
  ) : conditionCameraOpen && conditionIncident && flow.captureConditionPhoto ? (
    <CrewR4WorkCamera
      key={conditionScope}
      taskKey={conditionScope!}
      appearance="crew"
      defectType="Ảnh hiện trạng"
      shooting={conditionShooting}
      onShootingChange={setConditionShooting}
      disabled={conditionBusy || flow.busy || !activeConditionDraft || activeConditionDraft.locked}
      freshLocationOnCapture
      validateCapture={({ coordinates, capturedAt }) => {
        const code = crewR4CurrentConditionError(conditionIncident, coordinates ? { ...coordinates, capturedAt } : null);
        return code ? crewR4WorkPhotoError(Error(code)) : null;
      }}
      onCapture={(photo, metadata) => {
        const capture = flow.captureConditionPhoto;
        if (capture) void changeConditionDraft(() => capture(conditionIncident, photo, metadata), true);
      }}
      onClose={() => setConditionCamera(null)}
    />
  ) : bundle && detail && cameraPhase && rowKey && !photoLocked && (cameraPhase === 'before' ? !repair : repair?.completedAt) ? (
    <CrewR4WorkCamera
      key={cameraTaskKey}
      appearance="crew"
      taskKey={cameraTaskKey}
      shooting={cameraShooting}
      onShootingChange={setCameraShooting}
      disabled={photoBusy || flow.busy}
      defectType={r4KindLabel(detail.kind)}
      freshLocationOnCapture
      validateCapture={({ coordinates }) => {
        const code = crewR4WorkCaptureLocationError(bundle, rowKey, cameraPhase, workDraft, coordinates);
        return code ? crewR4WorkPhotoError(Error(code)) : null;
      }}
      onCapture={(photo, metadata) => { void capturePhoto(photo, metadata); }}
      onClose={closeCamera}
    />
  ) : selectedReference && referencePreview ? (
    <SafeAreaView style={styles.workPhotoScreen}>
      <View style={styles.referencePreview}>
        <Text accessibilityRole="header" style={[typography.titleLg, styles.title]}>{selectedReference.label}</Text>
        {referencePreview.failed ? (
          <Text accessibilityRole="alert" style={[typography.caption, styles.errorText]}>Chưa đọc được ảnh đã lưu trên máy.</Text>
        ) : (
          <Image key={selectedReference.uri} source={{ uri: selectedReference.uri }} resizeMode="contain"
            accessibilityLabel={selectedReference.label} style={styles.referencePreviewImage}
            onError={() => setReferencePreview(current => current === referencePreview ? { ...current, failed: true } : current)} />
        )}
        <Button appearance="warm" variant="text" title="Đóng ảnh" onPress={() => setReferencePreview(null)} />
      </View>
    </SafeAreaView>
  ) : workPhotoSelection && photoPreview?.label && flow.readWorkPhotoPreview ? (
    <SafeAreaView style={styles.workPhotoScreen}>
      <ScrollView contentContainerStyle={styles.workPhotoScreenContent} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[typography.titleLg, styles.title]}>{photoPreview.label}</Text>
        <CrewLocalPhotoPreview key={JSON.stringify([rowScope, photoPreview.captureOriginId])}
          read={readWorkPhoto} rowKey={rowKey} captureOriginId={photoPreview.captureOriginId}
          label={photoPreview.label} onClose={() => setPhotoPreview(null)}
          onRemove={canRemovePreview ? () => {
            removePhoto(workPhotoSelection.evidence.captureOriginId);
            setPhotoPreview(null);
          } : undefined} />
      </ScrollView>
    </SafeAreaView>
  ) : null;

  const closeForeground = () => {
    if (mapOpen) setMapOpen(false);
    else if (conditionCameraOpen) {
      if (!conditionBusy && !conditionShooting) setConditionCamera(null);
    }
    else if (selectedReference) setReferencePreview(null);
    else if (workPhotoSelection) setPhotoPreview(null);
    else closeCamera();
  };

  const workProgress = workAction === 'finish'
    ? <CrewSubmissionProgress progress={{ phase: 'submitting' }} running />
    : rowSubmission && (workAction === 'submit' || (submissionError && rowSubmission.progress))
      ? <>
        <CrewSubmissionProgress progress={rowSubmission.progress} running={workAction === 'submit'} checkingSaved={!!pending} />
        {workAction === 'submit' && rowSubmission.progress?.phase === 'transferring'
          ? <CrewInFlightBytes bytes={rowSubmission.progress.inFlightBytes} /> : null}
      </>
      : null;

  const body = (
    <View style={styles.bodyWrap}>
      {flow.loading && !detail && !flow.bundleRecord ? (
        <Card style={styles.card}>
          <ActivityIndicator color={colors.secondary} />
          <Text style={[typography.bodyMd, styles.muted]}>Đang tải thông tin nhiệm vụ…</Text>
        </Card>
      ) : null}

      {flow.error && !(workspaceOpen && submissionError) ? (
        <Card style={[styles.card, styles.errorCard]}>
          <View style={styles.row}>
            <MaterialIcons name="error-outline" size={22} color={colors.error} />
            <Text style={[typography.bodyMd, styles.errorText]} accessibilityRole="alert">
              {flow.error.message}
            </Text>
          </View>
          <Button
            appearance="warm"
            variant="primary"
            title="Thử lại"
            loading={flow.loading && !sendingWork}
            disabled={flow.loading || flow.busy || sendingWork}
            onPress={() => {
              void flow.refresh();
            }}
          />
        </Card>
      ) : null}

      {flow.notice ? (
        <Card style={[styles.card, styles.noticeCard]}>
          <Text style={[typography.bodyMd, styles.noticeText]} accessibilityLiveRegion="polite">
            {flow.notice}
          </Text>
        </Card>
      ) : null}

      {incidents.length ? (
        <Card style={styles.card}>
          <Text accessibilityRole="header" style={[typography.titleMd, styles.title]}>Sự cố ảnh trước sửa</Text>
          {incidents.map((incident) => {
            const defectLabel = defectTypeLabel(incident.code);
            return (
              <View key={incident.incidentId} style={styles.card}>
                <Text style={typography.bodyMd}>
                  {defectLabel === incident.code ? 'Hạng mục sửa chữa' : defectLabel} · {INCIDENT_STATUS_LABEL[incident.state]}
                </Text>
                {incident.state === 'CONCLUDED' && incident.decision === 'NEEDS_NORMAL' ? (
                  <Text style={[typography.caption, styles.muted]}>Hạng mục cần xử lý theo quy trình sửa chữa theo kế hoạch.</Text>
                ) : null}
                {canOpenCondition && canCrewR4SubmitIncidentVerification(incident) &&
                  conditionScope !== conditionScopeFor(incident) ? (
                  <Button appearance="warm" variant="secondary" title="Mở bộ ảnh hiện trạng" disabled={flow.busy || conditionBusy}
                    onPress={() => { setConditionSelection(conditionScopeFor(incident)); }} />
                ) : null}
              </View>
            );
          })}
          {conditionIncident && conditionScope ? (
            <View style={styles.card}>
              <Text style={[typography.caption, styles.muted]}>Chụp 3–5 ảnh mới trong phạm vi 60 m quanh điểm PM yêu cầu.</Text>
              {activeConditionDraft ? (
                <>
                  <Text accessibilityLiveRegion="polite" style={typography.bodyMd}>
                    {activeConditionDraft.captureIds.length} ảnh hiện trạng trên máy
                  </Text>
                  {activeConditionTransfer?.photoProgress ? (
                    <CrewWorkPhotoGrid photos={activeConditionDraft.captureIds.map(captureOriginId => ({ captureOriginId }))}
                      images={NO_THUMBNAILS} phaseLabel="hiện trạng" disabled photoProgress={activeConditionTransfer.photoProgress} />
                  ) : null}
                  {activeConditionDraft.locked ? (
                    <Text style={[typography.caption, styles.muted]}>Yêu cầu gửi đã được lưu. Đối soát trước khi tiếp tục.</Text>
                  ) : (
                    <>
                      {activeConditionDraft.captureIds.length ? (
                        <View style={styles.choiceRow}>
                          {activeConditionDraft.captureIds.map((id, index) => (
                            <Button key={id} appearance="warm" variant="text" title={`Bỏ ảnh ${index + 1}`}
                              disabled={conditionBusy || flow.busy || !flow.removeConditionPhoto} onPress={() => {
                                const remove = flow.removeConditionPhoto;
                                if (remove) void changeConditionDraft(() => remove(conditionIncident, id));
                              }} />
                          ))}
                        </View>
                      ) : null}
                      <Button appearance="warm" variant="secondary" title="Chụp ảnh hiện trạng"
                        disabled={conditionBusy || flow.busy || !flow.captureConditionPhoto || activeConditionDraft.captureIds.length >= 5}
                        onPress={() => { Keyboard.dismiss(); setConditionCamera(conditionScope); }} />
                    </>
                  )}
                  <Button appearance="warm" variant="primary"
                    title={activeConditionDraft.locked ? 'Đối soát lượt gửi ảnh' : 'Gửi ảnh hiện trạng'}
                    disabled={conditionBusy || flow.busy || !flow.submitConditionPhotos ||
                      (!activeConditionDraft.locked && activeConditionDraft.captureIds.length < 3)}
                    onPress={() => {
                      const submit = flow.submitConditionPhotos;
                      if (submit) void changeConditionDraft(async () => {
                        let sending = true;
                        setConditionTransfer(null);
                        try {
                          await submit(conditionIncident, (progress) => {
                            if (sending && conditionContextRef.current === conditionScope) {
                              setConditionTransfer({ scope: conditionScope, progress });
                            }
                          });
                        } finally {
                          sending = false;
                          setConditionTransfer(null);
                        }
                      });
                    }} />
                </>
              ) : !activeConditionError ? (
                <View style={styles.row}>
                  <ActivityIndicator color={colors.secondary} />
                  <Text style={[typography.caption, styles.muted]} accessibilityLiveRegion="polite">Đang đọc bộ ảnh trên máy…</Text>
                </View>
              ) : null}
              {activeConditionError ? <Text accessibilityRole="alert" style={[typography.caption, styles.errorText]}>{activeConditionError}</Text> : null}
              {!activeConditionDraft && activeConditionError ? (
                <Button appearance="warm" variant="text" title="Đọc lại bộ ảnh"
                  disabled={conditionBusy || flow.busy} onPress={() => { void changeConditionDraft(async () => {}); }} />
              ) : null}
              {activeConditionTransfer ? (
                <>
                  <CrewSubmissionProgress progress={activeConditionTransfer} running />
                  {activeConditionTransfer.phase === 'transferring'
                    ? <CrewInFlightBytes bytes={activeConditionTransfer.inFlightBytes} /> : null}
                </>
              ) : null}
            </View>
          ) : null}
          <Button appearance="warm" variant="text" title="Làm mới tiến độ sự cố"
            disabled={!online || flow.busy || conditionBusy || sendingWork}
            onPress={() => {
              void flow.loadProgress().then(() => setDraftReadRevision((revision) => revision + 1));
            }} />
        </Card>
      ) : null}

      {detail ? (
        <>
          {/* Header: icon + mode + title (matching RoadGuard-Crew-Preview-390.html line 2550) */}
          <Card style={[styles.card, presentation === 'sheet' && styles.sheetBody]}>
            <View style={styles.assignmentHeader}>
              <View style={styles.glyphBox}>
                <MaterialIcons name={r4KindIcon(detail.kind)} size={22} color={colors.primaryDark} />
              </View>
              <View style={styles.headerTextCol}>
                {presentation !== 'sheet' ? <Text style={[typography.caption, styles.muted]}>{codeLabel}</Text> : null}
                {taskScopeLabel ? <Text style={[typography.caption, styles.muted]}>{taskScopeLabel}</Text> : null}
                <Text style={[typography.titleMd, styles.title]}>{r4KindLabel(detail.kind)}</Text>
                {sectionCount > 0 ? (
                  <Text style={[typography.caption, styles.muted]}>
                    Tuyến được giao · {sectionCount} đoạn tuyến
                  </Text>
                ) : null}
              </View>
            </View>

            {/* Task facts (matching RoadGuard-Crew-Preview-390.html line 2555) */}
            <View style={styles.factsBox}>
              <View style={styles.factRow}>
                <Text style={[typography.bodyMd, styles.muted]}>Trạng thái</Text>
                <CrewTaskStatus status={detail.state} label={r4StateLabel(detail.state)} />
              </View>
              {detail.assignedAt ? (
                <View style={styles.factRow}>
                  <Text style={[typography.bodyMd, styles.muted]}>Giao lúc</Text>
                  <Text style={[typography.bodyMd, styles.factValue]}>
                    {formatDateTimeVn(detail.assignedAt)}
                  </Text>
                </View>
              ) : null}
              <View style={styles.factRow}>
                <Text style={[typography.bodyMd, styles.muted]}>
                  {isOverdue ? 'Quá hạn' : 'Hạn nộp'}
                </Text>
                <Text style={[typography.bodyMd, isOverdue ? styles.lateValue : styles.factValue]}>
                  {formatDateTimeVn(detail.endsAt)}
                </Text>
              </View>
              {editable ? (
                <View style={styles.factRow}>
                  <Text style={[typography.bodyMd, styles.muted]}>Ngoại tuyến</Text>
                  <Text
                    style={[
                      typography.labelSm,
                      offlineReady ? styles.readyValue : styles.pendingValue,
                    ]}
                  >
                    {offlineReady ? 'Sẵn sàng' : 'Chưa tải đủ'}
                  </Text>
                </View>
              ) : null}
            </View>

            {isOverdue && editable ? (
              <Text style={[typography.caption, styles.muted]}>
                Vẫn có thể nộp kết quả. Thời gian trễ sẽ được ghi nhận.
              </Text>
            ) : null}

            {fieldWorkspace ? null : referencePhotos}

            {/* Offline prep checklist when awaiting bundle (matching line 2572) */}
            {primaryAction?.kind === 'prepare_offline' ? (
              <View style={styles.prepList}>
                <View style={styles.prepRow}>
                  <MaterialIcons name="map" size={18} color={colors.secondary} />
                  <Text style={[typography.bodyMd, styles.factValue]}>Tuyến và điểm được giao</Text>
                </View>
                <View style={styles.prepRow}>
                  <MaterialIcons name="menu-book" size={18} color={colors.secondary} />
                  <Text style={[typography.bodyMd, styles.factValue]}>Chính sách lúc giao</Text>
                </View>
                {upperKind !== 'SURVEY' ? (
                  <View style={styles.prepRow}>
                    <MaterialIcons name="photo-camera" size={18} color={colors.secondary} />
                    <Text style={[typography.bodyMd, styles.factValue]}>
                      {(() => {
                        const mismatched = flow.mismatchedFileIds?.length ?? 0;
                        const mismatchSet = new Set(flow.mismatchedFileIds ?? []);
                        const absent = flow.missingFileIds.filter((id) => !mismatchSet.has(id)).length;
                        if (mismatched > 0 && absent > 0) {
                          return `Ảnh đối chiếu của PM (${mismatched} ảnh sai mã kiểm tra, thiếu ${absent} ảnh)`;
                        }
                        if (mismatched > 0) {
                          return `Ảnh đối chiếu của PM (${mismatched} ảnh sai mã kiểm tra)`;
                        }
                        if (flow.missingFileIds.length > 0) {
                          return `Ảnh đối chiếu của PM (còn thiếu ${flow.missingFileIds.length} ảnh)`;
                        }
                        return 'Ảnh đối chiếu của PM';
                      })()}
                    </Text>
                  </View>
                ) : null}
                <Text style={[typography.caption, styles.muted]}>
                  Tải đủ dữ liệu trước khi ra hiện trường.
                </Text>
              </View>
            ) : null}

            {/* Primary CTA strictly matching RoadGuard-Crew-Preview-390.html lines 2913-2924 */}
            <View style={styles.actionsWrap}>
              {!!flow.historicalDraftCount && (
                <Text style={[typography.caption, styles.muted]}>
                  {flow.historicalDraftCount} nháp ảnh thuộc gói hoặc vòng trước vẫn được lưu để đối soát.
                </Text>
              )}
              {primaryAction?.kind === 'accept' ? (
                <>
                  <Text style={[typography.caption, styles.muted]}>
                    {online ? 'Ứng dụng tải đủ dữ liệu trước khi nhận nhiệm vụ.'
                        : 'Đang ngoại tuyến. Kết nối mạng để nhận nhiệm vụ.'}
                  </Text>
                  <Button
                    appearance="warm"
                    variant="primary"
                    title={primaryAction.label}
                    loading={flow.busy && !declineOpen}
                    disabled={flow.busy || !online}
                    onPress={() => {
                      void flow.accept();
                    }}
                  />
                  {primaryAction.allowDecline ? (
                    !declineOpen ? (
                      <Button
                        appearance="warm"
                        variant="text"
                        title="Từ chối"
                        disabled={flow.busy}
                        onPress={() => setDeclineOpen(true)}
                      />
                    ) : (
                      <View style={styles.declineBox}>
                        <InputField
                          appearance="warm"
                          label="Lý do từ chối"
                          value={declineReason}
                          onChangeText={setDeclineReason}
                          placeholder="Nhập lý do không thể nhận nhiệm vụ"
                        />
                        <Button
                          appearance="warm"
                          variant="primary"
                          title="Xác nhận từ chối"
                          loading={flow.busy}
                          disabled={flow.busy || !declineReason.trim()}
                          onPress={() => {
                            void flow.decline(declineReason.trim()).then(() => {
                              setDeclineOpen(false);
                              setDeclineReason('');
                            });
                          }}
                        />
                      </View>
                    )
                  ) : (
                    <Text style={[typography.caption, styles.muted]}>
                      Phân công thay thế · Chỉ nhận việc.
                    </Text>
                  )}
                </>
              ) : null}

              {primaryAction?.kind === 'prepare_offline' ? (
                <>
                {downloadProgress && downloadProgress.total > 0 ? (
                  <View accessibilityRole="progressbar" accessibilityLabel="Ảnh đối chiếu đã lưu"
                    accessibilityValue={{ min: 0, max: downloadProgress.total, now: downloadProgress.done }}>
                    <Text accessibilityLiveRegion="polite" style={[typography.caption, styles.muted]}>
                      {flow.busy ? 'Đang tải' : 'Đã lưu'} {downloadProgress.done}/{downloadProgress.total} ảnh đối chiếu
                    </Text>
                    <View style={{ marginTop: 6, height: 4, borderRadius: 2, backgroundColor: colors.surfaceAlt }}>
                      <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.primary, width: `${100 * downloadProgress.done / downloadProgress.total}%` }} />
                    </View>
                  </View>
                ) : null}
                <Button
                  appearance="warm"
                  variant="primary"
                  title={primaryAction.label}
                  loading={flow.busy}
                  disabled={flow.busy || !online}
                  onPress={() => {
                    setDownloadProgress(null);
                    void flow.downloadBundle({
                      downloadBytes: downloadCrewR4EvidenceContent,
                      onProgress: (done, total) => setDownloadProgress({ done, total }),
                    });
                  }}
                />
                </>
              ) : null}

              {primaryAction?.kind === 'work' ? (
                <>
                  {showReturnToTask ? <Button appearance="warm" variant="text" title="Về thông tin nhiệm vụ"
                    disabled={flow.busy || sendingWork || photoBusy}
                    onPress={() => { void afterFieldsSaved(() => {
                      setOpenReferenceScope(null);
                      setWorkspaceOpen(false);
                    }); }} /> : <Button
                    appearance="warm"
                    variant="primary"
                    title={primaryAction.label}
                    disabled={flow.busy || sendingWork}
                    onPress={() => { void afterFieldsSaved(() => setWorkspaceOpen((v) => !v)); }}
                  />}
                  {workspaceOpen ? (
                    <View style={fieldWorkspace ? styles.fieldWorkspace : styles.subPanel}>
                      {fieldWorkspace ? (
                        <>
                          <Text accessibilityRole="header" style={[typography.titleMd, styles.title]}>
                            {isNewDiscovery ? 'Báo lỗi mới'
                              : pointChoices.length === 1 ? pointChoices[0].label : 'Điểm xác minh hiện trường'}
                          </Text>
                          {!isNewDiscovery && pointChoices.length === 0 ? <Text style={[typography.caption, styles.muted]}>
                            {progress ? 'Các điểm được giao đã có kết quả.' : 'Chưa có điểm xác minh trong gói đã tải.'}
                          </Text> : null}
                        </>
                      ) : <View style={styles.assignmentHeader}>
                        <View style={styles.glyphBox}>
                          <MaterialIcons name={r4KindIcon(detail.kind)} size={20} color={colors.accentText} />
                        </View>
                        <Text accessibilityRole="header" style={[typography.titleMd, styles.title, styles.headerTextCol]}>
                          {upperKind === 'SURVEY'
                            ? 'Ghi nhận lỗi khảo sát'
                            : upperKind === 'NORMAL'
                              ? `Gói sửa chữa · Vòng ${flow.bundleRecord?.round ?? 1}`
                              : 'Đo kiểm hiện trường'}
                        </Text>
                      </View>}

                      {(fieldWorkspace ? !isNewDiscovery && pointChoices.length > 1 : choices.length > 0) ? (
                        <View style={styles.choiceRow}>
                          {(fieldWorkspace ? pointChoices : choices).map((item) => (
                            <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ selected: selectedChoice === item.key }}
                              disabled={photoBusy || flow.busy || sendingWork}
                              onPress={() => { void afterFieldsSaved(() => selectRow(item.key)); }}
                              style={[styles.pairBtn, styles.wrappedChoice, selectedChoice === item.key && styles.pairBtnSelected]}>
                              <Text style={[typography.labelSm, styles.pairBtnText]}>{item.label}</Text>
                            </Pressable>
                          ))}
                        </View>
                      ) : null}

                      {fieldWorkspace ? (
                        <View style={styles.workspaceGroup}>
                          <Pressable accessibilityRole="button" accessibilityLabel="Bản đồ" disabled={sendingWork}
                            style={({ pressed }) => [styles.referenceLink, pressed && styles.pressed]} onPress={openMap}>
                            <MaterialIcons name="map" size={22} color={colors.primaryDark} />
                            <Text style={[typography.labelLg, styles.title, styles.headerTextCol]}>Bản đồ nhiệm vụ</Text>
                            <MaterialIcons name="open-in-full" size={18} color={colors.secondary} />
                          </Pressable>
                          {isNewDiscovery ? null : referencePhotos}
                        </View>
                      ) : null}

                      {isNewDiscovery ? (
                        <View style={styles.pairRow}>
                          {(upperKind === 'SURVEY' ? surveyRow : discoveryRow) > 0 ? (
                            <Button appearance="warm" variant="text" title="Lỗi trước" disabled={photoBusy || flow.busy}
                              onPress={() => { void afterFieldsSaved(() => {
                                selectRow(selectedChoice);
                                (upperKind === 'SURVEY' ? setSurveyRow : setDiscoveryRow)((index) => index - 1);
                              }); }} />
                          ) : null}
                          <Text style={typography.labelSm}>{`Lỗi mới ${(upperKind === 'SURVEY' ? surveyRow : discoveryRow) + 1}`}</Text>
                          {pending || workDraft?.terminal ? (
                            <Button appearance="warm" variant="text" title="Lỗi tiếp theo" disabled={photoBusy || flow.busy}
                              onPress={() => { void afterFieldsSaved(() => {
                                selectRow(selectedChoice);
                                (upperKind === 'SURVEY' ? setSurveyRow : setDiscoveryRow)((index) => index + 1);
                              }); }} />
                          ) : null}
                        </View>
                      ) : null}

                      {fieldsLoaded && isNewDiscovery && !photoLocked && !repair ? (
                        <View style={styles.choiceRow}>
                          {DEFECT_TYPE_OPTIONS.map(({ code, label }) => (
                            <Pressable key={code} accessibilityRole="button" accessibilityLabel={label}
                              accessibilityState={{ selected: defectCode === code }} disabled={photoBusy || flow.busy}
                              style={[styles.pairBtn, styles.wrappedChoice, defectCode === code && styles.pairBtnSelected]}
                              onPress={() => updateFields({ defectCode: code, checklist: {}, fastTrackEnabled: false })}>
                              <Text style={[typography.labelSm, styles.pairBtnText]}>{label}</Text>
                            </Pressable>
                          ))}
                        </View>
                      ) : null}

                      {fieldsLoaded && measurementsAreOptional && !photoLocked && !repair ? (
                        <Button appearance="warm" variant="text"
                          title={showDiscoveryMeasurements ? 'Ẩn số đo sửa nhanh' : 'Đo và kiểm tra sửa nhanh'}
                          onPress={() => updateFields({ showDiscoveryMeasurements: !showDiscoveryMeasurements, fastTrackEnabled: false })} />
                      ) : null}

                      {fieldsLoaded && rowKey && !photoLocked && !repair && measurementFields.length > 0 ? (
                        <View style={isSurvey ? undefined : styles.measurementGroup}>
                          {!isSurvey ? <Text accessibilityRole="header" style={[typography.labelLg, styles.title]}>Số đo hiện trường</Text> : null}
                          {measurementFields.map(field => {
                            const issue = pinnedMeasurements?.issues[field];
                            const touched = touchedMeasurements?.scope === measurementScope && touchedMeasurements.fields[field];
                            const integer = isCrewR4IntegerMeasurement(field);
                            return <InputField key={field} appearance={isSurvey ? 'default' : 'warm'} containerStyle={isSurvey ? undefined : styles.formInput}
                              label={MEASUREMENT_LABELS[field]} value={fields[field] ?? ''}
                              keyboardType={integer ? 'number-pad' : 'decimal-pad'}
                              placeholder={isSurvey ? undefined : integer ? 'Nhập số nguyên dương' : 'Nhập số lớn hơn 0'}
                              error={touched && issue ? MEASUREMENT_ERRORS[issue] : undefined}
                              onBlur={() => setTouchedMeasurements(current => ({
                                scope: measurementScope,
                                fields: { ...(current?.scope === measurementScope ? current.fields : {}), [field]: true },
                              }))}
                              onChangeText={value => updateFields({ [field]: value })} />;
                          })}
                          {displayedVolume ? (
                            <Text style={[typography.caption, styles.readyValue]}>
                              Thể tích tính tự động: {displayedVolume} m³
                            </Text>
                          ) : null}
                        </View>
                      ) : null}

                      {fieldsLoaded && showMeasurements && fastTrackRule && rowKey && !photoLocked && !repair ? (
                        <FastTrackGroup style={isSurvey ? styles.prepList : styles.fastTrackCard}>
                          {!isSurvey && !measurementsAreOptional ? (
                            <Button appearance="warm" variant="text"
                              title={fastTrackExpanded ? 'Thu gọn điều kiện sửa nhanh' : fastTrackEnabled ? 'Xem điều kiện sửa nhanh đã chọn' : 'Xét điều kiện sửa nhanh'}
                              disabled={flow.busy || photoBusy || sendingWork}
                              onPress={() => setFastTrackDisclosure({ scope: measurementScope, expanded: !fastTrackExpanded })} />
                          ) : null}
                          {fastTrackExpanded ? (
                            <>
                              {checkIds.map(checkId => {
                                if (!Object.hasOwn(FAST_TRACK_CHECK_LABELS, checkId)) return null;
                                const label = FAST_TRACK_CHECK_LABELS[checkId];
                                const checked = checklist[checkId] === true;
                                const disabled = flow.busy || photoBusy || sendingWork;
                                return (
                                  <Pressable key={checkId} accessibilityRole="checkbox" accessibilityLabel={label}
                                    accessibilityState={{ checked, disabled }} disabled={disabled}
                                    style={({ pressed }) => [styles.fastTrackCheckbox, checked && styles.pairBtnSelected, pressed && styles.pressed]}
                                    onPress={() => updateFields({ checklist: { ...checklist, [checkId]: !checked } })}>
                                    <MaterialIcons name={checked ? 'check-box' : 'check-box-outline-blank'}
                                      size={24} color={checked ? colors.accentText : colors.muted} />
                                    <Text style={[typography.bodyMd, styles.factValue, styles.headerTextCol]}>{label}</Text>
                                  </Pressable>
                                );
                              })}
                              {checkIds.some(id => !Object.hasOwn(FAST_TRACK_CHECK_LABELS, id)) ? (
                                <Text style={[typography.caption, styles.muted]}>
                                  Có điều kiện sửa nhanh chưa có hướng dẫn. Hỏi người phụ trách trước khi xác nhận.
                                </Text>
                              ) : null}
                              <Text style={[typography.caption, fastTrackPreview?.eligible ? styles.readyValue : styles.muted]}>
                                {fastTrackPreview?.eligible ? 'Đủ điều kiện sửa nhanh theo chính sách của nhiệm vụ.'
                                  : fastTrackPreview ? 'Chưa đủ điều kiện sửa nhanh. Có thể tiếp tục ghi nhận thông thường.'
                                  : 'Nhập đủ số đo và lưu ảnh hiện trường để kiểm tra điều kiện sửa nhanh.'}
                              </Text>
                              {fastTrackPreview?.eligible ? (
                                <Button appearance="warm" variant="secondary"
                                  title={fastTrackEnabled ? 'Đang chọn Sửa nhanh (dùng lại ảnh trước)' : 'Chuyển sang Sửa nhanh tại chỗ'}
                                  onPress={() => updateFields({ fastTrackEnabled: !fastTrackEnabled })} />
                              ) : null}
                            </>
                          ) : null}
                        </FastTrackGroup>
                      ) : null}

                      {fieldsLoaded && upperKind === 'FIELD' && isVerification && !photoLocked ? (
                        <View style={styles.outcomes} testID="crew-field-outcomes">
                          <Text accessibilityRole="header" style={[typography.labelLg, styles.title, styles.outcomeHeading]}>Kết luận xác minh</Text>
                          {([
                            ['CONFIRMED', 'Có lỗi'],
                            ['NO_DEFECT', 'Không có lỗi'],
                            ['INSUFFICIENT', 'Chưa đủ dữ liệu'],
                          ] as const).map(([val, lbl]) => (
                            <Pressable
                              key={val}
                              accessibilityRole="radio"
                              accessibilityLabel={lbl}
                              accessibilityState={{ checked: fieldOutcome === val, disabled: photoBusy || flow.busy || sendingWork }}
                              disabled={photoBusy || flow.busy || sendingWork}
                              style={({ pressed }) => [styles.outcome, fieldOutcome === val && styles.pairBtnSelected, pressed && styles.pressed]}
                              onPress={() => updateFields({ fieldOutcome: val })}
                            >
                              <MaterialIcons name={fieldOutcome === val ? 'radio-button-checked' : 'radio-button-unchecked'}
                                size={22} color={fieldOutcome === val ? colors.accentText : colors.secondary} />
                              <Text style={[typography.bodyMd, styles.pairBtnText, styles.headerTextCol]}>{lbl}</Text>
                            </Pressable>
                          ))}
                        </View>
                      ) : null}

                      {readingWorkDraft ? (
                        <ActivityIndicator color={colors.secondary} accessibilityLabel="Đang đọc hồ sơ trên máy" />
                      ) : rowKey ? (
                        <View style={isSurvey ? styles.photoPanel : styles.workPhotoSection}
                          testID={isSurvey ? undefined : 'crew-work-photo-section'}
                          onLayout={isSurvey && !showSurveyPhotoGrid ? undefined : ({ nativeEvent }) => setWorkPhotoGridWidth(nativeEvent.layout.width)}>
                          <View style={styles.photoHeading}>
                            <Text accessibilityRole="header" style={[typography.titleMd, styles.title, styles.headerTextCol]}>
                              {isSurvey ? 'Ảnh hiện trường' : `Ảnh ${beforePhotoLabel}`}
                            </Text>
                            {!isSurvey ? <Text style={[typography.labelSm, styles.title]}>{beforePhotos.length}/{beforeMax}</Text> : null}
                          </View>
                           {!isSurvey || showSurveyPhotoGrid ? (
                             <CrewWorkPhotoGrid photos={beforePhotos} images={workThumbnails} phaseLabel={beforePhotoLabel}
                               gridWidth={workPhotoGridWidth} disabled={sendingWork || flow.busy || photoBusy}
                               onPreview={!isSurvey || flow.uploadWorkPhoto ? openWorkPhoto : undefined} photoProgress={activePhotoProgress}
                               onUpload={flow.uploadWorkPhoto && !photoLocked ? uploadPhoto : undefined}
                               uploadDisabled={!online || !photoActionsReady} manualUploads={rowPhotoUploads} />
                           ) : null}
                          {repair || photoLocked ? (
                            <Text style={[typography.caption, styles.muted]}>
                              {repair || legacyRepair ? 'Ảnh trước sửa đã khóa' : 'Ảnh hiện trường đã lưu'}{isSurvey ? ` (${beforePhotos.length}/${beforeMax})` : ''}
                            </Text>
                          ) : (
                            <Button
                              appearance="warm" variant="secondary"
                              icon={<MaterialIcons name="photo-camera" size={19} color={colors.accentText} />}
                              style={!isSurvey && beforePhotos.length > 0 ? styles.addWorkPhoto : undefined}
                              title={isSurvey ? (repairMode ? 'Thêm ảnh trước sửa' : 'Thêm ảnh hiện trường') + ` (${beforePhotos.length}/${beforeMax})`
                                : beforePhotos.length < beforeMax ? 'Chụp thêm' : 'Đã đủ ảnh'}
                              disabled={!canCaptureBefore || !flow.captureWorkPhoto}
                              onPress={() => openCamera('before')}
                            />
                          )}
                          {repairMode && !repair && !photoLocked ? (
                            <Button
                              appearance="warm" variant="secondary" title="Xác nhận ảnh trước sửa"
                              disabled={!photoActionsReady || !flow.confirmBeforePhotos || beforePhotos.length < 3 ||
                                beforePhotos.length > beforeMax || (repairMode === 'FAST_TRACK' && !fastTrackPreview?.canStart)}
                              onPress={confirmBefore}
                            />
                          ) : null}
                          {repair && !repair.completedAt && !photoLocked ? (
                            <Button
                              appearance="warm" variant="secondary" title="Đánh dấu đã sửa xong"
                              disabled={!photoActionsReady || !flow.completeRepair}
                              onPress={markRepairCompleted}
                            />
                          ) : null}
                           {(!isSurvey || showSurveyPhotoGrid) && (repair?.completedAt || afterPhotos.length > 0) ? <>
                            <View style={styles.photoHeading}>
                              <Text accessibilityRole="header" style={[typography.titleMd, styles.title, styles.headerTextCol]}>Ảnh sau sửa</Text>
                              <Text style={[typography.labelSm, styles.title]}>{afterPhotos.length}/{afterMax}</Text>
                            </View>
                             <CrewWorkPhotoGrid photos={afterPhotos} images={workThumbnails} phaseLabel="sau sửa"
                               gridWidth={workPhotoGridWidth} disabled={sendingWork || flow.busy || photoBusy}
                               onPreview={!isSurvey || flow.uploadWorkPhoto ? openWorkPhoto : undefined} photoProgress={activePhotoProgress}
                               onUpload={flow.uploadWorkPhoto && !photoLocked ? uploadPhoto : undefined}
                               uploadDisabled={!online || !photoActionsReady} manualUploads={rowPhotoUploads} />
                          </> : null}
                          {repair?.completedAt && !photoLocked ? (
                            <Button
                              appearance="warm" variant="secondary"
                              icon={<MaterialIcons name="photo-camera" size={19} color={colors.accentText} />}
                              style={!isSurvey && afterPhotos.length > 0 ? styles.addWorkPhoto : undefined}
                              title={isSurvey ? `Thêm ảnh sau sửa (${afterPhotos.length}/${afterMax})`
                                : afterPhotos.length < afterMax ? 'Chụp thêm ảnh sau sửa' : 'Đã đủ ảnh sau sửa'}
                              disabled={!canCaptureAfter || !flow.captureWorkPhoto}
                              onPress={() => openCamera('after')}
                            />
                          ) : null}
                          {photoLocked && afterPhotos.length ? (
                            <Text style={[typography.caption, styles.muted]}>Ảnh sau sửa đã lưu{isSurvey ? ` (${afterPhotos.length}/${afterMax})` : ''}</Text>
                          ) : null}
                          {thumbnailDecoder}
                          {isSurvey && !photoLocked && flow.removeWorkPhoto && !!workDraft?.captures.length ? (
                            <View style={styles.choiceRow}>
                              {!repair ? beforePhotos.map((photo, index) => (
                                <Button key={photo.captureOriginId} appearance="warm" variant="text"
                                  title={'Bỏ ảnh ' + (repairMode ? 'trước ' : '') + (index + 1)}
                                  disabled={!photoActionsReady} onPress={() => removePhoto(photo.captureOriginId)} />
                              )) : null}
                              {afterPhotos.map((photo, index) => (
                                <Button key={photo.captureOriginId} appearance="warm" variant="text"
                                  title={'Bỏ ảnh sau ' + (index + 1)}
                                  disabled={!photoActionsReady} onPress={() => removePhoto(photo.captureOriginId)} />
                              ))}
                            </View>
                          ) : null}
                          {flow.readWorkPhotoPreview && !!surveyCaptures?.length ? (
                            surveyPhoto && !sendingWork ? (
                              <>
                                <Text style={[typography.caption, styles.muted]}>{surveyPhotoLabel}</Text>
                                <CrewLocalPhotoPreview key={surveyPhoto.evidence.captureOriginId} read={flow.readWorkPhotoPreview} rowKey={rowKey}
                                  captureOriginId={surveyPhoto.evidence.captureOriginId} label={surveyPhotoLabel}
                                  onClose={() => setPhotoPreview(null)} />
                                {surveyCaptures.length > 1 ? (
                                  <View style={styles.choiceRow}>
                                    <Button appearance="warm" variant="text" title="Ảnh liền trước" disabled={photoBusy || surveyPhotoIndex === 0}
                                      onPress={() => viewSurveyPhoto(surveyPhotoIndex - 1)} />
                                    <Button appearance="warm" variant="text" title="Ảnh kế tiếp" disabled={photoBusy || surveyPhotoIndex === surveyCaptures.length - 1}
                                      onPress={() => viewSurveyPhoto(surveyPhotoIndex + 1)} />
                                  </View>
                                ) : null}
                              </>
                            ) : !flow.uploadWorkPhoto ? (
                              <Button appearance="warm" variant="text" title="Xem ảnh hiện trường"
                                disabled={sendingWork || photoBusy} onPress={() => viewSurveyPhoto(0)} />
                            ) : null
                          ) : null}
                        </View>
                      ) : null}

                      {blockedNormalPhoto || warnNormalPhoto ? (
                        <Text accessibilityRole="alert" style={[typography.caption, blockedNormalPhoto ? styles.errorText : styles.muted]}>
                          {blockedNormalPhoto ? 'Ảnh sau sửa cách điểm giao hơn 120 m.' : 'Ảnh sau sửa cách điểm giao trên 60 m. PM sẽ nhận cảnh báo khi nộp.'}
                        </Text>
                      ) : null}

                      {fieldsLoaded && !photoLocked ? (
                        <InputField appearance="warm" containerStyle={styles.formInput} label="Ghi chú hiện trường"
                          value={note} onChangeText={(value) => updateFields({ note: value.slice(0, 1000) })} placeholder="Tùy chọn" />
                      ) : null}

                      {workspaceError ? (
                        <Text style={[typography.caption, styles.errorText]} accessibilityRole="alert">
                          {workspaceError}
                        </Text>
                      ) : null}
                      {recoveringCapture ? (
                        <Button appearance="warm" variant="secondary" title="Đọc lại hồ sơ trên máy"
                          disabled={flow.busy || photoBusy} onPress={() => {
                            setWorkspaceError(null);
                            setDraftReadRevision((revision) => revision + 1);
                          }} />
                      ) : null}
                      {workProgress}
                      {submissionError && !rejected ? (
                        <Text accessibilityRole={verificationPending ? undefined : 'alert'} accessibilityLiveRegion="polite"
                          style={[typography.caption, verificationPending ? styles.muted : styles.errorText]}>
                          {submissionError.message}
                        </Text>
                      ) : null}

                      {legacyRepair ? (
                        <Text style={[typography.caption, styles.errorText]} accessibilityRole="alert">
                          Hồ sơ cũ đã có ảnh sau sửa. Bản gốc được giữ chỉ đọc. Báo trưởng nhóm để đối soát.
                        </Text>
                      ) : rejected ? (
                        <>
                          <Text style={[typography.caption, styles.errorText]} accessibilityRole="alert">
                            {'Máy chủ đã từ chối hồ sơ. ' + (rejectionReason ? rejectionReason + ' ' : '') + 'Bản gốc được giữ chỉ đọc.'}
                          </Text>
                          {incidentCandidate && flow.reportIncident ? (
                            <Button appearance="warm" variant="secondary" title="Kiểm tra ảnh trước và báo sự cố"
                              disabled={flow.busy || sendingWork || conditionBusy}
                              onPress={() => { void flow.reportIncident?.(rowKey); }} />
                          ) : null}
                          {canRecoverOriginal ? (
                            <Button appearance="warm" variant="secondary" title="Kiểm tra lại bộ ảnh gốc"
                              disabled={flow.busy || sendingWork || conditionBusy}
                              onPress={() => { void handleSubmitWorkspace({ recoverIncidentOriginal: true }); }} />
                          ) : null}
                          {submissionError && submissionError.code !== rejected.code ? (
                            <Text accessibilityRole="alert" style={[typography.caption, styles.errorText]}>{submissionError.message}</Text>
                          ) : null}
                        </>
                      ) : rowKey ? (
                        <>
                          {fieldsLoaded && !pending && !repair && requiresPinnedMeasurements && !pinnedMeasurements ? (
                            <Text accessibilityLiveRegion="polite" style={[typography.caption, styles.errorText]}>{pinnedMeasurementError}</Text>
                          ) : null}
                          <Button
                            appearance="warm" variant="primary"
                            title={verificationPending || submissionError?.code.startsWith('crew_r4_upload_completion_')
                              ? 'Tiếp tục kiểm tra' : pending ? 'Gửi lại hồ sơ đã lưu' : isNewDiscovery ? 'Gửi ghi nhận' : 'Gửi hồ sơ'}
                            disabled={sendingWork || flow.busy || photoBusy || recoveringCapture || !fieldsLoaded || !workDraft || !!workDraft.terminal ||
                              (!pending && (beforePhotos.length < 3 || (upperKind === 'FIELD' && isVerification && !fieldOutcome) ||
                                (!repair && !!pinnedMeasurementError) ||
                                (repairMode && (!repair?.completedAt || afterPhotos.length < 3)) || blockedNormalPhoto))}
                            onPress={() => { void handleSubmitWorkspace(); }}
                          />
                          {canConfirmLostBefore ? (
                            <Button appearance="warm" variant="secondary" title="Xác nhận hủy phiên tải ảnh trước đã mất"
                              disabled={flow.busy || sendingWork || conditionBusy || photoBusy}
                              onPress={() => { void handleSubmitWorkspace({ allowLockedBeforeCancellation: true }); }} />
                          ) : null}
                        </>
                      ) : null}
                      {fieldWorkspace ? <Button appearance="warm" variant="text"
                        title={isNewDiscovery ? 'Về điểm xác minh' : 'Báo lỗi mới'}
                        disabled={flow.busy || photoBusy || sendingWork}
                        onPress={() => { void afterFieldsSaved(() => {
                          setOpenReferenceScope(null);
                          if (isNewDiscovery) {
                            const previousPoint = fieldReturnPoint.current;
                            selectRow(previousPoint?.scope === referenceScope ? previousPoint.key : '');
                          } else {
                            fieldReturnPoint.current = { scope: referenceScope, key: selectedChoice };
                            selectRow('new-defect');
                          }
                        }); }} /> : null}
                    </View>
                  ) : null}
                  {!workspaceOpen && sendingWork ? workProgress : null}
                  <View style={styles.pairRow}>
                    {!fieldWorkspace ? <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Bản đồ"
                      accessibilityState={{ disabled: sendingWork }}
                      disabled={sendingWork}
                      style={({ pressed }) => [styles.pairBtn, pressed && styles.pressed]}
                      onPress={openMap}
                    >
                      <MaterialIcons name="map" size={18} color={colors.neutral} />
                      <Text style={[typography.labelLg, styles.pairBtnText]}>Bản đồ</Text>
                     </Pressable> : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Nhật ký"
                      accessibilityState={{ disabled: sendingWork }}
                      disabled={sendingWork}
                      style={({ pressed }) => [styles.pairBtn, pressed && styles.pressed]}
                      onPress={toggleTimeline}
                    >
                      <MaterialIcons name="schedule" size={18} color={colors.neutral} />
                      <Text style={[typography.labelLg, styles.pairBtnText]}>Nhật ký</Text>
                    </Pressable>
                  </View>
                  {upperKind === 'SURVEY' || upperKind === 'MEASURE' || (['FIELD', 'NORMAL'].includes(upperKind) && workspaceOpen) ? (
                    <Button
                      appearance="warm"
                      variant="text"
                      title={upperKind === 'FIELD' ? 'Kết thúc xác minh hiện trường' : upperKind === 'NORMAL' ? 'Nộp kết quả sửa chữa' : upperKind === 'MEASURE' ? 'Kết thúc nhiệm vụ đo kiểm' :
                        surveyRow || progress?.receivedIds.length || workDraft?.terminal
                          ? 'Kết thúc chuyến khảo sát' : 'Kết thúc chuyến không phát hiện lỗi'}
                      disabled={sendingWork || flow.busy || photoBusy || conditionBusy || recoveringCapture || incidentsOpen || !!pending || (!!workDraft?.captures.length && !workDraft.terminal) ||
                        !online || (upperKind === 'FIELD' && (!progress || pointChoices.length > 0))}
                      onPress={() => {
                        void afterFieldsSaved(() => {
                          setPhotoPreview(null);
                          setSubmissionProgress(null);
                          setWorkAction('finish');
                          void flow.finishWork().finally(() => setWorkAction(null));
                        });
                      }}
                    />
                  ) : null}
                </>
              ) : null}

              {primaryAction?.kind === 'sync_queue' ? (
                <>
                  <Button
                    appearance="warm"
                    variant="primary"
                    title={primaryAction.label}
                    onPress={() => {
                      onClose?.();
                      router.push(CREW_SYNC);
                    }}
                  />
                  <Button
                    appearance="warm"
                    variant="secondary"
                    title="Xem nhật ký"
                    onPress={toggleTimeline}
                  />
                </>
              ) : null}

              {primaryAction?.kind === 'timeline' ? (
                <Button
                  appearance="warm"
                  variant="secondary"
                  title={timelineOpen ? 'Đóng nhật ký' : 'Xem nhật ký'}
                  disabled={sendingWork}
                  onPress={toggleTimeline}
                />
              ) : null}
              {recoveryNotice ? <Text accessibilityRole="alert" style={[typography.caption, styles.muted]}>
                Hồ sơ đã lưu thuộc gói khác. Kiểm tra phân công hiện tại trước khi tiếp tục.
              </Text> : null}
              {flow.access === 'offline' ? (
                <Button appearance="warm" variant="text" title="Kiểm tra lại kết nối"
                  disabled={flow.busy || sendingWork || photoBusy} onPress={() => { void flow.refresh(); }} />
              ) : null}
              {flow.readSubmittedPhotos && flow.readSubmittedPhotoPreview && submittedPhotosAvailable ? (
                <>
                  <Button appearance="warm" variant="text" title={submittedPhotosScope === submittedScope ? 'Đóng ảnh hồ sơ' : 'Xem ảnh hồ sơ trên máy'}
                    onPress={() => setSubmittedPhotosScope((previous) => previous === submittedScope ? null : submittedScope)} />
                  {submittedPhotosScope === submittedScope ? <CrewSubmittedPhotos key={submittedScope} scope={submittedScope} load={flow.readSubmittedPhotos}
                    read={flow.readSubmittedPhotoPreview} /> : null}
                </>
              ) : null}
            </View>

            {/* Inline timeline matching RoadGuard-Crew-Preview-390.html line 2930 */}
            {timelineOpen ? (
              <View style={styles.subPanel}>
                <Text style={[typography.labelLg, styles.title]}>Nhật ký thực hiện</Text>
                {buildTimelineSteps(detail, flow.bundleRecord, readback).map(({ label, at }) => (
                  <View key={label} style={styles.timelineRow}>
                    <View style={styles.timelineDot} />
                    <View style={styles.headerTextCol}>
                      <Text style={[typography.bodyMd, styles.factValue]}>{label}</Text>
                      {at && Number.isFinite(Date.parse(at)) ? <Text style={[typography.caption, styles.muted]}>{formatDateTimeVn(at)}</Text> : null}
                    </View>
                  </View>
                ))}
                {readback ? <>
                  <Text style={[typography.labelLg, styles.title]}>Kết quả vòng {readback.round}</Text>
                  <Text style={[typography.bodyMd, styles.muted]}>{readback.receivedIds.length} kết quả máy chủ đã nhận</Text>
                  {readback.pendingDefectIds.length > 0 ? <Text style={[typography.caption, styles.muted]}>{readback.pendingDefectIds.length} lỗi còn chờ kết quả</Text> : null}
                  {readback.pendingVerificationTargetIds.length > 0 ? <Text style={[typography.caption, styles.muted]}>{readback.pendingVerificationTargetIds.length} điểm còn chờ xác minh</Text> : null}
                  {readback.reworkDefectIds.length > 0 ? <Text style={[typography.caption, styles.muted]}>{readback.reworkDefectIds.length} lỗi cần làm lại</Text> : null}
                  {readback.nextRound != null && readback.nextEndsAt ? <Text style={[typography.caption, styles.muted]}>
                    Hạn vòng {readback.nextRound} · {formatDateTimeVn(readback.nextEndsAt)}
                  </Text> : null}
                  {(readback.batches ?? []).flatMap(batch => batch.receipts.map(receipt => {
                    const label = receipt.status === 'ACCEPTED' ? 'Máy chủ đã nhận kết quả'
                      : receipt.status === 'RETRY' ? 'Máy chủ yêu cầu thử lại' : 'Máy chủ từ chối kết quả';
                    const reason = receiptMeasurementReason(receipt) ?? (receipt.code && Object.hasOwn(REJECTION_REASON_LABELS, receipt.code)
                      ? REJECTION_REASON_LABELS[receipt.code] : null);
                    return <View key={`${batch.batchId}:${receipt.clientResultId}`} style={styles.timelineRow}>
                      <MaterialIcons name={receipt.status === 'ACCEPTED' ? 'check-circle' : 'info-outline'} size={18} color={colors.secondary} />
                      <View style={styles.headerTextCol}>
                        <Text style={[typography.bodyMd, styles.factValue]}>{label}</Text>
                        {receipt.timing?.receivedAt ? <Text style={[typography.caption, styles.muted]}>{formatDateTimeVn(receipt.timing.receivedAt)}</Text> : null}
                        {reason ? <Text style={[typography.caption, styles.muted]}>{reason}</Text> : null}
                      </View>
                    </View>;
                  }))}
                </> : flow.busy ? <Text style={[typography.caption, styles.muted]}>{sendingWork ? 'Sẽ đọc lại tiến trình sau khi gửi.' : 'Đang đọc tiến trình…'}</Text>
                  : <Text style={[typography.caption, styles.muted]}>{online ? 'Chưa đọc được tiến trình từ máy chủ.' : 'Kết nối mạng để đọc tiến trình từ máy chủ.'}</Text>}
                <Button appearance="warm" variant="text" title="Đọc lại tiến trình"
                  disabled={!online || flow.busy || sendingWork} onPress={() => { void flow.loadProgress?.(); }} />
              </View>
            ) : null}
          </Card>
        </>
      ) : null}
    </View>
  );

  return <CrewTaskDetailFrame presentation={presentation} reduceMotion={reduceMotion} codeLabel={codeLabel}
    onClose={onClose ? () => { void afterFieldsSaved(onClose); } : undefined}
    foreground={foreground} onForegroundClose={closeForeground}>
    {body}
  </CrewTaskDetailFrame>;
}

export function CrewInspectionTaskReadPanel({
  projectId, taskId, assignmentId, presentation = 'screen', reduceMotion, onClose,
}: Pick<CrewR4TaskWorkflowPanelProps, 'projectId' | 'taskId' | 'presentation' | 'reduceMotion' | 'onClose'> & { assignmentId?: string }) {
  const auth = useAuthStore(state => state);
  const owner = auth.user?.role_code === RoleCode.REPAIR_CREW ? currentQueueIdentity() : null;
  const enabled = owner?.role === RoleCode.REPAIR_CREW && isCrewResourceId(projectId) && isCrewResourceId(taskId)
    && (assignmentId === undefined || isCrewResourceId(assignmentId));
  const query = useQuery({
    queryKey: ['crew-inspection-task', owner?.scope, owner?.environment, projectId, taskId, assignmentId],
    enabled,
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
    queryFn: async ({ signal }) => {
      if (!enabled || !owner || !sameQueueIdentity(owner)) throw Error('crew_task_read_superseded');
      if (!detectCrewR4Online()) throw Error('crew_inspection_detail_offline');
      signal.throwIfAborted();
      let sessionChanged = false;
      const unsubscribe = useAuthStore.subscribe(() => {
        if (!sameQueueIdentity(owner)) sessionChanged = true;
      });
      try {
        // This read does not change the authority of stored R4 recovery data.
        const { data, etag } = await getFieldInspectionTaskDetailReal(projectId, taskId, signal, { trackAssignmentEnd: false });
        signal.throwIfAborted();
        if (sessionChanged || !sameQueueIdentity(owner)) throw Error('crew_task_read_superseded');
        if (!/^"[A-Za-z0-9+/]{11}="$/.test(etag)) throw Error('crew_version_or_identity_invalid');
        validateCrewTaskDetail(data, etag, projectId, taskId, owner.actor);
        if (!isCrewResourceId(data.assignmentId) ||
            (assignmentId && data.assignmentId.toLowerCase() !== assignmentId.toLowerCase())) {
          throw Error('field_assignment_reassigned');
        }
        return data;
      } finally {
        unsubscribe();
      }
    },
  });
  const current = !!owner && sameQueueIdentity(owner);
  const detail = enabled && current && !query.isError ? query.data : undefined;
  const fieldScope = detail && isFieldPointParent(detail) && isCrewResourceId(detail.assignmentId)
    ? { projectId: detail.projectId, taskId: detail.id, assignmentId: detail.assignmentId } : null;
  const kind = crewTaskKindPresentation({ rawMode: detail?.mode ?? '', title: '' });
  const storedTaskCode = readCrewTaskCode(detail?.taskCode);
  const codeLabel = storedTaskCode ? displayCode(storedTaskCode, { prefix: 'FIELD' }) : kind.title;
  const failure = classifyCrewR4Error(query.error);
  const readError = !enabled || !current ? owner ? 'Thiếu thông tin để mở nhiệm vụ.' : 'Vui lòng đăng nhập bằng tài khoản đội sửa chữa.'
    : query.error?.message === 'crew_inspection_detail_offline' ? 'Cần kết nối mạng để tải chi tiết nhiệm vụ.'
      : query.error?.message === 'field_assignment_reassigned' ? 'Phân công vừa thay đổi. Quay lại danh sách để tải lại.'
        : failure.status === 401 ? 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.'
          : failure.status === 403 ? 'Bạn không có quyền hoặc không còn được giao nhiệm vụ này.'
            : failure.status === 404 ? 'Không tìm thấy nhiệm vụ trong phạm vi của bạn.'
              : failure.status === 503 ? failure.message : 'Không tải được dữ liệu nhiệm vụ. Vui lòng thử lại.';

  return <CrewTaskDetailFrame presentation={presentation} reduceMotion={reduceMotion} codeLabel={codeLabel} onClose={onClose}>
    <View style={styles.bodyWrap}>
      {detail ? <Card style={[styles.card, presentation === 'sheet' && styles.sheetBody]}>
        <View style={styles.assignmentHeader}>
          <View style={styles.glyphBox}><MaterialIcons name={kind.icon} size={22} color={colors.primaryDark} /></View>
          <View style={styles.headerTextCol}>
            {presentation !== 'sheet' && codeLabel !== kind.title ? <Text style={[typography.caption, styles.muted]}>{codeLabel}</Text> : null}
            <Text style={[typography.titleMd, styles.title]}>{kind.title}</Text>
            {!detail.mode ? <Text style={[typography.caption, styles.muted]}>{kind.label}</Text> : null}
          </View>
        </View>
        <View style={styles.factsBox}>
          <View style={styles.factRow}>
            <Text style={[typography.bodyMd, styles.muted]}>Trạng thái</Text>
            <CrewTaskStatus status={detail.status ?? ''} label={r4StateLabel(detail.status ?? '', 'Chưa xác định trạng thái')} />
          </View>
          <View style={styles.factRow}>
            <Text style={[typography.bodyMd, styles.muted]}>Hạn nộp</Text>
            <Text style={[typography.bodyMd, styles.factValue]}>{formatDateTimeVn(detail.dueAt)}</Text>
          </View>
        </View>
      </Card> : enabled && current && query.isPending ? <Card style={styles.card}>
        <View style={styles.row}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[typography.bodyMd, styles.muted]} accessibilityLiveRegion="polite">Đang tải thông tin nhiệm vụ…</Text>
        </View>
      </Card> : <Card style={[styles.card, styles.errorCard]}>
        <Text style={[typography.bodyMd, styles.errorText]} accessibilityLiveRegion="polite">{readError}</Text>
        {enabled && current && ![401, 403, 404].includes(failure.status ?? 0)
          && query.error?.message !== 'field_assignment_reassigned' ?
          <Button appearance="warm" variant="secondary" title="Thử lại" loading={query.isFetching}
            disabled={query.isFetching} onPress={() => { if (owner && sameQueueIdentity(owner)) void query.refetch(); }} /> : null}
      </Card>}
      {owner && detail && !fieldScope && detail.repairContext ? (() => {
        const { CrewBoundRepair } = require('./CrewBoundRepair') as typeof import('./CrewBoundRepair');
        return <CrewBoundRepair owner={owner} task={detail} refreshParent={query.refetch} />;
      })() : null}
      {owner && detail && fieldScope ? <CrewFieldPointWorkflow
        key={JSON.stringify([owner.partition, owner.scope, fieldScope.projectId, fieldScope.taskId, fieldScope.assignmentId])}
        owner={owner} scope={fieldScope} task={detail} refreshParent={query.refetch} /> : null}
      {owner && enabled && current && failure.status === 403 && <CrewFieldParentRejectionRecovery
        key={JSON.stringify([owner.partition, owner.scope, projectId, taskId])}
        owner={owner} projectId={projectId} taskId={taskId} />}
    </View>
  </CrewTaskDetailFrame>;
}

function CrewTaskDetailFrame({ children, presentation, reduceMotion, codeLabel, onClose, foreground, onForegroundClose }:
  Pick<CrewR4TaskWorkflowPanelProps, 'presentation' | 'reduceMotion' | 'onClose'> & {
    children: React.ReactNode;
    codeLabel: string;
    foreground?: React.ReactNode;
    onForegroundClose?: () => void;
  }) {
  const { bottom: bottomInset } = useSafeAreaInsets();
  if (presentation === 'sheet') {
    return (
      <Modal visible transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={foreground ? onForegroundClose : onClose}>
        <View style={styles.modalBackdrop}>
          <KeyboardAvoidingView style={styles.modalContent} behavior={Platform.OS === 'android' ? 'height' : undefined}
            accessibilityElementsHidden={!!foreground} importantForAccessibility={foreground ? 'no-hide-descendants' : 'auto'}>
            <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={onClose} />
            <View style={[styles.sheetContainer, { marginBottom: Math.max(bottomInset, spacing.sm) }]} accessibilityViewIsModal>
              <View style={styles.sheetTopBar}>
                <Text accessibilityRole="header" style={[typography.titleLg, styles.title]}>{codeLabel}</Text>
                {onClose ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Đóng chi tiết nhiệm vụ"
                    style={styles.sheetCloseBtn}
                    onPress={onClose}
                  >
                    <MaterialIcons name="close" size={22} color={colors.neutral} />
                  </Pressable>
                ) : null}
              </View>
              <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled"
                keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
                contentContainerStyle={styles.sheetScroll}>
                {children}
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
          {foreground ? <View style={styles.foreground} accessibilityViewIsModal>{foreground}</View> : null}
        </View>
      </Modal>
    );
  }

  return (
    <><SafeAreaScreen
      appearance="crew"
      scroll
      keyboardAware
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
      header={<AppHeader subtitle={codeLabel} showBack fallbackRoute="/(crew)/tasks" />}
    >
      {children}
    </SafeAreaScreen>
    {foreground ? <Modal visible animationType="none" onRequestClose={onForegroundClose}>{foreground}</Modal> : null}</>
  );
}

const styles = StyleSheet.create({
  camera: { flex: 1, overflow: 'hidden' },
  cameraScreen: { flex: 1, backgroundColor: colors.neutral },
  cameraHeader: { alignItems: 'flex-start', paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay },
  modalContent: { flex: 1, justifyContent: 'flex-end' },
  foreground: { ...StyleSheet.absoluteFill, backgroundColor: colors.background },
  flashButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, backgroundColor: colors.neutral },
  flashOn: { backgroundColor: colors.primary },
  flashDisabled: { opacity: 0.6 },
  photoPanel: { padding: spacing.sm, gap: spacing.sm, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  referencePreview: { flex: 1, padding: spacing.md, gap: spacing.sm },
  referencePreviewImage: { flex: 1, width: '100%' },
  localPhotoImage: { width: '100%', height: 260 },
  localPhotoFrame: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceAlt },
  localPhotoLoading: { opacity: 0 },
  workPhotoScreen: { flex: 1, backgroundColor: colors.background },
  workPhotoScreenContent: { padding: spacing.md, gap: spacing.sm },
  bodyWrap: { gap: spacing.sm },
  card: { gap: spacing.sm, marginBottom: spacing.md },
  sheetBody: { padding: 0, borderWidth: 0, borderRadius: 0, shadowOpacity: 0, elevation: 0, marginBottom: 0 },
  errorCard: { borderLeftWidth: 3, borderLeftColor: colors.error },
  noticeCard: { borderLeftWidth: 3, borderLeftColor: colors.primary },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  assignmentHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 13, backgroundColor: colors.accentSubtle, borderRadius: 16 },
  glyphBox: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: colors.neutral, flexShrink: 1 },
  muted: { color: colors.secondary },
  errorText: { color: colors.error, flex: 1 },
  noticeText: { color: colors.neutral },
  factsBox: { gap: 0, paddingVertical: 1, borderBottomWidth: 1, borderBottomColor: colors.border },
  factRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 9, borderTopWidth: 1, borderTopColor: colors.border },
  factValue: { color: colors.neutral, flexShrink: 1, fontFamily: 'Roboto-Medium' },
  lateValue: { color: colors.error, fontFamily: 'Roboto-Medium' },
  readyValue: { color: colors.success },
  pendingValue: { color: colors.primaryDark },
  referenceLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 56,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  prepList: {
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  prepRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actionsWrap: { gap: spacing.sm, marginTop: spacing.xs },
  pairRow: { flexDirection: 'row', gap: spacing.sm },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  workspaceGroup: { gap: spacing.xs, paddingVertical: spacing.xs },
  fieldWorkspace: { gap: spacing.sm, paddingVertical: spacing.xs },
  outcomes: { flexDirection: 'column', gap: spacing.xs, paddingVertical: spacing.xs },
  outcomeHeading: { marginBottom: spacing.xs },
  outcome: {
    flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  workPhotoSection: { gap: spacing.sm, paddingVertical: spacing.xs },
  submittedPhotoRound: { gap: spacing.sm },
  submittedPhotoGroup: { gap: spacing.xs },
  photoHeading: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: WORK_PHOTO_GAP },
  photoTileColumn: { width: '31%', minWidth: 48 },
  photoTileInColumn: { width: '100%' },
  photoUploadControl: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.xs, paddingVertical: spacing.xs },
  photoUploadText: { ...typography.labelSm, textAlign: 'center', color: colors.accentText },
  photoTile: {
    width: '31%', height: 74, minWidth: 48, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceAlt,
  },
  photoTileImage: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  photoProgressOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.overlay },
  photoProgressBadge: {
    maxWidth: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: spacing.xs, paddingVertical: 2, gap: 2, borderRadius: radius.sm, backgroundColor: colors.primary,
  },
  photoProgressText: { ...typography.labelSm, flexShrink: 1, textAlign: 'center', color: colors.onPrimary, fontVariant: ['tabular-nums'] },
  photoTileBadge: {
    position: 'absolute', bottom: spacing.xs, left: spacing.xs, minWidth: 20, alignItems: 'center',
    paddingHorizontal: spacing.xs, borderRadius: radius.full, backgroundColor: colors.surface,
  },
  addWorkPhoto: { marginTop: spacing.xs },
  thumbnailDecoder: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
  pairBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
  },
  pairBtnText: { color: colors.neutral },
  wrappedChoice: { flexBasis: '45%', minWidth: 96 },
  pairBtnSelected: { borderColor: colors.primary, backgroundColor: colors.accentSoft },
  declineBox: { gap: spacing.sm, paddingTop: spacing.xs },
  measurementGroup: { gap: spacing.sm },
  formInput: { marginBottom: 0 },
  fastTrackCard: { gap: spacing.sm, padding: spacing.sm },
  fastTrackCheckbox: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt, padding: spacing.sm,
  },
  subPanel: {
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  timelineRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  timelineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  pressed: { opacity: 0.85 },
  sheetContainer: {
    width: '95%',
    alignSelf: 'center',
    maxWidth: 370,
    maxHeight: '89%',
    backgroundColor: colors.surface,
    borderRadius: 26,
    paddingTop: 8,
    overflow: 'hidden',
  },
  sheetTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 18,
  },
  sheetCloseBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: { paddingHorizontal: 18, paddingBottom: 18 },
});
