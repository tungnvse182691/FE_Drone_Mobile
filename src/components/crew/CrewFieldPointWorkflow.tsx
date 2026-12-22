import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import { useQuery } from '@tanstack/react-query';
import { CrewOfflinePointPanel } from './CrewOfflinePointPanel';
import { Button } from '../Button';
import { Card } from '../Card';
import { InputField } from '../InputField';
import { ViewFinder } from '../ViewFinder';
import { warmColors as colors, spacing, warmTypography as typography } from '../../design-tokens';
import { DEFECT_TYPE_OPTIONS, defectTypeLabel } from '../../constants/defect-types';
import { fieldMeasurementTitle, formatVietnamDateTime } from '../../utils/crew-field-presentation';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { isCrewResourceId, type CrewTask, type FieldTaskViewFact } from '../../api/crewApi';
import {
  buildDiscoveryBody, hasDiscoveryFieldErrors, validateDiscoveryForm, discoveryStates, discoveryError, discoveryMeasurementDimension, discoveryParentOpen, discoveryReason,
  discoveryMeasurementTypes, emptyDiscoveryMeasurement, newDiscoveryForm, type DiscoveryForm, type DiscoveryGrant,
} from '../../api/crewFieldDiscovery';
import {
  canRecordAssignedPoint, canReferPoint, canRequestOnlineStart, needsPolicyMeasurement, pointParentAllowed, readPointParent, checkFieldPointSession, currentFieldPointGrant, fieldPointDraftId, fieldPointPending, fieldPointResultLabel,
  fieldPointFinishAllowed, fieldPointSourceEditable, fieldPointSourceEvidence, fieldPointSourcePublished, fieldPointWindowOpen, listFieldPointGrants,
  listFieldPoints, pointEvidenceSet, pointFailureStatus, readFieldPointHistory, readFieldPointSource,
  readPointDraft, recordFieldPoint, recoverFieldPointCommand, sendFieldPointAction, sendNormalReferral, writePointDraft,
  type FieldPointPhoto, type FieldPointPhotoPurpose, type FieldPointScope,
} from '../../api/crewFieldRepairPointActions';
import {
  captureFieldPointPhoto, pointCaptureAllowed, readFieldPointCaptures, subscribeFieldPointCaptures, uploadFieldPointPhotos, type PointCapture,
} from '../../api/crewFieldPointPhotos';
import { readCrewPhotoBytes } from '../../api/crewMediaVault';
import { subscribeOfflineJournal } from '../../api/crewOfflineJournal';
import { listSignedPointBatches, prepareSignedPointBatch } from '../../api/crewOfflinePointSync';
import { matchingPointPin, readPointSigningContext, signedPointCaptures } from '../../api/crewPointSigningContext';
import { readPointHistoryCache, subscribePointHistoryCache } from '../../api/crewPointHistoryCache';
import type { PointIntent } from '../../api/crewOfflinePoints';
import { displayCode } from '../../utils/display-code';
import { uuidv4 } from '../../utils/uuid';
import { PointHint, PointOverview, PointRow, PointScreen, type PointAction } from './PointScreen';
import { pointMileage, pointStep, selectedPointPhotos, selectPointGrant } from './pointPresentation';

function sourceStatus(state: string | null) {
  if (state == null) return 'Nguồn gắn trực tiếp từ nhiệm vụ';
  return Object.prototype.hasOwnProperty.call(discoveryStates, state)
    ? discoveryStates[state as keyof typeof discoveryStates] : 'Chưa xác định trạng thái ghi nhận';
}
const formKind = 'crew_field_point_online_form';
const selectionKind = 'crew_field_point_online_selection';
const photoTitle = { BEFORE: 'Ảnh trước sửa', MEASUREMENT: 'Ảnh đo đạc', AFTER: 'Ảnh sau sửa' };
const scopeFields = [
  ['fromMeters', 'Lý trình đầu'], ['toMeters', 'Lý trình cuối'],
  ['offsetFromMeters', 'Độ lệch đầu'], ['offsetToMeters', 'Độ lệch cuối'],
] as const;
const severityLabels = ['Nhẹ', 'Trung bình', 'Nặng', 'Nghiêm trọng'];
const activeStates = ['IN_PROGRESS', 'FINISHED', 'PENDING_REVIEW', 'SUPPLEMENT_REQUIRED'];
const stopConditionLabels: Record<string, string> = { DANGER: 'Có nguy hiểm tại vị trí thực hiện' };
interface PointSelection { excluded: string[]; recheckAssessmentId?: string }
interface PolicyMeasurementRule { code: string; unit: string; minimum?: number | null; maximum?: number | null }

function policyMeasurementRules(raw: unknown): PolicyMeasurementRule[] {
  let value: unknown = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return []; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const source = value as Record<string, unknown>;
  const candidates = Array.isArray(source.measurements) ? source.measurements :
    Array.isArray(source.rules) ? source.rules : [];
  return candidates.flatMap(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    const code = typeof row.code === 'string' ? row.code : typeof row.type === 'string' ? row.type : '';
    const unit = typeof row.unit === 'string' ? row.unit : '';
    return code && unit ? [{ code, unit,
      minimum: typeof row.minimum === 'number' ? row.minimum : null,
      maximum: typeof row.maximum === 'number' ? row.maximum : null }] : [];
  });
}

function objectValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function policyFactsFromPoint(point: { measurement?: { facts?: Record<string, unknown> | null } | null }) {
  return objectValue(point.measurement?.facts);
}

export function pointPolicyForm(task: FieldTaskViewFact, point: import('../../api/crewFieldRepairPoints').FieldPoint,
  form: DiscoveryForm, snapshot?: import('../../api/crewOfflineWorkflow').OfflinePolicyPointAuthority) {
  const policyFacts = policyFactsFromPoint(point);
  const policyConfig = (() => {
    let value: unknown = task.measurementScope ?? snapshot?.measurementScope;
    if (typeof value === 'string') { try { value = JSON.parse(value); } catch { return null; } }
    return objectValue(value);
  })();
  const routeScope = objectValue(policyFacts?.scope) ?? objectValue(policyConfig?.scope) ?? policyConfig;
  const segmentId = objectValue(policyFacts?.locationProof)?.observedSegmentId ?? routeScope?.segmentId;
  const numberField = (value?: string) => value?.trim() ? Number(value.trim().replace(',', '.')) : NaN;
  const actual = { fromMeters: numberField(form.scope?.fromMeters), toMeters: numberField(form.scope?.toMeters),
    offsetFromMeters: numberField(form.scope?.offsetFromMeters), offsetToMeters: numberField(form.scope?.offsetToMeters) };
  const setId = point.policySetId ?? point.policySetRevisionId ?? task.policySetRevisionId;
  const policySet = objectValue(snapshot?.policySet);
  const sameRevision = !!setId && (!task.policySetRevisionId || task.policySetRevisionId === setId) &&
    (!snapshot || snapshot.policySetRevisionId === setId);
  const matches = sameRevision && policySet?.id === setId && policySet.projectId === task.projectId &&
    policySet.revokedAt == null && Array.isArray(policySet.rules) && Array.isArray(snapshot?.policies)
    ? policySet.rules.flatMap(raw => {
      const rule = objectValue(raw);
      if (!rule || rule.routeVersionId !== routeScope?.routeVersionId || rule.segmentId !== segmentId ||
          typeof rule.fromMeters !== 'number' || !(rule.fromMeters <= actual.fromMeters) ||
          typeof rule.toMeters !== 'number' || !(rule.toMeters >= actual.toMeters) ||
          typeof rule.offsetFromMeters !== 'number' || !(rule.offsetFromMeters <= actual.offsetFromMeters) ||
          typeof rule.offsetToMeters !== 'number' || !(rule.offsetToMeters >= actual.offsetToMeters)) return [];
      return snapshot.policies!.map(objectValue).filter((p): p is Record<string, unknown> =>
        !!p && isCrewResourceId(p.id) && p.id === rule.policyRevisionId && p.defectTypeCode === form.defectTypeCode);
    }) : [];
  const revision = matches.length === 1 && matches[0].revoked === false ? matches[0] : null;
  const previous = policyFacts && policyFacts.defectTypeCode === form.defectTypeCode && (!setId || (sameRevision && !snapshot))
    ? policyFacts : null;
  const schema = revision ?? previous;
  // PolicyAdmission.cs uses the assigned defect's measurement type only when no set applies.
  const assignedType = point.subjectKind === 'ASSIGNED_DEFECT' && point.assignmentMode === 'MEASURE_ONLY' &&
    !setId && !!task.defectId && point.subjectVersion?.id === task.defectId ? discoveryMeasurementTypes[task.requiredMeasurementType - 1] : undefined;
  const policyRules = assignedType ? [{ code: assignedType, unit: assignedType === 'Area' ? 'm²' : 'mm' }]
    : policyMeasurementRules(schema);
  const stops = schema?.stopConditions;
  const policyStopCodes = Array.isArray(stops) ? stops.filter((v): v is string => typeof v === 'string' && !!v.trim())
    : Object.keys(objectValue(stops) ?? {});
  const prepare = () => {
    const chainage = numberField(form.chainage);
    const checklistVersion = schema?.checklistVersion;
    if (!routeScope || !isCrewResourceId(routeScope.physicalRoadId) || !isCrewResourceId(task.routeVersionId) || routeScope.routeVersionId !== task.routeVersionId ||
        !isCrewResourceId(segmentId) || !isCrewResourceId(routeScope.segmentSetId) ||
        (task.segmentSetId && routeScope.segmentSetId !== task.segmentSetId) ||
        !form.segmentConfirmed || !Object.values(actual).every(Number.isFinite) || !Number.isFinite(chainage) ||
        actual.fromMeters >= actual.toMeters || actual.offsetFromMeters >= actual.offsetToMeters ||
        chainage < actual.fromMeters || chainage > actual.toMeters || !form.defectTypeCode || !form.severity)
      throw Error('field_policy_facts_missing');
    if (!assignedType && (!policyRules.length || typeof checklistVersion !== 'string' || !checklistVersion.trim() ||
        !stops || (Array.isArray(stops) ? policyStopCodes.length !== stops.length : !objectValue(stops))))
      throw Error('field_policy_schema_missing');
    const measurements = policyRules.map(rule => {
      const code = rule.code;
      const current = form.measurements[code];
      if (!code || !current || (current.state === 'UNKNOWN' && !current.unknownReason.trim()) || (current.state !== 'KNOWN' && current.state !== 'UNKNOWN') || !current.instrument.trim() || !current.method.trim())
        throw Error('discovery_measurement_invalid');
      const parsed = current.state === 'KNOWN' ? numberField(current.value) : null;
      if (current.state === 'KNOWN' && !Number.isFinite(parsed)) throw Error('discovery_measurement_invalid');
      return { sampleId: uuidv4(),
        type: code, unit: typeof rule.unit === 'string' ? rule.unit : '', value: parsed,
        state: current.state, dimension: current.dimension, instrument: current.instrument.trim(),
        method: current.method.trim(), unknownReason: parsed === null ? current.unknownReason.trim() : null,
        locationReason: 'Đối chiếu mốc đoạn tuyến' };
    });
    if (!measurements.length) throw Error('field_policy_facts_missing');
    const stopCodes = policyStopCodes;
    const stopConditions = Object.fromEntries(stopCodes.map(code => [code, form.stopConditions[code] ?? null]));
    if (stopCodes.some(code => typeof stopConditions[code] !== 'boolean')) throw Error('field_point_stop_condition');
    return { source: null, policyFacts: {
      defectTypeCode: form.defectTypeCode, severity: form.severity,
      observedAt: new Date(form.observedAt).toISOString(), checklistVersion: assignedType ? null : checklistVersion,
      scope: { physicalRoadId: routeScope.physicalRoadId, routeVersionId: task.routeVersionId, segmentSetId: routeScope.segmentSetId, ...actual },
      locationProof: { kind: 'POSITION_CHECKLIST', checklist: 'SEGMENT_MARKINGS_CONFIRMED',
        observedSegmentId: segmentId, observedRouteVersionId: task.routeVersionId, observedChainageMeters: chainage },
      measurements, stopConditions,
    } };
  };
  return { policyRules, policyStopCodes, prepare };
}

