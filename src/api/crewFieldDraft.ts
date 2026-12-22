import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { openDatabase, initDatabase, saveDraft } from '../offline/database';
import { useAuthStore } from '../store/auth';
import { passwordSessionIdentity } from './authApi';
import { apiClient } from './client';
import { sha256HexOfBytes } from './uploads';
import * as crew from './crewApi';
import type { Coords } from '../components/ViewFinder';
import { readPhotoGps } from '../utils/photoGps';
import { crewEvidenceGpsFields, sameCrewEvidenceCoordinates, toCrewEvidenceCoordinates } from './crewEvidenceCoordinates';
import { type RepairJournalRecord } from './crewRepairDraft';
import { readRepairHistory } from './crewRepairHistory';
import { sealCrewPhoto, readCrewPhotoBytes } from './crewMediaVault';
import type { MediaVaultReference } from '../offline/mediaVaultAccess';
import { expiredPartUrlReceipt, sameUploadPartNumbers, type ExpiredPartUrlReceipt, type PartUrlIssuance } from './uploadPartUrlRenewal';
import { hasCrewAssignmentEnded } from './crewAssignmentAuthority';
import { currentQueueIdentity } from '../offline/upload-queue';
import { sameFieldVisitObservation, validateFieldVisitReadback } from './crewFieldReadback';

export interface FieldContext { actor: string; scope: string; environment: string; projectId: string; taskId: string }
export interface FieldCapture {
  id: string; uri: string; purpose: 'BEFORE' | 'AFTER' | 'MEASUREMENT'; mediaType: string;
  checksum: string; size: number; capturedAt: string | null; coordinates: Coords | null;
  vault?: MediaVaultReference;
  createKey: string; completeKey: string; parts: crew.CrewCompletedPartDto[];
  upload?: crew.CrewUploadSessionDto; complete?: { version: string; parts: crew.CrewCompletedPartDto[] };
  completed?: boolean; verified?: boolean;
  partCommands?: Record<number, PartUrlIssuance>;
  retiredPartCommands?: (PartUrlIssuance & { status: number; proof?: ExpiredPartUrlReceipt })[];
  postRepairCapture?: boolean;
  /** Explicit proof that no upload intent has ever been issued for this capture. */
  localOnly?: boolean;
  /** Durable marker written before any create-session request. */
  uploadAttempt?: { key: string; stage: 'CREATE_INTENT' | 'CREATE_UNKNOWN' | 'SESSION_CREATED'; startedAt: string };
  /** Local outcome for the server cancel request; never a Backend upload status. */
  cancelState?: 'REQUESTED' | 'UNKNOWN' | 'CONFIRMED' | 'BLOCKED';
  /** Transport provenance only; never copied into the signed evidence declaration. */
  offlineUpload?: {batchIntentId:string;originId:string;admissionId:string;createIntentId:string};
}
/** Signed declarations may refer to sealed local bytes. Uncertain online uploads
 * cannot be silently converted into an offline admission. Bytes are rehashed by
 * the existing uploader before transport. */
export function signedCaptureReady(c:FieldCapture):boolean {
  if(c.cancelState)return false;
  if(c.verified&&c.upload?.status==='VERIFIED'&&c.upload.fileId)return true;
  return c.localOnly===true&&!c.upload&&!c.uploadAttempt&&!c.offlineUpload&&
    !c.completed&&!c.verified&&!!c.uri&&!!c.vault&&!!c.createKey&&
    Number.isSafeInteger(c.size)&&c.size>0&&/^[a-f0-9]{64}$/i.test(c.checksum)&&
    ['image/jpeg','image/png'].includes(c.mediaType)&&!c.parts?.length&&!c.partCommands;
}
export interface FieldDraft extends FieldContext {
  recoveredFrom?: { scope: string; recoveredAt: string };
  /** Physical local start, awaiting a single combined signed FIELD packet. */
  offlineStart?: {snapshotId:string;registrationId:string;deviceId:string;p1AuthorityId?:string;operations:import('./crewOfflineProtocol').OfflineRecord[]};
  offlineRepair?: import('./crewNormalOfflineState').NormalOfflineProgress;
  captures: FieldCapture[]; measurements: crew.FieldMeasurementInput[];
  locationProof: crew.FieldPositionProofInput | null;
  visitObservation?: crew.FieldVisitObservation | null;
  command?: { key: string; body: crew.FieldSubmissionInput; ifMatch: string; assignmentId: string;
    phase: 'pending' | 'acknowledged' | 'confirmed' | 'rejected'; responseId?: string; rejectionStatus?: number };
  result?: crew.FieldSubmissionViewFact;
  supplement?: { parentId: string; rootId: string; revision: number; contentHash: string;
    reviewId: string; attemptId: string };
  repairClaim?: { signedFinishOriginId?: string; timeBasis?: 'SERVER_RECEIVED'|'LOCAL_CLAIMED'|'SIGNED_CLAIMED'; finishId: string; executionStartId: string; firstStartId: string; finishAt: string;
    packageId: string; itemId: string; bindingId: string; assignmentId: string; itemVersion: string };
}
/** Editing permission only. Never changes the server DTO or permits dispatch. */
export function localFieldStartAllowsCapture(draft:FieldDraft|null,task:crew.FieldTaskViewFact,actor:string):boolean {
  const s=draft?.offlineStart,ops=s?.operations,start=ops?.at(-1);
  return !!draft&&draft.actor===actor&&draft.taskId===task.id&&draft.projectId===task.projectId&&
    !!s&&['NewAssigned','Accepted'].includes(task.status??'')&&!!task.assignmentId&&task.assignedToUserId===actor&&
    start?.kind==='FIELD_START'&&start.snapshotId===s.snapshotId&&start.assignmentId===task.assignmentId&&
    start.taskVersion===task.version&&start.originalActorId===actor&&start.sourceDeviceId===s.deviceId;
}
export interface FieldRuntime {
  current: () => FieldContext | null;
  read: () => Promise<FieldDraft | null>; write: (draft: FieldDraft, persistenceGuard?: import('./crewOfflineJournal').OfflinePrepareGuard) => Promise<void>;
  uuid: () => string; bytes: (uri: string) => Promise<Uint8Array>; hash: (bytes: Uint8Array) => Promise<string>;
  wait: () => Promise<void>; api: typeof crew;
  repairHistory?: () => Promise<RepairJournalRecord[]>;
  signedRepairClaim?: (task:crew.FieldTaskViewFact) => Promise<NonNullable<FieldDraft['repairClaim']>>;
  recoveryRead?: () => Promise<FieldDraft|null>;
  historicalRead?: (scope:string) => Promise<FieldDraft|null>;
  recoverUnsent?: (source: FieldDraft, next: FieldDraft) => Promise<void>;
  checkUnsentRecovery?: (source: FieldDraft) => Promise<void>;
  confirmSignedRepairSession?: () => Promise<void>;
  /** Read and authenticate the exact bytes against the capture's vault reference and checksum. */
  readSealedPhoto?: (capture: FieldCapture) => Promise<Uint8Array>;
  sealPhoto?: (photo: Pick<FieldCapture,'uri'|'size'|'checksum'>) => Promise<MediaVaultReference | undefined>;
  lateClaimAfter?: () => Promise<void>;
  observationBefore?: {
    assertLocalEditable: () => Promise<void>;
    assertUploadEditable: () => Promise<void>;
    observationId?: string;
  };
  normalCloseout?: boolean;
  authority?: import('../offline/upload-queue').QueueIdentity;
}
export function newFieldDraft(context: FieldContext): FieldDraft {
  return { ...context, captures: [], measurements: [], locationProof: null };
}
function sameContext(a: FieldContext, b: FieldContext | null): boolean {
  return !!b && ['actor','scope','environment','projectId','taskId'].every(k => a[k as keyof FieldContext] === b[k as keyof FieldContext]);
}
function fieldDraftKey(context: FieldContext): string {
  return `t05b:${JSON.stringify([context.environment,context.actor,context.projectId,context.taskId])}`;
}
function scopedFieldDraftKey(key: string, scope: string): string {
  return `${key}:${JSON.stringify(scope)}`;
}

/** Preview provenance only. A previous login's row can be read if the current
 * evidence readback names this actor as the original capturer. Its old sid
 * is provenance only. MediaVault and API checks still use the live session. */
