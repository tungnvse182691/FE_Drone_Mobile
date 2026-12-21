import { fieldTaskStatusLabel } from '../../src/utils/crew-field-presentation';
import { PointOverview } from '../../src/components/crew/PointScreen';
import { normalExecutionFinished } from '../../src/api/crewNormalOfflineReadback';
import { crewTaskDisplayCode } from '../../src/utils/display-code';
import { DisplayCodeText } from '../../src/components/DisplayCodeText';
import { readCurrentSignedFastTrackStart, readCurrentSignedRepairClaim, readCurrentSignedRepairAssessment } from '../../src/api/crewSignedRepairClaim';
import { fastTrackTimeReadback, fastTrackReason, measurementNames, type DraftIssue } from '../../src/api/crewFastTrackFeedback';
import { measurementSubmitFeedback } from '../../src/utils/crew-draft-feedback';
import { CREW_FIELD_REVIEW } from '../../src/constants/routes';
import { useRepairBootstrap, type CrewRepairPresentationSource } from '../../src/hooks/useRepairBootstrap';
import type { CrewOpenPanel, CrewTaskOpenTrace } from '../../src/utils/crewTaskOpenTrace';
import { readRepairHistoryOverview } from '../../src/api/crewRepairHistory';
import { CrewRepairFacts } from '../../src/components/crew/CrewRepairFacts';
import { currentRepairIdentity, sameRepairIdentity, repairAssessmentMatchesDraft, type RepairJournalRecord } from '../../src/api/crewRepairDraft';
import { prepareRepairAssessment, prepareRepairStart, prepareRepairFinish, prepareRepairAttempt, prepareRecoveredRepairAttempt, readRecoveredRepairAttempt, dispatchRepair, resolveRepairRejection, readRepairFieldDraft, readRepairHistory, repairErrorMessage } from '../../src/api/crewRepairWorkflow';
import { prepareFieldRepairClaim, currentFieldContext, openFieldRuntime, loadFieldDraft, type FieldDraft } from '../../src/api/crewFieldDraft';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { MaterialIcons } from '@expo/vector-icons';
import { CrewTaskStatus } from '../../src/components/CrewTaskStatus';
import { Card } from '../../src/components/Card';
import { Button } from '../../src/components/Button';
import { InputField } from '../../src/components/InputField';
import { CrewTaskBoundary, useCrewIdentity, crewStatusLabel, crewModeLabel, crewDateTime } from './tasks';
import { useAuthStore } from '../../src/store/auth';
import { passwordSessionIdentity } from '../../src/api/authApi';
import { randomUUID } from 'expo-crypto';
import { openDatabase, initDatabase } from '../../src/offline/database';
import { repairSupplementBlock, createFieldCommand, executeFieldCommand, fieldCommandBlock, fieldCapabilityBlock, getFieldTaskStartOriginReal,
  validateCrewTaskDetail, repairExecutionBlock, getFieldInspectionTaskDetailReal,
  fastTrackRepairBlock, isCrewResourceId, isRepairItemVersion,
  isConcurrencyConflict, isPreconditionRequired, newIdempotencyKey,
  type FieldCommandRecord, type FieldCommandAction, type CrewTask } from '../../src/api/crewApi';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../src/design-tokens';
import { CrewChainageCard } from '../../src/components/crew/CrewChainageCard';
import { compareCrewChainage, crewTaskChainage } from '../../src/utils/crew-chainage';
import type { FieldPositionProofInput } from '../../src/api/crewApi';
import { CrewTaskFacts } from '../../src/components/crew/CrewTaskFacts';
import { CrewRepairExecutionReadback } from '../../src/components/crew/CrewRepairExecutionReadback';
import { readDelegatedDiscovery, discoveryError } from '../../src/api/crewFieldDiscovery';
import { CREW_EXECUTION_TIMELINE, CREW_FIELD_DISCOVERY, CREW_SYNC_DETAILS } from '../../src/constants/routes';
import { discoveryParentOpen } from '../../src/api/crewFieldDiscovery';
import { CrewOfflinePreparation } from '../../src/components/crew/CrewOfflinePreparation';
import { CrewLateClaimPanel } from '../../src/components/crew/CrewLateClaimPanel';
import { lateClaimScope } from '../../src/api/crewLateClaim';
import { CrewOfflineFieldTask } from '../../src/components/crew/CrewOfflineFieldTask';
import { currentQueueIdentity, sameQueueIdentity } from '../../src/offline/upload-queue';
import { readCrewEditorSource } from '../../src/api/crewOfflineEditorSource';
import { openOfflineJournal, writeOnlineFieldJournal } from '../../src/api/crewOfflineJournal';
import { fieldRecoveryDestination, fieldRecoveryForTask, fieldRecoverySummary, fieldRecoveryTitle, readCrewFieldTaskRecovery } from '../../src/api/crewFieldTaskRecovery';
import { useCrewFieldTaskRecovery } from '../../src/hooks/useCrewFieldTaskRecovery';
import { CrewFastTrackEligibility } from '../../src/components/crew/CrewFastTrackEligibility';
import { CrewContentTransition, CrewPressable } from '../../src/components/crew/CrewMotion';
import { CrewTechnicalDetails } from '../../src/components/crew/CrewTechnicalDetails';
import { CrewFieldPointWorkflow } from '../../src/components/crew/CrewFieldPointWorkflow';
import { crewLocationReferences, crewTaskLocationLabel } from '../../src/utils/crew-task-location';
import { crewDefectCoordinates } from '../../src/utils/crew-map-geometry';

/** Câu tiếng Việt cho lỗi API-081/091/093 — không lộ mã kỹ thuật lên màn hình. */
function fieldTaskActionMessage(error: unknown, phase: 'journal' | 'read' | 'reconcile' | 'send' | 'replay' = 'send'): string {
  const errorResponse = (
    error as { response?: { status?: number; data?: { code?: string } } } | undefined
  )?.response;
  const code = errorResponse?.data?.code;
  const context = phase === 'journal' ? 'Không đọc được nhật ký lệnh.' : phase === 'read' ? 'Không đọc được dữ liệu nhiệm vụ.' :
    phase === 'reconcile' ? 'Không đối soát được lệnh đã lưu.' : 'Không gửi/xác nhận được thao tác.';
  if (code === 'field_point_work_pending') return 'Còn điểm hiện trường cần xử lý. Kiểm tra các điểm trước khi tiếp tục.';
  if (code === 'idempotency_key_reused') {
    return context + ' Khóa lệnh đã được sử dụng. Giữ nguyên lệnh cũ để đối soát.';
  }
  if (
    code === 'concurrency_conflict' ||
    code === 'precondition_required' ||
    errorResponse?.status === 409 ||
    errorResponse?.status === 412 ||
    isConcurrencyConflict(error) ||
    isPreconditionRequired(error)
  ) {
    return context + ' Nhiệm vụ hoặc điều kiện phiên bản đã thay đổi. Vui lòng tải lại để kiểm tra.';
  }
  if (errorResponse?.status === 401) return context + ' Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.';
  if (errorResponse?.status === 403) {
    return context + ' Bạn không có quyền hoặc không còn được giao xử lý nhiệm vụ này.';
  }
  if (errorResponse?.status === 404) {
    return context + ' Nhiệm vụ không còn tồn tại hoặc đã được điều phối lại.';
  }
  return context + ' Dữ liệu đã lưu vẫn còn trên thiết bị.';
}

/** Localize this known sandbox fixture only; preserve authored repair instructions. */
export function crewRepairPlanLabel(value?: string | null): string {
  if (value === 'QA concrete surface repair with safety boundary' || value === 'QA concrete surface repair and temporary safety boundary')
    return 'Phương án thử nghiệm: sửa chữa bề mặt bê tông, có khoanh vùng an toàn.';
  return value || 'Chưa có hướng dẫn';
}

export default function CrewWoDetailScreen() {
  const params=useLocalSearchParams<{offline?:string;id?:string;projectId?:string;lateClaim?:string;assignmentId?:string;normalItemId?:string;normalPackageId?:string;pointId?:string;pointAssignmentId?:string;showPoints?:string}>();
  const fromPoint = params.pointId !== undefined || params.pointAssignmentId !== undefined;
  const fromGroup = params.normalItemId !== undefined || params.normalPackageId !== undefined;
  const matchesGroup = (task: CrewTask) => {
    if (fromPoint) return !fromGroup && typeof params.pointId === 'string' && isCrewResourceId(params.pointId) &&
      typeof params.pointAssignmentId === 'string' && isCrewResourceId(params.pointAssignmentId) &&
      params.pointAssignmentId === task.detail?.assignmentId && task.id === params.id && task.projectId === params.projectId;
    if (!fromGroup) return true;
    const ctx = task.detail?.repairContext;
    return !!ctx && [[params.assignmentId, task.detail?.assignmentId], [params.normalItemId, ctx.itemId],
      [params.normalPackageId, ctx.packageId]].every(([given, actual]) => typeof given === 'string' && !!actual && given.toLowerCase() === actual.toLowerCase());
  };
  const changed = <Text accessibilityRole="alert" style={typography.bodyMd}>Phân công đã thay đổi. Quay lại nhóm để tải lại nhiệm vụ.</Text>;
  if(params.offline==='1')return <CrewOfflineFieldTask key={JSON.stringify([params.projectId,params.id])} projectId={typeof params.projectId==='string'?params.projectId:''} taskId={typeof params.id==='string'?params.id:''}/>;
  return <CrewTaskBoundary operational={false} localDraft={!fromGroup && !fromPoint} retainPresentation localDraftFallback={(task, refresh, refreshing) => !matchesGroup(task) ? changed :
    <CrewLocalDraftContinuation task={task} refresh={refresh} refreshing={refreshing} />}>{(task, editorRevision, onlineSource, trace, revalidation) => !matchesGroup(task) ? changed : <CrewFieldActions
    key={JSON.stringify([task.detail?.assignmentId, task.etag, params.pointId])} requestedPoint={params.pointId} showPoints={params.showPoints==='1' || fromPoint} task={task} editorRevision={editorRevision} onlineSource={onlineSource}
    revalidation={revalidation} openLateClaim={params.lateClaim==='1'} trace={trace} />}</CrewTaskBoundary>;
}

/** This transport-only route opens a validated existing draft. It grants no
 * server operation or signed authority; the editor rechecks its own guards. */
function CrewLocalDraftContinuation({ task, refresh, refreshing }: { task: CrewTask; refresh: () => void; refreshing: boolean }) {
  const router = useRouter();
  const recoveryView = useCrewFieldTaskRecovery(task.projectId, task.id);
  const recovery = fieldRecoveryForTask(recoveryView?.items ?? [], task);
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [opening, setOpening] = useState(false);
  const openingRef = useRef(false);
  const generation = useRef(0);
  const read = useCallback(async () => {
    const identity = currentQueueIdentity(), context = currentFieldContext(task.projectId, task.id);
    const current = () => !!identity && sameQueueIdentity(identity) &&
      JSON.stringify(currentFieldContext(task.projectId, task.id)) === JSON.stringify(context);
    if (!identity || !context || !current()) throw Error('crew_editor_session_changed');
    const source = await readCrewEditorSource(identity, task.projectId, task.id);
    if (!current() || source.detail?.assignmentId !== task.detail?.assignmentId || source.detail?.version !== task.detail?.version)
      throw Error('crew_editor_snapshot_changed');
    const saved = await loadFieldDraft(context, await openFieldRuntime(context));
    if (!current() || !(saved.captures.length || saved.measurements.length || saved.visitObservation || saved.locationProof || saved.offlineStart || saved.command || saved.repairClaim))
      throw Error('field_saved_draft_unavailable');
    return context;
  }, [task]);
  useEffect(() => {
    const current = ++generation.current;
    setState('loading');
    void read().then(() => { if (current === generation.current) setState('ready'); }, () => { if (current === generation.current) setState('unavailable'); });
    return () => { generation.current++; };
  }, [read]);
  const open = async () => {
    if (openingRef.current || state !== 'ready') return;
    const current = generation.current;
    openingRef.current = true; setOpening(true);
    try {
      const context = await read();
      if (current !== generation.current || JSON.stringify(currentFieldContext(task.projectId, task.id)) !== JSON.stringify(context)) return;
      router.push({ pathname: CREW_FIELD_REVIEW, params: { id: task.id, projectId: task.projectId, local: '1' } });
    } catch { if (current === generation.current) setState('unavailable'); }
    finally { openingRef.current = false; if (current === generation.current) setOpening(false); }
  };
  return <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Nhiệm vụ đã tải" showBack fallbackRoute="/(crew)/tasks" />}>
    <Card style={{ gap: spacing.md }}>
      <MaterialIcons name="cloud-off" size={28} color={colors.secondary} />
      <Text style={[typography.titleLg, { color: colors.neutral }]}>{recovery ? fieldRecoveryTitle(recovery) : 'Hồ sơ trên thiết bị'}</Text>
      <Text style={[typography.bodyMd, { color: colors.secondary }]} accessibilityLiveRegion="polite">{recovery ? fieldRecoverySummary(recovery) : state === 'loading' ? 'Đang kiểm tra nháp đã lưu…' : state === 'ready'
        ? 'Có thể tiếp tục nháp đã lưu. Kết nối mạng để xác minh trạng thái và gửi hồ sơ.'
        : 'Chưa có nháp phù hợp với dữ liệu nhiệm vụ hiện tại. Nháp cũ vẫn được giữ trong Đồng bộ.'}</Text>
      {!recovery && state === 'loading' ? <ActivityIndicator color={colors.secondary} /> : null}
      {recovery && recovery.state !== 'acknowledged' ? <Button appearance="warm" variant="primary" title={recovery.recordId ? 'Mở gói trong hàng đợi' : 'Tiếp tục công việc'} onPress={() => router.push(fieldRecoveryDestination(recovery))} /> : null}
      {!recovery && state === 'ready' ? <Button appearance="warm" variant="primary" title="Tiếp tục nháp trên thiết bị" loading={opening} disabled={opening} onPress={() => void open()} /> : null}
      <Button appearance="warm" variant="secondary" title="Thử kết nối lại" loading={refreshing} disabled={refreshing || opening} onPress={refresh} />
    </Card>
  </SafeAreaScreen>;
}

