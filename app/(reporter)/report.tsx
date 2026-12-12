import { ReporterHeader } from '../../src/components/ReporterHeader';
import { reportDescriptionError, reporterCaptureError, REPORTER_CAPTURE_POLICY, REPORTER_MAX_PHOTOS } from '../../src/api/reporterValidation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { CameraCapturedPicture, CameraView, useCameraPermissions } from 'expo-camera';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../../src/components/reporter/Button';
import { useReporterKeyboard } from '../../src/components/reporter/keyboardVisibility';
import { PhotoDetails } from '../../src/components/reporter/PhotoDetails';
import { PhotoUploadStatus } from '../../src/components/reporter/PhotoUploadStatus';
import { InputField } from '../../src/components/InputField';
import { roadGuardThemes, type RoadGuardTheme, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { useRoadGuardTheme } from '../../src/hooks/useRoadGuardTheme';
import {
  isReporterSession,
  normalizePhotoMediaType,
} from '../../src/api/uploads';
import { hasUsableCoordinate } from '../../src/types/position';
import { useUploadsStore, reporterContext } from '../../src/store/uploads';
import { useReporterStore, useReporterDraftScope, reporterFailureMessage, type ReporterSubmissionProgress, type DraftPhoto } from '../../src/store/reporter';
import { useAuthStore } from '../../src/store/auth';
import { preserveReporterPhoto, reporterPhotoFailureMessage } from '../../src/api/reporterLocalMedia';
import { acquireReporterPhotoGps } from '../../src/api/photoLocation';
import { REPORTER_REPORT_DETAIL, REPORTER_HOME, REPORTER_UPLOADS } from '../../src/constants/routes';



const MAX_PHOTOS = REPORTER_MAX_PHOTOS;
interface Coords {
  latitude: number;
  longitude: number;
  /** Bán kính sai số GPS (mét, 68%); `null` khi thiết bị không cung cấp. */
  accuracyMeters: number | null;
}

export default function ReporterReportScreen() {
  const theme = useRoadGuardTheme();
  const { colors, isDark, header } = theme;
  const styles = isDark ? darkStyles : lightStyles;
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const descriptionTop = useRef(0);
  const descriptionFocused = useRef(false);
  const revealDescription = () => {
    if (descriptionFocused.current) scrollRef.current?.scrollTo({ y: Math.max(0, descriptionTop.current - spacing.md), animated: true });
  };
  const captureInFlight = useRef(false);
  const pickerScope = useRef<string | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const cameraGeneration = useRef(0);
  const [preparingPhoto, setPreparingPhoto] = useState<'PRIMARY' | 'SECONDARY' | null>(null);
  const closeCamera = () => { cameraGeneration.current++; setCameraReady(false); setCameraOpen(false); };
  const [cameraReady, setCameraReady] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [showVerifiedPhotos, setShowVerifiedPhotos] = useState(false);
  const selectedPhotos = useRef<string[]>([]);
  const updatePhotos = (next: (current: string[]) => string[]) => {
    selectedPhotos.current = next(selectedPhotos.current);
    setPhotos(selectedPhotos.current);
  };

  const [description, setDescription] = useState('');
  const [descriptionSaveFailed, setDescriptionSaveFailed] = useState(false);
  const descriptionRevision = useRef(0);
  const [coords, setCoords] = useState<Coords | null>(null);
  const [gpsStatus, setGpsStatus] = useState('GPS sẽ được lấy khi chụp ảnh chính.');
  const [gpsLoading, setGpsLoading] = useState(false);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitProgress, setSubmitProgress] = useState<ReporterSubmissionProgress | null>(null);

  const [restored, setRestored] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const completed = useRef(false);
  const submitted = useRef(false);
  const photoMeta = useRef<Map<string, DraftPhoto>>(new Map());
  const queueItems = useUploadsStore(state => state.items);
  const busyPhotoIds = useUploadsStore(state => state.busyItemIds);
  const pendingDraft = useReporterStore(state => state.pendingDraft);
  const draftLocked = Boolean(pendingDraft?.submitRequested || pendingDraft?.request || pendingDraft?.photos.some(photo => photo.itemId));
  const scope = useReporterDraftScope();
  const [dataScope, setDataScope] = useState('');
  const photoInputs = () => photos.map(uri => {
    let photo = photoMeta.current.get(uri);
    if (!photo) {
      const fileName = uri.split('/').pop() || 'hien-truong.jpg';
      photo = { uri, fileName, mediaType: normalizePhotoMediaType(fileName, null) || '', capturedAt: new Date().toISOString() };
      photoMeta.current.set(uri, photo);
    }
    return photo;
  });

  useFocusEffect(useCallback(() => {
    if (pickerScope.current === scope.key) {
      return () => {
        if (pickerScope.current !== scope.key) {
          scope.invalidate();
          useReporterKeyboard.getState().setOpening(false);
        }
      };
    }
    pickerScope.current = null;
    let active = true;
    const isCurrent = scope.capture();
    setRestored(false);
    setRestoreFailed(false); setDataScope('');
    setDescription(''); setDescriptionSaveFailed(false); updatePhotos(() => []); setCoords(null); setCameraOpen(false); setShowVerifiedPhotos(false);
    setErrors({}); setSubmitError(null); setSubmitting(false); setSubmitProgress(null);
    photoMeta.current = new Map(); completed.current = false; submitted.current = false;
    void useReporterStore.getState().restoreStartedCommand().then(draft => {
      if (!active || !isCurrent()) return;
      if (draft?.targetReportId) {
        router.replace({ pathname: '/(reporter)/report-supplement', params: { reportId: draft.targetReportId } });
        return;
      }
      setDescription(draft?.description ?? '');
      updatePhotos(() => draft?.photos.map(p => p.uri) ?? []);
      photoMeta.current = new Map(draft?.photos.map(p => [p.uri, p]) ?? []);
      const validCoords = hasUsableCoordinate(draft?.coords?.latitude, draft?.coords?.longitude) ? draft!.coords : null;
      setCoords(validCoords);
      if (validCoords || draft?.request) {
        setGpsStatus(validCoords ? 'Đã khôi phục vị trí của lệnh đang gửi' : 'Lệnh chưa có tọa độ'); setGpsLoading(false);
      } else { setGpsStatus('GPS sẽ được lấy khi chụp ảnh chính.'); setGpsLoading(false); }
      setRestored(true);
      setDataScope(scope.key);
    }).catch(() => { if (active && isCurrent()) setRestoreFailed(true); });
    // Loading candidates only reads the existing owner/session ledger; it never dispatches.
    void useUploadsStore.getState().hydrate().catch(() => {
      if (active && isCurrent()) setSubmitError('Chưa đọc được ảnh trong hàng đợi. Lệnh đã bắt đầu gửi và ảnh vẫn được giữ; mở hàng đợi để thử tải lại.');
    });
    return () => {
      active = false;
      if (pickerScope.current !== scope.key) {
        scope.invalidate();
        useReporterKeyboard.getState().setOpening(false);
      }
    };
  }, [scope.key, restoreAttempt]));

  const saveDescription = (text: string) => {
    const isCurrent = scope.capture();
    if (!isCurrent() || !restored || dataScope !== scope.key || draftLocked || submitted.current) return;
    const revision = ++descriptionRevision.current;
    setDescription(text);
    setErrors(current => ({ ...current, description: '' }));
    if (!isReporterSession(useAuthStore.getState())) return;
    void useReporterStore.getState().savePendingDraft({ descriptionOnly: text }).then(() => {
      if (isCurrent() && revision === descriptionRevision.current) setDescriptionSaveFailed(false);
    }, () => {
      if (isCurrent() && revision === descriptionRevision.current) setDescriptionSaveFailed(true);
    });
  };

  const handleCameraPermission = async () => {
    const isCurrent = scope.capture();
    if (!isCurrent() || submitting || draftLocked) return;
    try {
      const result = await requestPermission();
      if (isCurrent() && !result.granted) setSubmitError('Cần cấp quyền camera để chụp ảnh hiện trường.');
    } catch {
      if (isCurrent()) setSubmitError('Không mở được camera. Ảnh đã lưu vẫn được giữ; vui lòng thử lại.');
    }
  };

  const handleCapture = async () => {
    const isOwner = scope.capture();
    const generation = cameraGeneration.current;
    const isCurrent = () => isOwner() && generation === cameraGeneration.current;
    if (!isCurrent() || submitting || submitted.current || draftLocked || !restored || dataScope !== scope.key) return;
    if (!cameraReady || captureInFlight.current || selectedPhotos.current.length >= MAX_PHOTOS) {
      return;
    }
    captureInFlight.current = true;
    try {
    const captureRole = [...photoMeta.current.values()].some(p => selectedPhotos.current.includes(p.uri) && p.captureRole === 'PRIMARY') ? 'SECONDARY' as const : 'PRIMARY' as const;
    setPreparingPhoto(captureRole);
    const photoLocation = captureRole === 'PRIMARY' ? await acquireReporterPhotoGps(isCurrent) : null;
    if (!isCurrent()) return;
    const capturedAt = new Date().toISOString();
    const photo: CameraCapturedPicture | undefined = await cameraRef.current?.takePictureAsync();
    if (!isCurrent()) return;
    if (photo?.uri) {
      const saved = await preserveReporterPhoto({ uri: photo.uri, fileName: photo.uri.split('/').pop() ?? '',
        mediaType: 'image/jpeg', capturedAt, photoLocation, captureRole, locationSource: photoLocation ? 'CAPTURE' : 'UNKNOWN' }, isCurrent);
      if (!isCurrent()) return;
      const next = captureRole === 'PRIMARY' ? [saved, ...photoInputs()] : [...photoInputs(), saved];
      const nextCoords = captureRole === 'PRIMARY' ? saved.photoLocation ?? null : coords;
      await useReporterStore.getState().savePendingDraft({photos: next, coords: nextCoords, capturePolicy: REPORTER_CAPTURE_POLICY});
      if (!isCurrent()) return;
      photoMeta.current.set(saved.uri, saved);
      updatePhotos(() => next.map(p => p.uri));
      setErrors(current => ({ ...current, photos: reporterCaptureError(next, true) ?? '' }));
      setCoords(nextCoords); setGpsStatus(nextCoords ? 'Vị trí ảnh chính' : 'Ảnh chính chưa có GPS; vẫn có thể gửi.');
      setCameraOpen(false);
    }
    } catch (error) {
      if (isCurrent()) setSubmitError(reporterPhotoFailureMessage(error) ?? 'Không chụp được ảnh. Ảnh đã lưu vẫn được giữ; vui lòng thử lại.');
    } finally {
      captureInFlight.current = false;
      setPreparingPhoto(null);
    }
  };

  const removePhoto = async (index: number) => {
    const isCurrent = scope.capture();
    if (!isCurrent() || draftLocked || submitting || captureInFlight.current) return;
    captureInFlight.current = true;
    try {
      const removed = photoMeta.current.get(photos[index]);
      const next = photoInputs().filter((_, i) => i !== index);
      const nextCoords = removed?.captureRole === 'PRIMARY' ? null : coords;
      await useReporterStore.getState().savePendingDraft({photos: next, coords: nextCoords, capturePolicy: REPORTER_CAPTURE_POLICY});
      if (!isCurrent()) return;
      updatePhotos(() => next.map(p => p.uri)); setCoords(nextCoords);
      if (removed?.captureRole === 'PRIMARY') setGpsStatus('Chụp lại ảnh chính để lấy GPS mới; ảnh phụ không nhận GPS cũ.');
    } catch (error) { if (isCurrent()) setSubmitError(reporterFailureMessage(error)); }
    finally { captureInFlight.current = false; }
  };

  const validate = () => {
    const next: Record<string, string> = {};
    const descriptionError = reportDescriptionError(description);
    if (descriptionError) next.description = descriptionError;
    if (photos.length === 0) {
      next.photos = 'Vui lòng chụp ít nhất một ảnh hiện trường.';
    }
    if (!draftLocked) { const message = reporterCaptureError(photoInputs(), true); if (message) next.photos = message; }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async () => {
    const isCurrent = scope.capture();
    if (captureInFlight.current) return;
    if (!isCurrent() || dataScope !== scope.key || submitted.current || !restored || !validate()) return;
      if (!isReporterSession(useAuthStore.getState())) {
        router.push('/(auth)');
        return;
      }
    submitted.current = true;
    setSubmitting(true); setSubmitError(null); setSubmitProgress(null);
    try {
      if (!isCurrent()) return;
      if (!draftLocked) {
        await useReporterStore.getState().savePendingDraft({ description: description.trim(), photos: photoInputs(), coords, capturePolicy: REPORTER_CAPTURE_POLICY, submitRequested: true });
      }
      if (!isCurrent()) return;
      const reportId = await useReporterStore.getState().submitPendingDraft({ isCurrent,
        onProgress: progress => { if (isCurrent()) setSubmitProgress(progress); } });
      if (!isCurrent()) return;
      completed.current = true;
      router.replace({ pathname: REPORTER_REPORT_DETAIL, params: { reportId } });
    } catch (error) {
      if (!isCurrent()) return;
      setSubmitError(reporterFailureMessage(error));
    } finally {
      if (isCurrent()) { submitted.current = false; setSubmitting(false); }
    }
  };

  if (dataScope !== scope.key) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <ReporterHeader title="Gửi phản ánh" />
        <ScrollView
          style={{ backgroundColor: colors.background }} contentContainerStyle={styles.recoveryScroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.recoveryCard}>
            {restoreFailed ? (
              <View style={styles.recoveryIconCircle}>
                <MaterialIcons name="error-outline" size={32} color={colors.warning} />
              </View>
            ) : (
              <ActivityIndicator size="large" color={colors.primary} style={styles.recoverySpinner} />
            )}

            <View style={styles.recoveryTextGroup}>
              <Text style={[typography.titleMd, styles.recoveryTitle]}>
                {restoreFailed ? 'Chưa khôi phục được lệnh' : 'Đang khôi phục dữ liệu'}
              </Text>
              <Text
                style={[typography.bodyMd, styles.recoveryMessage]}
                accessibilityRole={restoreFailed ? 'alert' : 'text'}
                accessibilityLiveRegion="polite"
              >
                {restoreFailed
                  ? 'Chưa thể kiểm tra lệnh đang gửi. Kết quả gửi hiện chưa được xác nhận. Vui lòng thử khôi phục lại; ứng dụng sẽ không tự gửi lại yêu cầu.'
                  : 'Đang kiểm tra lệnh đang gửi của phiên hiện tại...'}
              </Text>
            </View>

            <View style={styles.recoveryActions}>
              {restoreFailed ? (
                <Button
                  variant="primary"
                  title="Thử khôi phục lại"
                  onPress={() => setRestoreAttempt((value) => value + 1)}
                  style={styles.recoveryButton}
                />
              ) : null}
              <Button
                variant="secondary"
                title="Về trang chủ"
                onPress={() => router.replace(REPORTER_HOME)}
                style={styles.recoveryButton}
              />
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const photoItem = (uri: string) => {
    const photo = pendingDraft?.photos.find(p => p.uri === uri) ?? photoMeta.current.get(uri);
    const item = queueItems.find(row => row.partitionId === reporterContext().partition &&
      row.uriLocal === uri && row.id === (photo?.itemId ?? photo?.uploadReservationId));
    return item;
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ReporterHeader title="Gửi phản ánh" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scrollRef}
          onLayout={revealDescription}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.formSection}>
          <View style={styles.sectionHeading}>
            <Text style={[typography.labelLg, styles.label]}>Ảnh hiện trường</Text>
            <Text testID="reporter-photo-count" style={[typography.caption, styles.muted]}>{photos.length}/{MAX_PHOTOS} ảnh</Text>
          </View>
          <View style={[styles.photoGrid, photos.length === 0 && styles.emptyPhotoGrid]} pointerEvents={submitting || draftLocked ? "none" : "auto"}>
            {photos.map((uri, index) => (
              <View key={`${uri}-${index}`} style={styles.photoWrapper}>
                <View style={styles.photoFrame}>
                <Image source={{ uri }} style={styles.photo} accessibilityLabel={`Ảnh hiện trường ${index + 1}`} />
                <PhotoUploadStatus progressPercent={submitting && submitProgress?.phase === 'uploading' ? submitProgress.photoPercentages?.[photoItem(uri)?.id ?? ''] : undefined} item={photoItem(uri)} index={index} active={busyPhotoIds.includes(photoItem(uri)?.id ?? '')} />
                <Pressable
                  onPress={() => void removePhoto(index)}
                  style={styles.photoRemove}
                  accessibilityRole="button"
                  accessibilityLabel={`Xoá ảnh ${index + 1}`}
                  testID={`remove-photo-${index}`}
                >
                  <View style={styles.photoRemoveBadge}>
                    <MaterialIcons name="close" size={16} color={colors.secondary} />
                  </View>
                </Pressable>
                </View>
                <PhotoDetails photo={pendingDraft?.photos.find(photo => photo.uri === uri) ?? photoMeta.current.get(uri)} index={index} />
              </View>
            ))}
          </View>
          <View style={[styles.photoActions, (submitting || draftLocked) && styles.photoActionsDisabled]} pointerEvents={submitting || draftLocked ? "none" : "auto"}>
            {photos.length < MAX_PHOTOS ? (
              <Pressable
                onPress={() => {
                  setCameraReady(false);
                  setCameraOpen(true);
                }}
                disabled={!permission?.granted}
                style={({ pressed }) => [styles.photoAdd, photos.length === 0 && styles.primaryPhotoTile, pressed && styles.photoAddPressed]}
                accessibilityRole="button"
                accessibilityLabel="Chụp ảnh hiện trường"
                testID="add-photo"
              >
                <MaterialIcons name="photo-camera" size={24} color={colors.accentText} />
                <Text style={[typography.labelLg, styles.photoAddText]}>Chụp ảnh</Text>
              </Pressable>
            ) : null}
          </View>
          {errors.photos ? (
            <Text testID="reporter-photo-error" accessibilityRole="alert" accessibilityLiveRegion="polite" style={[typography.caption, styles.error]}>{errors.photos}</Text>
          ) : null}
          {!permission?.granted ? (
            <View style={styles.permissionRow}>
              <Text style={[typography.caption, styles.gpsText]}>
                Cần cấp quyền camera để chụp ảnh hiện trường.
              </Text>
              <Button variant="secondary" title="Cấp quyền" onPress={handleCameraPermission} />
            </View>
          ) : null}

          {!submitting ? <Pressable testID="open-photo-status" onPress={() => router.push(REPORTER_UPLOADS)}
            accessibilityRole="button" accessibilityLabel="Trạng thái ảnh" style={styles.statusLink}>
            <MaterialIcons name="photo-library" size={20} color={colors.secondary} />
            <Text style={[typography.bodyMd, styles.muted, styles.statusLinkLabel]}>Trạng thái ảnh</Text>
            <MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
          </Pressable> : null}
          </View>
          <View testID="description-section" onTouchStart={() => { if (descriptionFocused.current) useReporterKeyboard.getState().setOpening(true); }} style={styles.formSection}
            onLayout={event => { descriptionTop.current = event.nativeEvent.layout.y; }}
            pointerEvents={submitting || draftLocked ? "none" : "auto"}>
          <InputField appearance="warm"
            containerStyle={styles.descriptionField}
            labelStyle={styles.label}
            onPressIn={() => useReporterKeyboard.getState().setOpening(true)}
            label="Mô tả hiện trạng"
            value={description}
            onChangeText={saveDescription}
            placeholder="Đường hư hại như thế nào?"
            onFocus={() => { useReporterKeyboard.getState().setOpening(true); descriptionFocused.current = true; revealDescription(); }}
            onBlur={() => { descriptionFocused.current = false; useReporterKeyboard.getState().setOpening(false); }}
            error={errors.description}
            multiline
            testID="reporter-description"
          />
          <Text testID="reporter-description-count" style={[typography.caption, styles.counter]}>{description.trim().length}/1.000 ký tự</Text>
          {descriptionSaveFailed ? <Pressable accessibilityRole="button" onPress={() => saveDescription(description)}>
            <Text style={[typography.caption, styles.error]}>Chưa lưu được mô tả. Chạm để thử lại.</Text>
          </Pressable> : null}
          </View>
          <View style={[styles.formSection, styles.gpsCard]}>
            <Text style={[typography.labelLg, styles.label]}>Vị trí (không bắt buộc)</Text>
            <View style={styles.gpsRow}>
              <MaterialIcons name={coords ? 'my-location' : 'location-off'} size={20} color={colors.secondary} />
              <Text style={[typography.caption, styles.gpsText]}>{gpsLoading ? 'Đang lấy vị trí…' : coords ? 'Vị trí ảnh chính' : gpsStatus}</Text>
            </View>
            {coords ? <Text testID="reporter-coordinate" style={[typography.caption, styles.fieldHint]}>{coords.latitude.toFixed(6)}, {coords.longitude.toFixed(6)}{coords.accuracyMeters !== null ? ` · Sai số khoảng ${Math.round(coords.accuracyMeters)} m` : ' · Chưa có sai số'}</Text> : null}
            {errors.coords ? <Text style={[typography.caption, styles.error]}>{errors.coords}</Text> : null}
          </View>
          {draftLocked && !submitting && !submitError ? <Text style={[typography.caption, styles.muted]}>Lần gửi trước chưa hoàn tất. Nội dung và ảnh vẫn được giữ.</Text> : null}

          {submitError ? (
            <View style={styles.errorRow}>
              <MaterialIcons name="error-outline" size={16} color={colors.error} />
              <Text style={[typography.caption, styles.error]}>{submitError}</Text>
            </View>
          ) : null}

          <View style={styles.submitWrapper}>
            <Button
              variant="primary"
              title={submitting ? (submitProgress?.phase === 'readback' ? 'Đang xác nhận…' : submitProgress?.phase === 'submitting' ? 'Đang gửi…' : submitProgress?.phase === 'uploading' ? `Đang tải ảnh ${submitProgress.index}/${submitProgress.total}${submitProgress.uploadPercent === undefined ? '…' : ` · ${submitProgress.uploadPercent}%`}` : submitProgress?.phase === 'verifying' ? `Đã tải ảnh · Đang xác minh ${submitProgress.index}/${submitProgress.total}…` : submitProgress?.phase === 'verified' ? 'Đang chuẩn bị gửi…' : 'Đang chuẩn bị ảnh…') : 'Gửi phản ánh'}
              style={styles.submitButton}
              onPress={handleSubmit}
              loading={submitting}
              progressPercent={submitProgress?.phase === 'uploading' ? submitProgress.uploadPercent : undefined}
              disabled={!restored || submitting}
            />
            {!submitError && !submitting && !isReporterSession(useAuthStore.getState()) ? <Text style={[typography.caption, styles.submitHint]}>Đăng nhập để gửi phản ánh.</Text> : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={cameraOpen} animationType="slide" onRequestClose={closeCamera}>
        <View style={styles.cameraModal}>
          <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" onCameraReady={() => setCameraReady(true)} />
          <SafeAreaView testID="camera-controls" style={styles.cameraControls} edges={['top', 'bottom']}>
          <View style={styles.cameraTopBar}>
            <Pressable
              onPress={closeCamera}
              style={styles.cameraClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng camera"
            >
              <MaterialIcons name="close" size={24} color={header.text} />
            </Pressable>
            <Text style={[typography.titleMd, styles.cameraTitle]}>
              Ảnh {photos.length + 1}/{MAX_PHOTOS}
            </Text>
            <View style={styles.cameraClose} />
          </View>
          {preparingPhoto ? <View testID="camera-processing-status" style={styles.cameraProcessing}>
            <Text accessibilityLiveRegion="polite" style={[typography.bodyMd, styles.cameraProcessingText]}>
              {preparingPhoto === 'PRIMARY' ? 'Đang lấy GPS và chuẩn bị ảnh' : 'Đang chuẩn bị ảnh'}
            </Text>
          </View> : null}
          <View testID="camera-footer" style={styles.cameraFooter}>
            <Pressable
              onPress={handleCapture}
              disabled={!cameraReady || preparingPhoto !== null}
              style={({ pressed }) => [styles.shutter, pressed && styles.shutterPressed, (!cameraReady || preparingPhoto !== null) && styles.shutterDisabled]}
              accessibilityRole="button"
              accessibilityLabel="Chụp ảnh"
              accessibilityState={{ disabled: !cameraReady || preparingPhoto !== null }}
              testID="camera-shutter"
            >
              <MaterialIcons name="camera" size={28} color={header.onMark} />
            </Pressable>
          </View>
          </SafeAreaView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function createStyles(theme: RoadGuardTheme) {
  const { colors, header } = theme;
  return StyleSheet.create({
    recoveryScroll: {
      flexGrow: 1,
      justifyContent: 'center',
      padding: spacing.screenMargin,
      paddingBottom: spacing.xl,
    },
    recoveryCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.cardPadding,
      alignItems: 'center',
      gap: spacing.md,
    },
    recoveryIconCircle: {
      width: 56,
      height: 56,
      borderRadius: radius.full,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    recoverySpinner: {
      marginVertical: spacing.xs,
    },
    recoveryTextGroup: {
      alignItems: 'center',
      gap: spacing.xs,
      width: '100%',
    },
    recoveryTitle: {
      color: colors.neutral,
      textAlign: 'center',
    },
    recoveryMessage: {
      color: colors.secondary,
      textAlign: 'center',
      lineHeight: 21,
    },
    recoveryActions: {
      width: '100%',
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    recoveryButton: {
      minHeight: 48,
      width: '100%',
    },
    safe: { flex: 1, backgroundColor: header.background },
    flex: { flex: 1, backgroundColor: colors.background },
    content: { padding: spacing.screenMargin, paddingBottom: spacing.lg, gap: spacing.sm + spacing.xs },
    formSection: { backgroundColor: colors.surfaceWarm, borderRadius: radius.lg, padding: spacing.cardPadding, borderWidth: 1, borderColor: colors.border },
    statusLink: { minHeight: 48, marginTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    statusLinkLabel: { flex: 1 },
    photoActionsDisabled: { opacity: 0.45 },
    sectionHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.sm },
    muted: { color: colors.secondary },
    reuseSection: { marginBottom: 0 },
    reuseToggle: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    candidateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
    candidatePhoto: { width: 56, height: 56, borderRadius: radius.md },
    candidateAction: { flex: 1 },
    submitButton: { minHeight: 49, borderRadius: radius.md },
    subtitle: { color: colors.secondary, marginTop: spacing.xs, marginBottom: spacing.lg },
    label: { ...typography.titleMd, fontFamily: 'Roboto-Bold', color: colors.neutral },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
    chip: {
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipPressed: { opacity: 0.85 },
    chipText: { color: colors.secondary },
    chipTextSelected: { color: colors.onPrimary },
    gpsCard: {
      gap: spacing.xs,
    },
    gpsRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    gpsText: { color: colors.secondary, flex: 1 },
    gpsRetry: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingHorizontal: spacing.sm },
    gpsRetryText: { color: colors.brandGold },
    photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
    emptyPhotoGrid: { marginBottom: 0 },
    photoWrapper: { width: '48%', minWidth: 120 },
    photoFrame: { position: 'relative', aspectRatio: 1.15, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
    photoActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    photo: { width: '100%', height: '100%', borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.surfaceAlt },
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
      borderRadius: radius.lg,
      borderWidth: 1,
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    primaryPhotoTile: { minHeight: 112, flexDirection: 'column', borderStyle: 'dashed' },
    photoAddPressed: { backgroundColor: colors.surfaceHover },
    photoAddText: { color: colors.accentText },
    permissionRow: { gap: spacing.sm, marginBottom: spacing.md },
    errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.md },
    error: { color: colors.error, flexShrink: 1 },
    submitWrapper: { gap: spacing.sm, marginTop: spacing.sm },
    submitHint: { color: colors.secondary, textAlign: 'center' },
    fieldHint: { color: colors.secondary },
    descriptionField: { marginBottom: 0 },
    counter: { color: colors.secondary, textAlign: 'right', marginTop: spacing.xs },
    cameraModal: { flex: 1, backgroundColor: header.background },
    cameraControls: { flex: 1 },
    cameraTopBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.xs,
      paddingBottom: spacing.xs,
      backgroundColor: header.background,
    },
    cameraClose: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    cameraTitle: { color: header.text },
    cameraProcessing: { marginTop: spacing.sm, marginHorizontal: spacing.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: header.background },
    cameraProcessingText: { color: header.text, textAlign: 'center' },
    cameraFooter: { marginTop: 'auto', alignItems: 'center', paddingBottom: spacing.xl, paddingTop: spacing.lg },
    shutter: {
      width: 64,
      height: 64,
      borderRadius: radius.full,
      backgroundColor: header.mark,
      alignItems: 'center',
      justifyContent: 'center',
    },
    shutterDisabled: { opacity: 0.5 },
    shutterPressed: { backgroundColor: colors.accentStrong },
  });
}

const lightStyles = createStyles(roadGuardThemes.light);
const darkStyles = createStyles(roadGuardThemes.dark);
