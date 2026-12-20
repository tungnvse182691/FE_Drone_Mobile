import { useQueryClient } from '@tanstack/react-query';
import { CrewOfflineNotice } from './CrewOfflineNotice';
import React, { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { AppHeader } from '../AppHeader';
import { SafeAreaScreen } from '../SafeAreaScreen';
import { CrewLateClaimPanel } from './CrewLateClaimPanel';
import { lateClaimScope } from '../../api/crewLateClaim';
import { Card } from '../Card';
import { Button } from '../Button';
import { warmColors as colors, spacing, warmTypography as typography } from '../../design-tokens';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { useAuthStore } from '../../store/auth';
import { discoveryRequiresOnlineStart, readOfflineCrewTask, recordOfflineFieldStart, prepareOfflineFieldSubmission } from '../../api/crewOfflineField';
import { readValidatedCrewEditorTask } from '../../api/crewOfflineEditorStorage';
import { canPrepareOfflineRepairFinish, prepareOfflineRepairAssessment, prepareOfflineRepairStart, prepareOfflineRepairFinish, offlineRepairStopConditionsBinding, readOfflineRepairStopConditions, saveOfflineRepairStopConditions, recordFastTrackOfflineStep } from '../../api/crewOfflineRepair';
import { repairDraftInputMessage } from '../../api/crewRepairWorkflow';
import { currentFieldContext, openFieldRuntime, loadFieldDraft, readHistoricalFieldDraft, signedCaptureReady, fieldErrorMessage, type FieldDraft } from '../../api/crewFieldDraft';
import { recordNormalOfflineStep, sealNormalOfflineRepair, syncNormalOfflineDossier, normalOfflineCloseoutConfirmed, type NormalDossierSyncStage } from '../../api/crewNormalOffline';
import { normalOfflinePresentation, normalOfflineSyncProgress } from '../../utils/crew-normal-offline-presentation';
import { displayCode } from '../../utils/display-code';
import { DisplayCodeText } from '../DisplayCodeText';
import { recoverAndDownloadCrewOfflineTask, readOfflineFastTrackEligibility } from '../../api/crewOfflinePreparation';
import { assertNormalOfflineBatch, fastTrackExpiryCheckpoint, openOfflineJournal, sameOfflinePartition, subscribeOfflineJournal, type OfflineJournalRecord } from '../../api/crewOfflineJournal';
import type { OfflineBatchReceipt } from '../../api/crewOfflineWorkflow';
import { offlineRepairDossierTaskId } from '../../api/crewNormalOfflineState';
import { CREW_SYNC_DETAILS } from '../../constants/routes';
import { CrewChainageCard, CrewChainageNotice } from './CrewChainageCard';
import { compareCrewChainage, crewSnapshotAssessmentPosition, crewSnapshotChainage, crewSnapshotSegmentIds } from '../../utils/crew-chainage';
import { FastTrackP1MeasurementError, fastTrackP1Authority, hasFastTrackP1Snapshot } from '../../api/crewFastTrackP1Contract';
import { recordFastTrackP1Step, sealFastTrackP1 } from '../../api/crewFastTrackP1';
import { fastTrackP1MeasurementMessage } from '../../utils/crew-field-presentation';

async function readOfflineTaskForDisplay(identity: QueueIdentity, projectId: string, taskId: string) {
  const source = await readOfflineCrewTask(identity, projectId, taskId);
  // The snapshot can still be used when the optional saved task detail is unavailable.
  const editorTask = await readValidatedCrewEditorTask(identity, projectId, taskId, source.snapshot).catch(() => null);
  const taskCode = editorTask?.detail?.taskCode;
  return { ...source, taskCode: typeof taskCode === 'string' ? taskCode.trim() : '' };
}

function selectTaskRecord(rows: OfflineJournalRecord[], identity: QueueIdentity, projectId: string, taskId: string) {
  const signed = rows.filter(row => row.projectId === projectId && row.proof.kind === 'signed-field-batch' &&
    sameOfflinePartition(row.identity, identity) &&
    (JSON.parse(row.body).operations ?? []).some((op: {taskId?: string}) => op.taskId === taskId));
  const dossier = signed.find(row => offlineRepairDossierTaskId(row) === taskId);
  return {record: dossier ?? signed.at(-1) ?? null, dossier};
}

/** Explicit snapshot screen, separate from online permission/error handling. */
type OfflineRoute = {projectId:string;taskId:string;assignmentId?:string;snapshotId?:string};
export function CrewOfflineFieldTask({projectId,taskId,assignmentId,snapshotId}:OfflineRoute) {
  const identityKey=useSyncExternalStore(useAuthStore.subscribe,()=>JSON.stringify(currentQueueIdentity()));
  const identity=useMemo(()=>JSON.parse(identityKey) as QueueIdentity|null,[identityKey]);
  if(!identity)return <SafeAreaScreen appearance="crew" header={<AppHeader subtitle="Nhiệm vụ offline" showBack fallbackRoute="/(crew)/sync"/>}>
    <Text style={styles.callout}>Đang khôi phục phiên đăng nhập. Bản lưu trên thiết bị được giữ nguyên.</Text>
  </SafeAreaScreen>;
  return <CrewOfflineFieldTaskSession key={JSON.stringify([identityKey,projectId,taskId,assignmentId,snapshotId])} identity={identity} projectId={projectId} taskId={taskId} assignmentId={assignmentId} snapshotId={snapshotId}/>;
}

/** Remount all task state on a session/resource change; old async handlers keep their original guards. */
function CrewOfflineFieldTaskSession({identity,projectId,taskId,assignmentId,snapshotId}:OfflineRoute & {identity:QueueIdentity}) {
  const router=useRouter();
  const [source,setSource]=useState<Awaited<ReturnType<typeof readOfflineTaskForDisplay>>|null>(null);
  const [localStarted,setLocalStarted]=useState(false);
  const [normalDraft,setNormalDraft]=useState<FieldDraft|null>(null);
  const [normalSubmitted,setNormalSubmitted]=useState(false);
  const [editing,setEditing]=useState(false);
  const [fastTrackCanFinish,setFastTrackCanFinish]=useState(false);
  const [fastTrackExpiry,setFastTrackExpiry]=useState<string|null>(null);
  const [stopSource,setStopSource]=useState<string|null>(null),[stopValues,setStopValues]=useState<Record<string,boolean|null>>({}),[stopsSaved,setStopsSaved]=useState(false);
  const [reading,setReading]=useState(true);
  const [record,setRecord]=useState<OfflineJournalRecord|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const [normalSyncStage,setNormalSyncStage]=useState<NormalDossierSyncStage|'preparing'|null>(null);
  const [normalSyncIssue,setNormalSyncIssue]=useState('');
  const live=useRef(true),running=useRef(false);
  const expectedSnapshot=useRef(snapshotId);
  useFocusEffect(useCallback(()=>{
    let active=true;
    live.current=true;
    // A request may finish while this route is blurred and its UI updates are suppressed.
    setBusy(running.current);
    if(!running.current)setNormalSyncStage(null);
    setSource(null);setRecord(null);setEditing(false);setLocalStarted(false);setNormalDraft(null);setReading(true);
    if(identity)void (async()=>{
      try {
        const loaded=await readOfflineTaskForDisplay(identity,projectId,taskId);
        if ((assignmentId !== undefined && loaded.snapshot.assignmentId !== assignmentId) ||
            (expectedSnapshot.current !== undefined && loaded.snapshot.id !== expectedSnapshot.current)) throw Error('crew_editor_snapshot_changed');
        const rows=await (await openOfflineJournal(identity)).list();
        const isFastTrack=(loaded.facts.repair as Record<string,unknown>|null)?.mode==='FastTrack';
        const isP1=hasFastTrackP1Snapshot(loaded.snapshot);
        const repair=loaded.facts.repair as Record<string,unknown>|null;
        const binding=isFastTrack&&(isP1||loaded.facts.status==='InProgress')&&repair?.currentAssessmentId==null&&repair?.currentExecutionFinishId==null?offlineRepairStopConditionsBinding(identity,projectId,taskId,loaded.snapshot):null;
        const observations=binding?await readOfflineRepairStopConditions(identity,projectId,taskId,binding):null;
        const fastTrack=isFastTrack&&!isP1
          ?await readOfflineFastTrackEligibility(identity,projectId,loaded.snapshot).catch(()=>null):null;
        const canFinish=isFastTrack&&repair?.currentExecutionStartId!=null&&repair?.currentExecutionFinishId==null
          ?await canPrepareOfflineRepairFinish(identity,projectId,taskId).catch(()=>false):false;
        const context=currentFieldContext(projectId,taskId);
        const {record: selected,dossier}=selectTaskRecord(rows,identity,projectId,taskId);
        const normalLocal=repair?.mode==='Normal'&&(dossier||repair.currentAssessmentId==null&&repair.currentExecutionStartId==null);
        let draft: FieldDraft|null=null;
        if(context&&isFastTrack&&(dossier?.proof.fastTrackDossier===true||dossier?.proof.fastTrackP1===true)){
          try{
            draft=await readHistoricalFieldDraft(context,dossier.identity.scope);
            assertNormalOfflineBatch(dossier,draft,identity);
          }catch{draft=null;}
        }else if(context&&(loaded.facts.repair==null||normalLocal||isFastTrack)){
          draft=await loadFieldDraft(context,await openFieldRuntime(context));
        }
        const submitted=dossier?await normalOfflineCloseoutConfirmed(identity,dossier).catch(()=>false):false;
        loaded.assertCurrent?.();
        if(active&&live.current&&sameQueueIdentity(identity)){
          setNormalSubmitted(submitted);
          setNormalDraft(repair?.mode==='Normal'||isFastTrack?draft:null);
          setStopSource(binding);setStopValues(observations??{});setStopsSaved(observations!==null);
          setSource(loaded);setFastTrackCanFinish(canFinish);setFastTrackExpiry(fastTrack?.eligibility.executionExpiresAt??null);
          setLocalStarted(!!draft?.offlineStart);setRecord(selected);
        }
      }catch {if(active&&live.current&&identity&&sameQueueIdentity(identity))setNotice('Chưa đọc được dữ liệu offline hợp lệ. Dữ liệu hiện có được giữ nguyên.');}
      finally {if(active&&live.current&&sameQueueIdentity(identity))setReading(false);}
    })();
    return()=>{active=false;live.current=false;};
  },[identity,projectId,taskId]));
  useFocusEffect(useCallback(() => {
    let active = true, sequence = 0;
    const update = async () => {
      const current = ++sequence;
      const rows = await (await openOfflineJournal(identity)).list();
      const { dossier } = selectTaskRecord(rows, identity, projectId, taskId);
      if (!dossier || dossier.proof.fastTrackP1 !== true) return;
      const submitted = await normalOfflineCloseoutConfirmed(identity, dossier);
      if (active && current === sequence && sameQueueIdentity(identity)) {
        setRecord(dossier);
        setNormalSubmitted(submitted);
      }
    };
    const unsubscribe = subscribeOfflineJournal(identity, () => void update().catch(() => undefined));
    return () => { active = false; unsubscribe(); };
  }, [identity,projectId,taskId]));
  const prepare=async()=>{
    if(!identity||running.current||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setNotice('');
    try {
      await recordOfflineFieldStart(identity,projectId,taskId);
      if(live.current&&sameQueueIdentity(identity)){setLocalStarted(true);setNotice('');}
    }catch(error) {
      const message=(error as Error)?.message;
      const code=message&&[
        'offline_field_start_not_available','offline_field_packet_exists','field_session_changed',
        'field_command_pending','offline_local_start_source_mismatch','offline_journal_cas_failed',
        'offline_session_changed','field_signed_capture_locked','field_draft_invalid',
        'offline_protocol_invalid_or_unproved','offline_registration_reconciliation_required',
        'offline_snapshot_reconciliation_required','BLOCKED_NATIVE',
      ].includes(message)?message:'unknown';
      console.warn(`[CrewOfflineFieldStart] failed:${code}`);
      if(live.current&&sameQueueIdentity(identity))setNotice('Chưa lưu được thao tác mới. Kiểm tra Đồng bộ; không tạo lại lệnh đang chờ hoặc chưa rõ kết quả.');
    }
    finally{running.current=false;if(live.current&&sameQueueIdentity(identity))setBusy(false);}
  };
  const refreshSnapshot=async()=>{
    if(!identity||running.current||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setNotice('');
    try{
      await recoverAndDownloadCrewOfflineTask(identity,projectId,taskId,undefined,true);
      const loaded=await readOfflineTaskForDisplay(identity,projectId,taskId);
      if (loaded.snapshot.assignmentId !== (assignmentId ?? source?.snapshot.assignmentId ?? loaded.snapshot.assignmentId))
        throw Error('field_assignment_reassigned');
      const rows=await (await openOfflineJournal(identity)).list();
      const isFastTrack=(loaded.facts.repair as Record<string,unknown>|null)?.mode==='FastTrack';
      const isP1=hasFastTrackP1Snapshot(loaded.snapshot);
      const repair=loaded.facts.repair as Record<string,unknown>|null;
      const binding=isFastTrack&&(isP1||loaded.facts.status==='InProgress')&&repair?.currentAssessmentId==null&&repair?.currentExecutionFinishId==null?offlineRepairStopConditionsBinding(identity,projectId,taskId,loaded.snapshot):null;
      const observations=binding?await readOfflineRepairStopConditions(identity,projectId,taskId,binding):null;
      const fastTrack=isFastTrack&&!isP1
        ?await readOfflineFastTrackEligibility(identity,projectId,loaded.snapshot).catch(()=>null):null;
      const canFinish=isFastTrack&&repair?.currentExecutionStartId!=null&&repair?.currentExecutionFinishId==null
        ?await canPrepareOfflineRepairFinish(identity,projectId,taskId).catch(()=>false):false;
      if(live.current&&sameQueueIdentity(identity)){
        loaded.assertCurrent?.();
        expectedSnapshot.current=loaded.snapshot.id;
        setStopSource(binding);setStopValues(observations??{});setStopsSaved(observations!==null);
        setSource(loaded);setFastTrackCanFinish(canFinish);setFastTrackExpiry(fastTrack?.eligibility.executionExpiresAt??null);
        setRecord(selectTaskRecord(rows,identity,projectId,taskId).record);
        setNotice('Đã tải và đối soát bản dữ liệu mới. Lịch sử và gói ký cũ vẫn được giữ nguyên.');
      }
    }catch{if(live.current&&sameQueueIdentity(identity)){
      setSource(null);setEditing(false);setStopSource(null);setNormalDraft(null);setLocalStarted(false);
      setNotice('Chưa tải được phiên bản mới. Kiểm tra kết nối và Đồng bộ; bản đã lưu được giữ nguyên.');
    }}
    finally{running.current=false;if(live.current&&sameQueueIdentity(identity))setBusy(false);}
  };
  const saveStops=async()=>{
    if(running.current||!stopSource||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setNotice('');
    try{
      await saveOfflineRepairStopConditions(identity,projectId,taskId,stopValues,stopSource);
      if(live.current&&sameQueueIdentity(identity)){setStopsSaved(true);setNotice('Đã lưu quan sát trên thiết bị. Máy chủ sẽ đánh giá điều kiện khi nhận hồ sơ.');}
    }catch{if(live.current&&sameQueueIdentity(identity)){setStopsSaved(false);setNotice('Chưa lưu được điều kiện dừng. Tải lại dữ liệu nhiệm vụ rồi kiểm tra từng điều kiện.');}}
    finally{running.current=false;if(live.current&&sameQueueIdentity(identity))setBusy(false);}
  };
  const prepareSubmission=async()=>{
    if(!identity||running.current||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setNotice('');
    try {
      const context=currentFieldContext(projectId,taskId);
      if(!context)throw Error('field_session_changed');
      const runtime=await openFieldRuntime(context),draft=await loadFieldDraft(context,runtime);
      if(!sameQueueIdentity(identity))return;
      if('repairAnchor' in draft || 'measurementBinding' in draft)throw Error('field_assignment_changed');
      const saved=await prepareOfflineFieldSubmission(identity,projectId,taskId,draft);
      if(live.current&&sameQueueIdentity(identity)){setRecord(saved);setNotice('');}
    }catch(error){
      const message=(error as Error)?.message;
      const code=message&&[
        'field_session_changed','field_draft_invalid','field_visit_observation_invalid','field_visit_observation_not_allowed',
        'field_measurements_required','field_measurement_limit_exceeded','field_evidence_not_verified','offline_field_submission_source_not_supported',
        'offline_local_start_source_mismatch','offline_verified_field_start_required','offline_field_submission_not_available',
        'offline_current_snapshot_required','offline_snapshot_reconciliation_required','offline_registration_reconciliation_required',
        'offline_device_revocation_requires_online_check','offline_protocol_invalid_or_unproved','offline_key_mismatch',
        'offline_signature_self_verify_failed','offline_batch_invalid','offline_operation_source_invalid',
        'offline_session_changed','BLOCKED_NATIVE',
      ].includes(message)?message:'unknown';
      console.warn(`[CrewOfflineFieldSign] failed:${code}`);
      if(live.current&&sameQueueIdentity(identity))setNotice((error as Error)?.message==='field_evidence_not_verified'
        ?'Ảnh chưa đủ dữ liệu gốc để ký hoặc đang có lượt tải chưa xác định. Giữ nguyên nháp và kiểm tra trạng thái ảnh.'
        :(error as Error)?.message==='field_measurements_required'?'Nháp chưa có đủ số đo và thông tin đo đạc. Hoàn thiện hồ sơ đo kiểm trước khi ký.'
        :(error as Error)?.message==='field_measurement_limit_exceeded'?'Số đo hoặc nội dung vượt giới hạn cho phép (dụng cụ tối đa 150, phương pháp 500, lý do 1000 ký tự; số đo tối đa 6 chữ số thập phân). Chưa ký hồ sơ.'
        :'Chưa ký được hồ sơ. Kiểm tra nháp, dữ liệu nhiệm vụ và biên nhận bắt đầu tại Đồng bộ; dữ liệu hiện có được giữ nguyên.');
    }finally{running.current=false;if(live.current&&sameQueueIdentity(identity))setBusy(false);}
  };
  const prepareRepair=async(kind:'assessment'|'start'|'finish')=>{
    if(!identity||running.current||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setNotice('');
    try{
      let saved:OfflineJournalRecord;
      if(kind==='finish')saved=await prepareOfflineRepairFinish(identity,projectId,taskId);
      else if(kind==='start')saved=await prepareOfflineRepairStart(identity,projectId,taskId);
      else {
        const context=currentFieldContext(projectId,taskId);
        if(!context)throw Error('field_session_changed');
        const runtime=await openFieldRuntime(context),draft=await loadFieldDraft(context,runtime);
        if(!sameQueueIdentity(identity))return;
        if('repairAnchor' in draft || 'measurementBinding' in draft)throw Error('field_assignment_changed');
        if((source?.facts.repair as Record<string,unknown>|null)?.mode==='FastTrack'){
          if(!stopSource||stopCodes.length>0&&!stopsSaved)throw Error('offline_fasttrack_assessment_source_required');
          saved=await prepareOfflineRepairAssessment(identity,projectId,taskId,draft,stopCodes.length?stopValues:undefined,stopSource);
        }else saved=await prepareOfflineRepairAssessment(identity,projectId,taskId,draft);
      }
      if(live.current&&sameQueueIdentity(identity)){setRecord(saved);setNotice('Đã lưu gói ký trên thiết bị. Mở Đồng bộ để gửi và kiểm tra biên nhận máy chủ.');}
    }catch(error){
      const inputMessage=repairDraftInputMessage(error);
      if(inputMessage){
        if(live.current&&sameQueueIdentity(identity))setNotice(inputMessage);
        return;
      }
      const msg=(error as Error)?.message;
      const rawStage=(error as {repairDiagStage?:string})?.repairDiagStage;
      const safeCode=msg&&[
        'offline_repair_not_available','offline_fasttrack_authority_source_required','offline_fasttrack_assessment_source_required','offline_repair_predecessor_required',
        'offline_device_revocation_requires_online_check','offline_repair_first_start_required','offline_repair_snapshot_refresh_required',
        'offline_repair_pending_reconciliation','repair_verified_evidence_required','repair_measurements_required',
        'repair_field_source_invalid','repair_assessment_source_changed','field_session_changed','field_draft_invalid',
        'repair_online_history_reconciliation_required','repair_signed_command_pending','offline_current_snapshot_required',
        'offline_session_changed','BLOCKED_NATIVE',
      ].includes(msg)?msg:'unknown';
      const safeStage=rawStage&&[
        'invalid_effect_id','no_reconciled_batch','reg_or_device_mismatch','scope_unconfirmed','op_mismatch',
        'verified_missing','receipt_missing','outcome_mismatch','multiple_matches','evidence_missing',
        'evidence_unverified','evidence_origin_mismatch','evidence_size_mismatch','readiness_mismatch',
        'first_start_mismatch','draft_source_mismatch',
      ].includes(rawStage)?rawStage:'none';
      console.warn(`[CrewOfflineRepairSign] failed:${safeCode}:${safeStage}`);
      if(live.current&&sameQueueIdentity(identity))setNotice(
        msg==='offline_repair_first_start_required'
          ?'Chưa có mốc bắt đầu sửa chữa hợp lệ từ máy chủ nên chưa thể ký đánh giá; dữ liệu cũ được giữ nguyên.'
          :msg==='offline_fasttrack_authority_source_required'
            ?'Chưa có điều kiện Sửa Nhanh hợp lệ. Kết nối mạng rồi tải phiên bản mới.'
          :msg==='offline_fasttrack_assessment_source_required'
            ?'Kiểm tra và lưu từng điều kiện dừng theo bản dữ liệu hiện tại trước khi ký đánh giá.'
          :msg==='repair_verified_evidence_required'||msg==='repair_measurements_required'
            ?'Nháp chưa đủ số đo hoặc ảnh gốc hợp lệ để ký đánh giá sửa chữa; dữ liệu cũ được giữ nguyên.'
            :'Chưa tạo được lệnh sửa chữa. Kiểm tra nháp, ảnh gốc đã lưu, bản dữ liệu mới và biên nhận ở Đồng bộ; dữ liệu cũ được giữ nguyên.');
    }finally{running.current=false;if(live.current&&sameQueueIdentity(identity))setBusy(false);}
  };
  const queryClient = useQueryClient();
  const p1Action=async(action:'assessment'|'start'|'finish'|'seal')=>{
    if(running.current||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setNotice('');
    try {
      if(action==='seal'){
        const saved=await sealFastTrackP1(identity,projectId,taskId);
        if(live.current&&sameQueueIdentity(identity))setRecord(saved);
      }else {
        const saved=await recordFastTrackP1Step(identity,projectId,taskId,action,stopSource??undefined);
        if(live.current&&sameQueueIdentity(identity))setNormalDraft(saved);
      }
    }catch(error){
      const code=(error as Error)?.message;
      if(live.current&&sameQueueIdentity(identity))setNotice(error instanceof FastTrackP1MeasurementError
        ? `${fastTrackP1MeasurementMessage(error.rule,error.problem)} Mở lại mục số đo để kiểm tra.`
        : repairDraftInputMessage(error)??(
        code==='fast_track_offline_execution_expired'?'Đã hết hạn thi công. Dữ liệu đã lưu vẫn được giữ.':
        code==='fast_track_offline_time_anchor_required'?'Không xác nhận được mốc thời gian để thực hiện bước này. Giữ nguyên hồ sơ để đối soát.':
        code==='fast_track_offline_measurement_policy'?'Số đo chưa đúng đơn vị hoặc ngoài giới hạn cho phép. Kiểm tra lại trước khi thi công.':
        code==='fast_track_offline_stop_conditions'?'Chỉ được thi công khi tất cả điều kiện dừng đã được xác nhận là Không.':
        code==='fast_track_offline_position_required'?'Xác nhận vị trí thực tế theo nhiệm vụ trước khi thi công.':
        code==='fast_track_offline_before_time_invalid'?'Ảnh trước sửa cần được chụp sau khi quyền thi công được cấp và trước khi bắt đầu sửa.':
        fieldErrorMessage(error)));
    }finally{running.current=false;if(live.current&&sameQueueIdentity(identity))setBusy(false);}
  };
  const normalAction=async(action:'assessment'|'start'|'finish'|'seal'|'sync')=>{
    if(running.current||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setNotice('');
    setNormalSyncIssue('');
    const syncFeedback=action==='sync'&&repair?.mode==='Normal';
    setNormalSyncStage(syncFeedback?'preparing':null);
    try {
      if(action==='sync') {
        const result=await syncNormalOfflineDossier(identity,projectId,taskId,undefined,syncFeedback?stage=>{
          if(live.current&&sameQueueIdentity(identity))setNormalSyncStage(stage);
        }:undefined);
        if(live.current&&sameQueueIdentity(identity)){
          setRecord(result.record);setNormalSubmitted(result.submitted);
          if(syncFeedback&&!result.submitted)setNormalSyncIssue('Hồ sơ vẫn được giữ. Mở Đồng bộ để kiểm tra biên nhận và bước cần tiếp tục.');
          if(!syncFeedback)setNotice(result.submitted?'Máy chủ đã nhận hồ sơ sửa chữa. Theo dõi kết quả đánh giá từ quản lý.':'Hồ sơ chưa đồng bộ đầy đủ. Dữ liệu và lệnh gốc được giữ; kiểm tra biên nhận tại Đồng bộ rồi tiếp tục khi có mạng.');
        }
      } else if(action==='seal') {
        const result=await sealNormalOfflineRepair(identity,projectId,taskId);
        if(live.current&&sameQueueIdentity(identity)){setRecord(result);setNotice('');}
      } else {
        const result=repair?.mode==='FastTrack'&&action!=='assessment'
          ?await recordFastTrackOfflineStep(identity,projectId,taskId,action)
          :await recordNormalOfflineStep(identity,projectId,taskId,action);
        if(live.current&&sameQueueIdentity(identity)){setNormalDraft(result);setNotice('');}
      }
    }catch(error){
      if(live.current&&sameQueueIdentity(identity)){
        const message=(error as Error)?.message==='offline_fasttrack_authority_source_required'
          ?'Chưa có xác nhận đủ điều kiện trong thời hạn. Kết nối mạng và tải lại nhiệm vụ trước khi bắt đầu.'
          :fieldErrorMessage(error);
        if(syncFeedback)setNormalSyncIssue(message);
        else setNotice(message);
      }
    }
    finally{
      if(action==='sync'&&sameQueueIdentity(identity))void queryClient.invalidateQueries({queryKey:['crew-task',identity.scope,identity.environment,projectId,taskId]});
      running.current=false;if(live.current&&sameQueueIdentity(identity)){setBusy(false);setNormalSyncStage(null);}}
  };
  const repair=source?.facts.repair as Record<string,unknown>|null|undefined;
  const claimScope=useMemo(() => lateClaimScope(projectId,taskId,source?.snapshot.assignmentId,repair),
    [projectId,taskId,source?.snapshot.assignmentId,repair]);
  if(!identity||!sameQueueIdentity(identity))return null;
  const state=String(source?.facts.status??'');
  const discoveryOnline = !!source && discoveryRequiresOnlineStart(source.facts);
  const usedSnapshot=!!source&&record?.phase==='RECONCILED'&&(JSON.parse(record.body).operations??[]).some((o:{snapshotId?:string})=>o.snapshotId===source.snapshot.id);
  const approved=!!repair&&typeof repair.approvedBy==='string'&&typeof repair.approvedPlanHash==='string'&&repair.approvedPlanHash===repair.proposalPlanHash;
  const fastTrackReady=repair?.mode==='FastTrack'&&fastTrackExpiry!=null&&Date.parse(fastTrackExpiry)>Date.now();
  const policy=repair?.policy as {stopConditions?:unknown}|null|undefined;
  const stopCodes=Array.isArray(policy?.stopConditions)&&policy.stopConditions.length<=100&&policy.stopConditions.every(c=>typeof c==='string'&&c.trim()&&c.length<=200)&&new Set(policy.stopConditions).size===policy.stopConditions.length?policy.stopConditions as string[]:[];
  const assessmentSupported=repair?.mode!=='FastTrack'||!!stopSource&&Array.isArray(policy?.stopConditions)&&stopCodes.length===policy.stopConditions.length;
  const allStopsAnswered=stopCodes.every(code=>Object.prototype.hasOwnProperty.call(stopValues,code));
  const submission=!!record&&(JSON.parse(record.body).operations??[]).some((o:{kind?:string})=>o.kind==='FIELD_SUBMISSION');
  // Presentation only: these facts never grant permission to sign or execute.
  const needsFastTrackRefresh=repair?.mode==='FastTrack'&&repair.currentExecutionFinishId==null&&
    (repair.currentExecutionStartId==null?!fastTrackReady:!fastTrackCanFinish);
  const signedAssessment=record?(JSON.parse(record.body).operations??[]).find((o:{taskId?:string;kind?:string})=>o.taskId===taskId&&o.kind==='REPAIR_ASSESSMENT'):undefined;
  const assessmentSynced=repair?.currentAssessmentId!=null||!!signedAssessment&&record?.phase==='RECONCILED'&&
    !!record.verifiedItems?.some(item=>item.originId===signedAssessment.originId&&item.kind==='REPAIR_ASSESSMENT'&&['COMMITTED','REPLAYED'].includes(item.state));
  const executionReady=repair?.currentExecutionStartId!=null?fastTrackCanFinish:fastTrackReady;
  const executionStep=assessmentSynced?2:signedAssessment?1:0;
  const normalStep=normalDraft?.offlineRepair?.operations.length??0;
  const normalOperations=record?(JSON.parse(record.body).operations??[]).filter((op:{taskId?:string})=>op.taskId===taskId):[];
  const normalPacket=repair?.mode==='Normal'&&normalOperations.length===3&&normalOperations.every((op:{kind?:string},index:number)=>op.kind===['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'][index]);
  const operationsConfirmed=normalPacket&&record?.phase==='RECONCILED'&&normalOperations.every((op:{kind:string;originId:string;effectId:string})=>
    record.verifiedItems?.some(item=>item.originId===op.originId&&item.effectId===op.effectId&&item.kind===op.kind&&['COMMITTED','REPLAYED'].includes(item.state)));
  const beforeReady=!!normalDraft?.measurements.length&&!!normalDraft?.captures.some(c=>c.purpose==='BEFORE')&&normalDraft.captures.every(signedCaptureReady);
  const afterReady=!!normalDraft?.captures.some(c=>c.purpose==='AFTER')&&normalDraft.captures.every(signedCaptureReady);
  const normalView=normalOfflinePresentation({step:normalStep,beforeReady,afterReady,phase:normalPacket?record?.phase??null:null,operationsConfirmed,submitted:normalSubmitted});
  const normalSyncProgress=busy&&normalSyncStage?normalOfflineSyncProgress[normalSyncStage]:null;
  const normalShowSyncNotice=normalView.action==='sync'||normalSubmitted;
  const normalContinuity=repair?.mode==='Normal'&&!discoveryOnline&&(normalPacket||!!normalDraft?.offlineRepair||
    !record&&state==='InProgress'&&repair.state==='Assigned'&&repair.currentAssessmentId==null&&repair.currentExecutionStartId==null&&approved);
  const fastTrackPacket=record?.proof.fastTrackDossier===true&&offlineRepairDossierTaskId(record)===taskId?record:null;
  const fastTrackLocal=normalDraft?.offlineRepair?.fastTrack?normalDraft.offlineRepair:null;
  const fastTrackAssessmentConfirmed=record?.phase==='RECONCILED'&&record.verifiedItems?.some(item=>
    item.kind==='REPAIR_ASSESSMENT'&&item.effectId===repair?.currentAssessmentId&&['COMMITTED','REPLAYED'].includes(item.state));
  const fastTrackStart=fastTrackReady&&!usedSnapshot&&!discoveryOnline&&state==='InProgress'&&repair?.state==='Assigned'&&
    repair.currentAssessmentId!=null&&repair.currentExecutionStartId==null&&fastTrackAssessmentConfirmed;
  const fastTrackContinuity=repair?.mode==='FastTrack'&&!!(fastTrackPacket||fastTrackLocal||fastTrackStart);
  const expiry=fastTrackPacket&&fastTrackExpiryCheckpoint(fastTrackPacket);
  const fastTrackAcknowledged=(kind:string)=>!!fastTrackPacket?.verifiedItems?.some(item=>item.kind===kind&&
    ['COMMITTED','REPLAYED'].includes(item.state)&&normalOperations.some((op:{kind:string;originId:string;effectId:string})=>
      op.kind===item.kind&&op.originId===item.originId&&op.effectId===item.effectId));
  const startConfirmed=fastTrackAcknowledged('REPAIR_EXECUTION_START');
  const finishConfirmed=fastTrackAcknowledged('REPAIR_EXECUTION_FINISH');
  const fastTrackView=normalOfflinePresentation({step:fastTrackLocal?fastTrackLocal.operations.length+1:1,beforeReady:true,
    afterReady,phase:fastTrackPacket?.phase??null,operationsConfirmed:startConfirmed&&finishConfirmed,submitted:normalSubmitted});
  const fastTrackNeedsReview=!!fastTrackPacket?.terminalItems?.length;
  const pmChainage=source&&source.snapshot.originalActorId===identity.actor
    ?crewSnapshotChainage(source.snapshot,source.facts,projectId,taskId):null;
  const positionOperation=normalDraft?.offlineRepair?.operations.find(op=>op.kind==='REPAIR_ASSESSMENT')??signedAssessment;
  const pmComparison=pmChainage&&source&&repair?compareCrewChainage(pmChainage,
    crewSnapshotAssessmentPosition(source.snapshot,repair.itemId,positionOperation),pmChainage.pin,crewSnapshotSegmentIds(source.facts)):null;
  const openSignedDraft=()=>{ if (sameQueueIdentity(identity)&&!running.current) setEditing(true); };
  const p1=!!source&&hasFastTrackP1Snapshot(source.snapshot)||record?.proof.fastTrackP1===true;
  let p1Authority=normalDraft?.offlineRepair?.fastTrackP1;
  if(!p1Authority&&p1&&source){
    try{p1Authority=fastTrackP1Authority(source.snapshot,projectId,identity.actor);}catch{/* Fail closed in the actions below. */}
  }
  const p1Started=localStarted||state==='InProgress';
  const p1Packet=record?.proof.fastTrackP1===true?record:null;
  const intake=(p1Packet?.receipt as OfflineBatchReceipt | undefined)?.fastTrackOfflineIntake;
  const p1EvidenceDue=intake&&p1Authority&&intake.authorityId===p1Authority.authorityId&&intake.syncDueAt===p1Authority.syncDueAt&&
    Date.parse(intake.evidenceDueAt)-Date.parse(intake.admittedAt)===86_400_000?intake.evidenceDueAt:null;
  if (editing && source) {
    const { CrewOfflineEvidence } = require('./CrewOfflineEvidence') as typeof import('./CrewOfflineEvidence');
    return <CrewOfflineEvidence identity={identity} projectId={projectId} taskId={taskId} snapshotId={source.snapshot.id}
      close={draft=>{if(sameQueueIdentity(identity)){ if(draft)setNormalDraft(draft);setEditing(false); }}} />;
  }
  return <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Nhiệm vụ offline" showBack fallbackRoute="/(crew)/tasks"/>}>
    <Card style={styles.card}>
      {source?.taskCode ? <DisplayCodeText value={source.taskCode} label={displayCode(source.taskCode)} style={typography.titleMd}/> : null}
      {!source && <Text>{reading ? 'Đang đọc bản lưu nhiệm vụ…' : 'Chưa đọc được bản lưu nhiệm vụ.'}</Text>}
      {pmChainage?.instructions && <Text>{pmChainage.instructions}</Text>}
      {repair?.currentExecutionFinishId != null && <Text>Đã kết thúc thi công, đây không phải nghiệm thu.</Text>}
      {pmChainage?<CrewChainageCard view={pmChainage}/>:null}
      {typeof repair?.repairPlan==='string' && <Text style={typography.bodyMd}>{repair.repairPlan}</Text>}
      {!normalStep&&!p1Packet&&!(p1&&localStarted)&&(!source||(!record||record.phase==='RECONCILED')&&(['NewAssigned','Accepted'].includes(state)||!!repair))?<View>
        <Button appearance="warm" title={source?'Tải phiên bản mới':'Tải và đối soát dữ liệu nhiệm vụ'} icon={<MaterialIcons name="refresh" size={20} color={colors.brandGold} accessible={false}/>} variant="text" loading={busy} disabled={busy} onPress={()=>void refreshSnapshot()}/>
      </View>:null}
    </Card>
    <Card style={styles.card}>
      {p1?<>
        <Text accessibilityLiveRegion="polite">{normalSubmitted?'Chờ PM duyệt':p1Packet?.terminalItems?.length?'Hồ sơ cần đối soát':p1Packet?.phase==='RECONCILED'?'Chờ hoàn tất nộp hồ sơ':p1Packet?.phase==='RECEIVED'?'Đang chờ máy chủ xác minh':p1Packet?'Chờ đồng bộ':normalStep>=3?'Đã kết thúc thi công trên thiết bị':normalStep===2?'Đang thi công':p1Started?'Đang làm việc trên thiết bị':'Sửa nhanh ngoại tuyến'}</Text>
        {p1Authority?<View>
          <Text>Hạn thi công: {new Date(p1Authority.executionExpiresAt).toLocaleString('vi-VN')}</Text>
          <Text>Hạn gửi hồ sơ: {new Date(p1Authority.syncDueAt).toLocaleString('vi-VN')}</Text>
          {p1EvidenceDue&&!normalSubmitted?<Text>Hạn gửi ảnh: {new Date(p1EvidenceDue).toLocaleString('vi-VN')}</Text>:null}
        </View>:null}
        {p1Packet&&!normalSubmitted?<Button appearance="warm" variant="primary" title="Mở hồ sơ trong Đồng bộ" onPress={()=>router.push({pathname:CREW_SYNC_DETAILS,params:{section:'queue',recordId:p1Packet.id}})}/>:null}
        {!p1Packet&&p1Authority&&!p1Started?<Button appearance="warm" variant="primary" title={state==='NewAssigned'?'Nhận và bắt đầu offline':'Bắt đầu offline'} disabled={busy||reading} loading={busy} onPress={()=>void prepare()}/>:null}
        {!p1Packet&&p1Authority&&p1Started&&normalStep===0?<>
          <Button appearance="warm" title="Mở vị trí, số đo và ảnh trước sửa" variant="secondary" disabled={busy||reading} onPress={openSignedDraft}/>
          {stopSource&&stopCodes.length>0?<View>
            <Text>Điều kiện dừng thi công</Text>
            {stopCodes.map(code=><View key={code}>
              <Text>{code==='DANGER'?'Nguy hiểm tại hiện trường':code}</Text>
              <View style={styles.choices}>{([{value:true,label:'Có'},{value:false,label:'Không'},{value:null,label:'Chưa rõ'}] as const).map(choice=>
                <Button key={choice.label} appearance="warm" title={choice.label} variant={stopValues[code]===choice.value?'primary':'secondary'}
                  disabled={busy} onPress={()=>{setStopValues(values=>({...values,[code]:choice.value}));setStopsSaved(false);}}/>)}</View>
            </View>)}
            {stopsSaved?<Text>Đã lưu điều kiện dừng</Text>:<Button appearance="warm" title="Lưu điều kiện dừng" variant="secondary" disabled={busy||!allStopsAnswered} onPress={()=>void saveStops()}/>}
          </View>:null}
          <Button appearance="warm" variant="primary" title="Lưu đánh giá hiện trường" loading={busy} disabled={busy||reading||!beforeReady||!assessmentSupported||stopCodes.length>0&&!stopsSaved} onPress={()=>void p1Action('assessment')}/>
        </>:null}
        {!p1Packet&&p1Authority&&normalStep===1?<><CrewChainageNotice comparison={pmComparison}/><Button appearance="warm" variant="primary" title="Bắt đầu thi công" disabled={busy||reading} loading={busy} onPress={()=>void p1Action('start')}/></>:null}
        {!p1Packet&&p1Authority&&normalStep===2?<Button appearance="warm" variant="primary" title="Kết thúc thi công" disabled={busy||reading} loading={busy} onPress={()=>void p1Action('finish')}/>:null}
        {!p1Packet&&p1Authority&&normalStep===3?<>
          <Button appearance="warm" title="Mở ảnh sau sửa" variant="secondary" disabled={busy||reading} onPress={openSignedDraft}/>
          <Button appearance="warm" variant="primary" title="Ký và lưu hồ sơ" disabled={!afterReady||busy||reading} loading={busy} onPress={()=>void p1Action('seal')}/>
        </>:null}
        {!p1Authority&&!p1Packet?<Text style={styles.callout}>Chưa xác minh được quyền sửa nhanh của bản đã tải.</Text>:null}
      </>:repair?<>
        {discoveryOnline && repair.currentExecutionStartId == null ? <Text style={styles.callout}>Nhiệm vụ phát sinh cần có mạng để nhận việc, đánh giá và bắt đầu thi công.</Text> : null}
        {!normalContinuity&&!fastTrackContinuity&&record&&record.phase!=='RECONCILED'?<Text style={styles.callout}>Gói ký đang chờ gửi hoặc đối soát tại Đồng bộ.</Text>:null}
        {!normalContinuity&&!fastTrackContinuity&&(usedSnapshot || needsFastTrackRefresh) ? <CrewOfflineNotice title="Cần cập nhật bản lưu"
          summary={usedSnapshot ? needsFastTrackRefresh ? 'Tải bản mới để dùng kết quả đã đối soát.' : 'Thao tác đã xác nhận. Tải bản mới để xem bước tiếp theo.' : 'Tải bản mới để kiểm tra điều kiện sửa nhanh hoặc mốc bắt đầu.'} /> : null}
        {repair.mode==='Normal'&&repair.currentAssessmentId!=null&&repair.currentExecutionStartId==null&&!approved?<Text style={styles.callout}>Chưa có phê duyệt phương án khớp bản dữ liệu. Tải phiên bản mới sau khi người phụ trách phê duyệt.</Text>:null}
        {!discoveryOnline&&state==='InProgress'&&repair.mode==='FastTrack'&&repair.currentAssessmentId==null&&!assessmentSupported?<Text style={styles.callout}>Chưa đọc được điều kiện dừng theo chính sách. Tải phiên bản mới trước khi ký đánh giá.</Text>:null}
        {!discoveryOnline&&state==='InProgress'&&repair.mode==='FastTrack'&&repair.currentAssessmentId==null&&assessmentSupported&&stopCodes.length>0?<View>
          <View>
            <Text>Điều kiện dừng thi công</Text>
            <Text>Chọn theo thực tế; chưa xác định thì chọn Chưa rõ.</Text>
          </View>
          {stopCodes.map((code,index)=><View key={code}>
            <Text>{index+1}. {code==='DANGER'?'Nguy hiểm tại hiện trường':code}</Text>
            <View style={styles.choices}>{([{value:true,label:'Có'},{value:false,label:'Không'},{value:null,label:'Chưa rõ'}] as const).map(choice=>{const selected=Object.prototype.hasOwnProperty.call(stopValues,code)&&stopValues[code]===choice.value;return <Button key={choice.label} appearance="warm" title={choice.label} variant={selected?'primary':'secondary'} icon={selected?<MaterialIcons name="check" size={16} color={colors.onPrimary} accessible={false}/>:undefined} disabled={busy} onPress={()=>{if(!running.current){setStopValues(values=>({...values,[code]:choice.value}));setStopsSaved(false);}}}/>;})}</View>
          </View>)}
          {stopsSaved?<View accessibilityLiveRegion="polite"><MaterialIcons name="check-circle" size={18} color={colors.brandGold} accessible={false}/><Text>Đã lưu điều kiện dừng</Text></View>:<Button appearance="warm" title="Lưu điều kiện dừng" variant="secondary" disabled={busy||!allStopsAnswered} onPress={()=>void saveStops()}/>}
          {!allStopsAnswered?<Text>Chọn một câu trả lời cho mỗi điều kiện để lưu.</Text>:!stopsSaved?<Text>Lưu các câu trả lời trước khi ký đánh giá.</Text>:null}
        </View>:null}
        <View style={styles.card}>
        {repair.currentExecutionStartId==null&&(!normalContinuity||normalView.action==='start')&&
          (!fastTrackContinuity||fastTrackView.action==='start')?<CrewChainageNotice comparison={pmComparison}/>:null}
        {fastTrackContinuity?<View>
          <Text accessibilityLiveRegion="polite">{expiry?'Mốc bắt đầu chưa được xác nhận':fastTrackNeedsReview?'Hồ sơ cần đối soát':fastTrackView.status}</Text>
          {fastTrackLocal?.fastTrack||fastTrackExpiry?<Text>Hạn bắt đầu theo quyền đã tải: {new Date(fastTrackLocal?.fastTrack?.windowEnd??fastTrackExpiry!).toLocaleString('vi-VN')}</Text>:null}
          <Text>Đánh giá đã được máy chủ xác nhận. Các mốc thi công lưu trên máy chỉ được xác nhận sau khi đồng bộ.</Text>
          <View>{fastTrackView.steps.map((step,index)=><View key={step.label}>
            <View >{step.done?<MaterialIcons name="check" size={16} color={colors.brandGold} accessible={false}/>:<Text>{index+1}</Text>}</View>
            <View><Text>{step.label}</Text><Text>{index===0||index===1&&startConfirmed||index===2&&finishConfirmed?'Máy chủ đã xác nhận':index===1&&expiry?'Không được xác nhận trong thời hạn':step.state}</Text></View>
          </View>)}</View>
          {fastTrackLocal?<Text>{normalDraft?.measurements.length} số đo · {normalDraft?.captures.filter(c=>c.purpose==='BEFORE').length} ảnh trước sửa · {normalDraft?.captures.filter(c=>c.purpose==='AFTER').length} ảnh sau sửa</Text>:null}
          <Text>{expiry?'Máy chủ chưa xác nhận mốc bắt đầu trong thời hạn. Kiểm tra khả năng khai báo muộn ở bên dưới.':fastTrackNeedsReview?'Kiểm tra lý do trong Đồng bộ. Hồ sơ đã ký vẫn được giữ trên máy.':fastTrackView.summary}</Text>
          {fastTrackPacket&&!normalSubmitted&&!expiry?<Button appearance="warm" variant="primary" title="Mở hồ sơ trong Đồng bộ" disabled={busy} onPress={()=>router.push({pathname:CREW_SYNC_DETAILS,params:{section:'queue',recordId:fastTrackPacket.id}})}/>:null}
          {!fastTrackPacket&&fastTrackView.action?<Button appearance="warm" variant="primary" title={fastTrackView.title} loading={busy} disabled={busy||reading} onPress={()=>{
            const action=fastTrackView.action;
            if(action==='after')openSignedDraft();
            if(action==='start'||action==='finish'||action==='seal')void normalAction(action);
          }}/>:null}
          {!fastTrackPacket&&fastTrackView.action==='seal'?<Button appearance="warm" variant="text" title="Xem lại số đo và ảnh" disabled={busy} onPress={openSignedDraft}/>:null}
        </View>:null}
        {normalContinuity?<>
           {!normalShowSyncNotice?<Text accessibilityLiveRegion="polite">{normalView.status}</Text>:null}
          <Text>Trạng thái máy chủ trong bản lưu: {state==='Submitted'?'Đã nộp hồ sơ':repair.state==='Assigned'?'Đã phân công':repair.state==='InProgress'?'Đang thi công':'Chưa xác định'}. {operationsConfirmed?'Các mốc thi công đã có xác nhận từ máy chủ.':'Các bước lưu trên thiết bị chưa được máy chủ xác nhận.'}</Text>
           {normalShowSyncNotice?<CrewOfflineNotice
             title={normalSyncProgress?'Đang đồng bộ hồ sơ':!normalSubmitted&&normalSyncIssue?'Chưa đồng bộ xong':normalView.status}
             summary={normalSyncProgress||(!normalSubmitted&&normalSyncIssue)||normalView.summary}
             tone={normalSubmitted?'success':!normalSyncProgress&&(normalSyncIssue||record?.phase==='REJECTED')?'error':'info'}
           />:<Text>{normalView.summary}</Text>}
           {normalView.action?<Button appearance="warm" variant="primary" title={normalSyncProgress?'Đồng bộ hồ sơ':normalView.title} loading={busy} disabled={busy||reading} onPress={()=>{
            const action=normalView.action;
            if(action==='before'||action==='after')openSignedDraft();
            else if(action)void normalAction(action);
          }}/>:<Button appearance="warm" variant="secondary" title="Xem hồ sơ đã gửi" disabled={busy} onPress={()=>router.push('/(crew)/sync')}/>}
           {!busy&&!normalSubmitted&&(normalSyncIssue||record?.phase==='REJECTED')&&record?.id?<Button appearance="warm" variant="text" title="Xem biên nhận đồng bộ" onPress={()=>router.push({pathname:CREW_SYNC_DETAILS,params:{section:'queue',recordId:record.id}})}/>:null}
          {!normalPacket&&(normalView.action==='assessment'||normalView.action==='seal')?<Button appearance="warm" variant="text" title="Xem lại số đo và ảnh" disabled={busy} onPress={()=>openSignedDraft()}/>:null}
        </>:null}
        {!normalContinuity&&!fastTrackContinuity?<>
        {state==='InProgress'&&repair.state==='Assigned'?<Button appearance="warm" title="Mở số đo và ảnh" variant="secondary" disabled={busy} onPress={()=>openSignedDraft()}/>:null}
        {source&&!discoveryOnline&&!usedSnapshot&&assessmentSupported&&(!record||record.phase==='RECONCILED')&&state==='InProgress'&&repair.state==='Assigned'&&repair.currentAssessmentId==null?<Button appearance="warm" title="Ký đánh giá hiện trường" disabledStyle={busy?{backgroundColor:colors.primary}:undefined} disabledTextStyle={busy?{color:colors.onPrimary}:undefined} variant="primary" loading={busy} disabled={busy||stopCodes.length>0&&!stopsSaved} onPress={()=>void prepareRepair('assessment')}/>:null}
        {source&&!discoveryOnline&&!usedSnapshot&&(repair.mode==='Normal'&&approved||repair.mode==='FastTrack'&&fastTrackReady)&&(!record||record.phase==='RECONCILED')&&state==='InProgress'&&repair.state==='Assigned'&&repair.currentAssessmentId!=null&&repair.currentExecutionStartId==null?<Button appearance="warm" title="Ký bắt đầu sửa chữa" variant="primary" loading={busy} disabled={busy} onPress={()=>void prepareRepair('start')}/>:null}
        {source&&!usedSnapshot&&(repair.mode==='Normal'||repair.mode==='FastTrack'&&fastTrackCanFinish)&&(!record||record.phase==='RECONCILED')&&state==='InProgress'&&repair.state==='InProgress'&&repair.currentExecutionStartId!=null&&repair.currentExecutionFinishId==null?<Button appearance="warm" title="Ký kết thúc sửa chữa" variant="primary" loading={busy} disabled={busy} onPress={()=>void prepareRepair('finish')}/>:null}
        </>:null}
        </View>
      </>:record?<>
        <Text accessibilityLiveRegion="polite">{submission
          ?record.phase==='RECONCILED'?'Đã gửi hồ sơ đo kiểm. Theo dõi kết quả đánh giá từ quản lý.':'Hồ sơ đã ký được giữ trên thiết bị. Gửi và kiểm tra biên nhận tại Đồng bộ.'
          :record.phase==='RECONCILED'?'Máy chủ đã xác nhận thao tác nhận / bắt đầu.':'Đã có thao tác nhận / bắt đầu lưu trên thiết bị. Kiểm tra kết quả tại Đồng bộ.'}</Text>
      </>:source&&!localStarted&&['NewAssigned','Accepted'].includes(state)?<>
        <Text>{state==='NewAssigned'?'Nhận và bắt đầu trên thiết bị, sau đó bổ sung số đo và ảnh.':'Bắt đầu trên thiết bị, sau đó bổ sung số đo và ảnh.'} Chưa gửi tới máy chủ.</Text>
        <Button appearance="warm" title={state==='NewAssigned'?'Nhận và bắt đầu offline':'Bắt đầu offline'} variant="primary" loading={busy} disabled={busy} onPress={()=>void prepare()}/>
      </>:localStarted?<View>
        <MaterialIcons name="save-alt" size={20} color={colors.brandGold} accessible={false}/>
        <View><Text>Đã bắt đầu trên thiết bị</Text><Text>Chưa gửi tới máy chủ.</Text></View>
      </View>:<Text>{!source?reading?'Đang đọc trạng thái nhiệm vụ…':'Cần bản lưu hợp lệ để hiển thị các thao tác.':'Bản dữ liệu này không cho phép tạo thao tác nhận / bắt đầu mới.'}</Text>}
      {claimScope ? <CrewLateClaimPanel key={JSON.stringify(claimScope)} scope={claimScope} offlineEntry sourceRevision={record?.terminalItems?.length??0} /> : null}
      {!repair&&source&&(state==='InProgress'||localStarted)&&!submission&&(!record||record.phase==='RECONCILED')?<>
        <View>
          <Text>Hoàn thiện hồ sơ</Text>
          <Text>Lưu nội dung hồ sơ, rồi ký nháp. Khi có mạng, mở Đồng bộ để gửi và kiểm tra kết quả.</Text>
          <View>
            <Button appearance="warm" title="Mở hồ sơ đo kiểm" variant="secondary" disabled={busy} onPress={()=>openSignedDraft()}/>
            <Button appearance="warm" title="Ký hồ sơ từ nháp đã lưu" variant="primary" loading={busy} disabled={busy} onPress={()=>void prepareSubmission()}/>
          </View>
        </View>
      </>:null}
      {notice?<Text accessibilityLiveRegion="polite" style={styles.callout}>{notice}</Text>:null}
    </Card>
  </SafeAreaScreen>;
}
const styles=StyleSheet.create({
  card:{gap:spacing.md},callout:{...typography.bodyMd,color:colors.neutral},
  choices:{flexDirection:'row',gap:spacing.sm,flexWrap:'wrap'},
});