/** Durable online command journal, separate from offline repair sync. Errors never fall back to memory. */
async function fieldJournal(actor: string, project: string, task: string) {
  const db = openDatabase();
  await initDatabase(db);
  const key = `t05a-field:${actor}:${project}:${task}`;
  return {
    read: async (): Promise<FieldCommandRecord | null> => {
      const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM local_draft WHERE id = ?', key);
      if (!row) return null;
      const record = JSON.parse(row.payload) as FieldCommandRecord;
      if (record.actorId !== actor || record.projectId !== project || record.taskId !== task || !record.key || !record.scope ||
        !['pending','acknowledged','confirmed','rejected'].includes(record.phase)) throw new Error('field_journal_invalid');
      return record;
    },
    write: async (record: FieldCommandRecord) => writeOnlineFieldJournal(db,record),
  };
}

function currentCrewScope(): string | null {
  const { user, token, status } = useAuthStore.getState();
  const scope = passwordSessionIdentity(token);
  return user?.role_code === 'REPAIR_CREW' && !user.must_change_password && ['AUTHENTICATED','REFRESHING'].includes(status) &&
    scope && JSON.parse(scope)[0] === user.id ? scope : null;
}
function currentCrewActor(): string | null {
  return currentCrewScope() ? useAuthStore.getState().user?.id ?? null : null;
}

/** Presentation only: existing command/capability guards remain the authority. */
export function crewDetailPresentation(status: string | null | undefined, commandBlock: (action: FieldCommandAction) => string | null, reviewBlock: string | null, mode = 'FIELD', repairLinked = false) {
  const repair = mode === 'NORMAL' || mode === 'CONDITIONAL_FT';
  const states: Record<string, { summary: string; commands: FieldCommandAction[]; fieldLabel?: string }> = {
    NewAssigned: { summary: 'Xem hướng dẫn trước khi nhận việc.', commands: ['accept', 'reject'] },
    Accepted: { summary: repair ? 'Bạn đã nhận nhiệm vụ. Xem phương án và điều kiện trước khi tác nghiệp.' : 'Bạn đã nhận nhiệm vụ. Bắt đầu khi sẵn sàng đo kiểm tại hiện trường.', commands: ['start'] },
    InProgress: { summary: repair ? 'Tiếp tục theo các mốc sửa chữa và điều kiện hiện tại bên dưới.' : 'Đang đo kiểm. Tiếp tục ghi nhận số đo và bằng chứng hiện trường.', commands: [], fieldLabel: 'Tác nghiệp hiện trường' },
    Submitted: { summary: repair
      ? repairLinked ? 'Đã nộp hồ sơ sửa chữa. Theo dõi kết quả đánh giá từ quản lý.' : 'Đã gửi hồ sơ hiện trường. Mở hồ sơ để xem ảnh và trạng thái liên kết lượt sửa chữa.'
      : 'Đã gửi hồ sơ đo kiểm. Theo dõi kết quả đánh giá từ quản lý.', commands: [], fieldLabel: 'Xem hồ sơ đã gửi' },
    SupplementRequired: { summary: 'Nhiệm vụ cần bổ sung hồ sơ. Xem yêu cầu và kiểm tra điều kiện trước khi bổ sung.', commands: [], fieldLabel: 'Xem hồ sơ cần bổ sung' },
    Completed: { summary: repair ? 'Nhiệm vụ đã hoàn thành. Xem hồ sơ và kết quả xử lý bên dưới.' : 'Nhiệm vụ đo kiểm đã hoàn thành. Xem hồ sơ và kết quả đánh giá bên dưới.', commands: [], fieldLabel: 'Xem hồ sơ kết quả' },
    Rejected: { summary: 'Nhiệm vụ đã bị từ chối. Xem thông tin và lịch sử xử lý.', commands: [] },
    Cancelled: { summary: 'Nhiệm vụ đã hủy. Thông tin và lịch sử được giữ để tra cứu.', commands: [] },
  };
  const state = states[status ?? ''];
  return { summary: state?.summary ?? 'Chưa xác nhận được trạng thái nhiệm vụ. Tải lại để kiểm tra; chưa thể thao tác.',
    commands: (state?.commands ?? []).filter(action => !commandBlock(action)),
    fieldLabel: state?.fieldLabel && !reviewBlock ? state.fieldLabel : null };
}

