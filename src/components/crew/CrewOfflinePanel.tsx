import { displayCode } from '../../utils/display-code';
import { DisplayCodeText } from '../DisplayCodeText';
import { CrewOfflineNotice } from './CrewOfflineNotice';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native';
import { CrewPressable as Pressable } from './CrewMotion';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { syncStageFailure } from '../../utils/crew-normal-offline-presentation';
import { normalOfflineBatchTaskId, offlineRepairDossierTaskId } from '../../api/crewNormalOfflineState';
import { normalOfflineCloseoutConfirmed, syncNormalOfflineDossier, type NormalDossierSyncStage } from '../../api/crewNormalOffline';
import { MaterialIcons } from '@expo/vector-icons';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';
import { Card } from '../Card';
import { Button } from '../Button';
import { isCrewResourceId } from '../../api/crewApi';
import { recoverAndDownloadCrewOfflineTask } from '../../api/crewOfflinePreparation';
import { inspectOfflineDevice, reconcileDeviceIntent } from '../../api/crewOfflineDevice';
import { dispatchOfflineIntent, offlineNativeBlock } from '../../api/crewOfflineWorkflow';
import { reconcileSignedBatch, recoverSignedOrigins, reconcileStartIntent } from '../../offline/crewSignedSync';
import { fastTrackExpiryCheckpoint, openOfflineJournal, sameOfflinePartition, subscribeOfflineJournal, type OfflineJournalRecord } from '../../api/crewOfflineJournal';
import { checkSignedQueueRecovery, recoveryRegistrationKey, retrySignedRecovery, signedEvidenceUploadFailure, signedRecoveryFailure, signedRecoveryTarget, signedSyncLocalFailure,
  type RecoveryFailure, type SignedRecoveryTarget } from '../../api/crewSyncRecovery';