export async function readFieldPreviewCapture(
  context: FieldContext, captureOriginId: string, fileId: string, originalActorId: string | null | undefined, check: () => void,
): Promise<FieldCapture | undefined> {
  check();
  if (originalActorId != null && originalActorId !== context.actor) return;
  const owner = currentQueueIdentity();
  if (!owner || owner.actor !== context.actor || owner.environment !== context.environment ||
      owner.scope !== context.scope || owner.role !== 'REPAIR_CREW') return;
  const db = openDatabase();
  if (await hasCrewAssignmentEnded(owner, context.projectId, context.taskId, db)) return;
  check();
  const key = fieldDraftKey(context);
  const mayReadHistorical = originalActorId === context.actor;
  const prefix = mayReadHistorical ? key : scopedFieldDraftKey(key, context.scope);
  // The primary key covers this task's legacy row and the permitted scope prefix.
  const rows = await db.getAllAsync<{id: string; payload: string}>(
    `SELECT id, payload FROM local_draft
     WHERE kind = ? AND (id = ? OR id = ? OR (id >= ? AND id < ?))
     ORDER BY rowid DESC`,
    'T05B_FIELD', key, prefix, `${prefix}:`, `${prefix};`);
  check();
  for (const row of rows) {
    const draft = decodeFieldDraft(row.payload);
    if (!sameContext(draft, context) && !(mayReadHistorical && sameResource(draft, context))) continue;
    const scoped = scopedFieldDraftKey(key, draft.scope);
    if (row.id !== key && row.id !== scoped && !row.id.startsWith(`${scoped}:`)) continue;
    const capture = draft.captures.find(c => c?.id === captureOriginId && c.upload?.fileId === fileId);
    if (capture) return capture;
  }
}
export function assertFieldContext(draft: FieldContext, runtime: FieldRuntime): void {
  if (!sameContext(draft, runtime.current())) throw new Error('field_session_changed');
}
async function guarded<T>(draft: FieldContext, runtime: FieldRuntime, action: () => Promise<T>): Promise<T> {
  assertFieldContext(draft, runtime); const value = await action(); assertFieldContext(draft, runtime); return value;
}
async function persist(draft: FieldDraft, runtime: FieldRuntime): Promise<void> {
  await guarded(draft, runtime, () => runtime.write(draft));
}
const locks = new Set<string>();
const cancelGates = new Set<string>();
const activeUploads = new Map<string, { controller: AbortController; done: Promise<FieldDraft> }>();
function captureKey(context: FieldContext, captureId: string): string {
  return JSON.stringify([context.environment, context.actor, context.scope, context.projectId, context.taskId, captureId]);
}
async function exclusive<T>(context: FieldContext, action: () => Promise<T>): Promise<T> {
  const key = JSON.stringify([context.environment, context.actor, context.projectId, context.taskId]);
  if (locks.has(key)) throw new Error('field_busy');
  locks.add(key); try { return await action(); } finally { locks.delete(key); }
}
export function fieldDraftPending(draft: FieldDraft): boolean {
  return !!draft.command && ['pending','acknowledged'].includes(draft.command.phase);
}
function fieldCancelPending(draft: FieldDraft): boolean {
  return draft.captures.some(c => c.cancelState === 'REQUESTED' || c.cancelState === 'UNKNOWN' ||
    (c.cancelState === 'BLOCKED' && !(c.verified && c.upload?.status === 'VERIFIED')));
}
export function currentFieldContext(projectId: string, taskId: string): FieldContext | null {
  const s = useAuthStore.getState(), scope = passwordSessionIdentity(s.token);
  if (!scope || !s.user || s.user.role_code !== 'REPAIR_CREW' || s.user.must_change_password ||
      !['AUTHENTICATED','REFRESHING'].includes(s.status) || JSON.parse(scope)[0] !== s.user.id ||
      !crew.isCrewResourceId(projectId) || !crew.isCrewResourceId(taskId)) return null;
  return { actor: s.user.id, scope, environment: apiClient.defaults.baseURL ?? '', projectId, taskId };
}
/** Separate session keys preserve every legacy FIELD row and its media/command. */
// Preserve the caller's observed revision even when it opens another runtime.
const revisions=new WeakMap<FieldDraft,string>();
export async function openFieldRuntime(context: FieldContext, authority?: import('../offline/upload-queue').QueueIdentity, normalBatch?: import('./crewOfflineJournal').OfflineJournalRecord): Promise<FieldRuntime> {
  const authContext: FieldContext = authority ? { actor: authority.actor, scope: authority.scope, environment: authority.environment, projectId: context.projectId, taskId: context.taskId } : context;
  if (!['actor', 'environment', 'projectId', 'taskId'].every(k => authContext[k as keyof FieldContext] === context[k as keyof FieldContext])) {
    throw Error('field_session_changed');
  }
  const current=()=>currentFieldContext(context.projectId,context.taskId);
  const check=()=>{if(!sameContext(authContext,current()))throw Error('field_session_changed');};
  check();const db = openDatabase(); await initDatabase(db);check();
  const key = fieldDraftKey(context);
  const scoped=(scope:string)=>scopedFieldDraftKey(key,scope);
  const overlayRevisions = new WeakMap<FieldDraft,string | null>();
  const stored=async()=>{
    check();const rows=await db.getAllAsync<{id:string;payload:string}>(
      'SELECT id, payload FROM local_draft WHERE kind = ? AND (id = ? OR substr(id, 1, ?) = ?) ORDER BY rowid',
      'T05B_FIELD',key,key.length+1,key+':');check();
    const drafts=rows.map(row=>{
      const draft=decodeFieldDraft(row.payload);
      if(!sameResource(draft,context)||row.id!==key&&row.id!==scoped(draft.scope)&&!row.id.startsWith(scoped(draft.scope)+':'))throw Error('field_draft_invalid');
      revisions.set(draft,row.payload);
      return draft;
    });
    const recovered:FieldDraft[]=[];
    for(const original of drafts){
      const overlay=await db.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id = ? AND kind = ?',recoveryKey(original),'CREW_FIELD_RECOVERY');check();
      if(overlay){const record=JSON.parse(overlay.payload);if(record.source!==JSON.stringify(original))throw Error('field_draft_invalid');
        const result=decodeFieldDraft(JSON.stringify(record.draft));validateRecovery(original,result);
        revisions.set(result,revisions.get(original)!);overlayRevisions.set(result,overlay.payload);recovered.push(result);
      }else {
        // This row is freshly decoded and private to this read. An editable
        // draft has no command outcome to normalize or deep-copy.
        const result=original.command ? normalizeFieldOutcome(original) : original;
        revisions.set(result,revisions.get(original)!);
        overlayRevisions.set(result,null);recovered.push(result);
      }
    }
    return recovered;
  };
  return {
    current,
    recoveryRead:async()=>{const drafts=await stored();check();const pending=drafts.filter(d=>fieldDraftPending(d)||fieldCancelPending(d));if(pending.length>1)throw Error('field_multiple_unresolved');return pending[0]??drafts.filter(d=>sameContext(d,context)).at(-1)??drafts.at(-1)??null;},
    read: async () => {
      const drafts=await stored();check();
      if(normalBatch){
        const sources=drafts.filter(d=>sameContext(d,context)&&d.offlineRepair);
        if(sources.length!==1||drafts.some(d=>!sameContext(d,context)&&(d.command||fieldCancelPending(d))))throw Error('field_draft_invalid');
        return sources[0];
      }
      // Never hide another session's unresolved write behind a new empty draft.
      if(drafts.some(d=>!sameContext(d,context)&&(fieldDraftPending(d)||fieldCancelPending(d))))throw Error('field_previous_session_requires_reconciliation');
      const latest = drafts.filter(d=>sameContext(d,context)).at(-1)??drafts.at(-1)??null;
      // Legacy drafts are task-scoped. A subsequent assignment to the same
      // person does not make the contents of a previous assignment reusable.
      const owner = currentQueueIdentity();
      if (latest && owner && await hasCrewAssignmentEnded(owner,context.projectId,context.taskId)) {
        check();
        throw Error('field_assignment_reassigned');
      }
      check();
      return latest;
    },
    historicalRead:async scope=>{
      const drafts=await stored();check();
      const matches=drafts.filter(d=>d.scope===scope);
      return matches.at(-1)??null;
    },
    checkUnsentRecovery: async source => {
      const { assertUnsentFieldRecoveryAvailable } = await import('./crewOfflineJournal');
      check();
      await assertUnsentFieldRecoveryAvailable(db, context, source);
      check();
    },
    recoverUnsent: async (source, next) => {
      const expected = revisions.get(source);
      if (!expected) throw Error('field_draft_invalid');
      const { appendRecoveredFieldDraft } = await import('./crewOfflineJournal');
      check();
      await appendRecoveredFieldDraft(db, key, scoped(context.scope), expected, source, next);
      check();
    },
    confirmSignedRepairSession: async () => {
      const owner = currentQueueIdentity();
      if (!owner || owner.actor !== context.actor || owner.environment !== context.environment || owner.scope !== context.scope)
        throw Error('field_session_changed');
      const { reconcileDeviceSessionForProject } = await import('./crewOfflinePreparation');
      check();
      await reconcileDeviceSessionForProject(owner, context.projectId, context.taskId);
      check();
    },
    readSealedPhoto: capture => readCrewPhotoBytes(context, capture, () => sameContext(authContext,current())),
    write: async (draft,persistenceGuard)=>{
      check();if(!sameContext(draft,context))throw Error('field_session_changed');
      const {writeProtectedFieldDraft}=await import('./crewOfflineJournal');check();
      const rows=await db.getAllAsync<{id:string;payload:string}>(
        'SELECT id, payload FROM local_draft WHERE kind = ? AND (id = ? OR substr(id, 1, ?) = ?) ORDER BY rowid',
        'T05B_FIELD',key,key.length+1,key+':');check();
      // Re-read every generation for concurrent changes, but decode each only
      // once. The newest matching row and its decoded source stay paired.
      let match: { row: (typeof rows)[number]; source: FieldDraft } | undefined;
      for (const candidate of rows) {
        const decoded = decodeFieldDraft(candidate.payload);
        if (sameContext(decoded, context)) match = { row: candidate, source: decoded };
      }
      const row = match?.row, source = match?.source;
      if(normalBatch){
        const revision=revisions.get(draft), expected=overlayRevisions.get(draft);
        if(!row||!source||revision!==row.payload||expected===undefined)throw Error('offline_journal_cas_failed');
        const overlay=source.command?{id:recoveryKey(source),expected}:undefined;
        if(overlay){
          const previous=expected?decodeFieldDraft(JSON.stringify(JSON.parse(expected).draft)):source;
          validateRecovery(source,draft);validateFieldTransition(previous,draft);
        }
        const {writeNormalOfflineCloseoutDraft}=await import('./crewOfflineJournal');check();
        await writeNormalOfflineCloseoutDraft(db,key,row.id,revision,draft,normalBatch,overlay);check();
        if(overlay)overlayRevisions.set(draft,JSON.stringify({source:JSON.stringify(source),draft}));
        else revisions.set(draft,JSON.stringify(draft));
        return;
      }
      if(source?.command&&draft.command?.key===source.command.key){
        validateRecovery(source,draft);
        const previous=(await stored()).find(d=>d.scope===source.scope&&d.command?.key===source.command!.key);check();
        if(!previous)throw Error('field_draft_invalid');validateFieldTransition(previous,draft);
        await writeProtectedFieldDraft(db,recoveryKey(source),'CREW_FIELD_RECOVERY',{source:JSON.stringify(source),draft},draft);check();return;
      }
      let target=row?.id??scoped(context.scope);
      if(source?.command){
        const effective=(await stored()).find(d=>d.scope===source.scope&&d.command?.key===source.command!.key);check();
        if(draft.command||!effective?.command||!['confirmed','rejected'].includes(effective.command.phase))throw Error('field_command_pending');
        // Append a generation; the original intent and recovery overlay remain byte-for-byte intact.
        target=scoped(context.scope)+':'+randomUUID();
      }
      if(draft.command){const {writeOnlineFieldSubmissionDraft}=await import('./crewOfflineJournal');check();await writeOnlineFieldSubmissionDraft(db,target,draft);}
      else {
        await writeProtectedFieldDraft(db,target,'T05B_FIELD',{...draft},draft,revisions.get(draft),persistenceGuard);
        revisions.set(draft,JSON.stringify(draft));
      }check();}, uuid: randomUUID,
    bytes: async uri => new Uint8Array(await new File(uri).arrayBuffer()), hash: sha256HexOfBytes,
    sealPhoto: photo => sealCrewPhoto(context,photo,()=>sameContext(authContext,current())),
    wait: () => new Promise(resolve => setTimeout(resolve,1000)), api: crew,
    ...(normalBatch ? {normalCloseout:true} : {}),
    ...(authority ? { current: () => { check(); return context; }, authority } : {}),
  };
}
/** Old sid is provenance, never current mutation authority. */
function sameResource(a:FieldContext,b:FieldContext):boolean {
  if(!['actor','environment','projectId','taskId'].every(k=>a[k as keyof FieldContext]===b[k as keyof FieldContext]))return false;
  if(a.scope===b.scope)return true;
  try{const claims=JSON.parse(a.scope);return Array.isArray(claims)&&claims.length===2&&claims[0]===b.actor&&typeof claims[1]==='string'&&!!claims[1];}catch{return false;}
}
export async function readHistoricalFieldDraft(context:FieldContext,scope:string):Promise<FieldDraft> {
  const runtime=await openFieldRuntime(context);
  const draft=await guarded(context,runtime,()=>runtime.historicalRead!(scope));
  if(!draft||draft.scope!==scope||!sameResource(draft,context))throw Error('field_draft_invalid');
  return draft;
}
function recoveryKey(d:FieldDraft):string {return 'crew-field-recovery:'+JSON.stringify([d.environment,d.actor,d.projectId,d.taskId,d.scope,d.command?.key]);}
function normalizeFieldOutcome(d:FieldDraft):FieldDraft {
  const copy=JSON.parse(JSON.stringify(d)) as FieldDraft;
  if(copy.command?.phase==='rejected'&&[401,409,412].includes(copy.command.rejectionStatus??0)){
    copy.command.phase='pending';delete copy.command.rejectionStatus;
  }return copy;
}
function validateRecovery(source:FieldDraft,result:FieldDraft):void {
  if(!source.command||!result.command)throw Error('field_draft_invalid');
  const immutable=(d:FieldDraft)=>{const {phase,responseId,rejectionStatus,...command}=d.command!;const {result,...rest}=d;return JSON.stringify({...rest,command});};
  if(immutable(source)!==immutable(result)||!['pending','acknowledged','confirmed','rejected'].includes(result.command.phase)||
     (['acknowledged','confirmed'].includes(result.command.phase)&&!crew.isCrewResourceId(result.command.responseId))||
     (result.command.phase==='rejected'&&![400,403,404,422,428].includes(result.command.rejectionStatus??0)))throw Error('field_draft_invalid');
  const before=normalizeFieldOutcome(source).command!;
  const reachable={pending:['pending','acknowledged','confirmed','rejected'],acknowledged:['acknowledged','confirmed'],confirmed:['confirmed'],rejected:['rejected']};
  if(!reachable[before.phase].includes(result.command.phase)||before.responseId&&before.responseId!==result.command.responseId)throw Error('field_draft_invalid');
}
function validateFieldTransition(previous:FieldDraft,next:FieldDraft):void {
  const before=normalizeFieldOutcome(previous).command!,after=next.command!;
  const allowed={pending:['pending','acknowledged','rejected'],acknowledged:['acknowledged','confirmed'],confirmed:['confirmed'],rejected:['rejected']};
  if(!allowed[before.phase].includes(after.phase)||before.responseId&&before.responseId!==after.responseId)throw Error('field_draft_invalid');
}
/** Read/reconcile historical intent with current rights; never adopts old-session media into a new draft.
 * Recovery updates are separate from the immutable original row, including its sid and rejection.
 */