function message(error: unknown) {
  const status = pointFailureStatus(error);
  const response = (error as { response?: { data?: { code?: string; reasonCodes?: unknown } } } | null)?.response?.data;
  if (status === 409) {
    switch (response?.code) {
      case 'assigned_point_already_recorded': return 'Lỗi được giao đã có điểm. Tải lại danh sách và mở điểm đã có.';
      case 'policy_application_ambiguous': return 'Có nhiều chính sách cùng hiệu lực. Cần quản lý dự án kiểm tra trước khi thêm điểm.';
      case 'point_subject_changed': return 'Nguồn của điểm đã thay đổi. Tải lại điểm và đối chiếu hồ sơ đo.';
      case 'point_measurement_already_submitted': return 'Hồ sơ đo này đã gửi. Tải lại để xem kết quả.';
      case 'point_measurement_incomplete': return 'Hồ sơ đo chưa đủ điều kiện. Kiểm tra lại số đo và ảnh trước khi gửi.';
      case 'origin_content_conflict': return 'Nội dung khác với lần gửi trước. Đối chiếu lịch sử trước khi tiếp tục.';
    }
  }
  if (status === 409 && response?.code === 'point_admission_denied' && Array.isArray(response.reasonCodes)) {
    const reasons = response.reasonCodes.filter((value): value is string => typeof value === 'string')
      .map(discoveryReason).join(' · ');
    return reasons ? `Chưa đủ điều kiện bắt đầu sửa · ${reasons}` : 'Chưa đủ điều kiện bắt đầu sửa. Kiểm tra lại hồ sơ điểm.';
  }
  if (status === 403) return 'Máy chủ chưa cho phép thao tác này. Kiểm tra lại phân công và trạng thái điểm.';
  if (status === 422) return 'Dữ liệu hoặc ảnh chưa hợp lệ. Kiểm tra lại trước khi gửi.';
  if (status === 428) return 'Thiếu phiên bản hồ sơ. Tải lại điểm trước khi gửi.';
  if (status === 412) return 'Hồ sơ đã thay đổi. Tải lại trước khi gửi.';
  if (status === 409) return 'Máy chủ chưa chấp nhận thao tác ở trạng thái hiện tại. Tải lại để đối chiếu.';
  const code = error instanceof Error ? error.message : '';
  if (code === 'field_point_pending') return 'Chưa rõ kết quả lần gửi trước. Hãy kiểm tra lại trước khi tiếp tục.';
  if (code === 'field_point_evidence_incomplete') return 'Cần từ 3 đến 5 ảnh khác nhau cho mỗi bộ ảnh sửa nhanh.';
  if (code === 'field_point_before_required') return 'Chụp ít nhất một ảnh hiện trạng để gửi ghi nhận.';
  if (code === 'field_point_stop_condition') return 'Cần xác nhận đủ điều kiện an toàn trước khi sửa nhanh.';
  if (code === 'field_point_capture_invalid') return 'Không lưu được ảnh chụp. Kiểm tra định dạng, dung lượng và giờ thiết bị.';
  if (code === 'field_point_capture_pending') return 'Ảnh vừa chụp đang hoàn tất lưu trên máy. Thử gửi lại sau giây lát.';
  if (code === 'field_verification_pending') return 'Máy chủ đang xác minh ảnh. Thử lại sau khi xác minh xong.';
  if (code === 'field_policy_schema_missing') return 'Thiếu cấu hình đo hoặc bảng kiểm đúng phiên bản. Giữ bản nháp và tải lại dữ liệu điểm khi có mạng.';
  if (code === 'field_policy_facts_missing') return 'Hồ sơ chính sách chưa đủ dữ liệu đo hoặc vị trí. Tải lại điểm rồi bổ sung đúng thông tin máy chủ yêu cầu.';
  if (code === 'field_point_photo_locked') return 'Bộ ảnh này đã khóa theo hồ sơ của điểm.';
  if (code === 'field_point_window_closed') return 'Đã hết thời gian sửa nhanh. Dừng thi công và báo sự cố nếu đã bắt đầu.';
  if (code === 'field_point_lineage_invalid') return 'Thông tin máy chủ không khớp với điểm hoặc phân công hiện tại.';
  return discoveryError(error);
}

function useFieldAction(owner: QueueIdentity) {
  const mounted = useRef(true);
  const acting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function run(callback: () => Promise<void>, settle?: () => Promise<unknown>) {
    if (acting.current || !mounted.current) return;
    acting.current = true;
    setBusy(true);
    setNotice('');
    try {
      checkFieldPointSession(owner);
      await callback();
      checkFieldPointSession(owner);
    } catch (error) {
      if (mounted.current) setNotice(message(error));
    } finally {
      try { if (mounted.current && settle) await settle(); } finally {
        acting.current = false;
        if (mounted.current) setBusy(false);
      }
    }
  }
  return { run, busy, notice, setNotice };
}

const Action = ({ title, onPress, busy, primary, style }: {
  title: string; onPress: () => void; busy?: boolean; primary?: boolean; style?: StyleProp<ViewStyle>;
}) =>
  <Button title={title} onPress={onPress} disabled={busy} appearance="warm" variant={primary ? 'primary' : 'secondary'} style={style} />;

type PointSection = 'field' | 'info' | 'sync';
export function CrewFieldPointWorkflow({ task, offlineOnly = false, initialPointId, section }: { section?: PointSection; task: CrewTask; offlineOnly?: boolean; initialPointId?: string }) {
  const assignmentId = task.detail?.assignmentId;
  const [policyAssignment, selectPolicy] = useState<string>();
  const normalChoice = task.detail?.mode === 'NORMAL' && !task.detail.measurementExecutionMode;
  const normalPolicy = normalChoice && !!assignmentId && policyAssignment === assignmentId;
  const session = currentQueueIdentity();
  const identity = useMemo(() => session, [session?.actor, session?.role, session?.partition, session?.scope, session?.environment]);
  const scope = useMemo<FieldPointScope | null>(() => {
    if (!identity || !assignmentId) return null;
    const r2 = normalPolicy || task.detail?.measurementExecutionMode === 'MEASURE_ONLY' ||
      task.detail?.measurementExecutionMode === 'POLICY_CONDITIONAL_REPAIR';
    return {
      projectId: task.projectId, taskId: task.id, assignmentId,
      ...(r2 ? { flowVersion: 3 as const } : {}),
    };
  },
  [normalPolicy, identity?.actor, identity?.scope, task.projectId, task.id, assignmentId, task.detail?.measurementExecutionMode,
    task.detail?.policySetRevisionId, task.detail?.fieldDiscoveryId, task.detail?.sourceKind]);
  if (!scope || !identity || !task.detail || task.isHistory || task.assignmentStatus === 'REJECTED' ||
      task.rawMode !== task.detail.mode || !pointParentAllowed(task.detail, identity, scope)) return null;
  return <>
    {normalChoice && <Action title={normalPolicy ? 'Xem điểm cũ' : 'Điểm phát sinh theo chính sách dự án'}
      onPress={() => selectPolicy(normalPolicy ? undefined : assignmentId ?? undefined)} />}
    <PointList key={JSON.stringify([identity.partition, identity.scope, scope, task.detail.version, offlineOnly])}
    owner={identity} scope={scope} task={task.detail} offlineOnly={offlineOnly} initialPointId={initialPointId} section={section} /></>;
}