function CrewFieldActions({ task, requestedPoint, showPoints, editorRevision, onlineSource, openLateClaim = false, trace, revalidation }: {
  task: CrewTask; requestedPoint?: string; showPoints?: boolean; editorRevision?: number; onlineSource?: CrewRepairPresentationSource; openLateClaim?: boolean; trace?: CrewTaskOpenTrace;
  revalidation?: { unavailable: boolean; refresh: () => void };
}) {
  const router = useRouter();
  const identity = useCrewIdentity();
  const [readback, setReadback] = useState<{ basis: CrewTask; value: CrewTask }>();
  const fresh = readback?.basis === task ? readback.value : task;
  const [record, setRecord] = useState<FieldCommandRecord | null>(null);
  const [readyTask, setReadyTask] = useState<CrewTask | null>(null);
  const ready = readyTask === task;
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [showTechnical, setShowTechnical] = useState(false);
  const [notice, setNotice] = useState('');
  const authority = useRef<CrewTask | null>(null);
  authority.current = revalidation ? null : task;
  const authorityCurrent = () => authority.current === task && onlineSource?.isCurrent?.() !== false && currentCrewScope() === scope;
  useFocusEffect(useCallback(() => {
    if (!trace) return;
    const frame = requestAnimationFrame(() => trace.presented());
    return () => cancelAnimationFrame(frame);
  }, [trace]));
  const scope = identity.scope;
  const actor = identity.user?.id ?? '';
  const usesFieldRecovery = !['NORMAL', 'CONDITIONAL_FT'].includes(task.rawMode);
  const recoveryView = useCrewFieldTaskRecovery(task.projectId, task.id, usesFieldRecovery, trace);
  const recovery = fieldRecoveryForTask(recoveryView?.items ?? [], fresh);
  const checkingRecovery = usesFieldRecovery && !recoveryView;
  const recoveryUnreadable = usesFieldRecovery && recoveryView?.failed;
  const claimScope = useMemo(() => lateClaimScope(task.projectId, task.id, fresh.detail?.assignmentId, fresh.detail?.repairContext),
    [task.projectId, task.id, fresh.detail?.assignmentId, fresh.detail?.repairContext]);
  const apply = useCallback((result: FieldCommandRecord) => {
    if (currentCrewScope() !== scope) return;
    setRecord(result);
    if (result.task && result.etag) setReadback({ basis: task, value: { ...task, detail: result.task, coordinates: crewDefectCoordinates(result.task.defectTarget), status: result.task.status ?? '', version: result.task.version!, etag: result.etag } });
    setNotice(result.phase === 'rejected' ? 'Máy chủ từ chối thao tác. Hãy tải lại nhiệm vụ.' :
      result.phase === 'confirmed' && result.readbackStatus === 200 ? '' :
      result.phase === 'acknowledged' ? 'Máy chủ đã nhận lệnh. Cần kiểm tra kết quả.' :
      'Lệnh đã lưu trên máy. Cần kiểm tra kết quả trước khi tiếp tục.');
  }, [scope, task]);
  const checkingAuthority = !!revalidation;
  useEffect(() => {
    if (checkingAuthority) return;
    let live = true;
    setReadyTask(null);setRecord(null);setNotice('');
    void (async () => {
      try {
        const journal = await fieldJournal(actor, task.projectId, task.id);
        const endRead = trace?.begin('field-command-journal');
        const saved = await journal.read().finally(() => endRead?.());
        if (!live || !authorityCurrent()) return;
        if (saved) {
          const result = await executeFieldCommand(saved, { ...journal, currentScope: currentCrewScope, currentActor: currentCrewActor }, false, trace);
          if (live) apply(result);
        }
        if (live && authorityCurrent()) setReadyTask(task);
      } catch { if (live && currentCrewScope() === scope) setNotice('Không đọc/đối soát được nhật ký lệnh. Tạm khóa gửi để tránh ghi trùng.'); }
    })();
    return () => { live = false; };
  }, [actor, scope, task, apply, trace, checkingAuthority, onlineSource]);
  const run = async (action?: FieldCommandAction, replay = false) => {
    if (checkingAuthority || !authorityCurrent() || ((action || replay) && recovery) || (!ready && !!action) || busy || !scope) return;
    setBusy(true);setNotice('');
    let phase: 'journal' | 'read' | 'reconcile' | 'send' | 'replay' = 'journal';
    try {
      const journal = await fieldJournal(actor, task.projectId, task.id);
      if (currentCrewScope() !== scope) return;
      const saved = await journal.read();
      if (currentCrewScope() !== scope) return;
      const unresolved = saved && !['confirmed','rejected'].includes(saved.phase);
      if (action && unresolved) throw new Error('field_command_pending');
      if((action || replay) && usesFieldRecovery){
        const owner=currentQueueIdentity();if(!owner)throw Error('crew_session_changed');
        const progress=await readCrewFieldTaskRecovery(owner,{projectId:task.projectId,taskId:task.id});
        if(!sameQueueIdentity(owner)||currentCrewScope()!==scope)return;
        if(fieldRecoveryForTask(progress,fresh)){
          setNotice('Nhiệm vụ đã có hồ sơ trên thiết bị. Mở mục Đồng bộ để kiểm tra trước khi thao tác.');
          return;
        }
      } else if (action) {
        const owner = currentQueueIdentity();
        if (!owner) throw Error('crew_session_changed');
        const offline = await (await openOfflineJournal(owner)).list();
        if (offline.some(row => row.projectId === task.projectId && row.proof.fieldStartTaskId === task.id && row.phase !== 'RECONCILED'))
          throw Error('field_command_pending');
        if (task.rawMode === 'CONDITIONAL_FT' && ['accept','reject','start'].includes(action)) {
          const context=currentFieldContext(task.projectId,task.id);
          if(!context||context.scope!==owner.scope||context.actor!==owner.actor||context.environment!==owner.environment)
            throw Error('field_session_changed');
          const draft=await loadFieldDraft(context,await openFieldRuntime(context));
          if(currentCrewScope()!==scope||!sameQueueIdentity(owner))return;
          if(draft.offlineStart?.p1AuthorityId&&draft.offlineStart.operations.some(op=>op.assignmentId===fresh.detail?.assignmentId)){
            setNotice('Đã bắt đầu trên thiết bị. Mở nhiệm vụ ngoại tuyến để tiếp tục.');
            return;
          }
        }
        if (currentCrewScope() !== scope || !sameQueueIdentity(owner)) return;
      }
      if (!authorityCurrent()) return;
      const command = action ? createFieldCommand({ task: fresh.detail!, etag: fresh.etag ?? '', actorId: actor, scope, action,
        reason: action === 'accept' ? 'Nhận nhiệm vụ hiện trường' : reason, key: newIdempotencyKey(),
        originId: action === 'start' ? randomUUID() : undefined, claimedAt: new Date().toISOString() }) : saved;
      if (!command) {
        phase = 'read';
        const response = await getFieldInspectionTaskDetailReal(task.projectId, task.id);
        if (!authorityCurrent()) return;
        validateCrewTaskDetail(response.data, response.etag, task.projectId, task.id, actor);
        setReadback({ basis: task, value: { ...task, detail: response.data, coordinates: crewDefectCoordinates(response.data.defectTarget), status: response.data.status ?? '', version: response.data.version!, etag: response.etag } });
        setNotice('');
        setReadyTask(task);
        return;
      }
      phase = action ? 'send' : replay ? 'replay' : 'reconcile';
      const result = await executeFieldCommand(command, { ...journal, currentScope: currentCrewScope, currentActor: currentCrewActor }, !!action || replay);
      apply(result);
      if (currentCrewScope() === scope) setReadyTask(task);
    } catch (error) {
      if (currentCrewScope() === scope) {
        // Reload the persisted immutable intent even when POST has an unknown outcome.
        try { const saved = await (await fieldJournal(actor, task.projectId, task.id)).read(); if (currentCrewScope() === scope) setRecord(saved); } catch { setReadyTask(null); }
        setNotice(fieldTaskActionMessage(error, phase));
      }
    } finally { if (currentCrewScope() === scope) setBusy(false); }
  };
  const pending = !!record && (!['confirmed','rejected'].includes(record.phase) || (record.phase === 'rejected' && record.readbackStatus !== 200));
  const hasSubmittedRevision = isCrewResourceId(fresh.detail?.latestSubmissionId);
  const viewSubmitted = hasSubmittedRevision && ['Submitted', 'Completed'].includes(fresh.status);
  const openSubmitted = () => {
    if (currentCrewScope() !== scope) return;
    router.push({ pathname: CREW_FIELD_REVIEW, params: { id: task.id, projectId: task.projectId, submitted: '1' } });
  };
  const openField = async () => {
    if (busy || pending || !ready || !authorityCurrent()) return;
    setBusy(true);
    try {
      const response = await getFieldInspectionTaskDetailReal(task.projectId,task.id);
      if(!authorityCurrent())return;
      const reason=fieldCapabilityBlock(response.data,response.etag,actor,'review');
      if(reason)throw new Error(reason);
      const origin=await getFieldTaskStartOriginReal(task.projectId,task.id);
      if(!authorityCurrent())return;
      if(origin.id!==response.data.firstStartOriginId||origin.taskId!==task.id)throw new Error('Mốc bắt đầu đầu tiên không khớp nhiệm vụ.');
      router.push({pathname:'/(crew)/field-review',params:{id:task.id,projectId:task.projectId}});
    }catch(error){if(currentCrewScope()===scope)setNotice(fieldTaskActionMessage(error, 'read'));}
    finally{if(currentCrewScope()===scope)setBusy(false);}
  };
  const fieldBlock = !fresh.detail ? 'Chưa tải dữ liệu nhiệm vụ.' : fieldCapabilityBlock(fresh.detail,fresh.etag??'',actor,'review');
  const blocked = (action: FieldCommandAction) => checkingAuthority || !ready || busy || pending || !fresh.detail || !!fieldCommandBlock(fresh.detail, fresh.etag ?? '', actor, action);
  const attempt = fresh.detail?.repairContext?.attempt;
  const repairLinked = !!attempt?.attemptId && !!fresh.detail?.latestSubmissionId &&
    attempt.effectiveSubmissionId === fresh.detail.latestSubmissionId;
  const presentation = crewDetailPresentation(fresh.status, action => !fresh.detail ? 'Chưa có dữ liệu' : fieldCommandBlock(fresh.detail, fresh.etag ?? '', actor, action), viewSubmitted ? null : fieldBlock, fresh.rawMode, repairLinked);
  const showOfflinePreparation = !recovery && !checkingRecovery && !recoveryUnreadable;
  const fieldActionReady = !checkingAuthority && ready && !busy && !pending && showOfflinePreparation &&
    (presentation.commands.some(action => action !== 'reject' && !blocked(action)) || !!presentation.fieldLabel && !fieldBlock);
  useEffect(() => {
    if (!trace || checkingRecovery || recoveryUnreadable) return;
    const panels: CrewOpenPanel[] = [];
    if (fresh.detail?.repairContext) panels.push('safety');
    if (fresh.detail?.mode === 'NORMAL' || fresh.detail?.mode === 'CONDITIONAL_FT') panels.push('repair-overview');
    if (showOfflinePreparation) panels.push('offline-preparation');
    if (claimScope) panels.push('late-claim');
    trace.expectPanels(panels);
    if (fieldActionReady) trace.mark('action-ready');
  }, [trace, checkingRecovery, recoveryUnreadable, fresh.detail, showOfflinePreparation, claimScope, fieldActionReady]);
  const chainage=crewTaskChainage(fresh.detail,!fresh.isHistory&&fresh.detail?.assignedToUserId===actor&&
    fresh.detail?.id===task.id&&fresh.detail?.projectId===task.projectId&&fresh.etag===`"${fresh.detail?.version}"`);
  const [section, setSection] = useState<'field' | 'info' | 'sync'>(openLateClaim ? 'sync' : 'field');
  const continueMeasure = fresh.rawMode === 'MEASURE_ONLY' && fresh.status === 'InProgress';
  const showActions = !recovery && !checkingRecovery && !recoveryUnreadable && !pending;
  return (
    <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Chi tiết nhiệm vụ" showBack fallbackRoute="/(crew)/tasks" />}>
      <CrewContentTransition ready>
      <Card style={[styles.card, styles.detailCard, styles.detailHero]}>
        <View style={styles.identityRow}>
          {fresh.wo_code ? <DisplayCodeText value={fresh.wo_code || fresh.id} style={styles.detailId} label={crewTaskDisplayCode(fresh)} /> : null}
          <CrewTaskStatus status={fresh.status} label={recovery ? `Máy chủ · ${crewStatusLabel(fresh.status)}` : crewStatusLabel(fresh.status)} />
        </View>
        <Text style={styles.detailTitle} onLayout={trace ? () => trace.mark('first-detail-layout') : undefined}>{fresh.rawMode === 'MEASURE_ONLY' ? 'Đo kiểm hiện trường' : crewModeLabel(fresh.rawMode)}</Text>
        {showActions && <Text style={styles.detailStateBody}>{continueMeasure ? 'Chỉ ghi nhận số đo và ảnh hiện trạng. Nhiệm vụ này không cho phép sửa chữa.' : presentation.summary}</Text>}
        <View style={styles.deadlineRow}>
          <MaterialIcons name="access-time" size={16} color={colors.secondary} />
          <Text style={[styles.hint, styles.flex]}>{fresh.due_label && fresh.due_label !== '—' ? `Hạn  ${crewDateTime(fresh.due_label)}` : 'Chưa có thời hạn'}</Text>
        </View>
        {showActions && <>
        {!ready && !notice ? <Text style={styles.detailStateHint}>Đang kiểm tra thao tác đã lưu…</Text> : null}
        {presentation.commands.includes('accept') ? <Button appearance="warm" variant="primary" style={styles.detailPrimary} disabledStyle={styles.detailPrimaryDisabled} disabledTextStyle={styles.detailPrimaryDisabledText} title="Nhận nhiệm vụ" disabled={blocked('accept')} loading={busy} onPress={() => void run('accept')} /> : null}
        {presentation.commands.includes('reject') ? <>
          {!blocked('reject') && <View style={styles.detailSecondarySurface}><InputField appearance="warm" label="Lý do từ chối (1–1000 ký tự)" value={reason} onChangeText={setReason} multiline error={reason.trim().length > 1000 ? `Lý do tối đa 1000 ký tự (đang ${reason.trim().length}). Hãy rút gọn, ứng dụng không tự cắt nội dung.` : undefined} /></View>}
          <Button appearance="warm" variant="secondary" style={styles.detailSecondary} title="Từ chối nhiệm vụ" disabled={blocked('reject') || !reason.trim() || reason.trim().length > 1000} onPress={() => void run('reject')} />
        </> : null}
        {presentation.commands.includes('start') ? <Button appearance="warm" variant="primary" style={styles.detailPrimary} disabledStyle={styles.detailPrimaryDisabled} disabledTextStyle={styles.detailPrimaryDisabledText} title="Bắt đầu nhiệm vụ" disabled={blocked('start')} onPress={() => void run('start')} /> : null}
        {presentation.fieldLabel ? <Button appearance="warm" variant="primary" style={styles.detailPrimary} disabledStyle={styles.detailPrimaryDisabled} disabledTextStyle={styles.detailPrimaryDisabledText} title={continueMeasure ? 'Tiếp tục đo kiểm' : presentation.fieldLabel}
          icon={continueMeasure ? <MaterialIcons name="photo-camera" size={20} color={colors.onPrimary} /> : undefined}
          disabled={!viewSubmitted && (checkingAuthority||!ready||busy||pending||!!fieldBlock)} onPress={viewSubmitted ? openSubmitted : () => void openField()} /> : null}
        {hasSubmittedRevision && fresh.status === 'SupplementRequired' ? <Button appearance="warm" variant="secondary" title="Xem lần gửi gần nhất" onPress={openSubmitted} /> : null}
        {!presentation.commands.length && !presentation.fieldLabel && fieldBlock ? <Text style={styles.detailStateHint}>Thao tác hiện trường chưa khả dụng với trạng thái hoặc điều kiện hiện tại.</Text> : null}
        {notice ? <Text accessibilityLiveRegion="polite" style={styles.detailStateBody}>{notice}</Text> : null}
        </>}
      </Card>
      {revalidation ? <Card style={[styles.card, styles.detailCard]}>
        <Text style={styles.detailStateHint} accessibilityLiveRegion="polite">{revalidation.unavailable
          ? 'Đang xem thông tin đã tải. Kết nối lại để thao tác.'
          : 'Đang kiểm tra lại quyền và trạng thái nhiệm vụ…'}</Text>
        {revalidation.unavailable ? <Button appearance="warm" variant="secondary" title="Thử kết nối lại" onPress={revalidation.refresh} /> : null}
      </Card> : null}
      {hasSubmittedRevision && (recovery || checkingRecovery || recoveryUnreadable || pending) ?
        <Card style={[styles.card, styles.detailCard]}>
          <Button appearance="warm" variant="secondary" title="Xem lần gửi gần nhất" onPress={openSubmitted} />
        </Card> : null}
      {recovery ? <Card style={[styles.card, styles.detailCard, styles.detailRecovery]}>
        <Text accessibilityRole="header" style={styles.detailTasteHeading}>{fieldRecoveryTitle(recovery)}</Text>
        <Text accessibilityLiveRegion="polite" style={styles.detailRecoveryBody}>{fieldRecoverySummary(recovery)}</Text>
        {recovery.state === 'acknowledged' ? <Button appearance="warm" variant="secondary" title="Tải lại nhiệm vụ" loading={busy} disabled={busy || checkingAuthority} onPress={() => void run()} />
          : <Button appearance="warm" variant="primary" title={recovery.recordId ? 'Mở gói trong hàng đợi' : 'Tiếp tục công việc'} disabled={checkingAuthority} onPress={() => router.push(fieldRecoveryDestination(recovery))} />}
      </Card> : checkingRecovery || recoveryUnreadable ? <Card style={[styles.card, styles.detailCard, styles.detailRecovery]}>
        <Text accessibilityLiveRegion="polite" style={styles.detailRecoveryBody}>{checkingRecovery
          ? 'Đang kiểm tra hồ sơ trên thiết bị…'
          : 'Chưa đọc được hồ sơ trên thiết bị. Thử lại trước khi nhận, từ chối hoặc bắt đầu nhiệm vụ.'}</Text>
        {checkingRecovery ? <ActivityIndicator color={colors.secondary} /> : recoveryView?.failed ?
          <Button appearance="warm" variant="secondary" title="Thử lại" onPress={recoveryView.retry} /> : null}
      </Card> : pending ? (
        <Card style={[styles.card, styles.detailCard, styles.detailRecovery]}>
          <View style={styles.detailRecoveryHeading}>
            <MaterialIcons name="schedule" size={20} color={colors.primaryDark} />
            <Text accessibilityRole="header" style={[styles.detailTasteHeading, styles.flex]}>{record?.phase === 'rejected' ? 'Cần kiểm tra lại nhiệm vụ' : 'Chờ xác nhận thao tác'}</Text>
          </View>
          <Text accessibilityLiveRegion="polite" style={styles.detailRecoveryBody}>{notice || 'Lệnh đã lưu trên máy. Kiểm tra kết quả để tiếp tục.'}</Text>
          <View style={styles.detailRecoveryActions}>
            <CrewPressable accessibilityRole="button" accessibilityLabel="Kiểm tra kết quả" accessibilityState={{ disabled: busy || checkingAuthority, busy }} testID="crew-detail-refresh" disabled={busy || checkingAuthority} style={({ pressed }) => [styles.detailCheck, pressed && styles.detailCheckPressed]} onPress={() => void run()}>
              {busy ? <ActivityIndicator size="small" color={colors.onPrimary} /> : <MaterialIcons name="refresh" size={22} color={colors.onPrimary} accessible={false}/>}
              <Text style={styles.detailCheckLabel}>{busy ? 'Đang xử lý…' : 'Kiểm tra kết quả'}</Text>
            </CrewPressable>
            {record?.phase === 'pending' ? <Button appearance="warm" variant="text" title="Gửi lại đúng lệnh cũ" disabled={checkingAuthority || busy || record.scope !== scope} pressedStyle={styles.detailRecoveryPressed} onPress={() => void run(undefined, true)} /> : null}
          </View>
        </Card>
      ) : null}
      <View accessibilityRole="tablist" style={styles.detailTabs}>
        {([['field', 'Hiện trường'], ['info', 'Thông tin'], ['sync', 'Đồng bộ']] as const).map(([key, label]) => (
          <CrewPressable key={key} accessibilityRole="tab" accessibilityState={{ selected: section === key }} accessibilityLabel={label}
            style={[styles.detailTab, section === key && styles.selectedTab]} onPress={() => setSection(key)}>
            <Text style={[typography.labelLg, { color: section === key ? colors.primaryDark : colors.secondary }]}>{label}</Text>
          </CrewPressable>
        ))}
      </View>
      <View style={section !== 'info' && styles.hidden}>
        {showActions && <View style={styles.identityRow}>
          <Text style={styles.detailTasteHeading}>Tình trạng hiện tại</Text>
          <CrewPressable accessibilityRole="button" accessibilityLabel={busy?'Đang tải lại và đối soát nhiệm vụ':'Tải lại và đối soát nhiệm vụ'} accessibilityState={{disabled:busy||checkingAuthority,busy}} testID="crew-detail-refresh" disabled={busy||checkingAuthority} style={[styles.refreshButton,styles.detailRefresh]} onPress={()=>void run()}>
            {busy?<ActivityIndicator size="small" color={colors.primaryDark}/>:<MaterialIcons name="refresh" size={24} color={colors.primaryDark} accessible={false}/>}
          </CrewPressable>
        </View>}
      <Card style={[styles.card, styles.detailCard]}>
        <View style={styles.detailSectionTitle}><View style={styles.detailAccent}/><Text style={[styles.detailTasteHeading,styles.flex]}>Thông tin nhiệm vụ</Text></View>
        <CrewChainageCard view={chainage}/>
        {fresh.detail?.instructions?.trim() && chainage.instructions.trim() ? <View style={styles.factRow}>
          <View style={styles.flex}><Text style={styles.hint}>Hướng dẫn</Text><Text style={styles.body}>{chainage.instructions.trim()}</Text></View>
        </View> : null}
        <View style={styles.factRow}><View style={styles.locationIcon}><MaterialIcons name="place" size={21} color={colors.success}/></View>
          <View style={styles.flex}><Text style={styles.body}>Vị trí hiện trường</Text><Text style={styles.hint}>{crewTaskLocationLabel(fresh)}</Text></View></View>
        {fresh.coordinates || crewLocationReferences(fresh.detail?.locationReferences).items.length > 0 ? <Button appearance="warm" variant="secondary" title="Xem bản đồ và vị trí nguồn" style={styles.detailNavigate} pressedStyle={styles.detailNavigatePressed}
          icon={<MaterialIcons name="near-me" size={22} color={colors.brandGold} />}
          onPress={() => router.push({ pathname: '/(crew)/navigation', params: { id: fresh.id, projectId: fresh.projectId } })} /> : null}
      </Card>
      <CrewTaskFacts key={`facts:${JSON.stringify([scope,task.projectId,task.id])}`} projectId={task.projectId} taskId={task.id} />
      {fresh.detail?.repairContext?<CrewRepairFacts key={JSON.stringify([scope,task.projectId,task.id,fresh.detail.assignmentId,fresh.etag,fresh.detail.repairContext.bindingId,fresh.detail.repairContext.itemVersion])} projectId={task.projectId} taskId={task.id}
        presentation={onlineSource?.task === fresh ? onlineSource : undefined} authorityCurrent={onlineSource?.isCurrent} checkingAuthority={checkingAuthority} trace={trace}/>:null}
      <Card style={styles.detailUtilityCard}>
        <CrewPressable accessibilityRole="button" accessibilityLabel="Khuyết tật thuộc nhiệm vụ" style={({pressed})=>[styles.detailUtilityRow,pressed&&styles.detailLinkPressed]} onPress={()=>router.push({pathname:'/(crew)/report-defect',params:{id:task.id,projectId:task.projectId}})}>
          <View style={styles.detailUtilityIcon}><MaterialIcons name="folder-open" size={22} color={colors.brandGold}/></View>
          <View style={styles.flex}><Text style={styles.detailUtilityTitle}>Khuyết tật thuộc nhiệm vụ</Text></View>
          <MaterialIcons name="chevron-right" size={22} color={colors.brandGold}/>
        </CrewPressable>
        <View style={styles.detailUtilityDivider}/>
        <CrewPressable accessibilityRole="button" accessibilityLabel="Chi tiết kỹ thuật" accessibilityState={{ expanded: showTechnical }} onPress={() => setShowTechnical(v => !v)} style={({pressed})=>[styles.detailUtilityRow,pressed&&styles.detailLinkPressed]}>
          <View style={styles.detailUtilityIcon}><MaterialIcons name="info-outline" size={22} color={colors.secondary}/></View>
          <View style={styles.flex}><Text style={styles.detailUtilityTitle}>Chi tiết kỹ thuật</Text></View><MaterialIcons name={showTechnical ? 'expand-less' : 'expand-more'} size={22} color={colors.secondary} />
        </CrewPressable>
        {showTechnical ? <View style={styles.detailTechnicalPanel}><CrewTechnicalDetails rows={[
          ['Mã nhiệm vụ',fresh.id], ['Dự án',fresh.projectId], ['Phiên bản',fresh.version],
          ['Trạng thái',crewStatusLabel(fresh.status)], ['Chế độ',crewModeLabel(fresh.rawMode)],
          ...(fresh.wo_code ? [['Lệnh công tác',fresh.wo_code] as const] : []),
          ...(record?.rejectionStatus ? [['Mã phản hồi máy chủ',String(record.rejectionStatus)] as const] : []),
          ...(record?.origin ? [['Mã bắt đầu',record.origin.id] as const] : []),
        ]}/></View> : null}
      </Card>
      </View>
      {fresh.detail?.assignmentId && (!showPoints || fresh.detail.assignmentId === task.detail?.assignmentId) ?
        <CrewFieldPointWorkflow key={`field-points:${fresh.detail.assignmentId}:${fresh.etag}`} task={fresh} initialPointId={showPoints ? requestedPoint : undefined} section={section} /> : null}
      <View style={section !== 'field' && styles.hidden}>
      {fresh.detail?.assignmentId && (discoveryParentOpen(fresh.detail.status) || !!fresh.detail.firstStartOriginId) ?
        <Card style={styles.detailDiscoveryCard}>
          <CrewPressable accessibilityRole="button" accessibilityLabel={discoveryParentOpen(fresh.detail.status) ? 'Ghi nhận hư hỏng mới' : 'Xem ghi nhận hiện trường'}
            disabled={checkingAuthority && discoveryParentOpen(fresh.detail.status)}
            style={({pressed})=>[styles.detailUtilityRow,pressed&&styles.detailLinkPressed]}
            onPress={() => router.push({ pathname: CREW_FIELD_DISCOVERY, params: { id: task.id, projectId: task.projectId } })}>
            <View style={styles.detailDiscoveryIcon}><MaterialIcons name="add-location-alt" size={24} color={colors.brandGold}/></View>
            <View style={styles.detailUtilityCopy}>
              <Text style={styles.detailDiscoveryTitle}>{discoveryParentOpen(fresh.detail.status) ? 'Ghi nhận hư hỏng mới' : 'Xem ghi nhận hiện trường'}</Text>
              <Text style={styles.hint}>{discoveryParentOpen(fresh.detail.status) ? 'Trong phạm vi nhiệm vụ' : 'Tra cứu các ghi nhận của nhiệm vụ này.'}</Text>
            </View>
            <MaterialIcons name="chevron-right" size={22} color={colors.brandGold}/>
          </CrewPressable>
        </Card> : null}
        {task.detail?.fieldDiscoveryId ? <View style={styles.detailSourceLink}><DiscoverySourceButton task={task.detail} /></View> : null}
      {fresh.detail?.mode === 'NORMAL' ? <Card style={[styles.taskActionCard,styles.detailCard]}><NormalRepairBootstrap task={fresh} stage="overview" presentation={onlineSource?.task === fresh ? onlineSource : undefined} authorityCurrent={onlineSource?.isCurrent} checkingAuthority={checkingAuthority} trace={trace} /></Card> : null}
      {fresh.detail?.mode === 'CONDITIONAL_FT' ? <Card style={[styles.taskActionCard,styles.detailCard]}><FastTrackRepairSummary task={fresh} presentation={onlineSource?.task === fresh ? onlineSource : undefined} authorityCurrent={onlineSource?.isCurrent} checkingAuthority={checkingAuthority} trace={trace} /></Card> : null}
      </View>
      <View style={section !== 'sync' && styles.hidden}>
      {!checkingAuthority && showOfflinePreparation ? <CrewOfflinePreparation key={`offline:${JSON.stringify([scope,task.projectId,task.id,fresh.detail?.assignmentId,fresh.detail?.version])}`} projectId={task.projectId} taskId={task.id} serverVersion={fresh.detail?.version ?? undefined}
        assignmentId={fresh.detail?.assignmentId} editorRevision={editorRevision} trace={trace}
        deemphasized={fresh.status === 'Submitted' || fresh.status === 'Completed'}
        onOpenLocalDraft={ready && !busy && !pending && !fieldBlock ? () => void openField() : undefined}/> : null}
      {!checkingAuthority && claimScope ? <CrewLateClaimPanel key={JSON.stringify([scope,claimScope])} scope={claimScope} openOnEntry={openLateClaim} trace={trace} /> : null}
        {(!showOfflinePreparation || checkingAuthority || !fresh.detail?.assignmentId) && <Text style={styles.hint}>Chưa thể chuẩn bị dữ liệu ngoại tuyến. Kiểm tra trạng thái nhiệm vụ và kết nối.</Text>}
      </View>
      </CrewContentTransition>
    </SafeAreaScreen>
  );
}