export async function readFieldRecovery(context:FieldContext):Promise<{draft:FieldDraft;runtime:FieldRuntime}> {
  const base=await openFieldRuntime(context);
  const selected=await guarded(context,base,()=>base.recoveryRead!());
  if(!selected||!selected.command||!sameResource(selected,context))throw Error('field_previous_session_requires_reconciliation');
  const originalContext:FieldContext={actor:selected.actor,scope:selected.scope,environment:selected.environment,projectId:selected.projectId,taskId:selected.taskId};
  const check=()=>assertFieldContext(context,base);
  const db=openDatabase();await initDatabase(db);check();
  const key='t05b:'+JSON.stringify([context.environment,context.actor,context.projectId,context.taskId]);
  const sources=await db.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind = ? AND (id = ? OR substr(id, 1, ?) = ?)','T05B_FIELD',key,key.length+1,key+':');check();
  const source=sources.map(row=>decodeFieldDraft(row.payload)).find(d=>d.scope===selected.scope&&d.command?.key===selected.command?.key);
  if(!source)throw Error('field_draft_invalid');validateRecovery(source,normalizeFieldOutcome(selected));
  const fresh=await guarded(context,base,()=>crew.getFieldInspectionTaskDetailReal(context.projectId,context.taskId));
  crew.validateCrewTaskDetail(fresh.data,fresh.etag,context.projectId,context.taskId,context.actor);
  if(fresh.data.assignmentId!==selected.command.assignmentId||fresh.data.firstStartOriginId!==selected.command.body.startOriginId)throw Error('field_assignment_changed');
  let previous=JSON.parse(JSON.stringify(normalizeFieldOutcome(selected))) as FieldDraft;
  const runtime:FieldRuntime={...base,current:()=>{check();return originalContext;},repairHistory:()=>readRepairHistory(context),
    read:async()=>{check();return selected;},write:async result=>{
      check();validateRecovery(source,result);validateFieldTransition(previous,result);
      await guarded(context,base,()=>saveDraft(db,recoveryKey(source),'CREW_FIELD_RECOVERY',{source:JSON.stringify(source),draft:result}));
      previous=JSON.parse(JSON.stringify(result));
    }};
  return {draft:normalizeFieldOutcome(selected),runtime};
}
/** GET-only recovery. A pending intent without a server ID cannot be proved by latest status alone. */
export async function reconcileFieldDraft(context:FieldContext,replay=false,expectedKey?:string):Promise<FieldDraft>{
  const recovery=await readFieldRecovery(context);
  if(expectedKey&&recovery.draft.command?.key!==expectedKey)throw Error('field_command_changed');
  if(recovery.draft.command?.phase==='pending'&&!replay)throw Error('field_unknown_outcome_use_reconcile');
  return submitFieldDraft(recovery.draft,recovery.runtime,replay);
}
export function decodeFieldDraft(payload:string): FieldDraft {
  try {
    const value=JSON.parse(payload);
    if (!value || typeof value!=='object' || !Array.isArray(value.captures) || !Array.isArray(value.measurements)) throw Error();
    validateVisitDraft(value);
    return value;
  } catch { throw new Error('field_draft_invalid'); }
}
export async function loadFieldDraft(context: FieldContext, runtime: FieldRuntime): Promise<FieldDraft> {
  const saved = await guarded(context,runtime,() => runtime.read());
  if (!saved) return newFieldDraft(context);
  if (!sameContext(saved,context)) throw new Error('field_previous_session_requires_reconciliation');
  if (!Array.isArray(saved.captures) || !Array.isArray(saved.measurements)) throw new Error('field_draft_invalid');
  validateVisitDraft(saved);
  return saved;
}
/** Start an empty draft for the current login after an explicit user decision.
 * Historical rows are retained. An unresolved command, corrupt store, or stale
 * server assignment prevents this transition. */
export async function startNewFieldSessionDraft(context: FieldContext): Promise<FieldDraft> {
  return exclusive(context, async () => {
    const runtime = await openFieldRuntime(context);
    const previous = await guarded(context, runtime, () => runtime.read());
    if (previous && sameContext(previous, context)) throw Error('field_current_draft_exists');
    if (previous && (fieldDraftPending(previous) || fieldCancelPending(previous))) throw Error('field_command_pending');
    const detail = await guarded(context, runtime, () => crew.getFieldInspectionTaskDetailReal(context.projectId, context.taskId));
    crew.validateCrewTaskDetail(detail.data, detail.etag, context.projectId, context.taskId, context.actor);
    const reason = crew.fieldCapabilityBlock(detail.data, detail.etag, context.actor, 'capture');
    if (reason) throw Error(reason);
    const next = newFieldDraft(context);
    await guarded(context, runtime, () => runtime.write(next));
    return next;
  });
}
// Development diagnostics include only stage durations, never task or media data.
function draftTimings(kind: 'photo'|'measurement') {
  const start=performance.now();
  let previous=start;
  const durations:Record<string,number>={};
  return (stage:string,done=false)=>{
    const now=performance.now();
    durations[stage]=Math.round(now-previous);
    previous=now;
    if(done&&now-start>=200)console.info('[CrewDraft]',kind,durations);
  };
}
/** Stage the photo locally, hash the staged bytes, then commit its URI in SQLite. */
export async function captureFieldPhoto(context: FieldContext, uri: string, purpose: FieldCapture['purpose'],
  mediaType: string, coordinates: Coords | null, camera: boolean, postRepairCapture=false, capturedAt?: string,
  localTask?: FieldContext & {data:crew.FieldTaskViewFact;etag:string},
  photoRuntime?: FieldRuntime): Promise<FieldDraft> {
  // Snapshot at entry for legacy callers too; file/network work must not move the shutter time.
  const captureTime = camera ? (capturedAt ?? new Date().toISOString()) : null;
  if (captureTime !== null && (!Number.isFinite(Date.parse(captureTime)) || Date.parse(captureTime) > Date.now())) throw new Error('Thời gian chụp ảnh không hợp lệ.');
  return exclusive(context, async () => {
    const mark=typeof __DEV__!=='undefined'&&__DEV__ ? draftTimings('photo') : undefined;
    let captureStage='read_draft';
    let cameraTemp: File | undefined;
    try {
    const runtime = photoRuntime ?? await openFieldRuntime(context), draft = await loadFieldDraft(context,runtime);
    if (draft.command) throw new Error('field_command_pending');
    mark?.('read_draft');
    if(draft.offlineRepair&&purpose!=='AFTER')throw Error('normal_offline_assessment_frozen');
    if (runtime.observationBefore) {
      if (purpose !== 'BEFORE' || draft.captures.length >= 20) throw Error('field_observation_evidence_invalid');
      await guarded(context, runtime, runtime.observationBefore.assertLocalEditable);
    } else if (runtime.lateClaimAfter) {
      if (purpose !== 'AFTER' || !camera || !postRepairCapture || draft.captures.length >= 30) throw Error('late_claim_evidence_invalid');
      await guarded(context, runtime, runtime.lateClaimAfter);
    } else {
      // Local evidence is not a server command. The route supplies a previously
      // validated snapshot for this exact login/environment/task; upload/submit
      // still call freshTask and enforce current server preconditions.
      if(localTask&&!sameContext(localTask,context))throw Error('field_session_changed');
      const detail = localTask ?? await guarded(context,runtime,() => crew.getFieldInspectionTaskDetailReal(context.projectId,context.taskId));
      if(localTask)crew.validateCrewTaskDetail(detail.data,detail.etag,context.projectId,context.taskId,context.actor);
      const reason = localTask&&localFieldStartAllowsCapture(draft,detail.data,context.actor)?null:crew.fieldCapabilityBlock(detail.data,detail.etag,context.actor,'capture');
      if (reason) throw new Error(reason);
      if (purpose === 'AFTER' && detail.data.purpose !== 'PostRepair' && !(localTask&&draft.offlineRepair?.fastTrackP1))
        throw new Error('Ảnh sau sửa chỉ hợp lệ với nhiệm vụ sau sửa chữa.');
      if (purpose==='AFTER'&&['NORMAL','CONDITIONAL_FT'].includes(detail.data.mode??'')) {
        if(draft.offlineRepair&&draft.repairClaim?.timeBasis==='LOCAL_CLAIMED') {
          const owner=runtime.authority??currentQueueIdentity();
          if(!owner)throw Error('field_session_changed');
          await guarded(context,runtime,()=>import('./crewNormalOfflineSource').then(m=>m.verifyNormalOfflineCapture(owner,draft,detail.data)));
        }else await verifyRepairClaim(draft,detail.data,runtime);
        if(!camera||!postRepairCapture)throw Error('repair_after_camera_required');
      }
    }
    mark?.('verify_source');
    const id = runtime.uuid(), directory = new Directory(Paths.document,'crew-field');
    const temp = new File(directory,`${id}.tmp`);
    const cameraFile = camera && uri.startsWith('file:///') ? new File(uri) : undefined;
    if (cameraFile) {
      captureStage='write_photo';
      await guarded(context,runtime,async () => {
        directory.create({ idempotent: true, intermediates: true });
        // Keep the original capture and avoid reading and writing the whole
        // image through JavaScript just to stage it for validation and hashing.
        await cameraFile.copy(temp);
        cameraTemp = new File(temp.uri);
      });
    }
    if(cameraFile)mark?.('write_photo');
    captureStage='read_photo';
    const bytes = await guarded(context,runtime,() => runtime.bytes(cameraFile ? temp.uri : uri));
    if (!bytes.length) throw new Error('Ảnh đã chọn không có dữ liệu. Vui lòng tải ảnh gốc về thiết bị rồi chọn lại.');
    if (bytes.length > 20 * 1024 * 1024) {
      const sizeMB = (bytes.length / 1000000).toFixed(2).replace('.', ',');
      throw new Error(`Dung lượng ảnh ${sizeMB} MB vượt giới hạn 20.971.520 byte (khoảng 20,97 MB). Vui lòng chọn ảnh nhỏ hơn.`);
    }
    const isJpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const isPng = bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v);
    const actualType = isJpeg ? 'image/jpeg' : isPng ? 'image/png' : null;
    if (!actualType) throw new Error('Nội dung ảnh không phải JPEG hoặc PNG được hỗ trợ. Vui lòng xuất ảnh sang JPEG/PNG rồi chọn lại; đổi tên đuôi file không chuyển được định dạng.');
    // DocumentPicker can return its generic fallback when the extension is
    // unknown. This is not a contradictory image type; retain the sniffed type.
    if (mediaType && mediaType !== 'application/octet-stream' && mediaType !== actualType) throw new Error(`Loại file do thiết bị cung cấp không khớp nội dung ảnh ${isJpeg ? 'JPEG' : 'PNG'}. Vui lòng xuất lại ảnh JPEG/PNG rồi chọn lại.`);
    mark?.('read_photo');
    if (!cameraFile) {
      captureStage='write_photo';
      directory.create({ idempotent: true, intermediates: true });
      await guarded(context,runtime,() => temp.write(bytes));
    }
    if(!cameraFile)mark?.('write_photo');
    captureStage='hash_photo';
    const checksum = await guarded(context,runtime,() => runtime.hash(cameraFile ? bytes : new Uint8Array(temp.bytesSync())));
    const file = new File(directory,`${id}.${isJpeg ? 'jpg' : 'png'}`);
    mark?.(captureStage);
    captureStage='move_photo';
    await guarded(context,runtime,async () => { await temp.move(file); });
    mark?.(captureStage);
    captureStage='seal_photo';
    // Discovery stores its BEFORE captures in a separate observation draft.
    // Task, admission and late-claim drafts can still enter offline custody.
    const vault = runtime.observationBefore ? undefined :
      await guarded(context,runtime,async () => runtime.sealPhoto?.({uri:file.uri,size:bytes.length,checksum}));
    const importedGps = camera ? null : readPhotoGps(bytes, true);
    draft.captures.push({ id,uri:file.uri,purpose,mediaType:actualType,checksum,size:bytes.length,
      ...(vault !== undefined ? {vault} : {}),
      capturedAt:captureTime, coordinates:camera ? coordinates : importedGps && {...importedGps,source:'EXIF'},
      createKey:runtime.uuid(),completeKey:runtime.uuid(),parts:[],localOnly:true,
      postRepairCapture:purpose==='AFTER'&&camera&&postRepairCapture });
    mark?.(captureStage);
    captureStage='save_draft';
    await persist(draft,runtime); mark?.(captureStage,true); return draft;
    } catch(error) {
      // This points only at the temporary copy, even if the move updated temp.uri.
      try { if (cameraTemp?.exists) cameraTemp.delete(); } catch { /* Keep the original draft error. */ }
      if(typeof error==='object'&&error!==null&&Object.isExtensible(error))Object.assign(error,{fieldCaptureStage:captureStage});
      throw error;
    }
  });
}
async function claimSource(context: FieldContext,task: crew.FieldTaskViewFact,runtime: FieldRuntime) {
  if(runtime.normalCloseout&&runtime.signedRepairClaim)return guarded(context,runtime,()=>runtime.signedRepairClaim!(task));
  const history=await guarded(context,runtime,async()=>runtime.repairHistory ? runtime.repairHistory() : readRepairHistory(context));
  const ctx=task.repairContext;
  const finish=history.at(-1),start=history.find(row=>row.operation==='start');
  const fastTrack=task.mode==='CONDITIONAL_FT'&&ctx?.mode==='FAST_TRACK';
  const onlineStartOnly=fastTrack&&finish?.operation==='start'&&
    history.every(row=>row.phase==='CONFIRMED'&&['assessment','start'].includes(row.operation));
  if(!history.length||onlineStartOnly) {
    const signed=await guarded(context,runtime,()=>runtime.signedRepairClaim?runtime.signedRepairClaim(task):
      import('./crewSignedRepairClaim').then(m=>m.readCurrentSignedRepairClaim(context,task)));
    if(signed.itemVersion!==task.repairContext?.itemVersion||!['SERVER_RECEIVED','SIGNED_CLAIMED'].includes(signed.timeBasis??'')||!crew.isCrewResourceId(signed.signedFinishOriginId))throw Error('repair_finish_required');
    return signed;
  }
  const mixedStart=fastTrack&&!start&&finish?.operation==='finish'&&history.length===1
    ? await guarded(context,runtime,()=>import('./crewSignedRepairClaim').then(m=>m.readCurrentSignedFastTrackStart(context,task,false))) : null;
  const executionStartId=start?.receipt?.data.id??mixedStart?.executionStartId;
  const repairMode=task.mode==='NORMAL'?'NORMAL':task.mode==='CONDITIONAL_FT'?'FAST_TRACK':null;
  if(!ctx||!repairMode||ctx.mode!==repairMode||ctx.status!=='InProgress'||task.purpose!=='PostRepair'||
    (!mixedStart&&(!start?.receipt||start.phase!=='CONFIRMED'))||!finish?.receipt||finish.phase!=='CONFIRMED'||finish.operation!=='finish'||
    history.some(row=>row.phase!=='CONFIRMED')||
    !sameResource(finish.identity,context)||!!start&&!sameResource(start.identity,context)||
    (start?[start,finish]:[finish]).some(row=>row.identity.packageId!==ctx.packageId||row.identity.itemId!==ctx.itemId||
      row.identity.bindingId!==ctx.bindingId||row.identity.assignmentId!==task.assignmentId)||
    finish.receipt.itemVersion!==ctx.itemVersion||
    !crew.isCrewResourceId(finish.receipt.data.id)||!crew.isCrewResourceId(executionStartId)||
    finish.payload.executionStartId!==executionStartId||finish.receipt.data.executionStartId!==executionStartId||
    finish.receipt.data.itemId!==ctx.itemId||finish.receipt.data.taskId!==task.id||
    (start ? start.payload.fieldFirstStartId!==task.firstStartOriginId||start.receipt?.data.firstStartId!==task.firstStartOriginId
      : mixedStart?.firstStartId!==task.firstStartOriginId)||
    finish.receipt.data.timeProvenance!=='SERVER_ONLINE'||typeof finish.receipt.data.verifiedOriginalAt!=='string'||
    !Number.isFinite(Date.parse(finish.receipt.data.verifiedOriginalAt)))throw Error('repair_finish_required');
  return {finishId:finish.receipt.data.id,executionStartId,firstStartId:task.firstStartOriginId!,
    finishAt:finish.receipt.data.verifiedOriginalAt,packageId:ctx.packageId,itemId:ctx.itemId,bindingId:ctx.bindingId,
    assignmentId:task.assignmentId!,itemVersion:ctx.itemVersion};
}
async function verifyRepairClaim(draft: FieldDraft,task: crew.FieldTaskViewFact,runtime: FieldRuntime) {
  if(draft.supplement)return verifyFieldRepairSupplement(draft,task,runtime);
  const source=await claimSource(draft,task,runtime);
  if(!draft.repairClaim||Object.entries(source).some(([key,value])=>
    !(runtime.normalCloseout && key==='itemVersion' && draft.command) && draft.repairClaim![key as keyof typeof source]!==value))throw Error('repair_claim_source_changed');
  return source;
}
/** Pinned review/attempt and physical finish remain separate from changing item rowversion. */
async function verifyFieldRepairSupplement(draft: FieldDraft,task: crew.FieldTaskViewFact,runtime: FieldRuntime) {
  const s=draft.supplement,claim=draft.repairClaim,ctx=task.repairContext;
  const block=runtime.api.repairSupplementBlock(task,`"${task.version}"`,draft.actor);
  if(block)throw Error(block);
  if(!s||!claim||!ctx||ctx.attempt!.review!.reviewId!==s.reviewId||ctx.attempt!.attemptId!==s.attemptId||
    ctx.attempt!.effectiveSubmissionId!==s.parentId||claim.assignmentId!==task.assignmentId||
    claim.firstStartId!==task.firstStartOriginId||claim.packageId!==ctx.packageId||claim.itemId!==ctx.itemId||
    claim.bindingId!==ctx.bindingId||!crew.isCrewResourceId(claim.finishId)||!crew.isCrewResourceId(claim.executionStartId)||
    !Number.isFinite(Date.parse(claim.finishAt))||
    (!draft.command&&task.latestSubmissionId!==s.parentId))throw Error('repair_supplement_source_changed');
  const parent=await guarded(draft,runtime,()=>runtime.api.getFieldSubmissionDetailReal(draft.projectId,draft.taskId,s.parentId));
  if(parent.data.id!==s.parentId||parent.data.taskId!==draft.taskId||parent.data.rootId!==s.rootId||
    parent.data.revision!==s.revision||parent.data.contentHash!==s.contentHash||parent.data.captureType!=='REPAIR_CLAIM'||
    parent.data.repaired!==true)throw Error('field_lineage_invalid');
  const history=await guarded(draft,runtime,()=>runtime.repairHistory?runtime.repairHistory():readRepairHistory(draft));
  if(history.some(row=>row.phase!=='CONFIRMED'))throw Error('repair_unresolved_command');
  const finish=history.find(row=>row.operation==='finish'&&row.receipt?.data.id===claim.finishId);
  const intake=history.filter(row=>['attempt','supplement'].includes(row.operation)).at(-1);
  if(claim.signedFinishOriginId) {
    if(finish)throw Error('repair_claim_source_changed');
    const signed=await guarded(draft,runtime,()=>runtime.signedRepairClaim?runtime.signedRepairClaim(task):
      import('./crewSignedRepairClaim').then(m=>m.readCurrentSignedRepairClaim(draft,task)));
    if(Object.entries(signed).some(([k,v])=>k!=='itemVersion'&&claim[k as keyof typeof claim]!==v)||!intake?.receipt||
      intake.receipt.data.attemptId!==s.attemptId||intake.payload.fieldSubmissionId!==s.parentId||!sameResource(intake.identity,draft)||
      intake.identity.bindingId!==claim.bindingId||intake.identity.assignmentId!==claim.assignmentId||intake.identity.itemId!==claim.itemId||intake.identity.packageId!==claim.packageId)throw Error('repair_finish_required');
    return claim;
  }
  if(!finish?.receipt||!intake?.receipt||intake.receipt.data.attemptId!==s.attemptId||
    intake.payload.fieldSubmissionId!==s.parentId||finish.payload.executionStartId!==claim.executionStartId||
    finish.receipt.data.verifiedOriginalAt!==claim.finishAt||!sameResource(finish.identity,draft)||
    [finish,intake].some(row=>row.identity.bindingId!==claim.bindingId||row.identity.assignmentId!==claim.assignmentId||
      row.identity.itemId!==claim.itemId||row.identity.packageId!==claim.packageId))throw Error('repair_finish_required');
  return claim;
}
/** Explicit generation append. The runtime retains L1 and its recovery overlay byte-for-byte. */
export async function prepareFieldRepairSupplement(context:FieldContext,runtime?:FieldRuntime):Promise<FieldDraft> {
  const r=runtime??await openFieldRuntime(context);
  return exclusive(context,async()=>{
    const saved=await loadFieldDraft(context,r);
    if(saved.command?.phase!=='confirmed'||!saved.result||!saved.repairClaim||fieldCancelPending(saved)||
      saved.command.responseId!==saved.result.id)throw Error('field_command_pending');
    const fresh=await guarded(context,r,()=>r.api.getFieldInspectionTaskDetailReal(context.projectId,context.taskId));
    const block=r.api.repairSupplementBlock(fresh.data,fresh.etag,context.actor);if(block)throw Error(block);
    const ctx=fresh.data.repairContext!,attempt=ctx.attempt!;
    if(saved.result.id!==attempt.effectiveSubmissionId||saved.result.id!==fresh.data.latestSubmissionId||
      saved.command.assignmentId!==fresh.data.assignmentId)throw Error('field_lineage_invalid');
    const read=await guarded(context,r,()=>r.api.getFieldSubmissionDetailReal(context.projectId,context.taskId,saved.result!.id));
    if(saved.supplement)validateRepairSupplementReadback(read.data,saved.command.body,saved.supplement);
    else validateRepairClaimReadback(read.data,saved.command.body);
    if(read.data.taskId!==context.taskId||read.data.id!==saved.result.id||read.data.contentHash!==saved.result.contentHash)throw Error('field_lineage_invalid');
    const next:FieldDraft={...newFieldDraft(context),measurements:JSON.parse(JSON.stringify(saved.measurements)),
      locationProof:saved.locationProof?JSON.parse(JSON.stringify(saved.locationProof)):null,repairClaim:{...saved.repairClaim},
      supplement:{parentId:read.data.id,rootId:read.data.rootId!,revision:read.data.revision,contentHash:read.data.contentHash!,
        reviewId:attempt.review!.reviewId,attemptId:attempt.attemptId}};
    await verifyFieldRepairSupplement(next,fresh.data,r);
    await persist(next,r);return next;
  });
}
/** Explicit repair claim from a confirmed finish, retaining pre-execution evidence. */
export async function prepareFieldRepairClaim(context: FieldContext,runtime?: FieldRuntime): Promise<FieldDraft> {
  const r=runtime??await openFieldRuntime(context);
  return exclusive(context,async()=>{
    const saved=await guarded(context,r,()=>r.read());
    if(saved&&!sameResource(saved,context))throw Error('field_previous_session_requires_reconciliation');
    if(saved&&!sameContext(saved,context)&&saved.command)throw Error('field_previous_session_requires_reconciliation');
    // Explicit claim can create an empty current-session draft, never adopt old photos/measurements.
    const draft=saved&&sameContext(saved,context)?saved:newFieldDraft(context);
    if(draft.command)throw Error('field_command_pending');
    if(draft.visitObservation)throw Error('field_visit_observation_not_allowed');
    const fresh=await freshTask(draft,r,'capture');
    if(fresh.data.latestSubmissionId)throw Error('repair_claim_root_required');
    draft.repairClaim=await claimSource(context,fresh.data,r);
    await persist(draft,r);return draft;
  });
}
async function freshTask(draft: FieldDraft,runtime: FieldRuntime,capability: 'capture'|'review'|'submit', assignmentId?:string) {
  const response = await guarded(draft,runtime,() => runtime.api.getFieldInspectionTaskDetailReal(draft.projectId,draft.taskId));
  const reason = runtime.api.fieldCapabilityBlock(response.data,response.etag,draft.actor,capability);
  if (reason) throw new Error(reason);
  const origin = await guarded(draft,runtime,() => runtime.api.getFieldTaskStartOriginReal(draft.projectId,draft.taskId));
  if (origin.id !== response.data.firstStartOriginId || origin.taskId !== draft.taskId ||
      !runtime.api.isCrewResourceId(origin.id) || (assignmentId !== undefined && origin.assignmentId !== assignmentId))
    throw new Error('field_start_origin_invalid');
  return response;
}

