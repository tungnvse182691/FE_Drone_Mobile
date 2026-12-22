import { useQueryClient } from '@tanstack/react-query';
import { CrewOfflineNotice } from './CrewOfflineNotice';
import React, { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { AppHeader } from '../AppHeader';
import { SafeAreaScreen } from '../SafeAreaScreen';
import { CrewLateClaimPanel } from './CrewLateClaimPanel';
import { CrewOfflinePointPanel } from './CrewOfflinePointPanel';
import { CrewFieldPointWorkflow } from './CrewFieldPointWorkflow';
import { lateClaimScope } from '../../api/crewLateClaim';
import { Card } from '../Card';
import { Button } from '../Button';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { useAuthStore } from '../../store/auth';
import { discoveryRequiresOnlineStart, readOfflineCrewTask, recordOfflineFieldStart, prepareOfflineFieldSubmission } from '../../api/crewOfflineField';
import { readValidatedCrewEditorTask } from '../../api/crewOfflineEditorStorage';
import { canPrepareOfflineRepairFinish, prepareOfflineRepairAssessment, prepareOfflineRepairStart, prepareOfflineRepairFinish, offlineRepairStopConditionsBinding, readOfflineRepairStopConditions, saveOfflineRepairStopConditions, recordFastTrackOfflineStep } from '../../api/crewOfflineRepair';
import { repairDraftInputMessage } from '../../api/crewRepairWorkflow';
import { currentFieldContext, openFieldRuntime, loadFieldDraft, readHistoricalFieldDraft, signedCaptureReady, fieldErrorMessage, type FieldDraft } from '../../api/crewFieldDraft';
import { recordNormalOfflineStep, sealNormalOfflineRepair, syncNormalOfflineDossier, normalOfflineCloseoutConfirmed, type NormalDossierSyncStage } from '../../api/crewNormalOffline';
import { normalOfflinePresentation, normalOfflineSyncProgress, syncStageFailure } from '../../utils/crew-normal-offline-presentation';
import { crewTaskDisplayCode } from '../../utils/display-code';
import { DisplayCodeText } from '../DisplayCodeText';
import { recoverAndDownloadCrewOfflineTask, readOfflineFastTrackEligibility } from '../../api/crewOfflinePreparation';
import { assertNormalOfflineBatch, fastTrackExpiryCheckpoint, openOfflineJournal, sameOfflinePartition, subscribeOfflineJournal, type OfflineJournalRecord } from '../../api/crewOfflineJournal';
import type { OfflineBatchReceipt } from '../../api/crewOfflineWorkflow';
import { offlineRepairDossierTaskId } from '../../api/crewNormalOfflineState';
import { CREW_FIELD_REVIEW, CREW_SYNC_DETAILS } from '../../constants/routes';
import { CrewChainageCard, CrewChainageNotice } from './CrewChainageCard';
import { compareCrewChainage, crewSnapshotAssessmentPosition, crewSnapshotChainage, crewSnapshotSegmentIds } from '../../utils/crew-chainage';
import { FastTrackP1MeasurementError, fastTrackP1Authority, hasFastTrackP1Snapshot } from '../../api/crewFastTrackP1Contract';
import { recordFastTrackP1Step, sealFastTrackP1 } from '../../api/crewFastTrackP1';
import { fastTrackP1MeasurementMessage } from '../../utils/crew-field-presentation';

async function readOfflineTaskForDisplay(identity: QueueIdentity, projectId: string, taskId: string) {
  const source = await readOfflineCrewTask(identity, projectId, taskId, undefined, undefined, 'display');
  const points = source.facts.fieldPointAuthority != null;
  // The snapshot can still be used when the optional saved task detail is unavailable.
  const editorTask = await readValidatedCrewEditorTask(identity, projectId, taskId, source.snapshot,
    points ? 'field-points' : 'task').catch(() => null);
  source.assertCurrent?.();
  const taskCode = editorTask?.detail?.taskCode;
  return { ...source, points, pointTask: points ? editorTask : null, taskCode: typeof taskCode === 'string' ? taskCode.trim() : '' };
}

function selectTaskRecord(rows: OfflineJournalRecord[], identity: QueueIdentity, projectId: string, taskId: string) {
  const signed = rows.filter(row => row.projectId === projectId && row.proof.kind === 'signed-field-batch' &&
    sameOfflinePartition(row.identity, identity) &&
    (JSON.parse(row.body).operations ?? []).some((op: {taskId?: string}) => op.taskId === taskId));
  const dossier = signed.find(row => offlineRepairDossierTaskId(row) === taskId);
  return {record: dossier ?? signed.at(-1) ?? null, dossier};
}

/** Explicit snapshot screen, separate from online permission/error handling. */
export function CrewOfflineFieldTask({projectId,taskId}:{projectId:string;taskId:string}) {
  const identityKey=useSyncExternalStore(useAuthStore.subscribe,()=>JSON.stringify(currentQueueIdentity()));
  const identity=useMemo(()=>JSON.parse(identityKey) as QueueIdentity|null,[identityKey]);
  if(!identity)return <SafeAreaScreen appearance="crew" header={<AppHeader subtitle="Nhiệm vụ offline" showBack fallbackRoute="/(crew)/sync"/>}>
    <CrewOfflineNotice title="Đang khôi phục phiên" summary="Bản lưu trên thiết bị được giữ nguyên." />
  </SafeAreaScreen>;
  return <CrewOfflineFieldTaskSession key={JSON.stringify([identityKey,projectId,taskId])} identity={identity} projectId={projectId} taskId={taskId}/>;
}

/** Remount all task state on a session/resource change; old async handlers keep their original guards. */
function CrewOfflineFieldTaskSession({identity,projectId,taskId}:{identity:QueueIdentity;projectId:string;taskId:string}) {
  const router=useRouter();
  const [source,setSource]=useState<Awaited<ReturnType<typeof readOfflineTaskForDisplay>>|null>(null);
  const [localStarted,setLocalStarted]=useState(false);
  const [normalDraft,setNormalDraft]=useState<FieldDraft|null>(null);
  const [normalSubmitted,setNormalSubmitted]=useState(false);
  const [showSavedDetails,setShowSavedDetails]=useState(false);
  const [fastTrackCanFinish,setFastTrackCanFinish]=useState(false);
  const [fastTrackExpiry,setFastTrackExpiry]=useState<string|null>(null);
  const [stopSource,setStopSource]=useState<string|null>(null),[stopValues,setStopValues]=useState<Record<string,boolean|null>>({}),[stopsSaved,setStopsSaved]=useState(false);
  const [reading,setReading]=useState(true);
  const [record,setRecord]=useState<OfflineJournalRecord|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const [normalSyncStage,setNormalSyncStage]=useState<NormalDossierSyncStage|'preparing'|null>(null);
  const [normalSyncIssue,setNormalSyncIssue]=useState('');
  const [normalSyncRetry,setNormalSyncRetry]=useState(0);
  const [normalRetryExhausted,setNormalRetryExhausted]=useState(false);
  const live=useRef(true),running=useRef(false);
  useFocusEffect(useCallback(()=>{
    let active=true;
    live.current=true;
    // A request may finish while this route is blurred and its UI updates are suppressed.
    setBusy(running.current);
    if(!running.current)setNormalSyncStage(null);
    setReading(true);
    setSource(null);
    if(identity)void (async()=>{
      try {
        const loaded=await readOfflineTaskForDisplay(identity,projectId,taskId);
        if (loaded.points) {
          if (active && live.current && sameQueueIdentity(identity)) setSource(loaded);
          return;
        }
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
      if (source?.points) await recoverAndDownloadCrewOfflineTask(identity,projectId,taskId,undefined,true,'field-points');
      else await recoverAndDownloadCrewOfflineTask(identity,projectId,taskId,undefined,true);
      if (!live.current || !sameQueueIdentity(identity)) return;
      const loaded=await readOfflineTaskForDisplay(identity,projectId,taskId);
      if (loaded.points) {
        if (live.current && sameQueueIdentity(identity)) setSource(loaded);
        return;
      }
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
        setStopSource(binding);setStopValues(observations??{});setStopsSaved(observations!==null);
        setSource(loaded);setFastTrackCanFinish(canFinish);setFastTrackExpiry(fastTrack?.eligibility.executionExpiresAt??null);
        setRecord(selectTaskRecord(rows,identity,projectId,taskId).record);
        setNotice('Đã tải và đối soát bản dữ liệu mới. Lịch sử và gói ký cũ vẫn được giữ nguyên.');
      }
    }catch{if(live.current&&sameQueueIdentity(identity))setNotice('Chưa tải được phiên bản mới. Kiểm tra kết nối và Đồng bộ; bản đã lưu được giữ nguyên.');}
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
    setNormalSyncRetry(0);
    setNormalRetryExhausted(false);
    const syncFeedback=action==='sync'&&repair?.mode==='Normal';
    let lastStage: NormalDossierSyncStage | 'preparing' = 'preparing';
    let lastRetry=0;
    setNormalSyncStage(syncFeedback?'preparing':null);
    try {
      if(action==='sync') {
        const result=await syncNormalOfflineDossier(identity,projectId,taskId,undefined,syncFeedback?(stage,retry)=>{
          lastStage=stage;
          if(retry!=null)lastRetry=retry;
          if(live.current&&sameQueueIdentity(identity)&&retry!=null)setNormalSyncRetry(retry);
          if(live.current&&sameQueueIdentity(identity))setNormalSyncStage(stage);
        }:undefined);
        if(live.current&&sameQueueIdentity(identity)){
          setRecord(result.record);setNormalSubmitted(result.submitted);
          if(syncFeedback&&!result.submitted){
            const exhausted=lastRetry>=10;
            setNormalRetryExhausted(exhausted);
            setNormalSyncIssue(exhausted?'Đã thử lại 10 lần nhưng chưa hoàn tất. Bấm Gửi lại hồ sơ khi kết nối ổn định.':'Hồ sơ vẫn được giữ. Mở Đồng bộ để kiểm tra biên nhận và bước cần tiếp tục.');
          }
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
        if(syncFeedback)setNormalSyncIssue(syncStageFailure(lastStage,error) ?? message);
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
  if (source?.points) return <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Điểm ngoại tuyến" showBack fallbackRoute="/(crew)/sync"/>}>
    {source.taskCode ? <DisplayCodeText value={source.taskCode} label={crewTaskDisplayCode({id:taskId,wo_code:source.taskCode})} style={styles.title}/> : null}
    {source.pointTask ? <CrewFieldPointWorkflow key={source.snapshot.id} task={source.pointTask} offlineOnly/> :
      <Card style={styles.card}>
        <CrewOfflinePointPanel owner={identity} scope={{ projectId, taskId, assignmentId: source.snapshot.assignmentId }} onUpdated={refreshSnapshot}/>
        <Text style={styles.body}>Chưa có chi tiết nhiệm vụ khớp với dữ liệu điểm. Hãy tải lại khi có mạng.</Text>
        <Button appearance="warm" title="Tải lại dữ liệu điểm" variant="primary" loading={busy} disabled={busy} onPress={()=>void refreshSnapshot()}/>
        {!!notice && <CrewOfflineNotice title="Cần kiểm tra bản lưu" summary={notice} tone="error" />}
      </Card>}
  </SafeAreaScreen>;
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
  const openSignedDraft=()=>router.push({pathname:CREW_FIELD_REVIEW,params:{id:taskId,projectId,signed:'1',local:'1'}});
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
  return <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Nhiệm vụ offline" showBack fallbackRoute="/(crew)/sync"/>}>
    <Card style={styles.card}>
      <View style={styles.headingRow}>
        <View style={styles.savedIcon}><MaterialIcons name="save-alt" size={24} color={colors.brandGold} accessible={false}/></View>
        <View style={styles.headingText}>
          {source?.taskCode
            ? <DisplayCodeText value={source.taskCode} label={crewTaskDisplayCode({id:taskId,wo_code:source.taskCode})} style={styles.title}/>
            : <Text style={styles.title}>Nhiệm vụ</Text>}
          <Text style={styles.caption}>{repair?.mode==='Normal'?'Sửa chữa thông thường':repair?.mode==='FastTrack'?'Sửa nhanh':'Đo kiểm hiện trường'} · Bản lưu nhiệm vụ</Text>
        </View>
      </View>
      {pmChainage?<CrewChainageCard view={pmChainage}/>:null}
      {!normalContinuity?<View style={styles.instructions}>
        <Text style={styles.instructionsLabel}>Hướng dẫn nhiệm vụ</Text>
        <Text style={styles.instructionBody}>{pmChainage?.instructions || (source?'Chưa có hướng dẫn trong bản đã tải.':reading?'Đang đọc bản lưu nhiệm vụ…':'Chưa đọc được bản lưu nhiệm vụ.')}</Text>
      </View>:null}
      {!normalStep&&!p1Packet&&!(p1&&localStarted)&&(!source||(!record||record.phase==='RECONCILED')&&(['NewAssigned','Accepted'].includes(state)||!!repair))?<View style={styles.snapshotFooter}>
        <Button appearance="warm" title={source?'Tải phiên bản mới':'Tải và đối soát dữ liệu nhiệm vụ'} icon={<MaterialIcons name="refresh" size={20} color={colors.brandGold} accessible={false}/>} variant="text" style={styles.refreshAction} pressedStyle={styles.pressed} loading={busy} disabled={busy||reading} onPress={()=>void refreshSnapshot()}/>
      </View>:null}
    </Card>
    <Card style={styles.card}>
      <Text style={styles.sectionLabel}>{normalContinuity?'Tiến trình thực hiện':'Bước tiếp theo'}</Text>
      {p1?<>
        <Text accessibilityLiveRegion="polite" style={styles.taskStatus}>{normalSubmitted?'Chờ PM duyệt':p1Packet?.terminalItems?.length?'Hồ sơ cần đối soát':p1Packet?.phase==='RECONCILED'?'Chờ hoàn tất nộp hồ sơ':p1Packet?.phase==='RECEIVED'?'Đang chờ máy chủ xác minh':p1Packet?'Chờ đồng bộ':normalStep>=3?'Đã kết thúc thi công trên thiết bị':normalStep===2?'Đang thi công':p1Started?'Đang làm việc trên thiết bị':'Sửa nhanh ngoại tuyến'}</Text>
        {p1Authority?<View style={styles.instructions}>
          <Text style={styles.caption}>Hạn thi công: {new Date(p1Authority.executionExpiresAt).toLocaleString('vi-VN')}</Text>
          <Text style={styles.caption}>Hạn gửi hồ sơ: {new Date(p1Authority.syncDueAt).toLocaleString('vi-VN')}</Text>
          {p1EvidenceDue&&!normalSubmitted?<Text style={styles.caption}>Hạn gửi ảnh: {new Date(p1EvidenceDue).toLocaleString('vi-VN')}</Text>:null}
        </View>:null}
        {p1Packet&&!normalSubmitted?<Button appearance="warm" variant="primary" title="Mở hồ sơ trong Đồng bộ" onPress={()=>router.push({pathname:CREW_SYNC_DETAILS,params:{section:'queue',recordId:p1Packet.id}})}/>:null}
        {normalSubmitted?<Button appearance="warm" variant="primary" title="Xem hồ sơ đã nộp" onPress={()=>router.push({pathname:'/(crew)/complete',params:{id:taskId,projectId}})}/>:null}
        {!p1Packet&&p1Authority&&!p1Started?<Button appearance="warm" variant="primary" title={state==='NewAssigned'?'Nhận và bắt đầu offline':'Bắt đầu offline'} disabled={busy||reading} loading={busy} onPress={()=>void prepare()}/>:null}
        {!p1Packet&&p1Authority&&p1Started&&normalStep===0?<>
          <Button appearance="warm" title="Mở vị trí, số đo và ảnh trước sửa" variant="secondary" disabled={busy||reading} onPress={openSignedDraft}/>
          {stopSource&&stopCodes.length>0?<View style={styles.section}>
            <Text style={styles.sectionTitle}>Điều kiện dừng thi công</Text>
            {stopCodes.map(code=><View key={code} style={styles.stopItem}>
              <Text style={styles.stopLabel}>{code==='DANGER'?'Nguy hiểm tại hiện trường':code}</Text>
              <View style={styles.stopChoices}>{([{value:true,label:'Có'},{value:false,label:'Không'},{value:null,label:'Chưa rõ'}] as const).map(choice=>
                <Button key={choice.label} appearance="warm" title={choice.label} variant={stopValues[code]===choice.value?'primary':'secondary'}
                  style={styles.stopChoice} disabled={busy} onPress={()=>{setStopValues(values=>({...values,[code]:choice.value}));setStopsSaved(false);}}/>)}</View>
            </View>)}
            {stopsSaved?<Text style={styles.caption}>Đã lưu điều kiện dừng</Text>:<Button appearance="warm" title="Lưu điều kiện dừng" variant="secondary" disabled={busy||!allStopsAnswered} onPress={()=>void saveStops()}/>}
          </View>:null}
          <Button appearance="warm" variant="primary" title="Lưu đánh giá hiện trường" loading={busy} disabled={busy||reading||!beforeReady||!assessmentSupported||stopCodes.length>0&&!stopsSaved} onPress={()=>void p1Action('assessment')}/>
        </>:null}
        {!p1Packet&&p1Authority&&normalStep===1?<><CrewChainageNotice comparison={pmComparison}/><Button appearance="warm" variant="primary" title="Bắt đầu thi công" disabled={busy||reading} loading={busy} onPress={()=>void p1Action('start')}/></>:null}
        {!p1Packet&&p1Authority&&normalStep===2?<Button appearance="warm" variant="primary" title="Kết thúc thi công" disabled={busy||reading} loading={busy} onPress={()=>void p1Action('finish')}/>:null}
        {!p1Packet&&p1Authority&&normalStep===3?<>
          <Button appearance="warm" title="Mở ảnh sau sửa" variant="secondary" disabled={busy||reading} onPress={openSignedDraft}/>
          <Button appearance="warm" variant="primary" title="Ký và lưu hồ sơ" disabled={!afterReady||busy||reading} loading={busy} onPress={()=>void p1Action('seal')}/>
        </>:null}
        {!p1Authority&&!p1Packet?<CrewOfflineNotice title="Chưa xác minh quyền sửa nhanh" summary="Bản đã tải chưa đủ thông tin để mở bước này." tone="error" />:null}
      </>:repair?<>
        {!normalContinuity?<View style={styles.facts}>
          <View style={styles.headingRow}><MaterialIcons name={repair.currentExecutionFinishId!=null?'fact-check':repair.state==='InProgress'?'construction':'assignment'} size={22} color={colors.brandGold} accessible={false}/><Text style={styles.taskStatus}>{repair.state==='Assigned'?'Đã phân công':repair.state==='InProgress'?'Đang thi công':'Chưa xác định'}</Text></View>
          <View style={styles.plan}>
            <Text style={styles.caption}>Phương án xử lý · Trong bản lưu</Text>
            <Text style={styles.body}>{typeof repair.repairPlan==='string'&&repair.repairPlan.trim()?repair.repairPlan:'Chưa có phương án trong bản lưu.'}</Text>
          </View>
        </View>:null}
        {discoveryOnline && repair.currentExecutionStartId == null ? <CrewOfflineNotice title="Cần kết nối mạng" summary="Nhiệm vụ phát sinh cần mạng để nhận việc, đánh giá và bắt đầu thi công." /> : null}
        {!normalContinuity&&!fastTrackContinuity&&record&&record.phase!=='RECONCILED'?<CrewOfflineNotice title="Gói ký đang chờ đối soát" summary="Mở Đồng bộ để gửi hoặc kiểm tra biên nhận." />:null}
        {!normalContinuity&&!fastTrackContinuity&&(usedSnapshot || needsFastTrackRefresh) ? <CrewOfflineNotice title="Cần cập nhật bản lưu"
          summary={usedSnapshot ? needsFastTrackRefresh ? 'Tải bản mới để dùng kết quả đã đối soát.' : 'Thao tác đã xác nhận. Tải bản mới để xem bước tiếp theo.' : 'Tải bản mới để kiểm tra điều kiện sửa nhanh hoặc mốc bắt đầu.'} /> : null}
        {repair.mode==='Normal'&&repair.currentAssessmentId!=null&&repair.currentExecutionStartId==null&&!approved?<CrewOfflineNotice title="Chưa có phê duyệt phương án" summary="Tải phiên bản mới sau khi người phụ trách phê duyệt." tone="error" />:null}
        {!discoveryOnline&&state==='InProgress'&&repair.mode==='FastTrack'&&repair.currentAssessmentId==null&&!assessmentSupported?<CrewOfflineNotice title="Chưa đọc được điều kiện dừng" summary="Tải phiên bản mới trước khi ký đánh giá." tone="error" />:null}
        {!discoveryOnline&&state==='InProgress'&&repair.mode==='FastTrack'&&repair.currentAssessmentId==null&&assessmentSupported&&stopCodes.length>0?<View style={styles.section}>
          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>Điều kiện dừng thi công</Text>
            <Text style={styles.caption}>Chọn theo thực tế; chưa xác định thì chọn Chưa rõ.</Text>
          </View>
          {stopCodes.map((code,index)=><View key={code} style={styles.stopItem}>
            <Text style={styles.stopLabel}>{index+1}. {code==='DANGER'?'Nguy hiểm tại hiện trường':code}</Text>
            <View style={styles.stopChoices}>{([{value:true,label:'Có'},{value:false,label:'Không'},{value:null,label:'Chưa rõ'}] as const).map(choice=>{const selected=Object.prototype.hasOwnProperty.call(stopValues,code)&&stopValues[code]===choice.value;return <Button key={choice.label} appearance="warm" title={choice.label} variant={selected?'primary':'secondary'} icon={selected?<MaterialIcons name="check" size={16} color={colors.onPrimary} accessible={false}/>:undefined} style={styles.stopChoice} disabled={busy} onPress={()=>{if(!running.current){setStopValues(values=>({...values,[code]:choice.value}));setStopsSaved(false);}}}/>;})}</View>
          </View>)}
          {stopsSaved?<View accessibilityLiveRegion="polite" style={styles.savedConfirmation}><MaterialIcons name="check-circle" size={18} color={colors.brandGold} accessible={false}/><Text style={styles.caption}>Đã lưu điều kiện dừng</Text></View>:<Button appearance="warm" title="Lưu điều kiện dừng" variant="secondary" disabled={busy||!allStopsAnswered} onPress={()=>void saveStops()}/>}
          {!allStopsAnswered?<Text style={styles.caption}>Chọn một câu trả lời cho mỗi điều kiện để lưu.</Text>:!stopsSaved?<Text style={styles.caption}>Lưu các câu trả lời trước khi ký đánh giá.</Text>:null}
        </View>:null}
        {repair.mode==='FastTrack'&&!fastTrackContinuity?<View style={styles.section}>
          <Text style={styles.sectionTitle}>Quy trình sửa nhanh</Text>
          {repair.currentExecutionStartId!=null?<Text style={styles.body}>Khi sửa xong, ký kết thúc nếu bản lưu đủ điều kiện hoặc ghi nhận kết thúc khi có mạng. Máy chủ sẽ đối soát thời gian.</Text>:<View style={styles.executionSteps}>
            {['Đánh giá hiện trường','Đồng bộ đánh giá','Chọn cách bắt đầu thi công'].map((label,index)=><View key={label} accessibilityLabel={`${label}${index===executionStep?' · Bước hiện tại':index<executionStep?' · Đã xác nhận':''}`} style={styles.hybridRow}>
              <View style={[styles.stepMarker,index===executionStep&&styles.stepCurrent]}>{index<executionStep?<MaterialIcons name="check" size={16} color={colors.brandGold} accessible={false}/>:<Text style={[styles.caption,index===executionStep&&styles.stepCurrentText]}>{index+1}</Text>}</View>
              <Text style={[styles.stepText,index===executionStep&&styles.stepActiveText]}>{label}</Text>
            </View>)}
          </View>}
          {!assessmentSynced?<Text style={styles.caption}>Cần đồng bộ đánh giá và tải bản mới để máy chủ xác nhận đủ điều kiện trước khi bắt đầu.</Text>:null}
          <Button appearance="warm" title="Mở quy trình khi có mạng" variant={!executionReady&&(assessmentSynced||repair.currentExecutionStartId!=null)?'primary':'secondary'} disabled={busy} onPress={()=>router.push({pathname:'/(crew)/progress',params:{id:taskId,projectId}})}/>
        </View>:null}
        {!normalContinuity&&repair.currentExecutionFinishId!=null?<CrewOfflineNotice title="Đã ghi nhận kết thúc thi công" summary="Kết thúc thi công không phải nghiệm thu. Hồ sơ ảnh sau sửa và số đo thuộc bước nộp riêng khi có nguồn hợp lệ." />:null}
        <View style={styles.finalActions}>
        {repair.currentExecutionStartId==null&&(!normalContinuity||normalView.action==='start')&&
          (!fastTrackContinuity||fastTrackView.action==='start')?<CrewChainageNotice comparison={pmComparison}/>:null}
        {fastTrackContinuity?<View style={styles.section}>
          <Text accessibilityLiveRegion="polite" style={styles.taskStatus}>{expiry?'Mốc bắt đầu chưa được xác nhận':fastTrackNeedsReview?'Hồ sơ cần đối soát':fastTrackView.status}</Text>
          {fastTrackLocal?.fastTrack||fastTrackExpiry?<Text style={styles.caption}>Hạn bắt đầu theo quyền đã tải: {new Date(fastTrackLocal?.fastTrack?.windowEnd??fastTrackExpiry!).toLocaleString('vi-VN')}</Text>:null}
          <Text style={styles.caption}>Đánh giá đã được máy chủ xác nhận. Các mốc thi công lưu trên máy chỉ được xác nhận sau khi đồng bộ.</Text>
          <View style={styles.executionSteps}>{fastTrackView.steps.map((step,index)=><View key={step.label} style={styles.hybridRow}>
            <View style={[styles.stepMarker,step.current&&styles.stepCurrent]}>{step.done?<MaterialIcons name="check" size={16} color={colors.brandGold} accessible={false}/>:<Text style={styles.caption}>{index+1}</Text>}</View>
            <View style={styles.headingText}><Text style={styles.timelineTitle}>{step.label}</Text><Text style={styles.caption}>{index===0||index===1&&startConfirmed||index===2&&finishConfirmed?'Máy chủ đã xác nhận':index===1&&expiry?'Không được xác nhận trong thời hạn':step.state}</Text></View>
          </View>)}</View>
          {fastTrackLocal?<Text style={styles.caption}>{normalDraft?.measurements.length} số đo · {normalDraft?.captures.filter(c=>c.purpose==='BEFORE').length} ảnh trước sửa · {normalDraft?.captures.filter(c=>c.purpose==='AFTER').length} ảnh sau sửa</Text>:null}
          <Text style={styles.body}>{expiry?'Máy chủ chưa xác nhận mốc bắt đầu trong thời hạn. Kiểm tra khả năng khai báo muộn ở bên dưới.':fastTrackNeedsReview?'Kiểm tra lý do trong Đồng bộ. Hồ sơ đã ký vẫn được giữ trên máy.':fastTrackView.summary}</Text>
          {fastTrackPacket&&!normalSubmitted&&!expiry?<Button appearance="warm" variant="primary" title="Mở hồ sơ trong Đồng bộ" disabled={busy} onPress={()=>router.push({pathname:CREW_SYNC_DETAILS,params:{section:'queue',recordId:fastTrackPacket.id}})}/>:null}
          {!fastTrackPacket&&fastTrackView.action?<Button appearance="warm" variant="primary" title={fastTrackView.title} loading={busy} disabled={busy||reading} onPress={()=>{
            const action=fastTrackView.action;
            if(action==='after')openSignedDraft();
            if(action==='start'||action==='finish'||action==='seal')void normalAction(action);
          }}/>:null}
          {!fastTrackPacket&&fastTrackView.action==='seal'?<Button appearance="warm" variant="text" title="Xem lại số đo và ảnh" disabled={busy} onPress={openSignedDraft}/>:null}
          {normalSubmitted?<Button appearance="warm" variant="secondary" title="Xem hồ sơ đã gửi" disabled={busy} onPress={()=>router.push({pathname:'/(crew)/complete',params:{id:taskId,projectId}})}/>:null}
        </View>:null}
        {normalContinuity?<>
           {!normalShowSyncNotice?<Text accessibilityLiveRegion="polite" style={styles.taskStatus}>{normalView.status}</Text>:null}
          <Text style={styles.caption}>Trạng thái máy chủ trong bản lưu: {state==='Submitted'?'Đã nộp hồ sơ':repair.state==='Assigned'?'Đã phân công':repair.state==='InProgress'?'Đang thi công':'Chưa xác định'}. {operationsConfirmed?'Các mốc thi công đã có xác nhận từ máy chủ.':'Các bước lưu trên thiết bị chưa được máy chủ xác nhận.'}</Text>
           <View style={styles.executionSteps}>{normalView.steps.map((step,index)=>{
             const stepStatus=index===5&&normalSyncProgress?'Đang đồng bộ':step.state;
             return <View key={step.label} style={styles.hybridRow} accessible accessibilityLabel={`${step.label}: ${stepStatus}${step.current&&!normalSyncProgress?' · Bước tiếp theo':''}`}>
               <View style={[styles.stepMarker,step.current&&styles.stepCurrent]}>{step.done?<MaterialIcons name="check" size={16} color={colors.brandGold} accessible={false}/>:<Text style={[styles.caption,step.current&&styles.stepCurrentText]}>{index+1}</Text>}</View>
               <View style={styles.headingText}><Text style={[styles.timelineTitle,step.current&&styles.stepActiveText]}>{step.label}</Text><Text style={styles.caption}>{stepStatus}</Text></View>
             </View>;
           })}</View>
           {normalShowSyncNotice?<CrewOfflineNotice
             title={normalSyncProgress?(normalSyncRetry>0?`Đang thử lại lần ${normalSyncRetry}/10`:'Đang đồng bộ hồ sơ'):!normalSubmitted&&normalSyncIssue?(normalRetryExhausted?'Gửi lại hồ sơ':'Chưa đồng bộ xong'):normalView.status}
             summary={normalSyncProgress||(!normalSubmitted&&normalSyncIssue)||normalView.summary}
             tone={normalSubmitted?'success':!normalSyncProgress&&(normalSyncIssue||record?.phase==='REJECTED')?'error':'info'}
           />:<Text style={styles.body}>{normalView.summary}</Text>}
           {normalView.action?<Button appearance="warm" variant="primary" title={normalSyncProgress?'Đồng bộ hồ sơ':!normalSubmitted&&normalRetryExhausted?'Gửi lại hồ sơ':normalView.title} loading={busy} disabled={busy||reading} onPress={()=>{
            const action=normalView.action;
            if(action==='before'||action==='after')router.push({pathname:'/(crew)/field-review',params:{id:taskId,projectId,signed:'1',local:'1'}});
            else if(action)void normalAction(action);
          }}/>:<Button appearance="warm" variant="secondary" title="Xem hồ sơ đã gửi" disabled={busy} onPress={()=>router.push({pathname:'/(crew)/complete',params:{id:taskId,projectId}})}/>}
           {!busy&&!normalSubmitted&&(normalSyncIssue||record?.phase==='REJECTED')&&record?.id?<Button appearance="warm" variant="text" title="Xem biên nhận đồng bộ" onPress={()=>router.push({pathname:CREW_SYNC_DETAILS,params:{section:'queue',recordId:record.id}})}/>:null}
          {!normalPacket&&(normalView.action==='assessment'||normalView.action==='seal')?<Button appearance="warm" variant="text" title="Xem lại số đo và ảnh" disabled={busy} onPress={()=>router.push({pathname:'/(crew)/field-review',params:{id:taskId,projectId,signed:'1',local:'1'}})}/>:null}
        </>:null}
        {!normalContinuity&&!fastTrackContinuity?<>
        {state==='InProgress'&&repair.state==='Assigned'?<Button appearance="warm" title="Mở số đo và ảnh" variant="secondary" style={styles.secondaryAction} disabled={busy} onPress={()=>router.push({pathname:'/(crew)/field-review',params:{id:taskId,projectId,signed:'1'}})}/>:null}
        {source&&!discoveryOnline&&!usedSnapshot&&assessmentSupported&&(!record||record.phase==='RECONCILED')&&state==='InProgress'&&repair.state==='Assigned'&&repair.currentAssessmentId==null?<Button appearance="warm" title="Ký đánh giá hiện trường" variant="primary" disabledStyle={busy?styles.loadingAction:undefined} disabledTextStyle={busy?styles.loadingActionText:undefined} loading={busy} disabled={busy||stopCodes.length>0&&!stopsSaved} onPress={()=>void prepareRepair('assessment')}/>:null}
        {source&&!discoveryOnline&&!usedSnapshot&&(repair.mode==='Normal'&&approved||repair.mode==='FastTrack'&&fastTrackReady)&&(!record||record.phase==='RECONCILED')&&state==='InProgress'&&repair.state==='Assigned'&&repair.currentAssessmentId!=null&&repair.currentExecutionStartId==null?<Button appearance="warm" title="Ký bắt đầu sửa chữa" variant="primary" disabledStyle={busy?styles.loadingAction:undefined} disabledTextStyle={busy?styles.loadingActionText:undefined} loading={busy} disabled={busy} onPress={()=>void prepareRepair('start')}/>:null}
        {source&&!usedSnapshot&&(repair.mode==='Normal'||repair.mode==='FastTrack'&&fastTrackCanFinish)&&(!record||record.phase==='RECONCILED')&&state==='InProgress'&&repair.state==='InProgress'&&repair.currentExecutionStartId!=null&&repair.currentExecutionFinishId==null?<Button appearance="warm" title="Ký kết thúc sửa chữa" variant="primary" disabledStyle={busy?styles.loadingAction:undefined} disabledTextStyle={busy?styles.loadingActionText:undefined} loading={busy} disabled={busy} onPress={()=>void prepareRepair('finish')}/>:null}
        </>:null}
        </View>
      </>:record?<>
        <Text accessibilityLiveRegion="polite" style={styles.body}>{submission
          ?record.phase==='RECONCILED'?'Đã gửi hồ sơ đo kiểm. Theo dõi kết quả đánh giá từ quản lý.':'Hồ sơ đã ký được giữ trên thiết bị. Gửi và kiểm tra biên nhận tại Đồng bộ.'
          :record.phase==='RECONCILED'?'Máy chủ đã xác nhận thao tác nhận / bắt đầu.':'Đã có thao tác nhận / bắt đầu lưu trên thiết bị. Kiểm tra kết quả tại Đồng bộ.'}</Text>
      </>:source&&!localStarted&&['NewAssigned','Accepted'].includes(state)?<>
        <Text style={styles.body}>{state==='NewAssigned'?'Nhận và bắt đầu trên thiết bị, sau đó bổ sung số đo và ảnh.':'Bắt đầu trên thiết bị, sau đó bổ sung số đo và ảnh.'} Chưa gửi tới máy chủ.</Text>
        <Button appearance="warm" title={state==='NewAssigned'?'Nhận và bắt đầu offline':'Bắt đầu offline'} variant="primary" disabledStyle={busy?styles.loadingAction:undefined} disabledTextStyle={busy?styles.loadingActionText:undefined} loading={busy} disabled={busy} onPress={()=>void prepare()}/>
      </>:localStarted?<View style={styles.localStatus}>
        <MaterialIcons name="save-alt" size={20} color={colors.brandGold} accessible={false}/>
        <View style={styles.headingText}><Text style={styles.status}>Đã bắt đầu trên thiết bị</Text><Text style={styles.caption}>Chưa gửi tới máy chủ.</Text></View>
      </View>:<Text style={styles.body}>{!source?reading?'Đang đọc trạng thái nhiệm vụ…':'Cần bản lưu hợp lệ để hiển thị các thao tác.':'Bản dữ liệu này không cho phép tạo thao tác nhận / bắt đầu mới.'}</Text>}
      {claimScope ? <CrewLateClaimPanel key={JSON.stringify(claimScope)} scope={claimScope} offlineEntry sourceRevision={record?.terminalItems?.length??0} /> : null}
      {!repair&&source&&(state==='InProgress'||localStarted)&&!submission&&(!record||record.phase==='RECONCILED')?<>
        <View style={styles.nextStep}>
          <Text style={styles.status}>Hoàn thiện hồ sơ</Text>
          <Text style={styles.body}>Lưu nội dung hồ sơ, rồi ký nháp. Khi có mạng, mở Đồng bộ để gửi và kiểm tra kết quả.</Text>
          <View style={styles.actions}>
            <Button appearance="warm" title="Mở hồ sơ đo kiểm" variant="secondary" style={styles.secondaryAction} disabled={busy} onPress={()=>router.push({pathname:'/(crew)/field-review',params:{id:taskId,projectId,signed:'1'}})}/>
            <Button appearance="warm" title="Ký hồ sơ từ nháp đã lưu" variant="primary" disabledStyle={busy?styles.loadingAction:undefined} disabledTextStyle={busy?styles.loadingActionText:undefined} loading={busy} disabled={busy} onPress={()=>void prepareSubmission()}/>
          </View>
        </View>
      </>:null}
      {notice?<CrewOfflineNotice title="Cập nhật nhiệm vụ" summary={notice} tone={notice.includes('đã nhận') || notice.includes('đã đồng bộ') ? 'success' : 'error'} />:null}
    </Card>
    {normalContinuity?<Card style={styles.card}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>Thông tin nhiệm vụ</Text>
      <View style={styles.instructions}><Text style={styles.instructionsLabel}>Hướng dẫn</Text><Text style={styles.instructionBody}>{pmChainage?.instructions || 'Chưa có hướng dẫn trong bản đã tải.'}</Text></View>
      <View style={styles.instructions}><Text style={styles.instructionsLabel}>Phương án xử lý</Text><Text style={styles.body}>{typeof repair?.repairPlan==='string'&&repair.repairPlan.trim()?repair.repairPlan:'Chưa có phương án trong bản lưu.'}</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Thông tin bản lưu" accessibilityState={{expanded:showSavedDetails}} onPress={()=>setShowSavedDetails(value=>!value)} style={styles.detailsToggle}>
        <Text style={styles.instructionsLabel}>Thông tin bản lưu</Text><MaterialIcons name={showSavedDetails?'expand-less':'expand-more'} size={22} color={colors.secondary} accessible={false}/>
      </Pressable>
      {showSavedDetails?<View style={styles.instructions}>
        {source?<Text style={styles.caption}>Đã tải: {new Date(source.snapshot.downloadedAt).toLocaleString('vi-VN')}</Text>:null}
        <Text style={styles.caption}>Các bước trên thiết bị chưa thay cho xác nhận máy chủ. Mốc thi công, nộp hồ sơ và nghiệm thu là các bước riêng.</Text>
        <Button appearance="warm" variant="text" title="Mở Đồng bộ và biên nhận" onPress={()=>router.push('/(crew)/sync')}/>
      </View>:null}
    </Card>:null}
  </SafeAreaScreen>;
}
const styles=StyleSheet.create({
  card:{gap:spacing.md,marginBottom:spacing.md,borderRadius:radius.lg,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface},
  title:{...typography.titleMd,color:colors.neutral},
  body:{...typography.bodyMd,color:colors.secondary},
  instructionBody:{...typography.bodyMd,color:colors.neutral},
  caption:{...typography.caption,color:colors.secondary},
  headingRow:{flexDirection:'row',alignItems:'center',gap:spacing.sm},
  headingText:{flex:1,gap:spacing.xs},
  savedIcon:{width:40,height:40,borderRadius:radius.md,backgroundColor:colors.accentSubtle,alignItems:'center',justifyContent:'center'},
  instructions:{gap:spacing.xs},
  instructionsLabel:{...typography.labelLg,color:colors.secondary},
  detailsToggle:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:spacing.sm,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border},
  snapshotFooter:{gap:spacing.sm,borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.sm},
  localStatus:{flexDirection:'row',alignItems:'flex-start',gap:spacing.sm,padding:spacing.sm,borderRadius:radius.md,backgroundColor:colors.accentSubtle},
  nextStep:{gap:spacing.xs},
  actions:{gap:spacing.sm,marginTop:spacing.sm},
  pressed:{backgroundColor:colors.surfaceAlt},
  facts:{gap:spacing.md},
  plan:{gap:spacing.sm},
  sectionLabel:{...typography.titleMd,color:colors.neutral},
  taskStatus:{...typography.titleMd,color:colors.neutral,flex:1},
  section:{gap:spacing.md,marginTop:spacing.sm,borderTopWidth:1,borderTopColor:colors.divider,paddingTop:spacing.lg},
  sectionHeading:{gap:spacing.xs},
  sectionTitle:{...typography.titleMd,color:colors.neutral},
  savedConfirmation:{flexDirection:'row',alignItems:'center',gap:spacing.xs},
  executionSteps:{gap:spacing.md},
  hybridRow:{flexDirection:'row',alignItems:'center',gap:spacing.sm},
  stepMarker:{width:24,height:24,borderRadius:radius.full,backgroundColor:colors.surfaceAlt,alignItems:'center',justifyContent:'center'},
  stepCurrent:{backgroundColor:colors.primary},
  stepCurrentText:{color:colors.onPrimary},
  stepText:{...typography.bodyMd,color:colors.secondary,flex:1},
  timelineTitle:{...typography.bodyMd,color:colors.secondary},
  stepActiveText:{...typography.labelLg,color:colors.neutral},
  status:{...typography.labelLg,color:colors.neutral},
  callout:{...typography.bodyMd,color:colors.secondary,padding:spacing.md,borderRadius:radius.md,backgroundColor:colors.accentSubtle,gap:spacing.sm},
  refreshAction:{borderWidth:1,borderColor:colors.border},
  secondaryAction:{borderColor:colors.border},
  loadingAction:{backgroundColor:colors.primary},
  loadingActionText:{color:colors.onPrimary},
  finalActions:{gap:spacing.sm,marginTop:spacing.sm},
  stopItem:{gap:spacing.sm},
  stopLabel:{...typography.bodyMd,color:colors.neutral},
  stopChoices:{flexDirection:'row',flexWrap:'wrap',gap:spacing.xs},
  stopChoice:{minHeight:48,minWidth:48,paddingVertical:spacing.sm,paddingHorizontal:spacing.sm,flexGrow:1,flexBasis:'auto'},
});
