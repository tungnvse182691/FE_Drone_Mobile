import { CrewWorkHeader, PointOverview } from '../../src/components/crew/PointScreen';
import { crewTaskDisplayCode } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { CrewOfflineNotice } from '../../src/components/crew/CrewOfflineNotice';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Keyboard, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { Button } from '../../src/components/Button';
import { Chip } from '../../src/components/Chip';
import { CrewTaskStatus } from '../../src/components/CrewTaskStatus';
import { CrewPressable, CrewContentTransition, useCrewReducedMotion } from '../../src/components/crew/CrewMotion';
import { measurementDraftIssues, type DraftIssue } from '../../src/api/crewFastTrackFeedback';
import { measurementSubmitFeedback } from '../../src/utils/crew-draft-feedback';
import {
  formatMeasurementDisplay, isAllowedMeasurementDraft, MEASUREMENT_BLOCKED_CHAR_MESSAGE,
  measurementTextLimitMessage, parseMeasurementText,
} from '../../src/utils/measurementInput';
import { formatMeasurementPolicyRange, formatVietnamDateTime } from '../../src/utils/crew-field-presentation';
import { CrewFastTrackMeasurementGuide, useFastTrackMeasurementPolicy, verifiedMeasurementPolicyRules } from '../../src/components/crew/CrewFastTrackMeasurementGuide';
import { fastTrackP1MeasurementProblem, fastTrackP1MeasurementRules, type FastTrackP1MeasurementRule } from '../../src/api/crewFastTrackP1Contract';
import { readOfflineCrewTask } from '../../src/api/crewOfflineField';
import { currentQueueIdentity, sameQueueIdentity } from '../../src/offline/upload-queue';
import { CREW_ASSIGNMENT_ENDED, isCrewAssignmentEnded } from '../../src/api/crewAssignmentAuthority';
import { CREW_FIELD_REVIEW, CREW_SYNC_DETAILS, CREW_WO_DETAIL } from '../../src/constants/routes';
import { CrewPhotoInfo } from '../../src/components/crew/CrewPhotoInfo';
import { InputField } from '../../src/components/InputField';
import { Toast } from '../../src/components/Toast';
import { CrewTaskBoundary, useCrewIdentity, TASK_MODE_CHIP } from './tasks';
import { repairSupplementBlock, crewLocalReadUnavailable, fieldCapabilityBlock, validateCrewTaskDetail, getFieldInspectionTaskDetailReal, getFieldSubmissionDetailReal, getFieldTaskGeometryReal, getFieldTaskHistoryReal, isCrewResourceId,
  type CrewTask, type FieldTaskGeometry, type FieldMeasurementInput, type FieldPositionProofInput, type FieldSubmissionViewFact, type FieldVisitObservation } from '../../src/api/crewApi';
import { chooseCrewPosition, crewPositionSources, crewPositionInputError } from '../../src/utils/crew-position-proof';
import { currentFieldSupplementReason } from '../../src/utils/crew-field-supplement';
import { prepareFieldRepairSupplement, reconcileFieldDraft, fieldVisitObservationAllowed, validateFieldVisitObservation, localFieldStartAllowsCapture, currentFieldContext, openFieldRuntime, loadFieldDraft, startNewFieldSessionDraft, canResumeUnsentFieldDraft, resumeUnsentFieldDraft, measurementTemplate, saveFieldMeasurements,
  uploadFieldCapture, cancelFieldUpload, uploadAndSubmitFieldDraft, acknowledgeFieldResult, fieldDraftPending, fieldErrorMessage, removeLocalFieldCapture,
  type FieldDraft } from '../../src/api/crewFieldDraft';
import { createCrewEvidencePreviewCache, crewEvidencePreviewMessage, type CrewPreviewEvidence } from '../../src/api/crewEvidencePreview';
import { createCrewEvidencePreviewTrace, type CrewEvidencePreviewTrace } from '../../src/utils/crewEvidencePreviewTrace';
import { prepareRepairSupplement, dispatchRepair, readRepairHistory, repairRuntime, repairErrorMessage } from '../../src/api/crewRepairWorkflow';
import { currentRepairIdentity, type RepairJournalRecord } from '../../src/api/crewRepairDraft';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { CrewChainageCard } from '../../src/components/crew/CrewChainageCard';
import { compareCrewChainage, crewTaskChainage, observedOffsetLabel } from '../../src/utils/crew-chainage';
import { fieldEvidenceForReadback } from '../../src/api/crewFieldReadback';
import {
  crewInstrumentLabel,
  fieldAwaitingRepairLink,
  fieldEvidenceActionModel,
  fieldEvidenceStatus,
  fieldMeasurementTitle,
  fieldMissingReasonLabels,
  fieldSubmissionMissingReasonLabels,
  fieldSubmissionStatusLabel,
  fieldNoticeModel,
  fieldPhotoFeedback,
  fieldSubmissionLinked,
  fieldSubmissionReadinessLabel,
  fieldTaskReadOnly,
  fieldTaskStatusLabel,
} from '../../src/utils/crew-field-presentation';

export {
  crewInstrumentLabel,
  fieldAwaitingRepairLink,
  fieldEvidenceActionModel,
  fieldMeasurementTitle,
  fieldMissingReasonLabels,
  fieldNoticeModel,
  fieldPhotoFeedback,
  fieldSubmissionReadinessLabel,
  fieldSubmissionStatusLabel,
  fieldTaskReadOnly,
  fieldTaskStatusLabel,
};
export {
  fieldEvidenceStatus,
  fieldMissingReasonLabel,
  fieldSubmissionSummary,
} from '../../src/utils/crew-field-presentation';

function safeFieldErrorDetail(error: unknown): string {
  const status=(error as {response?:{status?:number}})?.response?.status;
  const stage=(error as {uploadStage?:unknown})?.uploadStage;
  if (stage === 'upload_put') return status ? `Bước tải bytes trả về HTTP ${status}. URL có chữ ký và lệnh tải vẫn được giữ để đối soát.` : 'Bước tải bytes chưa có kết quả chắc chắn; phiên và lệnh cũ vẫn được giữ.';
  if (status) return `Máy chủ trả về HTTP ${status}. Không tự tạo phiên hoặc gửi lại khi chưa đối soát.`;
  return '';
}

function FieldNotice({model,revision=0,expanded,onToggle}:{model:ReturnType<typeof fieldNoticeModel>;revision?:number;expanded:boolean;onToggle:()=>void}) {
  const identity=JSON.stringify([revision,model]);
  const [dismissedIdentity,setDismissedIdentity]=useState<string|null>(null);
  const swipe=useMemo(()=>PanResponder.create({
    onMoveShouldSetPanResponder:(_,gesture)=>Math.abs(gesture.dx)>12&&Math.abs(gesture.dx)>Math.abs(gesture.dy)*1.5,
    onPanResponderRelease:(_,gesture)=>{
      if(Math.abs(gesture.dx)>=48&&Math.abs(gesture.dx)>Math.abs(gesture.dy)*1.5)setDismissedIdentity(identity);
    },
    onPanResponderTerminationRequest:()=>true,
  }),[identity]);
  if (dismissedIdentity === identity) return null;
  const dismiss = () => setDismissedIdentity(identity);
  return <View style={styles.noticeContainer} {...swipe.panHandlers} onAccessibilityEscape={dismiss}>
    <CrewOfflineNotice title={model.title} summary={model.summary} detail={model.detail}
      tone={model.tone === 'pending' ? 'info' : model.tone} expanded={expanded} onToggle={onToggle} onDismiss={dismiss} />
  </View>;
}
export function fieldRequestIsCurrent(requestSequence: number, latestSequence: number): boolean { return requestSequence === latestSequence; }

export function measurementValidationMessage(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  if (/^[-−]/.test(raw)) return 'Nhập một số từ 0 trở lên.';
  if (!/^(\d+[.,]?\d*|[.,]\d+)$/.test(raw)) return 'Nhập một số từ 0 trở lên, ví dụ 12,5.';
  const [intPartRaw, fracRaw = ''] = raw.replace(',', '.').split('.');
  const intPart = intPartRaw.replace(/^0+(?=\d)/, '') || '0';
  const frac = fracRaw.replace(/0+$/, '');
  if (fracRaw.length > 6 && frac.length > 6) return 'Tối đa 6 chữ số thập phân.';
  if (intPart.replace(/^0+/, '').length > 13) return 'Giá trị vượt giới hạn 9.999.999.999.999,999999.';
  const canonical = frac ? `${intPart}.${frac}` : intPart;
  const num = Number(canonical);
  if (!Number.isFinite(num) || num < 0) return 'Nhập một số từ 0 trở lên.';
  if (String(num) !== canonical) return 'Giá trị có quá nhiều chữ số để gửi chính xác. Giảm số chữ số có nghĩa, ứng dụng không tự làm tròn.';
  return null;
}
function chainageValidationMessage(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  const number = Number(raw.replace(',', '.'));
  return Number.isFinite(number) && number >= 0 ? null : 'Nhập một số từ 0 trở lên.';
}

export default function CrewFieldReviewScreen() {
  const params=typeof useLocalSearchParams==='function'?useLocalSearchParams<{submissionId?:string|string[]; submitted?:string}>():{};
  const readOnly = params.submitted === '1' || params.submissionId != null;
  return <CrewTaskBoundary operational={false} localDraft={!readOnly}>{task => {
    if (!readOnly) return <CrewFieldReviewScreenContent task={task} />;
    const submissionId = params.submissionId ?? task.detail?.latestSubmissionId;
    return <SubmittedRevisionScreen key={JSON.stringify([task.detail?.assignmentId, submissionId])} task={task} submissionId={submissionId} latest={params.submissionId == null} />;
  }}</CrewTaskBoundary>;
}

function SubmissionFact({ label, value }: { label: string; value: string }) {
  return <View style={styles.submissionFact}>
    <Text style={styles.submissionFactLabel}>{label}</Text>
    <Text style={styles.submissionFactValue}>{value}</Text>
  </View>;
}

function SubmissionPosition({ proof }: { proof: FieldPositionProofInput | null | undefined }) {
  const kind = proof?.kind;
  const label = proof == null ? 'Hồ sơ chưa khai vị trí'
    : kind === 'UNKNOWN' ? 'Đã khai chưa xác định được vị trí'
      : kind === 'POSITION_CHECKLIST' ? 'Đối chiếu vị trí tại hiện trường'
        : kind === 'GPS_CAPTURE' ? 'GPS khai trong hồ sơ' : 'Chưa nhận diện được cách ghi nhận vị trí';
  const chainage = proof?.observedChainageMeters;
  return <View style={styles.submissionSection}>
    <Text accessibilityRole="header" style={styles.submissionSectionTitle}>Vị trí đã khai</Text>
    <SubmissionFact label="Cách ghi nhận" value={label} />
    {typeof chainage === 'number' && Number.isFinite(chainage) ? (
      <View style={styles.chainageHighlight}>
        <Text style={styles.submissionFactLabel}>Lý trình quan sát</Text>
        <View style={styles.chainageValueRow}>
          <Text style={styles.chainageValue}>{chainage.toLocaleString('vi-VN', { maximumFractionDigits: 12 })}</Text>
          <Text style={styles.chainageUnit}>m</Text>
        </View>
      </View>
    ) : null}
    {kind === 'GPS_CAPTURE' && Number.isFinite(proof?.latitude) && Number.isFinite(proof?.longitude) ?
      <SubmissionFact label="Tọa độ GPS" value={`${proof?.latitude}, ${proof?.longitude}`} /> : null}
  </View>;
}

function SubmissionMeasurements({ submission, awaitingReview }: { submission: FieldSubmissionViewFact; awaitingReview?: boolean }) {
  const visit = submission.visitObservation;
  const measurements = submission.measurements ?? [];
  const visitOutcomeTitle = visit?.outcome === 'DEFECT_NOT_OBSERVED'
    ? 'Không thấy lỗi tại hiện trường'
    : visit?.outcome === 'SITE_INACCESSIBLE'
      ? 'Không tiếp cận được vị trí'
      : 'Kết quả chuyến kiểm tra chưa nhận diện';
  const visitOutcomeIcon: keyof typeof MaterialIcons.glyphMap = visit?.outcome === 'DEFECT_NOT_OBSERVED'
    ? 'fact-check'
    : visit?.outcome === 'SITE_INACCESSIBLE'
      ? 'location-off'
      : 'info-outline';
  const visitStatusNote = visit?.outcome === 'DEFECT_NOT_OBSERVED'
    ? (awaitingReview
      ? 'Đã ghi nhận không thấy lỗi tại hiện trường (không áp dụng số đo) — đang chờ PM đánh giá.'
      : 'Đã ghi nhận không thấy lỗi tại hiện trường (không áp dụng số đo tại thời điểm nộp).')
    : visit?.outcome === 'SITE_INACCESSIBLE'
      ? (awaitingReview
        ? 'Đã ghi nhận không tiếp cận được vị trí (chưa thể đo) — đang chờ PM đánh giá.'
        : 'Đã ghi nhận không tiếp cận được vị trí tại thời điểm nộp.')
      : (awaitingReview
        ? 'Hồ sơ chưa có dữ liệu đo, đang chờ PM đánh giá.'
        : 'Hồ sơ chưa có dữ liệu đo tại thời điểm nộp.');
  return <>
    {visit ? <View style={styles.submissionSection}>
      <Text accessibilityRole="header" style={styles.submissionSectionTitle}>Kết quả tại hiện trường</Text>
      <View style={styles.visitOutcomeBanner}>
        <MaterialIcons name={visitOutcomeIcon} size={20} color={colors.primaryDark} />
        <Text style={styles.visitOutcomeText}>{visitOutcomeTitle}</Text>
      </View>
      <View style={styles.visitFactsBox}>
        <SubmissionFact label="Thời điểm ghi nhận" value={formatVietnamDateTime(visit.occurredAt)} />
        {visit.inspectedArea ? <SubmissionFact label="Phạm vi đã kiểm tra" value={visit.inspectedArea} /> : null}
        <SubmissionFact label="Mô tả / Ghi chú hiện trường" value={visit.detail} />
      </View>
      <View style={styles.visitStatusNote}>
        <MaterialIcons name="schedule" size={16} color={colors.secondary} />
        <Text style={[styles.muted, styles.flex]}>{visitStatusNote}</Text>
      </View>
    </View> : null}
    {measurements.length ? <View style={styles.submissionSection}>
      <Text accessibilityRole="header" style={styles.submissionSectionTitle}>Số đo hiện trường</Text>
      {measurements.map((m, index) => <View key={m.sampleId} style={[styles.measurementResult, index > 0 && styles.measurementResultDivider]}>
        <Text style={styles.resultMeasureLabel}>{fieldMeasurementTitle(m.type)}</Text>
        <Text style={m.value == null ? styles.resultMeasureLabel : styles.resultMeasureValue}>
          {formatMeasurementDisplay(m.value, m.unit)}
        </Text>
        {m.value == null && m.unknownReason ? <Text style={styles.muted}>{m.unknownReason}</Text> : null}
        <View style={styles.measurementMetadata}>
          <SubmissionFact label="Dụng cụ" value={crewInstrumentLabel(m.instrument)} />
          <SubmissionFact label="Phương pháp" value={m.method || 'Chưa có thông tin'} />
        </View>
        {m.latitude != null && m.longitude != null ?
          <SubmissionFact label="Tọa độ đo" value={`${m.latitude}, ${m.longitude}`} /> : null}
      </View>)}
    </View> : null}
  </>;
}

type SubmittedPhoto = CrewPreviewEvidence & { caption: string };
type SubmittedPreview = { photo: SubmittedPhoto; request: AbortController; contextKey: string; trace?: CrewEvidencePreviewTrace } & (
  { phase: 'loading'; percent?: number } | { phase: 'decoding' | 'ready'; uri: string; endDecode?: () => void } | { phase: 'error'; message: string }
);

function SubmittedEvidence({ submission, projectId, busy }: {
  submission: FieldSubmissionViewFact; projectId: string; busy: boolean;
}) {
  const rows = useMemo(() => fieldEvidenceForReadback(submission), [submission]);
  const [cache] = useState(createCrewEvidencePreviewCache);
  const [activePreview, setPreview] = useState<SubmittedPreview | null>(null);
  const request = useRef<AbortController | null>(null);
  const fetchingPhoto = useRef<string | null>(null);
  const { scope } = useCrewIdentity();
  const context = currentFieldContext(projectId, submission.taskId);
  const contextKey = context && context.scope === scope ? JSON.stringify([context, submission.id]) : null;
  const preview = activePreview?.contextKey === contextKey ? activePreview : null;
  const reduced = useCrewReducedMotion();
  const close = useCallback(() => {
    request.current?.abort();
    request.current = null;
    fetchingPhoto.current = null;
    setPreview(null);
  }, []);
  useFocusEffect(useCallback(() => {
    setPreview(null);
    return () => {
      close();
      cache.release(true);
    };
  }, [contextKey, cache, close]));
  const [thumbs, setThumbs] = useState<Record<string,string>>({});
  const thumbRequest = useRef<AbortController | null>(null);
  const loadedThumbs = useRef(new Set<string>());
  const decodingThumb = useRef<{ key: string; uri: string; finish: () => void } | null>(null);
  const showingPhoto = !!preview;
  // Read the authorized reference for this submission. Never substitute a draft by its position.
  useFocusEffect(useCallback(() => {
    loadedThumbs.current.clear();
    setThumbs({});
    return () => { thumbRequest.current?.abort(); setThumbs({}); };
  }, [contextKey, rows]));
  useFocusEffect(useCallback(() => {
    if (!contextKey || busy || showingPhoto) return;
    const current = currentFieldContext(projectId, submission.taskId);
    if (!current || JSON.stringify([current, submission.id]) !== contextKey) return;
    const controller = new AbortController();
    thumbRequest.current = controller;
    const { signal } = controller;
    // One transfer at a time. A tap on the full viewer always takes priority.
    void Promise.resolve().then(async () => {
      for (const { declaration, reference, fileId } of rows) {
        if (signal.aborted || request.current) return;
        if (!fileId) continue;
        const key = JSON.stringify([contextKey, declaration.captureOriginId, fileId, declaration.checksumSha256]);
        if (loadedThumbs.current.has(key)) continue;
        try {
          const uri = await cache.open(current, { ...declaration, fileId, originalActorId: reference?.originalActorId }, signal);
          if (signal.aborted) return;
          // The private cache retains only two files. Let Android decode this one before advancing.
          await new Promise<void>(resolve => {
            const finish = () => {
              clearTimeout(timeout);
              signal.removeEventListener('abort', finish);
              if (decodingThumb.current?.finish === finish) decodingThumb.current = null;
              resolve();
            };
            const timeout = setTimeout(finish, 5000);
            decodingThumb.current = { key, uri, finish };
            signal.addEventListener('abort', finish);
            setThumbs(previous => ({ ...previous, [key]: uri }));
          });
        } catch {
          if (signal.aborted) return;
          setThumbs(previous => ({ ...previous, [key]: '' }));
        }
      }
    });
    return () => controller.abort();
  }, [contextKey, busy, showingPhoto, rows, cache, projectId, submission.id, submission.taskId]));
  const openPhoto = async (photo: SubmittedPhoto) => {
    if (!context || !contextKey || busy || fetchingPhoto.current === photo.fileId) return;
    thumbRequest.current?.abort();
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    fetchingPhoto.current = photo.fileId;
    const trace = createCrewEvidencePreviewTrace();
    const loading = { photo, request: controller, contextKey, trace };
    setPreview({ ...loading, phase: 'loading' });
    try {
      const uri = await cache.open(context, photo, controller.signal, trace, percent => {
        if (request.current === controller) setPreview({ ...loading, phase: 'loading', percent });
      });
      if (request.current === controller) setPreview({ ...loading, phase: 'decoding', uri, endDecode: trace?.begin('image-decode') });
    } catch (error) {
      if (request.current !== controller) return;
      trace?.log('open-error');
      cache.discard(photo.fileId);
      const key = JSON.stringify([contextKey, photo.captureOriginId, photo.fileId, photo.checksumSha256]);
      loadedThumbs.current.delete(key);
      setThumbs(previous => ({ ...previous, [key]: '' }));
      setPreview({ ...loading, phase: 'error', message: crewEvidencePreviewMessage(error) });
    } finally {
      if (request.current === controller) fetchingPhoto.current = null;
    }
  };
  return <View style={styles.submissionSection}>
    <View style={styles.resultHeading}>
      <Text accessibilityRole="header" style={styles.submissionSectionTitle}>Ảnh bằng chứng</Text>
      <Text style={styles.submissionRevision}>{rows.length} ảnh</Text>
    </View>
    {rows.map(({ declaration: evidence, reference, fileId }, index) => {
      const label = evidence.purpose === 'AFTER' ? 'Sau sửa chữa' : evidence.purpose === 'BEFORE' ? 'Hiện trạng' : 'Đo kiểm';
      const caption = `Ảnh ${index + 1} · ${label}`;
      const key = JSON.stringify([contextKey, evidence.captureOriginId, fileId, evidence.checksumSha256]);
      const uri = thumbs[key];
      const row = <>
        <View style={styles.submissionPhotoThumb}>
          {uri ? <Image source={{uri}} resizeMode="cover" resizeMethod="resize" style={StyleSheet.absoluteFill}
            accessibilityLabel={`Ảnh thu nhỏ ${index+1}`}
            onLoad={() => { if (decodingThumb.current?.key === key && decodingThumb.current.uri === uri) loadedThumbs.current.add(key); }}
            onLoadEnd={() => {
              const pending = decodingThumb.current;
              if (pending?.key === key && pending.uri === uri) pending.finish();
            }}
            onError={() => {
              loadedThumbs.current.delete(key);
              setThumbs(prev => prev[key] === uri ? { ...prev, [key]: '' } : prev);
            }}/>
            : fileId && contextKey && uri === undefined && !busy ? <ActivityIndicator color={colors.primaryDark}/> :
              <MaterialIcons name="image-not-supported" size={24} color={colors.secondary} accessible={false} />}
        </View>
        <View style={styles.flex}>
          <Text style={styles.submissionPhotoOrdinal}>Ảnh {index + 1}</Text>
          <Text style={styles.resultMeasureLabel}>{label}</Text>
          <Text style={fileId ? styles.actionLabel : styles.muted}>{fileId ? 'Xem ảnh' : 'Chưa có tệp ảnh'}</Text>
        </View>
        {fileId ? <MaterialIcons name="chevron-right" size={22} color={colors.primaryDark} accessible={false} /> : null}
      </>;
      return <View key={evidence.captureOriginId} style={styles.submissionPhotoItem}>
        {fileId ? <CrewPressable accessibilityRole="button" accessibilityLabel={`Xem ảnh ${index + 1}: ${label}`}
          accessibilityState={{ disabled: busy }} disabled={busy}
          onPress={() => void openPhoto({ ...evidence, fileId, originalActorId: reference?.originalActorId, caption })}
          style={({ pressed }) => [styles.submissionPhoto, pressed && styles.refreshPressed]}>{row}</CrewPressable> :
          <View style={styles.submissionPhoto}>{row}</View>}
        <View style={styles.submissionPhotoMetadata}>
          <CrewPhotoInfo label={caption} coordinates={evidence.coordinates} capturedAt={evidence.capturedAt} localMetadata={false} serverMetadata triggerVariant="inline" />
        </View>
      </View>;
    })}
    <Modal visible={!!preview} transparent animationType={reduced ? 'none' : 'fade'}
      onRequestClose={() => { preview?.trace?.log('viewer-closed'); close(); }}
      onShow={() => { if (preview && request.current === preview.request) preview.trace?.log('viewer-shown'); }}>
      {preview ? <SafeAreaView style={styles.previewBackdrop} accessibilityViewIsModal>
        <Text style={styles.previewCaption} accessibilityRole="header">{preview.photo.caption}</Text>
        <View style={styles.previewBody}>
          {preview.phase === 'decoding' || preview.phase === 'ready' ?
            <Image accessibilityLabel={preview.photo.caption} source={{ uri: preview.uri }}
              style={[styles.previewImage, preview.phase === 'decoding' && styles.previewDecoding]} resizeMode="contain"
              onLoad={() => {
                if (request.current !== preview.request || preview.phase !== 'decoding') return;
                preview.endDecode?.();
                preview.trace?.log('image-on-load');
                setPreview(active => active?.request === preview.request && active.phase === 'decoding'
                  ? { ...active, phase: 'ready' } : active);
              }}
              onError={() => {
                if (request.current !== preview.request) return;
                preview.trace?.log('decode-error');
                cache.discard(preview.photo.fileId);
                setPreview({ photo: preview.photo, request: preview.request, contextKey: preview.contextKey, phase: 'error',
                  message: crewEvidencePreviewMessage(Error('field_preview_decode')) });
              }} /> : null}
          {preview.phase === 'loading' || preview.phase === 'decoding' ? <View style={styles.previewStatus}>
            <ActivityIndicator color={colors.brandGold} />
            <Text accessibilityLiveRegion="polite" style={styles.previewCaption}>
              {preview.phase === 'loading' ? (preview.percent ? `Đang tải ảnh… ${preview.percent}%` : 'Đang tải ảnh…') : 'Đang hiển thị ảnh…'}
            </Text>
          </View> : null}
          {preview.phase === 'error' ? <View style={styles.previewStatus}>
            <Text accessibilityRole="alert" style={styles.previewCaption}>{preview.message}</Text>
            <Button appearance="warm" variant="secondary" title="Thử lại" onPress={() => void openPhoto(preview.photo)} />
          </View> : null}
        </View>
        <Button appearance="warm" variant="secondary" title="Đóng ảnh" style={styles.previewClose}
          onPress={() => { preview.trace?.log('viewer-closed'); close(); }} />
      </SafeAreaView> : null}
    </Modal>
  </View>;
}