/** Read-only D/E capability status. Never derive repair admission from task state. */
export function RepairContractStatus({ task }: { task: CrewTask }) {
  const router = useRouter();
  return <View style={{ gap: spacing.sm }}>
    {task.detail?.mode === 'CONDITIONAL_FT' ? FastTrackRepairSummary({ task }) : null}
    <Text>Hồ sơ sửa chữa chỉ được bổ sung khi có yêu cầu phù hợp từ người quản lý.</Text>
    <Button appearance="warm" variant="secondary" title="Kiểm tra yêu cầu bổ sung sửa chữa" onPress={() => router.push({
      pathname: '/(crew)/repair-correction', params: { id: task.id, projectId: task.projectId },
    })} />
  </View>;
}

/** Validate the supplied FastTrack context before mounting the explicit repair workflow. */
export function FastTrackRepairSummary({ task, presentation, trace, checkingAuthority, authorityCurrent }: {
  task: CrewTask; presentation?: CrewRepairPresentationSource; trace?: CrewTaskOpenTrace; checkingAuthority?: boolean; authorityCurrent?: () => boolean;
}) {
  const detail = task.detail;
  if (detail?.mode !== 'CONDITIONAL_FT') return null;
  const ctx = detail.repairContext;
  const valid = !!ctx && ctx.mode === 'FAST_TRACK' && [ctx.packageId, ctx.itemId, ctx.bindingId].every(v =>
    typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) &&
    isRepairItemVersion(ctx.itemVersion) && !!ctx.repairPlan?.trim() && !!ctx.checklistVersion?.trim();
  if (!ctx) return <>
    <Text style={typography.titleMd}>Sửa nhanh chưa sẵn sàng</Text>
    <Text>Chưa có ngữ cảnh sửa chữa nhanh hiện hành được máy chủ cung cấp cho nhiệm vụ này.</Text>
    <Text>Chưa có đủ thông tin phân công hạng mục để kiểm tra điều kiện sửa nhanh.</Text>
    <Text>Chỉ có thể thi công khi hệ thống xác nhận đủ điều kiện và quyền xử lý.</Text>
    <Button appearance="warm" variant="secondary" title="Thi công sửa chữa nhanh" disabled onPress={() => {}} />
  </>;
  if (!valid) return <>
    <Text style={typography.titleMd}>Sửa nhanh chưa sẵn sàng</Text>
    <Text>Ngữ cảnh sửa chữa nhanh từ máy chủ không hợp lệ; chưa thể hiển thị như nguồn tác nghiệp.</Text>
    <Text>Chưa có đủ thông tin phân công hạng mục để kiểm tra điều kiện sửa nhanh.</Text>
    <Text>Chỉ có thể thi công khi hệ thống xác nhận đủ điều kiện và quyền xử lý.</Text>
    <Button appearance="warm" variant="secondary" title="Thi công sửa chữa nhanh" disabled onPress={() => {}} />
  </>;
  return <>
    <Text style={typography.titleMd}>Sửa chữa nhanh, có điều kiện</Text>
    <NormalRepairBootstrap task={task} stage="overview" presentation={presentation} checkingAuthority={checkingAuthority} authorityCurrent={authorityCurrent} trace={trace} />
  </>;
}

// PRE_EXECUTION uses FieldInspectionWorkflowRepository.ReadinessAsync on BE.
// These labels explain the receipt; they never grant execution authority.
function repairAssessmentReasonLabel(reason: string): string {
  return fastTrackReason(reason).message;
}

function beforeEvidenceReady(draft: FieldDraft) {
  const captures=draft.captures.filter(c=>c.purpose!=='AFTER');
  return captures.length>0&&captures.every(c=>c.verified&&c.upload?.fileId);
}

function DiscoverySourceButton({ task }: { task: NonNullable<CrewTask['detail']> }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const open = async () => {
    const owner = currentQueueIdentity();
    if (!owner || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const source = await readDelegatedDiscovery(owner, task);
      router.push({ pathname: CREW_FIELD_DISCOVERY, params: { id: source.parentTaskId,
        projectId: source.projectId, observationId: source.id } });
    } catch (error) { setMessage(discoveryError(error)); }
    finally { setBusy(false); }
  };
  return <><Button appearance="warm" variant="secondary" title="Xem ghi nhận hư hỏng nguồn" loading={busy} onPress={open} />
    {message ? <Text accessibilityRole="alert" style={styles.hint}>{message}</Text> : null}</>;
}

function assessmentDraftIssue(draft: FieldDraft): DraftIssue|undefined {
  const [issue]=measurementSubmitFeedback(draft.measurements);
  if(issue)return issue;
  if(!beforeEvidenceReady(draft))return {
    section:'evidence',
    message:draft.captures.some(c=>c.purpose!=='AFTER')
      ?'Tải ảnh trước sửa lên và chờ xác minh.'
      :'Thêm ảnh hiện trạng hoặc ảnh đo kiểm trước sửa.',
  };
}