interface ParentProps { owner: QueueIdentity; scope: FieldPointScope; task: FieldTaskViewFact }
function PointList({ owner, scope, task, offlineOnly, initialPointId, section }: ParentProps & { section?: PointSection; offlineOnly: boolean; initialPointId?: string }) {
  const { run, busy, notice } = useFieldAction(owner);
  const [selected, setSelected] = useState<string | undefined>(initialPointId);
  const [useCache, setUseCache] = useState(offlineOnly);
  const key = [owner.partition, owner.scope, scope.projectId, scope.taskId, scope.assignmentId, scope.flowVersion];
  const cache = useQuery({
    queryKey: ['crew-field-points-cache', ...key, task.version], networkMode: 'always', retry: false, gcTime: 0,
    queryFn: () => readPointHistoryCache(owner, scope, task),
  });
  const refreshCache = cache.refetch;
  useEffect(() => subscribePointHistoryCache(() => { void refreshCache(); }), [refreshCache]);
  useEffect(() => subscribeOfflineJournal(owner, row => {
    if (row.projectId === scope.projectId) void refreshCache();
  }, true), [owner, scope.projectId, refreshCache]);
  const points = useQuery({
    queryKey: ['crew-field-points', ...key],
    queryFn: () => listFieldPoints(owner, scope), enabled: !useCache, retry: false, gcTime: 0,
  });
  const recordPending = useQuery({
    queryKey: ['crew-field-record-pending', ...key],
    queryFn: () => fieldPointPending(owner, scope, 'record'), retry: false, gcTime: 0, networkMode: 'always',
  });
  const signedRecord = useQuery({
    queryKey: ['point-queue', ...key], retry: false, gcTime: 0, networkMode: 'always',
    queryFn: () => listSignedPointBatches(owner, scope.projectId, scope.taskId, scope.assignmentId),
    select: rows => rows.some(row => (row.proof.descriptors as { kind: string }[]).some(d => d.kind === 'POINT_RECORD')),
  });
  const refreshSigned = signedRecord.refetch;
  const mayAssign = scope.flowVersion === 3 && points.isSuccess && canRecordAssignedPoint(task.mode, points.data);
  const addPoint = (recover = false, replay = false, assigned = false) => void run(async () => {
    if (assigned && !mayAssign) throw Error('field_point_parent_locked');
    // BE only permits discovered sources on NORMAL tasks. An assigned defect
    // belongs to the native repair assignment and must never be invented by
    // the mobile record button.
    const recordScope = scope.flowVersion === 3 ? { ...scope,
      subjectKind: assigned ? 'ASSIGNED_DEFECT' as const : 'DISCOVERED_SOURCE' as const,
    } : scope;
    const result = recover ? await recoverFieldPointCommand(owner, recordScope, 'record', replay) : await (async () => {
      const fresh = await readPointParent(owner, scope);
      return recordFieldPoint(owner, recordScope, fresh.etag);
    })();
    checkFieldPointSession(owner);
    setSelected(result.pointId);
  }, () => Promise.all([points.refetch(), recordPending.refetch()]));
  const fieldHidden = section && section !== 'field' ? styles.hidden : undefined;
  const source = useCache ? cache : points;
  const count = useCache ? cache.data?.points.length : points.data?.length;
  return <View style={section === 'info' ? styles.hidden : styles.stack}>
    <View style={[styles.stack, fieldHidden]}>
      {!!notice && <Text style={styles.body} accessibilityLiveRegion="polite">{notice}</Text>}
      <View style={styles.pointHeading}>
        <Text style={styles.title}>Điểm hiện trường</Text>
        <Text style={[styles.helperText, { flex: 1 }]}>{count != null ? `· ${count} điểm` : ''}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Tải lại các điểm" style={styles.reloadPoints} disabled={busy || source.isFetching}
          onPress={() => useCache ? void refreshCache() : void points.refetch()}>
          {source.isFetching ? <ActivityIndicator color={colors.primaryDark} /> : <MaterialIcons name="refresh" size={22} color={colors.neutral} />}
        </Pressable>
      </View>
      {!section && task.mode === 'MEASURE_ONLY' && scope.flowVersion !== 3 && <Text style={styles.body}>Chỉ ghi nhận hiện trạng. Nhiệm vụ này không cho phép sửa chữa.</Text>}
      {!section && !!task.instructions && <Text style={styles.body}>{task.instructions}</Text>}
      {!offlineOnly && (useCache || (cache.isSuccess && cache.data.points.length > 0)) &&
        <Action title={useCache ? 'Xem danh sách trực tuyến' : 'Mở hồ sơ đã tải'} busy={busy} onPress={() => {
          setSelected(undefined); setUseCache(!useCache);
        }} />}
      {useCache ? <>
        <Text style={styles.body}>Hồ sơ đã tải · chỉ lưu bản ký trên máy</Text>
        {cache.isPending && <Text style={styles.body}>Đang đọc dữ liệu điểm…</Text>}
        {cache.isError && <Action title="Đọc lại gói điểm" onPress={() => void refreshCache()} />}
        {cache.isSuccess && !cache.data.points.length && <Text style={styles.body}>Chưa có hồ sơ phù hợp. Tải dữ liệu điểm khi có mạng.</Text>}
        {cache.isSuccess && cache.data.points.map((item, index) => <Action key={item.id} busy={busy || cache.isFetching}
          title={`Điểm ${index + 1} · ${fieldPointResultLabel({ ...item, latestSubmissionId: null }, [])}`}
          onPress={() => setSelected(item.id)} />)}
      </> : <>
      {points.isPending && <Text style={styles.body} accessibilityLiveRegion="polite">Đang tải các điểm…</Text>}
      {points.isError && <Text style={styles.body} accessibilityLiveRegion="polite">{message(points.error)}</Text>}
      {!!points.data?.length && <View style={styles.pointRows}>
        {points.data.map((item, index) => {
          const result = fieldPointResultLabel({ ...item, latestSubmissionId: null }, []);
          return <Pressable key={item.id} accessibilityRole="button" disabled={busy} onPress={() => setSelected(item.id)}
            style={({ pressed }) => [styles.pointRow, index > 0 && styles.rowDivider, pressed && { backgroundColor: colors.accentSubtle }]}>
            <View style={styles.ordinal}><Text style={styles.ordinalText}>{String(index + 1).padStart(2, '0')}</Text></View>
            <View style={{ flex: 1, minWidth: 78 }}>
              <Text style={styles.pointName}>Điểm {index + 1}</Text>
              <Text style={styles.sourceText}>{result}</Text>
            </View>
            <View style={[styles.resultBadge, item.sourceState === 'PENDING_PM' && { backgroundColor: colors.accentSoft }]}>
              <Text style={styles.resultText}>{item.sourceState === 'PENDING_PM' ? 'Chờ xem xét' : item.sourceState === 'DRAFT' ? 'Bản nháp' : sourceStatus(item.sourceState)}</Text>
            </View>
            <MaterialIcons name="chevron-right" size={18} color={colors.secondary} />
          </Pressable>;
        })}
      </View>}
      {points.isSuccess && points.data.length === 0 && <Text style={styles.body}>Chưa ghi nhận điểm nào.</Text>}
      {signedRecord.data && <Text style={styles.body}>Có ghi nhận ngoại tuyến đang chờ đồng bộ.</Text>}
      {signedRecord.isError && <Action title="Đọc lại hàng đợi" busy={busy} onPress={() => void refreshSigned()} />}
      {points.isSuccess && recordPending.isSuccess && !recordPending.data && signedRecord.isSuccess && !signedRecord.data &&
        <>
          {mayAssign && <Action title="Đo lỗi được giao" primary busy={busy || points.isFetching} onPress={() => addPoint(false, false, true)} />}
          <Action title={scope.flowVersion === 3 ? 'Ghi nhận lỗi mới' : task.mode === 'MEASURE_ONLY' ? 'Ghi nhận hiện trạng' : 'Ghi nhận điểm mới'}
            primary={!mayAssign} busy={busy || points.isFetching} onPress={() => addPoint()} />
        </>}
      {recordPending.isError && <Action title="Thử đọc lại lần ghi" busy={busy} onPress={() => void recordPending.refetch()} />}
      {recordPending.data ? <>
        <Action title="Kiểm tra điểm vừa ghi" busy={busy} onPress={() => addPoint(true)} />
        <Action title="Kiểm tra và thử ghi lại" busy={busy || !signedRecord.isSuccess || signedRecord.data} onPress={() => addPoint(true, true)} />
      </> : null}
      </>}
    </View>
    <View style={section && section !== 'sync' ? styles.hidden : undefined}>
      <CrewOfflinePointPanel {...{ owner, scope, task }} onUpdated={points.refetch} />
    </View>
    <View style={fieldHidden}>
    {selected && !useCache && points.isSuccess && !points.data.some(p => p.id === selected) &&
      <Text accessibilityRole="alert" style={styles.body}>Điểm không còn trong phân công hiện tại.</Text>}
    {selected && (useCache ? cache.isSuccess && cache.data.points.some(p => p.id === selected)
      : points.isSuccess && points.data.some(p => p.id === selected)) ?
      <PointWorkspace key={`${selected}:${useCache}`} {...{ owner, scope, task }} pointId={selected}
      cachedOnly={useCache} parentReady={!useCache && points.isSuccess}
      onUpdated={points.refetch} onClose={() => setSelected(undefined)} /> : null}
    </View>
  </View>;
}

function CrewFieldPointPhotoPreview({ owner, capture, compact }: { compact?: boolean; owner: QueueIdentity; capture: PointCapture }) {
  const [uri, setUri] = useState(capture.uri || '');
  const [loading, setLoading] = useState(!capture.uri);
  const [expanded, setExpanded] = useState(false);
  const [localUriFailed, setLocalUriFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let cacheFile: File | undefined;
    if (capture.uri && !localUriFailed) {
      setUri(capture.uri);
      setLoading(false);
      return () => { active = false; };
    }
    setUri('');
    setLoading(true);
    void readCrewPhotoBytes(owner, capture, () => sameQueueIdentity(owner)).then(bytes => {
      if (!active) { bytes.fill(0); return; }
      const extension = capture.mediaType === 'image/png' ? 'png' : 'jpg';
      cacheFile = new File(Paths.cache, `crew-field-point-preview-${capture.id}.${extension}`);
      try {
        if (cacheFile.exists) cacheFile.delete();
        cacheFile.create();
        cacheFile.write(bytes);
        bytes.fill(0);
        if (active) { setUri(cacheFile.uri); setLoading(false); }
      } catch {
        bytes.fill(0);
        if (active) setLoading(false);
      }
    }).catch(() => { if (active) setLoading(false); });
    return () => {
      active = false;
      try { if (cacheFile?.exists) cacheFile.delete(); } catch { /* cache cleanup is best effort */ }
    };
  }, [capture, owner, localUriFailed]);
  const handleImageError = () => {
    if (capture.uri && !localUriFailed) {
      setLocalUriFailed(true);
      setUri('');
      setLoading(true);
    }
  };
  if (uri) return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Mở ảnh hiện trường" onPress={() => setExpanded(true)}>
      <Image source={{ uri }} accessibilityLabel="Ảnh hiện trường" resizeMode="cover" style={compact ? styles.square : styles.photoPreview}
        onError={handleImageError} />
    </Pressable>
    <Modal visible={expanded} transparent animationType="fade" onRequestClose={() => setExpanded(false)}>
      <View style={styles.photoViewer}>
        <Image source={{ uri }} accessibilityLabel="Ảnh hiện trường phóng to" resizeMode="contain"
          style={styles.photoViewerImage} onError={handleImageError} />
        <Action title="Đóng ảnh" onPress={() => setExpanded(false)} />
      </View>
    </Modal>
  </>;
  if (compact) return <View style={[styles.square, styles.emptySlot]}>{loading ? <ActivityIndicator color={colors.primary} /> :
    <MaterialIcons name="broken-image" accessibilityLabel="Chưa mở được ảnh" size={20} color={colors.secondary} />}</View>;
  if (loading) return <View style={styles.photoPlaceholder}><ActivityIndicator color={colors.primary} /><Text style={styles.caption}>Đang mở ảnh…</Text></View>;
  return <View style={styles.photoPlaceholder}><Text style={styles.caption}>Chưa mở được ảnh trên máy</Text></View>;
}