function EarlierSubmissionLink({ task, parentId }: { task: CrewTask; parentId: string | null }) {
  const router = useRouter();
  return isCrewResourceId(parentId) ? <Button appearance="warm" variant="secondary" title="Xem lần gửi trước"
    onPress={() => router.push({ pathname: CREW_FIELD_REVIEW, params: { id: task.id, projectId: task.projectId, submissionId: parentId } })} /> : null;
}

function SubmittedRevisionScreen({ task, submissionId, latest = false }: { task: CrewTask; submissionId?: string | string[] | null; latest?: boolean }) {
  const router = useRouter();
  const [verified, setVerified] = useState<{ data: FieldSubmissionViewFact; scope: string } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setVerified(null); setError(''); setLoading(true);
    const context = currentFieldContext(task.projectId, task.id);
    const scope = JSON.stringify(context);
    const current = () => !controller.signal.aborted && controller === request.current &&
      JSON.stringify(currentFieldContext(task.projectId, task.id)) === scope;
    try {
      if (!context || !isCrewResourceId(submissionId)) throw Error('field_lineage_invalid');
      const { data } = await getFieldSubmissionDetailReal(task.projectId, task.id, submissionId, controller.signal);
      if (data?.id !== submissionId || data.taskId !== task.id) throw Error('field_lineage_invalid');
      if (current()) setVerified({ data, scope });
    } catch (e) {
      if (current()) setError(fieldErrorMessage(e));
    } finally {
      if (current()) setLoading(false);
    }
  }, [submissionId, task.projectId, task.id]);
  useFocusEffect(useCallback(() => {
    void load();
    return () => { request.current?.abort(); };
  }, [load]));
  const result = verified?.scope === JSON.stringify(currentFieldContext(task.projectId, task.id)) ? verified?.data : null;
  const repair = task.detail?.repairContext;
  const linked = !!result && latest && fieldSubmissionLinked(result, repair);
  const repairDecided = repair?.attempt?.review?.decision === 'ACCEPT' ||
    (repair?.status === 'Confirmed' && repair.finalDecision?.result === 'CONFIRMED');
  return <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Hồ sơ đã gửi" showBack/>}>
    <View style={styles.content}>
      {loading?<ActivityIndicator color={colors.brandGold}/>:null}
      {error?<Card style={styles.card}><Text accessibilityLiveRegion="polite" style={styles.errorTitle}>{error}</Text>
        <Button appearance="warm" variant="secondary" title="Tải lại hồ sơ" disabled={loading} onPress={()=>void load()}/></Card>:null}
      {result?<>
        <Card style={styles.card}>
        <View style={styles.resultHeading}>
          <Text accessibilityRole="header" style={styles.submissionTitle}>Hồ sơ đã gửi</Text>
          <Text style={styles.submissionRevision}>Lần nộp {result.revision}</Text>
        </View>
        {latest ? <Chip label={linked && fieldAwaitingRepairLink(result.readiness, result.missingReasons)
          ? 'Đã liên kết lượt sửa chữa' : fieldSubmissionStatusLabel(result)}
          variant={result.readiness === 'READY' ? 'approved' : 'status-pending'} uppercase={false} /> : null}
        <SubmissionMeasurements submission={result} awaitingReview={latest && task.status === 'Submitted' && !linked}/>
        </Card>
        <Card style={styles.card}><SubmissionPosition proof={result.locationProof}/></Card>
        {fieldSubmissionMissingReasonLabels(result).length ? <View style={styles.missingBox} accessibilityLiveRegion="polite">
          <View style={styles.missingHeader}><MaterialIcons name="info-outline" size={18} color={colors.primaryDark}/><Text style={styles.missingTitle}>{Array.isArray(result.currentRepair?.missingReasons) ? 'Trạng thái hiện tại' : 'Thông tin còn thiếu'}</Text></View>
          <Text style={styles.missingSummary} numberOfLines={2}>{fieldSubmissionMissingReasonLabels(result).join(' · ')}</Text>
        </View> : null}
        <Card style={styles.card}><SubmittedEvidence key={result.id} submission={result} projectId={task.projectId} busy={loading}/></Card>
        <EarlierSubmissionLink task={task} parentId={result.parentId === result.id ? null : result.parentId}/>
        {latest && repair ? <Button appearance="warm" variant="secondary"
          title={linked || repairDecided ? 'Xem hồ sơ hoàn tất' : 'Kiểm tra và gửi hồ sơ hoàn tất'}
          onPress={() => {
            if (request.current?.signal.aborted || verified?.scope !== JSON.stringify(currentFieldContext(task.projectId, task.id))) return;
            router.push({ pathname: '/(crew)/complete', params: { id: task.id, projectId: task.projectId } });
          }} /> : null}
      </>:null}
    </View>
  </SafeAreaScreen>;
}
function FieldEvidenceScreen({header,children}:{header:React.ReactNode;children:React.ReactNode}) {
  const insets=useSafeAreaInsets();
  return <SafeAreaScreen appearance="crew" header={header} contentContainerStyle={{flex:1,padding:0,paddingBottom:insets.bottom}}>{children}</SafeAreaScreen>;
}
type MeasurementSaveRequest = {
  context: NonNullable<ReturnType<typeof currentFieldContext>>;
  sequence: number;
  values: FieldMeasurementInput[];
  proof: FieldPositionProofInput | null;
  invalid: boolean;
};

function MeasurementLocationField({ measurement, onChange, issue }: {
  measurement: FieldMeasurementInput;
  onChange: (locationReason: string) => void;
  issue?: string;
}) {
  const [focused, setFocused] = useState(false);
  const { latitude, longitude, locationReason } = measurement;
  if (latitude != null && longitude != null) {
    return <Text style={issue?styles.errorText:styles.muted}>{issue??`GPS quan sát trong hồ sơ máy chủ: ${latitude}, ${longitude}`}</Text>;
  }
  const error = measurementTextLimitMessage('locationReason', locationReason)??issue;
  if (!focused && locationReason?.trim() && !error) return null;
  return <InputField appearance="warm" label="Lý do số đo chưa có GPS"
    value={locationReason ?? ''} error={error ?? undefined} onChangeText={onChange}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}/>;
}