/** Explicit online repair commands. Legacy repair content remains unmounted. */
export function NormalRepairBootstrap({ task, stage='all', presentation, trace, checkingAuthority = false, authorityCurrent }: {
  task: CrewTask; stage?:'all'|'progress'|'closeout'|'overview'; presentation?: CrewRepairPresentationSource;
  trace?: CrewTaskOpenTrace; checkingAuthority?: boolean; authorityCurrent?: () => boolean;
}) {
  const router = useRouter();
  const result = useRepairBootstrap(task.id, { projectId: task.projectId, presentation: stage === 'overview' ? presentation : undefined, checkingAuthority, authorityCurrent });
  const identity=useCrewIdentity();
  const assessmentBlock=task.detail&&identity.user&&identity.scope?repairExecutionBlock(task.detail,task.etag??'',identity.user.id,'assessment'):'Phiên đội sửa chữa hoặc ngữ cảnh nhiệm vụ chưa hợp lệ.';
  const fastTrack=task.detail?.mode==='CONDITIONAL_FT';
  const supplementAllowed=task.detail?.repairContext?.attempt?.review?.decision==='SUPPLEMENT'&&!!identity.user&&!!identity.scope&&!repairSupplementBlock(task.detail,task.etag??'',identity.user.id);
  const [storedHistory,setHistory]=useState<RepairJournalRecord[]>([]),[storedDraft,setDraft]=useState<FieldDraft|null>(null);
  const [notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false);
  const [showRepairTechnical,setShowRepairTechnical]=useState(false);
  const [historyIdentity,setHistoryIdentity]=useState<ReturnType<typeof currentRepairIdentity>>(null);
  const [assessmentAttempted,setAssessmentAttempted]=useState<ReturnType<typeof currentRepairIdentity>>(null);
  const [confirmation,setConfirmation]=useState<{identity:NonNullable<ReturnType<typeof currentRepairIdentity>>;key:string;kind?:'resolve'}|null>(null);
  const [showRepairSteps,setShowRepairSteps]=useState(false);
  const [showCloseoutEvidence,setShowCloseoutEvidence]=useState(false);
  const [showBeforeEvidence,setShowBeforeEvidence]=useState(false);
  const [signedStarted,setSignedStarted]=useState(false);
  const [signedFinished,setSignedFinished]=useState(false);
  const [signedAssessmentId,setSignedAssessmentId]=useState<string|null>(null);
  const [recoveredAttempt,setRecoveredAttempt]=useState<Awaited<ReturnType<typeof readRecoveredRepairAttempt>> | null>(null);
  const live=currentRepairIdentity(task.projectId,task.id);
  const history=sameRepairIdentity(historyIdentity??{actor:'',scope:'',environment:'',projectId:'',taskId:''},live)?storedHistory:[];
  const draft=sameRepairIdentity(historyIdentity??{actor:'',scope:'',environment:'',projectId:'',taskId:''},live)?storedDraft:null;
  const active=useRef(false),lock=useRef(false);
  const overviewRead = stage === 'overview' && !!presentation;
  const loadSequence = useRef(0);
  const load=useCallback(async(reusePresentation = false)=>{
    if (checkingAuthority || authorityCurrent?.() === false) return;
    const i=currentRepairIdentity(task.projectId,task.id);if(!i)return;
    const generation = ++loadSequence.current;
    const valid = () => active.current && generation === loadSequence.current && authorityCurrent?.() !== false && sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id));
    setLoaded(false);setBusy(false);setSignedStarted(false);setSignedFinished(false);setSignedAssessmentId(null);setHistory([]);setHistoryIdentity(null);setConfirmation(null);setDraft(null);setNotice('');setRecoveredAttempt(null);
    try {
      const rows=overviewRead ? await readRepairHistoryOverview(i,undefined,trace,reusePresentation ? presentation : undefined) : await readRepairHistory(i,undefined,true);
      if(!valid())return;
      setHistoryIdentity(i);setHistory(rows);
      const activeRows=rows.filter(row=>!row.rejectionResolved);
      if(fastTrack&&rows.every(row=>row.rejectionResolved)&&task.detail?.repairContext?.status==='Assigned') {
        try {
          const source=await readCurrentSignedRepairAssessment(i,task.detail,trace);
          if(valid())setSignedAssessmentId(source.assessmentId);
        }catch(error){
          // Only bounded codes are logged; never journal content or user data.
          const code=(error as Error)?.message;
          const stage=(error as {repairDiagStage?:string})?.repairDiagStage;
          console.warn(`[CrewHybridSource] ${code==='offline_repair_predecessor_required'?'predecessor':code==='repair_assessment_source_changed'?'source_changed':'unavailable'}:${['invalid_effect_id','no_reconciled_batch','reg_or_device_mismatch','scope_unconfirmed','op_mismatch','snapshot_binding_mismatch','verified_missing','receipt_missing','outcome_mismatch','multiple_matches'].includes(stage??'')?stage:'none'}`);
        }
      }
      if(!valid())return;
      if(fastTrack&&task.detail?.repairContext?.status==='InProgress'&&!activeRows.length) {
        try {
          await readCurrentSignedFastTrackStart(i,task.detail,true,trace);
          if(valid())setSignedStarted(true);
        }catch{/* Online FINISH requires a current snapshot and signed START receipt. */}
      }
      if(!valid())return;
      if(task.detail&&!activeRows.some(row=>row.operation==='finish')&&
        (fastTrack||activeRows.every(row=>row.operation==='attempt'||row.operation==='supplement'))) {
        try {
          const claim=await readCurrentSignedRepairClaim(i,task.detail,trace);
          if(valid())setSignedFinished(activeRows.some(row=>row.operation==='attempt'||row.operation==='supplement')||claim.itemVersion===task.detail.repairContext?.itemVersion);
        }catch{/* No signed proof: existing online guards remain closed. */}
      }
      if(!valid())return;
      let field: FieldDraft | null = null;
      try {
        field=await readRepairFieldDraft(i);
        if(valid())setDraft(field);
      }catch{
        if(valid())setNotice('Nháp đo kiểm cũ được giữ riêng để đối soát. Lịch sử sửa chữa không bị xóa; không tự nhận nháp phiên cũ.');
      }
      if(!valid())return;
      const submitted = task.detail;
      if ((stage==='closeout'||stage==='all') && submitted?.mode==='NORMAL' && submitted.status==='Submitted' &&
          submitted.repairContext?.status==='InProgress' && isCrewResourceId(submitted.latestSubmissionId) &&
          !submitted.repairContext.attempt && activeRows.every(row=>row.phase==='CONFIRMED' && row.operation!=='attempt' && row.operation!=='supplement') &&
          (field?.command?.phase!=='confirmed' || !field.repairClaim)) {
        try {
          const source=await readRecoveredRepairAttempt(i);
          if(valid()){setRecoveredAttempt(source);setNotice('');}
        }catch(e){if(valid())setNotice(repairErrorMessage(e));}
      }
      if(valid())setLoaded(true);
    }catch(e){if(valid())setNotice(repairErrorMessage(e));}
  },[task.id,task.projectId,task.detail,identity.scope,identity.user?.id,live?.environment,overviewRead,stage,trace,presentation,checkingAuthority,authorityCurrent]);
  useFocusEffect(useCallback(()=>{active.current=true;void load(true);return()=>{active.current=false;++loadSequence.current;};},[load]));
  useEffect(() => { if (loaded && result.status === 'ready') trace?.ready('repair-overview'); }, [loaded,result.status,trace]);
  const pending=history.find(c=>!['CONFIRMED','REJECTED'].includes(c.phase));
  const assessment=history.filter(c=>c.operation==='assessment'&&c.phase==='CONFIRMED').at(-1);
  const signedStartReady=!!historyIdentity&&sameRepairIdentity(historyIdentity,live)&&signedStarted;
  const started=signedStartReady||history.some(c=>c.operation==='start'&&c.phase==='CONFIRMED');
  const finished=history.find(c=>c.operation==='finish'&&c.phase==='CONFIRMED')||(sameRepairIdentity(historyIdentity??{actor:'',scope:'',environment:'',projectId:'',taskId:''},live)&&signedFinished);
  const finishedOnServer=!!task.detail&&!!live&&normalExecutionFinished(task.detail,live.actor);
  const executionFinished=!!finished||finishedOnServer;
  const intake=history.find(c=>c.operation==='attempt'&&c.phase==='CONFIRMED');
  // Current API-080 decision takes precedence over historical intake readiness.
  const currentContext=result.status==='ready'?result.repairContext:null;
  const detail=task.detail;
  const repairChainage=crewTaskChainage(detail,!!live&&!!detail&&!task.isHistory&&detail.assignedToUserId===live.actor&&
    detail.projectId===task.projectId&&detail.id===task.id&&task.etag===`"${detail.version}"`&&!!currentContext&&
    currentContext.itemId===detail.repairContext?.itemId&&currentContext.bindingId===detail.repairContext.bindingId);
  const assessmentPosition=assessment&&currentContext&&detail?.assignmentId===assessment.identity.assignmentId&&
    currentContext.packageId===assessment.identity.packageId&&currentContext.itemId===assessment.identity.itemId&&
    currentContext.bindingId===assessment.identity.bindingId&&currentContext.itemVersion===assessment.receipt?.itemVersion&&
    assessment.payload.fieldFirstStartId===detail.firstStartOriginId
    ? assessment.payload.locationProof as FieldPositionProofInput | null : null;
  const repairChainageComparison=compareCrewChainage(repairChainage,assessmentPosition,repairChainage.pin);
  // Server readback is available across devices; it does not grant mutation authority.
  const serverSubmitted=!!currentContext?.attempt?.attemptId&&!!currentContext.attempt.effectiveSubmissionId;
  const hasSubmittedField=isCrewResourceId(detail?.latestSubmissionId);
  const hasSubmittedCloseout=hasSubmittedField && detail?.status==='Submitted';
  const recoveredSubmissionId=recoveredAttempt && sameRepairIdentity(recoveredAttempt.identity,live) &&
    recoveredAttempt.payload.fieldSubmissionId===detail?.latestSubmissionId && recoveredAttempt.identity.assignmentId===detail.assignmentId &&
    recoveredAttempt.identity.bindingId===currentContext?.bindingId && recoveredAttempt.identity.packageId===currentContext.packageId &&
    recoveredAttempt.identity.itemId===currentContext.itemId && recoveredAttempt.itemVersion===currentContext.itemVersion &&
    currentContext.status==='InProgress' && !currentContext.attempt ? recoveredAttempt.payload.fieldSubmissionId : null;
  const localIntakeReady=!!finished&&draft?.command?.phase==='confirmed'&&!!draft.repairClaim;
  const hasLocalFieldEvidence=!!(draft?.measurements.length||draft?.captures.length);
  const showLocalCloseoutCounts=!serverSubmitted&&(!hasSubmittedField||hasLocalFieldEvidence);
  const preferSubmittedField=hasSubmittedField&&!hasLocalFieldEvidence;
  const fieldEvidenceDisabled=busy||checkingAuthority||(!preferSubmittedField&&!detail?.firstStartOriginId);
  const openFieldEvidence=(submitted: boolean)=>{
    if(busy||checkingAuthority||authorityCurrent?.()===false||!live||!sameRepairIdentity(live,currentRepairIdentity(task.projectId,task.id)))return;
    if(submitted ? !hasSubmittedField : !detail?.firstStartOriginId)return;
    router.push({pathname:CREW_FIELD_REVIEW,params:{id:task.id,projectId:task.projectId,...(submitted?{submitted:'1'}:{})}});
  };
  const finalConfirmed=currentContext?.status==='Confirmed'&&currentContext.finalDecision?.result==='CONFIRMED';
  const pmAccepted=currentContext?.attempt?.review?.decision==='ACCEPT';
  const needsSupplement=currentContext?.status==='CorrectionRequired'||currentContext?.attempt?.review?.decision==='SUPPLEMENT';
  const fastTrackTiming=currentContext?fastTrackTimeReadback(currentContext,task.id,task.detail?.assignmentId):null;
  const closeoutMessage=finalConfirmed?'Đã nghiệm thu. Hạng mục đã có xác nhận cuối từ người có thẩm quyền.':
    needsSupplement?'PM yêu cầu bổ sung hồ sơ. Mở yêu cầu bổ sung để xem nội dung.':
    pmAccepted?(fastTrack?'PM đã chấp nhận hồ sơ. Đây chưa phải xác nhận đóng hạng mục.':'PM đã chấp nhận hồ sơ. Đang chờ xác nhận nghiệm thu cuối.'):
    !currentContext?'Tải lại để xem kết quả đánh giá mới nhất.':
    serverSubmitted||intake?'Đang chờ PM đánh giá.':
    hasSubmittedCloseout?(recoveredSubmissionId||localIntakeReady?'Đã gửi hồ sơ hiện trường. Chờ gửi hồ sơ hoàn tất cho quản lý.':
      loaded?'Đã gửi hồ sơ hiện trường. Cần đối soát trước khi gửi hồ sơ hoàn tất.':'Đã gửi hồ sơ hiện trường. Đang đối chiếu điều kiện gửi hồ sơ hoàn tất.'):
    executionFinished?'Đã kết thúc thi công. Cần gửi hồ sơ để quản lý đánh giá.':'Chưa kết thúc thi công.';
  const activeHistory=history.filter(c=>!c.rejectionResolved);
  const rejectedCommand=activeHistory.find(c=>c.phase==='REJECTED');
  const rejected=!!rejectedCommand;
  const signedAssessment=!!signedAssessmentId&&!!historyIdentity&&sameRepairIdentity(historyIdentity,live);
  const hybrid=fastTrack&&!assessment&&(signedAssessment||!!started);
  const ready=assessment?.receipt?.data.readiness==='READY'||signedAssessment;
  const delegated=!!task.detail?.fieldDiscoveryId;
  const assessmentChanged=!delegated&&!!assessment&&!!draft&&!repairAssessmentMatchesDraft(assessment.payload,draft);
  const incomplete=assessment?.receipt?.data.readiness==='INCOMPLETE';
  const assessmentReasons=Array.isArray(assessment?.receipt?.data.missingReasons)
    ? [...new Set(assessment.receipt.data.missingReasons.filter((r):r is string=>typeof r==='string').map(repairAssessmentReasonLabel))] : [];
  const sourceReady=!!historyIdentity&&sameRepairIdentity(historyIdentity,live)&&(delegated||!!draft?.measurements.length&&beforeEvidenceReady(draft));
  const assessmentDisabled=busy||!loaded||!!assessmentBlock||!!pending||rejected||activeHistory.some(c=>c.operation!=='assessment')||
    result.status!=='ready'||result.repairContext?.status!=='Assigned';
  const showAssessmentSubmit=!signedAssessment&&(sourceReady||(fastTrack&&!!draft&&!!historyIdentity&&sameRepairIdentity(historyIdentity,live)))&&(!ready||assessmentChanged)&&!started&&!executionFinished;
  const assessmentIssue=!delegated&&fastTrack&&draft&&showAssessmentSubmit&&!assessmentDisabled&&assessmentAttempted&&sameRepairIdentity(assessmentAttempted,live)
    ?assessmentDraftIssue(draft):undefined;
  const issueSample=assessmentIssue?.sampleId?draft?.measurements.find(m=>m.sampleId===assessmentIssue.sampleId):undefined;
  const openAssessmentIssue=(issue:DraftIssue)=>{
    if(assessmentDisabled||!historyIdentity||!sameRepairIdentity(historyIdentity,currentRepairIdentity(task.projectId,task.id)))return;
    router.push({pathname:CREW_FIELD_REVIEW,params:{id:task.id,projectId:task.projectId,section:issue.section,validation:'assessment',
      ...(issue.sampleId?{sampleId:issue.sampleId}:{})}});
  };
  const run=async(action:'assessment'|'start'|'finish'|'claim'|'attempt'|'replay'|'resolve')=>{
    if(checkingAuthority||authorityCurrent?.()===false||lock.current)return;const i=currentRepairIdentity(task.projectId,task.id);if(!i)return;
    if(action==='attempt'&&(!loaded||!!pending||rejected||!!intake||serverSubmitted||(!localIntakeReady&&!recoveredSubmissionId)))return;
    if(action==='assessment'&&fastTrack&&(!showAssessmentSubmit||assessmentDisabled||!historyIdentity||!sameRepairIdentity(historyIdentity,i)))return;
    if(action==='replay'&&(!confirmation||confirmation.key!==pending?.key||!sameRepairIdentity(confirmation.identity,i)))return;
    if(action==='resolve'&&(!confirmation||confirmation.kind!=='resolve'||confirmation.key!==rejectedCommand?.key||!sameRepairIdentity(confirmation.identity,i)))return;
    setConfirmation(null);
    lock.current=true;setBusy(true);setNotice('');
    try {
      if(action==='resolve'){await resolveRepairRejection(i,rejectedCommand!.key);if(active.current&&sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id)))setNotice('Đã đối chiếu điều kiện và ghi nhận xác nhận của bạn. Có thể chuẩn bị lại thao tác phù hợp; lệnh cũ được giữ nguyên.');return;}
      if(action==='claim') {
        const field=await prepareFieldRepairClaim(i);
        if(active.current&&sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id))){setDraft(field);router.push({pathname:'/(crew)/viewfinder',params:{id:task.id,projectId:task.projectId,mode:'AFTER'}});}
        return;
      }
      let command:RepairJournalRecord|undefined;
      if(action==='assessment') {
        const field=delegated?null:await readRepairFieldDraft(i);
        if(fastTrack&&field){
          if(!active.current||!sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id)))return;
          if(assessmentDraftIssue(field)){
            setDraft(field);setAssessmentAttempted(i);
            return;
          }
          setAssessmentAttempted(null);
        }
        command=await prepareRepairAssessment(i,field);
      }else{
        command=action==='replay'?pending:action==='start'?await prepareRepairStart(i):action==='finish'?await prepareRepairFinish(i):
          recoveredSubmissionId?await prepareRecoveredRepairAttempt(i,recoveredSubmissionId):await prepareRepairAttempt(i);
      }
      if(!command)throw Error('repair_command_missing');
      const receipt=await dispatchRepair(i,command.key);
      if(active.current&&sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id))&&receipt.phase==='CONFIRMED'&&action==='start'){
        setShowRepairSteps(false);setShowBeforeEvidence(false);
      }
      if(active.current&&sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id)))setNotice(receipt.phase==='CONFIRMED'?'Đã lưu biên nhận máy chủ và đối chiếu hạng mục.':'Lệnh chưa được xác nhận; giữ nguyên để đối soát.');
    }catch(e){if(active.current&&sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id)))setNotice(repairErrorMessage(e));}
    finally{
      lock.current=false;
      if(active.current&&sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id))){
        setBusy(false);
        try{
          const rows=await readRepairHistory(i,undefined,true);
          if(active.current&&sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id)))setHistory(rows);
          const field=await readRepairFieldDraft(i).catch(()=>null);
          if(active.current&&sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id)))setDraft(field);
        }catch{/* Keep the error and disable new commands on failed reload. */if(active.current&&sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id))){setLoaded(false);}}
        if(active.current&&sameRepairIdentity(i,currentRepairIdentity(task.projectId,task.id)))void result.reload();
      }
    }
  };
  const renderHistory=(rows:RepairJournalRecord[],detailed:boolean)=>rows.map(c=><Card key={c.key} style={styles.card}>
      <Text style={styles.body}>{{assessment:'Đánh giá',start:'Bắt đầu',finish:'Kết thúc thi công',attempt:'Nộp hồ sơ',supplement:'Bổ sung'}[c.operation]}: {{PREPARED:'Đã lưu lệnh',PENDING:'Đang chờ xác nhận',IN_FLIGHT:'Đang gửi',UNKNOWN_OUTCOME:'Chưa rõ kết quả',ACKNOWLEDGED:'Đã ghi nhận',CONFIRMED:'Đã đối soát',REJECTED:'Bị từ chối'}[c.phase] ?? 'Cần đối soát'}</Text>
      {c.receipt && detailed ? <CrewTechnicalDetails rows={[
        ['Mã biên nhận', String(c.receipt.data.id ?? c.receipt.data.attemptId ?? '')],
        ...(Array.isArray(c.receipt.data.missingReasons) && c.receipt.data.missingReasons.length
          ? [['Mã thông tin còn thiếu', c.receipt.data.missingReasons.join(', ')] as const] : []),
      ]}/> : null}
      {c.phase==='REJECTED'&&c.rejectionResolved?<Text>Đã giải quyết bằng chứng từ chối; lệnh gốc được giữ trong lịch sử.</Text>:null}
      {c.phase==='REJECTED'&&!c.rejectionResolved?<Text>Máy chủ đã từ chối thao tác. Lịch sử được giữ nguyên; cần kiểm tra quyền và điều kiện trước khi tiếp tục.</Text>:null}
    </Card>);
  const workSubmitted = !needsSupplement && (!!intake || serverSubmitted || pmAccepted || finalConfirmed);
  const workStep = workSubmitted || executionFinished || hasSubmittedCloseout || needsSupplement ? 5 : started ? 4 : ready || assessment || sourceReady ? 3 : draft?.measurements.length || draft?.captures.length ? 2 : 1;
  return <View style={{ gap: spacing.sm }}>
    {(stage==='progress'||stage==='closeout') && <View style={{gap:14,marginBottom:spacing.sm}}>
      <PointOverview key={task.id} reviews={[
          {title:'Vị trí hiện trường',detail:[task.route_code,task.chainage,task.section_name].filter(Boolean).join(' · ') || task.title || 'Hiện trường'},
          {title:'Số đo và ảnh trước sửa',detail:delegated ? 'Sử dụng hồ sơ ghi nhận nguồn.' : 'Hồ sơ đo kiểm tại hiện trường',content:<RepairFieldSummary draft={draft}/>},
          {title:'Đánh giá trước sửa',detail:assessmentReasons.join('\n') || (fastTrack ? 'Đã chuyển sang thi công Fast Track.' : 'Đã chuyển sang thi công theo kế hoạch.')},
          {title:'Thi công',detail:closeoutMessage},
          {title:'Ảnh sau và hồ sơ hoàn tất',detail:closeoutMessage,content:<RepairFieldSummary draft={draft}/>},
        ]} step={loaded || workSubmitted ? workStep : 0} finished={workSubmitted} complete={workSubmitted}
        location={task.chainage || task.route_code || (fastTrack ? 'Fast Track' : 'Theo kế hoạch')}
        title={task.title || 'Nhiệm vụ hiện trường'} subtitle={[task.chainage && task.route_code,task.section_name].filter(Boolean).join(' · ')}
        code={<DisplayCodeText value={task.wo_code || task.id} label={crewTaskDisplayCode(task)} style={{...typography.labelSm,color:colors.surface}} />}
        status={<CrewTaskStatus status={task.detail?.status ?? task.status} label={fieldTaskStatusLabel(task.detail?.status ?? task.status)}/>} />
    </View>}
    <View style={styles.sectionHeading}><Text style={[styles.detailHeading,styles.flex]}>{stage==='closeout'?'Hồ sơ sau thi công':stage==='progress'?'Các mốc thi công':fastTrack?'Sửa chữa nhanh':'Sửa chữa theo kế hoạch'}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Tải lại ngữ cảnh sửa chữa" accessibilityState={{disabled:checkingAuthority||busy||result.status==='loading',busy:busy||result.status==='loading'}} disabled={checkingAuthority||busy||result.status==='loading'} style={styles.refreshButton} onPress={()=>{void result.reload();void load();}}>
        {busy||result.status==='loading'?<ActivityIndicator size="small" color={colors.brandGold}/>:<MaterialIcons name="refresh" size={24} color={colors.brandGold}/>}</Pressable>
    </View>
    {supplementAllowed?<Button appearance="warm" variant="primary" title="Xem yêu cầu bổ sung" disabled={checkingAuthority} onPress={()=>router.push({pathname:'/(crew)/repair-correction',params:{id:task.id,projectId:task.projectId}})}/>:null}
    {stage!=='overview'&&stage!=='closeout'?<Card style={[styles.repairStepCard,started&&!executionFinished&&styles.repairActiveCard]}>
      <View style={styles.sectionHeading}>
        <View style={styles.flex}><Text style={styles.hint}>Bước hiện tại</Text><Text style={styles.progressTitle}>{executionFinished?'Hồ sơ sau thi công':!loaded?'Đang đọc tiến trình…':started?'Đang thi công':assessmentChanged?'Cần gửi lại đánh giá':ready?(task.detail?.mode==='CONDITIONAL_FT'?'Kiểm tra điều kiện sửa nhanh':'Sẵn sàng thi công'):incomplete?'Cần bổ sung đánh giá':sourceReady?'Đánh giá trước sửa':'Chuẩn bị số đo và ảnh'}</Text></View>
        <MaterialIcons name={executionFinished?'task-alt':started?'construction':'assignment'} size={22} color={started&&!executionFinished?'#1D4ED8':colors.secondary}/>
      </View>
      <Text style={styles.hint}>{executionFinished?closeoutMessage:!loaded?'Chờ đối chiếu dữ liệu đã lưu.':started?(fastTrack&&!delegated?'Khi sửa xong, ghi nhận kết thúc tại đây hoặc ký ở Nhiệm vụ offline nếu bản lưu đủ điều kiện.':'Chỉ kết thúc khi công việc tại hiện trường đã hoàn tất.'):assessmentChanged?'Nháp đã thay đổi. Gửi lại đánh giá để máy chủ kiểm tra số đo, ảnh và vị trí mới.':signedAssessment?'Đánh giá đã đồng bộ. Có thể bắt đầu khi có mạng hoặc ký ở Nhiệm vụ offline nếu bản lưu đủ điều kiện.':ready?(fastTrack?'Đã có đánh giá. Kiểm tra điều kiện bên dưới; chỉ bắt đầu khi máy chủ xác nhận đủ điều kiện.':'Đánh giá đã đủ thông tin. Có thể bắt đầu khi sẵn sàng tại hiện trường.'):incomplete?'Bổ sung mục còn thiếu rồi gửi đánh giá lại.':fastTrack?'Gửi đánh giá để máy chủ kiểm tra hồ sơ hiện trường.':sourceReady?'Số đo và ảnh đã sẵn sàng để gửi đánh giá.':'Lưu số đo và tải ảnh trước sửa để tiếp tục.'}</Text>
      <CrewPressable accessibilityRole="button" accessibilityLabel={showRepairSteps?'Thu gọn các bước':'Xem các bước'} accessibilityState={{expanded:showRepairSteps}} onPress={()=>setShowRepairSteps(v=>!v)} style={[styles.repairDisclosure,styles.progressDisclosure]}>
        <Text style={typography.labelLg}>{showRepairSteps?'Thu gọn các bước':'Xem các bước'}</Text><MaterialIcons name={showRepairSteps?'expand-less':'expand-more'} size={22} color={colors.secondary}/>
      </CrewPressable>
      {showRepairSteps?[
        {title:'Vị trí hiện trường',done:workStep>1,detail:task.chainage || task.route_code || task.title},
        {title:'Số đo và ảnh trước sửa',done:sourceReady||signedAssessment||!!assessment||!!started||executionFinished,detail:delegated?'Dùng số đo và ảnh đã xác minh từ ghi nhận nguồn.':'Lưu số đo, tải ảnh trước sửa và chờ xác minh.'},
        {title:'Đánh giá trước sửa',done:(ready&&!assessmentChanged)||!!started||executionFinished,detail:assessment&&!ready?'Cần bổ sung theo kết quả đánh giá.':'Máy chủ kiểm tra điều kiện trước khi thi công.'},
        {title:'Thi công',done:executionFinished,detail:started&&!executionFinished?'Đã bắt đầu. Bấm kết thúc khi sửa xong.':'Bắt đầu khi sẵn sàng, kết thúc khi đã sửa xong.'},
        {title:'Ảnh sau và hồ sơ hoàn tất',done:workSubmitted,detail:'Chụp ảnh sau sửa rồi nộp hồ sơ cho quản lý.'},
      ].map((step,index)=><View key={step.title} style={styles.repairStepRow}>
        <View style={[styles.repairStepNumber,step.done&&styles.repairStepDone]}>
          {step.done?<MaterialIcons name="check" size={18} color={colors.surface}/>:<Text style={styles.hint}>{index+1}</Text>}
        </View>
        <View style={styles.flex}><Text style={typography.labelLg}>{step.title}{step.done?' · Đã xong':''}</Text><Text style={styles.hint}>{step.detail}</Text></View>
      </View>):null}
    </Card>:null}
    <View style={stage==='progress'?styles.progressWork:undefined}>
    {stage==='progress'&&started?<Pressable accessibilityRole="button" accessibilityLabel="Hồ sơ trước sửa" accessibilityState={{expanded:showBeforeEvidence}} style={styles.repairDisclosure} onPress={()=>setShowBeforeEvidence(v=>!v)}><MaterialIcons name="fact-check" size={22} color={colors.secondary}/><Text style={[typography.labelLg,styles.flex]}>Hồ sơ trước sửa</Text><MaterialIcons name={showBeforeEvidence?'expand-less':'expand-more'} size={22} color={colors.secondary}/></Pressable>:stage==='progress'?<Text style={styles.detailHeading}>Hồ sơ trước sửa</Text>:null}
    {stage==='overview' && result.repairContext ? <>
      <View style={styles.overviewLinks}>
        {([
          {title:'Theo dõi thi công',icon:'construction',path:'/(crew)/progress'},
          {title:'Hồ sơ hoàn tất thi công',icon:'task-alt',path:'/(crew)/complete'},
          ...(!fastTrack?[{title:'Kiểm tra yêu cầu bổ sung sửa chữa',icon:'playlist-add-check',path:'/(crew)/repair-correction'}] as const:[]),
        ] as const).map(link=><CrewPressable key={link.path} accessibilityRole="button" accessibilityLabel={link.title} disabled={checkingAuthority} style={({pressed})=>[styles.overviewLink,pressed&&styles.linkPressed]} onPress={()=>router.push({pathname:link.path,params:{id:task.id,projectId:task.projectId}})}>
          <MaterialIcons name={link.icon} size={22} color={colors.brandGold}/><Text style={[styles.body,styles.flex]}>{link.title}</Text><MaterialIcons name="chevron-right" size={22} color={colors.secondary}/>
        </CrewPressable>)}
      </View>
    </> : null}
    {result.status === 'loading' ? <Text>Đang đọc ngữ cảnh từ máy chủ…</Text> : null}
    {result.status === 'error' ? <Text>Không xác nhận được ngữ cảnh sửa chữa. Vui lòng tải lại.</Text> : null}
    {result.status === 'ready' && !result.repairContext ? <Text>Chưa có hạng mục sửa chữa được liên kết hợp lệ với nhiệm vụ này. Các thao tác sửa chữa chưa khả dụng.</Text> : null}
    {stage!=='closeout'&&stage!=='overview'?<>
    <CrewChainageCard view={repairChainage} comparison={!started&&!executionFinished?repairChainageComparison:null}/>
    {(!started||stage!=='progress'||showBeforeEvidence||preferSubmittedField)?<>
    <CrewPressable accessibilityRole="button" accessibilityLabel="Số đo / ảnh hiện trường"
      accessibilityHint="Mở số đo, vị trí và ảnh của nhiệm vụ này"
      accessibilityState={{disabled:fieldEvidenceDisabled}}
      disabled={fieldEvidenceDisabled}
      style={({pressed})=>[styles.fieldEvidenceLink,pressed&&styles.linkPressed,fieldEvidenceDisabled&&styles.fieldEvidenceDisabled]}
      onPress={()=>openFieldEvidence(preferSubmittedField)}>
      <View style={styles.fieldEvidenceIcon}><MaterialIcons name="perm-media" size={24} color={colors.brandGold}/></View>
      <View style={styles.flex}>
        <Text style={styles.fieldEvidenceTitle}>Số đo / ảnh hiện trường</Text>
        {preferSubmittedField
          ? <Text style={styles.fieldEvidenceHint}>Ảnh đã gửi nằm trong hồ sơ hiện trường.</Text>
          : <Text style={styles.fieldEvidenceHint}>{`Bản lưu trên máy · ${draft?.measurements.length??0} số đo đã lưu · ${draft?.captures.filter(c=>c.purpose!=='AFTER'&&c.verified&&c.upload?.fileId).length??0} ảnh đã xác minh`}</Text>}
      </View>
      <MaterialIcons name="chevron-right" size={24} color={colors.secondary}/>
    </CrewPressable>
    </>:null}
    {assessmentBlock&&!started&&!executionFinished?<View style={styles.repairNotice}><MaterialIcons name="info-outline" size={18} color={colors.secondary}/><Text style={[styles.hint,styles.flex]}>{assessmentBlock}</Text></View>:null}
    {assessmentChanged&&!started&&!executionFinished?<Text accessibilityRole="alert" style={styles.hint}>Số đo, ảnh hoặc vị trí đã thay đổi trong nháp. Đánh giá cũ chưa bao gồm thay đổi này; cần gửi lại để máy chủ kiểm tra trước khi thi công.</Text>:null}
    {assessmentIssue?<View style={styles.assessmentNotice}>
      <MaterialIcons name="error-outline" size={20} color={colors.error}/>
      <View style={[styles.flex,styles.assessmentNoticeContent]}>
        {issueSample?<Text style={styles.fieldEvidenceTitle}>{measurementNames[issueSample.type]??'Số đo thực tế'}</Text>:null}
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {assessmentIssue.message}
        </Text>
        <Button appearance="warm" variant="text" style={styles.assessmentFixAction} title={assessmentIssue.section==='evidence'?'Mở ảnh bằng chứng':'Mở số đo'} onPress={()=>openAssessmentIssue(assessmentIssue)}/>
      </View>
    </View>:null}
    {showAssessmentSubmit?<Button appearance="warm" variant="primary" title={assessment?'Gửi lại đánh giá trước sửa':'Gửi đánh giá trước sửa'} disabled={assessmentDisabled} onPress={()=>void run('assessment')}/>:null}
    </>:null}
    {renderHistory(history.filter(c=>c.phase!=='CONFIRMED'),false)}
    {stage!=='closeout'&&stage!=='overview'?<>
    {assessment&&!ready?<View style={styles.repairNotice}><MaterialIcons name="info-outline" size={20} color={colors.secondary}/><View style={[styles.flex,{gap:spacing.sm}]}><Text style={typography.labelLg}>Đánh giá cần bổ sung</Text>{assessmentReasons.length?assessmentReasons.map(reason=><Text key={reason} style={styles.body}>{reason}</Text>):<Text style={styles.body}>Chưa có lý do cụ thể. Tải lại để kiểm tra.</Text>}<Button appearance="warm" variant="text" title="Mở hồ sơ để bổ sung" disabled={busy} onPress={()=>router.push({pathname:'/(crew)/field-review',params:{id:task.id,projectId:task.projectId}})}/></View></View>:null}
    {fastTrack?<View style={styles.eligibilitySection}><CrewFastTrackEligibility key={JSON.stringify([task.projectId,task.id,result.itemVersion,assessment?.key,signedAssessmentId])} projectId={task.projectId} taskId={task.id}/><Text style={styles.hint}>Chỉ mở thi công khi máy chủ xác nhận đủ điều kiện.</Text></View>:null}
    {ready&&!assessmentChanged&&!started&&!executionFinished?<Button appearance="warm" variant="primary" title={hybrid?'Bắt đầu thi công khi có mạng':'Bắt đầu thi công'} disabled={busy||!loaded||(!draft&&!signedAssessment&&!delegated)||!ready||!!pending||rejected||!!started||activeHistory.some(c=>c.operation==='start')||result.status!=='ready'||result.repairContext?.status!=='Assigned'} onPress={()=>void run('start')}/>:null}
    </>:null}
    {rejectedCommand?<View><Text>Thao tác bị từ chối. Cần đọc lại điều kiện hiện hành và xác nhận giải quyết lệnh cũ trước khi chuẩn bị lệnh mới. Lệnh chưa rõ kết quả không dùng cách này.</Text><Button appearance="warm" variant="secondary" title="Kiểm tra để chuẩn bị lại thao tác bị từ chối" disabled={busy||!loaded} onPress={()=>{const i=currentRepairIdentity(task.projectId,task.id);if(i)setConfirmation({identity:i,key:rejectedCommand.key,kind:'resolve'});}}/></View>:null}
    {pending?<><Text>Chưa xác nhận được kết quả. Chỉ đối soát/gửi lại đúng lệnh đã lưu.</Text><Button appearance="warm" variant="secondary" title="Đối soát / gửi lại lệnh đã lưu" disabled={busy||!loaded} onPress={()=>{const i=currentRepairIdentity(task.projectId,task.id);if(i&&pending)setConfirmation({identity:i,key:pending.key});}}/></>:null}
    {confirmation&&sameRepairIdentity(confirmation.identity,live)?<View>
      {confirmation.kind==='resolve'?<><Text accessibilityRole="alert">Xác nhận kiểm tra bằng chứng từ chối ở lần gửi đầu, quyền, liên kết và phiên bản hiện tại. Thao tác này không gửi lệnh sửa chữa; lịch sử cũ được giữ nguyên.</Text><Button appearance="warm" variant="secondary" title="Xác nhận giải quyết lệnh bị từ chối" disabled={busy||!loaded} onPress={()=>void run('resolve')}/></>:<>
      <Text accessibilityRole="alert">Đối soát có thể gửi lại đúng lệnh đã lưu. Nếu máy chủ chưa ghi lệnh, thao tác này có thể thực thi lần đầu. Nội dung, khóa chống trùng và phiên bản gốc được giữ nguyên.</Text>
      <Button appearance="warm" variant="secondary" title="Xác nhận đối soát lệnh gốc" disabled={busy||!loaded} onPress={()=>void run('replay')}/>
      </>}
      <Button appearance="warm" variant="secondary" title="Hủy đối soát" disabled={busy} onPress={()=>setConfirmation(null)}/>
    </View>:null}
    {stage!=='closeout'&&stage!=='overview'?<>
    {started&&!executionFinished?<Button appearance="warm" variant="primary" title={fastTrack?'Kết thúc thi công khi có mạng':'Kết thúc thi công'} disabled={busy||!loaded||!started||executionFinished||!!pending||rejected||activeHistory.some(c=>c.operation==='finish')||result.status!=='ready'||result.repairContext?.status!=='InProgress'} onPress={()=>void run('finish')}/>:null}
    </>:null}
    {stage!=='progress'&&stage!=='overview'?<>
    <Card style={styles.repairWorkCard}>
    <View style={styles.closeoutHeading}><View style={[styles.closeoutIcon,{backgroundColor:colors.accentSubtle}]}><MaterialIcons name={finalConfirmed?'verified':needsSupplement?'edit-note':pmAccepted?'check-circle':serverSubmitted||intake||hasSubmittedCloseout?'upload-file':'construction'} size={24} color={needsSupplement?colors.error:finalConfirmed||pmAccepted?colors.success:colors.primaryDark}/></View><Text style={[styles.progressTitle,styles.flex]}>{finalConfirmed?'Đã nghiệm thu cuối':needsSupplement?'Cần bổ sung':pmAccepted?'PM đã đánh giá':serverSubmitted||intake?'Đã nộp cho quản lý đánh giá':hasSubmittedCloseout?'Đã gửi hồ sơ hiện trường':draft?.repairClaim?'Hoàn thiện ảnh sau sửa':'Thêm ảnh sau sửa'}</Text></View>
    <Text style={styles.hint}>{closeoutMessage}</Text>
    {stage==='closeout'&&currentContext?<CrewRepairExecutionReadback embedded showTechnicalDetails={false} context={currentContext} taskId={task.id} assignmentId={task.detail?.assignmentId}/>:null}
    {!finalConfirmed&&!pmAccepted&&!serverSubmitted&&!hasSubmittedCloseout?<>
    {!finished?<Text style={styles.hint}>{finishedOnServer?'Các bước thi công đã được máy chủ xác nhận. Tiếp tục gửi hồ sơ tại mục Đồng bộ.':'Ảnh sau sửa sẽ mở khi kết thúc thi công.'}</Text>:!intake&&!draft?.command&&!draft?.repairClaim?<Button appearance="warm" variant="primary" title="Chụp ảnh sau sửa" disabled={busy||!loaded||!finished||!!pending||rejected||!!intake||!!draft?.command} onPress={()=>void run('claim')}/>:null}
    </>:null}
    {finishedOnServer&&!finished&&!serverSubmitted&&!hasSubmittedCloseout?<Button appearance="warm" title="Mở hàng đợi đồng bộ" variant="primary" disabled={busy}
      onPress={()=>router.push({pathname:CREW_SYNC_DETAILS,params:{section:'queue'}})}/>:null}
    {draft?.repairClaim&&!intake&&!serverSubmitted?<Button appearance="warm" variant={draft.command?.phase==='confirmed'?'text':'primary'} title="Mở ảnh và hồ sơ" disabled={busy} onPress={()=>router.push({pathname:'/(crew)/field-review',params:{id:task.id,projectId:task.projectId}})}/>:null}
    {!finalConfirmed&&!pmAccepted&&!serverSubmitted?<>
    {(localIntakeReady||recoveredSubmissionId)&&!intake?<Button appearance="warm" variant="primary" title="Gửi hồ sơ hoàn tất" disabled={busy||!loaded||checkingAuthority||!!pending||rejected} onPress={()=>void run('attempt')}/>:null}
    </>:null}
    </Card>
    </>:null}
    {stage!=='closeout'&&fastTrackTiming&&currentContext?<CrewRepairExecutionReadback
      variant={stage==='overview'?'summary':'collapsible'}
      onOpenDetails={stage==='overview'?()=>router.push({pathname:CREW_EXECUTION_TIMELINE,params:{id:task.id,projectId:task.projectId}}):undefined}
      context={currentContext} taskId={task.id} assignmentId={task.detail?.assignmentId}/>:null}
    {stage==='closeout'?<View style={styles.repairWorkCard}>
      <View style={styles.closeoutHeading}><Text style={[typography.titleMd,styles.flex]}>Số đo và ảnh</Text>{showLocalCloseoutCounts?<View style={styles.closeoutStorage}><MaterialIcons name="save" size={16} color={colors.secondary}/><Text style={styles.hint}>Trên máy</Text></View>:null}</View>
      {showLocalCloseoutCounts?<>
        <View style={styles.closeoutStats}>{[
          {label:'Số đo',name:'Số đo',icon:'straighten' as const,value:draft?.measurements.length??0,detail:'mục trong bản lưu'},
          {label:'Ảnh trước',name:'Ảnh trước sửa',icon:'photo-library' as const,value:draft?.captures.filter(c=>c.purpose==='BEFORE'&&c.verified&&c.upload?.fileId).length??0,detail:'ảnh đã xác minh trong bản lưu'},
          {label:'Ảnh sau',name:'Ảnh sau sửa',icon:'add-photo-alternate' as const,value:draft?.captures.filter(c=>c.purpose==='AFTER'&&c.verified&&c.upload?.fileId).length??0,detail:'ảnh đã xác minh trong bản lưu'},
        ].map(stat=><View key={stat.label} accessible accessibilityLabel={`${stat.name}: ${stat.value} ${stat.detail}`} style={styles.closeoutStat}>
          <View style={styles.closeoutStatValue}><MaterialIcons name={stat.icon} size={20} color={colors.primaryDark}/><Text style={styles.closeoutCount}>{stat.value}</Text></View>
          <Text style={styles.closeoutStatLabel}>{stat.label}</Text>
        </View>)}</View>
        <Text style={styles.hint}>Số đếm chỉ gồm ảnh đã xác minh trong bản lưu trên máy.</Text>
        <CrewPressable accessibilityRole="button" accessibilityLabel="Chi tiết bản lưu số đo và ảnh" accessibilityState={{expanded:showCloseoutEvidence}} style={({pressed})=>[styles.repairDisclosure,styles.progressDisclosure,pressed&&styles.detailLinkPressed]} onPress={()=>setShowCloseoutEvidence(v=>!v)}><MaterialIcons name="inventory-2" size={20} color={colors.secondary}/><Text style={[styles.progressTitle,styles.flex]}>Chi tiết bản lưu</Text><MaterialIcons name={showCloseoutEvidence?'expand-less':'expand-more'} size={22} color={colors.secondary}/></CrewPressable>
        {showCloseoutEvidence?<RepairFieldSummary draft={draft}/>:null}
      </>:null}
      {(!hasSubmittedField||showLocalCloseoutCounts)?<Button appearance="warm" variant="secondary" icon={<MaterialIcons name="perm-media" size={20} color={colors.primaryDark}/>} title={hasSubmittedField?'Xem bản lưu trên máy':'Xem số đo và ảnh'} disabled={busy||checkingAuthority||!detail?.firstStartOriginId} onPress={()=>openFieldEvidence(false)}/>:null}
      {hasSubmittedField?<Button appearance="warm" variant="secondary" icon={<MaterialIcons name="description" size={20} color={colors.primaryDark}/>} title="Xem hồ sơ đã gửi" disabled={busy||checkingAuthority}
        onPress={()=>openFieldEvidence(true)}/>:null}
    </View>:null}
    {stage==='progress'&&executionFinished?<Button appearance="warm" variant="secondary" title="Mở hồ sơ sau thi công" onPress={()=>router.push({pathname:'/(crew)/complete',params:{id:task.id,projectId:task.projectId}})}/>:null}
    {stage==='closeout'&&!executionFinished&&!serverSubmitted?<Button appearance="warm" style={styles.compactAction} variant="secondary" title="Xem các mốc thi công" onPress={()=>router.push({pathname:'/(crew)/progress',params:{id:task.id,projectId:task.projectId}})}/>:null}
    {notice&&notice!=='Đã lưu biên nhận máy chủ và đối chiếu hạng mục.'?<View style={styles.repairNotice}><MaterialIcons name="info-outline" size={20} color={colors.secondary}/><Text style={[styles.hint,styles.flex]} accessibilityLiveRegion="polite">{notice}</Text></View>:null}
    </View>
    {result.repairContext ? <>
      {stage==='overview'?<View style={styles.overviewPlan}><Text style={typography.labelLg}>Phương án xử lý</Text><Text style={styles.body}>{crewRepairPlanLabel(result.repairContext.repairPlan)}</Text></View>:null}
      <Button appearance="warm" style={styles.repairTechnicalLink} variant="text" icon={<MaterialIcons name={showRepairTechnical?'expand-less':'history'} size={20} color={colors.secondary}/>} title={showRepairTechnical?'Thu gọn thông tin':stage==='closeout'?'Phương án và lịch sử':'Xem lịch sử và thông tin kỹ thuật'} onPress={()=>setShowRepairTechnical(v=>!v)}/>
      {showRepairTechnical ? <View style={styles.technicalPanel}>
        {stage!=='overview'?<View style={styles.repairPlan}><Text style={typography.labelLg}>Phương án xử lý</Text><Text style={styles.body}>{crewRepairPlanLabel(result.repairContext.repairPlan)}</Text></View>:null}
        {renderHistory(history,true)}
        {notice==='Đã lưu biên nhận máy chủ và đối chiếu hạng mục.'?<Text style={styles.hint} accessibilityLiveRegion="polite">{notice}</Text>:null}
        <View style={styles.technicalHeading}><MaterialIcons name="link" size={20} color="#1D4ED8"/><Text style={typography.labelLg}>Thông tin liên kết</Text></View>
        <View style={styles.technicalStatus}><MaterialIcons name="info-outline" size={18} color="#1D4ED8"/><Text style={styles.technicalStatusText}>{({Assigned:'Đã phân công',InProgress:'Đang thi công',Confirmed:'Đã xác nhận'} as Record<string,string>)[result.repairContext.status]??'Đã đọc trạng thái từ máy chủ'}</Text></View>
        <CrewTechnicalDetails rows={[
          ['Hạng mục',result.repairContext.itemId],
          ['Liên kết phân công',result.repairContext.bindingId],
          ['Phiên bản hạng mục',result.itemVersion ?? 'Chưa có phiên bản'],
          ['Phiên bản bộ kiểm tra',result.repairContext.checklistVersion ?? 'Chưa có phiên bản'],
        ]}/>
      </View> : null}
    </> : null}


  </View>;
}