function PointWorkspace({ owner, scope, task, pointId, parentReady, onUpdated, cachedOnly, onClose }: ParentProps & {
  pointId: string; parentReady: boolean; onUpdated: () => Promise<unknown>; cachedOnly: boolean; onClose: () => void;
}) {
  const { run, busy, notice, setNotice } = useFieldAction(owner);
  const [camera, setCamera] = useState<FieldPointPhotoPurpose>();
  const [page, setPage] = useState<'overview' | 'profile' | 'form' | 'BEFORE' | 'MEASUREMENT'>('overview');
  const [showVersions, setShowVersions] = useState(false);
  const [signedMode, setSigning] = useState(false);
  const signing = cachedOnly || signedMode;
  const [reason, setReason] = useState('');
  const draftId = fieldPointDraftId(owner, scope, formKind, pointId);
  const selectionId = fieldPointDraftId(owner, scope, selectionKind, pointId);
  const [form, setForm] = useState(newDiscoveryForm);
  const [now, setNow] = useState(Date.now);
  const local = useQuery({
    queryKey: ['crew-field-point-local', draftId, task.version], retry: false, networkMode: 'always', gcTime: 0,
    queryFn: async () => {
      const [context, photos, selection] = await Promise.all([
        readPointSigningContext(owner, scope, task, pointId), readFieldPointCaptures(owner, scope, pointId),
        readPointDraft<PointSelection>(owner, selectionId),
      ]);
      return { ...context, photos, selection: selection ?? { excluded: [] } };
    },
  });
  const refreshLocal = local.refetch;
  useEffect(() => {
    const unsubscribe = subscribeFieldPointCaptures(() => { void refreshLocal(); });
    return () => { unsubscribe(); };
  }, [refreshLocal]);
  useEffect(() => subscribeOfflineJournal(owner, row => {
    if (row.projectId === scope.projectId) void refreshLocal();
  }, true), [owner, scope.projectId, refreshLocal]);
  const grantQuery = useQuery({
    queryKey: ['crew-field-point-grants', owner.scope, owner.environment, scope.projectId, scope.taskId, scope.assignmentId],
    queryFn: () => listFieldPointGrants(owner, scope), enabled: scope.flowVersion !== 3 && !cachedOnly && task.mode !== 'MEASURE_ONLY' && discoveryParentOpen(task.status), retry: false, gcTime: 0,
  });
  const commandPending = useQuery({
    queryKey: ['crew-field-point-pending', draftId], retry: false, gcTime: 0, networkMode: 'always',
    queryFn: () => fieldPointPending(owner, scope, pointId),
  });
  const detail = useQuery({
    queryKey: ['crew-field-point', draftId, task.version, cachedOnly], retry: false, gcTime: 0,
    networkMode: cachedOnly ? 'always' : 'online',
    queryFn: async () => {
      if (cachedOnly) {
        const cache = await readPointHistoryCache(owner, scope, task, pointId);
        if (!cache.detail) throw Error('field_point_snapshot_changed');
        const saved = await readPointDraft<DiscoveryForm>(owner, draftId);
        return { ...cache.detail, saved };
      }
      const history = await readFieldPointHistory(owner, scope, pointId);
      const [source, saved] = await Promise.all([
        scope.flowVersion === 3 && history.point.subjectKind === 'ASSIGNED_DEFECT' ? Promise.resolve(null) : readFieldPointSource(owner, scope, pointId),
        readPointDraft<DiscoveryForm>(owner, draftId),
      ]);
      if (source && history.point.sourceVersion !== source.version) throw Error('field_point_snapshot_changed');
      return { ...history, source, saved };
    },
  });
  const formLoaded = useRef(false);
  useEffect(() => {
    if (!detail.data || formLoaded.current) return;
    if (detail.data.saved) setForm(detail.data.saved);
    else {
      const prior = detail.data.source?.history.findLast(entry => entry.kind === 'SUBMISSION' && entry.actorId === owner.actor)?.payload;
      if (prior && typeof prior.description === 'string' && typeof prior.defectTypeCode === 'string' &&
          typeof prior.severity === 'number' && typeof prior.observedAt === 'string') {
        setForm(value => ({ ...value, description: prior.description as string, defectTypeCode: prior.defectTypeCode as string,
          severity: prior.severity as number, observedAt: prior.observedAt as string }));
      }
    }
    formLoaded.current = true;
  }, [detail.data, owner.actor]);
  useEffect(() => {
    if (task.mode === 'MEASURE_ONLY' && form.grantId) {
      setForm(value => ({ ...value, grantId: null, grantVersion: null, segmentConfirmed: false,
        chainage: '', measurements: {}, stopConditions: {} }));
    }
  }, [task.mode, form.grantId]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const refresh = async () => { await Promise.all([detail.refetch(), commandPending.refetch(), refreshLocal(), !cachedOnly && onUpdated()]); };
  const execute = (action: () => Promise<void>) => void run(action, signing ? refreshLocal : refresh);
  const recovery = <>
    {commandPending.isError && <Action title="Thử đọc lại lần gửi" busy={busy} onPress={() => void commandPending.refetch()} />}
    {commandPending.data && cachedOnly && <Text style={styles.body}>Cần đối chiếu lần gửi trực tuyến trước khi ký.</Text>}
    {commandPending.data && !cachedOnly ? <>
      <Action title="Kiểm tra kết quả lần gửi" busy={busy} onPress={() => execute(async () => { await recoverFieldPointCommand(owner, scope, pointId); })} />
      <Action title="Kiểm tra và thử gửi lại" busy={busy || !local.isSuccess || local.data?.pending} onPress={() => execute(async () => { await recoverFieldPointCommand(owner, scope, pointId, true); })} />
    </> : null}
  </>;
  if (!local.data || local.isError) return <Card style={styles.stack}>
    <Text style={styles.body}>{local.isError ? 'Chưa đối chiếu được hàng đợi điểm trên máy.' : 'Đang đọc hồ sơ trên máy…'}</Text>
    {local.isError && <Action title="Đọc lại hàng đợi" onPress={() => void refreshLocal()} />}
  </Card>;
  if (!detail.data || (detail.isError && (cachedOnly || pointFailureStatus(detail.error) != null))) return <Card style={styles.stack}>
    {!!notice && <PointHint text={notice} />}
    {recovery}
    <Text style={styles.body} accessibilityLiveRegion="polite">{detail.isError ? cachedOnly
      ? 'Chưa thể mở bản đã tải. Đối chiếu hàng đợi và tải lại gói điểm khi có mạng.' : message(detail.error) : 'Đang tải hồ sơ điểm…'}</Text>
    {detail.isError && <Action title="Tải lại hồ sơ điểm" onPress={() => void detail.refetch()} />}
  </Card>;
  const { point, entries, source } = detail.data;
  const { photos, selection, authority, expected, pending } = local.data;
  const pin = authority && matchingPointPin(authority, point, task);
  const canSign = !!pin && !!expected && !pending && commandPending.isSuccess && !commandPending.data;
  const { excluded } = selection;
  const assessment = entries.find(entry => entry.id === point.latestAssessmentId && entry.kind === 'ASSESSMENT' && entry.actorId === owner.actor);
  const needsRecheck = !!assessment && selection.recheckAssessmentId === assessment.id;
  const start = entries.findLast(entry => entry.kind === 'START' && entry.actorId === owner.actor &&
    entry.payload.dependencyId === assessment?.id);
  const finish = entries.findLast(entry => entry.kind === 'FINISH' && entry.actorId === owner.actor &&
    entry.payload.dependencyId === start?.originId);
  const previousAfter = entries.find(entry => entry.kind === 'SUBMISSION' && entry.id === point.latestSubmissionId &&
    entry.actorId === owner.actor)?.photos.filter(photo => photo.purpose === 'AFTER') ?? [];
  const retainedAfter = previousAfter.filter(photo => !excluded.includes(photo.captureOriginId));
  const priorAfterIds = new Set(entries.filter(entry => entry.kind === 'SUBMISSION' && entry.actorId === owner.actor)
    .flatMap(entry => entry.photos.filter(photo => photo.purpose === 'AFTER').map(photo => photo.captureOriginId)));
  const ignoredAfter = new Set([...excluded, ...priorAfterIds]);
  const open = !local.isFetching && !pending && commandPending.isSuccess && !commandPending.data && !detail.isFetching &&
    (signing ? canSign && ['NOT_STARTED', 'ONLINE_SERVER_OBSERVED', 'OFFLINE_UNCERTAIN'].includes(point.executionTimeBasis)
      : parentReady && detail.isSuccess && ['NOT_STARTED', 'ONLINE_SERVER_OBSERVED'].includes(point.executionTimeBasis));
  const preStart = ['RECORDED', 'ASSESSED'].includes(point.state);
  const policyFlow = scope.flowVersion === 3;
  const normalReferralNeedsSupplement = policyFlow && point.state === 'NORMAL_REFERRED' &&
    ['SUPPLEMENT_REQUIRED', 'REJECTED'].includes(point.normalReferral?.state ?? '');
  const canEditAssessment = (preStart && (!assessment || needsRecheck ||
    (policyFlow ? needsPolicyMeasurement(point, assessment) : assessment.reasonCodes.length > 0) ||
    fieldPointSourceEditable(point))) || normalReferralNeedsSupplement;
  // Policy MEASURE_ONLY still has an assessment/referral path. Only legacy measure-only
  // tasks use the source-only presentation and may skip assessment entirely.
  const sourceOnly = task.mode === 'MEASURE_ONLY' && !policyFlow;
  const measureOnlyPolicy = policyFlow && point.assignmentMode !== 'POLICY_CONDITIONAL_REPAIR';
  // These calculations run after the loading returns, so they must not call hooks.
  const policy = policyFlow ? pointPolicyForm(task, point, form, authority?.schemaVersion === 4 ? authority : undefined) : null;
  const policyRules = policy?.policyRules ?? [];
  const policyStopCodes = policy?.policyStopCodes ?? [];
  const pinnedGrants = authority?.schemaVersion === 3 ? authority.grants.filter(g => g.parentStartOriginId === task.firstStartOriginId && !g.reasonCode &&
    !!g.windowExpiresAt && !!g.originalWindowStartedAt && Date.parse(g.originalWindowStartedAt) <= now &&
    now >= Date.parse(authority.issuedAt) && now < Date.parse(g.windowExpiresAt)).map(g => g.grant) : [];
  const activeGrants = sourceOnly || policyFlow ? [] : (signing ? pinnedGrants : grantQuery.data)?.filter(value => currentFieldPointGrant(value, task, now)) ?? [];
  const usableGrant = activeGrants.find(value => value.id === form.grantId && value.version === form.grantVersion);
  const assessmentGrantId = (assessment?.payload.source as { grantId?: string } | undefined)?.grantId;
  const startGrant = activeGrants.find(value => value.id === assessmentGrantId);
  // R2 policy tasks are admitted by the server policy evaluation, so they do
  // not carry the legacy discovery grant used by older Fast Track tasks.
  // Keep the same state, lineage and recheck guards in the UI as the API.
  const policyStartReady = policyFlow && !!assessment && !needsRecheck && canRequestOnlineStart(point, assessment);
  const saveForm = () => writePointDraft(owner, draftId, formKind, { ...form });
  const togglePhoto = (id: string) => execute(() => writePointDraft(owner, selectionId, selectionKind, {
    ...selection,
    excluded: excluded.includes(id) ? excluded.filter(value => value !== id) : [...excluded, id],
  }));
  const fresh = async () => {
    const current = await readPointParent(owner, scope);
    if (current.data.firstStartOriginId !== task.firstStartOriginId) throw Error('field_point_lineage_invalid');
    const history = await readFieldPointHistory(owner, scope, pointId);
    if (history.point.version !== point.version || history.point.sourceVersion !== point.sourceVersion) throw Error('field_point_snapshot_changed');
    return history.point;
  };
  // A policy source submission is independent of its later assessment. Keep any measurement draft local.
  const validatedSource = () => policyFlow
    ? buildDiscoveryBody({ ...form, grantId: null, grantVersion: null, measurements: {}, stopConditions: {} })
    : buildDiscoveryBody(form, usableGrant);
  const preparedAssessment = () => {
    if (policy) return policy.prepare();
    if (!usableGrant || !usableGrant.measurements.every(rule => form.measurements[rule.code]?.state === 'KNOWN'))
      throw Error('discovery_measurement_invalid');
    if (!usableGrant.stopConditions.every(code => form.stopConditions[code] === false)) throw Error('field_point_stop_condition');
    return validatedSource();
  };
  const publish = () => execute(async () => {
    if (!source) throw Error('field_point_source_required');
    await saveForm();
    const base = validatedSource();
    const current = await fresh();
    if (!fieldPointSourceEditable(current)) throw Error('invalid_state_transition');
    const before = preStart ? await uploadFieldPointPhotos(owner, scope, pointId, ['BEFORE'], new Set(excluded)) : [];
    const selected = before.map(photo => ({ fileId: photo.fileId, checksumSha256: photo.checksumSha256, capturedAt: photo.capturedAt,
      longitude: photo.captureFacts?.longitude ?? null, latitude: photo.captureFacts?.latitude ?? null }));
    const excludedFiles = new Set(photos.filter(photo => excluded.includes(photo.id) && photo.verified).map(photo => photo.verified!.fileId));
    const evidence = fieldPointSourceEvidence(source, owner.actor, selected, excludedFiles);
    if (evidence.length === 0) throw Error('field_point_before_required');
    await sendFieldPointAction(owner, scope, current, 'source-submissions', () => ({ ...base, evidence }));
  });
  const assess = () => execute(async () => {
    await saveForm();
    const base = preparedAssessment();
    const current = await fresh();
    const evidence = await uploadFieldPointPhotos(owner, scope, pointId, ['BEFORE', 'MEASUREMENT'], new Set(excluded));
    pointEvidenceSet(evidence, ['BEFORE', 'MEASUREMENT']);
    await sendFieldPointAction(owner, scope, current, 'assessments', originId => policyFlow
      ? { ...base, originId, photos: evidence }
      : { source: { ...base, originId }, photos: evidence });
  });
  const referNormal = () => execute(async () => {
    const current = await fresh();
    const currentAssessment = current.latestAssessmentId;
    const subject = current.subjectVersion;
    if (signing || !canReferPoint(current) || currentAssessment !== assessment?.id) {
      throw Error('field_point_parent_locked');
    }
    if (!currentAssessment || !subject)
      throw Error('field_point_parent_locked');
    await sendNormalReferral(owner, scope, current, currentAssessment, subject);
  });
  const startRepair = () => execute(async () => {
    if (measureOnlyPolicy) throw Error('field_point_parent_locked');
    const current = await fresh();
    const currentPolicyFlow = scope.flowVersion === 3 && ['MEASURE_ONLY', 'POLICY_CONDITIONAL_REPAIR'].includes(current.assignmentMode ?? '');
    const latestGrant = currentPolicyFlow ? null : (await listFieldPointGrants(owner, scope)).find(value => value.id === startGrant?.id);
    const latestSelection = await readPointDraft<PointSelection>(owner, selectionId);
    if (!assessment || (!currentPolicyFlow && (!latestGrant || !currentFieldPointGrant(latestGrant, task, Date.now()))) ||
        (currentPolicyFlow ? !canRequestOnlineStart(current, assessment) : !fieldPointSourcePublished(current) || assessment.reasonCodes.length) ||
        latestSelection?.recheckAssessmentId === assessment.id) throw Error('field_point_window_closed');
    await sendFieldPointAction(owner, scope, current, 'starts', () => ({ dependencyId: assessment.id }));
  });
  const finishRepair = () => execute(async () => {
    const current = await fresh();
    const startOriginId = start?.originId;
    if (!fieldPointFinishAllowed(current, start) || !startOriginId)
      throw Error('field_point_window_closed');
    await sendFieldPointAction(owner, scope, current, 'finishes', () => ({ dependencyId: startOriginId }));
  });
  const submit = () => execute(async () => {
    const current = await fresh();
    if (!assessment || !start || !finish || !current.finishedAt) throw Error('field_point_lineage_invalid');
    const after = await uploadFieldPointPhotos(owner, scope, pointId, ['AFTER'], ignoredAfter);
    const evidence = pointEvidenceSet([...assessment.photos, ...retainedAfter, ...after], ['BEFORE', 'MEASUREMENT', 'AFTER']);
    await sendFieldPointAction(owner, scope, current, 'submissions', () => ({
      assessmentId: assessment.id, startOriginId: start.originId, finishOriginId: finish.originId, photos: evidence,
    }));
  });
  const incident = () => execute(async () => {
    const current = await fresh();
    if (!start || !current.startedAt || !activeStates.includes(current.state) || !reason.trim() || reason.trim().length > 1000)
      throw Error('field_point_lineage_invalid');
    await sendFieldPointAction(owner, scope, current, 'incidents', () => ({ startOriginId: start.originId, reason: reason.trim(), photos: [] }));
    setReason('');
  });
  const claimedStart = Date.parse((point as { claimedStartedAt?: string }).claimedStartedAt ?? '');
  const offlineWindowExpiresAt = authority?.schemaVersion === 4
    ? authority.windowExpiresAt
    : (pin && 'originalWindowExpiresAt' in pin ? pin.originalWindowExpiresAt : null);
  const canSignFinish = !!start && point.executionTimeBasis === 'OFFLINE_UNCERTAIN' &&
    local.data.signedStarts?.includes(start.originId) && now >= claimedStart && now < Date.parse(offlineWindowExpiresAt ?? '');
  const sign = (action: 'source' | 'assess' | 'start' | 'finish' | 'submit' | 'incident') => void run(async () => {
    if (!signing || !open || !expected || !pin || (sourceOnly && action !== 'source') || (measureOnlyPolicy && action !== 'assess' && action !== 'source')) throw Error('field_point_parent_locked');
    const originId = uuidv4(), intents: PointIntent[] = [];
    const selected = new Set(excluded);
    if (action === 'source' || action === 'assess' || action === 'start') {
      await saveForm();
      checkFieldPointSession(owner);
      if (action === 'source') {
        if (!fieldPointSourceEditable(point)) throw Error('field_point_parent_locked');
        intents.push({ pointId, action, body: { ...validatedSource(), originId, evidence: [] },
          captures: signedPointCaptures(photos, selected, ['BEFORE'], 1) });
      } else {
        if (!canEditAssessment || (!policyFlow && !fieldPointSourcePublished(point)) || (!policyFlow && !usableGrant) || point.executionTimeBasis !== 'NOT_STARTED')
          throw Error('field_point_parent_locked');
        const assessmentOrigin = uuidv4();
        const prepared = preparedAssessment();
        intents.push({ pointId, action: 'assess', body: policyFlow
          ? { originId: assessmentOrigin, ...prepared, photos: [] }
          : { originId: assessmentOrigin, source: { ...prepared, originId: assessmentOrigin, evidence: [] }, photos: [] },
          captures: signedPointCaptures(photos, selected, ['BEFORE', 'MEASUREMENT'], 3) },
        ...(action === 'start' ? [{ pointId, action: 'start' as const, body: { originId: uuidv4(), dependencyId: assessmentOrigin }, captures: [], occurredAt: new Date().toISOString() }] : []));
      }
    } else {
      if (!start || !point.startedAt) throw Error('field_point_lineage_invalid');
      if (action === 'finish') {
        const at = Date.now();
        if (!canSignFinish || !fieldPointFinishAllowed(point, start) || at < claimedStart || at >= Date.parse(offlineWindowExpiresAt ?? ''))
          throw Error('field_point_window_closed');
        intents.push({ pointId, action, body: { originId, dependencyId: start.originId }, captures: [], occurredAt: new Date(at).toISOString() });
      } else if (action === 'submit') {
        if (!finish || !assessment || !point.finishedAt || !['FINISHED', 'SUPPLEMENT_REQUIRED'].includes(point.state))
          throw Error('field_point_lineage_invalid');
        pointEvidenceSet(assessment.photos, ['BEFORE', 'MEASUREMENT']);
        intents.push({ pointId, action, body: { originId, assessmentId: assessment.id, startOriginId: start.originId,
          finishOriginId: finish.originId, photos: [] }, captures: signedPointCaptures(photos, ignoredAfter, ['AFTER'], 3) });
      } else {
        if (!activeStates.includes(point.state) || !reason.trim() || reason.trim().length > 1000) throw Error('field_point_lineage_invalid');
        intents.push({ pointId, action, body: { originId, startOriginId: start.originId, reason: reason.trim(), photos: [] }, captures: [] });
      }
    }
    try {
      await prepareSignedPointBatch(owner, expected, intents);
      checkFieldPointSession(owner);
      setNotice('Đã ký và lưu trên máy. Mở hàng đợi để đồng bộ khi có mạng.');
    } catch {
      checkFieldPointSession(owner);
      setNotice('Chưa xác nhận được bản ký. Kiểm tra hàng đợi, thiết bị và gói điểm trước khi thử lại.');
    }
  }, refreshLocal);
  const openCamera = (purpose: FieldPointPhotoPurpose) => {
    if (purpose === 'MEASUREMENT') {
      void run(async () => { preparedAssessment(); await saveForm(); setCamera(purpose); });
    } else setCamera(purpose);
  };
  const chooseGrant = (value?: DiscoveryGrant) => setForm(current => selectPointGrant(current, value));
  const decisionLabels: Record<string, string> = {
    REVIEWED: 'Quản lý đã xem xét', STOP_ORDER: 'Yêu cầu dừng thi công', RESULT_REJECTED: 'Kết quả bị từ chối',
    DISPOSITION: 'Đã có quyết định xử lý', CONFIRMED: 'Đã nghiệm thu', INCIDENT: 'Đã báo sự cố',
  };
  const sourceReasons = source?.history.at(-1)?.reasonCodes ?? source?.reasonCodes ?? [];
  const guidedStep = pointStep(point.state, fieldPointSourceEditable(point), policyFlow || fieldPointSourcePublished(point),
    sourceOnly, canEditAssessment);
  const { before, measurements, ready: assessmentReady } = selectedPointPhotos(photos, excluded);
  const beforeCount = before.length, measurementCount = measurements.length;
  const guidedStatus = guidedStep === 1 ? 'Đã mở hồ sơ điểm' : guidedStep === 2 ? 'Đã gửi ghi nhận' :
    guidedStep === 3 ? 'Đã đánh giá' : guidedStep === 4 ? 'Đang sửa' : 'Chờ gửi kết quả';
  const locationReference = point.subjectKind === 'DISCOVERED_SOURCE' ? undefined : task.locationReferences?.items?.[0];
  const locationLabel = pointMileage(form.chainage) ?? (locationReference
    ? `${locationReference.latitude.toFixed(5)}, ${locationReference.longitude.toFixed(5)}`
    : 'Vị trí theo hồ sơ máy chủ');
  const guided = guidedStep === 2 && !pending && !commandPending.data && commandPending.isSuccess &&
    pointCaptureAllowed(point, 'MEASUREMENT') && (open || busy || local.isFetching || detail.isFetching);
  const currentPage = guided ? page : 'profile';
  const overview = currentPage === 'overview';
  const profile = currentPage === 'profile';
  const goBack = () => { if (guided && !overview) setPage('overview'); else onClose(); };
  const activeMeasurementRules = policyFlow ? policyRules : (usableGrant?.measurements ?? []);
  const activeStopCodes = policyFlow ? policyStopCodes : (usableGrant?.stopConditions ?? []);
  const formReady = guided && (policyFlow ? policyRules.length > 0 : !!usableGrant) &&
    activeMeasurementRules.every(rule => form.measurements[rule.code]?.state === 'KNOWN') &&
    activeStopCodes.every(code => policyFlow ? typeof form.stopConditions[code] === 'boolean' : form.stopConditions[code] === false) &&
    (policyFlow ? !!form.segmentConfirmed : !hasDiscoveryFieldErrors(validateDiscoveryForm(form, usableGrant, now)));
  const firstRule = activeMeasurementRules[0];
  const measured = firstRule && form.measurements[firstRule.code]?.value;
  const edit = () => setPage('form');
  const captureMeasurement = () => { if (open && !busy && measurementCount < 5) openCamera('MEASUREMENT'); };
  const action: PointAction | undefined = !open || !guided ? undefined : !overview ? {
    title: currentPage === 'form' ? 'Lưu và quay lại' : 'Quay lại đo kiểm', icon: 'check',
    onPress: currentPage === 'form' ? () => void run(async () => { await saveForm(); checkFieldPointSession(owner); setPage('overview'); }) : goBack,
  } : beforeCount < 3 || beforeCount > 5 ? { title: 'Bổ sung ảnh trước sửa', icon: 'photo-library', onPress: () => setPage('BEFORE') }
    : !formReady ? { title: 'Nhập kích thước và an toàn', icon: 'straighten', onPress: edit }
    : !assessmentReady ? { title: 'Chụp thêm ảnh đo kiểm', icon: 'photo-camera', onPress: captureMeasurement }
    : { title: measureOnlyPolicy ? (signing ? 'Ký hồ sơ đo' : 'Gửi hồ sơ đo') : signing ? 'Ký đánh giá và bắt đầu sửa' : 'Kiểm tra điều kiện sửa nhanh', icon: 'fact-check', onPress: signing ? () => sign(measureOnlyPolicy ? 'assess' : 'start') : assess };
  const title = overview ? 'Đo kiểm' : profile ? 'Hồ sơ điểm' : currentPage === 'form' ? 'Kích thước và an toàn' :
    currentPage === 'BEFORE' ? 'Ảnh trước sửa' : 'Ảnh đo kiểm';
  const reviewPhotos = (items: typeof before) => items.length ? <View style={styles.slots}>
    {items.map(photo=><View key={photo.id} style={styles.slot}><CrewFieldPointPhotoPreview compact owner={owner} capture={photo}/></View>)}
  </View> : null;
  const recording = {title:'Ghi nhận hiện trường', detail:`${locationLabel} · ${beforeCount} ảnh trước sửa trên máy`, content:reviewPhotos(before)};
  return <PointScreen title={title} back={goBack} sync={() => { void refresh(); }} busy={busy} action={action} notice={notice}
    page={`${point.state}:${currentPage}`} sourceOnly={sourceOnly} mode={sourceOnly ? 'Đo kiểm' : task.mode === 'NORMAL' ? 'Theo kế hoạch' : 'Fast Track'}>
    {(overview || profile) && <PointOverview step={sourceOnly ? (fieldPointSourcePublished(point) ? 2 : 1) : guidedStep}
      key={pointId} reviews={sourceOnly ? [recording, {title:'Gửi ghi nhận', detail:'Đã gửi ghi nhận hiện trường.'}] : [
        recording,
        {title:'Đo kiểm', detail:activeMeasurementRules.map(rule=>{
          const sample = form.measurements?.[rule.code];
          return `${fieldMeasurementTitle(rule.code)} · ${sample?.value ? `${sample.value} ${rule.unit}` : 'Chưa có số đo trên máy'}`;
        }).join('\n') || `${measurementCount} ảnh đo kiểm trên máy`, content:reviewPhotos(measurements)},
        {title:'Đánh giá trước sửa', detail:assessment?.reasonCodes.map(discoveryReason).join('\n') || (assessment ? 'Đã ghi nhận đánh giá trước sửa.' : 'Chưa tải được chi tiết đánh giá.')},
        {title:'Thi công', detail:[locationLabel, point.startedAt && `Bắt đầu · ${formatVietnamDateTime(point.startedAt)}`, point.finishedAt && `Kết thúc · ${formatVietnamDateTime(point.finishedAt)}`].filter(Boolean).join('\n')},
        {title:'Gửi kết quả', detail:guidedStatus},
      ]} finished={sourceOnly && fieldPointSourcePublished(point)}
      status={sourceOnly ? (fieldPointSourcePublished(point) ? 'Đã gửi ghi nhận' : 'Ghi nhận hiện trạng') : guidedStatus}
      location={locationLabel} title={`${form.defectTypeCode ? defectTypeLabel(form.defectTypeCode) : 'Hiện trường'} · Điểm ${displayCode(pointId)}`}
      subtitle={`Nhiệm vụ ${displayCode(task.taskCode || task.id)}`}
      onPress={overview ? () => setPage('profile') : undefined} complete={sourceOnly ? fieldPointSourcePublished(point) : guidedStep > 1} />}
    {overview ? <>
      <View style={styles.summaryCard}>
        <PointRow icon="photo-library" title="Ảnh trước sửa" ready={beforeCount >= 3 && beforeCount <= 5}
          detail={`${beforeCount}/5 ảnh · ${beforeCount && before.every(photo => photo.coordinates) ? 'Đã có GPS' : 'Cần 3–5 ảnh có GPS'}`} onPress={() => setPage('BEFORE')} />
        <View style={styles.divider} />
        <PointRow icon="straighten" title="Kích thước và an toàn" ready={formReady} onPress={edit}
         detail={formReady ? `${measured ? `${measured} ${firstRule?.unit} · ` : ''}Đã kiểm tra` : policyFlow ? 'Cần nhập số đo và xác nhận vị trí' : usableGrant ? 'Cần hoàn tất thông tin' : 'Kiểm tra quyền sửa nhanh'} />
      </View>
      <View style={[styles.summaryCard, styles.measurementCard]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quản lý ảnh đo kiểm" onPress={() => setPage('MEASUREMENT')} style={styles.photoHeader}>
          <View style={styles.headerTextCol}><Text style={styles.sectionTitle}>Ảnh đo kiểm</Text><Text style={styles.helperText}>Cần 3–5 ảnh có GPS</Text></View>
          <Text style={styles.badge}>{measurementCount} / 5</Text><MaterialIcons name="chevron-right" size={20} color={colors.secondary} />
        </Pressable>
        <View style={styles.slots}>{Array.from({length: 5}, (_, index) => {
          const photo = measurements[index];
          return <View style={styles.slot} key={photo?.id ?? `empty-${index}`}>
            {photo ? <CrewFieldPointPhotoPreview compact owner={owner} capture={photo} /> : index === measurementCount ?
              <Pressable accessibilityRole="button" accessibilityLabel={formReady ? 'Chụp ảnh đo kiểm' : 'Hoàn tất thông tin đo kiểm'}
                disabled={busy || !open} onPress={formReady ? captureMeasurement : edit} style={[styles.square, styles.emptySlot]}>
                <MaterialIcons name="add-a-photo" size={21} color={colors.secondary} />
              </Pressable> : <View style={[styles.square, styles.emptySlot]}><Text style={styles.counter}>{index + 1}</Text></View>}
          </View>;
        })}</View>
        {measurementCount < 3 && <PointHint text={`Còn thiếu ${3 - measurementCount} ảnh đo kiểm để tiếp tục.`} />}
      </View>
      {assessment?.reasonCodes.map(code => <PointHint key={code} text={discoveryReason(code)} />)}
      {signing && <PointHint text="Đang dùng gói ngoại tuyến. Mở hồ sơ điểm để đổi chế độ." />}
    </> : <Card style={[styles.stack, styles.pointCard]}>
    {profile && <>
    <View style={styles.pointHeader}>
      <View style={styles.headerTextCol}>
        <Text style={styles.title}>Hồ sơ điểm</Text>
        <Text style={styles.body}>{fieldPointResultLabel(point, entries)}</Text>
      </View>
       <Text style={styles.stateLabel}>Điểm hiện trường</Text>
    </View>
    <View style={styles.statusPanel}>
      <Text style={styles.statusTitle}>Ghi nhận từ {displayCode(task.taskCode || task.id)}</Text>
      <Text style={styles.body}>{sourceStatus(point.sourceState)}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: showVersions }} style={styles.versionToggle}
        onPress={() => setShowVersions(value => !value)}>
        <Text style={styles.statusTitle}>{showVersions ? 'Ẩn phiên bản hồ sơ' : 'Xem phiên bản hồ sơ'}</Text>
      </Pressable>
      {showVersions && <>
        {source && <Text selectable style={styles.helperText}>Nguồn {source.id.slice(0, 8)} · {source.version}</Text>}
        <Text selectable style={styles.helperText}>Phiên bản điểm · {point.version}</Text>
      </>}
    </View>
    {point.executionTimeBasis === 'OFFLINE_UNCERTAIN' && <Text style={styles.body}>Thời gian thi công ngoại tuyến chưa được xác minh.</Text>}
    {entries.filter(entry => Object.prototype.hasOwnProperty.call(decisionLabels, entry.kind)).map(entry =>
      <View key={entry.id} style={styles.statusPanel}>
        <Text style={styles.statusTitle}>{decisionLabels[entry.kind]}</Text>
        {typeof entry.payload.reason === 'string' && <Text style={styles.body}>{entry.payload.reason}</Text>}
      </View>)}
    {point.sourceState === 'SUPPLEMENT_REQUIRED' && typeof source?.history.at(-1)?.payload.reason === 'string' &&
      <Text style={styles.body}>{source?.history.at(-1)?.payload.reason as string}</Text>}
    {point.state === 'SUPPLEMENT_REQUIRED' && typeof entries.findLast(entry => entry.kind === 'SUPPLEMENT_REQUIRED')?.payload.reason === 'string' &&
      <Text style={styles.body}>{entries.findLast(entry => entry.kind === 'SUPPLEMENT_REQUIRED')?.payload.reason as string}</Text>}
    {point.windowExpiresAt && <Text style={styles.body}>Hạn sửa nhanh {formatVietnamDateTime(point.windowExpiresAt)}</Text>}
    {policyFlow && point.evaluation && <View style={styles.statusPanel}>
      <Text style={styles.statusTitle}>Kết quả đánh giá từ máy chủ</Text>
      {!!point.evaluation.measurementReadiness && <Text style={styles.body}>Đo lường · {point.evaluation.measurementReadiness}</Text>}
      {!!point.evaluation.fastTrackDisposition && <Text style={styles.body}>Hướng xử lý · {point.evaluation.fastTrackDisposition}</Text>}
      {!!point.evaluation.executionAdmission && <Text style={styles.body}>Quyền bắt đầu · {point.evaluation.executionAdmission}</Text>}
      {point.evaluation.reasonCodes?.map(code => <Text key={code} style={styles.body}>{discoveryReason(code)}</Text>)}
    </View>}
    <Action title="Tải lại hồ sơ" busy={busy || detail.isFetching} onPress={() => void refresh()} />
    {recovery}
    {pending && <Text style={styles.body}>Điểm đang có lệnh đã ký. Đối chiếu trong hàng đợi trước khi tiếp tục.</Text>}
    {detail.isError && <Text style={styles.body}>Chưa tải lại được hồ sơ. Thông tin hiển thị từ lần đọc trước.</Text>}
    {!pending && point.executionTimeBasis === 'OFFLINE_UNCERTAIN' && !canSign &&
      <Text style={styles.body}>Cần tải gói điểm hiện tại để tiếp tục hồ sơ đã ký.</Text>}
    {(canSign || signing) && !pending && <View style={styles.statusPanel}>
      <Text style={styles.statusTitle}>{signing ? 'Lưu ngoại tuyến' : 'Đã tải gói điểm'}</Text>
      {signing && <Text style={styles.body}>{canSign
        ? 'Bản ký lưu trên máy. Cần đồng bộ và tải lại gói điểm trước thao tác tiếp theo. Máy chủ có thể từ chối nếu nhận lệnh bắt đầu sau thời hạn. Giờ sửa ngoại tuyến cần được xác nhận.'
        : 'Gói điểm không còn khớp hồ sơ. Hãy tải lại gói khi có mạng.'}</Text>}
      {signing && point.state === 'IN_PROGRESS' && !canSignFinish &&
        <Text style={styles.body}>Chỉ ký kết thúc trong thời hạn sửa và trên thiết bị đã ký bắt đầu.</Text>}
      {!cachedOnly && <Action title={signing ? 'Quay lại trực tuyến' : 'Dùng gói ngoại tuyến'} busy={busy}
        onPress={() => { setSigning(!signing); setNotice(''); }} />}
    </View>}
    </>}
    {(!guided || currentPage === 'form') && open && (fieldPointSourceEditable(point) || (policyFlow && canEditAssessment) || (canEditAssessment && fieldPointSourcePublished(point))) && <View style={styles.formSection}>
      <Text style={styles.sectionTitle}>Thông tin ghi nhận</Text>
      <InputField appearance="warm" label="Mô tả hiện trạng" multiline value={form.description}
        onChangeText={description => setForm(value => ({ ...value, description }))} />
      {!form.grantId && <View style={styles.stack}>
        <Text style={styles.fieldLabel}>Loại hư hỏng</Text>
        <View style={styles.choiceGrid}>{DEFECT_TYPE_OPTIONS.map(option => <Action key={option.code} title={option.label} busy={busy}
          style={styles.choiceButton}
          primary={form.defectTypeCode === option.code} onPress={() => setForm(value => ({ ...value, defectTypeCode: option.code }))} />)}
        </View>
      </View>}
      <Text style={styles.fieldLabel}>Mức độ</Text>
      <View style={styles.choiceGrid}>{severityLabels.map((label, index) => <Action key={label} title={label} busy={busy}
        style={styles.choiceButton} primary={form.severity === index + 1}
        onPress={() => setForm(value => ({ ...value, severity: index + 1 }))} />)}
      </View>
      <Text style={styles.body}>Quan sát lúc {formatVietnamDateTime(form.observedAt)}</Text>
      {!sourceOnly && !policyFlow && (preStart || !!form.grantId && !usableGrant) && <>
        <View style={styles.subSection}>
        <Text style={styles.sectionTitle}>Quyền sửa nhanh</Text>
        <Text style={styles.helperText}>Chỉ hiện lý trình và số đo khi máy chủ cấp quyền còn hiệu lực cho điểm này.</Text>
        {!signing && grantQuery.isError && <Action title="Tải lại quyền sửa nhanh" busy={busy} onPress={() => void grantQuery.refetch()} />}
        {(signing || grantQuery.isSuccess) && activeGrants.length === 0 && <Text style={styles.body}>Chưa có quyền sửa nhanh còn hiệu lực.</Text>}
        <View style={styles.choiceGrid}>
        <Action title="Chỉ gửi ghi nhận" style={styles.choiceButton} primary={!form.grantId} busy={busy} onPress={() => chooseGrant()} />
        {activeGrants.map(value => <Action key={value.id} style={styles.choiceButton} primary={form.grantId === value.id} busy={busy}
          title={`${defectTypeLabel(value.defectTypeCode)} · ${value.scope.fromMeters}–${value.scope.toMeters} m`}
          onPress={() => chooseGrant(value)} />)}
        </View>
        {usableGrant && <>
          <View style={styles.grantSummary}>
          <Text style={styles.body}>{usableGrant.repairPlan}</Text>
          <Text style={styles.body}>Lý trình được phép {usableGrant.scope.fromMeters}–{usableGrant.scope.toMeters} m</Text>
          </View>
          {scopeFields.map(([key, label]) => <InputField key={key} appearance="warm" label={label} keyboardType="decimal-pad"
            unit="m" value={form.scope[key]} onChangeText={text => setForm(value => ({ ...value, scope: { ...value.scope, [key]: text } }))} />)}
          <InputField appearance="warm" label="Lý trình quan sát" keyboardType="decimal-pad" unit="m" value={form.chainage}
            onChangeText={chainage => setForm(value => ({ ...value, chainage, segmentConfirmed: false }))} />
          <Action title={form.segmentConfirmed ? 'Đã đối chiếu mốc đoạn tuyến · Bỏ xác nhận' : 'Xác nhận đã đối chiếu mốc đoạn tuyến'}
            primary={form.segmentConfirmed} busy={busy} onPress={() => setForm(value => ({ ...value, segmentConfirmed: !value.segmentConfirmed }))} />
          {usableGrant.measurements.map(rule => {
            const measurement = form.measurements[rule.code] ?? emptyDiscoveryMeasurement;
            const update = (key: 'value' | 'instrument' | 'method', value: string) => setForm(current => ({
              ...current, measurements: { ...current.measurements, [rule.code]: {
                ...(current.measurements[rule.code] ?? emptyDiscoveryMeasurement), [key]: value, state: 'KNOWN',
                dimension: discoveryMeasurementDimension(rule.code) ?? '', unknownReason: '',
              } },
            }));
            return <View key={rule.code} style={styles.stack}>
              <InputField appearance="warm" label={fieldMeasurementTitle(rule.code)} unit={rule.unit} keyboardType="decimal-pad"
                value={measurement.value} onChangeText={value => update('value', value)} />
              <InputField appearance="warm" label="Dụng cụ đo" value={measurement.instrument} onChangeText={value => update('instrument', value)} />
              <InputField appearance="warm" label="Phương pháp đo" value={measurement.method} onChangeText={value => update('method', value)} />
            </View>;
          })}
          {usableGrant.stopConditions.map(code => {
            const update = (isPresent: boolean) => setForm(value => ({ ...value, stopConditions: { ...value.stopConditions, [code]: isPresent } }));
            return <View key={code} style={styles.stack}>
              <Text style={styles.body}>{stopConditionLabels[code] ?? 'Chưa có hướng dẫn xác nhận điều kiện này. Liên hệ người phụ trách.'}</Text>
              {stopConditionLabels[code] && <>
                <Action title="Không" primary={form.stopConditions[code] === false} busy={busy} onPress={() => update(false)} />
                <Action title="Có" primary={form.stopConditions[code] === true} busy={busy} onPress={() => update(true)} />
              </>}
            </View>;
          })}
        </>}
        </View>
      </>}
      {!sourceOnly && policyFlow && !fieldPointSourceEditable(point) && (preStart || normalReferralNeedsSupplement) && <View style={styles.subSection}>
        <Text style={styles.sectionTitle}>Đo theo chính sách máy chủ</Text>
        {scopeFields.map(([key, label]) => <InputField key={key} appearance="warm" label={label} keyboardType="decimal-pad"
          unit="m" value={form.scope[key]} onChangeText={text => setForm(value => ({ ...value, segmentConfirmed: false,
            scope: { ...value.scope, [key]: text } }))} />)}
        <InputField appearance="warm" label="Lý trình quan sát" keyboardType="decimal-pad" unit="m" value={form.chainage}
          onChangeText={chainage => setForm(value => ({ ...value, chainage, segmentConfirmed: false }))} />
        <Text style={styles.helperText}>Các loại số đo và điều kiện dừng chỉ lấy từ policy đã được máy chủ trả về. Chưa đủ policy thì không thể gửi đánh giá.</Text>
        {policyRules.length === 0 ? <Text style={styles.body}>Nhập phạm vi thực đo và chọn loại hư hỏng. Nếu vẫn thiếu quy tắc đo, tải lại dữ liệu điểm khi có mạng.</Text> : policyRules.map(rule => {
          const measurement = form.measurements[rule.code] ?? emptyDiscoveryMeasurement;
          const update = (key: 'value' | 'instrument' | 'method', value: string) => setForm(current => ({
            ...current, measurements: { ...current.measurements, [rule.code]: {
              ...(current.measurements[rule.code] ?? emptyDiscoveryMeasurement), [key]: value,
              state: key === 'value' ? 'KNOWN' : (current.measurements[rule.code]?.state ?? 'KNOWN'),
              dimension: discoveryMeasurementDimension(rule.code) ?? current.measurements[rule.code]?.dimension ?? '', unknownReason: '',
            } },
          }));
          return <View key={rule.code} style={styles.stack}>
            <InputField appearance="warm" label={fieldMeasurementTitle(rule.code)} unit={rule.unit} keyboardType="decimal-pad"
              value={measurement.value} onChangeText={value => update('value', value)} />
            <InputField appearance="warm" label="Dụng cụ đo" value={measurement.instrument} onChangeText={value => update('instrument', value)} />
            <InputField appearance="warm" label="Phương pháp đo" value={measurement.method} onChangeText={value => update('method', value)} />
          </View>;
        })}
        {activeStopCodes.map(code => <View key={code} style={styles.stack}>
          <Text style={styles.body}>{stopConditionLabels[code] ?? code}</Text>
          <View style={styles.choiceGrid}>
            <Action title="Không" primary={form.stopConditions[code] === false} busy={busy} onPress={() => setForm(value => ({ ...value, stopConditions: { ...value.stopConditions, [code]: false } }))} />
            <Action title="Có" primary={form.stopConditions[code] === true} busy={busy} onPress={() => setForm(value => ({ ...value, stopConditions: { ...value.stopConditions, [code]: true } }))} />
          </View>
        </View>)}
        <Action title={form.segmentConfirmed ? 'Đã xác nhận vị trí theo hồ sơ tuyến' : 'Xác nhận vị trí và mốc đoạn tuyến'}
          primary={form.segmentConfirmed} busy={busy} onPress={() => setForm(value => ({ ...value, segmentConfirmed: !value.segmentConfirmed }))} />
      </View>}
      {!guided && <Action title="Lưu nháp ghi nhận" busy={busy} onPress={() => void run(saveForm)} />}
    </View>}
    {(['BEFORE', 'MEASUREMENT', 'AFTER'] as const).map(purpose => {
      if (guided && currentPage !== purpose) return null;
      const signedAfter = signing && purpose === 'AFTER' && point.executionTimeBasis === 'OFFLINE_UNCERTAIN' &&
        ['FINISHED', 'SUPPLEMENT_REQUIRED'].includes(point.state);
      if (!open || (sourceOnly && purpose !== 'BEFORE') || (purpose === 'MEASUREMENT' && !policyFlow && !fieldPointSourcePublished(point)) ||
          (!signedAfter && !pointCaptureAllowed(point, purpose)) || purpose !== 'AFTER' && !canEditAssessment ||
          purpose === 'MEASUREMENT' && !policyFlow && !usableGrant && !guided ||
          purpose === 'AFTER' && (!finish || !point.finishedAt)) return null;
      const local = photos.filter(photo => photo.purpose === purpose && (purpose !== 'AFTER' || !priorAfterIds.has(photo.id)));
      const count = local.filter(photo => !excluded.includes(photo.id)).length + (!signing && purpose === 'AFTER' ? retainedAfter.length : 0);
      return <View key={purpose} style={styles.photoSection}>
        <View style={styles.photoHeader}><View style={styles.headerTextCol}><Text style={styles.sectionTitle}>{photoTitle[purpose]}</Text>
          <Text style={styles.helperText}>{purpose === 'AFTER' ? 'Cần 3–5 ảnh có GPS' : purpose === 'BEFORE' ? (sourceOnly ? 'Gửi ghi nhận cần ít nhất 1 ảnh' : 'Gửi ghi nhận cần ít nhất 1 ảnh · Fast Track cần 3–5') : 'Fast Track cần 3–5 ảnh đo kiểm'}</Text>
        </View><Text style={styles.counter}>{count}/5</Text></View>
        {!signing && purpose === 'AFTER' && previousAfter.map((photo, index) => <Action key={photo.captureOriginId}
          title={excluded.includes(photo.captureOriginId) ? `Dùng lại ảnh đã nộp ${index + 1}` : `Bỏ chọn ảnh đã nộp ${index + 1}`}
          busy={busy || (excluded.includes(photo.captureOriginId) && count >= 5)} onPress={() => togglePhoto(photo.captureOriginId)} />)}
        {local.map((photo, index) => <View key={photo.id} style={styles.photoItem}>
          <CrewFieldPointPhotoPreview owner={owner} capture={photo} />
          <Text style={styles.body}>{photoTitle[purpose]} {index + 1} · {
            photo.localState === 'LOCAL_SAVING' ? 'Đang hoàn tất lưu trên máy' :
              photo.localState === 'LOCAL_FAILED' ? 'Lưu ảnh chưa hoàn tất' :
                photo.verified ? 'Đã xác minh' : photo.upload ? 'Cần đối chiếu tải lên' : 'Đã lưu trên máy'}</Text>
          <Action title={excluded.includes(photo.id) ? `Dùng lại ảnh ${index + 1}` : `Bỏ chọn ảnh ${index + 1}`}
            busy={busy || (excluded.includes(photo.id) && count >= 5)} onPress={() => togglePhoto(photo.id)} />
        </View>)}
        <Action style={styles.photoAction} title={`Chụp ${photoTitle[purpose].toLowerCase()}`} busy={busy || count >= 5 || (purpose === 'MEASUREMENT' && !policyFlow && !usableGrant)} onPress={() => openCamera(purpose)} />
      </View>;
    })}
    {profile && <>
    {open && fieldPointSourceEditable(point) && <Action title={signing ? 'Ký ghi nhận' : 'Gửi ghi nhận'} busy={busy} primary onPress={signing ? () => sign('source') : publish} />}
    {preStart && assessment?.reasonCodes.map(code => <Text key={code} style={styles.body}>{discoveryReason(code)}</Text>)}
    {point.sourceState === 'SUPPLEMENT_REQUIRED' && sourceReasons.map(code => <Text key={code} style={styles.body}>{discoveryReason(code)}</Text>)}
    {open && !sourceOnly && !measureOnlyPolicy && point.state === 'ASSESSED' &&
      (policyFlow || fieldPointSourcePublished(point)) && assessment && !canEditAssessment && <>
      {!signing && (startGrant || policyStartReady) && <Action title="Bắt đầu sửa nhanh" primary busy={busy} onPress={startRepair} />}
      <Action title="Kiểm tra lại điều kiện" busy={busy} onPress={() => execute(() =>
        writePointDraft(owner, selectionId, selectionKind, { ...selection, recheckAssessmentId: assessment.id }))} />
    </>}
    {open && policyFlow && assessment && canReferPoint(point) && (signing
      ? <Text style={styles.body}>Cần kết nối mạng và mở hồ sơ trực tuyến để gửi đề nghị chuyển NORMAL.</Text>
      :
      <Action title="Gửi hồ sơ đo sang NORMAL" primary busy={busy}
        onPress={referNormal} />)}
    {open && !sourceOnly && !measureOnlyPolicy && fieldPointFinishAllowed(point, start) && (!signing || canSignFinish) &&
      <Action title={signing ? 'Ký kết thúc sửa' : 'Kết thúc sửa nhanh'} primary busy={busy} onPress={signing ? () => sign('finish') : finishRepair} />}
    {open && !sourceOnly && !measureOnlyPolicy && finish && ['FINISHED', 'SUPPLEMENT_REQUIRED'].includes(point.state) &&
      <Action title={signing ? 'Ký kết quả sửa' : point.state === 'FINISHED' ? 'Nộp kết quả' : 'Nộp kết quả bổ sung'} primary busy={busy} onPress={signing ? () => sign('submit') : submit} />}
    {open && !sourceOnly && !measureOnlyPolicy && start && activeStates.includes(point.state) && <>
      <InputField appearance="warm" label="Lý do báo sự cố" value={reason} onChangeText={setReason} multiline />
      <Action title={signing ? 'Ký báo sự cố' : 'Báo sự cố'} busy={busy || !reason.trim() || reason.trim().length > 1000} onPress={signing ? () => sign('incident') : incident} />
    </>}
    </>}
    </Card>}
    {camera && <Modal visible onRequestClose={() => setCamera(undefined)} animationType="none">
      <View style={styles.camera}>
        <Action title="Đóng máy ảnh" onPress={() => setCamera(undefined)} />
        <ViewFinder appearance="crew" taskKey={pointId} defectType={defectTypeLabel(form.defectTypeCode)}
          freshLocationOnCapture onCapture={(photo, metadata) => {
            const purpose = camera;
            setCamera(undefined);
            if (!metadata || !isCrewResourceId(pointId)) return;
            execute(async () => {
              await captureFieldPointPhoto(owner, scope, pointId, purpose, photo.uri, metadata,
                purpose === 'AFTER' ? ignoredAfter : new Set(excluded), !signing && purpose === 'AFTER' ? retainedAfter.length : 0);
            });
          }} />
      </View>
    </Modal>}
  </PointScreen>;
}