function CrewFieldReviewScreenContent({ task }: { task: CrewTask }) {
  const router = useRouter();
  const params=typeof useLocalSearchParams==='function'?useLocalSearchParams<{supplement?:string;signed?:string;local?:string;section?:string;sampleId?:string;validation?:string}>():{};
  const supplementMode=params.supplement==='1';
  const signedMode=params.signed==='1';
  const explicitLocal=params.local==='1'||signedMode;
  const identity=useCrewIdentity();
  const [draft,setDraft]=useState<FieldDraft|null>(null);
  const [offlineMeasurementRules,setOfflineMeasurementRules]=useState<FastTrackP1MeasurementRule[]|'unavailable'|null>(null);
  const [measurements,renderMeasurements]=useState<FieldMeasurementInput[]>([]);
  const measurementValues=useRef(measurements);
  const setMeasurements=(next:FieldMeasurementInput[]|((previous:FieldMeasurementInput[])=>FieldMeasurementInput[]))=>{
    const values=typeof next==='function'?next(measurementValues.current):next;
    measurementValues.current=values;
    renderMeasurements(values);
    return values;
  };
  const [measurementSaveState,setMeasurementSaveState]=useState<'idle'|'saving'|'saved'|'failed'|'invalid'>('idle');
  const measurementPending=useRef<MeasurementSaveRequest|null>(null);
  const measurementTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const lastMeasurementWrite=useRef(0);
  const cancelMeasurementTimer=()=>{
    if(measurementTimer.current!==null)clearTimeout(measurementTimer.current);
    measurementTimer.current=null;
  };
  const measurementWriting=useRef<Promise<boolean>|null>(null);
  const measurementLeaving=useRef(false);
  const [visitObservation,setVisitObservation]=useState<FieldVisitObservation|null>(null);
  const [visitTouched,setVisitTouched]=useState({area:false,detail:false});
  const newMainSampleId = useRef<string | null>(null);
  const [showMeasurementChoices,setShowMeasurementChoices]=useState(false);
  const [showMeasurements,setShowMeasurements]=useState(params.section==='measurements');
  const [showPosition,setShowPosition]=useState(params.section==='position');
  const [showEvidenceHelp,setShowEvidenceHelp]=useState(false);
  const [showEvidenceSection,setShowEvidenceSection]=useState(params.section==='evidence');
  const [failedLocalPhotos,setFailedLocalPhotos]=useState<string[]>([]);
  const [localPreview,setLocalPreview]=useState<string|null>(null);
  const returnToEvidence=useRef<ReturnType<typeof currentFieldContext>>(null);
  const [showAssessmentHelp,setShowAssessmentHelp]=useState(false);
  const [editingSampleId,setEditingSampleId]=useState<string|null>(params.sampleId??null);
  const [showRecoveryDetail,setShowRecoveryDetail]=useState(false);
  const [rawValues,setRawValues]=useState<Record<string,string>>({});
  const [inputHints,setInputHints]=useState<Record<string,string>>({});
  const [locationProof,setLocationProof]=useState<FieldPositionProofInput|null>(null);
  const [chainage,setChainage]=useState('');
  const [observedSource,setObservedSource]=useState<string|null>(null);
  const [positionGeometry,setPositionGeometry]=useState<FieldTaskGeometry|null>(null);
  const [latest,setLatest]=useState<FieldSubmissionViewFact|null>(null);
  const [verifiedTask,setVerifiedTask]=useState<CrewTask['detail']|null>(null);
  const [verifiedEtag,setVerifiedEtag]=useState('');
  const [previousMeasurements,setPreviousMeasurements]=useState<FieldMeasurementInput[]>([]);
  const [busy,setBusy]=useState(false), busyRef=useRef(false);
  const [busyAction,setBusyAction]=useState('');
  const [loading,setLoading]=useState(true), [error,setError]=useState('');
  const [replayConfirmed,setReplayConfirmed]=useState<{key:string;context:string}|null>(null);
  const [repairRecovery,setRepairRecovery]=useState<RepairJournalRecord|null>(null);
  const [repairRecoveryConfirmed,setRepairRecoveryConfirmed]=useState<{key:string;context:string}|null>(null);
  const [notice,setNoticeText]=useState(''),[noticeRevision,setNoticeRevision]=useState(0),[noticeDetail,setNoticeDetail]=useState('');
  const [pointsPending,setPointsPending]=useState(false);
  const setNotice=useCallback((message:string)=>{setPointsPending(false);setNoticeText(message);setNoticeRevision(value=>value+1);},[]);
  const [fieldSupplementReason,setFieldSupplementReason]=useState<string|null>(null);
  const [localRecoveryBlocked,setLocalRecoveryBlocked]=useState(false);
  const [resumableScope,setResumableScope]=useState<string|null>(null);
  const [assignmentEnded,setAssignmentEnded]=useState(false);
  const [historicalDraft,setHistoricalDraft]=useState<FieldDraft|null>(null);
  const [localRecoveryError,setLocalRecoveryError]=useState('');
  const [recoveryDecision,setRecoveryDecision]=useState<'new'|'replay'|null>(null);
  const [serverLoaded,setServerLoaded]=useState(false);
  const [submitAttempted,setSubmitAttempted]=useState(false);
  const [localOnly,setLocalOnly]=useState(false);
  // The boundary scopes this snapshot to the current actor, session, environment and task.
  // Definitive read failures revoke it until a successful read replaces it.
  const localSnapshot=useRef(task.detail ? {data:task.detail,etag:task.etag??''} : null);
  const [deleteTarget,setDeleteTarget]=useState<string|null>(null),[showErrorDetail,setShowErrorDetail]=useState(false);
  const [cancelTarget,setCancelTarget]=useState<string|null>(null);
  const [cancelling,setCancelling]=useState(false),cancelRef=useRef(false);
  // A completed cancel/readback must still stop the current group before its next photo.
  const uploadCancelSequence=useRef(0);
  const [uploadingCaptureId,setUploadingCaptureId]=useState<string|null>(null);
  const active=useRef(true);
  const loadSequence=useRef(0);
  const context=()=>currentFieldContext(task.projectId,task.id);
  const current=(c: NonNullable<ReturnType<typeof context>>)=>active.current&&JSON.stringify(context())===JSON.stringify(c);
  const [transferProgress,setTransferProgress]=useState<{captureId:string;percent:number}|null>(null);
  const reduced = useCrewReducedMotion();
  const loadRepairRecovery=useCallback(async(c:NonNullable<ReturnType<typeof context>>,fieldSubmissionId?:string)=>{
    const sequence=loadSequence.current;
    if(!supplementMode){setRepairRecovery(null);return;}
    const i=currentRepairIdentity(task.projectId,task.id);if(!i){setRepairRecovery(null);return;}
    try {
      const rows=await readRepairHistory(i,repairRuntime(i),true);
      const row=rows.filter(value=>value.operation==='supplement'&&(!fieldSubmissionId||value.payload.fieldSubmissionId===fieldSubmissionId)).at(-1)??null;
      if(current(c)&&loadSequence.current===sequence)setRepairRecovery(row);
    } catch(e) { if(current(c)&&loadSequence.current===sequence) { setNotice(repairErrorMessage(e)); setNoticeDetail('Không đọc được trạng thái đọc lại từ máy chủ.'); } }
  },[supplementMode,task.id,task.projectId]);
  const load=useCallback(async(refresh=false)=>{
    const c=currentFieldContext(task.projectId,task.id);if(!c)return;
    const sequence=++loadSequence.current;
    setFieldSupplementReason(null);
    setOfflineMeasurementRules(null);
    const isLatest=()=>current(c)&&fieldRequestIsCurrent(sequence,loadSequence.current);
    setLoading(true);setError('');setLocalOnly(false);setReplayConfirmed(null);setRepairRecoveryConfirmed(null);setRecoveryDecision(null);setResumableScope(null);
    cancelMeasurementTimer();
    lastMeasurementWrite.current=0;
    setMeasurementSaveState(refresh&&measurementPending.current?'failed':'idle');
    if(!refresh){measurementPending.current=null;setDraft(null);setLatest(null);setVerifiedTask(null);setVerifiedEtag('');setPreviousMeasurements([]);setServerLoaded(false);}
    let saved:FieldDraft|null=null, localError='', historical:FieldDraft|null=null;
    let revokedDraft=false;
    try {
      const runtime=await openFieldRuntime(c);
      if(!current(c))return;
      try{saved=await loadFieldDraft(c,runtime);}catch(e){
        revokedDraft=(e as Error | null)?.message==='field_assignment_reassigned';
        localError=fieldErrorMessage(e);
        if((e as Error)?.message==='field_previous_session_requires_reconciliation'){
          try{historical=await runtime.recoveryRead?.()??null;}catch(recoveryError){localError=fieldErrorMessage(recoveryError);}
        }
      }
    }catch(e){localError=fieldErrorMessage(e);}
    if(!isLatest())return;
    setLocalRecoveryBlocked(!!localError);setLocalRecoveryError(localError);setHistoricalDraft(historical);
    if(localError){setDraft(null);setNotice(`Không thể dùng nháp của phiên này: ${localError} Dữ liệu cũ vẫn được giữ nguyên.`);}
    try {
      const signedFastTrack=signedMode&&localSnapshot.current?.data.mode==='CONDITIONAL_FT';
      if(explicitLocal&&(!refresh||signedFastTrack)) {
        const snapshot=localSnapshot.current;
        if(!snapshot||localError||revokedDraft)throw Error('crew_editor_source_missing');
        validateCrewTaskDetail(snapshot.data,snapshot.etag,task.projectId,task.id,c.actor);
        let rules: FastTrackP1MeasurementRule[]|'unavailable'|null=null;
        if(signedFastTrack&&!supplementMode){
          const queueIdentity=currentQueueIdentity();
          try {
            if(!queueIdentity||queueIdentity.actor!==c.actor||queueIdentity.scope!==c.scope||queueIdentity.environment!==c.environment)
              throw Error('crew_editor_session_changed');
            const source=await readOfflineCrewTask(queueIdentity,task.projectId,task.id);
            if(!isLatest()||!sameQueueIdentity(queueIdentity))return;
            if(source.snapshot.taskVersion!==snapshot.data.version||source.snapshot.assignmentId!==snapshot.data.assignmentId)
              throw Error('crew_editor_snapshot_changed');
            rules=fastTrackP1MeasurementRules(source.snapshot,task.projectId,c.actor);
          }catch{
            if(!isLatest()||(queueIdentity&&!sameQueueIdentity(queueIdentity)))return;
            rules='unavailable';
          }
        }
        setOfflineMeasurementRules(rules);
        setDraft(saved);setLatest(null);setVerifiedTask(snapshot.data);setVerifiedEtag(snapshot.etag);setLocalOnly(true);
        setPositionGeometry(null);setRepairRecovery(null);setAssignmentEnded(false);
        setVisitObservation(saved?.visitObservation??null);setLocationProof(saved?.locationProof??null);setObservedSource(null);
        setChainage(saved?.locationProof?.observedChainageMeters==null?'':String(saved.locationProof.observedChainageMeters));setRawValues({});
        const defaultSample=measurementTemplate(snapshot.data.requiredMeasurementType,randomUUID());
        const preferredUnit=Array.isArray(rules)?rules.find(rule=>rule.code===defaultSample?.type)?.unit:undefined;
        const initial=defaultSample&&preferredUnit
          ? measurementTemplate(snapshot.data.requiredMeasurementType,defaultSample.sampleId,preferredUnit)
          : defaultSample;
        newMainSampleId.current=saved?.measurements.length?null:initial?.sampleId??null;
        setMeasurements(saved?.measurements.length?saved.measurements:initial?[initial]:[]);
        return;
      }
      const fresh=await getFieldInspectionTaskDetailReal(task.projectId,task.id);
      validateCrewTaskDetail(fresh.data,fresh.etag,task.projectId,task.id,c.actor);
      if(!isLatest())return;
      const previous=fresh.data.latestSubmissionId ? (await getFieldSubmissionDetailReal(task.projectId,task.id,fresh.data.latestSubmissionId)).data : null;
      if(previous&&(previous.taskId!==task.id||previous.id!==fresh.data.latestSubmissionId))throw Error('field_lineage_invalid');
      if(!isLatest())return;
      if(!localError)setDraft(saved);
      setAssignmentEnded(false);
      localSnapshot.current=fresh;
      setLatest(previous);setVerifiedTask(fresh.data);setVerifiedEtag(fresh.etag);setServerLoaded(true);
      if (!signedMode && historical?.repairClaim && !historical.command) {
        const resumable = await canResumeUnsentFieldDraft(c, historical.scope);
        if (!isLatest()) return;
        if (resumable) setResumableScope(historical.scope);
      }
      setPositionGeometry(null);
      if(fresh.data.segmentSetId&&!fresh.data.slabId){
        try{const geometry=await getFieldTaskGeometryReal(task.projectId,task.id);if(isLatest())setPositionGeometry(geometry.data);}
        catch{/* Geometry may be source_not_ready. Route/slab authority remains the task DTO. */}
        if(!isLatest())return;
      }
      await loadRepairRecovery(c,saved?.result?.id);
      if(!isLatest())return;
      if(!refresh&&!localError){setObservedSource(null);setLocationProof(saved?.locationProof??null);setChainage(saved?.locationProof?.observedChainageMeters==null?'':String(saved.locationProof.observedChainageMeters));setRawValues({});}
      const initial=measurementTemplate(fresh.data.requiredMeasurementType,randomUUID());
      const prior = previous?.measurements?.length ? previous.measurements : [];
      setPreviousMeasurements(prior);
      if (!refresh && !localError) {
        setVisitObservation(saved?.visitObservation??null);
        newMainSampleId.current = saved?.measurements.length ? null : initial?.sampleId ?? null;
        setMeasurements(saved?.measurements.length ? saved.measurements : initial ? [initial] : []);
      }
      if(fresh.data.status==='SupplementRequired'&&!fresh.data.repairContext&&previous){
        try{
          const history=await getFieldTaskHistoryReal(task.projectId,task.id);
          if(!isLatest())return;
          const currentTask=await getFieldInspectionTaskDetailReal(task.projectId,task.id);
          validateCrewTaskDetail(currentTask.data,currentTask.etag,task.projectId,task.id,c.actor);
          if(!isLatest())return;
          if(currentTask.data.version===fresh.data.version&&currentTask.data.latestSubmissionId===previous.id&&currentTask.data.assignmentId===fresh.data.assignmentId)
            setFieldSupplementReason(currentFieldSupplementReason(currentTask.data,previous,history));
        }catch{/* Keep an explicit unavailable message; never substitute a previous review. */}
      }
    } catch(e){if(isLatest()){
      setServerLoaded(false);setVerifiedTask(null);setVerifiedEtag('');
      const unavailable=crewLocalReadUnavailable(e);
      if(isCrewAssignmentEnded(e)||(revokedDraft&&unavailable)){
        localSnapshot.current=null;
        setAssignmentEnded(true);
        setDraft(null);
        return;
      }
      if(!unavailable){localSnapshot.current=null;setAssignmentEnded(false);}
      const snapshot=localSnapshot.current;
      if(unavailable&&snapshot&&!localError){
        try {
          validateCrewTaskDetail(snapshot.data,snapshot.etag,task.projectId,task.id,c.actor);
          setDraft(saved);setLatest(null);setVerifiedTask(snapshot.data);setVerifiedEtag(snapshot.etag);setLocalOnly(true);
          setPositionGeometry(null);setRepairRecovery(null);
          if(!refresh){
            setObservedSource(null);
            setVisitObservation(saved?.visitObservation??null);
            setLocationProof(saved?.locationProof??null);
            setChainage(saved?.locationProof?.observedChainageMeters==null?'':String(saved.locationProof.observedChainageMeters));
            setRawValues({});
            const initial=measurementTemplate(snapshot.data.requiredMeasurementType,randomUUID());
            newMainSampleId.current = saved?.measurements.length ? null : initial?.sampleId ?? null;
            setMeasurements(saved?.measurements.length?saved.measurements:initial?[initial]:[]);
          }
        }catch{localSnapshot.current=null;setError('Dữ liệu đã tải không còn hợp lệ. Kết nối mạng để kiểm tra lại.');}
      }else{setError(fieldErrorMessage(e));setNoticeDetail('Không đọc được trạng thái nhiệm vụ từ máy chủ.');}
    }}
    finally{if(isLatest())setLoading(false);}
  },[loadRepairRecovery,task.id,task.projectId,identity.scope,signedMode,explicitLocal,supplementMode]);
  useFocusEffect(useCallback(()=>{
    active.current=true;setBusy(busyRef.current);setCancelling(cancelRef.current);
    if(!busyRef.current){setBusyAction('');setUploadingCaptureId(null);}
    const evidenceContext=returnToEvidence.current;
    returnToEvidence.current=null;
    if(evidenceContext)setShowEvidenceSection(JSON.stringify(evidenceContext)===JSON.stringify(currentFieldContext(task.projectId,task.id)));
    void load();return()=>{
      if(measurementTimer.current!==null)void flushMeasurementSave(true);
      active.current=false;setShowEvidenceSection(false);setLocalPreview(null);};
  },[load,task.projectId,task.id]));
  const block=localRecoveryBlocked?'Cần đối soát nháp cũ trước khi lưu hoặc gửi hồ sơ.':!identity.user||!identity.scope||!verifiedTask||loading||!serverLoaded?'Kết nối mạng để xác minh trạng thái và gửi hồ sơ.':fieldCapabilityBlock(verifiedTask,verifiedEtag,identity.user.id,'submit');
  const captureBlock=localRecoveryBlocked?'Cần đối soát nháp cũ trước khi thêm ảnh.':!identity.user||!identity.scope||!verifiedTask||loading?'Chưa xác minh trạng thái nhiệm vụ mới nhất từ máy chủ.':signedMode&&draft?.offlineStart&&localFieldStartAllowsCapture(draft,verifiedTask,identity.user.id)?null:fieldCapabilityBlock(verifiedTask,verifiedEtag,identity.user.id,'capture');
  const evidenceModel=fieldEvidenceActionModel(verifiedTask?.status, captureBlock, draft?.captures.length ?? 0);
  const taskReadOnly=fieldTaskReadOnly(verifiedTask?.status);
  const supplementAllowed=verifiedTask?.repairContext?.attempt?.review?.decision==='SUPPLEMENT'&&!!identity.user&&!repairSupplementBlock(verifiedTask,verifiedEtag,identity.user.id);
  const repairContext=verifiedTask?.repairContext;
  const finalConfirmed=repairContext?.status==='Confirmed'&&repairContext.finalDecision?.result==='CONFIRMED';
  const repairAccepted=repairContext?.attempt?.review?.decision==='ACCEPT';
  const linkedSubmission=!!latest?.id&&!!repairContext?.attempt?.attemptId&&repairContext.attempt.effectiveSubmissionId===latest.id;
  const displayedLink=!!latest&&fieldSubmissionLinked(latest,repairContext);
  const unlinkedIntake=!!latest&&serverLoaded&&!latest.currentRepair&&!displayedLink&&fieldAwaitingRepairLink(latest.readiness,latest.missingReasons);
  const frozen=!!draft?.command;
  const measurementFrozen=frozen||!!draft?.offlineRepair;
  const normalCaptureAvailable=!draft?.offlineRepair||draft.offlineRepair.operations.length===(draft.offlineRepair.fastTrack?2:3);
  const visitAllowed=!!verifiedTask&&fieldVisitObservationAllowed(verifiedTask)&&!draft?.repairClaim&&!supplementMode;
  const positionSources=crewPositionSources(verifiedTask,positionGeometry);
  const positionInputError=crewPositionInputError(locationProof,chainage,positionSources.segments);
  const pmChainage=crewTaskChainage(verifiedTask,!loading&&!localRecoveryBlocked&&!assignmentEnded&&
    verifiedTask?.id===task.id&&verifiedTask?.projectId===task.projectId&&verifiedTask?.assignedToUserId===identity.user?.id&&
    verifiedEtag===`"${verifiedTask?.version}"`);
  const editorPin=pmChainage.pin&&identity.scope?JSON.stringify([identity.scope,pmChainage.pin]):null;
  // A draft from a past binding is still shown by the existing editor. Only
  // compare observations explicitly edited against this validated source.
  const positionComparison=!positionInputError&&observedSource===editorPin&&locationProof&&chainage.trim()!==''
    ?compareCrewChainage(pmChainage,{...locationProof,observedChainageMeters:Number(chainage.replace(',','.'))},
      pmChainage.pin,positionSources.segments.map(s=>s.id)):null;
  const editObservedOffset=(value:string)=>{
    if(!busy&&!measurementFrozen&&isAllowedMeasurementDraft(value)){setObservedSource(editorPin);setChainage(value);}
  };
  const normalMeasurement=(verifiedTask?.mode==='NORMAL'||verifiedTask?.mode==='CONDITIONAL_FT')&&!draft?.repairClaim&&!supplementMode;
  const repairMeasurement=verifiedTask?.mode==='NORMAL'||verifiedTask?.mode==='CONDITIONAL_FT';
  const photoUploadAvailable=repairMeasurement&&!supplementMode&&!signedMode&&serverLoaded&&!taskReadOnly&&!evidenceModel.readOnly&&!frozen;
  const pendingPhotos=draft?.captures.filter(c=>!c.verified&&c.cancelState!=='CONFIRMED')??[];
  const cancelledPhotoCount=draft?.captures.filter(c=>c.cancelState==='CONFIRMED').length??0;
  const photoCancelPending=pendingPhotos.some(c=>!!c.cancelState);
  const fastTrack=verifiedTask?.mode==='CONDITIONAL_FT';
  const requiredMeasurementType = verifiedTask?.requiredMeasurementType ?? 0;
  const mainMeasurement = requiredMeasurementType ? measurementTemplate(requiredMeasurementType, 'required') : null;
  const showFastTrackRequirements = fastTrack && normalMeasurement && !taskReadOnly && !frozen && (!signedMode||offlineMeasurementRules!==null);
  const measurementPolicy = useFastTrackMeasurementPolicy(
    task.projectId, task.id, !signedMode && showFastTrackRequirements && !!draft && serverLoaded && !loading,
    verifiedTask?.version ?? undefined, repairContext?.bindingId, repairContext?.itemVersion,
  );
  const policyRules = signedMode
    ? Array.isArray(offlineMeasurementRules)?offlineMeasurementRules:null
    : verifiedMeasurementPolicyRules(measurementPolicy.view);
  const mainPolicyUnit = policyRules?.find(rule => rule.code === mainMeasurement?.type)?.unit;
  const newMainSample = measurements.find(value => value.sampleId === newMainSampleId.current)?.sampleId;
  const policyTemplates = policyRules ? [1,2,3,4,5,6].flatMap(type => {
    const template = measurementTemplate(type, 'choice');
    const rule = template && policyRules.find(candidate => candidate.code === template.type);
    return template && rule ? [{type, template, rule}] : [];
  }) : [];
  const unsupportedPolicyRules = policyRules && policyRules.length !== policyTemplates.length;
  const requirements = [
    ...(mainMeasurement ? [{type: requiredMeasurementType, code: mainMeasurement.type, label: 'Loại đo chính'}] : []),
    ...policyTemplates.filter(({template}) => template.type !== mainMeasurement?.type).map(({type,template}) =>
      ({type, code: template.type, label: 'Tiêu chí sửa nhanh'})),
  ];
  const compactSignedMeasurements = signedMode && showFastTrackRequirements;
  const missingSignedMeasurements = compactSignedMeasurements
    ? requirements.filter(({code}) => !measurements.some(m => m.type === code))
    : [];
  const signedMeasurementCodes = compactSignedMeasurements ? Array.from(new Set([
    ...requirements.map(({code}) => code),
    ...measurements.map(({type}) => type),
  ])) : [];
  const measurementStatus = (type: string) => measurements.some(m =>
    m.type === type && m.state === 'KNOWN' && m.value !== null && Number.isFinite(m.value) && m.value >= 0);
  const addMeasurement = (type: number) => {
    if(!canSaveMeasurements())return;
    const rule = policyTemplates.find(candidate => candidate.type === type)?.rule;
    const template = measurementTemplate(type, randomUUID(), rule?.unit);
    if(!template)return;
    const existing = measurementValues.current.find(m => m.type === template.type);
    if (!existing) void queueMeasurementSave(setMeasurements(values => [...values,template]));
    setEditingSampleId(existing?.sampleId ?? template.sampleId);
    setShowMeasurementChoices(false);
  };
  const submitDisabled=busy||cancelling||frozen||normalMeasurement||!!block;
  const showMeasurementFeedback=fastTrack&&!signedMode&&!taskReadOnly&&!frozen&&
    (submitAttempted||(normalMeasurement&&params.validation==='assessment'&&params.section==='measurements'));
  const ordinaryMeasurementIssues=submitAttempted&&!fastTrack&&!visitObservation?measurementDraftIssues(measurements).filter(issue=>issue.invalid):[];
  const measurementFeedback=showMeasurementFeedback?measurementSubmitFeedback(measurements):ordinaryMeasurementIssues;
  const feedbackBySample=new Map(measurementFeedback.map(issue=>[issue.sampleId,issue.message]));
  const invalidChainage=!!chainageValidationMessage(chainage);
  const fieldSubmitIssue=(source:FieldDraft, firstMeasurementIssue?:DraftIssue):DraftIssue|undefined=>{
    if(firstMeasurementIssue)return firstMeasurementIssue;
    if(invalidChainage)return {section:'position',message:'Nhập lý trình quan sát hợp lệ.'};
    if(!source.captures.length&&!latest?.evidence?.length)return {section:'evidence',message:'Thêm ảnh bằng chứng.'};
  };
  const submitIssue=submitAttempted&&!submitDisabled&&fastTrack&&draft?fieldSubmitIssue(draft,measurementFeedback[0]):undefined;
  const submitIssueSample=submitIssue?.sampleId?measurements.find(m=>m.sampleId===submitIssue.sampleId):undefined;
  const openSubmitIssue=(issue:DraftIssue)=>{
    if(busy||cancelling||measurementFrozen||taskReadOnly)return;
    if(issue.section==='measurements'){setEditingSampleId(issue.sampleId??null);setShowMeasurements(true);}
    else if(issue.section==='position')setShowPosition(true);
    else setShowEvidenceSection(true);
  };
  const historicalCancelPending=historicalDraft?.captures.some(c=>c.cancelState==='REQUESTED'||c.cancelState==='UNKNOWN'||(c.cancelState==='BLOCKED'&&!(c.verified&&c.upload?.status==='VERIFIED')));
  const historicalSettled=!!historicalDraft&&!fieldDraftPending(historicalDraft)&&!historicalCancelPending;
  const canStartFreshSession=!taskReadOnly&&historicalSettled;
  const readOnlyHistoricalDraft=taskReadOnly&&historicalSettled;
  const canResumeHistorical=!!historicalDraft&&resumableScope===historicalDraft.scope&&canStartFreshSession;
  const recoverHistorical=async(action:'new'|'read'|'replay'|'resume')=>{
    if(busyRef.current||cancelRef.current)return;
    const c=context();if(!c||!current(c)||!historicalDraft||!serverLoaded)return;
    if(action==='replay'&&recoveryDecision!=='replay')return;
    if(action==='new'&&(recoveryDecision!=='new'||!canStartFreshSession))return;
    if(action==='resume'&&!canResumeHistorical)return;
    busyRef.current=true;setBusy(true);setRecoveryDecision(null);
    try {
      if(action==='new')await startNewFieldSessionDraft(c);
      else if(action==='resume')await resumeUnsentFieldDraft(c,historicalDraft.scope);
      else await reconcileFieldDraft(c,action==='replay',historicalDraft.command?.key);
      if(current(c)){setNotice('');setNoticeDetail('');setShowErrorDetail(false);await load();}
    }catch(e){if(current(c)){setNotice(fieldErrorMessage(e));setNoticeDetail(safeFieldErrorDetail(e));}}
    finally{busyRef.current=false;if(current(c))setBusy(false);}
  };
  const run=async(action:'prepare-supplement'|'bind-supplement'|'save'|'camera'|'upload-all'|'submit'|'replay'|'reconcile'|'recover'|'new')=>{
    if(busyRef.current||cancelRef.current)return;
    if(signedMode&&['submit','replay','bind-supplement','prepare-supplement'].includes(action))return;
    if(action==='upload-all'&&(!photoUploadAvailable||captureBlock||photoCancelPending||!pendingPhotos.length))return;
    if(action==='submit'&&fastTrack&&(submitDisabled||taskReadOnly||!draft))return;
    const c=context();if(!c)return;
    const cancelSequence=uploadCancelSequence.current;
    if(action==='replay'&&(!replayConfirmed||replayConfirmed.key!==draft?.command?.key||replayConfirmed.context!==JSON.stringify(c)))return;
    if(action==='recover'&&(!repairRecovery||repairRecovery.phase==='CONFIRMED'||
      (['PREPARED','PENDING'].includes(repairRecovery.phase)&&(!repairRecoveryConfirmed||repairRecoveryConfirmed.key!==repairRecovery.key||repairRecoveryConfirmed.context!==JSON.stringify(c)))))return;
    busyRef.current=true;setBusy(true);setBusyAction(action);setTransferProgress(null);setNotice('');setNoticeDetail('');setShowErrorDetail(false);setReplayConfirmed(null);
    setRepairRecoveryConfirmed(null);
    try {
      const runtime=await openFieldRuntime(c);
      let saved:FieldDraft;
      if(action==='prepare-supplement') {
        await prepareFieldRepairSupplement(c,runtime);
        if(current(c))await load();
        return;
      }
      if(action==='recover') {
        const i=currentRepairIdentity(task.projectId,task.id);if(!i||!repairRecovery)throw Error('repair_session_changed');
        const result=await dispatchRepair(i,repairRecovery.key,repairRuntime(i));
        if(current(c))setRepairRecovery(result);
        setNotice(result.phase==='CONFIRMED'?'Đã đối soát bổ sung đã lưu từ máy chủ.':'Chưa xác nhận kết quả. Lệnh bổ sung gốc được giữ nguyên.');
        return;
      }
      if(action==='replay'||action==='reconcile')saved=await reconcileFieldDraft(c,action==='replay',draft?.command?.key);
      else if(action==='new')saved=await acknowledgeFieldResult(c);
      else saved=await loadFieldDraft(c,runtime);
      if(!current(c))return;
      if(action==='submit'){
        if(fastTrack){
          if(!current(c))return;
          if(saved.command)throw Error('field_command_pending');
          if(fieldSubmitIssue(saved,measurementSubmitFeedback(measurements)[0])){
            setDraft(saved);
            setSubmitAttempted(true);
            return;
          }
          setSubmitAttempted(false);
        }else if(!visitObservation){
          const invalid=measurementDraftIssues(measurements).filter(issue=>issue.invalid);
          if(invalid.length){setSubmitAttempted(true);setShowMeasurements(true);setEditingSampleId(invalid[0].sampleId??null);setNotice(invalid.map(issue=>issue.message).join('\n'));setNoticeDetail('Bổ sung các mục đã liệt kê trong Số đo hiện trường.');return;}
        }
      }
      if(action==='save'||action==='submit'||action==='camera') {
        if(saved.command)throw Error('field_command_pending');
        if(!visitObservation&&Object.values(rawValues).some(v=>parseMeasurementText(v).kind==='error'))throw Error('field_measurement_limit_exceeded');
        if(action==='submit'&&!visitObservation&&measurements.some(m=>measurementTextLimitMessage('instrument',m.instrument)||measurementTextLimitMessage('method',m.method)||measurementTextLimitMessage('unknownReason',m.unknownReason)||measurementTextLimitMessage('locationReason',m.locationReason)))throw Error('field_measurement_limit_exceeded');
        if(chainage.trim()!==''&&(!Number.isFinite(Number(chainage.replace(',','.')))||Number(chainage.replace(',','.'))<0))throw Error('field_measurements_required');
        const proof=locationProof?{...locationProof,observedChainageMeters:chainage.trim()===''?null:Number(chainage.replace(',','.'))}:null;
        newMainSampleId.current = null;
        if(visitObservation){
          if(!visitAllowed)throw Error('field_visit_observation_not_allowed');
          if(action==='submit')validateFieldVisitObservation(visitObservation);
        }
        if(!saved.offlineRepair)saved=await saveFieldMeasurements(c,visitObservation?[]:measurements,proof,visitObservation);
        if(!current(c))return;
        if(action==='save'&&current(c)){setShowMeasurements(false);setShowPosition(false);setEditingSampleId(null);}
      }
      if(action==='camera') {
        if(current(c)){
          if(showEvidenceSection){returnToEvidence.current=c;setShowEvidenceSection(false);}
          router.push({pathname:'/(crew)/viewfinder',params:{id:task.id,projectId:task.projectId,mode:verifiedTask?.mode==='MEASURE_ONLY'?'MEASUREMENT':saved.repairClaim?'AFTER':'BEFORE',...(supplementMode?{supplement:'1'}:{}),...(signedMode?{signed:'1'}:{}),...(explicitLocal?{local:'1'}:{})}});
        }
        return;
      }
      if(action==='upload-all') {
        if(saved.command)throw Error('field_command_pending');
        if(saved.captures.some(capture=>!capture.verified&&capture.cancelState&&capture.cancelState!=='CONFIRMED'))throw Error('field_upload_cancel_pending');
        // One uploader at a time: all photos share the same durable draft revision.
        for(let index=0;index<saved.captures.length;index++) {
          if(!current(c)||uploadCancelSequence.current!==cancelSequence)return;
          const capture=saved.captures[index];
          if(capture.verified||capture.cancelState==='CONFIRMED')continue;
          setUploadingCaptureId(capture.id);setTransferProgress(null);
          saved=await uploadFieldCapture(saved,index,runtime,(updated,percent)=>{if(current(c)&&uploadCancelSequence.current===cancelSequence){setDraft(updated);setTransferProgress(percent===undefined?null:{captureId:capture.id,percent});}});
          if(!current(c)||uploadCancelSequence.current!==cancelSequence)return;
          if(!saved.captures[index]?.verified)throw Error('field_verification_pending');
          setDraft({...saved});
        }
      }
      if(action==='submit'||action==='bind-supplement') {
        if(action==='submit')saved=await uploadAndSubmitFieldDraft(saved,runtime,(updated,captureId,percent)=>{if(current(c)){setUploadingCaptureId(captureId);setDraft(updated);setTransferProgress(percent===undefined?null:{captureId,percent});}});
        if(current(c))setUploadingCaptureId(null);
        if(supplementMode&&saved.command?.phase==='confirmed') {
          const repairIdentity=currentRepairIdentity(task.projectId,task.id);
          if(!repairIdentity) throw Error('repair_session_changed');
          const rows=await readRepairHistory(repairIdentity,repairRuntime(repairIdentity),true);
          const existing=rows.filter(row=>row.operation==='supplement'&&row.payload.fieldSubmissionId===saved.result?.id).at(-1);
          if(existing) {
            if(current(c))setRepairRecovery(existing);
            setNotice('Bản FIELD đã xác nhận; lệnh bổ sung đã lưu cần được tiếp tục hoặc đối soát riêng.');
            return;
          }
          const command=await prepareRepairSupplement(repairIdentity,saved,repairRuntime(repairIdentity));
          const result=await dispatchRepair(repairIdentity,command.key,repairRuntime(repairIdentity));
          if(result.phase!=='CONFIRMED') {if(current(c))setRepairRecovery(result);throw Error('repair_reconciliation_pending');}
        }
      }
      if(!current(c))return;
      setDraft({...saved});
      setNotice(saved.command?.phase==='confirmed'?'Đã đọc lại và xác nhận hồ sơ từ máy chủ. '+(saved.result?.readiness==='READY'?'Đủ thông tin theo đánh giá máy chủ; chưa phải nghiệm thu.':'Hồ sơ còn thiếu thông tin; chưa được nghiệm thu.'):
        action==='upload-all'?`Ảnh đã được máy chủ xác minh: ${saved.captures.filter(c=>c.verified).length}/${saved.captures.length}. Hồ sơ chưa được gửi.`:saved.command?'Chưa xác nhận kết quả. Lệnh gốc được giữ nguyên.':'Đã lưu nháp cục bộ.');
      if(action==='new')await load();
      else if(saved.command?.phase==='confirmed')await load(true);
    }catch(e){if(current(c)&&uploadCancelSequence.current===cancelSequence){
      setNotice(fieldErrorMessage(e));
      const response = (e as {response?:{status?:number;data?:{code?:string}}})?.response;
      setPointsPending(response?.status === 409 && response.data?.code === 'field_point_work_pending');
      setNoticeDetail(safeFieldErrorDetail(e));
      try{const saved=await loadFieldDraft(c,await openFieldRuntime(c));if(current(c)){setDraft(saved);await loadRepairRecovery(c,saved.result?.id);}}catch{/* keep explicit error; never reset an unresolved command */}
    }}finally{busyRef.current=false;if(current(c)){setBusy(false);setBusyAction('');setUploadingCaptureId(null);}}
  };
  const confirmCancelUpload=()=>{
    const captureId=cancelTarget;setCancelTarget(null);
    if(!captureId||cancelRef.current)return;
    uploadCancelSequence.current++;
    cancelRef.current=true;setCancelling(true);setNotice('');setNoticeDetail('');setShowErrorDetail(false);
    void (async()=>{
      const c=context();
      try {
        if(!c)return;
        const runtime=await openFieldRuntime(c);
        const saved=await loadFieldDraft(c,runtime);
        const index=saved.captures.findIndex(capture=>capture.id===captureId);
        if(index<0)throw Error('field_capture_missing');
        const result=await cancelFieldUpload(saved,index,runtime);
        if(!current(c))return;
        setDraft(result);
        setNotice(result.captures[index].cancelState==='CONFIRMED'?'Đã hủy phiên tải trên máy chủ. Ảnh cục bộ vẫn được giữ.':
          result.captures[index].cancelState==='UNKNOWN'?'Chưa rõ kết quả hủy. Dùng đối soát đúng phiên ảnh này.':'Máy chủ không cho hủy phiên hiện tại. Đã đọc lại trạng thái; ảnh vẫn được giữ.');
      } catch(e) {if(c&&current(c)){setNotice(fieldErrorMessage(e));setNoticeDetail(safeFieldErrorDetail(e));}}
      finally {cancelRef.current=false;if(c&&current(c))setCancelling(false);}
    })();
  };
  const removeLocalCapture = (captureId: string) => {if(!busyRef.current&&!cancelRef.current)setDeleteTarget(captureId);};
  const confirmRemoveLocalCapture = () => {
    const captureId=deleteTarget; setDeleteTarget(null); if (!captureId||busyRef.current||cancelRef.current) return;
    void (async () => {
        const ctx = context();
        try {
          if (!ctx) return;
          const saved = await removeLocalFieldCapture(ctx, captureId);
          if (current(ctx)) setDraft(saved);
        } catch (e) { if (ctx && current(ctx)) { setNotice(fieldErrorMessage(e)); setNoticeDetail(safeFieldErrorDetail(e)); } }
      })();
  };
  const canSaveMeasurements=()=>!busyRef.current&&!cancelRef.current&&!loading&&!localRecoveryBlocked&&
    !measurementFrozen&&!taskReadOnly&&!!draft&&!visitObservation;
  const flushMeasurementSave=(leaving=false):Promise<boolean>=>{
    cancelMeasurementTimer();
    if(measurementWriting.current)return measurementWriting.current;
    // One SQLite write at a time. Edits arriving during a write replace only the queued snapshot.
    const write=async()=>{
      while(measurementPending.current){
        const request=measurementPending.current;
        const validContext=()=>active.current&&request.sequence===loadSequence.current&&
          JSON.stringify(currentFieldContext(request.context.projectId,request.context.taskId))===JSON.stringify(request.context);
        const stale=()=>{
          if(measurementPending.current===request)measurementPending.current=null;
          if(active.current&&request.sequence===loadSequence.current)setMeasurementSaveState('failed');
          return false;
        };
        if(!validContext())return stale();
        if(request.invalid){setMeasurementSaveState('invalid');return false;}
        setMeasurementSaveState('saving');
        lastMeasurementWrite.current=Date.now();
        try {
          const saved=await saveFieldMeasurements(request.context,request.values,request.proof,null);
          if(!validContext()){
            if(measurementPending.current&&measurementPending.current!==request)continue;
            return stale();
          }
          setDraft(saved);
        } catch {
          if(measurementPending.current&&measurementPending.current!==request)continue;
          if(!validContext())return stale();
          setMeasurementSaveState('failed');
          return false;
        }
        if(measurementPending.current===request)measurementPending.current=null;
      }
      setMeasurementSaveState('saved');
      return true;
    };
    // On blur, start the pending write while its original focus is still valid.
    const work=(leaving?write():Promise.resolve().then(write)).finally(()=>{measurementWriting.current=null;});
    measurementWriting.current=work;
    return work;
  };
  useEffect(()=>{
    const subscription=AppState.addEventListener('change',state=>{
      if(state!=='active'&&measurementTimer.current!==null)void flushMeasurementSave();
    });
    return ()=>subscription.remove();
  },[]);
  const queueMeasurementSave=(changedValues?:FieldMeasurementInput[],typing=false)=>{
    const c=context();
    if(!c||!current(c)||!canSaveMeasurements())return Promise.resolve(false);
    const values=changedValues??measurementValues.current;
    if(measurementPending.current?.values===values&&measurementPending.current.sequence===loadSequence.current)return flushMeasurementSave();
    const invalid=chainageValidationMessage(chainage)!==null||values.some(value=>value.value!==null&&!Number.isFinite(value.value));
    if(!invalid&&!changedValues&&!measurementPending.current&&JSON.stringify(values)===JSON.stringify(draft?.measurements)&&!draft?.visitObservation)
      return Promise.resolve(true);
    const proof=locationProof?{...locationProof,observedChainageMeters:chainage.trim()===''?null:Number(chainage.replace(',','.'))}:null;
    measurementPending.current={context:c,sequence:loadSequence.current,values,proof,invalid};
    // Save the leading edit immediately. Bound the trailing delay even during
    // continuous typing. Explicit Done, Back and background bypass the timer.
    const elapsed=Date.now()-lastMeasurementWrite.current;
    if(typing&&!invalid&&!measurementWriting.current&&elapsed>=0&&elapsed<200&&AppState.currentState==='active'){
      setMeasurementSaveState('saving');
      measurementTimer.current??=setTimeout(()=>void flushMeasurementSave(),200-elapsed);
      return Promise.resolve(false);
    }
    return flushMeasurementSave();
  };
  useEffect(() => {
    const sampleId = newMainSample;
    if (!sampleId || sampleId !== newMainSampleId.current || !mainPolicyUnit || !showFastTrackRequirements) return;
    const preferred = measurementTemplate(requiredMeasurementType, sampleId, mainPolicyUnit);
    const placeholder = measurementValues.current.find(value => value.sampleId === sampleId);
    if (!preferred || !placeholder || placeholder.value !== null || placeholder.unit === preferred.unit) return;
    // Only an untouched API-080 placeholder adopts the late API-146 unit. If autosave
    // already wrote or queued it, persist the same unit that the editor now shows.
    const alreadyStored = draft?.measurements.some(value => value.sampleId === sampleId) ||
      measurementPending.current?.values.some(value => value.sampleId === sampleId);
    const values = setMeasurements(items => items.map(value => value === placeholder
      ? {...value, unit:preferred.unit} : value));
    if(alreadyStored)void queueMeasurementSave(values);
  }, [mainPolicyUnit, newMainSample, requiredMeasurementType, showFastTrackRequirements]);

  const closeMeasurements=async()=>{
    if(measurementLeaving.current||busyRef.current||cancelRef.current)return;
    Keyboard.dismiss();
    if(measurementFrozen||taskReadOnly){setShowMeasurements(false);return;}
    const c=context(),sequence=loadSequence.current;
    if(!c||!current(c))return;
    measurementLeaving.current=true;
    try {
      if(await queueMeasurementSave()&&!measurementPending.current&&current(c)&&sequence===loadSequence.current){
        newMainSampleId.current=null;
        setShowMeasurements(false);setEditingSampleId(null);setShowMeasurementChoices(false);
      }
    } finally {measurementLeaving.current=false;}
  };
  const update=(sampleId:string,change:Partial<FieldMeasurementInput>)=>{
    if(!canSaveMeasurements())return;
    if (sampleId === newMainSampleId.current && ('value' in change || 'unit' in change)) {
      newMainSampleId.current = null;
    }
    // Preserve immediate saves for pasted/replaced text and discrete choices.
    const previous=measurementValues.current.find(v=>v.sampleId===sampleId);
    // Clearing a value and entering the first reading after a unit change are
    // separate durable edits, even if they happen within the same burst.
    const typing=(change.value!=null&&previous?.value!=null)||(['instrument','method','unknownReason','locationReason'] as const).some(key=>{
      const next=change[key], prior=previous?.[key]??'';
      return typeof next==='string'&&Math.abs(next.length-prior.length)===1&&
        (next.startsWith(prior)||prior.startsWith(next));
    });
    void queueMeasurementSave(setMeasurements(values=>values.map(v=>v.sampleId===sampleId?{...v,...change}:v)),typing);
  };
  const removeMeasurement=(sampleId:string)=>{
    if(!canSaveMeasurements())return;
    const clear=(values:Record<string,string>)=>{const next={...values};delete next[sampleId];return next;};
    setRawValues(clear);setInputHints(clear);setEditingSampleId(null);
    void queueMeasurementSave(setMeasurements(values=>values.filter(v=>v.sampleId!==sampleId)));
  };
  const mode=TASK_MODE_CHIP[task.task_mode];
  const measurementSaveIssue=measurementSaveState==='failed'||measurementSaveState==='invalid';
  const hasSavedMeasurements=measurementSaveState==='saved'||(measurementSaveState==='idle'&&!!draft?.measurements.length);
  const measurementSaveIndicator=!measurementFrozen&&!taskReadOnly?<View style={[
    styles.measurementSaveStatus,
    compactSignedMeasurements&&styles.signedSaveStatus,
    compactSignedMeasurements&&measurementSaveIssue&&styles.signedSaveIssue,
  ]}>
    {measurementSaveState==='saving'?<ActivityIndicator size="small" color={colors.primaryDark}/>:<MaterialIcons
      accessible={false} name={measurementSaveIssue?'error-outline':hasSavedMeasurements?'check-circle-outline':'save-alt'}
      size={16} color={measurementSaveIssue?colors.primaryDark:colors.secondary}/>}
    <Text testID="measurement-save-state" accessibilityLiveRegion="polite" style={[
      styles.measurementKind,compactSignedMeasurements?styles.signedSaveText:styles.flex,
      measurementSaveIssue&&(compactSignedMeasurements?styles.signedMeasurementHintText:styles.errorText),
    ]}>
      {measurementSaveState==='saving'?'Đang lưu…':measurementSaveState==='failed'?'Chưa lưu được':measurementSaveState==='invalid'?
        'Chưa lưu được. Kiểm tra mục chưa hợp lệ.':hasSavedMeasurements?'Đã lưu nháp.':'Tự lưu trên thiết bị'}
    </Text>
    {measurementSaveState==='failed'?<Button appearance="warm" variant="text" title="Thử lại" onPress={()=>void queueMeasurementSave()}/>:null}
  </View>:null;
  const showNotice=!busy&&!loading&&(notice||draft?.result)&&!(localRecoveryBlocked&&notice===`Không thể dùng nháp của phiên này: ${localRecoveryError} Dữ liệu cũ vẫn được giữ nguyên.`);
  const historicalNotice=fieldNoticeModel(notice,draft?.result,noticeDetail);
  const showRepairDecision=serverLoaded&&!!latest&&(finalConfirmed||repairAccepted)&&(!notice||notice.startsWith('Đã đọc'));
  const showLinkedSubmission=serverLoaded&&displayedLink&&!showRepairDecision&&(!notice||notice.startsWith('Đã đọc'));
  const showUnlinkedIntake=unlinkedIntake&&!showRepairDecision&&(!notice||notice.startsWith('Đã đọc'));
  const linkedReview=repairContext?.attempt?.review?.decision;
  const noticeModel=showRepairDecision?{
    title:finalConfirmed?'Đã nghiệm thu':'Hồ sơ đã được chấp nhận',
    tone:'success' as const,
    summary:finalConfirmed?'Hạng mục đã có xác nhận cuối từ người có thẩm quyền.':'Đang chờ xác nhận cuối của người có thẩm quyền.',
        detail:['Kết quả kiểm tra tại thời điểm nộp hồ sơ:',...fieldSubmissionMissingReasonLabels(latest),'Tiến độ sửa chữa hiện tại được đọc riêng từ nhiệm vụ.'].join('\n'),
  }:showLinkedSubmission?{
    title:'Đã nộp hồ sơ sửa chữa',tone:linkedReview==='SUPPLEMENT'?'pending' as const:'success' as const,
    summary:linkedReview==='SUPPLEMENT'?'Quản lý yêu cầu bổ sung':linkedReview?'Xem kết quả đánh giá':'Chờ quản lý đánh giá',
    detail:'Máy chủ đã liên kết hồ sơ ảnh với lượt sửa chữa. Không cần gửi lại ảnh. Kết quả kiểm tra lúc nộp được giữ trong lịch sử; chưa phải xác nhận nghiệm thu.',
  }:showUnlinkedIntake?{
    title:'Đã gửi hồ sơ hiện trường',tone:'pending' as const,
    summary:'Ảnh sau sửa chưa liên kết được lượt sửa chữa',
    detail:'Máy chủ đã nhận hồ sơ hiện trường. Trạng thái liên kết lượt sửa chữa và kết quả đánh giá được xác nhận riêng.',
  }:historicalNotice;
  const photoBatchActions=draft?<>{photoUploadAvailable&&draft.captures.length?<View style={styles.photoBatchActions}>
            <Text style={styles.muted} accessibilityLiveRegion="polite">{`Đã xác minh ${draft.captures.filter(c=>c.verified).length}/${draft.captures.length} ảnh`}</Text>
            {pendingPhotos.length?<Text style={styles.muted}>Chỉ tải ảnh. Gửi hồ sơ ở màn trước.</Text>:null}
            {cancelledPhotoCount?<Text style={styles.muted}>{`${cancelledPhotoCount} ảnh đã hủy · Giữ trên máy, không tải lại.`}</Text>:null}
            {pendingPhotos.length?<Button appearance="warm" variant="secondary" title={busyAction==='upload-all'&&uploadingCaptureId?`Đang tải ảnh ${draft.captures.findIndex(c=>c.id===uploadingCaptureId)+1}/${draft.captures.length}`:'Tải tất cả ảnh'} loading={busy&&busyAction==='upload-all'} disabled={busy||cancelling||!!captureBlock||photoCancelPending} onPress={()=>void run('upload-all')}/>:null}
            {photoCancelPending?<Text style={styles.muted}>Có phiên ảnh đã hủy hoặc đang chờ đối soát. Xem trạng thái tại ảnh tương ứng trước khi tải tiếp.</Text>:null}
          </View>:null}</>:null;
  const photoGroups=[
    {purpose:'BEFORE',title:'Ảnh trước sửa',icon:'photo-camera' as const},
    {purpose:'AFTER',title:'Ảnh sau sửa',icon:'home-repair-service' as const},
    {purpose:'MEASUREMENT',title:'Ảnh đo kiểm',icon:'straighten' as const},
  ].map(group=>({...group,photos:(draft?.captures??[]).map((capture,index)=>({capture,index}))
    .filter(({capture})=>(capture.purpose??'MEASUREMENT')===group.purpose)}))
    .filter(group=>group.photos.length>0||(repairMeasurement&&group.purpose!=='MEASUREMENT'));
  const evidenceCard=draft?<Card style={styles.card}><View style={styles.helpHeading}><MaterialIcons name="photo-library" size={22} color={colors.primaryDark}/><Text style={styles.helpTitle}>Ảnh bằng chứng</Text>{normalMeasurement?<CrewPressable accessibilityRole="button" accessibilityLabel="Hướng dẫn ảnh bằng chứng" accessibilityState={{expanded:showEvidenceHelp}} style={({pressed})=>[styles.helpToggle,pressed&&styles.refreshPressed]} onPress={()=>setShowEvidenceHelp(v=>!v)}><MaterialIcons name={showEvidenceHelp?"expand-less":"help-outline"} size={22} color={colors.secondary}/></CrewPressable>:null}</View>
          {normalMeasurement&&showEvidenceHelp?<Text style={styles.muted}>{signedMode?'Ảnh gốc được giữ trên máy. Sau khi ký hồ sơ, mở Đồng bộ để tải ảnh, xác minh và gửi lại hồ sơ đã ký.':'Ảnh chụp được lưu trên máy trước. Bấm “Tải tất cả ảnh” một lần và chờ xác minh để dùng cho đánh giá trước sửa.'}</Text>:null}
          {!draft.captures.length?<Text style={styles.muted}>{latest?.evidence?.some(e=>e.fileId)?'Ảnh đã gửi được giữ lại. Thêm ảnh nếu cần.':'Chưa có ảnh hiện trường.'}</Text>:null}
          {evidenceModel.readOnly?<Text style={styles.muted}>Trạng thái {evidenceModel.statusLabel}: chỉ xem ảnh và kết quả đọc lại từ máy chủ.</Text>:null}
          {!evidenceModel.readOnly&&captureBlock?<Text style={styles.muted}>{captureBlock}</Text>:null}
          {evidenceModel.canCapture&&!frozen&&normalCaptureAvailable?<View style={styles.addPhotoFooter}><Button appearance="warm" variant="secondary" icon={<MaterialIcons name="add-a-photo" size={20} color={colors.primaryDark}/>} title="Chụp / chọn ảnh" disabled={busy||cancelling} onPress={()=>void run('camera')}/></View>:null}
          <View style={styles.localPhotoList}>{photoGroups.map(group=><View key={group.purpose} style={styles.photoGroup}>
            <View style={styles.photoGroupHeading} accessibilityRole="header" accessibilityLabel={`${group.title} · ${group.photos.length} ảnh`}>
              <MaterialIcons name={group.icon} size={20} color={colors.primaryDark}/>
              <Text style={styles.photoGroupTitle}>{group.title}</Text><Text style={styles.muted}>{group.photos.length} ảnh</Text>
            </View>
            {!group.photos.length?<View style={styles.emptyPhotoGroup}><View style={styles.emptyPhotoThumb}><MaterialIcons name="add-photo-alternate" size={28} color={colors.secondary}/></View><Text style={[styles.muted,styles.flex]}>Chưa có ảnh {group.purpose==='BEFORE'?'trước':'sau'} sửa trong bản nháp này.</Text></View>:null}
            {group.photos.map(({capture:c,index},groupIndex)=>{const feedback=fieldPhotoFeedback(c,uploadingCaptureId===c.id,transferProgress?.captureId===c.id?transferProgress.percent:undefined);
            const evidenceStatus=fieldEvidenceStatus(c);
            const statusLabel=feedback.busy?feedback.label:feedback.verified?'Đã xác minh':c.completed&&!c.cancelState&&c.upload?.status!=='FAILED'?'Đang xác minh':evidenceStatus.label;
            const statusIcon=feedback.verified?'verified':c.cancelState||c.upload?.status==='FAILED'?'error-outline':feedback.busy?'cloud-upload':c.completed||c.upload?.status==='VERIFYING'?'hourglass-top':c.upload?'cloud-upload':'save-alt';
            return <View key={c.id} style={[styles.localPhotoItem,groupIndex>0&&styles.localPhotoDivider]}>
            <View style={styles.localPhotoRow}>
            <View style={[styles.photoFrame,styles.localPhotoFrame]}><CrewPressable accessibilityRole="button" accessibilityLabel={`Xem ảnh trên thiết bị ${index+1}`} style={styles.photoImage} onPress={()=>setLocalPreview(c.uri)}>
              {failedLocalPhotos.includes(c.id)?<View style={styles.localPhotoPlaceholder}><MaterialIcons name="image-not-supported" size={28} color={colors.secondary}/><Text style={styles.visitCounter}>Không mở được ảnh</Text></View>:<Image accessibilityLabel={`Ảnh trên thiết bị ${index+1}`} source={{uri:c.uri}} style={styles.photoImage} resizeMode="cover" onError={()=>setFailedLocalPhotos(ids=>ids.includes(c.id)?ids:[...ids,c.id])}/>}
            </CrewPressable>
              <View pointerEvents="none" style={[styles.photoOverlay,feedback.busy&&styles.photoOverlayBusy]} accessible accessibilityLabel={`Ảnh ${index+1}: ${feedback.label}${feedback.percent===null?'':` ${feedback.percent}%`}`} accessibilityState={{busy:feedback.busy}} accessibilityLiveRegion="polite">
                {feedback.busy?(feedback.percent===null?<ActivityIndicator size="large" color={colors.surface}/>:<View style={styles.photoProgressRing} accessibilityRole="progressbar" accessibilityValue={{min:0,max:100,now:feedback.percent}}><View style={[styles.ringHalf,styles.ringRight]}><View style={[styles.ringArc,styles.arcRight,{transform:[{rotate:`${Math.min(feedback.percent,50)*3.6-135}deg`}]}]}/></View><View style={[styles.ringHalf,styles.ringLeft]}><View style={[styles.ringArc,styles.arcLeft,{transform:[{rotate:`${Math.max(0,feedback.percent-50)*3.6+45}deg`}]}]}/></View><Text style={styles.ringText}>{feedback.percent}%</Text></View>):feedback.verified?<View style={styles.verifiedBadge}><MaterialIcons name="check-circle" size={24} color={colors.success}/></View>:null}
                <View style={styles.photoCaption}><Text style={styles.photoStatus}>{feedback.label}{feedback.percent===null?'':` · ${feedback.percent}%`}</Text></View>
                {feedback.percent!==null?<View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{min:0,max:100,now:feedback.percent}}><View style={[styles.progressFill,{width:`${feedback.percent}%`}]}/></View>:null}
              </View>
              {!draft.offlineRepair&&!c.upload&&!c.uploadAttempt&&!c.completed&&!c.verified&&!frozen&&!busy&&!cancelling?<CrewPressable accessibilityRole="button" accessibilityLabel={`Xóa ảnh cục bộ ${index+1}`} style={styles.removePhoto} onPress={()=>removeLocalCapture(c.id)}><View style={styles.removePhotoIcon}><MaterialIcons name="close" size={18} color={colors.neutral}/></View></CrewPressable>:null}
            </View>
            <View style={styles.localPhotoDetails}>
              <Text style={styles.localPhotoTitle}>Ảnh {index+1}</Text>
              <View style={styles.localPhotoStatus} accessibilityLiveRegion="polite"><MaterialIcons name={statusIcon} size={18} color={feedback.verified?colors.success:colors.secondary}/><Text style={[styles.muted,styles.flex]}>{statusLabel}</Text></View>
              <CrewPhotoInfo triggerVariant="inline" label={`Ảnh ${index+1} · ${c.purpose==='AFTER'?'Sau sửa chữa':c.purpose==='BEFORE'?'Hiện trạng trước sửa':'Đo kiểm'}`} coordinates={c.coordinates} capturedAt={c.capturedAt} localMetadata />
            </View>
            </View>
            {!evidenceModel.readOnly&&!frozen&&serverLoaded?<View style={styles.evidenceActions}>
              {c.upload?.id&&(['PENDING','UPLOADING'].includes(c.upload.status)||['REQUESTED','UNKNOWN','BLOCKED'].includes(c.cancelState??''))?<Button appearance="warm" variant="text" title={c.cancelState?'Đối soát hủy phiên':'Hủy tải lên'} disabled={cancelling||(busy&&uploadingCaptureId!==c.id)} onPress={()=>setCancelTarget(c.id)}/>:null}
            </View>:null}
          </View>;})}
          </View>)}</View>
        </Card>:null;
  if(assignmentEnded)return <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Hồ sơ hiện trường" showBack onBack={()=>router.back()} />}>
    <View style={styles.content}>
      <Card style={[styles.card,styles.recoveryCard]}>
        <View style={styles.recoveryHeading}>
          <MaterialIcons name="swap-horiz" size={24} color={colors.brandGold}/>
          <Text style={[typography.titleMd,styles.assignmentEndedTitle]} accessibilityRole="header" accessibilityLiveRegion="polite">{CREW_ASSIGNMENT_ENDED}</Text>
        </View>
        <Text style={styles.taskTitle}>{task.title||'Nhiệm vụ hiện trường'}</Text>
        {task.wo_code?<DisplayCodeText value={task.wo_code || task.id} style={styles.taskCode} label={crewTaskDisplayCode(task)} />:null}
        <Text style={styles.recoveryCopy}>Lượt giao cũ đã đóng. Nháp và ảnh chưa gửi vẫn được giữ trên thiết bị.</Text>
        <Button appearance="warm" variant="secondary" title="Xem nháp đã lưu" onPress={()=>router.push({pathname:CREW_SYNC_DETAILS,params:{section:'drafts'}})}/>
      </Card>
    </View>
  </SafeAreaScreen>;
  const fieldWorkMode = verifiedTask?.mode ?? task.detail?.mode ?? task.rawMode;
  const workMode = fieldWorkMode === 'NORMAL' ? 'Theo kế hoạch' : fieldWorkMode === 'CONDITIONAL_FT' ? 'Fast Track' : fieldWorkMode === 'MEASURE_ONLY' ? 'Đo kiểm' : 'Hiện trường';
  const after = !!draft?.repairClaim || supplementMode;
  const hasMeasurements = measurements.some(m => measurementStatus(m.type));
  const hasPhotos = !!draft?.captures.length || !!latest?.evidence?.length;
  let visitComplete = false;
  if (visitObservation && visitAllowed) {
    try { validateFieldVisitObservation(visitObservation); visitComplete = true; }
    catch { /* A partial observation stays on the entry step. */ }
  }
  const reviewStep = after && repairMeasurement ? 5 : visitObservation ? (visitComplete ? 3 : 2)
    : hasMeasurements && hasPhotos ? 3 : hasMeasurements || hasPhotos ? 2 : 1;
  const submittedReview = serverLoaded && verifiedTask?.status === 'Submitted' ? latest : null;
  const reviewValues = submittedReview?.measurements ?? (localRecoveryBlocked ? [] : measurements);
  const reviewVisit = submittedReview?.visitObservation ?? (localRecoveryBlocked ? null : visitObservation);
  const reviewThumbnails = draft && !localRecoveryBlocked && (serverLoaded || localOnly) ? draft.captures.slice(0,5).map((photo,index)=><View key={photo.id} style={styles.thumb}>
            {failedLocalPhotos.includes(photo.id) ? <MaterialIcons name="image-not-supported" size={22} color={colors.secondary}/> : <Image resizeMode="cover" source={{uri:photo.uri}} style={StyleSheet.absoluteFill} onError={()=>setFailedLocalPhotos(ids=>ids.includes(photo.id)?ids:[...ids,photo.id])}/>}
            {index===4 && draft.captures.length>5 ? <Text style={styles.morePhotos}>+{draft.captures.length-5}</Text> : photo.verified ? <View style={styles.thumbCheck}><MaterialIcons name="check-circle" size={16} color={colors.success}/></View> : null}
          </View>) : null;
  const sendingIndex = draft?.captures.findIndex(photo => photo.id === uploadingCaptureId) ?? -1;
  const sending = draft?.captures[sendingIndex];
  const feedback = sending && busy ? fieldPhotoFeedback(sending, true,
    transferProgress?.captureId === sending.id ? transferProgress.percent : undefined) : null;
  const percent = feedback?.busy ? (feedback.percent ?? 0) : null;
  const sendingLabel = feedback?.busy ? `${feedback.label === 'Đang kiểm tra' ? 'Đang xác minh' : 'Đang gửi'} ảnh ${sendingIndex+1}/${draft?.captures.length}`
    : busyAction === 'submit' && draft?.captures.length ? (draft.captures.every(c=>c.verified) ? 'Đang gửi hồ sơ…' : 'Đang chuẩn bị ảnh…') : null;
  const workFooter = draft && (serverLoaded || localOnly) && !localRecoveryBlocked && !taskReadOnly && !frozen && (normalMeasurement || !signedMode) ? (
    <View style={styles.workFooter}>
      {normalMeasurement ? <Button appearance="warm" variant="primary" title="Mở theo dõi thi công" disabled={busy} onPress={()=>router.push({pathname:'/(crew)/progress',params:{id:task.id,projectId:task.projectId}})}/> : <Button appearance="warm" variant="primary" title={visitObservation?'Gửi kết quả chuyến kiểm tra':supplementMode?'Gửi bản bổ sung và liên kết lượt sửa chữa':draft.repairClaim?'Gửi hồ sơ đo kiểm sau sửa':latest?'Gửi bổ sung đo kiểm':'Gửi hồ sơ đo kiểm'} loading={busy&&busyAction==='submit'} disabled={submitDisabled||(!visitObservation&&!fastTrack&&(!measurements.length||(!draft.captures.length&&!latest?.evidence?.length)))} onPress={()=>{if(visitObservation)setVisitTouched({area:true,detail:true});void run('submit');}}/>}
    </View>
  ) : null;
  return <SafeAreaScreen appearance="crew" scroll keyboardAware footer={workFooter} header={<>
    <CrewWorkHeader title={after ? 'Hồ sơ sau sửa' : 'Đo kiểm'} mode={workMode} back={()=>router.back()}
      refreshOnly sync={()=>void load(true)} busy={busy||cancelling||loading} />
    {showNotice||showRepairDecision||showLinkedSubmission||showUnlinkedIntake?<FieldNotice model={noticeModel} revision={noticeRevision} expanded={showErrorDetail} onToggle={()=>setShowErrorDetail(v=>!v)}/>:null}
  </>}>
    <View style={styles.content}>
      <View style={styles.workOverview}>
        <PointOverview step={verifiedTask?.status==='Submitted' ? (repairMeasurement ? 5 : 3) : draft && !localRecoveryBlocked ? reviewStep : 0} key={task.id} reviews={[
            {title:'Vị trí hiện trường', detail:[task.route_code,task.chainage,task.section_name].filter(Boolean).join(' · ') || task.title || workMode},
            {title:reviewVisit ? 'Kết quả chuyến kiểm tra' : 'Đo kiểm và hình ảnh',
              detail:reviewVisit ? [reviewVisit.outcome==='SITE_INACCESSIBLE' ? 'Không tiếp cận được' : 'Không thấy lỗi',
                reviewVisit.inspectedArea, reviewVisit.detail, formatVietnamDateTime(reviewVisit.occurredAt)].filter(Boolean).join('\n')
                : reviewValues.length ? reviewValues.map(m=>`${fieldMeasurementTitle(m.type)} · ${formatMeasurementDisplay(m.value,m.unit)}`).join('\n') : 'Chưa có số đo trên thiết bị.',
              content:reviewThumbnails?.length ? <View style={styles.thumbnails}>{reviewThumbnails}</View> : null},
            ...(repairMeasurement ? [
              {title:'Đánh giá trước sửa', detail:serverLoaded && latest ? `Hồ sơ gần nhất · ${fieldSubmissionStatusLabel(latest)}` : 'Chưa có kết quả đánh giá trên thiết bị.'},
              {title:'Thi công', detail:after ? 'Đang lập hồ sơ sau sửa.' : fieldTaskStatusLabel(verifiedTask?.status ?? task.status)},
            ] : []),
            {title:'Gửi hồ sơ', detail:fieldTaskStatusLabel(verifiedTask?.status ?? task.status)},
          ]}
          complete={taskReadOnly} finished={taskReadOnly && verifiedTask?.status==='Submitted'}
          status={<CrewTaskStatus status={verifiedTask?.status ?? task.status} label={fieldTaskStatusLabel(verifiedTask?.status ?? task.status)} />}
          location={task.chainage || task.route_code || workMode} title={task.title || 'Nhiệm vụ hiện trường'}
          subtitle={[task.chainage && task.route_code, task.section_name].filter(Boolean).join(' · ')}
          code={<DisplayCodeText value={task.wo_code || task.id} label={crewTaskDisplayCode(task)} style={styles.workCode}/>} />
      </View>
      {serverLoaded && latest || supplementMode || draft?.repairClaim ? <Card style={[styles.card,styles.taskSummary]}>
        <View style={styles.summaryHeader}>
          {serverLoaded&&latest?<Chip label={displayedLink&&fieldAwaitingRepairLink(latest.readiness,latest.missingReasons)?'Lần gửi trước: Đã liên kết lượt sửa chữa':`Lần gửi trước: ${fieldSubmissionStatusLabel(latest)}`} variant={latest.readiness==='READY'?'approved':'status-pending'} uppercase={false}/>:null}

        </View>
        {serverLoaded&&latest&&(finalConfirmed||repairAccepted)?<Chip label={finalConfirmed?"Sửa chữa: Đã nghiệm thu":"Sửa chữa: Chờ xác nhận cuối"} variant={finalConfirmed?"approved":"status-pending"} uppercase={false}/>:null}
        {supplementMode||draft?.repairClaim?<Text style={styles.muted}>{supplementMode?'Bổ sung hồ sơ sửa chữa':'Đo kiểm sau sửa chữa'}</Text>:null}
      </Card> : null}
      {serverLoaded&&verifiedTask?.status==='SupplementRequired'&&!verifiedTask.repairContext?<Card style={styles.card}>
        <Text style={styles.sectionTitle}>Quản lý yêu cầu bổ sung</Text>
        <Text style={styles.muted} accessibilityLiveRegion="polite">{fieldSupplementReason??'Chưa xác minh được nội dung yêu cầu hiện hành. Tải lại hồ sơ để kiểm tra trước khi bổ sung.'}</Text>
      </Card>:null}
      {serverLoaded&&supplementAllowed?<View style={{gap:spacing.sm}}>
        <Button appearance="warm" variant="secondary" title="Xem yêu cầu bổ sung" onPress={()=>router.push({pathname:'/(crew)/repair-correction',params:{id:task.id,projectId:task.projectId}})}/>
        {supplementMode&&draft?.command?.phase==='confirmed'&&linkedSubmission?<Button appearance="warm" variant="primary" title="Tạo bản bổ sung từ hồ sơ đã xác nhận" disabled={busy||cancelling||localRecoveryBlocked} onPress={()=>void run('prepare-supplement')}/>:null}
        {supplementMode&&draft?.supplement&&draft.command?.phase==='confirmed'&&!linkedSubmission&&!repairRecovery?<Button appearance="warm" variant="primary" title="Liên kết bản bổ sung đã xác nhận" disabled={busy||cancelling||localRecoveryBlocked} onPress={()=>void run('bind-supplement')}/>:null}
      </View>:null}
      {loading?<View style={styles.loadingRow}><ActivityIndicator size="small" color={colors.primaryDark}/><Text style={styles.muted}>Đang tải hồ sơ…</Text></View>:null}
      {error?<CrewOfflineNotice tone="error" title="Không đọc được hồ sơ" summary={error} detail={noticeDetail} expanded={showErrorDetail} onToggle={()=>setShowErrorDetail(v=>!v)} />:null}
      {localRecoveryBlocked ? <CrewOfflineNotice
        title={recoveryDecision ? recoveryDecision === 'new' ? 'Tạo hồ sơ mới?' : 'Gửi lại lệnh gốc?' :
          canStartFreshSession || readOnlyHistoricalDraft ? 'Có nháp từ lần đăng nhập trước' : 'Hồ sơ cần kiểm tra kết quả'}
        summary={recoveryDecision ? undefined : canResumeHistorical ? 'Có thể dùng tiếp ảnh và số đo đã lưu.' :
          readOnlyHistoricalDraft ? 'Hồ sơ chỉ đọc. Nháp cũ vẫn được giữ trên máy.' :
            canStartFreshSession ? 'Nháp cũ được giữ trên máy.' : 'Kiểm tra kết quả hồ sơ cũ trước khi gửi tiếp.'}
        detail={recoveryDecision ? undefined : `${localRecoveryError} Ảnh, số đo và lệnh cũ vẫn được giữ trên thiết bị.`}
        expanded={showRecoveryDetail} onToggle={() => setShowRecoveryDetail(value => !value)}>
        {recoveryDecision?<>
          <Text style={styles.recoveryCopy} accessibilityRole="alert">{recoveryDecision==='new'?'Nháp và ảnh cũ vẫn được giữ. Hồ sơ mới bắt đầu trống.':'Lệnh có thể được gửi nếu máy chủ chưa nhận. Nội dung, khóa và phiên bản gốc được giữ nguyên.'}</Text>
          <View style={styles.recoveryActions}><Button appearance="warm" variant="text" title="Hủy" disabled={busy} onPress={()=>setRecoveryDecision(null)}/><Button appearance="warm" variant="primary" title={recoveryDecision==='new'?'Xác nhận tạo nháp trống':'Xác nhận gửi lại lệnh gốc'} loading={busy} disabled={!serverLoaded} onPress={()=>void recoverHistorical(recoveryDecision)}/></View>
        </>:<>
        {historicalDraft?.command?.phase==='acknowledged'?<><Button appearance="warm" variant="secondary" title="Đọc lại kết quả đã lưu" disabled={busy||!serverLoaded} onPress={()=>void recoverHistorical('read')}/></>:null}
        {historicalDraft?.command?.phase==='pending'?<><Button appearance="warm" variant="secondary" title="Đối soát lệnh gốc" disabled={busy||!serverLoaded} onPress={()=>setRecoveryDecision('replay')}/></>:null}
        {historicalDraft?.captures.some(c=>c.cancelState==='REQUESTED'||c.cancelState==='UNKNOWN'||(c.cancelState==='BLOCKED'&&!(c.verified&&c.upload?.status==='VERIFIED')))?<Text style={styles.muted}>Phiên cũ còn lệnh hủy ảnh chưa đối soát. Cần khôi phục đúng phiên và quyền trước khi tiếp tục; không tạo nháp mới hoặc gửi ảnh khác.</Text>:null}
        {canResumeHistorical?<Button appearance="warm" variant="primary" title="Tiếp tục nháp đã lưu" loading={busy} disabled={!serverLoaded||loading} onPress={()=>void recoverHistorical('resume')}/>:null}
        {canStartFreshSession?<Button appearance="warm" variant={canResumeHistorical?'text':'secondary'} title="Tạo nháp trống cho phiên này" disabled={busy||!serverLoaded||loading} onPress={()=>setRecoveryDecision('new')}/>:null}
        {!historicalDraft?<Text style={styles.muted}>Chưa đọc được hồ sơ cũ. Thử tải lại hồ sơ.</Text>:null}
        </>}
      </CrewOfflineNotice> : null}
      {serverLoaded&&latest?<Card style={styles.card}>
        <View style={styles.resultHeading}>
          <Text accessibilityRole="header" style={styles.submissionTitle}>Hồ sơ đã gửi</Text>
          <Text style={styles.submissionRevision}>Lần nộp {latest.revision}</Text>
        </View>
        {!frozen&&!taskReadOnly?<Text style={styles.muted}>Đây là kết quả lần gửi trước. Thông tin bên dưới là bản bổ sung đang soạn; chỉ cập nhật vào hồ sơ sau khi gửi và được máy chủ nhận.</Text>:null}
        <SubmissionMeasurements submission={latest}
          awaitingReview={verifiedTask?.status === 'Submitted' && !unlinkedIntake && !displayedLink && !finalConfirmed && !repairAccepted} />
        <SubmissionPosition proof={latest.locationProof}/>
        {!showNotice&&!showRepairDecision&&!showLinkedSubmission&&!showUnlinkedIntake&&fieldSubmissionMissingReasonLabels(latest).length?<View style={styles.missingBox} accessibilityLiveRegion="polite">
          <View style={styles.missingHeader}><MaterialIcons name="info-outline" size={18} color={colors.primaryDark}/><Text style={styles.missingTitle}>{Array.isArray(latest.currentRepair?.missingReasons) ? 'Trạng thái hiện tại' : 'Thông tin còn thiếu'}</Text></View>
          <Text style={styles.missingSummary} numberOfLines={2}>{fieldSubmissionMissingReasonLabels(latest).join(' · ')}</Text>
        </View>:null}
        <SubmittedEvidence key={latest.id} submission={latest} projectId={task.projectId} busy={busy||loading}/>
        <EarlierSubmissionLink task={task} parentId={latest.parentId === latest.id ? null : latest.parentId}/>
      </Card>:serverLoaded&&!loading?<Card style={styles.card}><Text style={styles.sectionTitle}>Hồ sơ đã gửi</Text><Text style={styles.muted}>Chưa có hồ sơ đã gửi.</Text></Card>:null}
      {localOnly ? (
        <View style={styles.localSnapshotNotice}>
          <MaterialIcons name="cloud-download" size={20} color={colors.primaryDark} accessible={false} />
          <View style={styles.flex}>
            <Text style={styles.localSnapshotTitle}>Đang dùng bản đã tải</Text>
            <Text style={styles.localSnapshotHint}>Chỉ lưu nháp trên máy. Cần mạng để gửi hồ sơ.</Text>
          </View>
        </View>
      ) : null}
      {draft&&(serverLoaded||localOnly)&&!localRecoveryBlocked?<>
        {!taskReadOnly&&!frozen?<>
        {visitAllowed?<Card style={styles.card}>
          <View style={styles.summaryHeader}><Text accessibilityRole="header" style={styles.sectionTitle}>Kết quả tại hiện trường</Text><MaterialIcons name="fact-check" size={24} color={colors.primaryDark}/></View>
          <Text style={styles.muted}>Chọn kết quả phù hợp với thực tế quan sát.</Text>
          <View style={styles.choiceRow} accessibilityRole="radiogroup" accessibilityLabel="Kết quả tại hiện trường">
            {([{value:null,label:'Ghi số đo'},{value:'DEFECT_NOT_OBSERVED',label:'Không thấy lỗi'},{value:'SITE_INACCESSIBLE',label:'Không tiếp cận được'}] as const).map(choice=>{const selected=(visitObservation?.outcome??null)===choice.value;return <CrewPressable key={choice.value??'measure'} accessibilityRole="radio" accessibilityLabel={choice.label} accessibilityState={{selected,disabled:busy||cancelling}} style={({pressed})=>[styles.positionOption,selected&&styles.positionOptionSelected,pressed&&styles.refreshPressed]} disabled={busy||cancelling} onPress={()=>{
              if(busy||cancelling)return;
              setVisitObservation(choice.value?{outcome:choice.value,occurredAt:visitObservation?.occurredAt??new Date().toISOString(),detail:visitObservation?.detail??'',...(choice.value==='DEFECT_NOT_OBSERVED'?{inspectedArea:visitObservation?.inspectedArea??''}:{})}:null);
              setSubmitAttempted(false);
              setVisitTouched({area:false,detail:false});
            }}><MaterialIcons name={selected?'radio-button-checked':'radio-button-unchecked'} size={22} color={selected?colors.primaryDark:colors.secondary}/><Text style={[styles.positionChoiceLabel,selected&&styles.positionChoiceSelected]}>{choice.label}</Text></CrewPressable>;})}
          </View>
          {visitObservation?<>
            <View style={styles.visitTimestamp}>
              <MaterialIcons name="schedule" size={20} color={colors.secondary}/>
              <View style={styles.flex}><Text style={styles.resultLabel}>Thời điểm ghi nhận</Text><Text style={styles.visitTimeValue}>{formatVietnamDateTime(visitObservation.occurredAt)}</Text></View>
              <CrewPressable accessibilityRole="button" accessibilityLabel="Ghi nhận lại thời điểm" accessibilityState={{disabled:busy||cancelling}} disabled={busy||cancelling} style={({pressed})=>[styles.visitTimeAction,pressed&&styles.refreshPressed]} onPress={()=>{if(!busy&&!cancelling)setVisitObservation({...visitObservation,occurredAt:new Date().toISOString()});}}><MaterialIcons name="update" size={20} color={colors.primaryDark}/><Text style={styles.actionLabel}>Cập nhật</Text></CrewPressable>
            </View>
            {visitObservation.outcome==='DEFECT_NOT_OBSERVED'?<View style={styles.visitField}>
              <InputField appearance="warm" containerStyle={styles.visitInput} label="Phạm vi đã kiểm tra (bắt buộc)" placeholder="Nêu đoạn đường, các tấm hoặc dấu mốc đã kiểm tra" value={visitObservation.inspectedArea??''} error={(visitObservation.inspectedArea?.length??0)>500?'Phạm vi tối đa 500 ký tự.':(visitTouched.area||submitAttempted)&&!visitObservation.inspectedArea?.trim()?'Nhập phạm vi đã kiểm tra trước khi gửi.':undefined} multiline numberOfLines={2} autoCapitalize="sentences" onBlur={()=>setVisitTouched(v=>({...v,area:true}))} onChangeText={inspectedArea=>{if(!busy&&!cancelling)setVisitObservation({...visitObservation,inspectedArea});}}/>
              <Text style={[styles.visitCounter,(visitObservation.inspectedArea?.length??0)>500&&styles.errorText]}>{(visitObservation.inspectedArea?.length??0).toLocaleString('vi-VN')}/500 ký tự</Text>
            </View>:null}
            <View style={styles.visitField}>
              <InputField appearance="warm" containerStyle={styles.visitInput} label="Mô tả thực tế (bắt buộc)" placeholder={visitObservation.outcome==='SITE_INACCESSIBLE'?'Nêu trở ngại và vị trí đã tiếp cận được':'Mô tả hiện trạng đã quan sát trong phạm vi kiểm tra'} value={visitObservation.detail} error={visitObservation.detail.length>1000?'Mô tả tối đa 1000 ký tự.':(visitTouched.detail||submitAttempted)&&!visitObservation.detail.trim()?'Nhập mô tả thực tế trước khi gửi.':undefined} multiline numberOfLines={3} autoCapitalize="sentences" onBlur={()=>setVisitTouched(v=>({...v,detail:true}))} onChangeText={detail=>{if(!busy&&!cancelling)setVisitObservation({...visitObservation,detail});}}/>
              <Text style={[styles.visitCounter,visitObservation.detail.length>1000&&styles.errorText]}>{visitObservation.detail.length.toLocaleString('vi-VN')}/1.000 ký tự</Text>
            </View>
            <Button appearance="warm" variant="secondary" icon={<MaterialIcons name="save-alt" size={20} color={colors.primaryDark}/>} title="Lưu kết quả chuyến kiểm tra" loading={busy&&busyAction==='save'} disabled={busy||cancelling} onPress={()=>{Keyboard.dismiss();void run('save');}}/>
            <Text style={styles.muted}>Lưu trên thiết bị. Gửi hồ sơ ở cuối màn khi đã kiểm tra đầy đủ.</Text>
          </>:null}
        </Card>:null}
        {!visitObservation?<>
        <Card style={styles.card}>
          <View style={styles.workRow}><View style={[styles.workIcon,hasMeasurements&&styles.workReady]}><MaterialIcons name="straighten" size={22} color={hasMeasurements?colors.success:colors.accentText}/></View>
            <View style={styles.flex}><Text style={styles.sectionTitle}>Số đo hiện trường</Text><Text style={styles.muted}>{hasMeasurements ? `${measurements.length} số đo` : 'Nhập kích thước thực tế'}</Text></View>
            <Button appearance="warm" variant="text" title="Chỉnh số đo" disabled={busy||cancelling} onPress={()=>{if(!busy&&!cancelling){setShowMeasurements(true);setEditingSampleId(null);}}} style={styles.workArrow}><MaterialIcons name="chevron-right" size={24} color={colors.secondary}/></Button>
          </View>
          {compactSignedMeasurements ? <View>
            {signedMeasurementCodes.map(code => {
              const samples = measurements.filter(m => m.type === code);
              const rule = policyTemplates.find(row => row.rule.code === code)?.rule;
              const problem = rule ? fastTrackP1MeasurementProblem(rule,measurements) : null;
              const hint = problem==='duplicate' ? 'Chỉ giữ một số đo' :
                problem==='unit' ? `Cần nhập bằng ${rule?.unit}` :
                problem==='range' ? 'Ngoài ngưỡng sửa nhanh' : null;
              const value = samples.map(m => formatMeasurementDisplay(m.value,m.unit)).join(' · ') || 'Chưa đo';
              return <View key={code} style={styles.signedMeasurementRow}>
                <View style={styles.resultHeading}>
                  <Text style={[typography.bodyMd,styles.flex]}>{fieldMeasurementTitle(code)}</Text>
                  <Text style={styles.resultValue}>{value}</Text>
                </View>
                {rule ? <Text style={styles.measurementKind}>Ngưỡng sửa nhanh: {formatMeasurementPolicyRange(rule)}</Text> : null}
                {hint ? <View style={styles.signedMeasurementHint}>
                  <MaterialIcons accessible={false} name="error-outline" size={14} color={colors.primaryDark}/>
                  <Text style={styles.signedMeasurementHintText}>{hint}</Text>
                </View> : null}
              </View>;
            })}
          </View> : <>
          {measurements.map(m=><View key={m.sampleId} style={styles.resultHeading}><Text style={[typography.bodyMd,styles.flex]}>{fieldMeasurementTitle(m.type)}</Text><Text style={styles.resultValue}>{formatMeasurementDisplay(m.value,m.unit)}</Text></View>)}
          {showFastTrackRequirements ? requirements.filter(item => !measurements.some(m => m.type === item.code)).map(item =>
            <View key={item.code} style={styles.resultHeading}><Text style={[typography.bodyMd,styles.flex]}>{fieldMeasurementTitle(item.code)}</Text><Text style={styles.resultValue}>Chưa đo</Text></View>
          ) : null}
          {showFastTrackRequirements ? policyTemplates.map(({rule}) => <View key={rule.code}>
            <Text style={styles.muted}>{fieldMeasurementTitle(rule.code)} · Ngưỡng sửa nhanh: {formatMeasurementPolicyRange(rule)}</Text>
            {measurements.filter(m => m.type === rule.code && m.unit !== rule.unit).map(m =>
              <Text key={m.sampleId} style={styles.muted}>Số đo đang dùng {m.unit}. Mở Chỉnh số đo để đối chiếu.</Text>)}
          </View>) : null}
          </>}
          {showFastTrackRequirements && !policyRules ? <Text style={styles.muted} accessibilityLiveRegion="polite">
            {signedMode?'Chưa đọc được tiêu chí sửa nhanh từ nhiệm vụ đã tải. Nháp vẫn được giữ.':measurementPolicy.state === 'loading' ? 'Đang đọc tiêu chí đo sửa nhanh…' : 'Chưa đọc được đầy đủ tiêu chí đo sửa nhanh. Mở Chỉnh số đo để thử lại.'}
          </Text> : null}
        </Card>
        <Modal visible={showMeasurements} presentationStyle="fullScreen" animationType="none" onRequestClose={()=>void closeMeasurements()}>
          <SafeAreaProvider>
          <SafeAreaScreen appearance="crew" scroll keyboardAware header={<>
                <AppHeader subtitle="Số đo hiện trường" showBack showProfile={false} onBack={()=>void closeMeasurements()}/>
                {!compactSignedMeasurements?measurementSaveIndicator:null}
          </>}>
            <CrewContentTransition ready={showMeasurements}><View style={styles.measurementBody}>
              <View style={[styles.measurementIntro,compactSignedMeasurements&&styles.signedMeasurementIntro]}>
                <Text accessibilityRole="header" style={compactSignedMeasurements?styles.signedMeasurementTitle:styles.sectionTitle}>Danh sách số đo</Text>
                {compactSignedMeasurements?measurementSaveIndicator:<Text style={styles.muted}>Chọn một mục để nhập hoặc chỉnh sửa.</Text>}
              </View>
              {ordinaryMeasurementIssues.length ? <Text testID="measurement-submit-error" accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.errorText}>Chưa gửi được hồ sơ. Bổ sung số đo được đánh dấu bên dưới.</Text> : null}
          {compactSignedMeasurements&&(unsupportedPolicyRules||!policyRules||!mainMeasurement)?<Text style={styles.muted} accessibilityLiveRegion="polite">
            {unsupportedPolicyRules?'Một số tiêu chí đo chưa được ứng dụng hỗ trợ.':!policyRules?'Chưa đọc được tiêu chí sửa nhanh từ nhiệm vụ đã tải. Nháp vẫn được giữ.':'Chưa xác định loại đo chính từ nhiệm vụ.'}
          </Text>:null}
          {!compactSignedMeasurements&&showFastTrackRequirements ? <View style={styles.measurementRequirements} accessibilityLiveRegion="polite">
            <Text style={styles.sectionTitle}>Số đo cần thực hiện</Text>
            {requirements.map(({type,code}) => {
              const hasSample = measurements.some(m => m.type === code);
              const policyCriterion = policyTemplates.find(({template}) => template.type === code)?.rule;
              const measured = measurementStatus(code);
              return <View key={code} style={styles.measurementRequirement}>
                <View style={styles.measurementHeadingRow}>
                  <Text style={[styles.measurementTitle,styles.measurementRequirementTitle]}>{fieldMeasurementTitle(code)}</Text>
                  <View style={styles.measurementStatus}>
                    <MaterialIcons name={measured?'check-circle-outline':'radio-button-unchecked'} size={16} color={measured?colors.success:colors.secondary}/>
                    <Text style={styles.measurementKind}>{measured?'Đã nhập':'Chưa nhập'}</Text>
                  </View>
                </View>
                {policyCriterion ? <View style={styles.measurementHeadingRow}>
                  <Text style={[styles.measurementKind,styles.measurementRequirementTitle]}>Ngưỡng sửa nhanh</Text>
                  <Text style={styles.measurementRange}>{formatMeasurementPolicyRange(policyCriterion)}</Text>
                </View> : null}
                {!hasSample ? <Button appearance="warm" variant="text" title={`Nhập ${fieldMeasurementTitle(code).toLowerCase()}`} disabled={busy||cancelling} onPress={() => addMeasurement(type)}/> : null}
              </View>;
            })}
            {!mainMeasurement ? <Text style={styles.muted}>Chưa xác định loại đo chính từ nhiệm vụ.</Text> : null}
            {!policyRules || unsupportedPolicyRules ? <Text style={styles.muted}>
              {unsupportedPolicyRules ? 'Một số tiêu chí đo của nhiệm vụ chưa được ứng dụng hỗ trợ.' :
                measurementPolicy.state === 'loading' ? 'Đang đọc tiêu chí đo sửa nhanh…' : 'Chưa xác minh được tiêu chí đo sửa nhanh của nhiệm vụ.'}
            </Text> : null}
            {!signedMode && !policyRules && measurementPolicy.state !== 'loading' ? <Button appearance="warm" variant="text" title="Đọc lại tiêu chí đo" onPress={() => void measurementPolicy.read()}/> : null}
          </View> : null}
          {!measurements.length&&!missingSignedMeasurements.length?<Text style={styles.muted}>Chưa có loại đo được máy chủ hỗ trợ; chưa thể gửi hồ sơ.</Text>:null}
          <View style={compactSignedMeasurements&&(measurements.length>0||missingSignedMeasurements.length>0)?styles.signedMeasurementList:styles.measurementRows}>
          {missingSignedMeasurements.map(({type,code},index)=>{
            const rule=policyTemplates.find(row=>row.rule.code===code)?.rule;
            const label=fieldMeasurementTitle(code);
            const detail=`Bắt buộc${rule?` · Ngưỡng ${formatMeasurementPolicyRange(rule)}`:''}`;
            const disabled=busy||cancelling||measurementFrozen;
            return <CrewPressable key={code} style={({pressed})=>[
              styles.measurementToggle,styles.signedMeasurementToggle,index>0&&styles.signedMeasurementDivider,pressed&&styles.refreshPressed,
            ]} accessibilityRole="button" accessibilityLabel={`Nhập ${label.toLowerCase()}`} accessibilityHint={detail}
              accessibilityState={{disabled}} disabled={disabled} onPress={()=>addMeasurement(type)}>
              <View style={styles.signedMeasurementIcon}><MaterialIcons accessible={false} name={code==='Area'?'aspect-ratio':'straighten'} size={20} color={colors.primaryDark}/></View>
              <View style={styles.signedMeasurementHeading}>
                <Text style={styles.measurementTitle}>{label}</Text>
                <Text style={styles.measurementKind}>{detail}</Text>
              </View>
              <View style={styles.signedMeasurementTrailing}>
                <Text style={styles.signedMeasurementHintText}>Nhập số đo</Text>
                <MaterialIcons accessible={false} name="add" size={20} color={colors.primaryDark}/>
              </View>
            </CrewPressable>;
          })}
          {measurements.map((m,index)=>{
            const rule = showFastTrackRequirements ? policyRules?.find(rule => rule.code === m.type) : undefined;
            const units = m.dimension === 'LENGTH' ? ['mm','cm','m'] : rule?.unit === 'm²' && m.unit !== 'm²' ? ['m²'] : [];
            const unitChangeBlocked = m.value !== null || !!rawValues[m.sampleId]?.trim();
            const policyProblem=compactSignedMeasurements&&rule?fastTrackP1MeasurementProblem(rule,measurements):null;
            const duplicate=policyProblem==='duplicate';
            const issues=measurementDraftIssues([m]).filter(issue=>issue.invalid);
            const issueFor=(field:DraftIssue['field'])=>compactSignedMeasurements?issues.find(issue=>issue.field===field)?.message:undefined;
            const valueError=inputHints[m.sampleId]||measurementValidationMessage(rawValues[m.sampleId]??'')||issueFor('value')||
              (policyProblem==='unknown'?'Nhập giá trị đo thực tế.':policyProblem==='range'?'Giá trị nằm ngoài ngưỡng sửa nhanh.':undefined);
            const incomplete=!!policyProblem||issues.length>0||parseMeasurementText(rawValues[m.sampleId]??'').kind==='error';
            const mandatory=mainMeasurement?.type===m.type||showFastTrackRequirements&&policyTemplates.some(({template})=>template.type===m.type);
            const completeLabel=policyProblem==='unit'?`Cần nhập bằng ${rule?.unit}`:policyProblem==='range'?'Ngoài ngưỡng sửa nhanh':
              duplicate?'Số đo bị trùng':incomplete?'Cần bổ sung':m.value===null?'Có lý do chưa đo':'Đủ thông tin';
            const valueLabel=formatMeasurementDisplay(m.value,m.unit);
            const locked=busy||cancelling||measurementFrozen||taskReadOnly;
            const expanded=editingSampleId===m.sampleId;
            const detail=`${mandatory?'Bắt buộc':'Tùy chọn'}${compactSignedMeasurements&&rule?` · Ngưỡng ${formatMeasurementPolicyRange(rule)}`:''}`;
            return <View key={m.sampleId} style={compactSignedMeasurements
              ? (index>0||missingSignedMeasurements.length>0)&&styles.signedMeasurementDivider
              : styles.measurementItem}>
            <CrewPressable style={({pressed})=>[styles.measurementToggle,compactSignedMeasurements&&styles.signedMeasurementToggle,expanded&&styles.measurementToggleOpen,pressed&&styles.refreshPressed]} accessibilityRole="button" accessibilityLabel={`Sửa ${fieldMeasurementTitle(m.type)}`} accessibilityHint={`${detail}. ${valueLabel}. ${completeLabel}.`} accessibilityState={{expanded,disabled:locked}} disabled={locked} onPress={()=>setEditingSampleId(expanded?null:m.sampleId)}>
              {compactSignedMeasurements?<View style={styles.signedMeasurementIcon}>
                <MaterialIcons accessible={false} name={m.dimension==='AREA'?'aspect-ratio':'straighten'} size={20} color={colors.primaryDark}/>
              </View>:null}
              <View style={compactSignedMeasurements?styles.signedMeasurementHeading:styles.measurementHeading}>
                <Text style={styles.measurementTitle}>{fieldMeasurementTitle(m.type)}</Text>
                <Text style={styles.measurementKind}>{detail}</Text>
                {(!compactSignedMeasurements||!expanded)?<View style={styles.measurementStatus}>
                  <MaterialIcons accessible={false} name={incomplete?'error-outline':'check-circle-outline'} size={16} color={incomplete?(compactSignedMeasurements?colors.primaryDark:colors.error):colors.success}/>
                  <Text style={[styles.measurementKind,styles.flex,incomplete&&(compactSignedMeasurements?styles.signedMeasurementHintText:styles.errorText)]}>{completeLabel}</Text>
                </View>:null}
              </View>
              <View style={compactSignedMeasurements?styles.signedMeasurementTrailing:styles.measurementValueGroup}>
                <Text style={[styles.measurementValue,(m.value===null||!Number.isFinite(m.value))&&styles.measurementUnknown]}>{valueLabel}</Text>
                {!locked?<MaterialIcons accessible={false} name={expanded?'expand-less':'expand-more'} size={22} color={colors.secondary}/>:null}
              </View>
            </CrewPressable>
            {expanded&&!locked?<CrewContentTransition ready><View style={styles.measurementEditor}>
            {!compactSignedMeasurements||!mandatory||duplicate?<View style={styles.resultHeading}><Text style={[typography.labelLg,{flex:1}]}>{compactSignedMeasurements?'Bỏ số đo':`${fieldMeasurementTitle(m.type)} · ${m.unit}`}</Text>
              {!mandatory||duplicate?<Pressable style={styles.removeMeasurement} accessibilityRole="button" accessibilityLabel={`Bỏ ${fieldMeasurementTitle(m.type)}`} onPress={()=>removeMeasurement(m.sampleId)}><MaterialIcons name="close" size={22} color={colors.secondary}/></Pressable>:null}
            </View>:null}
            {!taskReadOnly?<InputField appearance="warm" containerStyle={compactSignedMeasurements?styles.signedMeasurementInput:undefined} label="Giá trị đo thực" unit={compactSignedMeasurements?m.unit:undefined} value={rawValues[m.sampleId]??(m.value===null||!Number.isFinite(m.value)?'':String(m.value))} error={valueError} keyboardType="decimal-pad" onChangeText={text=>{
              if(busy||measurementFrozen)return;
              if(!isAllowedMeasurementDraft(text)){setInputHints(hints=>({...hints,[m.sampleId]:MEASUREMENT_BLOCKED_CHAR_MESSAGE}));return;}
              setInputHints(hints=>{if(!hints[m.sampleId])return hints;const next={...hints};delete next[m.sampleId];return next;});
              setRawValues(values=>({...values,[m.sampleId]:text}));
              const parsed=parseMeasurementText(text);const value=parsed.kind==='empty'?null:parsed.kind==='ok'?parsed.value:Number.NaN;
               update(m.sampleId,{value,state:value===null?'UNKNOWN':'KNOWN',unknownReason:value===null?m.unknownReason||'Chưa đo tại hiện trường':null});}}/>:null}
             {compactSignedMeasurements&&issueFor('unit')?<Text style={styles.errorText}>{issueFor('unit')}</Text>:null}
             {compactSignedMeasurements&&duplicate?<Text style={styles.signedMeasurementHintText}>Chỉ giữ một số đo cho mục này.</Text>:null}
             {units.length > 0 ? <View style={[styles.unitRow,compactSignedMeasurements&&styles.signedUnitRow]}>{units.map(unit => <Button appearance="warm" style={[styles.unitButton,compactSignedMeasurements&&styles.signedUnitButton,m.unit===unit&&styles.measurementUnitSelected]} key={unit} variant={m.unit===unit||compactSignedMeasurements?'secondary':'text'} title={unit} icon={m.unit===unit?<MaterialIcons accessible={false} name="check" size={18} color={colors.primaryDark}/>:undefined} disabled={busy||measurementFrozen||(unitChangeBlocked&&m.unit!==unit)} onPress={()=>{if(!unitChangeBlocked&&m.unit!==unit)update(m.sampleId,{unit});}}/>)}</View> : null}
            {policyProblem==='unit'||(unitChangeBlocked&&units.length>0&&m.dimension==='LENGTH') ? (
              <View style={styles.measurementUnitNotice}>
                <MaterialIcons accessible={false} name={policyProblem==='unit'?'error-outline':'info-outline'} size={18} color={colors.primaryDark}/>
                <View style={styles.flex}>
                  {policyProblem==='unit'?<Text accessibilityLiveRegion="polite" style={styles.measurementUnitNoticeTitle}>{`Tiêu chí yêu cầu đơn vị ${rule?.unit}.`}</Text>:null}
                  {unitChangeBlocked?<Text style={styles.measurementUnitNoticeText}>{compactSignedMeasurements
                    ?'Xóa giá trị để đổi đơn vị.'
                    :'Xóa giá trị hiện tại trước khi nhập lại bằng đơn vị khác.'}</Text>:null}
                </View>
              </View>
            ):null}
            {showMeasurements&&showFastTrackRequirements&&!signedMode?<CrewFastTrackMeasurementGuide projectId={task.projectId} taskId={task.id} measurement={m} policy={measurementPolicy}/>:null}
             <InputField appearance="warm" containerStyle={compactSignedMeasurements?styles.signedMeasurementInput:undefined} label="Dụng cụ đo thực tế" value={m.instrument} error={measurementTextLimitMessage('instrument',m.instrument)??(!m.instrument?.trim()?'Nhập dụng cụ đo thực tế.':undefined)} onChangeText={instrument=>update(m.sampleId,{instrument})}/>
             <InputField appearance="warm" containerStyle={compactSignedMeasurements?styles.signedMeasurementInput:undefined} label="Phương pháp đo thực tế" value={m.method} error={measurementTextLimitMessage('method',m.method)??(!m.method?.trim()?'Nhập phương pháp đo thực tế.':undefined)} onChangeText={method=>update(m.sampleId,{method})}/>
            {feedbackBySample.has(m.sampleId)?<Text accessibilityLiveRegion="polite" style={styles.errorText}>{feedbackBySample.get(m.sampleId)}</Text>:null}
             {m.value===null?<InputField appearance="warm" containerStyle={compactSignedMeasurements?styles.signedMeasurementInput:undefined} label="Lý do chưa đo" value={m.unknownReason??''} error={measurementTextLimitMessage('unknownReason',m.unknownReason)??issueFor('unknownReason')} onChangeText={unknownReason=>update(m.sampleId,{unknownReason})}/>:null}
             <MeasurementLocationField measurement={m} issue={issueFor('location')} onChange={locationReason=>update(m.sampleId,{locationReason})}/>
            {!compactSignedMeasurements&&issues.length?<Text accessibilityLiveRegion="polite" style={styles.errorText}>{issues.map(issue=>issue.message).join('\n')}</Text>:null}
             <Button appearance="warm" variant="secondary" style={styles.measurementSecondary} title="Xong số đo này" onPress={()=>{
               Keyboard.dismiss();
               const c=context(),sequence=loadSequence.current,values=measurementValues.current;
               void queueMeasurementSave().then(saved=>{
                 if(saved&&!incomplete&&!measurementPending.current&&values===measurementValues.current&&c&&current(c)&&sequence===loadSequence.current)
                   setEditingSampleId(id=>id===m.sampleId?null:id);
               });
             }}/>
            </View></CrewContentTransition>:null}
          </View>;})}
          </View>
          {!taskReadOnly&&(!showFastTrackRequirements||offlineMeasurementRules==='unavailable')?<View>
            <Button appearance="warm" variant="secondary" style={styles.measurementSecondary} icon={<MaterialIcons name={showMeasurementChoices?'expand-less':'add'} size={20} color={colors.primaryDark}/>} title={showMeasurementChoices?'Ẩn loại số đo':'Thêm số đo'} disabled={busy||measurementFrozen} onPress={()=>{if(!busy&&!measurementFrozen)setShowMeasurementChoices(v=>!v);}}/>
            {showMeasurementChoices?<View style={styles.choiceRow}>{[1,2,3,4,5,6].map(type=>{const template=measurementTemplate(type,'choice');if(!template||measurements.some(m=>m.type===template.type))return null;return <Button appearance="warm" key={type} variant="secondary" title={fieldMeasurementTitle(template.type)} disabled={busy||measurementFrozen} onPress={()=>addMeasurement(type)}/>;})}</View>:null}
          </View>:null}
            </View></CrewContentTransition>
            <SafeAreaView edges={['bottom']}/>
          </SafeAreaScreen>
          </SafeAreaProvider>
        </Modal>
        </>:null}
        <Card style={styles.card}>
          <View style={styles.workRow}><View style={[styles.workIcon,!!draft.locationProof&&styles.workReady]}><MaterialIcons name="place" size={22} color={draft.locationProof?colors.success:colors.accentText}/></View>
            <Text style={[styles.sectionTitle,styles.flex]}>Vị trí quan sát</Text><Button appearance="warm" variant="text" style={styles.workArrow} title={taskReadOnly?'Xem vị trí':'Chỉnh vị trí'} disabled={busy||cancelling} onPress={()=>{setNotice('');setShowErrorDetail(false);setShowPosition(true);}}><MaterialIcons name="chevron-right" size={24} color={colors.secondary}/></Button></View>
          <CrewChainageCard view={pmChainage} comparison={positionComparison}/>
          <View style={styles.positionSummary}><MaterialIcons name={draft.locationProof?"location-on":"location-off"} size={22} color={colors.secondary}/><View style={styles.flex}>
            <Text style={typography.labelLg}>{positionSources.choices.find(c=>c.value===draft.locationProof?.checklist)?.label??'Chưa bổ sung vị trí'}</Text>
            <Text style={styles.positionHintText}>{draft.locationProof?.observedChainageMeters!=null?`Khoảng cách từ đầu tuyến: ${draft.locationProof.observedChainageMeters} m`:draft.locationProof?.observedSlabId?`Ký hiệu tấm: ${draft.locationProof.observedSlabId}`:draft.locationProof?'Chưa có dấu mốc quan sát':visitObservation?'Không bắt buộc với kết quả chuyến kiểm tra':'Cần bổ sung vị trí hiện trường'}</Text>
          </View></View>

        </Card>
        <Modal visible={showPosition} presentationStyle="fullScreen" animationType="none" onRequestClose={()=>{if(!busy){if(measurementFrozen||taskReadOnly)setShowPosition(false);else void run('save');}}}>
          <SafeAreaProvider>
          <SafeAreaScreen appearance="crew" scroll keyboardAware header={<AppHeader subtitle="Vị trí quan sát" showBack onBack={()=>{if(!busy){if(measurementFrozen||taskReadOnly)setShowPosition(false);else void run('save');}}}/>}>
            <CrewContentTransition ready={showPosition}><View style={styles.positionEditor} pointerEvents={busy||measurementFrozen?'none':'auto'}>
              <View style={styles.positionIntro}><Text style={styles.sectionTitle}>Đối chiếu vị trí thực tế</Text><Text style={styles.muted}>Chọn dấu mốc đã đối chiếu.</Text></View>
              <CrewChainageCard view={pmChainage} comparison={positionComparison}/>
              <View accessibilityRole="radiogroup" style={styles.choiceRow}>{positionSources.choices.map(({value,label})=>{const selected=locationProof?.checklist===value;return <CrewPressable key={value} disabled={busy||measurementFrozen||taskReadOnly} accessibilityRole="radio" accessibilityState={{selected,disabled:busy||measurementFrozen||taskReadOnly}} style={({pressed})=>[styles.positionOption,selected&&styles.positionOptionSelected,pressed&&styles.refreshPressed]} onPress={()=>{if(verifiedTask&&!busy&&!measurementFrozen&&!taskReadOnly){setLocationProof(chooseCrewPosition(verifiedTask,value));setChainage('');}}}><MaterialIcons name={selected?"radio-button-checked":"radio-button-unchecked"} size={22} color={selected?colors.primaryDark:colors.secondary}/><Text style={[styles.positionChoiceLabel,selected&&styles.positionChoiceSelected]}>{label}</Text></CrewPressable>;})}</View>
          {!locationProof?<View style={styles.positionHint}><MaterialIcons name="info-outline" size={18} color={colors.secondary}/><Text style={styles.positionHintText}>{positionSources.choices.length?'Chọn cách đối chiếu và bổ sung dấu mốc thực tế.':'Nhiệm vụ chưa có dữ liệu dấu mốc hợp lệ để đối chiếu vị trí.'}</Text></View>:null}
          {locationProof?.checklist==='ROUTE_CHAINAGE_MARKINGS_CONFIRMED'?<>
            {taskReadOnly?<Text style={styles.muted}>{observedOffsetLabel}: {chainage||'Chưa có'}</Text>:<InputField appearance="warm" label={`${observedOffsetLabel} — bắt buộc`} error={positionInputError??undefined} value={chainage} keyboardType="decimal-pad" onChangeText={editObservedOffset}/>}
          </>:null}
          {locationProof?.checklist==='SEGMENT_MARKINGS_CONFIRMED'?<>
            {taskReadOnly?<Text style={styles.muted}>{observedOffsetLabel}: {chainage||'Chưa có'}</Text>:<>
              {positionSources.segments.map(segment=><Button appearance="warm" key={segment.id} variant="secondary" style={[styles.positionSegment,locationProof.observedSegmentId===segment.id&&styles.positionOptionSelected]} title={`${locationProof.observedSegmentId===segment.id?'✓ ':''}Phân đoạn ${segment.sequence} · ${segment.fromOffsetMeters}–${segment.toOffsetMeters} m`} disabled={busy||measurementFrozen} onPress={()=>{if(!busy&&!measurementFrozen)setLocationProof({...locationProof,observedSegmentId:segment.id});}}/>)}
              <InputField appearance="warm" label={`${observedOffsetLabel} — bắt buộc`} error={positionInputError??undefined} value={chainage} keyboardType="decimal-pad" onChangeText={editObservedOffset}/>
            </>}
          </>:null}
          {locationProof?.checklist==='SLAB_MARKINGS_CONFIRMED'?(taskReadOnly?<Text style={styles.muted}>Ký hiệu tấm: {locationProof.observedSlabId||'Chưa có'}</Text>:<InputField appearance="warm" label="Ký hiệu tấm đã đối chiếu thực tế" value={locationProof.observedSlabId??''} onChangeText={value=>{if(!busy&&!measurementFrozen)setLocationProof({...locationProof,observedSlabId:value});}}/>):null}

              {!taskReadOnly?<Button appearance="warm" variant="primary" title="Lưu vị trí" loading={busy&&busyAction==='save'} disabled={busy||cancelling||measurementFrozen||!!positionInputError} onPress={()=>void run('save')}/>:null}
              {pointsPending && <Button appearance="warm" variant="secondary" title="Kiểm tra các điểm hiện trường" disabled={busy || cancelling}
                onPress={() => router.push({pathname: CREW_WO_DETAIL, params: {id: task.id, projectId: task.projectId, showPoints: '1'}})} />}
              {notice?<FieldNotice model={fieldNoticeModel(notice,undefined,noticeDetail)} revision={noticeRevision} expanded={showErrorDetail} onToggle={()=>setShowErrorDetail(v=>!v)}/>:null}
            </View></CrewContentTransition>
          </SafeAreaScreen>
          </SafeAreaProvider>
        </Modal>
        <CrewPressable accessibilityRole="button" accessibilityLabel="Mở ảnh bằng chứng" style={({pressed})=>[styles.card,styles.evidenceSummary,pressed&&styles.refreshPressed]} onPress={()=>setShowEvidenceSection(true)}>
          <View style={styles.workRow}>
            <View style={styles.evidenceSummaryIcon}><MaterialIcons name="photo-library" size={22} color={colors.primaryDark}/></View>
            <View style={styles.evidenceSummaryCopy}>
              <Text style={styles.sectionTitle}>Ảnh bằng chứng</Text>
              <Text style={styles.muted} accessibilityLiveRegion="polite">{sendingLabel ?? (draft.captures.length?`${draft.captures.filter(c=>c.verified).length}/${draft.captures.length} ảnh đã xác minh`:latest?.evidence?.some(e=>e.fileId)?'Ảnh đã gửi được giữ lại · Chưa thêm ảnh mới':'Chưa có ảnh · Thêm ảnh hiện trường')}</Text>
            </View>
            {percent !== null ? <Text style={styles.transferPercent}>{percent}%</Text> : sendingLabel ? <ActivityIndicator color={colors.primaryDark}/> : <MaterialIcons name="chevron-right" size={24} color={colors.secondary}/>}
          </View>
          {percent !== null ? <View style={styles.transferTrack} accessibilityRole="progressbar" accessibilityLabel={sendingLabel ?? 'Tiến độ gửi ảnh'} accessibilityValue={{min:0,max:100,now:percent}}>
            <View style={[styles.transferBar,{width:`${percent}%`}]}/>
          </View> : null}
        </CrewPressable>
        {showEvidenceSection?<Modal visible presentationStyle="fullScreen" animationType={reduced?'none':'slide'} onRequestClose={()=>{if(!busy&&!cancelling)setShowEvidenceSection(false);}}>
          <SafeAreaProvider><FieldEvidenceScreen header={<><AppHeader subtitle="Ảnh bằng chứng" showBack onBack={()=>{if(!busy&&!cancelling)setShowEvidenceSection(false);}}/>
            {pointsPending && <Button appearance="warm" variant="secondary" title="Kiểm tra các điểm hiện trường" disabled={busy || cancelling}
                onPress={() => router.push({pathname: CREW_WO_DETAIL, params: {id: task.id, projectId: task.projectId, showPoints: '1'}})} />}
              {notice?<FieldNotice model={fieldNoticeModel(notice,undefined,noticeDetail)} revision={noticeRevision} expanded={showErrorDetail} onToggle={()=>setShowErrorDetail(v=>!v)}/>:null}
          </>}>
            <ScrollView testID="field-evidence-scroll" style={styles.evidenceScroll} contentContainerStyle={styles.evidenceScrollContent} showsVerticalScrollIndicator={false}>
              {evidenceCard}
            </ScrollView>
            {photoBatchActions}
            <Modal visible={!!localPreview} transparent animationType={reduced?'none':'fade'} onRequestClose={()=>setLocalPreview(null)}>
              <View style={styles.previewBackdrop} accessibilityViewIsModal>
                {localPreview?<Image accessibilityLabel="Ảnh bằng chứng trên thiết bị" source={{uri:localPreview}} style={styles.previewImage} resizeMode="contain"/>:null}
                <Button appearance="warm" variant="secondary" title="Đóng ảnh trên thiết bị" style={styles.previewClose} onPress={()=>setLocalPreview(null)}/>
              </View>
            </Modal>
          </FieldEvidenceScreen></SafeAreaProvider>
        </Modal>:null}
        {block&&(!signedMode||localRecoveryBlocked)?<Text style={styles.muted}>{block}</Text>:null}
        {normalMeasurement?<Card style={styles.card}>
          <View style={styles.helpHeading}><MaterialIcons name="fact-check" size={22} color={colors.primaryDark}/><Text style={styles.helpTitle}>Đánh giá trước sửa</Text><CrewPressable accessibilityRole="button" accessibilityLabel="Hướng dẫn đánh giá trước sửa" accessibilityState={{expanded:showAssessmentHelp}} style={({pressed})=>[styles.helpToggle,pressed&&styles.refreshPressed]} onPress={()=>setShowAssessmentHelp(v=>!v)}><MaterialIcons name={showAssessmentHelp?"expand-less":"help-outline"} size={22} color={colors.secondary}/></CrewPressable></View>
          {showAssessmentHelp?<Text style={styles.muted}>Sau khi lưu số đo và tải ảnh, mở theo dõi thi công để gửi đánh giá trước sửa.</Text>:null}
        </Card>:null}
        {!signedMode&&!taskReadOnly&&!frozen&&!normalMeasurement&&submitIssue?<View style={styles.submitActions}>
          {submitIssue?<View>
            <Text style={styles.errorText} accessibilityLiveRegion="polite">{submitIssueSample?`${fieldMeasurementTitle(submitIssueSample.type)} · `:''}{submitIssue.message}</Text>
            <Button appearance="warm" variant="text" title={submitIssue.section==='measurements'?'Mở số đo':submitIssue.section==='position'?'Mở vị trí':'Mở ảnh bằng chứng'} onPress={()=>openSubmitIssue(submitIssue)}/>
          </View>:null}
        </View>:null}
        </>:null}
        {fieldDraftPending(draft)?<Card style={styles.card}>
          <View style={styles.summaryHeader}><Text style={typography.labelLg}>{replayConfirmed?'Xác nhận gửi lại':'Kiểm tra lần gửi'}</Text><MaterialIcons name="sync" size={20} color={colors.secondary}/></View>
          {replayConfirmed?<>
            <Text accessibilityRole="alert" style={styles.muted}>Giữ nguyên hồ sơ đã lưu. Nếu máy chủ chưa nhận, thao tác này sẽ gửi hồ sơ.</Text>
            <Button appearance="warm" variant="primary" title="Xác nhận gửi lại" loading={busy&&busyAction==='replay'} disabled={busy} onPress={()=>void run('replay')}/>
            <Button appearance="warm" variant="text" title="Hủy" disabled={busy} onPress={()=>setReplayConfirmed(null)}/>
          </>:<>
            <Text style={styles.muted}>{draft.command?.responseId?'Máy chủ đã nhận hồ sơ. Kiểm tra lại để xác nhận kết quả trên thiết bị.':'Chưa xác nhận được lần gửi này. Ảnh và nội dung đã lưu vẫn được giữ.'}</Text>
            {draft.command?.responseId?<Button appearance="warm" variant="secondary" title="Kiểm tra kết quả" loading={busy&&busyAction==='reconcile'} disabled={busy} onPress={()=>void run('reconcile')}/>:null}
            {draft.command?.phase==='pending'?<Button appearance="warm" variant="secondary" title="Kiểm tra lần gửi" disabled={busy} onPress={()=>setReplayConfirmed(draft.command?{key:draft.command.key,context:JSON.stringify(context())}:null)}/>:null}
          </>}
        </Card>:null}
        {supplementMode&&repairRecovery&&repairRecovery.phase!=='CONFIRMED'?<Card style={styles.card}>
          <Text style={styles.sectionTitle}>Đối soát bổ sung hồ sơ sửa chữa</Text>
          <Text style={styles.muted}>{repairRecovery.phase==='ACKNOWLEDGED'?'Đã có biên nhận API-159 trên thiết bị; chỉ cần đọc lại trạng thái máy chủ.':repairRecovery.phase==='PREPARED'?'Lệnh bổ sung đã lưu nhưng chưa gửi.':'Chưa xác nhận kết quả API-159; lệnh gốc được giữ nguyên.'}</Text>
          <Button appearance="warm" variant="secondary" title="Tiếp tục / Đối soát bổ sung đã lưu" disabled={busy} onPress={()=>{
            if(['PREPARED','PENDING'].includes(repairRecovery.phase))setRepairRecoveryConfirmed({key:repairRecovery.key,context:JSON.stringify(context())});
            else void run('recover');
          }}/>
          {repairRecoveryConfirmed?<View><Text style={styles.muted} accessibilityRole="alert">Sẽ giữ nguyên khóa, nội dung và phiên bản gốc. Nếu máy chủ chưa nhận lệnh, thao tác này có thể thực thi lần đầu.</Text><Button appearance="warm" variant="secondary" title="Xác nhận tiếp tục lệnh bổ sung đã lưu" disabled={busy} onPress={()=>void run('recover')}/><Button appearance="warm" variant="text" title="Hủy" onPress={()=>setRepairRecoveryConfirmed(null)}/></View>:null}
        </Card>:null}
        {evidenceModel.canCapture&&!draft.repairClaim&&draft.command&&['confirmed','rejected'].includes(draft.command.phase)?<View style={styles.submitActions}><Button appearance="warm" variant="secondary" title="Đã xem kết quả — tạo nháp mới" disabled={busy} onPress={()=>void run('new')}/></View>:null}

      </>:null}
      {serverLoaded&&latest&&repairContext?<Button appearance="warm" variant="secondary" title={displayedLink||finalConfirmed||repairAccepted?'Xem hồ sơ hoàn tất':'Kiểm tra và gửi hồ sơ hoàn tất'} disabled={busy||cancelling||loading} onPress={()=>router.push({pathname:'/(crew)/complete',params:{id:task.id,projectId:task.projectId}})}/>:null}
      <Modal visible={!!deleteTarget} transparent animationType={reduced?'none':'fade'} onRequestClose={()=>setDeleteTarget(null)}>
        <View style={styles.modalBackdrop}><View style={styles.confirmModal} accessibilityViewIsModal>
        <Text style={styles.sectionTitle}>Xóa ảnh khỏi nháp?</Text>
        <Text style={styles.muted}>Ảnh này sẽ bị xóa khỏi nháp trên máy. Ảnh đã gửi lên máy chủ được giữ nguyên.</Text>
          <View style={styles.modalActions}><Button appearance="warm" variant="text" title="Hủy" onPress={()=>setDeleteTarget(null)} /><Button appearance="warm" variant="secondary" title="Xóa ảnh" onPress={confirmRemoveLocalCapture} /></View>
        </View></View>
      </Modal>
      <Modal visible={!!cancelTarget} transparent animationType={reduced?'none':'fade'} onRequestClose={()=>setCancelTarget(null)}>
        <View style={styles.modalBackdrop}><View style={styles.confirmModal}>
          <Text style={styles.sectionTitle}>{draft?.captures.find(c=>c.id===cancelTarget)?.cancelState?'Đối soát phiên hủy?':'Hủy phiên tải ảnh?'}</Text>
          <Text style={styles.muted}>Ảnh trên thiết bị và lệnh đã lưu vẫn được giữ. Nếu kết quả hủy chưa rõ, thao tác này có thể gửi lại yêu cầu hủy đúng phiên cũ; máy chủ sẽ quyết định trạng thái cuối.</Text>
          <View style={styles.modalActions}><Button appearance="warm" variant="text" title="Giữ phiên" onPress={()=>setCancelTarget(null)}/><Button appearance="warm" variant="secondary" title="Xác nhận" onPress={confirmCancelUpload}/></View>
        </View></View>
      </Modal>
    </View>
  </SafeAreaScreen>;
}