/** Only an unsigned repair-claim draft with provable assignment and finish
 * lineage can move into a new authenticated editing session. */
async function verifiedUnsentFieldSource(context: FieldContext, runtime: FieldRuntime, expectedScope: string) {
  const source = await guarded(context, runtime, () => runtime.read());
  if (!source || !sameResource(source, context) || source.scope === context.scope || source.scope !== expectedScope ||
      !source.repairClaim || source.command || source.result || source.supplement || source.offlineStart ||
      !source.captures.some(c => c.purpose === 'AFTER') || !runtime.checkUnsentRecovery)
    throw Error('field_prior_draft_ineligible');

  const authority = newFieldDraft(context);
  const fresh = await freshTask(authority, runtime, 'capture', source.repairClaim.assignmentId);
  runtime.api.validateCrewTaskDetail(fresh.data, fresh.etag, context.projectId, context.taskId, context.actor);
  if (fresh.data.latestSubmissionId || fresh.data.assignmentId !== source.repairClaim.assignmentId ||
      fresh.data.firstStartOriginId !== source.repairClaim.firstStartId ||
      runtime.api.fieldCapabilityBlock(fresh.data, fresh.etag, context.actor, 'submit'))
    throw Error('field_prior_draft_ineligible');
  await guarded(context, runtime, () => runtime.checkUnsentRecovery!(source));
  if (source.repairClaim.signedFinishOriginId) {
    if (!runtime.confirmSignedRepairSession) throw Error('field_prior_draft_ineligible');
    await guarded(context, runtime, runtime.confirmSignedRepairSession);
  }
  const claim = await verifyRepairClaim({ ...authority, repairClaim: source.repairClaim }, fresh.data, runtime);

  const ids = new Set<string>();
  const keys = new Set<string>();
  const files = new Set<string>();
  for (const capture of source.captures) {
    if (!runtime.api.isCrewResourceId(capture.id) || ids.has(capture.id) ||
        !['BEFORE','AFTER','MEASUREMENT'].includes(capture.purpose) ||
        !['image/jpeg','image/png'].includes(capture.mediaType) || capture.cancelState ||
        (capture.coordinates != null && !toCrewEvidenceCoordinates(capture.coordinates)))
      throw Error('field_prior_draft_ineligible');
    ids.add(capture.id);
    if (capture.purpose === 'AFTER' && (!capture.postRepairCapture || !capture.capturedAt ||
        !Number.isFinite(Date.parse(capture.capturedAt)) || Date.parse(capture.capturedAt) < Date.parse(claim.finishAt) ||
        Date.parse(capture.capturedAt) > Date.now())) throw Error('repair_after_camera_required');
    if (capture.verified) {
      const upload = capture.upload;
      if (!upload || upload.status !== 'VERIFIED' || !runtime.api.isCrewResourceId(upload.id) ||
          !runtime.api.isCrewResourceId(upload.fileId) || files.has(upload.fileId))
        throw Error('field_prior_draft_ineligible');
      files.add(upload.fileId);
      const session = await guarded(context, runtime, () => runtime.api.getCrewUploadSession(upload.id));
      const file = await guarded(context, runtime, () => runtime.api.getCrewFileMetadata(upload.fileId));
      if (session.id !== upload.id || session.fileId !== upload.fileId || session.status !== 'VERIFIED' ||
          file.id !== upload.fileId || file.status !== 'VERIFIED' || file.checksumSha256 !== capture.checksum ||
          file.mediaType !== capture.mediaType || file.sizeBytes !== capture.size) throw Error('field_file_not_verified');
    } else {
      if (!signedCaptureReady(capture) || capture.complete || capture.retiredPartCommands?.length ||
          !capture.completeKey || capture.completeKey === capture.createKey || keys.has(capture.createKey) ||
          keys.has(capture.completeKey) || !runtime.readSealedPhoto) throw Error('field_prior_draft_ineligible');
      keys.add(capture.createKey);
      keys.add(capture.completeKey);
      const bytes = await guarded(context, runtime, () => runtime.readSealedPhoto!(capture));
      if (bytes.length !== capture.size) throw Error('field_checksum_mismatch');
    }
  }
  // Keep incomplete samples editable. Their values, GPS and position proof
  // come from this exact stored row and still pass the normal submit validator.
  const latest = await guarded(context, runtime, () => runtime.api.getFieldInspectionTaskDetailReal(context.projectId, context.taskId));
  runtime.api.validateCrewTaskDetail(latest.data, latest.etag, context.projectId, context.taskId, context.actor);
  if (latest.etag !== fresh.etag || latest.data.assignmentId !== claim.assignmentId ||
      latest.data.firstStartOriginId !== claim.firstStartId || latest.data.latestSubmissionId ||
      latest.data.repairContext?.itemVersion !== claim.itemVersion ||
      latest.data.repairContext?.bindingId !== claim.bindingId ||
      runtime.api.fieldCapabilityBlock(latest.data, latest.etag, context.actor, 'submit'))
    throw Error('field_prior_draft_ineligible');
  return source;
}