import { offlineQaWrappedSoftwareAllowed } from '../../../modules/roadguard-offline-crypto';
import { sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { sendSignedFieldIntent } from '../../offline/crewSignedSync';
import { fieldErrorMessage } from '../../api/crewFieldDraft';
import { CREW_SYNC_DETAILS } from '../../constants/routes';
import { fieldTaskWithNewAcknowledgment, signedFieldTaskSource } from '../../api/crewFieldTaskRecovery';
import { crewOfflineTaskReference, crewSignedDossierPresentation } from '../../utils/crew-offline-record-presentation';
import { fieldMeasurementTitle } from '../../utils/crew-field-presentation';
import { readRetainedCrewTaskPresentation } from '../../api/crewLocalDrafts';

export type CrewOfflineSection = 'all' | 'overview' | 'queue' | 'downloads' | 'device';

function pendingEvidence(r:OfflineJournalRecord):boolean {
  return ((r.receipt as {items?:{originId?:string;durableAcknowledgment?:boolean;state?:string;code?:string}[]})?.items??[])
    .some(i=>!r.terminalItems?.some(t=>t.originId===i.originId)&&!r.verifiedItems?.some(v=>v.originId===i.originId)&&
      !i.durableAcknowledgment&&i.state==='PENDING_DEPENDENCY'&&['evidence_upload_required','evidence_verification_pending'].includes(i.code??''));
}
function evidenceLabel(r: OfflineJournalRecord): string {
  const items = (r.receipt as { items?: { originId?: string; code?: string; state?: string; durableAcknowledgment?: boolean }[] })?.items ?? [];
  return items.some(item => item.code === 'evidence_upload_required' && item.state === 'PENDING_DEPENDENCY' && !item.durableAcknowledgment &&
    !r.terminalItems?.some(value => value.originId === item.originId) && !r.verifiedItems?.some(value => value.originId === item.originId)) ? 'Chờ tải ảnh' : 'Chờ xác minh ảnh';
}
function phaseLabel(r:OfflineJournalRecord):string {
  if(r.terminalItems?.length)return 'Cần xử lý';
  if(r.phase==='RECEIVED'&&pendingEvidence(r))return evidenceLabel(r);
  return ({RECONCILED:'Đã xác nhận',RECEIVED:'Cần đối soát',UNKNOWN_OUTCOME:'Chưa xác định kết quả',IN_FLIGHT:'Chưa xác định kết quả',PREPARED:'Đang chờ đồng bộ',CONFLICT:'Dữ liệu đã thay đổi',REJECTED:'Chưa được chấp nhận'} as Record<string,string>)[r.phase]??'Chưa xác nhận';
}
function terminalMessage(record: OfflineJournalRecord): string {
  const items = record.terminalItems ?? [];
  if (fastTrackExpiryCheckpoint(record))
    return 'Máy chủ chưa xác nhận mốc bắt đầu trong thời hạn. Mở khai báo muộn để kiểm tra hồ sơ đã lưu.';
  if (items.some(item => item.code === 'fast_track_prerequisites_not_met'))
    return 'Máy chủ xác nhận chưa đủ điều kiện sửa nhanh. Mở nhiệm vụ để kiểm tra điều kiện hiện tại.';
  if (items.some(item => item.state === 'STALE_SNAPSHOT' || item.code === 'concurrency_conflict'))
    return 'Dữ liệu nguồn đã thay đổi. Mở nhiệm vụ khi có mạng để kiểm tra phiên bản mới; giữ gói cũ để đối soát.';
  if (items.some(item => item.code === 'access_forbidden'))
    return 'Không còn đủ quyền gửi hồ sơ. Kiểm tra phân công với người phụ trách; dữ liệu trên máy được giữ nguyên.';
  if (items.some(item => item.code === 'evidence_declaration_required')) {
    let observation = false;
    try {
      const operations = JSON.parse(record.body).operations ?? [];
      observation = items.filter(item => item.code === 'evidence_declaration_required').every(item =>
        operations.some((operation: {originId?: string; kind?: string; fieldSubmission?: {visitObservation?: unknown}}) =>
          operation.originId === item.originId && operation.kind === 'FIELD_SUBMISSION' && !!operation.fieldSubmission?.visitObservation));
    } catch { /* Unknown saved payload: retain the generic server reason. */ }
    return (observation ? 'Ghi nhận quan sát chưa được máy chủ chấp nhận. Nhờ người phụ trách đối soát kết quả lần gửi này.'
      : 'Hồ sơ này bị từ chối vì thiếu ảnh. Mở nhiệm vụ để kiểm tra yêu cầu và chuẩn bị hồ sơ hợp lệ.') + ' Gói đã ký và nháp vẫn được giữ để đối soát.';
  }
  return 'Máy chủ chưa chấp nhận một số thao tác. Nhờ người phụ trách kiểm tra kết quả lần gửi này; dữ liệu trên máy được giữ nguyên.';
}
function snapshotCode(record: OfflineJournalRecord) {
  const snapshot = (record.receipt as { snapshot?: { taskCode?: string; displayCode?: string } })?.snapshot;
  return snapshot?.taskCode?.trim() || snapshot?.displayCode?.trim();
}
function recordHeading(record: OfflineJournalRecord, sources: OfflineJournalRecord[], identity: QueueIdentity): string {
  const kind = String(record.proof.kind);
  const base = ({
    'signed-field-batch': 'Hồ sơ hiện trường', 'start-reconciliation': 'Bắt đầu nhiệm vụ', enrollment: 'Đăng ký thiết bị',
    snapshot: 'Dữ liệu nhiệm vụ', revocation: 'Thu hồi thiết bị', safety: 'An toàn hiện trường',
    'review-request': 'Yêu cầu xem xét lại', 'handover-export': 'Gói bàn giao đã tạo', 'handover-import': 'Hồ sơ nhận bàn giao',
  } as Record<string, string>)[kind] ?? 'Thao tác đã lưu';
  const short = (code: string) => displayCode(code, {peers: sources.map(snapshotCode)});
  if (kind === 'snapshot') return snapshotCode(record) ? short(snapshotCode(record)!) : base;
  const source = crewOfflineTaskReference(record, sources, identity);
  return source?.taskCode ? short(source.taskCode) : source ? `Tham chiếu nhiệm vụ ${displayCode(source.taskId)}` : base;
}
const preparationKinds = new Set(['snapshot', 'enrollment', 'revocation']);
const recoveryTimeoutMs = 8_000;
const recoveryRetryMs = [5_000,10_000,20_000,30_000];
type ProgressStage = NormalDossierSyncStage | 'preparing';
const syncStageText: Record<ProgressStage,string> = {
  assignment:'Đang kiểm tra phân công với máy chủ…',
  preparing:'Đang chuẩn bị hồ sơ…', upload_recover:'Đang phục hồi lượt tải ảnh…', upload_urls:'Đang chuẩn bị tải ảnh…',
  upload_put:'Đang tải ảnh bằng chứng…', upload_complete:'Đang xác nhận ảnh đã tải…',
  upload_verify:'Đang chờ máy chủ xác minh ảnh…', batch_receipt:'Đang gửi gói đã ký…',
  reconcile:'Đang đối soát biên nhận…', closeout:'Đang hoàn tất hồ sơ sửa chữa…',
};
const syncStages: ProgressStage[] = ['assignment','preparing','upload_urls','upload_put','upload_complete','upload_verify','batch_receipt','reconcile','closeout'];
const syncStageLabel: Record<ProgressStage,string> = {
  assignment:'Phân công', preparing:'Chuẩn bị', upload_recover:'Phục hồi ảnh', upload_urls:'Chuẩn bị ảnh',
  upload_put:'Tải ảnh', upload_complete:'Xác nhận ảnh', upload_verify:'Xác minh ảnh',
  batch_receipt:'Gửi gói', reconcile:'Đối soát', closeout:'Hoàn tất',
};
type RecoveryStatus = 'checking' | 'ready' | RecoveryFailure;
const recoveryMessage: Record<Exclude<RecoveryStatus,'ready'>,string> = {
  checking:'Đang kiểm tra quyền đồng bộ...',
  offline:'Kết nối mạng để gửi hồ sơ. Hồ sơ vẫn được giữ trên thiết bị.',
  timeout:'Kiểm tra quyền đồng bộ quá thời gian. Hồ sơ vẫn được giữ trên thiết bị.',
  unavailable:'Chưa kết nối được dịch vụ đồng bộ. Hồ sơ vẫn được giữ trên thiết bị.',
  session:'Cần khôi phục phiên đăng nhập để gửi hồ sơ. Hồ sơ vẫn được giữ trên thiết bị.',
  forbidden:'Không còn truy cập được nhiệm vụ hoặc quyền đồng bộ. Liên hệ người phụ trách để kiểm tra.',
  device:'Chưa xác minh được thiết bị đã ký hồ sơ. Dữ liệu vẫn được giữ trên thiết bị.',
  failed:'Chưa kiểm tra được quyền đồng bộ. Hồ sơ vẫn được giữ trên thiết bị.',
};
/** Real Crew sync route, actor/session keyed by parent. Read never changes pending/legacy state. */
export function CrewOfflinePanel({identity, refreshSignal=0, section='all', recordId}:{identity:QueueIdentity; refreshSignal?: number; section?: CrewOfflineSection; recordId?: string}) {
  const router=useRouter();
  const [probe,setProbe]=useState<Awaited<ReturnType<typeof inspectOfflineDevice>>|null>(null);
  const [records,setRecords]=useState<OfflineJournalRecord[]>([]),[confirmedSnapshots,setConfirmedSnapshots]=useState<Set<string>>(new Set()),[revokedRegistrations,setRevokedRegistrations]=useState<Set<string>>(new Set()),[error,setError]=useState<{ title: string; summary: string; recordId?: string } | null>(null),[busy,setBusy]=useState(false);
  const confirmedRegistrations=useRef(new Set<string>());
  const [focused,setFocused]=useState(false);
  const [foreground,setForeground]=useState(AppState.currentState!=='background'&&AppState.currentState!=='inactive');
  const [recoveryRevision,recheckRecovery]=useState(0);
  const [diagnosticRevision,recheckDiagnostics]=useState(0);
  const [recoveryStates,setRecoveryStates]=useState<Record<string,RecoveryStatus>>({});
  const [failedEvidence,setFailedEvidence]=useState<Record<string,{summary:string;uploadIds:string[]}>>({});
  const [showDiagnostics,setShowDiagnostics]=useState(false);
  const [showHistory,setShowHistory]=useState(false);
  const [showPreparation, setShowPreparation] = useState(false);
  const queryClient = useQueryClient();
  const [closedDossiers,setClosedDossiers] = useState<Set<string>>(new Set());
  const [taskPresentation,setTaskPresentation] = useState<Record<string,{taskCode:string|null;taskKind:string|null}>>({});
  const [loaded, setLoaded] = useState(false);
  const [expandedTasks, setExpandedTasks] = useState<string[]>([]);
  const [expandedRecords, setExpandedRecords] = useState<string[]>([]);
  const [progress,setProgress]=useState('');
  const [autoRetry,setAutoRetry]=useState(0);
  const [incomplete,setIncomplete]=useState<Set<string>>(new Set());
  const [activeOperation,setActiveOperation]=useState<{id:string;stage:ProgressStage}|null>(null);
  const sequence=useRef(0),running=useRef(false),refreshQueued=useRef(false);
  useEffect(()=>()=>{sequence.current++;},[]);
  const applyRows=useCallback(async(rows:OfflineJournalRecord[],n:number)=>{
    const visible = rows.filter(r=>r.proof.kind!=='admission-upload'&&r.proof.kind!=='session-confirm');
    const presentations = await Promise.all(visible.map(async r => {
      const source = crewOfflineTaskReference(r, rows, identity);
      if (!source) return null;
      const metadata = await readRetainedCrewTaskPresentation({...identity,scope:r.identity.scope},
        {projectId:r.projectId,taskId:source.taskId},()=>n===sequence.current&&sameQueueIdentity(identity));
      return [r.id,metadata] as const;
    }));
    const confirmed = await Promise.all(visible.filter(r=>r.phase==='RECONCILED'&&offlineRepairDossierTaskId(r))
      .map(async r=>await normalOfflineCloseoutConfirmed(identity,r).catch(()=>false) ? r.id : null));
    if(n===sequence.current&&sameQueueIdentity(identity)){
      const confirmedRows=rows.filter(r=>r.proof.kind==='session-confirm'&&r.phase==='RECONCILED'&&sameQueueIdentity(r.identity,identity));
      confirmedRegistrations.current=new Set(confirmedRows.map(r=>recoveryRegistrationKey(r.projectId,r.proof.registrationId)));
      setConfirmedSnapshots(new Set(confirmedRows.flatMap(r=>Array.isArray(r.proof.snapshotIds)?r.proof.snapshotIds.map(String):[])));
      setRevokedRegistrations(new Set(rows.filter(r=>r.proof.kind==='revocation'&&sameOfflinePartition(r.identity,identity))
        .map(r=>recoveryRegistrationKey(r.projectId,r.proof.registrationId))));
      setClosedDossiers(new Set(confirmed.filter((id):id is string=>id!==null)));
      setTaskPresentation(Object.fromEntries(presentations.filter((value):value is NonNullable<typeof value>=>value!==null)));
      setRecords(visible);
    }
  },[identity]);
  const refresh=useCallback(async function readJournal(interactive=true){
    if(!sameQueueIdentity(identity))return;
    if(running.current){refreshQueued.current=true;return;}
    running.current=true;setBusy(true);
    if(interactive){setError(null);setProgress('');}
    const n=++sequence.current;
    try {
      const j=await openOfflineJournal(identity),rows=await j.list();
      if(n!==sequence.current||!sameQueueIdentity(identity))return;
      await applyRows(rows,n);
      if(n===sequence.current&&sameQueueIdentity(identity))setError(previous=>previous?.title==='Nhật ký trên thiết bị'?null:previous);
    }catch {if(n===sequence.current&&sameQueueIdentity(identity))setError({ title: 'Nhật ký trên thiết bị', summary: 'Không đọc được thông tin thiết bị hoặc nhật ký; dữ liệu được giữ nguyên.' });}
    finally {
      running.current=false;
      if(n===sequence.current&&sameQueueIdentity(identity)){
        setBusy(false);setLoaded(true);
        if(refreshQueued.current){refreshQueued.current=false;void readJournal(false);}
      }
    }
  },[identity,applyRows]);
  useEffect(()=>{if(refreshSignal>0){void refresh();recheckRecovery(revision=>revision+1);}},[refresh,refreshSignal]);
  useFocusEffect(useCallback(()=>{
    setFocused(true);
    void refresh();
    const unsubscribe=subscribeOfflineJournal(identity,()=>void refresh(false));
    const lifecycle=AppState.addEventListener('change',state=>{
      setForeground(state==='active');
      if(state==='active'){void refresh(false);recheckRecovery(revision=>revision+1);}
    });
    return ()=>{unsubscribe();lifecycle.remove();setFocused(false);setRecoveryStates({});};
  },[identity,refresh]));
  const journalReadable=loaded&&error?.title!=='Nhật ký trên thiết bị';
  useEffect(()=>{
    if(!focused||!journalReadable||section==='queue')return;
    let active=true;
    // Diagnostics are independent of queue hydration and send readiness.
    void inspectOfflineDevice(identity).then(p=>{
      if(active&&sameQueueIdentity(identity))setProbe(p);
    }).catch(()=>{if(active&&sameQueueIdentity(identity))setProbe(null);});
    return ()=>{active=false;};
  },[focused,journalReadable,identity,section,diagnosticRevision]);
  const closeoutPending=(r:OfflineJournalRecord)=>r.phase==='RECONCILED'&&!!offlineRepairDossierTaskId(r)&&!closedDossiers.has(r.id);
  const revoked=(r:OfflineJournalRecord)=>revokedRegistrations.has(recoveryRegistrationKey(r.projectId,r.proof.registrationId));
  const jobs=new Map<string,{target:SignedRecoveryTarget; oldSession:boolean}>();
  if(section==='queue'||section==='all')for(const r of records){
    if(!canSendSignedRecord(r)&&!fastTrackExpiryCheckpoint(r)&&(!canReconcileRecord(r)||canReadSignedResult(r)))continue;
    const target=signedRecoveryTarget(r,identity);
    if(!target||revoked(r))continue;
    const key=JSON.stringify(target),prior=jobs.get(key);
    jobs.set(key,{target,oldSession:!!prior?.oldSession||!sameQueueIdentity(r.identity,identity)});
  }
  // Keep a stable dependency across local re-reads and receipt updates.
  const recoveryPlan=JSON.stringify([...jobs.entries()]);
  useEffect(()=>{
    if(!focused||!foreground)return;
    const plan=JSON.parse(recoveryPlan) as [string,{target:SignedRecoveryTarget;oldSession:boolean}][];
    let active=true;
    const cleanups=plan.map(([key,{target,oldSession}])=>{
      let retry: ReturnType<typeof setTimeout> | undefined, controller: AbortController | undefined;
      const update=(status:RecoveryStatus)=>{
        if(active&&sameQueueIdentity(identity))setRecoveryStates(states=>({...states,[key]:status}));
      };
      const check=async(attempt:number)=>{
        if(!active||!sameQueueIdentity(identity))return;
        update('checking');
        const operation=new AbortController();
        controller=operation;
        let timedOut=false;
        const timeout=setTimeout(()=>{timedOut=true;operation.abort();},recoveryTimeoutMs);
        const cancelled=new Promise<never>((_,reject)=>{
          operation.signal.addEventListener('abort',()=>reject(Error('offline_recovery_cancelled')),{once:true});
        });
        try {
          const needsConfirmation=oldSession&&!confirmedRegistrations.current.has(recoveryRegistrationKey(target.projectId,target.registrationId));
          await Promise.race([checkSignedQueueRecovery(identity,target,needsConfirmation,operation.signal),cancelled]);
          update('ready');
        } catch(error) {
          if(!active||!sameQueueIdentity(identity))return;
          const failure=timedOut?'timeout':signedRecoveryFailure(error);
          update(failure);
          if(retrySignedRecovery(failure))retry=setTimeout(()=>void check(attempt+1),recoveryRetryMs[Math.min(attempt,recoveryRetryMs.length-1)]);
        } finally {
          clearTimeout(timeout);
        }
      };
      void check(0);
      return ()=>{clearTimeout(retry);controller?.abort();};
    });
    return ()=>{active=false;cleanups.forEach(stop=>stop());};
  },[focused,foreground,identity,recoveryPlan,recoveryRevision]);
  // Network recovery is not guaranteed to emit an AppState event. Keep the
  // authority preflight fresh while this screen is visible so a connection
  // that returns after the bounded retry window can enable sending again.
  useEffect(()=>{
    if(!focused||!foreground||!recoveryPlan)return;
    const timer=setInterval(()=>recheckRecovery(revision=>revision+1),15_000);
    return ()=>clearInterval(timer);
  },[focused,foreground,recoveryPlan]);
  const signedStatus=(r:OfflineJournalRecord):RecoveryStatus=>{
    const target=signedRecoveryTarget(r,identity);
    if(!target)return 'failed';
    if(revoked(r))return 'device';
    return recoveryStates[JSON.stringify(target)]??'checking';
  };
  const canRecoverSignedBatch=(r:OfflineJournalRecord)=>focused&&foreground&&signedStatus(r)==='ready';
  function canReadSignedResult(record: OfflineJournalRecord) {
    return sameQueueIdentity(record.identity,identity) || (sameOfflinePartition(record.identity,identity) && !revoked(record) &&
      confirmedRegistrations.current.has(recoveryRegistrationKey(record.projectId,record.proof.registrationId)));
  }
  function retryNormalReceipt(record:OfflineJournalRecord) {
    // A received NORMAL packet resumes with readback. Only a reconciled
    // packet can proceed to closeout, using the existing journal commands.
    return record.phase==='RECEIVED' && !record.terminalItems?.length && !failedEvidence[record.id] &&
      !record.proof.fastTrackP1 && !!normalOfflineBatchTaskId(record) && !pendingEvidence(record);
  }
  function canSendSignedRecord(record: OfflineJournalRecord) {
    return record.proof.kind==='signed-field-batch'&&!fastTrackExpiryCheckpoint(record)&&(closeoutPending(record)||
      ['PREPARED','UNKNOWN_OUTCOME','IN_FLIGHT'].includes(record.phase)||retryNormalReceipt(record)||(record.phase==='RECEIVED'&&pendingEvidence(record)&&!failedEvidence[record.id]));
  }
  const evidenceFailure=(record:OfflineJournalRecord)=>record.phase==='RECEIVED'&&pendingEvidence(record)?failedEvidence[record.id]:undefined;
  const rememberEvidenceFailure=(record:OfflineJournalRecord,error:unknown)=>{
    const failure=signedEvidenceUploadFailure(error),mapped=signedSyncLocalFailure(error);
    if(!failure||!mapped)return false;
    setFailedEvidence(previous=>({...previous,[record.id]:{...failure,summary:mapped.summary}}));
    return true;
  };
  function canReconcileRecord(record: OfflineJournalRecord) {
    const kinds=['signed-field-batch','start-reconciliation','enrollment','snapshot'];
    return (['RECEIVED','UNKNOWN_OUTCOME','IN_FLIGHT'].includes(record.phase)&&kinds.includes(String(record.proof.kind)))||
      (record.phase==='RECEIVED'&&record.proof.kind==='revocation');
  }
  const recoveryTask=(r:OfflineJournalRecord):string|null=>{
    if(sameQueueIdentity(r.identity,identity)||!sameOfflinePartition(r.identity,identity)||
      !['enrollment','snapshot'].includes(String(r.proof.kind))||!['PREPARED','UNKNOWN_OUTCOME','IN_FLIGHT','RECEIVED'].includes(r.phase))return null;
    const taskId=r.proof.kind==='snapshot'?JSON.parse(r.body).taskId:r.proof.taskId;
    return isCrewResourceId(taskId)?taskId:null;
  };
  const recoverDevice=async(record:OfflineJournalRecord)=>{
    const taskId=recoveryTask(record);
    if(!taskId||running.current||!sameQueueIdentity(identity))return;
    running.current=true;setBusy(true);setError(null);setProgress('');const n=++sequence.current;
    try{await recoverAndDownloadCrewOfflineTask(identity,record.projectId,taskId);}
    catch{if(n===sequence.current&&sameQueueIdentity(identity))setError({ title: 'Khôi phục nhiệm vụ', summary: 'Chưa khôi phục được dữ liệu nhiệm vụ. Cần kết nối mạng, đúng tài khoản và khóa thiết bị đã đăng ký; nhật ký gốc vẫn được giữ nguyên.' });}
    finally{
      if(n===sequence.current&&sameQueueIdentity(identity)){
        // Reload confirmations as well as rows after explicit session recovery.
        try{
          const rows=await (await openOfflineJournal(identity)).list();
          if(n===sequence.current&&sameQueueIdentity(identity))await applyRows(rows,n);
        }catch{/* Keep durable data and the last view. */}
      }
      running.current=false;if(n===sequence.current&&sameQueueIdentity(identity)){setBusy(false);if(refreshQueued.current){refreshQueued.current=false;void refresh(false);}}
    }
  };
  const refreshAfterFieldReadback = (previous: OfflineJournalRecord, rows: OfflineJournalRecord[]) => {
    if (!sameQueueIdentity(identity)) return;
    const latest = rows.find(row => row.id === previous.id);
    if (!latest) return;
    const taskId = fieldTaskWithNewAcknowledgment(previous, latest, identity);
    if (!taskId) return;
    void queryClient.invalidateQueries({queryKey:['crew-task',identity.scope,identity.environment,latest.projectId,taskId]});
    void queryClient.invalidateQueries({predicate:({queryKey})=>queryKey[0]==='crew-inbox' && queryKey[1]===identity.scope && queryKey.at(-1)===identity.environment});
  };
  const reconcile=async(record:OfflineJournalRecord)=>{
    if(running.current||!sameQueueIdentity(identity)||!canReconcileRecord(record)||
      !(record.proof.kind==='signed-field-batch'?canReadSignedResult(record)||canRecoverSignedBatch(record):sameQueueIdentity(record.identity,identity)))return;
    running.current=true;setBusy(true);setError(null);setProgress('');setActiveOperation({id:record.id,stage:'reconcile'});const n=++sequence.current;
    try {
      if(record.proof.kind==='signed-field-batch'){
        if(record.phase==='RECEIVED'){
          const next=await reconcileSignedBatch(record,identity);
          if(next.phase==='RECEIVED'&&pendingEvidence(next)){
            const {checkSignedEvidenceUploads}=await import('../../api/crewOfflineAdmission');
            await checkSignedEvidenceUploads(next,identity);
          }
          if(n===sequence.current&&sameQueueIdentity(identity))setFailedEvidence(previous=>{
            if(!previous[record.id])return previous;
            const remaining={...previous};delete remaining[record.id];return remaining;
          });
        }else await recoverSignedOrigins(record,identity);
      }else if(record.proof.kind==='start-reconciliation')await reconcileStartIntent(record);
      else if(record.phase==='IN_FLIGHT'){
        const j0=await openOfflineJournal(identity);
        const next=record.receipt&&typeof (record.receipt as {id?:string}).id==='string'
          ?await j0.transition(record,'RECEIVED',record.receipt)
          :await dispatchOfflineIntent(await j0.transition(record,'UNKNOWN_OUTCOME'));
        await reconcileDeviceIntent(next);
      }else if(record.phase==='UNKNOWN_OUTCOME'){
        const received=await dispatchOfflineIntent(record);
        await reconcileDeviceIntent(received);
      }else await reconcileDeviceIntent(record);
      const j=await openOfflineJournal(identity),rows=await j.list();
      if(n===sequence.current&&sameQueueIdentity(identity)){
        await applyRows(rows,n);
        const latest=rows.find(r=>r.id===record.id);
        setProgress(JSON.stringify(latest)===JSON.stringify(record)?'Chưa có kết quả mới. Dữ liệu và lệnh cũ được giữ để đối soát.':latest?.phase==='RECONCILED'?(offlineRepairDossierTaskId(record)?'Máy chủ đã xác nhận các bước thi công. Kiểm tra trạng thái hồ sơ để tiếp tục.':'Máy chủ đã xác nhận đầy đủ gói đã gửi.'):'Đã cập nhật kết quả từng thao tác; phần chưa xác nhận vẫn được giữ.');
      }
    }catch(error){
      if(n===sequence.current&&sameQueueIdentity(identity)&&!rememberEvidenceFailure(record,error)){
        setError({recordId:record.id,title:'Chưa xác nhận đầy đủ kết quả',
          summary:signedSyncLocalFailure(error)?.summary??'Lệnh, khóa và dữ liệu chờ vẫn được giữ để đối soát.'});
      }
    }
    finally {
      try{const rows=await (await openOfflineJournal(identity)).list();refreshAfterFieldReadback(record,rows);if(n===sequence.current&&sameQueueIdentity(identity))await applyRows(rows,n);}catch{/* Keep last view; partial checkpoints remain durable. */}
      running.current=false;if(n===sequence.current&&sameQueueIdentity(identity)){setActiveOperation(null);setBusy(false);if(refreshQueued.current){refreshQueued.current=false;void refresh(false);}}
    }
  };
  if(!sameQueueIdentity(identity))return null;
  const send=async(record:OfflineJournalRecord,recheckExpiry=false)=>{
    const taskId=offlineRepairDossierTaskId(record);
    if(running.current||!sameQueueIdentity(identity)||!canRecoverSignedBatch(record)||
      !(recheckExpiry?fastTrackExpiryCheckpoint(record):canSendSignedRecord(record)))return;
    running.current=true;setBusy(true);setError(null);setProgress('');setAutoRetry(0);setActiveOperation({id:record.id,stage:'preparing'});const n=++sequence.current;
    if(taskId&&!record.proof.fastTrackP1&&normalOfflineBatchTaskId(record))
      setIncomplete(ids=>new Set(ids).add(record.id));
    let stage:ProgressStage='preparing';
    try{
      const onStage=(next:NormalDossierSyncStage,retry?:number)=>{
        stage=next;
        if(n===sequence.current&&sameQueueIdentity(identity)&&retry!=null)setAutoRetry(retry);
        if(n===sequence.current&&sameQueueIdentity(identity)){
          setActiveOperation({id:record.id,stage});
        }
      };
      const dossier=taskId?await syncNormalOfflineDossier(identity,record.projectId,taskId,record,onStage,recheckExpiry):null;
      const result=dossier?.record??await sendSignedFieldIntent(record,identity,onStage,recheckExpiry);
      if(n===sequence.current&&sameQueueIdentity(identity)&&dossier?.submitted)
        setIncomplete(ids=>{const next=new Set(ids);next.delete(record.id);return next;});
      if(n===sequence.current&&sameQueueIdentity(identity))setProgress(dossier?.submitted?'Máy chủ đã nhận hồ sơ sửa chữa. Chờ người phụ trách đánh giá.':
        result.phase==='RECONCILED'?(dossier?'Máy chủ đã xác nhận các bước thi công. Hồ sơ còn chờ gửi.':'Máy chủ đã xác nhận đầy đủ gói đã gửi.'):
          fastTrackExpiryCheckpoint(result)?'Mốc bắt đầu chưa được xác nhận trong thời hạn. Kiểm tra hồ sơ khai báo muộn.':
          'Đã cập nhật tiến độ; còn thao tác chờ xác nhận hoặc cần xử lý.');
    }catch(error){
      const failure=signedSyncLocalFailure(error);
      if(typeof __DEV__!=='undefined'&&__DEV__)console.warn('[CrewOfflinePanel:send] failed',{stage,reason:failure?.reason??'unclassified'});
      if(n===sequence.current&&sameQueueIdentity(identity)&&!rememberEvidenceFailure(record,error)){
        const e=error as {response?:{status?:number;data?:{code?:unknown}};code?:string;uploadStage?:string;message?:string};
        setError({recordId:record.id,title:'Chưa hoàn tất gửi hồ sơ',summary:failure?.summary??syncStageFailure(stage,error)??(String(stage)==='reconcile'?'Đối soát chưa hoàn tất. Hồ sơ vẫn được giữ trên máy. Bấm Thử lại để tiếp tục.':fieldErrorMessage({
          response:{status:e?.response?.status,data:{code:e?.response?.data?.code}},code:e?.code,uploadStage:e?.uploadStage,
          message:['field_assignment_changed','field_assignment_reassigned','normal_offline_source_changed',
            'repair_claim_source_changed','repair_claim_readback_invalid','repair_finish_required'].includes(e?.message??'')?e.message:undefined,
        }))});
      }
    }
    finally{
      if(taskId&&sameQueueIdentity(identity))void queryClient.invalidateQueries({queryKey:['crew-task',identity.scope,identity.environment,record.projectId,taskId]});
      try{const rows=await (await openOfflineJournal(identity)).list();refreshAfterFieldReadback(record,rows);if(n===sequence.current&&sameQueueIdentity(identity))await applyRows(rows,n);}catch{/* Keep last view; durable journal remains authoritative. */}
      running.current=false;if(n===sequence.current&&sameQueueIdentity(identity)){setActiveOperation(null);setBusy(false);if(refreshQueued.current){refreshQueued.current=false;void refresh(false);}}
    }
  };
  const preparation = records.filter(record => preparationKinds.has(String(record.proof.kind))).reverse();
  const operational = records.filter(record => !preparationKinds.has(String(record.proof.kind)));
  const needsAttention = (record: OfflineJournalRecord) => evidenceFailure(record) || record.terminalItems?.length || ['CONFLICT', 'REJECTED'].includes(record.phase);
  const historyRecords = operational.filter(record => record.phase === 'RECONCILED' && !closeoutPending(record) && !needsAttention(record)).reverse();
  const activeRecords = operational.filter(record => record.phase !== 'RECONCILED' || closeoutPending(record) || needsAttention(record)).reverse();
  const selected = section === 'queue' && recordId ? operational.find(record => record.id === recordId && sameOfflinePartition(record.identity, identity)) : undefined;
  const confirmedCount = historyRecords.filter(record => record.proof.kind !== 'handover-export').length;
  const attention = activeRecords.filter(needsAttention).length;
  const waiting = activeRecords.length - attention;
  const canOpenSnapshot = (record: OfflineJournalRecord) => record.proof.kind === 'snapshot' && record.phase === 'RECONCILED' &&
    !revokedRegistrations.has(recoveryRegistrationKey(record.projectId,record.proof.registrationId ?? (record.receipt as { deviceRegistrationId?: string })?.deviceRegistrationId)) &&
    (sameQueueIdentity(record.identity, identity) || (sameOfflinePartition(record.identity, identity) && confirmedSnapshots.has(record.id)));
  const downloaded = preparation.filter(record => record.proof.kind === 'snapshot' && record.phase === 'RECONCILED');
  const taskCount = (snapshots: OfflineJournalRecord[]) => new Set(snapshots.map(record => JSON.stringify([record.projectId, (record.receipt as {taskId?: string})?.taskId ?? record.id]))).size;
  const renderRecord = (r: OfflineJournalRecord, commonSnapshotNotice = false, ordinal?: number) => {
    const signed = r.proof.kind==='signed-field-batch';
    const fieldSource = signed ? signedFieldTaskSource(r, identity) : undefined;
    const taskReference = signed ? crewOfflineTaskReference(r, preparation, identity) : undefined;
    const taskId = taskReference?.taskId ?? fieldSource?.taskId;
    const localRepair = taskId && !fastTrackExpiryCheckpoint(r) && canSendSignedRecord(r) &&
      offlineRepairDossierTaskId(r) === taskId && downloaded.some(row => row.projectId === r.projectId &&
        (row.receipt as {taskId?:string})?.taskId === taskId && canOpenSnapshot(row));
    const metadata = taskPresentation[r.id];
    const dossier = expandedRecords.includes(r.id) ? crewSignedDossierPresentation(r,preparation,identity) : undefined;
    const canSend = canSendSignedRecord(r);
    const canReconcile = canReconcileRecord(r);
    const canReadResult = canReconcile && canReadSignedResult(r);
    const expiry=fastTrackExpiryCheckpoint(r);
    const status = signed&&(canSend||expiry||(canReconcile&&!canReadResult))?signedStatus(r):'ready';
    const signedReady=canRecoverSignedBatch(r);
    const activeStage=activeOperation?.id===r.id?activeOperation.stage:null;
    const failedUpload=evidenceFailure(r);
    const retry=canSend&&!activeStage&&!r.terminalItems?.length&&!failedUpload&&
      (retryNormalReceipt(r)||incomplete.has(r.id));
    const recordError=error?.recordId===r.id?error:failedUpload?{title:'Cần kiểm tra ảnh',summary:failedUpload.summary}:null;
    const checking=!activeStage&&status==='checking'&&!recordError;
    const confirmed=r.phase==='RECONCILED'&&!closeoutPending(r)&&!r.terminalItems?.length&&!['snapshot','handover-export'].includes(String(r.proof.kind));
    const details=signed ? <>
      <Pressable accessibilityRole="button" accessibilityLabel="Chi tiết hồ sơ" accessibilityState={{expanded:expandedRecords.includes(r.id)}} style={styles.diagnosticToggle}
        onPress={() => setExpandedRecords(ids => ids.includes(r.id) ? ids.filter(id => id !== r.id) : [...ids,r.id])}>
        <Text style={styles.toggleLabel}>Chi tiết hồ sơ</Text><MaterialIcons name={expandedRecords.includes(r.id)?'expand-less':'expand-more'} size={20} color={colors.secondary}/>
      </Pressable>
      {expandedRecords.includes(r.id) ? <View style={styles.diagnostics}>
        {dossier ? <>
          <Text style={styles.description}>Nội dung gói đã ký · chỉ xem</Text>
          {dossier.measurements.map((m,index)=><Text key={index} style={styles.description}>{fieldMeasurementTitle(m.type)}: {m.value===null?'Chưa xác định':`${m.value} ${m.unit}`}</Text>)}
          <Text style={styles.description}>{dossier.evidenceCount} ảnh khai báo trong gói.{offlineRepairDossierTaskId(r)?' Ảnh sau sửa được lưu trong hồ sơ hoàn tất riêng.':''}</Text>
        </> : null}
        <DisplayCodeText value={r.id} label={`Mã thao tác: ${displayCode(r.id,{peers:records.map(record=>record.id)})}`} style={styles.description}/>
        {taskId ? <Text style={styles.description}>Tham chiếu nhiệm vụ: {displayCode(taskId)}</Text> : null}
        {r.verifiedItems?.length && Number.isFinite(Date.parse(r.verifiedItems[r.verifiedItems.length - 1].serverReceivedAt)) ? <Text style={styles.description}>Máy chủ xác nhận lúc {new Date(r.verifiedItems[r.verifiedItems.length - 1].serverReceivedAt).toLocaleString('vi-VN')}</Text> : null}
        <Text style={styles.description}>Hồ sơ đã ký được giữ nguyên trên thiết bị.</Text>
      </View> : null}
    </> : null;
    const genericSnapshot = r.proof.kind === 'snapshot' && !metadata?.taskCode && !snapshotCode(r);
    const recordName = genericSnapshot ? `Bản tải ${ordinal ?? ''}`.trim() : metadata?.taskCode ? displayCode(metadata.taskCode,{peers:Object.values(taskPresentation).map(value=>value.taskCode)}) : recordHeading(r, preparation, identity);
    return <View key={r.id} style={styles.record}>
    <View style={styles.recordTitle}>
      <View style={styles.recordHeading}>
        <Text style={styles.recordName}>{recordName}</Text>
        {taskReference ? <Text style={styles.description}>{metadata?.taskKind ?? taskReference.label}</Text> :
          r.proof.kind === 'snapshot' ? <Text style={styles.description}>Bản dữ liệu nhiệm vụ đã lưu</Text> : null}
      </View>
      {!activeStage&&!checking&&!recordError?<View style={[styles.phaseBadge,confirmed&&styles.confirmedBadge]}>
        {confirmed?<MaterialIcons name="check-circle" size={16} color={colors.success} accessible={false}/>:null}
        <Text style={[styles.phase,confirmed&&styles.confirmedText]}>{r.proof.kind==='snapshot'&&r.phase==='RECONCILED'
          ? canOpenSnapshot(r)?'Đã tải':'Cần xác nhận lại'
          : r.proof.kind==='handover-export'&&r.phase==='RECONCILED'?'Đã lưu gói'
            : expiry?'Kiểm tra khai báo muộn':closeoutPending(r)?'Chờ hoàn tất hồ sơ':closedDossiers.has(r.id)?'Đã nộp hồ sơ':phaseLabel(r)}</Text>
      </View>:null}
    </View>
    {activeStage||checking?<View style={styles.syncCard} accessibilityLiveRegion="polite">
      <View style={styles.progressRow}><ActivityIndicator color={colors.brandGold} accessibilityLabel="Đang xử lý hồ sơ"/>
        <View style={styles.progressCopy}><Text style={styles.syncTitle}>{activeStage?'Đang đồng bộ hồ sơ':'Đang kiểm tra kết nối'}</Text>
          <Text style={styles.progressText}>{activeStage?(autoRetry>0?`Đang thử lại lần ${autoRetry}/10…`:syncStageText[activeStage]):recoveryMessage.checking}</Text></View></View>
      {activeStage?<View style={styles.syncSteps}>{syncStages.map((step,index)=>{
        const current=step===activeStage, done=syncStages.indexOf(activeStage)>index;
        return <View key={step} style={styles.syncStep}><View style={[styles.syncDot,done&&styles.syncDotDone,current&&styles.syncDotCurrent]}>{done?<MaterialIcons name="check" size={12} color={colors.surface}/>:null}</View><Text style={[styles.syncStepLabel,current&&styles.syncStepCurrent]}>{syncStageLabel[step]}</Text></View>;
      })}</View>:null}
    </View>:null}
    {recordError&&!activeStage?<CrewOfflineNotice collapsible tone="error" title={recordError.title} summary={recordError.summary}/>:null}
    {r.proof.kind === 'enrollment' ? <>
      {typeof (r.receipt as {registeredAt?: string})?.registeredAt === 'string' && Number.isFinite(Date.parse((r.receipt as {registeredAt: string}).registeredAt))
        ? <Text style={styles.description}>Đăng ký lúc {new Date((r.receipt as {registeredAt: string}).registeredAt).toLocaleString('vi-VN')}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Chi tiết đăng ký" accessibilityState={{expanded:expandedRecords.includes(r.id)}} style={styles.diagnosticToggle}
        onPress={() => setExpandedRecords(ids => ids.includes(r.id) ? ids.filter(id => id !== r.id) : [...ids, r.id])}>
        <Text style={styles.toggleLabel}>Chi tiết đăng ký</Text><MaterialIcons name={expandedRecords.includes(r.id)?'expand-less':'expand-more'} size={20} color={colors.secondary}/>
      </Pressable>
      {expandedRecords.includes(r.id) ? <View style={styles.diagnostics}>
        <Text selectable style={styles.description}>Mã thiết bị: {String((r.receipt as {deviceId?:string})?.deviceId ?? 'Chưa được xác nhận')}</Text>
        <Text selectable style={styles.description}>Mã dự án: {r.projectId}</Text>
        <Text selectable style={styles.description}>Mã thao tác: {r.id}</Text>
      </View> : null}
    </> : null}
    {r.proof.kind === 'snapshot' && r.phase === 'RECONCILED' ? <>
      {typeof (r.receipt as { downloadedAt?: string })?.downloadedAt === 'string' ? <Text style={styles.description}>Tải lúc {new Date((r.receipt as { downloadedAt: string }).downloadedAt).toLocaleString('vi-VN')}</Text> : null}
      {canOpenSnapshot(r) ? <Button appearance="warm" title="Mở dữ liệu nhiệm vụ" variant="text" style={styles.softAction} disabled={busy} onPress={() => {
        if (sameQueueIdentity(identity)) router.push({pathname:'/(crew)/wo-detail',params:{id:JSON.parse(r.body).taskId,projectId:r.projectId,offline:'1'}});
      }} /> : !commonSnapshotNotice ? <Text style={styles.description}>Mở nhiệm vụ gốc khi có mạng để xác nhận lại phiên hoặc cập nhật dữ liệu.</Text> : null}
    </> : null}
    {recoveryTask(r)?<Button appearance="warm" title="Khôi phục dữ liệu từ lần đăng nhập trước" variant="secondary" disabled={busy} onPress={()=>void recoverDevice(r)}/>:null}
    {!sameQueueIdentity(r.identity,identity)&&sameOfflinePartition(r.identity,identity)&&['enrollment','snapshot'].includes(String(r.proof.kind))&&r.phase!=='RECONCILED'&&!recoveryTask(r)?<Text style={styles.description}>Mở nhiệm vụ gốc khi có mạng để xác nhận lại dữ liệu.</Text>:null}
    {r.terminalItems?.length?<Text style={styles.description}>{terminalMessage(r)}</Text>:null}
    {!activeStage&&!checking&&!recordError&&!r.terminalItems?.length&&r.phase === 'RECEIVED' && pendingEvidence(r) ? <Text style={styles.description}>{evidenceLabel(r) === 'Chờ tải ảnh'
      ? 'Máy chủ còn chờ ảnh của hồ sơ.' : 'Máy chủ đang kiểm tra ảnh đã tải.'}</Text> : null}
    {!activeStage&&!checking&&!recordError&&!r.terminalItems?.length&&r.phase === 'RECEIVED'&&!pendingEvidence(r) ? <CrewOfflineNotice collapsible
      title="Đã gửi, đang chờ xác nhận"
      summary={retry?'Bấm Thử lại để kiểm tra kết quả và tiếp tục phần còn thiếu.':'Máy chủ đã nhận gói. Hồ sơ vẫn được giữ trên máy đến khi xác nhận đủ từng thao tác.'}
      tone="info" /> : null}
    {!activeStage&&!checking&&!recordError&&!r.terminalItems?.length&&['UNKNOWN_OUTCOME','IN_FLIGHT'].includes(r.phase) ? <CrewOfflineNotice collapsible
      title="Chưa rõ kết quả lần gửi"
      summary="Kết nối bị ngắt trước khi nhận đủ biên nhận. Không tạo gói mới, hãy đối soát đúng lệnh đã lưu."
      tone="info" /> : null}
    {r.proof.kind === 'handover-import' && r.phase !== 'RECONCILED' ? <Text style={styles.description}>Hồ sơ cũ được giữ trên thiết bị. Liên hệ người phụ trách để đối soát.</Text> : null}
    {!activeStage&&!checking&&!recordError&&closeoutPending(r)?<Text style={styles.description}>Máy chủ đã xác nhận các bước thi công. Tiếp tục đồng bộ ảnh và hồ sơ sửa chữa.</Text>:null}
    {(!recordError||retry)&&status!=='ready'&&status!=='checking'?<Text accessibilityLiveRegion="polite" style={styles.progressText}>{recoveryMessage[status]}</Text>:null}
    {retry&&status==='ready'?<Button appearance="warm" title="Thử lại" variant="primary"
      icon={<MaterialIcons name="refresh" size={20} color={colors.onPrimary} accessible={false}/>}
      disabled={busy||!signedReady} onPress={()=>void send(r)}/>:null}
    {canSend&&!retry?<Button appearance="warm" title={closeoutPending(r)?'Tiếp tục gửi hồ sơ':r.phase==='PREPARED'?'Gửi gói đã ký':r.phase==='RECEIVED'?(r.terminalItems?.length?'Tiếp tục tải ảnh còn chờ':'Tiếp tục tải ảnh và đồng bộ'):'Đối soát và gửi lại đúng gói'} variant="primary"
      disabled={busy||!signedReady} onPress={()=>void send(r)}/>:null}
    {status==='checking'?<Button appearance="warm" title="Kiểm tra lại quyền gửi" variant="text"
      disabled={busy} onPress={()=>recheckRecovery(revision=>revision+1)}/>:null}
    {expiry?<Button appearance="warm" title="Kiểm tra lại gói đã ký" variant="text"
      disabled={busy||!signedReady} onPress={()=>void send(r,true)}/>:null}
    {canReconcile&&!(retryNormalReceipt(r)||incomplete.has(r.id))&&(signed||sameQueueIdentity(r.identity,identity))?<Button appearance="warm" title="Đối soát kết quả" variant={canSend?'text':'secondary'}
      disabled={busy||(signed&&!canReadResult&&!signedReady)} onPress={()=>void reconcile(r)}/>:null}
    {status!=='ready'&&status!=='checking'&&status!=='forbidden'&&!revoked(r)&&signedRecoveryTarget(r,identity)?
      <Button appearance="warm" title={retry?'Kiểm tra lại quyền gửi':'Thử lại'} variant="text" disabled={busy} onPress={()=>recheckRecovery(revision=>revision+1)}/>:null}
    {taskId ? <Button appearance="warm" title={expiry?'Mở khai báo muộn':'Mở chi tiết nhiệm vụ'} variant={expiry?'primary':'text'} disabled={busy} onPress={() => {
      if (sameQueueIdentity(identity)) router.push({pathname:'/(crew)/wo-detail',params:{id:taskId,projectId:r.projectId,...(expiry?{lateClaim:'1'}:localRepair?{offline:'1'}:{})}});
    }} /> : null}
    {details}
    </View>;
  };
  const openSection = (next: string) => { if (sameQueueIdentity(identity)) router.push({ pathname: CREW_SYNC_DETAILS, params: { section: next } }); };
  const link = (title: string, detail: string, icon: React.ComponentProps<typeof MaterialIcons>['name'], next: string) =>
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={() => openSection(next)} style={styles.link}>
      <View style={styles.linkIcon}><MaterialIcons name={icon} size={24} color={colors.brandGold}/></View>
      <View style={styles.linkBody}><Text style={styles.recordName}>{title}</Text><Text style={styles.description}>{detail}</Text></View>
      <MaterialIcons name="chevron-right" size={24} color={colors.secondary}/>
    </Pressable>;
  const notices = <>
    {error&&!error.recordId ? <CrewOfflineNotice collapsible tone="error" title={error.title} summary={error.summary} /> : null}
    {progress && !error ? <Text accessibilityLiveRegion="polite" style={styles.description}>{progress}</Text> : null}
    {!loaded && busy ? <Text accessibilityLiveRegion="polite" style={styles.description}>Đang đọc hàng đợi…</Text> : null}
  </>;
  const nativeBlock = probe?.capability ? offlineNativeBlock(identity,probe.capability,true) : 'MODULE_UNAVAILABLE';
  const qaWrapped = probe?.capability?.securityProfile==='WRAPPED_SOFTWARE' && !nativeBlock && offlineQaWrappedSoftwareAllowed(identity);
  const securityNotice = nativeBlock ? <CrewOfflineNotice collapsible
    title="Ký ngoại tuyến chưa khả dụng"
    summary={nativeBlock==='KEY_LOST'
      ? 'Không tìm thấy khóa ngoại tuyến đã dùng trước đây. Hồ sơ trên máy vẫn được giữ.'
      : 'Chưa xác nhận được khả năng ký ngoại tuyến trên thiết bị. Bạn vẫn có thể lưu nháp.'} /> : null;
  if (section === 'overview') return <>
    <View style={styles.overview}>
      <Text style={styles.overline}>HÀNG ĐỢI HỒ SƠ</Text>
      <View style={styles.summaryTop}>
        <View style={styles.summaryCount}><Text style={styles.largeValue}>{loaded ? waiting : '–'}</Text><Text style={styles.summaryLabel}>Đang chờ xử lý</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Xem hàng đợi" style={styles.primaryLink} onPress={() => openSection('queue')}>
          <Text style={styles.primaryLinkText}>Xem hàng đợi</Text><MaterialIcons name="arrow-forward" size={20} color={colors.surface}/>
        </Pressable>
      </View>
      <View style={styles.summaryBottom}>
        <View style={styles.metric}><Text style={[styles.metricValue, attention > 0 && styles.error]}>{loaded ? attention : '–'}</Text><Text style={styles.description}>Cần xử lý</Text></View>
        <View style={styles.metric}><Text style={styles.metricValue}>{loaded ? confirmedCount : '–'}</Text><Text style={styles.description}>Đã xác nhận</Text></View>
      </View>
      {notices}
      {loaded && !error ? <Text style={styles.description}>{attention ? 'Có hồ sơ cần kiểm tra. Mở hàng đợi để xem lý do và cách xử lý.' : waiting ? 'Mở hàng đợi để xem trạng thái và bước tiếp theo của từng hồ sơ.' : 'Không có hồ sơ đang chờ hoặc cần xử lý.'}</Text> : null}
    </View>
    <Text style={styles.sectionHeading}>Làm việc ngoại tuyến</Text>
    <View style={styles.linkGroup}>
      {link('Bản tải & khôi phục', !loaded ? 'Đang đọc bản tải…' : error ? 'Chưa đọc được bản tải trên thiết bị' : `${taskCount(downloaded)} nhiệm vụ đã tải · ${taskCount(downloaded.filter(canOpenSnapshot))} có bản tải cho phiên này`, 'download', 'downloads')}
      <View style={styles.linkDivider}/>
      {link('Thiết bị & nhật ký', 'Đăng ký, xác nhận và thông tin kỹ thuật', 'phonelink-lock', 'device')}
    </View>
  </>;
  if (section === 'device') return <View style={styles.panel}>
    <Text style={styles.title}>Thiết bị và bảo mật</Text>
    {notices}{securityNotice}
    {qaWrapped ? <Text style={styles.description}>Chế độ kiểm thử trên máy ảo (khóa phần mềm được mã hóa).</Text> : null}
    <Button appearance="warm" title={busy ? 'Đang đọc…' : 'Đọc lại nhật ký'} variant="text" style={styles.softAction} disabled={busy} onPress={() => void refresh()}/>
    <Text style={styles.sectionHeading}>Đăng ký & thu hồi</Text>
    {loaded && !error && !preparation.some(r => r.proof.kind !== 'snapshot') ? <Text style={styles.description}>Chưa có bản ghi đăng ký hoặc thu hồi trên thiết bị.</Text> : null}
    {preparation.filter(r => r.proof.kind !== 'snapshot').map(r => renderRecord(r))}
  </View>;
  if (section === 'downloads') {
    // Group for display only. Every retained record keeps its own status/actions.
    const groups = new Map<string, OfflineJournalRecord[]>();
    for (const row of preparation.filter(r => r.proof.kind === 'snapshot')) {
      const key = JSON.stringify([row.projectId, (row.receipt as {taskId?: string})?.taskId ?? JSON.parse(row.body).taskId ?? row.id]);
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    return <>
      {notices}
      {loaded && !error && !groups.size ? <View style={styles.emptyDownloads}>
        <MaterialIcons name="download-for-offline" size={28} color={colors.secondary}/>
        <Text style={styles.title}>Chưa có nhiệm vụ đã tải</Text>
        <Text style={styles.description}>Mở nhiệm vụ khi có mạng và chọn tải dữ liệu offline.</Text>
      </View> : null}
      {[...groups].map(([key, versions]) => <View key={key} style={styles.versionGroup}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${recordHeading(versions[0], preparation, identity)} · ${versions.length} bản tải`} accessibilityState={{expanded: expandedTasks.includes(key)}} style={styles.link}
          onPress={() => setExpandedTasks(keys => keys.includes(key) ? keys.filter(k => k !== key) : [...keys, key])}>
          <View style={styles.linkBody}><Text style={styles.title}>{recordHeading(versions[0], preparation, identity)}</Text><Text style={styles.description}>{versions.length} bản tải · {versions.filter(canOpenSnapshot).length} đã xác nhận cho phiên này</Text></View>
          <MaterialIcons name={expandedTasks.includes(key) ? 'expand-less' : 'expand-more'} size={24} color={colors.brandGold}/>
        </Pressable>
        {expandedTasks.includes(key) ? <>
          {versions.some(r => r.phase === 'RECONCILED' && !canOpenSnapshot(r)) ? <Text style={styles.groupNotice}>Với các bản “Cần xác nhận lại”: mở nhiệm vụ gốc khi có mạng để xác nhận lại phiên hoặc cập nhật dữ liệu.</Text> : null}
          {versions.map((r, index) => renderRecord(r, true, index + 1))}
        </> : null}
      </View>)}
    </>;
  }
  return <>
    <Card style={styles.panel}>
      {section==='all'?<Text style={styles.title}>Hàng đợi hồ sơ</Text>:null}
      <View style={styles.stateRow}>
        <View style={styles.stateCell}><Text style={styles.value}>{loaded ? waiting : '–'}</Text><Text style={styles.label}>Đang chờ</Text></View>
        <View style={styles.stateCell}><Text style={styles.value}>{loaded ? confirmedCount : '–'}</Text><Text style={styles.label}>Đã xác nhận</Text></View>
        <View style={styles.stateCell}><Text style={styles.value}>{loaded ? attention : '–'}</Text><Text style={styles.label}>Cần xử lý</Text></View>
      </View>
      {notices}
      {loaded && !error && activeRecords.length === 0 ? <Text style={styles.description}>Không có hồ sơ đang chờ hoặc cần xử lý.</Text> : null}
      {selected ? renderRecord(selected) : null}
      {activeRecords.filter(r => r.id !== selected?.id).map(r => renderRecord(r))}
      {historyRecords.length > 0 ? <Pressable accessibilityRole="button" accessibilityLabel="Lịch sử đã xác nhận" accessibilityState={{expanded:showHistory}} onPress={()=>setShowHistory(v=>!v)} style={styles.diagnosticToggle}><Text style={styles.toggleLabel}>Lịch sử đã xác nhận</Text><MaterialIcons name={showHistory?'expand-less':'expand-more'} size={20} color={colors.secondary}/></Pressable> : null}
      {showHistory ? historyRecords.filter(r => r.id !== selected?.id).map(r => renderRecord(r)) : null}
    </Card>
    {section === 'all' ? <Card style={styles.panel}>
      <Text style={styles.title}>Chuẩn bị làm việc ngoại tuyến</Text>
      {error && !downloaded.length ? <Text style={styles.description}>Chưa đọc được bản tải trên thiết bị.</Text> : !loaded ? <Text style={styles.description}>Đang đọc bản tải trên thiết bị…</Text> : downloaded.length ?
        <Text style={styles.description}>{taskCount(downloaded)} nhiệm vụ đã tải · {taskCount(downloaded.filter(canOpenSnapshot))} có bản tải cho phiên này</Text> :
        <Text style={styles.description}>Chưa có bản tải. Mở nhiệm vụ khi có mạng để tải dữ liệu.</Text>}
      {preparation.length ? <Pressable accessibilityRole="button" accessibilityLabel="Dữ liệu nhiệm vụ đã tải" accessibilityState={{ expanded: showPreparation }} onPress={() => setShowPreparation(value => !value)} style={styles.diagnosticToggle}>
        <Text style={styles.toggleLabel}>Xem bản tải và khôi phục</Text><MaterialIcons name={showPreparation ? 'expand-less' : 'expand-more'} size={20} color={colors.secondary} />
      </Pressable> : null}
      {showPreparation || preparation.some(record => record.phase !== 'RECONCILED')
        ? preparation.filter(record => showPreparation || record.phase !== 'RECONCILED').map(r => renderRecord(r)) : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Chi tiết kỹ thuật" accessibilityState={{expanded:showDiagnostics}} onPress={()=>setShowDiagnostics(v=>!v)} style={styles.diagnosticToggle}><Text style={styles.toggleLabel}>Chi tiết kỹ thuật</Text><MaterialIcons name={showDiagnostics?'expand-less':'expand-more'} size={20} color={colors.secondary}/></Pressable>
      {showDiagnostics?<View style={styles.diagnostics}>{securityNotice}<Pressable accessibilityRole="button" style={styles.readButton} onPress={()=>{
        recheckDiagnostics(revision=>revision+1);
        void refresh();
      }} disabled={busy}><Text style={styles.readLabel}>{busy?'Đang đọc…':'Đọc lại nhật ký'}</Text></Pressable></View>:null}
    </Card> : null}
  </>;
}

const styles = StyleSheet.create({
  progressRow: {flexDirection:'row',alignItems:'center',gap:spacing.sm},
  progressText: {...typography.bodyMd,color:colors.secondary,flex:1},
  progressCopy:{flex:1,gap:spacing.xs},
  syncCard:{backgroundColor:colors.accentSubtle,borderRadius:radius.md,padding:spacing.sm,gap:spacing.sm},
  syncTitle:{...typography.labelLg,color:colors.neutral},
  syncSteps:{flexDirection:'row',flexWrap:'wrap',gap:spacing.xs,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.accentBorder,paddingTop:spacing.sm},
  syncStep:{flexDirection:'row',alignItems:'center',gap:4,paddingVertical:2},
  syncDot:{width:16,height:16,borderRadius:radius.full,backgroundColor:colors.border,alignItems:'center',justifyContent:'center'},
  syncDotDone:{backgroundColor:colors.success},
  syncDotCurrent:{backgroundColor:colors.brandGold},
  syncStepLabel:{...typography.caption,color:colors.secondary},
  syncStepCurrent:{...typography.labelSm,color:colors.neutral},
  overview: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, padding: spacing.md, borderRadius: radius.lg, gap: spacing.md, marginBottom: spacing.lg },
  overline: { ...typography.labelSm, color: colors.primaryDark, letterSpacing: 1 },
  summaryTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md },
  summaryCount: { flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 120, gap: spacing.xs },
  summaryLabel: { ...typography.labelLg, color: colors.neutral },
  largeValue: { ...typography.headlineLg, fontFamily: typography.titleLg.fontFamily, fontSize: 48, lineHeight: 56, color: colors.primaryDark, fontVariant: ['tabular-nums'] },
  primaryLink: { minHeight: 48, maxWidth: '100%', flexShrink: 1, backgroundColor: colors.brandGold, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  primaryLinkText: { ...typography.labelLg, color: colors.surface, flexShrink: 1 },
  summaryBottom: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg, borderTopWidth: 1, borderColor: colors.divider, paddingTop: spacing.md },
  metric: { flex: 1, minWidth: 80, gap: spacing.xs },
  metricValue: { ...typography.titleLg, color: colors.neutral, fontVariant: ['tabular-nums'] },
  sectionHeading: { ...typography.titleMd, color: colors.neutral, marginBottom: spacing.sm, marginTop: spacing.sm },
  linkGroup: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, paddingHorizontal: spacing.md, marginBottom: spacing.md },
  linkDivider: { height: 1, backgroundColor: colors.divider },
  link: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  linkIcon: { width: 44, height: 44, borderRadius: radius.lg, backgroundColor: colors.accentSubtle, alignItems: 'center', justifyContent: 'center' },
  linkBody: { flex: 1, gap: spacing.xs, minWidth: 0 },
  intro: { ...typography.bodyMd, color: colors.secondary, marginBottom: spacing.md },
  emptyDownloads: {padding:spacing.lg,gap:spacing.sm,backgroundColor:colors.surface,borderRadius:radius.lg,marginBottom:spacing.md},
  versionGroup: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, paddingHorizontal: spacing.md, marginBottom: spacing.md },
  panel: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, padding: spacing.md, borderRadius: radius.lg, gap: spacing.md, marginBottom: spacing.md },
  softAction: { backgroundColor: colors.accentSubtle, alignSelf: 'flex-start', maxWidth: '100%' },
  groupNotice: { ...typography.caption, color: colors.primaryDark, backgroundColor: colors.accentSubtle, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm },
  description: { ...typography.caption, color: colors.secondary },
  title: { ...typography.titleMd, color: colors.neutral },
  recordName: { ...typography.labelLg, color: colors.neutral, flexGrow: 1, flexShrink: 1 },
  toggleLabel: { ...typography.labelLg, color: colors.neutral, flexShrink: 1 },
  stateRow: { flexDirection:'row', flexWrap:'wrap', gap:spacing.md, backgroundColor: colors.accentSubtle, padding:spacing.md, borderRadius:radius.lg },
  stateCell: { flexBasis:'26%', flexGrow:1, gap:spacing.xs, alignItems:'center' },
  value: { ...typography.titleLg, fontSize:28, lineHeight:36, fontVariant:['tabular-nums'], color: colors.primaryDark },
  label: { ...typography.caption, color: colors.secondary, textAlign:'center' },
  record: { gap: spacing.sm, backgroundColor:colors.surfaceWarm, borderWidth:1, borderColor:colors.divider, borderRadius:radius.md, padding:spacing.sm },
  recordTitle: { flexDirection:'row', flexWrap:'wrap', alignItems:'flex-start', justifyContent:'space-between', gap: spacing.sm },
  recordHeading: { flexGrow:1, flexShrink:1, gap:spacing.xs },
  phaseBadge: { flexDirection:'row', alignItems:'center', gap:spacing.xs, backgroundColor:colors.surface, borderWidth:1, borderColor:colors.border, borderRadius:radius.md, paddingHorizontal:spacing.sm, paddingVertical:spacing.xs, flexShrink:1, maxWidth:'100%' },
  phase: { ...typography.caption, color: colors.secondary, flexShrink:1 },
  confirmedBadge: { borderColor:colors.success, backgroundColor:colors.surface },
  confirmedText: { ...typography.labelSm, color:colors.success },
  error: { color: colors.error },
  diagnosticToggle: { borderRadius:radius.md, paddingHorizontal:spacing.sm, backgroundColor:colors.surfaceAlt, flexDirection:'row', alignItems:'center', justifyContent:'space-between', minHeight:48 },
  diagnostics: { gap: spacing.xs, borderTopWidth:1, borderColor:colors.border, paddingTop:spacing.sm },
  readButton: { alignSelf:'flex-start', minHeight:48, paddingHorizontal:spacing.md, borderWidth:1, borderColor:colors.accentBorder, borderRadius:radius.lg, justifyContent:'center' },
  readLabel: { ...typography.labelLg, color: colors.secondary },
});
