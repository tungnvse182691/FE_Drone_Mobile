import { initDatabase, openDatabase } from '../offline/database';
import { sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { decodeOfflineJournalRecord, openOfflineJournal, sameOfflinePartition, type OfflineJournalRecord } from './crewOfflineJournal';
import { repairAssessmentMatchesDraft } from './crewRepairDraft';
import type { FieldDraft } from './crewFieldDraft';
import type { OfflineRecord } from './crewOfflineProtocol';
import { isCrewResourceId, validateCrewTaskDetail } from './crewApi';

export interface CrewLocalDraftSummary {
  id:string; projectId:string; taskId:string; photos:number; verifiedPhotos:number;
  measurements:number; currentSession:boolean; hasCommand:boolean; assessmentConfirmed?:boolean; updatedAt:string|null; taskCode?:string|null; taskKind?:string|null;
}
const localTaskKind = (mode: unknown): string | null => mode === 'MEASURE_ONLY' ? 'Chỉ đo kiểm' : mode === 'NORMAL'
  ? 'Sửa chữa theo kế hoạch' : mode === 'CONDITIONAL_FT' ? 'Sửa chữa nhanh' : null;

/** Display-only metadata from exact retained API-080/API-127 sources. Never grants authority. */
export async function readRetainedCrewTaskPresentation(
  identity: Pick<QueueIdentity,'actor'|'environment'|'scope'|'role'>,
  row: Pick<CrewLocalDraftSummary,'projectId'|'taskId'>,
  current: () => boolean,
  db = openDatabase(),
): Promise<{taskCode: string | null; taskKind: string | null}> {
  const empty = {taskCode:null, taskKind:null};
  if (identity.role !== 'REPAIR_CREW' || !current()) return empty;
  let retained: {taskCode:string|null; taskKind:string|null} = empty;
  try {
    const key = 'crew-editor:' + JSON.stringify([identity.environment,identity.actor,identity.scope,row.projectId,row.taskId]);
    const source = await db.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',key,'CREW_FIELD_EDITOR_SOURCE_V1');
    if (!current()) return empty;
    if (source) {
      const saved = JSON.parse(source.payload), i = saved.identity, task = saved.task;
      if (i && i.actor === identity.actor && i.environment === identity.environment && i.scope === identity.scope &&
          i.role === identity.role && i.partition === 'h01:' + JSON.stringify([i.environment,i.actor,i.role]) &&
          task?.id === row.taskId && task.projectId === row.projectId && task.detail && task.etag) {
        validateCrewTaskDetail(task.detail,task.etag,row.projectId,row.taskId,identity.actor);
        if (!current()) return empty;
        const code = task.detail.taskCode ?? task.wo_code;
        retained = {taskCode:typeof code === 'string' && code.trim() ? code.trim() : null,taskKind:localTaskKind(task.detail.mode)};
        if (retained.taskCode && retained.taskKind) return retained;
      }
    }
  } catch { /* Legacy or corrupt metadata cannot hide the saved dossier. */ }
  if (!current()) return empty;
  try {
    const sources = await db.getAllAsync<{id:string;payload:string}>(
      'SELECT id,payload FROM local_draft WHERE kind=? ORDER BY rowid DESC','C10BC_IMMUTABLE_COMMAND_V1');
    if (!current()) return empty;
    for (const source of sources) {
      try {
        const record = decodeOfflineJournalRecord(source.payload), i = record.identity;
        const partition = 'h01:' + JSON.stringify([identity.environment,identity.actor,identity.role]);
        if (record.proof.kind !== 'snapshot' || record.phase !== 'RECONCILED' || record.projectId !== row.projectId ||
            i.actor !== identity.actor || i.environment !== identity.environment || i.scope !== identity.scope ||
            i.role !== identity.role || i.partition !== partition || source.id !== 'c10bc:' + JSON.stringify([i.environment,i.actor,i.role]) + ':' + record.id) continue;
        const request = JSON.parse(record.body), receipt = record.receipt as OfflineRecord, facts = receipt?.snapshot as OfflineRecord;
        if (request.taskId !== row.taskId || receipt?.taskId !== row.taskId || receipt.originalActorId !== identity.actor ||
            !receipt.id || !request.deviceRegistrationId || receipt.deviceRegistrationId !== request.deviceRegistrationId ||
            receipt.assignmentId !== record.proof.assignmentId || receipt.taskVersion !== record.proof.taskVersion || !facts ||
            (facts.projectId != null && facts.projectId !== row.projectId) || (facts.taskId != null && facts.taskId !== row.taskId)) continue;
        const code = typeof facts.taskCode === 'string' && facts.taskCode.trim() ? facts.taskCode.trim() : null;
        const repair = facts.repair as OfflineRecord | undefined;
        const mode = facts.taskMode ?? (repair?.mode === 'Normal' ? 'NORMAL' : repair?.mode === 'FastTrack' ? 'CONDITIONAL_FT' : null);
        return {taskCode:retained.taskCode ?? code,taskKind:retained.taskKind ?? localTaskKind(mode)};
      } catch { /* Unknown rows stay untouched and supply no metadata. */ }
    }
  } catch { /* Metadata remains optional for offline viewing. */ }
  return current() ? retained : empty;
}

/** Local-only compatibility lookup. Missing legacy metadata stays unknown. */
export async function readCrewLocalTaskCode(identity:QueueIdentity,row:Pick<CrewLocalDraftSummary,'projectId'|'taskId'>,signal?:AbortSignal):Promise<string|null> {
  const result = await readRetainedCrewTaskPresentation(identity,row,()=>sameQueueIdentity(identity)&&!signal?.aborted);
  return result.taskCode;
}
/** Presentation only: exact retained source plus per-origin receipt/checkpoint.
 * This does not authorize start/finish or equate an assessment with completed work. */
function confirmedAssessment(draft:FieldDraft,identity:QueueIdentity,rows:OfflineJournalRecord[]):boolean {
  if(draft.command||draft.result||draft.supplement||draft.repairClaim||draft.captures.some(c=>c.purpose==='AFTER'))return false;
  let matches=0;
  for(const row of rows){
    if(row.projectId!==draft.projectId||row.phase!=='RECONCILED'||row.proof.kind!=='signed-field-batch'||
      row.identity.scope!==draft.scope||!sameOfflinePartition(row.identity,identity))continue;
    for(const op of (JSON.parse(row.body).operations??[]) as OfflineRecord[]){
      const repair=op.repair as OfflineRecord|undefined,assessment=repair?.assessment as OfflineRecord|undefined;
      if(op.kind!=='REPAIR_ASSESSMENT'||op.taskId!==draft.taskId||op.originalActorId!==draft.actor||
        op.sourceDeviceId!==row.proof.deviceId||!assessment||assessment.originId!==op.originId||assessment.deviceId!==op.sourceDeviceId)continue;
      const snapshot=rows.find(s=>s.projectId===draft.projectId&&s.phase==='RECONCILED'&&s.proof.kind==='snapshot'&&
        sameOfflinePartition(s.identity,identity)&&
        (s.receipt as {id?:unknown})?.id===op.snapshotId);
      if(!snapshot)continue;
      const source=snapshot.receipt as OfflineRecord,request=JSON.parse(snapshot.body);
      if(source.taskId!==op.taskId||source.assignmentId!==op.assignmentId||source.taskVersion!==op.taskVersion||source.originalActorId!==draft.actor||
        source.deviceRegistrationId!==row.proof.registrationId||request.taskId!==draft.taskId||request.deviceRegistrationId!==row.proof.registrationId||
        ((source.snapshot as OfflineRecord)?.repair as OfflineRecord)?.itemId!==repair?.resourceId)continue;
      const verified=row.verifiedItems?.find(v=>v.originId===op.originId&&v.effectId===op.effectId&&v.canonicalOriginId===op.originId&&
        v.kind===op.kind&&['COMMITTED','REPLAYED'].includes(v.state));
      const receipt=(row.receipt as {items?:OfflineRecord[]})?.items?.find(v=>v.originId===op.originId&&v.effectId===op.effectId&&v.canonicalOriginId===op.originId&&
        v.kind===op.kind&&v.durableAcknowledgment===true&&['COMMITTED','REPLAYED'].includes(String(v.state)));
      const outcome=receipt?.outcome as OfflineRecord|undefined;
      if(!verified||!outcome||outcome.id!==op.effectId||outcome.taskId!==draft.taskId||outcome.itemId!==repair?.resourceId||
        outcome.stage!=='PRE_EXECUTION'||outcome.firstStartId!==assessment.fieldFirstStartId)continue;
      try{
        const evidence=(assessment.evidence as OfflineRecord[]).map(e=>{
          const c=draft.captures.find(c=>c.id===e.captureOriginId);
          if(e.sizeBytes!=null&&e.sizeBytes!==c?.size)throw Error('assessment_source_changed');
          if(e.fileId===null&&(!c?.verified||c.upload?.status!=='VERIFIED'||!c.upload.fileId||c.offlineUpload?.originId!==op.originId||
            (e.sizeBytes!=null&&e.sizeBytes!==c.size)))throw Error('assessment_source_unconfirmed');
          const {sizeBytes,...original}=e;
          return {...original,fileId:e.fileId===null?c!.upload!.fileId:e.fileId};
        });
        const comparable={...assessment,evidence,measurements:(assessment.measurements as OfflineRecord[]).map(m=>({...m,
          value:m.value===null?null:Number((m.value as {decimal?:string})?.decimal??m.value)}))};
        if(repairAssessmentMatchesDraft(comparable,draft))matches++;
      }catch{/* Unknown or incomplete historical source stays unconfirmed. */}
    }
  }
  return matches===1;
}
/** Read-only index of FIELD storage with exact assessment receipt status. No payload or URI escapes. */
export async function readCrewLocalDrafts(identity:QueueIdentity):Promise<CrewLocalDraftSummary[]> {
  const guard=()=>{if(identity.role!=='REPAIR_CREW'||!sameQueueIdentity(identity))throw Error('crew_session_changed');};
  guard();const db=openDatabase();await initDatabase(db);guard();
  const prefix=`t05b:${JSON.stringify([identity.environment,identity.actor]).slice(0,-1)},`;
  const rows=await db.getAllAsync<{id:string;payload:string;updated_at?:string}>(
    'SELECT id, payload, updated_at FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ? ORDER BY updated_at DESC',
    'T05B_FIELD',prefix.length,prefix);
  guard();
  const journal=await openOfflineJournal(identity,db),journalRows=await journal.list();guard();
  const summaries:CrewLocalDraftSummary[]=[];
  for(const row of rows) {
    const d=JSON.parse(row.payload);
    if(d.actor!==identity.actor||d.environment!==identity.environment)continue;
    if(!isCrewResourceId(d.projectId)||!isCrewResourceId(d.taskId)||typeof d.scope!=='string'||
      !Array.isArray(d.captures)||!Array.isArray(d.measurements))throw Error('field_draft_invalid');
    if(!d.captures.length&&!d.measurements.length&&!d.command)continue;
    const presentation=await readRetainedCrewTaskPresentation({...identity,scope:d.scope},d,()=>sameQueueIdentity(identity),db);guard();
    summaries.push({...presentation,id:row.id,projectId:d.projectId,taskId:d.taskId,photos:d.captures.length,
      verifiedPhotos:d.captures.filter((c:{verified?:boolean})=>c.verified===true).length,
      measurements:d.measurements.length,currentSession:d.scope===identity.scope,hasCommand:!!d.command,
      assessmentConfirmed:confirmedAssessment(d,identity,journalRows),
      updatedAt:typeof row.updated_at==='string'&&Number.isFinite(Date.parse(row.updated_at))?row.updated_at:null});
  }
  guard();return summaries;
}

/** Group retained generations for display only. A command is history, not proof of pending or sent. */
export function groupCrewLocalDrafts(rows:CrewLocalDraftSummary[]) {
  const groups=new Map<string,{latest:CrewLocalDraftSummary;versions:number;hasCommand:boolean}>();
  for(const row of rows){
    const key=JSON.stringify([row.projectId,row.taskId]);
    const group=groups.get(key);
    if(group){group.versions++;group.hasCommand ||= row.hasCommand;}
    else groups.set(key,{latest:row,versions:1,hasCommand:row.hasCommand});
  }
  return [...groups.values()];
}