export async function canResumeUnsentFieldDraft(context: FieldContext, scope: string): Promise<boolean> {
  try {
    await verifiedUnsentFieldSource(context, await openFieldRuntime(context), scope);
    return true;
  } catch {
    return false;
  }
}

export async function resumeUnsentFieldDraft(context: FieldContext, scope: string, runtime?: FieldRuntime): Promise<FieldDraft> {
  return exclusive(context, async () => {
    const active = runtime ?? await openFieldRuntime(context);
    const source = await verifiedUnsentFieldSource(context, active, scope);
    if (!active.recoverUnsent) throw Error('field_prior_draft_ineligible');
    const next: FieldDraft = {
      ...newFieldDraft(context),
      captures: source.captures,
      measurements: source.measurements,
      locationProof: source.locationProof,
      repairClaim: source.repairClaim,
      recoveredFrom: { scope: source.scope, recoveredAt: new Date().toISOString() },
    };
    await guarded(context, active, () => active.recoverUnsent!(source, next));
    return next;
  });
}
export type FieldUploadStage='upload_recover'|'upload_urls'|'upload_put'|'upload_complete'|'upload_verify';
async function uploadCapture(draft: FieldDraft,index: number,runtime: FieldRuntime,controller: AbortController,onSession?: (draft: FieldDraft, transferPercent?: number) => void,onStage?: (stage:FieldUploadStage)=>void): Promise<FieldDraft> {
  assertFieldContext(draft,runtime);
  const c = draft.captures[index]; if (!c) throw new Error('field_capture_missing');
  const key = captureKey(draft,c.id);
  const checkCancel = () => { if (cancelGates.has(key) || controller.signal.aborted || c.cancelState) throw Error('field_upload_cancel_pending'); };
  checkCancel();
  // Admission continuation has its own authenticated, exact signed-source guard.
  // It must not borrow authority from a cached task or from the normal upload route.
  const admission = c.offlineUpload
    ? await (await import('./crewOfflineAdmission')).admissionCaptureTransport(draft,c,runtime) : null;
  const lateAfter = runtime.lateClaimAfter;
  if (lateAfter) {
    if (admission || c.purpose !== 'AFTER' || !c.postRepairCapture || draft.repairClaim || draft.command) throw Error('late_claim_evidence_invalid');
    await guarded(draft, runtime, lateAfter);
  }
  const observation = runtime.observationBefore;
  if (observation) {
    if (!observation.observationId || admission || c.purpose !== 'BEFORE' || draft.command || draft.repairClaim)
      throw Error('field_observation_evidence_invalid');
    await guarded(draft, runtime, observation.assertUploadEditable);
  }
  const response = admission || lateAfter || observation ? null : await freshTask(draft,runtime,'capture');
  const checkAssignment = admission?.checkAssignment ?? lateAfter ?? observation?.assertUploadEditable ?? (response?.data.mode === 'MEASURE_ONLY' ? async () => {
    const latest = await guarded(draft,runtime,() => runtime.api.getFieldInspectionTaskDetailReal(draft.projectId,draft.taskId));
    runtime.api.validateCrewTaskDetail(latest.data,latest.etag,draft.projectId,draft.taskId,draft.actor);
    if (latest.data.assignmentId !== response.data.assignmentId) throw Error('field_assignment_changed');
  } : undefined);
  checkCancel();
  if (response && c.purpose === 'AFTER' && response.data.purpose !== 'PostRepair') throw new Error('field_after_not_allowed');
  if(response&&draft.repairClaim)await verifyRepairClaim(draft,response.data,runtime);
  if(response&&c.purpose==='AFTER'&&['NORMAL','CONDITIONAL_FT'].includes(response.data.mode??'')&&!draft.repairClaim)throw Error('repair_finish_required');
  let verifiedBytes: Uint8Array | undefined;
  const readForTransfer = async () => {
    checkCancel();
    if (verifiedBytes) return verifiedBytes;
    const bytes = await guarded(draft,runtime,() => c.vault !== undefined
      ? readCrewPhotoBytes(draft,c,()=>sameContext(draft,runtime.current())) : runtime.bytes(c.uri));
    if (bytes.length !== c.size || (c.vault === undefined &&
        await guarded(draft,runtime,() => runtime.hash(bytes)) !== c.checksum)) throw Error('field_checksum_mismatch');
    checkCancel();
    verifiedBytes = bytes;
    return bytes;
  };
  if (!c.upload) {
    await readForTransfer();
    // The request may commit remotely even when the client sees a timeout. Persist
    // an immutable marker before sending so local deletion fails closed afterwards.
    c.localOnly = false;
    c.uploadAttempt = { key: c.createKey, stage: 'CREATE_INTENT', startedAt: new Date().toISOString() };
    await persist(draft,runtime);
    if(checkAssignment)await checkAssignment();
    try {
      c.upload = await guarded(draft,runtime,() => admission ? admission.create() : runtime.api.createCrewUploadSession(draft.projectId,observation?.observationId ?? draft.taskId,
        `${c.id}.${c.mediaType === 'image/png' ? 'png' : 'jpg'}`,c.mediaType,c.size,c.checksum,observation ? 'FIELD_OBSERVATION_BEFORE' : c.purpose,c.createKey));
    } catch (error) {
      c.uploadAttempt.stage = 'CREATE_UNKNOWN';
      await persist(draft,runtime);
      throw error;
    }
    if (!runtime.api.isCrewResourceId(c.upload.id) || !runtime.api.isCrewResourceId(c.upload.fileId)) throw new Error('field_upload_identity_invalid');
    c.uploadAttempt.stage = 'SESSION_CREATED';
    await persist(draft,runtime);
  }
  const checkVerifiedFile=async(session:crew.CrewUploadSessionDto)=>{
    const file=await guarded(draft,runtime,()=>runtime.api.getCrewFileMetadata(session.fileId));
    checkCancel();
    if(file.id!==session.fileId||file.status!=='VERIFIED'||file.checksumSha256!==c.checksum||
      file.mediaType!==c.mediaType||file.sizeBytes!==c.size)throw Error('field_file_not_verified');
  };
  const replaceSession=async(trigger?:unknown)=>{
    const next=await admission?.recover(trigger,checkCancel,()=>onStage?.('upload_recover'),readForTransfer);
    if(!next)return false;
    checkCancel();
    if(next.status==='VERIFIED')await checkVerifiedFile(next);
    const completeKey=runtime.uuid();
    if(!completeKey||completeKey===c.completeKey)throw Error('offline_evidence_restart_receipt_invalid');
    c.upload=next;c.completeKey=completeKey;c.parts=[];
    delete c.partCommands;delete c.retiredPartCommands;delete c.complete;delete c.completed;delete c.verified;
    if(next.status==='VERIFIED')c.verified=true;
    await persist(draft,runtime);checkCancel();
    return true;
  };
  let partUrlFailure:unknown;
  const continueSession=async()=>{
  const bound=c.upload;
  if(!bound || !runtime.api.isCrewResourceId(bound.id) || !runtime.api.isCrewResourceId(bound.fileId))
    throw Error('field_upload_identity_invalid');
  onSession?.(JSON.parse(JSON.stringify(draft)) as FieldDraft);
  checkCancel();
  let session = await guarded(draft,runtime,() => runtime.api.getCrewUploadSession(bound.id));
  checkCancel();
  if (session.id !== bound.id || session.fileId !== bound.fileId ||
      (bound.status === 'VERIFIED' && session.status !== 'VERIFIED'))
    throw new Error('field_upload_identity_invalid');
  // A legacy admission may have saved the terminal session separately from
  // the file proof. Preserve its frozen transport facts and recheck the bytes
  // if the current session revision differs.
  if (bound.status === 'VERIFIED' && session.version !== bound.version) {
    if (!admission) throw Error('field_upload_identity_invalid');
    await readForTransfer();
  }
  if (session.status === 'VERIFYING') {
    await readForTransfer();
    verifiedBytes = undefined;
  }
  if (!['VERIFYING','VERIFIED'].includes(session.status)) {
    if (session.status === 'FAILED') { c.upload=session; c.verified=false; await persist(draft,runtime); throw new Error('field_upload_failed'); }
    if (!Number.isSafeInteger(session.partSizeBytes) || session.partSizeBytes <= 0) throw new Error('field_part_size_invalid');
    const bytes = await readForTransfer();
    const count = Math.ceil(bytes.length/session.partSizeBytes);
    for (let part=1;part<=count;part++) if (!c.parts.some(p=>p.partNumber===part)) {
      checkCancel();
      // Persist issuance intent before POST; never persist the signed capability URL.
      c.partCommands ??= {};
      c.partCommands[part] ??= { key: runtime.uuid(), partNumbers: [part] };
      await persist(draft,runtime);
      let urls: Awaited<ReturnType<typeof crew.requestCrewUploadPartUrls>> | undefined;
      onStage?.('upload_urls');
      for(let attempt=0;attempt<2;attempt++){
        const issuance=c.partCommands[part];
        if(!issuance.key||!sameUploadPartNumbers(issuance.partNumbers,[part]))throw Error('field_part_url_missing');
        if(checkAssignment)await checkAssignment();
        try{
          urls=await guarded(draft,runtime,()=>runtime.api.requestCrewUploadPartUrls(session.id,issuance.partNumbers,issuance.key));
          break;
        }catch(error){
          const proof=expiredPartUrlReceipt(error,session.id,issuance);
          if(attempt!==0||!proof||c.complete){partUrlFailure=error;throw error;}
          const latest=await guarded(draft,runtime,()=>runtime.api.getCrewUploadSession(session.id));checkCancel();
          if(latest.id!==session.id||latest.fileId!==bound.fileId||latest.status!=='UPLOADING'||
            !Number.isFinite(Date.parse(latest.expiresAt))||Date.parse(latest.expiresAt)<=Date.parse(proof.serverTime))throw error;
          c.retiredPartCommands??=[];c.retiredPartCommands.push({...issuance,status:409,proof});
          c.partCommands[part]={key:runtime.uuid(),partNumbers:[part]};await persist(draft,runtime);
        }
      }
      if(!urls)throw Error('field_part_url_missing');
      const expiry=urls.parts.find(p=>p.partNumber===part)?.expiresAt;
      if(expiry){
        if(!Number.isFinite(Date.parse(expiry))||Date.parse(expiry)<=Date.now())throw Error('field_part_url_expired');
        c.partCommands[part].expiresAt=expiry;await persist(draft,runtime);
      }
      const url = urls.parts.find(p=>p.partNumber===part)?.url;
      if (!url) throw new Error('field_part_url_missing');
      checkCancel();
      let result: Awaited<ReturnType<typeof runtime.api.putCrewUploadPartBytes>>;
      onStage?.('upload_put');
      if(checkAssignment)await checkAssignment();
      try {
        result = await guarded(draft,runtime,() => runtime.api.putCrewUploadPartBytes(url,bytes.slice((part-1)*session.partSizeBytes,part*session.partSizeBytes),c.mediaType,controller.signal,loaded => {
          // Transport progress is presentation only: never write it into the durable ledger.
          if (!sameContext(draft,runtime.current()) || controller.signal.aborted || cancelGates.has(key)) return;
          const confirmed = c.parts.reduce((sum,p) => sum + Math.max(0,Math.min(session.partSizeBytes,c.size-(p.partNumber-1)*session.partSizeBytes)),0);
          const partBytes = Math.min(session.partSizeBytes,c.size-(part-1)*session.partSizeBytes);
          if (Number.isFinite(loaded) && c.size > 0) onSession?.(JSON.parse(JSON.stringify(draft)) as FieldDraft,Math.min(100,Math.floor(100*(confirmed+Math.max(0,Math.min(partBytes,loaded)))/c.size)));
        }));
      } catch (error) {
        // Keep the original transport error and annotate only the failed stage.
        // The signed URL, checksum, journal key and replay identity remain unchanged.
        if (typeof error === 'object' && error !== null && Object.isExtensible(error)) {
          Object.assign(error, { uploadStage: 'upload_put' as const });
        }
        throw error;
      }
      checkCancel();
      if (!result.etag) throw new Error('field_part_etag_missing');
      c.parts.push({partNumber:part,etag:result.etag}); await persist(draft,runtime);
      onSession?.(JSON.parse(JSON.stringify(draft)) as FieldDraft);
    }
    if (!c.complete) {
      session = await guarded(draft,runtime,() => runtime.api.getCrewUploadSession(session.id));
      c.complete = {version:session.version,parts:c.parts.map(p=>({...p}))}; await persist(draft,runtime);
    }
    // On timeout, replay retains this original version/body/key, never a newly assembled command.
    checkCancel();
    onStage?.('upload_complete');
    if(checkAssignment)await checkAssignment();
    await guarded(draft,runtime,() => runtime.api.completeCrewUpload(session.id,c.complete!.parts,c.checksum,c.complete!.version,c.completeKey));
    checkCancel();
    c.completed = true; await persist(draft,runtime);
    verifiedBytes = undefined;
    onSession?.(JSON.parse(JSON.stringify(draft)) as FieldDraft);
  }
  // The BE verification worker processes one upload per 30-second round.
  // Allow three rounds at the runtime's one-second cadence before leaving the
  // durable session pending. Completed bytes and command keys stay unchanged.
  const verificationPolls = 91;
  onStage?.('upload_verify');
  for (let poll=0;session.status !== 'VERIFIED' && poll<verificationPolls;poll++) {
    checkCancel();
    session = await guarded(draft,runtime,() => runtime.api.getCrewUploadSession(bound.id));
    checkCancel();
    if (session.id !== bound.id || session.fileId !== bound.fileId) throw new Error('field_upload_identity_invalid');
    // Persist VERIFIED only with the validated file facts below. A crash (or a
    // failed metadata GET) between those writes used to leave a signed draft
    // in a state its cross-session transport guard could not retry.
    if (session.status === 'VERIFIED') break;
    c.upload=session; await persist(draft,runtime);
    onSession?.(JSON.parse(JSON.stringify(draft)) as FieldDraft);
    if (session.status === 'FAILED') { c.upload=session; c.verified=false; await persist(draft,runtime); throw new Error('field_upload_failed'); }
    if (poll < verificationPolls-1) await guarded(draft,runtime,() => runtime.wait());
  }
  if (session.status !== 'VERIFIED') throw new Error('field_verification_pending');
  await checkVerifiedFile(session);
  // Recover old signed drafts that already checkpointed the VERIFIED session
  // on its own. Preserve those transport facts while confirming the file.
  if (!admission || bound.status !== 'VERIFIED') c.upload = session;
  c.verified = true; await persist(draft,runtime);
  onSession?.(JSON.parse(JSON.stringify(draft)) as FieldDraft); return draft;
  };
  const restarted=await replaceSession();
  try{
    return await continueSession();
  }catch(error){
    if(restarted||(error!==partUrlFailure&&(error as Error)?.message!=='field_upload_failed')||!await replaceSession(error))throw error;
    return continueSession();
  }
}
export async function uploadFieldCapture(draft: FieldDraft,index: number,runtime: FieldRuntime,onSession?: (draft: FieldDraft, transferPercent?: number) => void,onStage?: (stage:FieldUploadStage)=>void): Promise<FieldDraft> {
  const capture = draft.captures[index]; if (!capture) throw Error('field_capture_missing');
  const key = captureKey(draft,capture.id),controller = new AbortController();
  if (cancelGates.has(key) || capture.cancelState) throw Error('field_upload_cancel_pending');
  if (activeUploads.has(key)) throw Error('field_busy');
  let stage:FieldUploadStage|undefined;
  const done = exclusive(draft,()=>uploadCapture(draft,index,runtime,controller,onSession,value=>{stage=value;onStage?.(value);}));
  activeUploads.set(key,{controller,done});
  try { return await done; }
  catch(error){if(stage&&error&&typeof error==='object'&&Object.isExtensible(error))Object.assign(error,{uploadStage:stage});throw error;}
  finally { if (activeUploads.get(key)?.done === done) activeUploads.delete(key); }
}

