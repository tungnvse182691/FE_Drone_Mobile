import { reporterReportCode } from '../../src/api/report-display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { ReporterHeader } from '../../src/components/ReporterHeader';
import { preserveReporterPhoto } from '../../src/api/reporterLocalMedia';
import { useReporterPhotoLocation } from '../../src/api/photoLocation';
import { reportDescriptionError, reporterCaptureError, validatePrimaryCaptureEvidence, REPORTER_CAPTURE_POLICY, REPORTER_MAX_PHOTOS } from '../../src/api/reporterValidation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { CameraCapturedPicture, type CameraView, useCameraPermissions } from 'expo-camera';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { Button } from '../../src/components/reporter/Button';
import { useReporterKeyboard } from '../../src/components/reporter/keyboardVisibility';
import { PhotoDetails } from '../../src/components/reporter/PhotoDetails';
import { PhotoUploadStatus } from '../../src/components/reporter/PhotoUploadStatus';
import { useUploadsStore, reporterContext } from '../../src/store/uploads';
import { InputField } from '../../src/components/InputField';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { ReporterCameraModal } from '../../src/components/reporter/ReporterCameraModal';
import {
  getOwnReportReal,
  getReporterProgressReal,
  type OwnReportDto,
  type ReporterSupplementRequestDto,
} from '../../src/api/reporterApi';
import {
  supplementReasonLabel,
} from '../../src/api/reporterR4Api';
import {
  isReporterSession,
  normalizePhotoMediaType,
} from '../../src/api/uploads';
import { useReporterStore, useReporterDraftScope, reporterFailureMessage, type ReporterSubmissionProgress, type DraftPhoto } from '../../src/store/reporter';
import { useAuthStore } from '../../src/store/auth';
import { REPORTER_REPORT_DETAIL, REPORTER_TRACK } from '../../src/constants/routes';



const MAX_PHOTOS = REPORTER_MAX_PHOTOS;

type Phase = 'loading' | 'ready' | 'conflict' | 'submitting' | 'done' | 'failed';

function formatTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ReporterReportSupplementScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ reportId?: string; supplementRequestId?: string }>();
  const reportId = typeof params.reportId === 'string' ? params.reportId : '';
  const requestedSupplementId = typeof params.supplementRequestId === 'string' && params.supplementRequestId.trim()
    ? params.supplementRequestId.trim()
    : null;
  const [supplementRequest, setSupplementRequest] = useState<ReporterSupplementRequestDto | null>(null);
  const [m13Status, setM13Status] = useState<'loading' | 'loaded' | 'error'>('loading');
  const requestChanged = Boolean(requestedSupplementId && m13Status === 'loaded' &&
    requestedSupplementId !== supplementRequest?.requestId);
  const [dispatchedLocked, setDispatchedLocked] = useState(false);

  const activeEmail = useAuthStore(state => isReporterSession(state) ? state.user?.phone_or_email : undefined);
  const pendingDraft = useReporterStore(state => state.pendingDraft);
  const draftLocked = useReporterStore(state => Boolean(state.pendingDraft?.submitRequested || state.pendingDraft?.request || state.pendingDraft?.photos.some(photo => photo.itemId)));
  const provenRejection = pendingDraft?.commandOutcome === 'REJECTED' &&
    pendingDraft.rejection?.status === 412 && pendingDraft.rejection.code === 'concurrency_conflict';
  const needsReconciliation = Boolean(pendingDraft?.request && !provenRejection);
  const [restored, setRestored] = useState(false);
  const completed = useRef(false);
  const submittingRef = useRef(false);
  const [submitProgress, setSubmitProgress] = useState<ReporterSubmissionProgress | null>(null);
  const queueItems = useUploadsStore(state => state.items);
  const busyPhotoIds = useUploadsStore(state => state.busyItemIds);
  const metadata = useRef<Map<string, DraftPhoto>>(new Map());
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const photoBusy = useRef(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const cameraGeneration = useRef(0);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const closeCamera = () => { cameraGeneration.current++; setCameraReady(false); setCameraOpen(false); };
  const [cameraReady, setCameraReady] = useState(false);

  const [report, setReport] = useState<OwnReportDto | null>(null);
  const [expectedVersion, setExpectedVersion] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [coords, setCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
  } | null>(null);

  const [phase, setPhase] = useState<Phase>('loading');
  const [showConflictDetails, setShowConflictDetails] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scope = useReporterDraftScope();
  const primarySelected = photos.some(uri => metadata.current.get(uri)?.captureRole === 'PRIMARY');
  const shutterLocation = useReporterPhotoLocation(cameraOpen && !!permission?.granted && !primarySelected,
    `${scope.key}:${reportId}:${cameraGeneration.current}`, scope.capture);
  const pickerScope = useRef<string | null>(null);
  const [dataScope, setDataScope] = useState('');

  useEffect(() => {
    setNotice(null);
  }, [scope.key]);

  const loadReport = useCallback(async () => {
    const isCurrent = scope.capture();
    if (!isCurrent()) return;
    setRestored(false); setReport(null); setExpectedVersion(null); setLoadedAt(null);
    setDescription(''); setPhotos([]); setCoords(null); setCameraOpen(false);
    setSupplementRequest(null); setM13Status('loading');
    metadata.current = new Map(); completed.current = false; submittingRef.current = false;
    setPhase('loading'); setDataScope(scope.key);
    if (!reportId || !isReporterSession(useAuthStore.getState())) {
      setPhase('failed');
      setError('Không tìm thấy phản ánh của bạn.');
      return;
    }
    setError(null);
    try {
      const found = await getOwnReportReal(reportId);
      if (!isCurrent()) return;
      let nextM13Status: 'loaded' | 'error' = 'loaded';
      let nextSupplementRequest: ReporterSupplementRequestDto | null = null;
      if (typeof getReporterProgressReal === 'function') {
        try {
          const m13 = await getReporterProgressReal(reportId);
          nextSupplementRequest = m13?.supplementRequest ?? null;
          nextM13Status = 'loaded';
        } catch {
          nextSupplementRequest = null;
          nextM13Status = 'error';
        }
      } else if (requestedSupplementId) {
        nextM13Status = 'error';
      }
      if (!isCurrent()) return;
      const draft = await useReporterStore.getState().restoreStartedCommand();
      if (!isCurrent()) return;
      if (draft && draft.targetReportId !== reportId) throw { code: 'draft_locked' };
      setReport(found.report);
      setM13Status(nextM13Status);
      setSupplementRequest(nextSupplementRequest);
      setDispatchedLocked(false);
      setExpectedVersion(draft?.ifMatch ?? found.etag);
      setDescription(draft?.description ?? '');
      setPhotos(draft?.photos.map(p => p.uri) ?? []);
      metadata.current = new Map(draft?.photos.map(p => [p.uri, p]) ?? []);
      setCoords(draft?.coords ?? null);
      setRestored(true);
      setLoadedAt(new Date().toISOString());
      setPhase(draft?.commandOutcome === 'REJECTED' ? 'conflict' : 'ready');
    } catch (failure) {
      if (!isCurrent()) return;
      setPhase('failed');
      setError((failure as { message?: string } | null)?.message === 'LOCAL_STORAGE_PROTECTION_UNAVAILABLE'
        ? 'Thiết bị này không mở được kho lưu trữ bảo mật. Hãy thử lại trên thiết bị hỗ trợ để tiếp tục bổ sung.'
        : 'Chưa đọc được phản ánh hoặc lệnh đang gửi. Vui lòng thử tải lại.');
    }
  }, [reportId, activeEmail, scope.key, requestedSupplementId]);

  const retryM13 = useCallback(async () => {
    const isCurrent = scope.capture();
    if (!isCurrent() || !reportId || typeof getReporterProgressReal !== 'function') return;
    setM13Status('loading');
    try {
      const m13 = await getReporterProgressReal(reportId);
      if (!isCurrent()) return;
      setSupplementRequest(m13?.supplementRequest ?? null);
      setM13Status('loaded');
    } catch {
      if (!isCurrent()) return;
      setSupplementRequest(null);
      setM13Status('error');
    }
  }, [reportId, scope.key]);

  useFocusEffect(useCallback(() => {
    if (pickerScope.current === scope.key) {
      return () => {
        if (pickerScope.current !== scope.key) scope.invalidate();
      };
    }
    pickerScope.current = null;
    void loadReport();
    return () => {
      if (pickerScope.current !== scope.key) scope.invalidate();
    };
  }, [loadReport, scope.key]));

  const handleOpenCam = async () => {
    const isCurrent = scope.capture();
    if (!isCurrent() || photoBusy.current || draftLocked || submittingRef.current || photos.length >= MAX_PHOTOS) return;
    try {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!isCurrent()) return;
      if (!res.granted) {
        setError('Cần cấp quyền camera để chụp ảnh hiện trường.');
        return;
      }
    }
    setCameraReady(false);
    setCameraOpen(true);
    } catch {
      if (isCurrent()) setError('Không mở được camera. Ảnh đã lưu vẫn được giữ; vui lòng thử lại.');
    }
  };

  const handleCapture = async () => {
    const isOwner = scope.capture();
    const generation = cameraGeneration.current;
    const isCurrent = () => isOwner() && generation === cameraGeneration.current;
    if (!isCurrent() || photoBusy.current || draftLocked || submittingRef.current) return;
    if (!cameraReady || photos.length >= MAX_PHOTOS) {
      return;
    }
    photoBusy.current = true;
    try {
    const captureRole = photos.some(uri => metadata.current.get(uri)?.captureRole === 'PRIMARY') ? 'SECONDARY' as const : 'PRIMARY' as const;
    setPreparingPhoto(true);
    const shutterAt = Date.now();
    const photoLocation = captureRole === 'PRIMARY' ? shutterLocation(shutterAt) : null;
    const capturedAt = new Date(shutterAt).toISOString();
    const photo: CameraCapturedPicture | undefined = await cameraRef.current?.takePictureAsync();
    if (!isCurrent()) return;
    if (photo?.uri) {
      const saved = await preserveReporterPhoto({ uri: photo.uri, fileName: photo.uri.split('/').pop() ?? '', mediaType: 'image/jpeg', capturedAt,
        photoLocation, captureRole, locationSource: photoLocation ? 'CAPTURE' : 'UNKNOWN' }, isCurrent);
      if (!isCurrent()) return;
      const next = captureRole === 'PRIMARY' ? [saved, ...photoInputs()] : [...photoInputs(), saved];
      const nextCoords = captureRole === 'PRIMARY' ? saved.photoLocation ?? null : coords;
      await useReporterStore.getState().savePendingDraft({photos: next, coords: nextCoords, targetReportId: reportId, ifMatch: expectedVersion ?? undefined, capturePolicy: REPORTER_CAPTURE_POLICY});
      if (!isCurrent()) return;
      metadata.current.set(saved.uri, saved);
      setPhotos(next.map(p => p.uri)); setCoords(nextCoords);
      setCameraOpen(false);
      if (error) {
        setError(null);
      }
    }
    } catch {
      if (isCurrent()) setError('Không chụp được ảnh. Ảnh đã lưu vẫn được giữ; vui lòng thử lại.');
    } finally { photoBusy.current = false; setPreparingPhoto(false); }
  };

  const handleRemovePhoto = async (index: number) => {
    const isCurrent = scope.capture();
    if (!isCurrent() || draftLocked || photoBusy.current || submittingRef.current) return;
    photoBusy.current = true;
    try {
      const removed = metadata.current.get(photos[index]);
      const next = photoInputs().filter((_, i) => i !== index);
      const nextCoords = removed?.captureRole === 'PRIMARY' ? null : coords;
      await useReporterStore.getState().savePendingDraft({photos: next, coords: nextCoords, targetReportId: reportId, ifMatch: expectedVersion ?? undefined, capturePolicy: REPORTER_CAPTURE_POLICY});
      if (!isCurrent()) return;
      setPhotos(next.map(p => p.uri)); setCoords(nextCoords);
      if (removed?.captureRole === 'PRIMARY') setNotice('Chụp lại ảnh chính để lấy GPS mới; ảnh phụ không nhận GPS cũ.');
    } catch (error) { if (isCurrent()) setError(reporterFailureMessage(error)); }
    finally { photoBusy.current = false; }
  };

  const photoInputs = () => photos.map(uri => {
    let photo = metadata.current.get(uri);
    if (!photo) {
      const fileName = uri.split('/').pop() || 'bo-sung.jpg';
      photo = { uri, fileName, mediaType: normalizePhotoMediaType(fileName, null) || '', capturedAt: new Date().toISOString() };
      metadata.current.set(uri, photo);
    }
    return photo;
  });



  const submit = async () => {
    const isCurrent = scope.capture();
    if (!isCurrent() || photoBusy.current || dataScope !== scope.key || submittingRef.current || phase === 'conflict' || !restored || !expectedVersion) return;
    if (requestChanged) return;
    const descriptionError = reportDescriptionError(description);
    if (descriptionError) { setError(descriptionError); return; }
    if (!photos.length) {
      setError('Vui lòng nhập nội dung và chọn ít nhất một ảnh bổ sung.'); return;
    }
    if (dispatchedLocked) {
      setError('Phản ánh đã được điều phối xử lý, không thể gửi bổ sung thêm.'); return;
    }
    if (m13Status !== 'loaded') {
      setError('Chưa xác nhận được trạng thái yêu cầu bổ sung. Vui lòng thử tải lại trước khi gửi.');
      return;
    }
    const requiresW09Gps = Boolean(supplementRequest);
    const inputs = photoInputs();
    const message = draftLocked
      ? (requiresW09Gps ? validatePrimaryCaptureEvidence(inputs[0]) : null)
      : reporterCaptureError(inputs, true, { requirePrimaryGps: requiresW09Gps });
    if (message) { setError(message); return; }
    submittingRef.current = true;
    setError(null); setPhase('submitting'); setSubmitProgress(null);
    try {
      if (!isCurrent()) return;
      await useReporterStore.getState().savePendingDraft({ description: description.trim(), photos: inputs, coords,
        targetReportId: reportId, supplementRequestId: supplementRequest?.requestId, ifMatch: expectedVersion, capturePolicy: REPORTER_CAPTURE_POLICY, submitRequested: true });
      if (!isCurrent()) return;
      const id = await useReporterStore.getState().submitPendingDraft({ isCurrent,
        onProgress: progress => { if (isCurrent()) setSubmitProgress(progress); } });
      if (!isCurrent()) return;
      completed.current = true;
      router.replace({ pathname: REPORTER_REPORT_DETAIL, params: { reportId: id } });
    } catch (error) {
      if (!isCurrent()) return;
      const errStatus = (error as { response?: { status?: number }; status?: number })?.response?.status
        ?? (error as { status?: number })?.status;
      if (errStatus === 409) {
        setDispatchedLocked(true);
        setError('Phản ánh đã được điều phối xử lý, không thể gửi bổ sung thêm.');
        setPhase('ready');
        void getOwnReportReal(reportId).then((latest) => {
          if (isCurrent()) {
            setReport(latest.report);
            setLoadedAt(new Date().toISOString());
          }
        }).catch(() => {});
        if (typeof getReporterProgressReal === 'function') {
          void getReporterProgressReal(reportId).then((m13) => {
            if (isCurrent()) {
              setSupplementRequest(m13?.supplementRequest ?? null);
              setM13Status('loaded');
            }
          }).catch(() => {});
        }
        return;
      }
      const saved = useReporterStore.getState().pendingDraft;
      const rejected = saved?.commandOutcome === 'REJECTED' &&
        saved.rejection?.status === 412 && saved.rejection.code === 'concurrency_conflict';
      setError(saved?.request && !rejected
        ? saved.resultReportId
          ? 'Đã nhận phản hồi gửi; chưa xác nhận dữ liệu đọc lại. Đã giữ lệnh và ảnh để đối soát.'
          : 'Kết quả gửi chưa được xác nhận. Đã giữ lệnh và ảnh; chỉ kiểm tra lại với cùng lệnh, không tạo lệnh mới.'
        : reporterFailureMessage(error));
      setPhase(rejected ? 'conflict' : 'ready');
    } finally { if (isCurrent()) submittingRef.current = false; }
  };

  // Frozen commands never silently adopt a fresh ETag or a fresh idempotency key.
  const keepMine = () => { setNotice('Nội dung lệnh, phiên bản và khóa chống trùng được giữ nguyên. Chưa tạo hoặc gửi lệnh mới.'); };
  const takeLatest = async () => {
    const isCurrent = scope.capture();
    if (!isCurrent()) return;
    setError(null);
    try {
      const found = await getOwnReportReal(reportId);
      if (!isCurrent()) return;
      setReport(found.report); setLoadedAt(new Date().toISOString());
      if (typeof getReporterProgressReal === 'function') {
        try {
          const m13 = await getReporterProgressReal(reportId);
          if (!isCurrent()) return;
          setSupplementRequest(m13?.supplementRequest ?? null);
          setM13Status('loaded');
        } catch {
          if (!isCurrent()) return;
          setSupplementRequest(null);
          setM13Status('error');
        }
      }
      setNotice('Đã đọc bản mới nhất để xem xét; dữ liệu này không xác nhận kết quả lệnh. Nội dung, phiên bản và khóa lệnh cũ vẫn được giữ; chưa thể gửi nội dung khác bằng lệnh này.');
    } catch {
      if (isCurrent()) setError('Chưa đọc được bản mới nhất. Nội dung và lệnh cũ được giữ nguyên; có thể thử tải lại.');
    }
  };

  const renewCommand = async () => {
    const isCurrent = scope.capture();
    if (!isCurrent() || submittingRef.current || phase !== 'conflict') return;
    submittingRef.current = true; setError(null);
    try {
      const next = await useReporterStore.getState().renewSupplementDraft();
      if (!isCurrent()) return;
      setExpectedVersion(next.ifMatch ?? null); setPhase('ready');
      setNotice('Đã lưu bản bổ sung mới để bạn xem lại. Lệnh và ảnh cũ được giữ nguyên trong lịch sử; chưa gửi lên máy chủ.');
    } catch {
      if (isCurrent()) setError('Chưa đủ bằng chứng để tạo lệnh mới. Nội dung và lệnh cũ vẫn được giữ; cần đối soát kết quả trước.');
    } finally { if (isCurrent()) submittingRef.current = false; }
  };

  const busy = phase === 'loading' || phase === 'submitting';

  if (dataScope !== scope.key) return <SafeAreaScreen appearance="reporter" header={<ReporterHeader title="Bổ sung phản ánh" subtitle="" onBack={() => router.canGoBack() ? router.back() : router.replace(reportId ? { pathname: REPORTER_REPORT_DETAIL, params: { reportId } } : REPORTER_TRACK)} />}><Text>Đang tải dữ liệu của phiên hiện tại...</Text></SafeAreaScreen>;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
    <SafeAreaScreen appearance="reporter" scroll contentContainerStyle={{ paddingTop: 0 }} header={<><ReporterHeader title="Bổ sung phản ánh" subtitle={report ? reporterReportCode(report.id) : ""} onBack={() => router.canGoBack() ? router.back() : router.replace(reportId ? { pathname: REPORTER_REPORT_DETAIL, params: { reportId } } : REPORTER_TRACK)} /></>}>
      {phase === 'failed' ? <Button title="Thử tải lại" variant="secondary" onPress={() => void loadReport()} /> : null}

      {phase === 'failed' && pendingDraft && pendingDraft.targetReportId !== reportId ? (
        <View>
          <Text style={typography.caption}>Bạn có lệnh gửi khác cần kiểm tra. Hãy mở lại lệnh để tiếp tục.</Text>
          <Button variant="secondary" title="Mở lệnh đang gửi" onPress={() => router.replace('/(reporter)/report')} />
        </View>
      ) : null}

      {m13Status === 'loading' && report ? (
        <View testID="m13-supplement-loading" style={styles.card}>
          <Text style={[typography.caption, styles.cardMeta]}>Đang kiểm tra trạng thái yêu cầu bổ sung…</Text>
        </View>
      ) : null}

      {m13Status === 'error' && report ? (
        <View testID="m13-supplement-error" style={styles.conflictCard}>
          <View style={styles.conflictHeader}>
            <MaterialIcons name="cloud-off" size={18} color={colors.attention} />
            <Text style={[typography.labelLg, styles.conflictTitle]}>Không tải được trạng thái yêu cầu bổ sung</Text>
          </View>
          <Text style={[typography.caption, styles.conflictText]}>
            Chưa xác định được phản ánh có đang yêu cầu bổ sung từ đơn vị tiếp nhận hay không. Không chuyển sang bổ sung tự nguyện; vui lòng thử lại.
          </Text>
          <Button
            testID="retry-m13-supplement"
            variant="secondary"
            title="Thử lại"
            onPress={() => void retryM13()}
          />
        </View>
      ) : null}

      {requestChanged ? (
        <View style={styles.conflictCard} accessibilityRole="alert">
          <Text style={[typography.labelLg, styles.conflictTitle]}>Yêu cầu bổ sung đã thay đổi</Text>
          <Text style={[typography.caption, styles.conflictText]}>Quay lại chi tiết phản ánh để xem yêu cầu hiện tại.</Text>
        </View>
      ) : null}
      {m13Status === 'loaded' && supplementRequest && !requestChanged ? (
        <View testID="w09-request-context" style={styles.conflictCard}>
          <View style={styles.conflictHeader}>
            <MaterialIcons name="warning-amber" size={18} color={colors.attention} />
            <Text style={[typography.labelLg, styles.conflictTitle]}>
              {supplementReasonLabel(supplementRequest.reasonCode)}
            </Text>
          </View>
          {supplementRequest.message ? (
            <Text style={[typography.bodyMd, styles.conflictText]}>{supplementRequest.message}</Text>
          ) : null}
          <Text style={[typography.caption, styles.conflictText]}>
            Chụp ảnh hiện trường mới với GPS từ 0 đến 60 m cho ảnh đầu tiên (không dùng lại ảnh cũ).
          </Text>
        </View>
      ) : null}

      {dispatchedLocked ? (
        <View testID="supplement-dispatched-notice" style={styles.conflictCard}>
          <View style={styles.conflictHeader}>
            <MaterialIcons name="lock-outline" size={18} color={colors.attention} />
            <Text style={[typography.labelLg, styles.conflictTitle]}>Phản ánh đã được điều phối</Text>
          </View>
          <Text style={[typography.caption, styles.conflictText]}>
            Phản ánh này đã được điều phối xử lý nên chức năng gửi bổ sung đã đóng.
          </Text>
        </View>
      ) : null}

      {report ? (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <MaterialIcons name="description" size={18} color={colors.brandGold} />
            <Text style={[typography.labelLg, styles.cardTitle]}>
              Phản ánh gốc
            </Text>
          </View>
          <DisplayCodeText value={report.id} label={reporterReportCode(report.id)} style={[typography.caption, styles.reportCode]} />
          <Text style={[typography.bodyMd, styles.cardText]} numberOfLines={2}>
            {report.description?.trim() || 'Chưa có mô tả'}
          </Text>
          <Text style={[typography.caption, styles.cardMeta]}>Đã gửi lúc {formatTime(report.createdAt)}
            {report.evidence ? ` · ${report.evidence.filter(item => !item.supplementId).length} ảnh gốc` : ''}</Text>
          {loadedAt ? (
            <Text style={[typography.caption, styles.cardMeta]}>
              Bản đang xem tải lúc {formatTime(loadedAt)}
            </Text>
          ) : null}
        </View>
      ) : null}

      {phase === 'conflict' || (restored && needsReconciliation) ? (
        <View style={styles.conflictCard}>
          <View style={styles.conflictHeader}>
            <MaterialIcons name="sync-problem" size={18} color={colors.attention} />
            <Text style={[typography.labelLg, styles.conflictTitle]}>
              {provenRejection ? 'Phát hiện xung đột phiên bản'
                : pendingDraft?.resultReportId ? 'Đang kiểm tra phản hồi gửi' : 'Kết quả gửi chưa được xác nhận'}
            </Text>
          </View>
          <Text style={[typography.caption, styles.conflictText]}>
            {provenRejection
              ? 'Máy chủ đã từ chối lần gửi đầu do phiên bản thay đổi. Cần đọc lại trước khi xem xét tạo bản mới.'
              : 'Đã giữ lệnh và ảnh để đối soát. Đọc bản mới nhất không chứng minh lệnh cũ đã hoàn tất; không tạo lệnh mới.'}
          </Text>
          <View style={styles.conflictActions}>
            <Button variant="secondary" title="Giữ bản của tôi" onPress={keepMine} />
            <Button variant="text" title="Tải bản mới nhất" onPress={() => void takeLatest()} />
            {provenRejection ? <Button variant="secondary"
              title="Tạo bản bổ sung mới để xem lại" onPress={() => void renewCommand()} /> : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showConflictDetails }} testID="supplement-conflict-details" onPress={() => setShowConflictDetails(value => !value)} style={styles.detailsButton}>
            <Text style={[typography.caption, styles.conflictText]}>{showConflictDetails ? 'Thu gọn điều kiện gửi lại' : 'Điều kiện gửi lại'}</Text>
            <MaterialIcons name={showConflictDetails ? 'expand-less' : 'expand-more'} size={20} color={colors.secondary} />
          </Pressable>
          {showConflictDetails ? <Text style={[typography.caption, styles.conflictText]}>
            Chỉ tạo bản mới sau khi máy chủ từ chối lần gửi đầu và dữ liệu hiện hành chứng minh chưa có ảnh của lệnh đó.
            Kết quả chưa rõ cần đối soát; không tự đổi khóa hay phiên bản.
          </Text> : null}
        </View>
      ) : null}

      {report ? (
        <>
          <View style={styles.card}>
          <Text style={[typography.labelLg, styles.sectionLabel]}>
            Ảnh hiện trường bổ sung ({photos.length}/{MAX_PHOTOS})
          </Text>
          <View style={[styles.photoGrid, photos.length === 0 && styles.emptyPhotoGrid]} pointerEvents={busy || draftLocked ? "none" : "auto"}>
            {photos.map((uri, index) => (
              <View key={`${uri}-${index}`} style={styles.photoWrapper}>
                <View style={styles.photoFrame}>
                <Image source={{ uri }} style={styles.photo} accessibilityLabel={`Ảnh bổ sung ${index + 1}`} />
                <PhotoUploadStatus progressPercent={phase === 'submitting' && submitProgress?.phase === 'uploading' ? submitProgress.photoPercentages?.[metadata.current.get(uri)?.itemId ?? ''] : undefined} index={index} item={queueItems.find(item => item.partitionId === reporterContext().partition && item.id === (metadata.current.get(uri)?.itemId ?? metadata.current.get(uri)?.uploadReservationId))}
                  active={queueItems.some(item => item.partitionId === reporterContext().partition && item.id === (metadata.current.get(uri)?.itemId ?? metadata.current.get(uri)?.uploadReservationId) && busyPhotoIds.includes(item.id))} />
                {!busy && !draftLocked ? <Pressable
                  onPress={() => handleRemovePhoto(index)}
                  style={styles.photoRemove}
                  accessibilityRole="button"
                  accessibilityLabel={`Xoá ảnh ${index + 1}`}
                  testID={`remove-photo-${index}`}
                >
                  <View style={styles.photoRemoveBadge}>
                    <MaterialIcons name="close" size={16} color={colors.secondary} />
                  </View>
                </Pressable> : null}
                </View>
                <PhotoDetails photo={metadata.current.get(uri)} index={index} />
              </View>
            ))}
          </View>
          {!busy && !draftLocked ? <View style={styles.photoActions}>
            {photos.length < MAX_PHOTOS ? (
              <Pressable
                onPress={() => void handleOpenCam()}
                style={({ pressed }) => [styles.photoAdd, pressed && styles.photoAddPressed]}
                accessibilityRole="button"
                accessibilityLabel="Chụp ảnh hiện trường"
                testID="add-photo"
              >
                <MaterialIcons name="photo-camera" size={24} color={colors.brandGold} />
                <Text style={[typography.labelLg, styles.photoAddText]}>{photos.length === 0 ? 'Chụp ảnh bổ sung có GPS' : 'Chụp thêm ảnh'}</Text>
              </Pressable>
            ) : null}
          </View> : null}
          </View>
          <View style={styles.card} pointerEvents={busy || draftLocked ? "none" : "auto"}>
          {draftLocked ? (
            <View testID="supplement-frozen-content" style={styles.frozenContent}>
              <Text style={[typography.labelLg, styles.sectionLabel]}>Nội dung bổ sung</Text>
              <Text style={[typography.bodyMd, styles.cardTitle]}>{description}</Text>
              <View style={styles.frozenNote}>
                <MaterialIcons name="lock-outline" size={18} color={colors.secondary} />
                <Text style={[typography.caption, styles.frozenNoteText]}>Nội dung và ảnh được giữ nguyên để tiếp tục lần gửi này.</Text>
              </View>
            </View>
          ) : <InputField appearance="warm" labelStyle={styles.sectionLabel}
            onPressIn={() => useReporterKeyboard.getState().setOpening(true)}
            onFocus={() => useReporterKeyboard.getState().setOpening(true)}
            onBlur={() => useReporterKeyboard.getState().setOpening(false)}
            label="Nội dung bổ sung"
            value={description}
            onChangeText={(text) => {
              const isCurrent = scope.capture();
              if (!isCurrent() || !restored || !expectedVersion || draftLocked || submittingRef.current) return;
              setDescription(text);
              setError(null);
              void useReporterStore.getState().savePendingDraft({ descriptionOnly: text, targetReportId: reportId, ifMatch: expectedVersion })
                .catch(() => { if (isCurrent()) setError('Chưa lưu được nội dung. Chỉnh lại mô tả để thử lưu.'); });
            }}
            placeholder="Mô tả thêm hiện trạng hoặc vị trí cần làm rõ…"
            multiline
            numberOfLines={5}
            testID="supplement-description-input"
          />}
          </View>

          {error ? (
            <View style={styles.errorRow} accessibilityRole="alert">
              <MaterialIcons name="error-outline" size={20} color={colors.negative} />
              <Text style={[typography.caption, styles.errorText]}>{error}</Text>
            </View>
          ) : null}
          {busy || phase === 'conflict' || !description.trim() || photos.length === 0 ? <Text testID="supplement-disabled-reason" style={[typography.caption, styles.sectionLabel]}>
            {phase === 'conflict' ? 'Cần xem lại xung đột trước khi gửi.' : busy ? 'Đang xử lý, vui lòng chờ.' : !description.trim() ? 'Nhập nội dung bổ sung để tiếp tục.' : 'Chọn ít nhất một ảnh bổ sung.'}
          </Text> : null}
          <Button
            variant="primary"
            title={phase === 'submitting' ? (submitProgress?.phase === 'readback' ? 'Đang xác nhận…' : submitProgress?.phase === 'submitting' ? 'Đang gửi…' : submitProgress?.phase === 'uploading' ? `Đang tải ảnh ${submitProgress.index}/${submitProgress.total}${submitProgress.uploadPercent === undefined ? '…' : ` · ${submitProgress.uploadPercent}%`}` : submitProgress?.phase === 'verifying' ? `Đã tải ảnh · Đang xác minh ${submitProgress.index}/${submitProgress.total}…` : submitProgress?.phase === 'verified' ? 'Đang chuẩn bị gửi…' : 'Đang chuẩn bị ảnh…') : 'Gửi bổ sung'}
            onPress={() => void submit()}
            loading={phase === 'submitting'}
            progressPercent={submitProgress?.phase === 'uploading' ? submitProgress.uploadPercent : undefined}
            disabled={!description.trim() || photos.length === 0 || busy || phase === 'conflict' || dispatchedLocked || m13Status !== 'loaded' || requestChanged}
          />
        </>
      ) : null}

      {phase === 'done' && report ? (
        <View style={styles.doneWrapper}>
          <Button
            variant="secondary"
            title="Quay lại chi tiết phản ánh"
            onPress={() =>
              router.replace({
                pathname: REPORTER_REPORT_DETAIL,
                params: { reportId: report.id },
              })
            }
          />
        </View>
      ) : null}

      {notice ? (
        <View style={styles.noticeRow}>
          <MaterialIcons name="info-outline" size={16} color={colors.informative} />
          <Text style={[typography.caption, styles.noticeText]}>{notice}</Text>
        </View>
      ) : null}

      {error && !report ? (
        <View style={styles.errorRow}>
          <MaterialIcons name="error-outline" size={16} color={colors.negative} />
          <Text style={[typography.caption, styles.errorText]}>{error}</Text>
        </View>
      ) : null}

      {phase === 'loading' ? (
        <Text style={[typography.caption, styles.busyText]}>
          Đang tải phản ánh...
        </Text>
      ) : null}

      <ReporterCameraModal
        visible={cameraOpen}
        cameraRef={cameraRef}
        ready={cameraReady}
        preparing={preparingPhoto}
        photoNumber={photos.length + 1}
        maxPhotos={MAX_PHOTOS}
        onReady={() => setCameraReady(true)}
        onClose={closeCamera}
        onCapture={handleCapture}
      />
    </SafeAreaScreen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surfaceWarm,
    borderRadius: radius.xl,
    padding: 14,
    gap: spacing.xs,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { color: colors.neutral, flex: 1 },
  cardText: { color: colors.secondary },
  cardMeta: { color: colors.secondary },
  reportCode: { color: colors.accentText },
  frozenContent: { gap: spacing.sm },
  frozenNote: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingTop: spacing.sm },
  frozenNoteText: { color: colors.secondary, flex: 1 },
  conflictCard: {
    backgroundColor: colors.accentSubtle,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    padding: 14,
    gap: spacing.sm,
    marginBottom: 10,
  },
  conflictHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  conflictTitle: { color: colors.neutral, flex: 1 },
  conflictText: { color: colors.secondary },
  conflictActions: { gap: spacing.sm },
  detailsButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  sectionLabel: { ...typography.titleMd, fontFamily: 'Roboto-Bold', color: colors.neutral, marginBottom: spacing.sm, marginTop: spacing.sm },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  emptyPhotoGrid: { marginBottom: 0 },
  photoWrapper: { width: '48%', minWidth: 120 },
  photoFrame: { position: 'relative', aspectRatio: 1.15, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  photoActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  photo: { width: '100%', height: '100%', borderRadius: radius.md, backgroundColor: colors.surfaceAlt },
  photoRemove: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 48,
    height: 48,
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    padding: 4,
  },
  photoRemoveBadge: { width: 24, height: 24, borderRadius: radius.full, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  photoAdd: {
    flexGrow: 1,
    flexBasis: 120,
    minHeight: 48,
    padding: spacing.sm,
    flexDirection: 'row',
    borderRadius: radius.md,
    borderWidth: 1,
    backgroundColor: colors.accentSubtle,
    borderColor: colors.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  photoAddPressed: { backgroundColor: colors.surfaceAlt },
  photoAddText: { color: colors.primary },
  doneWrapper: { marginTop: spacing.md },
  noticeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.md },
  noticeText: { color: colors.informative, flex: 1 },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginBottom: spacing.md },
  errorText: { color: colors.negative, flex: 1 },
  busyText: { color: colors.secondary, marginTop: spacing.sm },
});