const styles = StyleSheet.create({
  workCode:{...typography.labelSm,color:colors.surface},
  workOverview:{gap:14,marginBottom:12},
  workFooter:{paddingHorizontal:16,paddingVertical:12,backgroundColor:colors.surface,borderTopWidth:1,borderTopColor:colors.border},
  workRow:{flexDirection:'row',alignItems:'center',gap:10},workArrow:{width:48,height:48,paddingHorizontal:0},
  workIcon:{width:42,height:42,borderRadius:13,alignItems:'center',justifyContent:'center',backgroundColor:colors.accentSubtle},
  workReady:{backgroundColor:'#E5F4EB'},
  thumbnails:{flexDirection:'row',gap:6,marginBottom:12,paddingHorizontal:4},
  thumb:{width:'18%',aspectRatio:1,overflow:'hidden',alignItems:'center',justifyContent:'center',borderRadius:10,backgroundColor:colors.surfaceWarm},
  morePhotos:{...typography.labelLg,color:colors.surface,backgroundColor:colors.neutral,paddingHorizontal:6,borderRadius:8},
  thumbCheck:{position:'absolute',bottom:2,right:2,borderRadius:10,backgroundColor:colors.surface},
  visitTimestamp:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:spacing.sm,paddingVertical:spacing.sm,borderBottomWidth:1,borderBottomColor:colors.border},
  visitTimeValue:{...typography.labelLg,color:colors.neutral},
  visitTimeAction:{minHeight:48,flexDirection:'row',alignItems:'center',gap:spacing.xs,paddingHorizontal:spacing.sm,borderRadius:radius.md},
  visitField:{gap:spacing.xs,marginTop:spacing.sm},
  visitInput:{marginBottom:0},
  visitCounter:{...typography.caption,color:colors.secondary,textAlign:'right',fontVariant:['tabular-nums']},
  evidenceScroll:{flex:1},
  evidenceScrollContent:{padding:spacing.md},
  photoBatchActions:{gap:spacing.sm,padding:spacing.md,borderTopWidth:1,borderTopColor:colors.border,backgroundColor:colors.surface},
  photoGroup:{gap:spacing.sm},
  photoGroupHeading:{flexDirection:'row',alignItems:'center',gap:spacing.sm,paddingVertical:spacing.sm,borderBottomWidth:1,borderBottomColor:colors.border},
  photoGroupTitle:{...typography.titleMd,color:colors.neutral,flex:1},
  evidenceSummary:{minHeight:76,justifyContent:'center',backgroundColor:colors.surface},
  transferPercent:{...typography.labelLg,color:colors.primaryDark,fontVariant:['tabular-nums']},
  transferTrack:{height:7,borderRadius:4,backgroundColor:colors.divider,overflow:'hidden'},
  transferBar:{height:7,borderRadius:4,backgroundColor:colors.primary},
  evidenceSummaryIcon:{width:48,height:48,borderRadius:radius.md,backgroundColor:colors.accentSubtle,alignItems:'center',justifyContent:'center'},
  evidenceSummaryCopy:{flex:1,gap:spacing.xs},
  measurementItem: {borderWidth:1,borderColor:colors.border,borderRadius:radius.lg,backgroundColor:colors.surface,overflow:'hidden'},
  measurementBody: {gap:spacing.sm},
  measurementRows: {gap:spacing.sm},
  measurementIntro: {gap:spacing.xs,marginBottom:spacing.xs},
  measurementSaveStatus: {flexDirection:'row',alignItems:'center',gap:spacing.xs,minHeight:48,paddingHorizontal:spacing.screenMargin,backgroundColor:colors.surfaceWarm,borderBottomWidth:1,borderBottomColor:colors.border},
  signedMeasurementIntro: {flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',alignItems:'center',gap:spacing.sm,marginBottom:spacing.xs},
  signedMeasurementTitle: {...typography.titleLg,color:colors.neutral,flexShrink:1},
  signedSaveStatus: {minHeight:0,maxWidth:'100%',flexShrink:1,flexWrap:'wrap',paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,borderRadius:radius.md,borderBottomWidth:0,backgroundColor:colors.shell},
  signedSaveIssue: {backgroundColor:colors.accentSubtle},
  signedSaveText: {flexShrink:1},
  signedMeasurementList: {backgroundColor:colors.surface,borderRadius:radius.xl,borderWidth:1,borderColor:colors.border,overflow:'hidden'},
  signedMeasurementDivider: {borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border},
  signedMeasurementToggle: {paddingHorizontal:spacing.sm+spacing.xs,paddingVertical:spacing.sm+spacing.xs,columnGap:spacing.sm,minHeight:72},
  signedMeasurementIcon: {width:32,height:32,borderRadius:radius.md,backgroundColor:colors.accentSubtle,alignItems:'center',justifyContent:'center'},
  signedMeasurementHeading: {flexBasis:120,flexGrow:1,flexShrink:1,gap:spacing.xs/2},
  signedMeasurementTrailing: {flexDirection:'row',alignItems:'center',gap:spacing.xs,marginLeft:'auto',maxWidth:'100%',minHeight:24},
  measurementRequirements: {paddingHorizontal:spacing.sm,gap:spacing.md},
  measurementRequirement: {gap:spacing.sm,borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.sm},
  measurementHeadingRow:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:spacing.sm},
  measurementRequirementTitle: {flexGrow:1,flexShrink:1,flexBasis:140},
  measurementStatus: {flexDirection:'row',alignItems:'center',gap:spacing.xs,flexShrink:1},
  measurementRange: {...typography.caption,color:colors.secondary,flexShrink:1},
  measurementHeading: {flexGrow:1,flexShrink:1,flexBasis:150,gap:spacing.xs},
  measurementTitle: {...typography.labelLg,color:colors.neutral},
  measurementKind: {...typography.caption,color:colors.secondary},
  signedMeasurementRow: {borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,paddingVertical:spacing.sm,gap:spacing.xs},
  signedMeasurementHint: {flexDirection:'row',alignItems:'center',gap:spacing.xs},
  signedMeasurementHintText: {...typography.caption,color:colors.primaryDark,flexShrink:1},
  signedMeasurementInput: {marginBottom:0},
  measurementToggle: {flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:spacing.sm,padding:12,minHeight:72,backgroundColor:colors.surface},
  measurementToggleOpen: {backgroundColor:colors.accentSubtle},
  measurementValueGroup: {flexDirection:'row',alignItems:'center',gap:spacing.xs,marginLeft:'auto',maxWidth:'100%'},
  measurementValue: {...typography.titleLg,color:colors.primaryDark,flexShrink:1,fontVariant:['tabular-nums']},
  measurementUnknown: {...typography.bodyMd},
  measurementSecondary: {backgroundColor:colors.accentSubtle,borderColor:colors.accentBorder},
  measurementUnitSelected: {backgroundColor:colors.accentSoft,borderColor:colors.primaryDark},
  measurementEditor: {padding:spacing.md,borderTopWidth:1,borderColor:colors.border,gap:spacing.sm,backgroundColor:colors.surfaceWarm},
  recoveryCard: {gap:spacing.sm},
  recoveryHeading: {flexDirection:'row',alignItems:'center',gap:spacing.sm},
  recoveryCopy: {...typography.bodyMd,color:colors.secondary},
  assignmentEndedTitle: {flex:1,color:colors.neutral},
  recoveryActions: {flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:spacing.sm,marginTop:spacing.sm},
  submitActions:{paddingTop:spacing.md,paddingBottom:spacing.sm,gap:spacing.sm},
  unitRow: {flexDirection:'row',flexWrap:'wrap',gap:spacing.sm,marginBottom:spacing.sm},
  unitButton: {flexGrow:1,flexBasis:88},
  signedUnitRow: {marginBottom:0},
  signedUnitButton: {flexBasis:64,minHeight:48},
  measurementUnitNotice: {flexDirection:'row',alignItems:'flex-start',gap:spacing.sm,paddingHorizontal:spacing.sm+spacing.xs,paddingVertical:spacing.sm,borderRadius:radius.md,backgroundColor:colors.accentSubtle},
  measurementUnitNoticeTitle: {...typography.labelSm,color:colors.primaryDark},
  measurementUnitNoticeText: {...typography.caption,color:colors.secondary},
  previewBackdrop: {flex:1,backgroundColor:'#111111',padding:spacing.lg,paddingVertical:spacing.xl,justifyContent:'center',gap:spacing.md},
  previewClose: {backgroundColor:colors.surface},
  previewImage: {width:'100%',flex:1},
  previewBody: {flex:1,justifyContent:'center'},
  previewDecoding: {opacity:0},
  previewStatus: {alignSelf:'center',position:'absolute',alignItems:'center',gap:spacing.md,padding:spacing.md},
  previewCaption: {...typography.labelLg,color:colors.surface,textAlign:'center'},
  submissionTitle: {...typography.titleLg,color:colors.neutral},
  submissionSection: {gap:spacing.sm},
  submissionSectionTitle: {...typography.titleMd,color:colors.neutral,flexShrink:1},
  submissionRevision: {...typography.labelSm,color:colors.secondary,backgroundColor:colors.shell,borderRadius:radius.sm,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs},
  submissionFact: {gap:spacing.xs / 2,flexGrow:1,flexShrink:1,minWidth:120},
  submissionFactLabel: {...typography.caption,color:colors.secondary},
  submissionFactValue: {...typography.labelLg,color:colors.neutral},
  visitOutcomeBanner: {flexDirection:'row',alignItems:'center',gap:spacing.sm,paddingHorizontal:spacing.md,paddingVertical:spacing.sm,borderRadius:radius.md,backgroundColor:colors.accentSubtle,borderWidth:1,borderColor:colors.accentBorder},
  visitOutcomeText: {...typography.titleMd,color:colors.primaryDark,flex:1},
  visitFactsBox: {gap:spacing.sm,padding:spacing.md,borderRadius:radius.md,backgroundColor:colors.surfaceWarm,borderWidth:1,borderColor:colors.border},
  visitStatusNote: {flexDirection:'row',alignItems:'flex-start',gap:spacing.xs,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,borderRadius:radius.md,backgroundColor:colors.surfaceAlt},
  chainageHighlight: {gap:spacing.xs / 2,paddingHorizontal:spacing.md,paddingVertical:spacing.sm,borderRadius:radius.md,backgroundColor:colors.accentSubtle,borderWidth:1,borderColor:colors.accentBorder},
  chainageValueRow: {flexDirection:'row',alignItems:'baseline',gap:spacing.xs},
  chainageValue: {...typography.titleLg,color:colors.primaryDark,fontVariant:['tabular-nums']},
  chainageUnit: {...typography.titleMd,color:colors.secondary},
  measurementResult: {gap:spacing.xs,paddingVertical:spacing.sm},
  measurementResultDivider: {borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,paddingTop:spacing.md},
  resultMeasureLabel: {...typography.labelLg,color:colors.neutral},
  resultMeasureValue: {...typography.headlineLg,color:colors.primaryDark,fontVariant:['tabular-nums']},
  measurementMetadata: {flexDirection:'row',flexWrap:'wrap',gap:spacing.md,marginTop:spacing.xs},
  resultHeading: {flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:spacing.sm,flexWrap:'wrap'},
  resultValue: {...typography.titleLg,color:colors.primaryDark,flexShrink:1,fontVariant:['tabular-nums']},
  resultLabel: {...typography.bodyMd,color:colors.secondary,minWidth:96,flexShrink:1},
  submissionPhotoItem: {backgroundColor:colors.surface,borderRadius:radius.lg,overflow:'hidden',marginTop:spacing.sm},
  submissionPhoto: {flexDirection:'row',minHeight:88,alignItems:'center',gap:spacing.md,padding:spacing.sm + spacing.xs},
  submissionPhotoOrdinal: {...typography.caption,color:colors.secondary},
  submissionPhotoMetadata: {borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,paddingHorizontal:spacing.sm + spacing.xs},
  submissionPhotoThumb: {width:72,height:72,borderRadius:radius.md,overflow:'hidden',alignItems:'center',justifyContent:'center',backgroundColor:colors.shell},
  removeMeasurement: {width:48,minHeight:48,alignItems:'center',justifyContent:'center',borderRadius:radius.md,backgroundColor:colors.surfaceAlt},
  noticeContainer: {marginHorizontal:spacing.screenMargin,marginVertical:spacing.xs,borderRadius:radius.md,backgroundColor:colors.surface,overflow:'hidden'},
  content: {
    paddingBottom: spacing.xl,
  },
  card: {
    marginBottom: 12,
    padding: spacing.md,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
  },
  priorCard: { marginBottom: spacing.md, gap: spacing.xs, backgroundColor: colors.surfaceAlt },
  localSnapshotNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginBottom: spacing.sm,
    padding: spacing.sm + spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.accentSubtle,
  },
  localSnapshotTitle: { ...typography.labelLg, color: colors.neutral },
  localSnapshotHint: { ...typography.bodyMd, color: colors.secondary },
  missingList: { gap: spacing.xs },
  taskSummary: {backgroundColor:colors.surfaceWarm,borderColor:colors.border,gap:spacing.md},
  compactAction: { alignSelf:'flex-start',maxWidth:'100%',minHeight:48,paddingVertical:spacing.xs,paddingHorizontal:12,backgroundColor:colors.accentSubtle,borderColor:colors.accentBorder },
  refreshAction: { minHeight:48, flexDirection:'row', gap:spacing.xs, paddingHorizontal:12, paddingVertical:spacing.xs, borderRadius:radius.md, alignItems:'center', justifyContent:'center', backgroundColor:colors.surface, borderWidth:1, borderColor:colors.border },
  identity: {alignSelf:'flex-start',maxWidth:'100%',backgroundColor:colors.shell,borderRadius:radius.md,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs},
  taskCode: {...typography.labelSm,lineHeight:18,color:colors.neutral,flexShrink:1},
  taskTitle: {...typography.titleMd,color:colors.neutral},
  taskStatusRow: {flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:spacing.sm,borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.sm},
  actionLabel: {...typography.labelLg,color:colors.primaryDark},
  loadingRow: {flexDirection:'row',alignItems:'center',gap:spacing.sm,padding:spacing.md,marginBottom:spacing.md,backgroundColor:colors.surfaceAlt,borderRadius:radius.md},
  refreshPressed: { backgroundColor: colors.accentSoft },
  actionRow: { flexDirection: 'row', gap: spacing.sm },
  actionButton: { flex: 1 },
  helpHeading: {flexDirection:"row",alignItems:"center",gap:spacing.sm},
  helpTitle: {...typography.labelLg,lineHeight:20,color:colors.neutral,flex:1},
  helpToggle: {minWidth:48,minHeight:48,alignItems:"center",justifyContent:"center",borderRadius:radius.md,backgroundColor:colors.accentSubtle,borderWidth:1,borderColor:colors.accentBorder},
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  summaryTitle: {
    flex: 1,
    color: colors.neutral,
  },
  summaryMeta: {
    color: colors.secondary,
    marginTop: spacing.xs,
  },
  sectionTitle: {
    ...typography.titleMd,
    color: colors.neutral,
  },
  readinessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  missingBox: {
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.accentSubtle,
    borderLeftWidth: 3,
    borderLeftColor: colors.warning,
    gap: spacing.sm,
  },
  missingHeader:{flexDirection:'row',alignItems:'center',gap:spacing.xs},
  missingTitle:{...typography.labelLg,color:colors.neutral},
  missingSummary:{...typography.caption,color:colors.secondary,lineHeight:18},
  evidenceActions: { gap: spacing.xs },
  localPhotoList: { gap: spacing.md },
  localPhotoItem: { gap: spacing.sm },
  localPhotoDivider: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  localPhotoRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: spacing.sm },
  localPhotoFrame: { width: 112 },
  localPhotoDetails: { flex: 1, minWidth: 120, gap: spacing.xs },
  localPhotoStatus: {flexDirection:'row',alignItems:'flex-start',gap:spacing.xs},
  localPhotoPlaceholder: {flex:1,alignItems:'center',justifyContent:'center',gap:spacing.xs,padding:spacing.sm},
  emptyPhotoGroup: {flexDirection:'row',alignItems:'center',gap:spacing.sm},
  emptyPhotoThumb: {width:112,aspectRatio:1,borderWidth:1,borderStyle:'dashed',borderColor:colors.border,borderRadius:radius.md,backgroundColor:colors.surfaceAlt,alignItems:'center',justifyContent:'center'},
  localPhotoTitle: { ...typography.titleMd, color: colors.neutral },
  addPhotoFooter: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  photoFrame: {aspectRatio:1,borderRadius:radius.md,overflow:'hidden',backgroundColor:colors.surfaceAlt,borderWidth:1,borderColor:colors.border},
  photoImage: {width:'100%',height:'100%'},
  photoOverlay: {position:'absolute',top:0,left:0,right:0,bottom:0,alignItems:'center',justifyContent:'center'},
  photoOverlayBusy: {backgroundColor:'rgba(0,0,0,0.25)'},
  photoCaption: {position:'absolute',bottom:0,left:0,right:0,paddingVertical:6,paddingHorizontal:4,backgroundColor:'rgba(26,29,32,0.78)'},
  photoStatus: {...typography.caption,color:colors.surface,textAlign:'center'},
  verifiedBadge: {position:'absolute',top:6,left:6,backgroundColor:colors.surface,borderRadius:radius.full,padding:2},
  progressTrack: {position:'absolute',bottom:0,left:0,right:0,height:3,backgroundColor:'rgba(255,255,255,0.3)'},
  progressFill: {height:3,backgroundColor:colors.primary},
  removePhoto: {position:'absolute',right:0,top:0,width:48,height:48,borderRadius:radius.full,alignItems:'center',justifyContent:'center',overflow:'hidden'},
  removePhotoIcon: {width:28,height:28,borderRadius:radius.full,backgroundColor:colors.surface,alignItems:'center',justifyContent:'center'},
  errorPanel: { marginBottom: spacing.md, borderLeftWidth: 3, borderLeftColor: colors.error, gap: spacing.xs },
  successPanel: { marginBottom: spacing.md, borderLeftWidth: 3, borderLeftColor: colors.success, gap: spacing.xs },
  pendingPanel: { marginBottom: spacing.md, borderLeftWidth: 3, borderLeftColor: colors.warning, gap: spacing.xs },
  noticeMessage: { color: colors.neutral },
  errorHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  errorTitle: { ...typography.labelLg, color: colors.neutral },
  errorMessage: { ...typography.bodyMd, color: colors.neutral },
  detailToggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', minHeight: 48, paddingHorizontal:spacing.sm, borderRadius:radius.md, backgroundColor:colors.accentSubtle },
  detailLabel: { ...typography.labelLg, color: colors.secondary },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.md },
  confirmModal: { backgroundColor: colors.surfaceWarm, borderWidth:1,borderColor:colors.border,borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  modalActions: { flexDirection: 'row', flexWrap:'wrap', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.sm },
  missingRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 2,
  },
  missingText: {
    flex: 1,
    color: colors.secondary,
  },
  muted: {
    ...typography.bodyMd,
    color: colors.secondary,
  },
  centerText: {
    textAlign: 'center',
  },
  choiceRow: {
    flexDirection: 'column',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  photoProgressRing: {width:56,height:56,borderRadius:28,borderWidth:3,borderColor:'rgba(255,255,255,0.3)',backgroundColor:'rgba(26,29,32,0.72)',alignItems:'center',justifyContent:'center'},
  ringHalf: {position:'absolute',top:-3,width:28,height:56,overflow:'hidden'},
  ringRight: {right:-3}, ringLeft: {left:-3},
  ringArc: {position:'absolute',width:56,height:56,borderRadius:28,borderWidth:3,borderColor:'transparent',borderTopColor:colors.surface,borderRightColor:colors.surface},
  arcRight: {right:0}, arcLeft: {left:0},
  ringText: {...typography.labelSm,color:colors.surface},
  positionEditor: {gap:spacing.md,paddingBottom:spacing.lg},
  positionIntro: {backgroundColor:colors.accentSubtle,borderWidth:1,borderColor:colors.accentBorder,borderRadius:radius.lg,padding:spacing.md,gap:spacing.sm},
  positionOption: {minHeight:52,flexDirection:'row',alignItems:'center',gap:spacing.sm,padding:spacing.md,borderWidth:1,borderColor:colors.border,borderRadius:radius.lg,backgroundColor:colors.surface},
  positionOptionSelected: {backgroundColor:colors.accentSoft,borderColor:colors.primaryDark},
  positionSegment: {minHeight:48,backgroundColor:colors.surface,borderColor:colors.border,paddingHorizontal:12},
  positionChoiceLabel: {...typography.bodyMd,lineHeight:21,color:colors.secondary,flex:1},
  positionChoiceSelected: {...typography.labelLg,color:colors.neutral},
  positionSummary: {flexDirection:'row',alignItems:'center',gap:spacing.sm,paddingVertical:spacing.sm,borderTopWidth:1,borderTopColor:colors.border},
  positionHint: {flexDirection:'row',alignItems:'flex-start',gap:spacing.xs,padding:spacing.sm,borderRadius:radius.md,backgroundColor:colors.surfaceAlt},
  positionHintText: {...typography.caption,color:colors.secondary,flexShrink:1},
  choiceOption: {
    minHeight: 48,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    justifyContent: 'center',
  },
  choiceOptionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  choiceText: {
    color: colors.secondary,
    textAlign: 'center',
  },
  choiceTextSelected: {
    color: colors.neutral,
    ...typography.labelLg,
    textAlign: 'center',
  },
  evidenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  evidenceText: {
    flex: 1,
    color: colors.secondary,
  },
  errorText: {
    ...typography.caption,
    color: colors.error,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
});
