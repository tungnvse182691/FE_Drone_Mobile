import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../Button';
import { Card } from '../Card';
import { InputField } from '../InputField';
import { ViewFinder } from '../ViewFinder';
import { CrewTaskMeasurement } from './CrewTaskMeasurement';
import { warmColors as colors, spacing, warmTypography as typography } from '../../design-tokens';
import { DEFECT_TYPE_OPTIONS, defectTypeLabel } from '../../constants/defect-types';
import { fieldMeasurementTitle, formatVietnamDateTime } from '../../utils/crew-field-presentation';
import { sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { isCrewResourceId, type FieldCommandAction, type FieldTaskViewFact } from '../../api/crewApi';
import { readAssignedCrewInspectionTask } from '../../api/crewInspectionTaskRead';
import { actOnFieldPointParent, pendingFieldParentRejection, pointParentPending } from '../../api/crewFieldPointParent';
import {
  buildDiscoveryBody, discoveryError, discoveryMeasurementDimension, discoveryParentOpen, discoveryReason,
  emptyDiscoveryMeasurement, newDiscoveryForm, type DiscoveryForm, type DiscoveryGrant,
} from '../../api/crewFieldDiscovery';
import {
  checkFieldPointSession, currentFieldPointGrant, fieldPointDraftId, fieldPointPending, fieldPointResultLabel,
  fieldPointFinishAllowed, fieldPointSourceEditable, fieldPointSourceEvidence, fieldPointSourcePublished, fieldPointWindowOpen, listFieldPointGrants,
  listFieldPoints, pointEvidenceSet, pointFailureStatus, readFieldPointHistory, readFieldPointSource,
  readPointDraft, recordFieldPoint, recoverFieldPointCommand, sendFieldPointAction, writePointDraft,
  type FieldPointPhoto, type FieldPointPhotoPurpose, type FieldPointScope,
} from '../../api/crewFieldPointOnline';
import {
  captureFieldPointPhoto, pointCaptureAllowed, readFieldPointCaptures, uploadFieldPointPhotos, type PointCapture,
} from '../../api/crewFieldPointPhotos';
import { readCrewPhotoBytes } from '../../api/crewMediaVault';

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

function message(error: unknown) {
  const status = pointFailureStatus(error);
  if (status === 403) return 'Máy chủ chưa cho phép thao tác này. Kiểm tra lại phân công và trạng thái điểm.';
  if (status === 412) return 'Hồ sơ đã thay đổi. Tải lại trước khi gửi.';
  if (status === 409) return 'Máy chủ chưa chấp nhận thao tác ở trạng thái hiện tại. Tải lại để đối chiếu.';
  const code = error instanceof Error ? error.message : '';
  if (code === 'field_point_pending') return 'Chưa rõ kết quả lần gửi trước. Hãy kiểm tra lại trước khi tiếp tục.';
  if (code === 'field_point_evidence_incomplete') return 'Cần từ 3 đến 5 ảnh khác nhau cho mỗi bộ ảnh sửa nhanh.';
  if (code === 'field_point_before_required') return 'Chụp ít nhất một ảnh hiện trạng để gửi ghi nhận.';
  if (code === 'field_point_stop_condition') return 'Cần xác nhận đủ điều kiện an toàn trước khi sửa nhanh.';
  if (code === 'field_point_capture_invalid') return 'Không lưu được ảnh chụp. Kiểm tra định dạng, dung lượng và giờ thiết bị.';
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

interface ParentProps {
  repairBinding?: string;
  children?: React.ReactNode;
  owner: QueueIdentity; scope: FieldPointScope; task: FieldTaskViewFact; refreshParent: () => Promise<unknown>;
}

export function CrewFieldParentRejectionRecovery({ owner, projectId, taskId }:
  { owner: QueueIdentity; projectId: string; taskId: string }) {
  const { run, busy, notice, setNotice } = useFieldAction(owner);
  const pending = useQuery({
    queryKey: ['crew-field-parent-reject-recovery', owner.partition, owner.scope, projectId, taskId],
    queryFn: () => pendingFieldParentRejection(owner, { projectId, taskId }), retry: false, gcTime: 0,
  });
  const recover = () => void run(async () => {
    if (!pending.data) return;
    await actOnFieldPointParent(owner, pending.data);
    setNotice('Đã từ chối phân công.');
  }, pending.refetch);
  if (!pending.data && !pending.isError && !notice) return null;
  return <Card style={styles.stack}>
    {!!notice && <Text style={styles.body} accessibilityLiveRegion="polite">{notice}</Text>}
    {pending.data ? <Action title="Kiểm tra kết quả từ chối" busy={busy} onPress={recover} /> : null}
    {pending.isError && <Action title="Thử đọc lại lần gửi" busy={busy} onPress={() => void pending.refetch()} />}
  </Card>;
}

export function CrewFieldPointWorkflow({ owner, scope, task, refreshParent, repairBinding, children }: ParentProps) {
  const { run, busy, notice, setNotice } = useFieldAction(owner);
  const [reason, setReason] = useState('');
  const [declining, setDeclining] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [selected, setSelected] = useState<string>();
  const open = discoveryParentOpen(task.status) && isCrewResourceId(task.firstStartOriginId);
  const measurement = !repairBinding && (task.purpose === 'PostRepair' || task.sourceKind === 'FIELD_OBSERVATION');
  const readable = !repairBinding && !measurement && (open || ['Submitted', 'Completed'].includes(task.status ?? ''));
  const key = [owner.partition, owner.scope, scope.projectId, scope.taskId, scope.assignmentId];
  const parentPending = useQuery({
    queryKey: ['crew-field-parent-pending', ...key], queryFn: () => pointParentPending(owner, scope), retry: false, gcTime: 0,
  });
  const points = useQuery({
    queryKey: ['crew-field-points', ...key], enabled: readable && !rejected,
    queryFn: () => listFieldPoints(owner, scope), retry: false, gcTime: 0,
  });
  const recordPending = useQuery({
    queryKey: ['crew-field-record-pending', ...key], enabled: readable && !rejected,
    queryFn: () => fieldPointPending(owner, scope, 'record'), retry: false, gcTime: 0,
  });
  const parentAction = (action?: FieldCommandAction, replay = false) => void run(async () => {
    const result = await actOnFieldPointParent(owner, scope, action && {
      action, reason: action === 'accept' ? 'Nhận nhiệm vụ' : reason,
    }, replay, repairBinding);
    if (result === 'reject') {
      setRejected(true);
      setNotice('Đã từ chối phân công.');
    } else await refreshParent();
  }, parentPending.refetch);
  const addPoint = (recover = false, replay = false) => void run(async () => {
    const result = recover ? await recoverFieldPointCommand(owner, scope, 'record', replay) : await (async () => {
      const fresh = await readAssignedCrewInspectionTask(owner, scope.projectId, scope.taskId);
      if (fresh.assignmentId !== scope.assignmentId || !discoveryParentOpen(fresh.data.status) ||
          !isCrewResourceId(fresh.data.firstStartOriginId)) throw Error('field_point_lineage_invalid');
      return recordFieldPoint(owner, scope, fresh.etag);
    })();
    checkFieldPointSession(owner);
    setSelected(result.pointId);
  }, () => Promise.all([points.refetch(), recordPending.refetch()]));
  return <View style={styles.stack}>
    {!!notice && <Text style={styles.body} accessibilityLiveRegion="polite">{notice}</Text>}
    {parentPending.isError && <Action title="Thử đọc lại lần gửi" busy={busy} onPress={() => void parentPending.refetch()} />}
    {!rejected && parentPending.data ? <Card style={styles.stack}>
      <Text style={styles.body}>Cần đối chiếu phản hồi phân công.</Text>
      <Action title="Kiểm tra kết quả" busy={busy} onPress={() => parentAction()} />
      <Action title="Kiểm tra và thử gửi lại" busy={busy} onPress={() => parentAction(undefined, true)} />
    </Card> : null}
    {!rejected && parentPending.isSuccess && !parentPending.data && task.status === 'NewAssigned' && <Card style={styles.stack}>
      <Action title="Nhận nhiệm vụ" primary busy={busy} onPress={() => parentAction('accept')} />
      {declining ? <>
        <InputField appearance="warm" label="Lý do từ chối" value={reason} onChangeText={setReason} multiline />
        <Action title="Xác nhận từ chối" busy={busy || !reason.trim() || reason.trim().length > 1000}
          onPress={() => parentAction('reject')} />
      </> : <Action title="Từ chối nhiệm vụ" busy={busy} onPress={() => setDeclining(true)} />}
    </Card>}
    {!rejected && parentPending.isSuccess && !parentPending.data && task.status === 'Accepted' &&
      <Action title="Bắt đầu nhiệm vụ" primary busy={busy} onPress={() => parentAction('start')} />}
    {repairBinding && !rejected && parentPending.isSuccess && !parentPending.data && children}
    {measurement && !rejected && parentPending.isSuccess && !parentPending.data &&
      (open || ['Submitted', 'Completed'].includes(task.status ?? '')) && isCrewResourceId(task.firstStartOriginId) &&
      <CrewTaskMeasurement key={JSON.stringify([...key, task.firstStartOriginId])} {...{ owner, task, refreshParent }} />}
    {readable && !rejected && <Card style={styles.stack}>
      <Text style={styles.title}>Điểm hiện trường</Text>
      {!!task.instructions && <Text style={styles.body}>{task.instructions}</Text>}
      {points.isPending && <Text style={styles.body} accessibilityLiveRegion="polite">Đang tải các điểm…</Text>}
      {points.isError && <Text style={styles.body} accessibilityLiveRegion="polite">{message(points.error)}</Text>}
      <Action title="Tải lại các điểm" busy={busy || points.isFetching} onPress={() => void points.refetch()} />
      {(points.data ?? []).map((item, index) => <Action key={item.id} busy={busy}
        title={`Điểm ${index + 1} · ${fieldPointResultLabel({ ...item, latestSubmissionId: null }, [])}`}
        onPress={() => setSelected(item.id)} />)}
      {points.isSuccess && points.data.length === 0 && <Text style={styles.body}>Chưa ghi nhận điểm nào.</Text>}
      {open && parentPending.isSuccess && !parentPending.data && points.isSuccess && recordPending.isSuccess && !recordPending.data &&
        <Action title="Ghi nhận điểm mới" primary busy={busy || points.isFetching} onPress={() => addPoint()} />}
      {recordPending.isError && <Action title="Thử đọc lại lần ghi" busy={busy} onPress={() => void recordPending.refetch()} />}
      {recordPending.data ? <>
        <Action title="Kiểm tra điểm vừa ghi" busy={busy} onPress={() => addPoint(true)} />
        <Action title="Kiểm tra và thử ghi lại" busy={busy} onPress={() => addPoint(true, true)} />
      </> : null}
    </Card>}
    {readable && !rejected && selected ? <PointWorkspace key={selected} {...{ owner, scope, task }} pointId={selected}
      parentReady={open && parentPending.isSuccess && !parentPending.data}
      onUpdated={points.refetch} /> : null}
  </View>;
}

function CrewFieldPointPhotoPreview({ owner, capture }: { owner: QueueIdentity; capture: PointCapture }) {
  const [uri, setUri] = useState(capture.uri || '');
  const [loading, setLoading] = useState(!capture.uri);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    let active = true;
    let cacheFile: File | undefined;
    if (capture.uri) {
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
  }, [capture, owner]);
  if (uri) return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Mở ảnh hiện trường" onPress={() => setExpanded(true)}>
      <Image source={{ uri }} accessibilityLabel="Ảnh hiện trường" resizeMode="cover" style={styles.photoPreview} />
    </Pressable>
    <Modal visible={expanded} transparent animationType="fade" onRequestClose={() => setExpanded(false)}>
      <View style={styles.photoViewer}>
        <Image source={{ uri }} accessibilityLabel="Ảnh hiện trường phóng to" resizeMode="contain" style={styles.photoViewerImage} />
        <Action title="Đóng ảnh" onPress={() => setExpanded(false)} />
      </View>
    </Modal>
  </>;
  if (loading) return <View style={styles.photoPlaceholder}><ActivityIndicator color={colors.primary} /><Text style={styles.caption}>Đang mở ảnh…</Text></View>;
  return <View style={styles.photoPlaceholder}><Text style={styles.caption}>Chưa mở được ảnh trên máy</Text></View>;
}

function PointWorkspace({ owner, scope, task, pointId, parentReady, onUpdated }: Omit<ParentProps, 'refreshParent'> & {
  pointId: string; parentReady: boolean; onUpdated: () => Promise<unknown>;
}) {
  const { run, busy, notice } = useFieldAction(owner);
  const [camera, setCamera] = useState<FieldPointPhotoPurpose>();
  const [reason, setReason] = useState('');
  const draftId = fieldPointDraftId(owner, scope, formKind, pointId);
  const selectionId = fieldPointDraftId(owner, scope, selectionKind, pointId);
  const [form, setForm] = useState(newDiscoveryForm);
  const [now, setNow] = useState(Date.now);
  const grantQuery = useQuery({
    queryKey: ['crew-field-point-grants', owner.scope, owner.environment, scope.projectId, scope.taskId, scope.assignmentId],
    queryFn: () => listFieldPointGrants(owner, scope), enabled: discoveryParentOpen(task.status), retry: false, gcTime: 0,
  });
  const commandPending = useQuery({
    queryKey: ['crew-field-point-pending', draftId], retry: false, gcTime: 0,
    queryFn: () => fieldPointPending(owner, scope, pointId),
  });
  const detail = useQuery({
    queryKey: ['crew-field-point', draftId], retry: false, gcTime: 0,
    queryFn: async () => {
      const [history, source, photos, saved, selection] = await Promise.all([
        readFieldPointHistory(owner, scope, pointId), readFieldPointSource(owner, scope, pointId),
        readFieldPointCaptures(owner, scope, pointId), readPointDraft<DiscoveryForm>(owner, draftId),
        readPointDraft<PointSelection>(owner, selectionId),
      ]);
      if (history.point.sourceVersion !== source.version) throw Error('field_point_snapshot_changed');
      return { ...history, source, photos, saved, selection: selection ?? { excluded: [] } };
    },
  });
  const formLoaded = useRef(false);
  useEffect(() => {
    if (!detail.data || formLoaded.current) return;
    if (detail.data.saved) setForm(detail.data.saved);
    else {
      const prior = detail.data.source.history.findLast(entry => entry.kind === 'SUBMISSION' && entry.actorId === owner.actor)?.payload;
      if (prior && typeof prior.description === 'string' && typeof prior.defectTypeCode === 'string' &&
          typeof prior.severity === 'number' && typeof prior.observedAt === 'string') {
        setForm(value => ({ ...value, description: prior.description as string, defectTypeCode: prior.defectTypeCode as string,
          severity: prior.severity as number, observedAt: prior.observedAt as string }));
      }
    }
    formLoaded.current = true;
  }, [detail.data, owner.actor]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const refresh = async () => { await Promise.all([detail.refetch(), commandPending.refetch(), onUpdated()]); };
  const execute = (action: () => Promise<void>) => void run(action, refresh);
  const recovery = <>
    {!!notice && <Text style={styles.body} accessibilityLiveRegion="polite">{notice}</Text>}
    {commandPending.isError && <Action title="Thử đọc lại lần gửi" busy={busy} onPress={() => void commandPending.refetch()} />}
    {commandPending.data ? <>
      <Action title="Kiểm tra kết quả lần gửi" busy={busy} onPress={() => execute(async () => { await recoverFieldPointCommand(owner, scope, pointId); })} />
      <Action title="Kiểm tra và thử gửi lại" busy={busy} onPress={() => execute(async () => { await recoverFieldPointCommand(owner, scope, pointId, true); })} />
    </> : null}
  </>;
  if (!detail.data || detail.isError) return <Card style={styles.stack}>
    {recovery}
    <Text style={styles.body} accessibilityLiveRegion="polite">{detail.isError ? message(detail.error) : 'Đang tải hồ sơ điểm…'}</Text>
    {detail.isError && <Action title="Tải lại hồ sơ điểm" onPress={() => void detail.refetch()} />}
  </Card>;
  const { point, entries, source, photos, selection } = detail.data;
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
  const open = parentReady && commandPending.isSuccess && !commandPending.data && !detail.isFetching &&
    ['NOT_STARTED', 'ONLINE_SERVER_OBSERVED'].includes(point.executionTimeBasis);
  const preStart = ['RECORDED', 'ASSESSED'].includes(point.state);
  const canEditAssessment = preStart && (!assessment || needsRecheck || assessment.reasonCodes.length > 0 ||
    fieldPointSourceEditable(point));
  const grant = grantQuery.data?.find(value => value.id === form.grantId);
  const activeGrants = grantQuery.data?.filter(value => currentFieldPointGrant(value, task, now)) ?? [];
  const usableGrant = activeGrants.find(value => value.id === grant?.id && value.version === form.grantVersion);
  const assessmentGrantId = (assessment?.payload.source as { grantId?: string } | undefined)?.grantId;
  const startGrant = activeGrants.find(value => value.id === assessmentGrantId);
  const saveForm = () => writePointDraft(owner, draftId, formKind, { ...form });
  const togglePhoto = (id: string) => execute(() => writePointDraft(owner, selectionId, selectionKind, {
    ...selection,
    excluded: excluded.includes(id) ? excluded.filter(value => value !== id) : [...excluded, id],
  }));
  const fresh = async () => {
    const current = await readAssignedCrewInspectionTask(owner, scope.projectId, scope.taskId);
    if (current.assignmentId !== scope.assignmentId || !discoveryParentOpen(current.data.status) ||
        !isCrewResourceId(current.data.firstStartOriginId)) throw Error('field_point_lineage_invalid');
    const history = await readFieldPointHistory(owner, scope, pointId);
    if (history.point.version !== point.version || history.point.sourceVersion !== point.sourceVersion) throw Error('field_point_snapshot_changed');
    return history.point;
  };
  const validatedSource = () => buildDiscoveryBody(form, usableGrant);
  const preparedAssessment = () => {
    if (!usableGrant || !usableGrant.measurements.every(rule => form.measurements[rule.code]?.state === 'KNOWN'))
      throw Error('discovery_measurement_invalid');
    if (!usableGrant.stopConditions.every(code => form.stopConditions[code] === false)) throw Error('field_point_stop_condition');
    return validatedSource();
  };
  const publish = () => execute(async () => {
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
    await sendFieldPointAction(owner, scope, current, 'assessments', originId => ({
      source: { ...base, originId }, photos: evidence,
    }));
  });
  const startRepair = () => execute(async () => {
    const current = await fresh();
    const latestGrant = (await listFieldPointGrants(owner, scope)).find(value => value.id === startGrant?.id);
    const latestSelection = await readPointDraft<PointSelection>(owner, selectionId);
    if (!assessment || !latestGrant || !currentFieldPointGrant(latestGrant, task, Date.now()) ||
        !fieldPointSourcePublished(current) || assessment.reasonCodes.length ||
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
  const openCamera = (purpose: FieldPointPhotoPurpose) => {
    if (purpose === 'MEASUREMENT') {
      void run(async () => { preparedAssessment(); await saveForm(); setCamera(purpose); });
    } else setCamera(purpose);
  };
  const chooseGrant = (value?: DiscoveryGrant) => setForm(current => ({ ...current, grantId: value?.id ?? null,
    grantVersion: value?.version ?? null, segmentConfirmed: false, defectTypeCode: value?.defectTypeCode ?? current.defectTypeCode,
    scope: { fromMeters: '', toMeters: '', offsetFromMeters: '', offsetToMeters: '' },
    chainage: '', measurements: {}, stopConditions: {} }));
  const sourceReasons = source.history.at(-1)?.reasonCodes ?? source.reasonCodes;
  return <Card style={[styles.stack, styles.pointCard]}>
    <View style={styles.pointHeader}>
      <View style={styles.headerTextCol}>
        <Text style={styles.title}>Hồ sơ điểm</Text>
        <Text style={styles.body}>{fieldPointResultLabel(point, entries)}</Text>
      </View>
      <Text style={styles.stateLabel}>{point.state === 'RECORDED' ? 'Mới ghi nhận' : point.state === 'ASSESSED' ? 'Đã đánh giá' : 'Đang xử lý'}</Text>
    </View>
    <View style={styles.statusPanel}>
      <Text style={styles.statusTitle}>Bước hiện tại</Text>
      <Text style={styles.body}>{({
      DRAFT: 'Ghi nhận chưa gửi', PENDING_PM: 'Ghi nhận đang chờ xem xét', KEEP_NEW: 'Đã ghi nhận hư hỏng mới',
      LINK_EXISTING: 'Đã liên kết hư hỏng', REJECT: 'Ghi nhận bị từ chối', SUPPLEMENT_REQUIRED: 'Cần bổ sung ghi nhận',
    } as Record<string, string>)[point.sourceState] ?? 'Chưa xác định trạng thái ghi nhận'}</Text>
    </View>
    {point.sourceState === 'SUPPLEMENT_REQUIRED' && typeof source.history.at(-1)?.payload.reason === 'string' &&
      <Text style={styles.body}>{source.history.at(-1)?.payload.reason as string}</Text>}
    {point.state === 'SUPPLEMENT_REQUIRED' && typeof entries.findLast(entry => entry.kind === 'SUPPLEMENT_REQUIRED')?.payload.reason === 'string' &&
      <Text style={styles.body}>{entries.findLast(entry => entry.kind === 'SUPPLEMENT_REQUIRED')?.payload.reason as string}</Text>}
    {point.windowExpiresAt && <Text style={styles.body}>Hạn sửa nhanh {formatVietnamDateTime(point.windowExpiresAt)}</Text>}
    <Action title="Tải lại hồ sơ" busy={busy || detail.isFetching} onPress={() => void refresh()} />
    {recovery}
    {open && (fieldPointSourceEditable(point) || (canEditAssessment && fieldPointSourcePublished(point))) && <View style={styles.formSection}>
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
      {(preStart || !!form.grantId && !usableGrant) && <>
        <View style={styles.subSection}>
        <Text style={styles.sectionTitle}>Quyền sửa nhanh</Text>
        <Text style={styles.helperText}>Chỉ hiện lý trình và số đo khi máy chủ cấp quyền còn hiệu lực cho điểm này.</Text>
        {grantQuery.isError && <Action title="Tải lại quyền sửa nhanh" busy={busy} onPress={() => void grantQuery.refetch()} />}
        {grantQuery.isSuccess && activeGrants.length === 0 && <Text style={styles.body}>Chưa có quyền sửa nhanh còn hiệu lực.</Text>}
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
      <Action title="Lưu nháp ghi nhận" busy={busy} onPress={() => void run(saveForm)} />
    </View>}
    {(['BEFORE', 'MEASUREMENT', 'AFTER'] as const).map(purpose => {
      if (!open || !pointCaptureAllowed(point, purpose) || purpose !== 'AFTER' && !canEditAssessment ||
          purpose === 'MEASUREMENT' && !usableGrant ||
          purpose === 'AFTER' && (!finish || !point.finishedAt)) return null;
      const local = photos.filter(photo => photo.purpose === purpose && (purpose !== 'AFTER' || !priorAfterIds.has(photo.id)));
      const count = local.filter(photo => !excluded.includes(photo.id)).length + (purpose === 'AFTER' ? retainedAfter.length : 0);
      return <View key={purpose} style={styles.photoSection}>
        <View style={styles.photoHeader}><Text style={styles.sectionTitle}>{photoTitle[purpose]}</Text><Text style={styles.counter}>{count}/5</Text></View>
        {purpose === 'AFTER' && previousAfter.map((photo, index) => <Action key={photo.captureOriginId}
          title={excluded.includes(photo.captureOriginId) ? `Dùng lại ảnh đã nộp ${index + 1}` : `Bỏ chọn ảnh đã nộp ${index + 1}`}
          busy={busy || (excluded.includes(photo.captureOriginId) && count >= 5)} onPress={() => togglePhoto(photo.captureOriginId)} />)}
        {local.map((photo, index) => <View key={photo.id} style={styles.photoItem}>
          <CrewFieldPointPhotoPreview owner={owner} capture={photo} />
          <Text style={styles.body}>{photoTitle[purpose]} {index + 1} · {
            photo.verified ? 'Đã xác minh' : photo.upload ? 'Cần đối chiếu tải lên' : 'Đã lưu trên máy'}</Text>
          <Action title={excluded.includes(photo.id) ? `Dùng lại ảnh ${index + 1}` : `Bỏ chọn ảnh ${index + 1}`}
            busy={busy || (excluded.includes(photo.id) && count >= 5)} onPress={() => togglePhoto(photo.id)} />
        </View>)}
        <Action style={styles.photoAction} title={`Chụp ${photoTitle[purpose].toLowerCase()}`} busy={busy || count >= 5} onPress={() => openCamera(purpose)} />
      </View>;
    })}
    {open && fieldPointSourceEditable(point) && <Action title="Gửi ghi nhận" busy={busy} primary onPress={publish} />}
    {open && canEditAssessment && fieldPointSourcePublished(point) && usableGrant &&
      <Action title="Kiểm tra điều kiện sửa nhanh" busy={busy} primary onPress={assess} />}
    {preStart && assessment?.reasonCodes.map(code => <Text key={code} style={styles.body}>{discoveryReason(code)}</Text>)}
    {point.sourceState === 'SUPPLEMENT_REQUIRED' && sourceReasons.map(code => <Text key={code} style={styles.body}>{discoveryReason(code)}</Text>)}
    {open && point.state === 'ASSESSED' && fieldPointSourcePublished(point) && assessment && !canEditAssessment && <>
      {startGrant && <Action title="Bắt đầu sửa nhanh" primary busy={busy} onPress={startRepair} />}
      <Action title="Kiểm tra lại điều kiện" busy={busy} onPress={() => execute(() =>
        writePointDraft(owner, selectionId, selectionKind, { ...selection, recheckAssessmentId: assessment.id }))} />
    </>}
    {open && fieldPointFinishAllowed(point, start) &&
      <Action title="Kết thúc sửa nhanh" primary busy={busy} onPress={finishRepair} />}
    {open && finish && ['FINISHED', 'SUPPLEMENT_REQUIRED'].includes(point.state) &&
      <Action title={point.state === 'FINISHED' ? 'Nộp kết quả' : 'Nộp kết quả bổ sung'} primary busy={busy} onPress={submit} />}
    {open && start && activeStates.includes(point.state) && <>
      <InputField appearance="warm" label="Lý do báo sự cố" value={reason} onChangeText={setReason} multiline />
      <Action title="Báo sự cố" busy={busy || !reason.trim() || reason.trim().length > 1000} onPress={incident} />
    </>}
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
                purpose === 'AFTER' ? ignoredAfter : new Set(excluded), purpose === 'AFTER' ? retainedAfter.length : 0);
            });
          }} />
      </View>
    </Modal>}
  </Card>;
}

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  pointCard: { gap: spacing.md, paddingBottom: spacing.lg },
  pointHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  headerTextCol: { flex: 1, gap: spacing.xs },
  stateLabel: { ...typography.caption, color: colors.primary, fontWeight: '700', textAlign: 'right' },
  statusPanel: { gap: spacing.xs, padding: spacing.sm, borderRadius: 8, backgroundColor: colors.surfaceAlt },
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