/** Explicit cancel only. Preserve capture origin, local bytes and every upload command. */
export async function cancelFieldUpload(draft: FieldDraft,index: number,runtime: FieldRuntime): Promise<FieldDraft> {
  assertFieldContext(draft,runtime);
  const original = draft.captures[index];
  if (!original?.upload?.id || !runtime.api.isCrewResourceId(original.upload.id)) throw Error('field_upload_session_missing');
  const key = captureKey(draft,original.id);
  cancelGates.add(key);
  const active = activeUploads.get(key);
  active?.controller.abort();
  if (active) await active.done.catch(() => undefined);
  try { return await exclusive(draft,async()=>{
    const current = await loadFieldDraft(draft,runtime);
    const capture = current.captures.find(c=>c.id===original.id);
    if (!capture?.upload?.id || capture.upload.id!==original.upload!.id || current.command) throw Error('field_upload_identity_invalid');
    if (capture.cancelState==='CONFIRMED') return current;
    if (!capture.cancelState && !['PENDING','UPLOADING'].includes(capture.upload.status)) throw Error('field_upload_not_cancellable');
    const save=async()=>{await persist(current,runtime);};
    const readback=async()=>{
      const observed=await guarded(current,runtime,()=>runtime.api.getCrewUploadSession(capture.upload!.id));
      if(observed.id!==capture.upload!.id||observed.fileId!==capture.upload!.fileId)throw Error('field_upload_identity_invalid');
      capture.upload=observed;
      if(observed.status==='FAILED'&&observed.failureCode==='upload_cancelled'){
        capture.cancelState='CONFIRMED';capture.verified=false;
      }else{
        capture.cancelState='BLOCKED';
        if(observed.status==='VERIFIED'){
          const metadata=await guarded(current,runtime,()=>runtime.api.getCrewFileMetadata(observed.fileId));
          capture.verified=metadata.id===observed.fileId&&metadata.status==='VERIFIED'&&
            metadata.checksumSha256===capture.checksum&&metadata.sizeBytes===capture.size&&metadata.mediaType===capture.mediaType;
        }else capture.verified=false;
      }
      await save();return current;
    };
    if(capture.cancelState==='BLOCKED') return readback();
    capture.cancelState='REQUESTED';
    await save(); // Durable before the POST; a failed write must never send cancel.
    try{
      const result=await guarded(current,runtime,()=>runtime.api.cancelCrewUpload(capture.upload!.id));
      if(result.id!==capture.upload.id||result.status!=='FAILED'||result.failureCode!=='upload_cancelled')throw Error('field_cancel_receipt_invalid');
      capture.upload=result;capture.cancelState='CONFIRMED';capture.verified=false;
      await save();return current;
    }catch(error){
      const status=(error as {response?:{status?:number};status?:number}).response?.status??(error as {status?:number}).status;
      if(status===409){
        try{return await readback();}catch{capture.cancelState='BLOCKED';await save();return current;}
      }
      capture.cancelState=[401,403,404].includes(status??0)?'BLOCKED':'UNKNOWN';
      await save();return current;
    }
  }); } catch (error) {
    // If no intent was persisted, the server was not called and this process gate
    // may be released. Durable or uncertain intents remain closed across retries.
    const saved = await runtime.read().catch(() => null);
    const capture = saved?.captures.find(c => c.id === original.id);
    if (!capture?.cancelState) cancelGates.delete(key);
    throw error;
  }
}
export async function saveFieldMeasurements(context: FieldContext,measurements: crew.FieldMeasurementInput[],
  locationProof: crew.FieldPositionProofInput | null, visitObservation?: crew.FieldVisitObservation | null): Promise<FieldDraft> {
  return exclusive(context,async()=>{
    const mark=typeof __DEV__!=='undefined'&&__DEV__ ? draftTimings('measurement') : undefined;
    const runtime = await openFieldRuntime(context), draft = await loadFieldDraft(context,runtime);
    if (draft.command) throw new Error('field_command_pending');
    draft.measurements=JSON.parse(JSON.stringify(measurements));draft.locationProof=locationProof;
    if(visitObservation!==undefined)draft.visitObservation=visitObservation?JSON.parse(JSON.stringify(visitObservation)):null;
    // An unfinished observation may be saved locally; submission validates all required fields.
    validateVisitDraft(draft);
    mark?.('read_draft');
    await persist(draft,runtime);
    mark?.('save_draft',true);
    return draft;
  });
}