/** Read-only summary of the already scoped FIELD source; never a readiness gate. */
export function RepairFieldSummary({draft}:{draft:FieldDraft|null}) {
  const before=draft?.captures.filter(c=>c.purpose==='BEFORE'&&c.verified&&c.upload?.fileId).length??0;
  const after=draft?.captures.filter(c=>c.purpose==='AFTER'&&c.verified&&c.upload?.fileId).length??0;
  return <View style={{gap:spacing.sm}}>
      <Text style={styles.progressTitle}>Số đo và ảnh</Text>
      <Text style={styles.hint}>Bản lưu trên thiết bị; chưa thay cho hồ sơ được máy chủ tiếp nhận.</Text>
      {draft?.measurements.length?draft.measurements.map(m=><View key={m.sampleId}>
        <Text style={styles.body}>{({Area:'Diện tích hư hại',SlabFaultingHeight:'Độ chênh tấm',ShoulderErosionExtent:'Kích thước xói lở',DepressionLength:'Chiều dài chỗ lõm',DepressionWidth:'Chiều rộng chỗ lõm',DepressionDepth:'Độ sâu chỗ lõm'} as Record<string,string>)[m.type]??'Số đo hiện trường'}: {m.state==='KNOWN'&&typeof m.value==='number'&&Number.isFinite(m.value)&&m.unit?`${m.value} ${m.unit}`:m.unknownReason||'Chưa có giá trị và đơn vị được xác nhận'}</Text>
      </View>):<Text style={styles.body}>Chưa có số đo trong hồ sơ đo kiểm hiện tại.</Text>}
    <View style={styles.evidenceCounts}>
      <Text style={styles.body}>{`Trước sửa: ${before} ảnh đã xác minh`}</Text>
      <Text style={styles.body}>{`Sau sửa: ${after} ảnh đã xác minh`}</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  fieldEvidenceLink: { minHeight: 72, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  fieldEvidenceIcon: { width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  fieldEvidenceTitle: { ...typography.labelLg, color: colors.neutral, flexShrink: 1 },
  fieldEvidenceHint: { ...typography.caption, color: colors.secondary, marginTop: spacing.xs },
  fieldEvidenceDisabled: { opacity: 0.5 },
  detailCard: { borderColor: colors.border, borderRadius: radius.lg, marginBottom: 16, gap: 16, padding: 16 },
  hidden: { display: 'none' },
  identityRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  deadlineRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  detailTabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: 12 },
  detailTab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  selectedTab: { borderBottomColor: colors.primary },
  detailHero: { backgroundColor: colors.surface, gap: 10, marginBottom: 8, borderRadius: 16 },
  detailTitle: { ...typography.titleLg, fontSize: 18, lineHeight: 24, color: colors.neutral },
  detailHeading: { ...typography.labelLg, fontSize: 14, lineHeight: 21, color: colors.neutral },
  detailTasteHeading: { ...typography.titleMd, lineHeight: 24, color: colors.neutral },
  detailId: { ...typography.labelSm, fontSize: 13, lineHeight: 19, color: colors.secondary, flexShrink: 1 },
  detailState: { backgroundColor: colors.surfaceWarm, borderColor: colors.border },
  detailStateHeading: { color: colors.neutral },
  detailStateBody: { ...typography.bodyMd, lineHeight: 20, color: colors.secondary },
  detailStateHint: { ...typography.caption, lineHeight: 19, color: colors.secondary },
  detailRecovery: { backgroundColor: colors.surface, borderLeftWidth: 3, borderLeftColor: colors.primary, gap: spacing.sm },
  detailRecoveryHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  detailRecoveryBody: { ...typography.bodyMd, color: colors.secondary },
  detailRecoveryActions: { gap: spacing.xs, marginTop: spacing.xs },
  detailCheck: { minHeight: 48, borderRadius: radius.md, backgroundColor: colors.primary, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  detailCheckPressed: { opacity: 0.85 },
  detailCheckLabel: { ...typography.labelLg, color: colors.onPrimary, flexShrink: 1, textAlign: 'center' },
  detailRecoveryPressed: { backgroundColor: colors.surfaceAlt },
  detailPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  detailPrimaryDisabled: { backgroundColor: colors.disabledBg, borderColor: colors.border, opacity: 1 },
  detailPrimaryDisabledText: { color: colors.disabledText },
  detailSecondary: { backgroundColor: colors.background, borderColor: colors.border },
  detailSecondarySurface: { backgroundColor: colors.surface, padding: 12, borderRadius: radius.md },
  detailRefresh: { backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.border },
  detailSectionTitle: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  detailAccent: { width: 3, height: 18, borderRadius: 2, backgroundColor: colors.primary },
  locationIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E2F4EB' },
  detailNavigate: { minHeight: 52, backgroundColor: colors.surfaceAlt, borderColor: colors.brandGold, borderRadius: radius.lg },
  detailNavigatePressed: { backgroundColor: colors.border },
  detailLinkPressed: { backgroundColor: colors.divider },
  detailUtilityCard: { marginBottom: spacing.md, padding: 0, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, overflow: 'hidden' },
  detailUtilityRow: { minHeight: 72, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm + spacing.xs },
  detailUtilityCopy: {flex:1,minWidth:0,gap:spacing.xs},
  detailDiscoveryCard: {marginBottom:spacing.md,padding:0,borderWidth:1,borderColor:colors.border,borderRadius:16,overflow:'hidden',backgroundColor:colors.surface},
  detailDiscoveryIcon: {width:44,height:44,borderRadius:radius.lg,backgroundColor:colors.accentSubtle,alignItems:'center',justifyContent:'center'},
  detailDiscoveryTitle: {...typography.titleMd,color:colors.primaryDark},
  detailSourceLink: {marginBottom:spacing.md,gap:spacing.sm},
  detailUtilityDivider: {height:StyleSheet.hairlineWidth,backgroundColor:colors.border,marginHorizontal:spacing.md},
  detailUtilityIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  detailUtilityTitle: { ...typography.titleMd, color: colors.secondary },
  detailTechnicalPanel: { borderWidth: 0, borderTopWidth: 1, borderTopColor: colors.border, borderRadius: 0, backgroundColor: colors.surfaceAlt },
  overviewLinks: { gap: spacing.sm },
  overviewLink: { minHeight: 48, padding: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surfaceWarm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  overviewPlan: { gap: spacing.xs, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  repairActiveCard: {backgroundColor:colors.surfaceWarm,borderColor:colors.border,borderLeftColor:colors.primary,borderLeftWidth:3},
  closeoutHeading: {flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:spacing.sm},
  closeoutIcon: {padding:spacing.xs,borderRadius:radius.md},
  closeoutStorage: {flexDirection:'row',alignItems:'center',gap:spacing.xs,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,borderRadius:radius.md,backgroundColor:colors.surfaceAlt},
  closeoutStats: {flexDirection:'row',gap:spacing.sm},
  closeoutStat: {flex:1,minWidth:0,gap:spacing.xs,padding:spacing.sm,borderRadius:radius.md,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surfaceWarm,alignItems:'center'},
  closeoutStatValue: {flexDirection:'row',alignItems:'center',justifyContent:'center',flexWrap:'wrap',gap:spacing.sm},
  closeoutCount: {...typography.titleMd,color:colors.neutral,fontVariant:['tabular-nums']},
  closeoutStatLabel: {...typography.labelSm,color:colors.secondary,textAlign:'center'},
  evidenceCounts: {gap:spacing.xs,borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.sm},
  repairWorkCard: {backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:radius.lg,padding:16,gap:12,marginBottom:spacing.md},
  repairNotice: {flexDirection:'row',alignItems:'flex-start',gap:spacing.sm,backgroundColor:colors.surfaceAlt,borderRadius:radius.md,padding:spacing.sm},
  assessmentNotice: {flexDirection:'row',alignItems:'flex-start',gap:spacing.sm,backgroundColor:colors.surfaceAlt,borderRadius:radius.md,padding:spacing.md},
  assessmentNoticeContent: {gap:spacing.xs},
  assessmentFixAction: {alignSelf:'flex-start',maxWidth:'100%',paddingHorizontal:spacing.sm},
  eligibilitySection: {gap:spacing.sm,paddingTop:spacing.md,borderTopWidth:1,borderTopColor:colors.border},
  compactAction: {alignSelf:"flex-start",maxWidth:"100%",backgroundColor:"#FBF8EE"},
  repairTechnicalLink: {borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface},
  repairStepCard: {gap:12, borderWidth:1, borderColor:colors.border, backgroundColor:colors.background, padding:16, marginBottom:4},
  progressTitle: {...typography.labelLg,lineHeight:21,color:colors.neutral,fontVariant:['tabular-nums']},
  progressDisclosure: {paddingHorizontal:12,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,borderRadius:radius.md},
  progressWork: {padding:16,gap:12,backgroundColor:colors.surface,borderRadius:radius.lg,borderWidth:1,borderColor:colors.border},
  repairDisclosure: {minHeight:48, flexDirection:'row', alignItems:'center', justifyContent:'space-between', gap:spacing.sm},
  repairStepRow: {flexDirection:'row', gap:12, alignItems:'flex-start', paddingVertical:8},
  repairStepNumber: {width:24,height:24,borderRadius:6,backgroundColor:colors.divider,alignItems:'center',justifyContent:'center'},
  repairStepDone: {backgroundColor:colors.success},
  repairStats: {flexDirection:'row',flexWrap:'wrap',gap:spacing.sm,paddingVertical:spacing.xs},
  repairStat: {flexGrow:1,flexBasis:120,minWidth:0,padding:spacing.sm,gap:spacing.xs,backgroundColor:colors.surfaceAlt,borderRadius:radius.md},
  statHeading:{flexDirection:'row',alignItems:'center',gap:spacing.sm},
  repairPlan: {gap:spacing.sm,padding:spacing.md,marginTop:spacing.md,borderWidth:1,borderColor:colors.border},

  backRow: { alignSelf: 'flex-start', maxWidth: '100%', minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, backgroundColor: colors.surfaceWarm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, overflow: 'hidden' },
  backLabel: { ...typography.labelLg, lineHeight: 21, color: colors.primaryDark, flexShrink: 1 },
  topBar: { padding: spacing.md },
  card: { marginBottom: spacing.md, gap: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg },
  hero: { backgroundColor: colors.surfaceWarm },
  sectionHeading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  refreshButton: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: colors.accentSoft },
  iconBox: { padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.surfaceAlt },
  flex: { flex: 1, minWidth: 0 },
  eyebrow: { ...typography.labelSm, color: colors.secondary, marginBottom: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  body: { ...typography.bodyMd, color: colors.neutral },
  hint: { ...typography.caption, color: colors.secondary },
  factRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  taskActionCard: { marginBottom: spacing.md, gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg },
  linkGroup:{borderWidth:1,borderColor:colors.border,borderRadius:radius.lg,overflow:'hidden'},
  linkRow:{minHeight:56,padding:spacing.md,flexDirection:'row',alignItems:'center',gap:spacing.sm,backgroundColor:colors.surfaceWarm},
  linkPressed:{backgroundColor:colors.accentSoft},
  planPanel:{gap:spacing.sm,padding:spacing.md,backgroundColor:colors.surfaceAlt,borderRadius:radius.md,marginTop:spacing.sm},
  technicalPanel:{padding:spacing.md,gap:spacing.sm,backgroundColor:colors.surface,borderWidth:1,borderColor:'#D8E4F7',borderRadius:radius.lg},
  technicalHeading:{flexDirection:'row',alignItems:'center',gap:spacing.sm,paddingBottom:spacing.xs},
  technicalStatus:{flexDirection:'row',alignItems:'center',gap:spacing.xs,padding:spacing.sm,backgroundColor:'#EAF2FF',borderRadius:radius.md},
  technicalStatusText:{...typography.labelSm,color:'#1D4ED8',flexShrink:1},
});