const styles = StyleSheet.create({
  hidden: { display: 'none' },
  pointHeading: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  reloadPoints: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  pointRows: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.surface },
  pointRow: { minHeight: 62, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  ordinal: { width: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.accentSubtle },
  ordinalText: { ...typography.labelLg, color: colors.primaryDark },
  pointName: { ...typography.labelLg, color: colors.neutral },
  sourceText: { ...typography.caption, color: colors.secondary },
  resultBadge: { maxWidth: '43%', backgroundColor: colors.surfaceAlt, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 5 },
  resultText: { ...typography.caption, color: colors.neutral },
  stack: { gap: spacing.sm },
  summaryCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18 },
  divider: { height: 1, marginHorizontal: spacing.md, backgroundColor: colors.border },
  measurementCard: { padding: spacing.md, gap: 12 },
  badge: { ...typography.labelSm, color: colors.accentText, backgroundColor: colors.accentSubtle, borderRadius: 16, paddingVertical: 5, paddingHorizontal: 10 },
  slots: { flexDirection: 'row', gap: 6 }, slot: { flex: 1, minWidth: 0 },
  square: { width: '100%', aspectRatio: 1, borderRadius: 10, backgroundColor: colors.surfaceAlt },
  emptySlot: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
  pointCard: { gap: spacing.md, paddingBottom: spacing.lg },
  pointHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  headerTextCol: { flex: 1, gap: spacing.xs },
  stateLabel: { ...typography.caption, color: colors.primary, fontWeight: '700', textAlign: 'right' },
  statusPanel: { gap: spacing.xs, padding: spacing.sm, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  versionToggle: { minHeight: 44, justifyContent: 'center' },
  statusTitle: { ...typography.labelLg, color: colors.secondary },
  formSection: { gap: spacing.md, paddingTop: spacing.xs },
  subSection: { gap: spacing.sm, padding: spacing.sm, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  sectionTitle: { ...typography.titleMd, color: colors.neutral },
  fieldLabel: { ...typography.labelLg, color: colors.secondary },
  helperText: { ...typography.caption, color: colors.secondary },
  choiceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  choiceButton: { flexGrow: 1, flexBasis: '46%', minWidth: 132 },
  grantSummary: { gap: spacing.xs, paddingVertical: spacing.xs },
  photoSection: { gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  photoHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  counter: { ...typography.caption, color: colors.secondary },
  photoItem: { gap: spacing.xs },
  photoPreview: { width: 112, height: 84, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  photoPlaceholder: { width: 112, height: 84, borderRadius: 8, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  photoViewer: { flex: 1, padding: spacing.md, gap: spacing.md, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.9)' },
  photoViewerImage: { flex: 1, width: '100%' },
  caption: { ...typography.caption, color: colors.secondary, textAlign: 'center' },
  photoAction: { marginTop: spacing.xs },
  title: { ...typography.titleMd, color: colors.neutral },
  body: { ...typography.bodyMd, color: colors.neutral },
  camera: { flex: 1, paddingTop: spacing.lg, backgroundColor: colors.background },
});