/** Remove only an unsubmitted local capture. Upload sessions and pending commands are immutable. */
export async function removeLocalFieldCapture(context: FieldContext, captureId: string): Promise<FieldDraft> {
  return exclusive(context, async () => {
    const runtime = await openFieldRuntime(context);
    const draft = await loadFieldDraft(context, runtime);
    if (draft.command) throw new Error('field_command_pending');
    const capture = draft.captures.find(item => item.id === captureId);
    if (!capture) return draft;
    if (capture.localOnly !== true || capture.uploadAttempt || capture.upload || capture.completed || capture.verified || capture.partCommands || capture.parts.length) throw new Error('field_capture_locked');
    draft.captures = draft.captures.filter(item => item.id !== captureId);
    await persist(draft, runtime);
    return draft;
  });
}
export async function acknowledgeFieldResult(context: FieldContext): Promise<FieldDraft> {
  return exclusive(context,async()=>{
    const runtime=await openFieldRuntime(context);
    let draft:FieldDraft;try{draft=await loadFieldDraft(context,runtime);}catch{draft=(await readFieldRecovery(context)).draft;}
    if (!draft.command || !['confirmed','rejected'].includes(draft.command.phase)) throw new Error('field_unknown_outcome');
    if(draft.repairClaim)throw Error('repair_claim_retained_for_intake');
    const fresh=await guarded(context,runtime,()=>runtime.api.getFieldInspectionTaskDetailReal(context.projectId,context.taskId));
    runtime.api.validateCrewTaskDetail(fresh.data,fresh.etag,context.projectId,context.taskId,context.actor);
    if(fresh.data.assignmentId!==draft.command.assignmentId||fresh.data.firstStartOriginId!==draft.command.body.startOriginId)throw Error('field_assignment_changed');
    // Archive the exact terminal command before explicitly preparing another revision.
    const db=openDatabase();await initDatabase(db);
    await guarded(context,runtime,()=>saveDraft(db,`t05b-receipt:${draft.command!.key}`,'T05B_FIELD_RECEIPT',{...draft}));
    // A definitive rejection can be corrected without orphaning its images or measurements.
    // A confirmed revision starts empty; retained server evidence is loaded by API-096.
    const next=draft.command.phase==='rejected'&&sameContext(draft,context)?{...draft,command:undefined,result:undefined}:newFieldDraft(context);
    await persist(next,runtime);return next;
  });
}
export function measurementTemplate(type: number, sampleId: string, policyUnit?: string): crew.FieldMeasurementInput | null {
  const names = ['','DepressionDepth','SlabFaultingHeight','ShoulderErosionExtent','Area','DepressionLength','DepressionWidth'];
  if (!names[type]) return null;
  const isArea = type === 4;
  // FIELD intake accepts m² for area and mm/cm/m for length. Eligibility compares units exactly.
  const unit = isArea ? 'm²' : policyUnit && ['mm', 'cm', 'm'].includes(policyUnit) ? policyUnit : type >= 5 ? 'm' : 'cm';
  return {sampleId,type:names[type],value:null,state:'UNKNOWN',unknownReason:'Chưa đo tại hiện trường',
    dimension:isArea?'AREA':'LENGTH',unit,instrument:'',method:'',locationReason:'Chưa có tọa độ quan sát'};
}
export function validateFieldMeasurements(draft: FieldDraft): void {
  if(draft.visitObservation){validateVisitDraft(draft);validateFieldVisitObservation(draft.visitObservation);return;}
  if (!draft.measurements.length || draft.measurements.some(m=>!m.instrument.trim() || !m.method.trim() ||
    (m.value === null ? m.state!=='UNKNOWN' || !m.unknownReason?.trim() : m.state!=='KNOWN' || !Number.isFinite(m.value) || m.value < 0) ||
    ((m.latitude == null || m.longitude == null) ? !m.locationReason?.trim() :
      !Number.isFinite(m.latitude) || !Number.isFinite(m.longitude) || Math.abs(m.latitude)>90 || Math.abs(m.longitude)>180))) throw new Error('field_measurements_required');
  // BE limits (after trim) and decimal(19,6); refuse instead of truncating/rounding.
  const badNumber = (v: number) => {
    if (!Number.isFinite(v) || v < 0) return true;
    const raw = String(v);
    if (!/^\d+(?:\.\d+)?$/.test(raw)) return true;
    const [ip, fp = ''] = raw.split('.');
    return ip.replace(/^0+/, '').length > 13 || fp.replace(/0+$/, '').length > 6;
  };
  if (draft.measurements.some(m => m.instrument.trim().length > 150 || m.method.trim().length > 500 ||
    (m.unknownReason ?? '').trim().length > 1000 || (m.locationReason ?? '').trim().length > 1000 ||
    (m.value !== null && badNumber(m.value)))) throw new Error('field_measurement_limit_exceeded');
}
export function fieldVisitObservationAllowed(task:{mode?:unknown;purpose?:unknown}):boolean {
  return task.mode==='MEASURE_ONLY'&&['Verification','PreMeasurement'].includes(String(task.purpose??''));
}
/** Validate persisted shape independently of completion, so unfinished notes survive restart. */
function validateVisitDraft(draft:FieldDraft):void {
  const v=draft.visitObservation;
  if(draft.command&&!sameFieldVisitObservation(v,draft.command.body?.visitObservation))throw Error('field_visit_observation_invalid');
  if(v==null)return;
  if(typeof v!=='object'||Array.isArray(v)||!['DEFECT_NOT_OBSERVED','SITE_INACCESSIBLE'].includes(v.outcome)||
    typeof v.occurredAt!=='string'||typeof v.detail!=='string'||v.detail.length>1000||
    (v.inspectedArea!=null&&(typeof v.inspectedArea!=='string'||v.inspectedArea.length>500))||
    (v.outcome==='SITE_INACCESSIBLE'&&v.inspectedArea!=null)||draft.measurements.length||draft.repairClaim||draft.supplement)
    throw Error('field_visit_observation_invalid');
}
export function validateFieldVisitObservation(v:crew.FieldVisitObservation):void {
  if(!v||typeof v.detail!=='string'||(v.inspectedArea!=null&&typeof v.inspectedArea!=='string'))throw Error('field_visit_observation_invalid');
  const m=typeof v.occurredAt==='string'?/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,7})?(Z|[+-]\d{2}:\d{2})$/.exec(v.occurredAt):null;
  const offset=m?.[2]==='Z'?[0,0]:m?.[2].slice(1).split(':').map(Number);
  if(!m||!offset||offset[0]>14||offset[1]>59||(offset[0]===14&&offset[1]!==0)||!Number.isFinite(Date.parse(v.occurredAt))||!Number.isFinite(Date.parse(m[1]+'Z'))||
    !new Date(m[1]+'Z').toISOString().startsWith(m[1])||m[1].startsWith('0000-')||
    Date.parse(v.occurredAt)===Date.parse('0001-01-01T00:00:00Z')||!v.detail.trim()||v.detail.length>1000||
    !['DEFECT_NOT_OBSERVED','SITE_INACCESSIBLE'].includes(v.outcome)||
    (v.outcome==='DEFECT_NOT_OBSERVED'&&(!v.inspectedArea?.trim()||v.inspectedArea.length>500))||
    (v.outcome==='SITE_INACCESSIBLE'&&v.inspectedArea!=null))throw Error('field_visit_observation_invalid');
}
/** A new user intent only. Never replays an existing submission or skips VERIFIED readback. */
export async function uploadAndSubmitFieldDraft(draft: FieldDraft,runtime: FieldRuntime,onProgress?: (draft: FieldDraft,captureId: string,transferPercent?: number) => void,onStage?: (stage:FieldUploadStage)=>void,onBeforeSubmit?:()=>void): Promise<FieldDraft> {
  assertFieldContext(draft,runtime);
  if(draft.command)throw Error('field_command_pending');
  validateFieldMeasurements(draft);
  if(draft.visitObservation){const fresh=await freshTask(draft,runtime,'submit');if(!fieldVisitObservationAllowed(fresh.data))throw Error('field_visit_observation_not_allowed');}
  // Sequential uploads preserve the durable per-draft journal and cancellation lock.
  for(let index=0;index<draft.captures.length;index++) {
    assertFieldContext(draft,runtime);
    const capture=draft.captures[index];
    if(capture.verified)continue;
    onProgress?.(JSON.parse(JSON.stringify(draft)) as FieldDraft,capture.id);
    draft=await uploadFieldCapture(draft,index,runtime,(updated,percent)=>onProgress?.(updated,capture.id,percent),onStage);
  }
  assertFieldContext(draft,runtime);
  onBeforeSubmit?.();
  return submitFieldDraft(draft,runtime);
}
export async function submitFieldDraft(draft: FieldDraft,runtime: FieldRuntime,replay=false): Promise<FieldDraft> {
  return exclusive(draft,async()=>{
    assertFieldContext(draft,runtime);
    let cmd = draft.command;
    if (cmd?.phase === 'confirmed') return draft;
    if (cmd?.phase === 'rejected') throw new Error('field_command_rejected');
    if (!cmd) {
      const fresh = await freshTask(draft,runtime,'submit');
      if(draft.visitObservation&&!fieldVisitObservationAllowed(fresh.data))throw Error('field_visit_observation_not_allowed');
      if(draft.repairClaim) {
        const source=await verifyRepairClaim(draft,fresh.data,runtime);
        if(fresh.data.latestSubmissionId&&!draft.supplement)throw Error('repair_claim_root_required');
        const after=draft.captures.filter(c=>c.purpose==='AFTER');
        if((!draft.supplement&&!after.length)||after.some(c=>!c.postRepairCapture||!c.capturedAt||!Number.isFinite(Date.parse(c.capturedAt))||
          Date.parse(c.capturedAt)<Date.parse(source.finishAt)||Date.parse(c.capturedAt)>Date.now()))throw Error('repair_after_camera_required');
      }
      validateFieldMeasurements(draft);
      if (draft.captures.some(c=>!c.verified || !c.upload?.fileId)) throw new Error('field_verified_evidence_required');
      for (const capture of draft.captures) {
        if(draft.repairClaim) {
          if(!capture.upload?.id)throw Error('field_verified_evidence_required');
          const session=await guarded(draft,runtime,()=>runtime.api.getCrewUploadSession(capture.upload!.id));
          if(session.id!==capture.upload.id||session.fileId!==capture.upload.fileId||session.status!=='VERIFIED')throw Error('field_file_not_verified');
        }
        const file = await guarded(draft,runtime,()=>runtime.api.getCrewFileMetadata(capture.upload!.fileId));
        if (file.status !== 'VERIFIED' || file.id !== capture.upload!.fileId || file.checksumSha256 !== capture.checksum || file.mediaType !== capture.mediaType || file.sizeBytes !== capture.size) throw new Error('field_file_not_verified');
      }
      let retained: crew.FieldEvidenceDeclaration[] = [];
      if (fresh.data.latestSubmissionId) {
        const previous=await guarded(draft,runtime,()=>runtime.api.getFieldSubmissionDetailReal(draft.projectId,draft.taskId,fresh.data.latestSubmissionId!));
        if (previous.data.id !== fresh.data.latestSubmissionId || previous.data.taskId !== draft.taskId) throw new Error('field_lineage_invalid');
        // A revision carries actual files. Unlinked declarations remain in the
        // immutable parent; carrying them forward would prevent replacing missing evidence.
        retained=(previous.data.evidence??[]).filter(e=>e.fileId!=null);
        for (const e of retained) {
          if (!e.fileId) throw new Error('field_verified_evidence_required');
          const file=await guarded(draft,runtime,()=>runtime.api.getFieldEvidenceReal(draft.projectId,draft.taskId,e.fileId!));
          if (file.state!=='VERIFIED' || file.fileId!==e.fileId || file.checksum!==e.checksumSha256 || file.mediaType!==e.mediaType) throw new Error('field_file_not_verified');
        }
      }
      if (!draft.visitObservation && !retained.length && !draft.captures.length) throw new Error('field_verified_evidence_required');
      const body: crew.FieldSubmissionInput = {
        originId:runtime.uuid(),startOriginId:fresh.data.firstStartOriginId!,parentSubmissionId:fresh.data.latestSubmissionId??null,
        measurements:JSON.parse(JSON.stringify(draft.measurements)),locationProof:draft.locationProof,
        evidence:[...retained,...draft.captures.map(c=>({captureOriginId:c.id,fileId:c.upload!.fileId,purpose:c.purpose,checksumSha256:c.checksum,
          mediaType:c.mediaType,capturedAt:c.capturedAt,attemptChecklist:draft.repairClaim&&c.purpose==='AFTER'&&c.postRepairCapture?'POST_REPAIR_CAPTURE':null,
          ...crewEvidenceGpsFields(c.coordinates)}))],
        captureType:draft.repairClaim?'REPAIR_CLAIM':'MEASUREMENT',repaired:draft.repairClaim?true:null,unrepairedReason:null,
        ...(draft.visitObservation?{visitObservation:JSON.parse(JSON.stringify(draft.visitObservation))}:{}),
      };
      cmd = {key:runtime.uuid(),body:JSON.parse(JSON.stringify(body)),ifMatch:fresh.etag,assignmentId:fresh.data.assignmentId!,phase:'pending'};
      draft.command = cmd; await persist(draft,runtime);
    } else if (cmd.phase === 'pending' && !replay) throw new Error('field_unknown_outcome_use_reconcile');
    if (cmd.phase === 'pending') {
      // Revalidate current assignment, but never replace the saved payload/If-Match on replay.
      const fresh = await guarded(draft,runtime,()=>runtime.api.getFieldInspectionTaskDetailReal(draft.projectId,draft.taskId));
      runtime.api.validateCrewTaskDetail(fresh.data,fresh.etag,draft.projectId,draft.taskId,draft.actor);
      if (fresh.data.assignmentId !== cmd.assignmentId) throw new Error('field_assignment_changed');
      if(cmd.body.visitObservation&&(!fieldVisitObservationAllowed(fresh.data)||cmd.body.captureType!=='MEASUREMENT'||
        (cmd.body.measurements??[]).length||cmd.body.repaired!=null||cmd.body.unrepairedReason!=null))throw Error('field_visit_observation_not_allowed');
      if(cmd.body.visitObservation)validateFieldVisitObservation(cmd.body.visitObservation);
      if(cmd.body.captureType==='REPAIR_CLAIM')await verifyRepairClaim(draft,fresh.data,runtime);
      try {
        const result = await guarded(draft,runtime,()=>runtime.api.submitFieldTaskReal(draft.projectId,draft.taskId,cmd!.body,cmd!.ifMatch,cmd!.key));
        if (!runtime.api.isCrewResourceId(result.data.id) || result.data.taskId !== draft.taskId) throw new Error('field_submission_identity_invalid');
        cmd.responseId = result.data.id; cmd.phase = 'acknowledged'; await persist(draft,runtime);
      } catch (error) {
        // A first request with a definitive rejection may be edited only after explicit acknowledgement.
        const status = (error as {response?:{status?:number}})?.response?.status;
        if (!replay && status && [400,403,404,422,428].includes(status)) {
          cmd.phase='rejected';cmd.rejectionStatus=status;await persist(draft,runtime);
        }
        throw error;
      }
    }
    const read = await guarded(draft,runtime,()=>runtime.api.getFieldSubmissionDetailReal(draft.projectId,draft.taskId,cmd!.responseId!));
    if (read.data.id !== cmd.responseId || read.data.taskId !== draft.taskId || !read.data.contentHash ||
        (read.data.parentId??null) !== (cmd.body.parentSubmissionId??null)) throw new Error('field_readback_mismatch');
    if(cmd.body.captureType==='REPAIR_CLAIM') {
      if(draft.supplement)validateRepairSupplementReadback(read.data,cmd.body,draft.supplement);
      else validateRepairClaimReadback(read.data,cmd.body);
    }
    validateFieldVisitReadback(read.data,cmd.body);
    for (const evidence of cmd.body.evidence??[]) if (!(read.data.evidence??[]).some(e=>e.captureOriginId===evidence.captureOriginId && e.fileId===evidence.fileId && e.checksumSha256===evidence.checksumSha256 && e.purpose===evidence.purpose &&
      sameCrewEvidenceCoordinates(evidence.coordinates,e.coordinates))) throw new Error('field_readback_mismatch');
    for (const measurement of cmd.body.measurements??[]) if (!(read.data.measurements??[]).some(m=>Object.entries(measurement).every(([key,value])=>(m[key as keyof crew.FieldMeasurementInput]??null)===(value??null)))) throw new Error('field_readback_mismatch');
    for (const c of draft.captures) {
      const e = await guarded(draft,runtime,()=>runtime.api.getFieldEvidenceReal(draft.projectId,draft.taskId,c.upload!.fileId));
      if (e.fileId !== c.upload!.fileId || e.state !== 'VERIFIED' || e.checksum !== c.checksum || e.mediaType !== c.mediaType || e.sizeBytes !== c.size) throw new Error('field_evidence_readback_mismatch');
    }
    const latest = await guarded(draft,runtime,()=>runtime.api.getFieldInspectionTaskDetailReal(draft.projectId,draft.taskId));
    runtime.api.validateCrewTaskDetail(latest.data,latest.etag,draft.projectId,draft.taskId,draft.actor);
    if(latest.data.assignmentId!==cmd.assignmentId)throw Error('field_assignment_changed');
    if(cmd.body.visitObservation&&(!fieldVisitObservationAllowed(latest.data)||latest.data.latestSubmissionId!==read.data.id||latest.data.status!=='Submitted'))throw Error('field_readback_mismatch');
    if(cmd.body.captureType==='REPAIR_CLAIM'&&(latest.data.latestSubmissionId!==read.data.id||latest.data.status!=='Submitted'))throw Error('field_readback_mismatch');
    if(cmd.body.captureType==='REPAIR_CLAIM')await verifyRepairClaim(draft,latest.data,runtime);
    cmd.phase='confirmed';draft.result=read.data;await persist(draft,runtime);return draft;
  });
}
export function validateRepairSupplementReadback(read:crew.FieldSubmissionViewFact,body:crew.FieldSubmissionInput,s:NonNullable<FieldDraft['supplement']>):void {
  if(!crew.isCrewResourceId(read.id)||read.rootId!==s.rootId||read.parentId!==s.parentId||read.revision!==s.revision+1||
    body.parentSubmissionId!==s.parentId)throw Error('field_lineage_invalid');
  // Reuse strict content/evidence comparison without relaxing the root-only intake validator.
  validateRepairClaimReadback({...read,rootId:read.id,parentId:null,revision:1},{...body,parentSubmissionId:null});
}
/** Only real API-096 root claim is eligible for formal API-157 intake. */
export function validateRepairClaimReadback(read: crew.FieldSubmissionViewFact,body: crew.FieldSubmissionInput): void {
  if(!crew.isCrewResourceId(read.id)||read.rootId!==read.id||read.parentId!==null||read.revision!==1||
    body.captureType!=='REPAIR_CLAIM'||body.repaired!==true||body.unrepairedReason!=null||body.parentSubmissionId!=null||
    read.captureType!=='REPAIR_CLAIM'||read.repaired!==true||read.unrepairedReason!=null||
    typeof read.contentHash!=='string'||!/^[a-f0-9]{64}$/i.test(read.contentHash)||
    !Number.isFinite(Date.parse(read.serverReceivedAt))||!Array.isArray(read.missingReasons)||
    !['READY','INCOMPLETE'].includes(String(read.readiness)))throw Error('repair_claim_readback_invalid');
  const norm=(v:unknown)=>JSON.stringify(v??null);
  if((read.evidence??[]).length!==(body.evidence??[]).length||
    (body.evidence??[]).some(e=>!(read.evidence??[]).some(actual=>
      ['captureOriginId','fileId','purpose','checksumSha256','mediaType','attemptChecklist'].every(k=>
        norm(actual[k as keyof typeof e])===norm(e[k as keyof typeof e]))&&
      (actual.capturedAt==null?e.capturedAt==null:!!e.capturedAt&&Date.parse(actual.capturedAt)===Date.parse(e.capturedAt))&&
      sameCrewEvidenceCoordinates(e.coordinates,actual.coordinates)))||
    (read.measurements??[]).length!==(body.measurements??[]).length||
    (body.measurements??[]).some(m=>!(read.measurements??[]).some(actual=>Object.entries(m).every(([k,v])=>norm(actual[k as keyof typeof m])===norm(v)))))throw Error('repair_claim_readback_invalid');
}

export function fieldErrorMessage(error: unknown): string {
  const response = (error as {response?:{status?:number;data?:{code?:unknown}}})?.response;
  const status = response?.status;
  const code = (error as {code?:unknown})?.code;
  const uploadStage = (error as {uploadStage?:unknown})?.uploadStage;
  const message=(error as Error)?.message;
  if (status === 409 && response?.data?.code === 'field_point_work_pending')
    return 'Còn điểm hiện trường cần xử lý trước khi nộp nhiệm vụ. Ảnh, số đo và lệnh gửi vẫn được giữ trên máy.';
  if (status === 409 && response?.data?.code === 'field_submission_snapshot_inconsistent')
    return 'Dữ liệu hồ sơ trên máy chủ cần đối soát. Báo quản trị viên kiểm tra và giữ nguyên hồ sơ, ảnh và lệnh đã lưu.';
  if (status === 403 && response?.data?.code === 'field_assignment_reassigned' ||
      message === 'field_assignment_reassigned' || message === 'field_assignment_changed') {
    return 'Công việc đã được luân chuyển. Nháp và dữ liệu chưa đồng bộ vẫn được lưu trên thiết bị.';
  }
  if (uploadStage === 'upload_put' && status === 403) return 'Dịch vụ lưu ảnh từ chối đường tải. Cần kiểm tra chữ ký, thời hạn và cấu hình endpoint; ảnh và phiên tải cũ được giữ.';
  if (status === 401) return 'Phiên đăng nhập hết hiệu lực. Lệnh cũ được giữ để đối soát.';
  if (status === 403) return 'Không còn quyền trên nhiệm vụ hoặc bằng chứng này.';
  if (status === 409 && response?.data?.code === 'upload_session_not_uploadable')
    return 'Phiên tải ảnh không còn cho phép tải. Ảnh và hồ sơ chờ được giữ để đối soát.';
  if (status === 409 || status === 412) return 'Dữ liệu hoặc phiên bản đã thay đổi. Tải lại và đối soát lệnh cũ.';
  if (uploadStage === 'upload_urls') return 'Chưa cấp lại được đường tải ảnh. Phiên tải và ảnh cũ được giữ; cần kiểm tra thời hạn và đối soát trước khi thử lại.';
  if (uploadStage === 'upload_complete') return 'Chưa xác nhận hoàn tất tải ảnh. Các phần đã tải và lệnh hoàn tất được giữ để đối soát.';
  if (uploadStage === 'upload_put' && (code === 'ERR_NETWORK' || code === 'ECONNABORTED')) {
    return 'Không kết nối được dịch vụ lưu ảnh. Ảnh chưa xác minh; nháp vẫn được giữ. Kiểm tra mạng rồi đối soát trước khi thử lại.';
  }
  if (message === 'field_upload_failed') return 'Máy chủ không xác minh được ảnh. Ảnh và phiên tải cũ được giữ; cần kiểm tra trước khi tạo lần tải khác.';
  const repairMessages: Record<string,string>={
    normal_offline_source_changed:'Nguồn nhiệm vụ hoặc hồ sơ đã thay đổi. Các bước đã lưu được giữ nguyên; cần đối soát trước khi tiếp tục.',
    normal_offline_not_available:'Nhiệm vụ chưa đủ điều kiện làm việc ngoại tuyến liên tục. Kiểm tra bản đã tải và phê duyệt phương án.',
    normal_offline_step_invalid:'Bước này đã được lưu hoặc chưa đến lượt thực hiện. Mở lại tiến trình trên thiết bị.',
    normal_offline_after_required:'Cần lưu kết thúc thi công và ảnh sau sửa hợp lệ trước khi ký hồ sơ.',
    normal_offline_assessment_frozen:'Đánh giá đã được lưu. Giữ nguyên số đo và ảnh trước sửa; tiếp tục thi công từ Nhiệm vụ offline.',
    repair_finish_required:'Cần biên nhận kết thúc thi công đã đối soát đúng nhiệm vụ, liên kết phân công và phiên bản.',
    repair_claim_root_required:'Nhiệm vụ đã có lượt hồ sơ hiện trường trước đó; chưa thể dùng lượt đo kiểm hoặc bổ sung làm hồ sơ sửa chữa gốc. Cần đối soát với điều phối.',
    repair_claim_source_changed:'Nguồn thi công hoặc phiên bản đã thay đổi. Giữ nháp và đối soát trước khi gửi.',
    repair_after_camera_required:'Cần ảnh sau sửa chụp trực tiếp sau thời điểm kết thúc được máy chủ xác nhận và xác nhận hiện trạng sau sửa.',
    repair_claim_retained_for_intake:'Hồ sơ sửa chữa được giữ cho bước tiếp nhận; không tạo nháp thay thế.',
    repair_claim_readback_invalid:'Dữ liệu đọc lại chưa khớp hồ sơ sửa chữa gốc. Chưa xác nhận gửi thành công.',
  };
  if(repairMessages[message])return repairMessages[message];
  if(message==='field_visit_observation_invalid')return 'Bổ sung thời điểm, mô tả thực tế (tối đa 1000 ký tự) và phạm vi đã kiểm tra nếu không thấy lỗi (tối đa 500 ký tự). Chuyến kiểm tra không kèm số đo hoặc hồ sơ sửa chữa.';
  if(message==='field_visit_observation_not_allowed')return 'Nhiệm vụ này không cho phép gửi kết quả chuyến kiểm tra chưa đo. Tải lại trạng thái nhiệm vụ.';
  const messages: Record<string,string>={field_previous_session_requires_reconciliation:'Có nháp thuộc phiên đăng nhập cũ. Đã khóa gửi lại để tránh ghi trùng; cần đối soát hồ sơ cũ.',field_session_changed:'Phiên đội sửa chữa đã thay đổi. Đã dừng thao tác.',field_verified_evidence_required:'Cần ảnh đã được máy chủ xác minh trước khi gửi.',field_measurements_required:'Nhập số đo hoặc lý do chưa đo, dụng cụ, phương pháp và lý do thiếu GPS.',field_measurement_limit_exceeded:'Số đo hoặc nội dung vượt giới hạn: dụng cụ tối đa 150, phương pháp tối đa 500, lý do tối đa 1000 ký tự; số đo không âm, tối đa 6 chữ số thập phân. Hồ sơ chưa được ký hoặc gửi.',field_verification_pending:'Máy chủ đang xác minh ảnh. Tải lại trạng thái; chưa được gửi hồ sơ.',field_command_rejected:'Lệnh đã bị từ chối. Xem lỗi, tải lại rồi xác nhận tạo nháp mới.',field_unknown_outcome_use_reconcile:'Kết quả lệnh cũ chưa xác định. Dùng đối soát hoặc gửi lại đúng lệnh đã lưu.',field_upload_cancel_pending:'Đang hủy hoặc đối soát phiên tải ảnh. Ảnh cục bộ vẫn được giữ.',field_upload_not_cancellable:'Phiên ảnh không còn ở trạng thái cho phép hủy. Đọc lại trạng thái máy chủ.',field_upload_session_missing:'Ảnh chưa có phiên tải để hủy.',field_cancel_receipt_invalid:'Biên nhận hủy không khớp phiên ảnh. Cần đối soát trước khi thao tác tiếp.'};
  if (messages[message]) return messages[message];
  if (message && /[À-ỹ]/.test(message)) return message;
  const captureStage=(error as {fieldCaptureStage?:string})?.fieldCaptureStage;
  const captureErrors:Record<string,string>={read_photo:'Không đọc được ảnh đã chọn.',write_photo:'Không ghi được ảnh vào bộ nhớ ứng dụng.',hash_photo:'Không kiểm tra được dữ liệu ảnh đã lưu.',move_photo:'Không hoàn tất được tệp ảnh trên thiết bị.',seal_photo:'Không bảo vệ được ảnh trong bộ nhớ ứng dụng.',save_draft:'Không thêm được ảnh vào hồ sơ nháp.'};
  if(captureStage&&captureErrors[captureStage])return captureErrors[captureStage]+' Ảnh và nháp cũ vẫn được giữ.';
  return 'Chưa xác nhận được thao tác. Nháp và lệnh đã lưu được giữ nguyên; tải lại hoặc đối soát trước khi gửi mới.';
}
