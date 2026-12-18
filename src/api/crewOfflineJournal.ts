import type { SQLiteDatabase } from 'expo-sqlite';
import { openDatabase, initDatabase } from '../offline/database';
import { currentQueueIdentity, sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import type { FieldCommandRecord } from './crewApi';
import type { M05CrewTaskBundleResponse } from './crewTaskR4Api';
import { saveDraft } from '../offline/database';
import type { FieldCapture, FieldContext, FieldDraft } from './crewFieldDraft';
import { confirmedOnlineFastTrackStart, readRepairJournalRows } from './crewRepairDraft';
import { parseOfflineAttachedPreservingDecimals, signedRepairSnapshotMatches, serializeOfflineOperation, type OfflineRecord } from './crewOfflineProtocol';
import { assertNormalOfflineTransition, offlineRepairDossierTaskId, normalOfflineFinish } from './crewNormalOfflineState';
import { p1BatchParts } from './crewFastTrackP1Contract';

export function sameOfflineOperations(actual:OfflineRecord[],expected:OfflineRecord[]) {
  return Array.isArray(actual)&&actual.length===expected.length&&expected.every(op=>actual.some(v=>v.originId===op.originId&&serializeOfflineOperation(v)===serializeOfflineOperation(op)));
}


export function assertNormalOfflineBatch(record: OfflineJournalRecord, draft: FieldDraft, identity: QueueIdentity) {
  const progress = draft.offlineRepair;
  if (!progress || offlineRepairDossierTaskId(record) !== draft.taskId ||
      !!progress.fastTrack !== (record.proof.fastTrackDossier === true) ||
      !!progress.fastTrackP1 !== (record.proof.fastTrackP1 === true) ||
      record.projectId !== draft.projectId || record.identity.scope !== draft.scope ||
      !sameOfflinePartition(record.identity, identity) ||
      draft.actor !== identity.actor || draft.environment !== identity.environment ||
      progress.registrationId !== record.proof.registrationId || progress.deviceId !== record.proof.deviceId ||
      draft.supplement || draft.visitObservation) throw Error('normal_offline_source_changed');
  const attached = parseOfflineAttachedPreservingDecimals(record.body);
  const operations = attached.operations as OfflineRecord[];
  const expected = progress.fastTrackP1 ? [...(draft.offlineStart?.operations ?? []), ...progress.operations] : progress.operations;
  const signedProgress = progress.fastTrackP1 ? operations.slice(0,-1) : operations;
  if (attached.batchId !== record.proof.sourceBatchId || attached.sourceDeviceRegistrationId !== progress.registrationId ||
      !sameOfflineOperations(signedProgress, expected) || !normalOfflineFinish(draft))
    throw Error('normal_offline_source_changed');
  if (progress.fastTrackP1) {
    const parts = p1BatchParts(operations);
    const after = draft.captures.filter(c => c.purpose === 'AFTER');
    const declared = parts?.submission.evidence as OfflineRecord[] | undefined;
    if (!parts || !declared || declared.length !== after.length || declared.some(e => !after.some(c =>
      c.id === e.captureOriginId && c.checksum === e.checksumSha256 && c.size === e.sizeBytes &&
      Date.parse(c.capturedAt??'') === Date.parse(String(e.capturedAt)) && c.mediaType === e.mediaType && c.postRepairCapture)))
      throw Error('normal_offline_source_changed');
  }
  return progress;
}

function containsSubmission(record:OfflineJournalRecord,projectId:string,taskId:string):boolean {
  return record.projectId===projectId&&record.proof.kind==='signed-field-batch'&&
    (JSON.parse(record.body).operations??[]).some((o:{kind?:string;taskId?:string})=>o.kind==='FIELD_SUBMISSION'&&o.taskId===taskId);
}

export async function assertUnsentFieldRecoveryAvailable(db: SQLiteDatabase, current: FieldContext, source: FieldDraft) {
  const owner = currentQueueIdentity();
  const guard = () => {
    if (!owner || owner.role !== 'REPAIR_CREW' || owner.actor !== current.actor || owner.scope !== current.scope ||
        owner.environment !== current.environment || source.actor !== current.actor || source.environment !== current.environment ||
        source.projectId !== current.projectId || source.taskId !== current.taskId || source.scope === current.scope ||
        !sameQueueIdentity(owner)) throw Error('offline_session_changed');
    return owner;
  };
  const rows = await (await openOfflineJournal(guard(), db)).list();
  guard();
  const localCaptures = new Set(source.captures.filter(c => !c.verified).map(c => c.id));
  for (const row of rows) {
    if (row.projectId !== source.projectId || row.proof.kind !== 'signed-field-batch') continue;
    if (containsSubmission(row, source.projectId, source.taskId)) throw Error('field_submission_pending');
    for (const op of JSON.parse(row.body).operations ?? []) {
      if (op.taskId === source.taskId && op.repair?.assessment?.evidence?.some(
        (e: { captureOriginId: string }) => localCaptures.has(e.captureOriginId),
      )) throw Error('field_signed_capture_locked');
    }
  }
}

/** Append an editing generation without mutating the historical row. The
 * source revision and absence of a newer draft are checked in the same
 * transaction that excludes competing signed submissions. */
export async function appendRecoveredFieldDraft(db: SQLiteDatabase, resourceKey: string, destination: string,
  expectedPayload: string, source: FieldDraft, next: FieldDraft) {
  await db.withExclusiveTransactionAsync(async tx => {
    const latest = await tx.getFirstAsync<{ payload: string }>(
      'SELECT payload FROM local_draft WHERE kind=? AND (id=? OR substr(id, 1, ?)=?) ORDER BY rowid DESC LIMIT 1',
      'T05B_FIELD', resourceKey, resourceKey.length + 1, resourceKey + ':');
    if (latest?.payload !== expectedPayload) throw Error('offline_journal_cas_failed');
    await assertUnsentFieldRecoveryAvailable(tx, next, source);
    const existing = await tx.getFirstAsync<{ id: string }>('SELECT id FROM local_draft WHERE id=?', destination);
    if (existing) throw Error('field_current_draft_exists');
    const owner = currentQueueIdentity();
    if (!owner || owner.actor !== next.actor || owner.environment !== next.environment || owner.scope !== next.scope)
      throw Error('offline_session_changed');
    await saveDraft(tx, destination, 'T05B_FIELD', { ...next });
    if (!sameQueueIdentity(owner)) throw Error('offline_session_changed');
  });
}

/** A signed local capture remains available until its immutable source is retained.
 * Transport progress may change; deletion, cancellation and replacement may not. */
export async function assertSignedFieldMediaPreserved(db:SQLiteDatabase,draft:FieldDraft) {
  const owner=currentQueueIdentity();
  if(!owner||owner.role!=='REPAIR_CREW'||owner.actor!==draft.actor||owner.environment!==draft.environment)throw Error('offline_session_changed');
  const rows=await (await openOfflineJournal(owner,db)).list();
  let recoveryConfirmed=owner.scope===draft.scope;
  for(const row of rows){
    if(row.projectId!==draft.projectId||row.proof.kind!=='signed-field-batch')continue;
    if(!recoveryConfirmed&&sameOfflinePartition(row.identity,owner)&&row.identity.scope===draft.scope){
      const regId=String(row.proof.registrationId??'');
      const hasTask=(JSON.parse(row.body).operations??[]).some((o:{taskId?:string})=>o.taskId===draft.taskId);
      if(hasTask&&regId&&!rows.some(r=>r.projectId===row.projectId&&r.proof.kind==='revocation'&&r.proof.registrationId===regId)&&
        rows.some(r=>r.projectId===row.projectId&&r.phase==='RECONCILED'&&r.proof.kind==='session-confirm'&&sameQueueIdentity(r.identity,owner)&&r.proof.registrationId===regId))
        recoveryConfirmed=true;
    }
    if(row.identity.scope!==draft.scope)continue;
    for(const op of JSON.parse(row.body).operations??[]){
      if(op.taskId!==draft.taskId)continue;
      const evidence=op.fieldSubmission?.evidence??op.repair?.assessment?.evidence??[];
      for(const e of evidence){
        if(e.fileId!=null)continue;
        const c=draft.captures.find(c=>c.id===e.captureOriginId);
        if(!c||c.cancelState||!c.uri||!c.vault||(c.uploadAttempt&&!c.offlineUpload)||c.checksum!==e.checksumSha256||c.mediaType!==e.mediaType||c.purpose!==e.purpose||
          (e.sizeBytes!=null&&c.size!==e.sizeBytes))throw Error('field_signed_capture_locked');
      }
    }
  }
  if(!recoveryConfirmed||!sameQueueIdentity(owner))throw Error('offline_session_changed');
}

function sameDraftSourceForTransport(prev:FieldDraft,next:FieldDraft,restarts:ReadonlySet<string>=new Set()):boolean {
  if(prev.actor!==next.actor||prev.scope!==next.scope||prev.environment!==next.environment||
    prev.projectId!==next.projectId||prev.taskId!==next.taskId||
    JSON.stringify(prev.measurements)!==JSON.stringify(next.measurements)||
    JSON.stringify(prev.locationProof)!==JSON.stringify(next.locationProof)||
    JSON.stringify(prev.command)!==JSON.stringify(next.command)||
    JSON.stringify(prev.result)!==JSON.stringify(next.result)||
    JSON.stringify(prev.supplement)!==JSON.stringify(next.supplement)||
    JSON.stringify(prev.repairClaim)!==JSON.stringify(next.repairClaim)||
    JSON.stringify(prev.offlineStart)!==JSON.stringify(next.offlineStart)||
    JSON.stringify(prev.offlineRepair)!==JSON.stringify(next.offlineRepair)||
    prev.captures.length!==next.captures.length)return false;
  return prev.captures.every((a,i)=>{const b=next.captures[i];
    if(a.id!==b.id||a.uri!==b.uri||a.checksum!==b.checksum||a.mediaType!==b.mediaType||a.purpose!==b.purpose||
      a.size!==b.size||a.capturedAt!==b.capturedAt||JSON.stringify(a.coordinates)!==JSON.stringify(b.coordinates)||
      JSON.stringify(a.vault)!==JSON.stringify(b.vault)||a.createKey!==b.createKey||
      a.postRepairCapture!==b.postRepairCapture||a.cancelState!==b.cancelState)return false;
    if(a.offlineUpload&&JSON.stringify(a.offlineUpload)!==JSON.stringify(b.offlineUpload))return false;
    if(restarts.has(a.id))return true;
    if(a.completeKey!==b.completeKey)return false;
    if((a.verified||a.upload?.status==='VERIFIED')&&(!b.verified||JSON.stringify(a.upload)!==JSON.stringify(b.upload)||a.completed!==b.completed))return false;
    if(a.completed&&!b.completed)return false;
    if(a.upload&&(!b.upload||b.upload.id!==a.upload.id||b.upload.fileId!==a.upload.fileId))return false;
    if((a.parts??[]).some(part=>!(b.parts??[]).some(next=>next.partNumber===part.partNumber&&next.etag===part.etag)))return false;
    if(a.complete&&JSON.stringify(a.complete)!==JSON.stringify(b.complete))return false;
    return true;
  });
}

function confirmedTransportRestart(a:FieldCapture,b:FieldCapture,draft:FieldDraft,records:OfflineJournalRecord[]) {
  const old=a.upload,next=b.upload,link=a.offlineUpload;
  if(!old||!next||!link||a.verified||old.status==='VERIFIED'||old.id===next.id||old.fileId!==next.fileId||
    !['BEFORE','AFTER'].includes(a.purpose)||Date.parse(old.expiresAt)!==Date.parse(next.expiresAt)||
    !b.completeKey||a.completeKey===b.completeKey||b.localOnly!==false||b.parts.length||b.complete||b.completed||
    b.partCommands||b.retiredPartCommands||!!b.verified!==(next.status==='VERIFIED')||
    JSON.stringify(a.uploadAttempt)!==JSON.stringify(b.uploadAttempt))return false;
  const parent=records.find(r=>r.id===link.batchIntentId&&r.projectId===draft.projectId&&
    r.proof.kind==='signed-field-batch'&&r.phase==='RECEIVED'&&r.identity.scope===draft.scope);
  return !!parent&&!records.some(r=>r.projectId===parent.projectId&&r.proof.kind==='revocation'&&
    r.proof.registrationId===parent.proof.registrationId)&&records.some(r=>{
      const {proof}=r;
      if(r.projectId!==draft.projectId||r.path!=='/offline/uploads'||r.phase!=='RECEIVED'||proof.kind!=='admission-upload'||
        proof.batchIntentId!==parent.id||proof.originId!==link.originId||proof.admissionId!==link.admissionId||
        proof.captureOriginId!==a.id||proof.restartUploadId!==old.id||proof.restartFileId!==old.fileId||
        proof.restartExpiresAt!==old.expiresAt)return false;
      const body=JSON.parse(r.body),receipt=r.receipt as typeof next|undefined;
      return body.restartUploadId===old.id&&body.admissionId===link.admissionId&&body.captureOriginId===a.id&&
        body.upload?.projectId===draft.projectId&&body.upload?.targetId===draft.taskId&&body.upload?.purpose===a.purpose&&
        body.upload?.sizeBytes===a.size&&body.upload?.mediaType===a.mediaType&&body.upload?.checksumSha256===a.checksum&&
        receipt?.id===next.id&&receipt.fileId===old.fileId&&Date.parse(receipt.expiresAt)===Date.parse(old.expiresAt);
    });
}

/** Serialize draft updates with signed journal insertion. */
export async function writeProtectedFieldDraft(db:SQLiteDatabase,id:string,kind:string,payload:Record<string,unknown>,draft:FieldDraft,expectedPayload?:string,persistenceGuard?:OfflinePrepareGuard) {
  const owner=currentQueueIdentity();
  if(!owner)throw Error('offline_session_changed');
  await db.withExclusiveTransactionAsync(async tx=>{
    if(!sameQueueIdentity(owner))throw Error('offline_session_changed');
    if(expectedPayload!==undefined){
      const previous=await tx.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',id,kind);
      if(previous?.payload!==expectedPayload)throw Error('offline_journal_cas_failed');
    }
    const recheck=await persistenceGuard?.(tx);
    let previousField:FieldDraft|null=null;
    const restarts=new Set<string>();
    if(kind==='T05B_FIELD') {
      const previous=await tx.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',id,kind);
      const old:FieldDraft|null=previousField=previous?JSON.parse(previous.payload):null;
      if(old){
        const changed=old.captures.filter(a=>a.offlineUpload&&a.upload&&draft.captures.some(b=>b.id===a.id&&b.upload?.id!==a.upload?.id));
        if(changed.length){
          const records=await (await openOfflineJournal(owner,tx)).list();
          for(const a of changed)if(confirmedTransportRestart(a,draft.captures.find(b=>b.id===a.id)!,draft,records))restarts.add(a.id);
          if(changed.length!==restarts.size||!sameDraftSourceForTransport(old,draft,restarts))throw Error('field_signed_capture_locked');
        }
      }
      if(old?.offlineStart?.p1AuthorityId&&JSON.stringify(old.offlineStart)!==JSON.stringify(draft.offlineStart))
        throw Error('offline_local_start_source_mismatch');
      if(draft.offlineStart?.p1AuthorityId||draft.offlineRepair?.fastTrackP1){
        const pin=draft.offlineRepair??draft.offlineStart!;
        const records=await (await openOfflineJournal(owner,tx)).list();
        const head=records.filter(row=>row.projectId===draft.projectId&&row.proof.kind==='snapshot'&&JSON.parse(row.body).taskId===draft.taskId).at(-1);
        if(owner.scope===draft.scope&&(head?.phase!=='RECONCILED'||(head.receipt as {id?:string})?.id!==pin.snapshotId||
          records.some(row=>row.projectId===draft.projectId&&row.proof.kind==='revocation'&&row.proof.registrationId===pin.registrationId)))
          throw Error('offline_current_snapshot_required');
        const signed=records.some(r=>r.projectId===draft.projectId&&r.proof.fastTrackP1===true&&
          (JSON.parse(r.body).operations as OfflineRecord[]).some(op=>op.taskId===draft.taskId));
        if(signed&&(!old||old.captures.length!==draft.captures.length||JSON.stringify(old.repairClaim)!==JSON.stringify(draft.repairClaim)))
          throw Error('field_signed_capture_locked');
      }
      if(old?.offlineRepair||draft.offlineRepair){
        assertNormalOfflineTransition(old,draft);
        const online=await readRepairJournalRows(tx,{actor:owner.actor,environment:owner.environment,scope:owner.scope,
          projectId:draft.projectId,taskId:draft.taskId},()=>{if(!sameQueueIdentity(owner))throw Error('offline_session_changed');});
        if(!old?.offlineRepair&&online.length)throw Error('repair_online_history_reconciliation_required');
        const records=await (await openOfflineJournal(owner,tx)).list();
        const packets=records.filter(r=>r.projectId===draft.projectId&&r.proof.kind==='signed-field-batch'&&
          (JSON.parse(r.body).operations??[]).some((op:OfflineRecord)=>op.taskId===draft.taskId&&String(op.kind).startsWith('REPAIR_')));
        const progress=draft.offlineRepair!;
        if(progress.fastTrack&&(!old?.offlineRepair||old.offlineRepair.operations.length!==progress.operations.length)){
          const head=records.filter(row=>row.projectId===draft.projectId&&row.proof.kind==='snapshot'&&JSON.parse(row.body).taskId===draft.taskId).at(-1);
          const snapshot=head?.receipt as {id?:string;contentHash?:string}|undefined;
          if(head?.phase!=='RECONCILED'||snapshot?.id!==progress.snapshotId||snapshot.contentHash!==progress.snapshotHash||
            owner.scope!==draft.scope||!old?.offlineRepair&&!recheck||
            records.some(row=>row.projectId===draft.projectId&&row.proof.kind==='revocation'&&row.proof.registrationId===progress.registrationId)||
            packets.some(row=>row.phase!=='RECONCILED'||(JSON.parse(row.body).operations as OfflineRecord[]).some(op=>op.taskId===draft.taskId&&op.kind!=='REPAIR_ASSESSMENT')))
            throw Error('repair_signed_command_pending');
        }
        if(progress.fastTrack&&packets.some(row=>row.proof.fastTrackDossier===true)&&
          (!old||old.captures.length!==draft.captures.length||JSON.stringify(old.repairClaim)!==JSON.stringify(draft.repairClaim)))
          throw Error('field_signed_capture_locked');
        if(!progress.fastTrack&&packets.length&&(!old?.offlineRepair||old.offlineRepair.operations.length!==draft.offlineRepair!.operations.length))throw Error('repair_signed_command_pending');
      }
    }
    await assertSignedFieldMediaPreserved(tx,draft);
    if(owner.scope!==draft.scope){
      if(kind!=='T05B_FIELD')throw Error('offline_session_changed');
      const existing=await tx.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',id,kind);
      if(!existing||!previousField||!sameDraftSourceForTransport(previousField,draft,restarts))throw Error('field_signed_capture_locked');
      const res=await tx.runAsync('UPDATE local_draft SET payload=?,updated_at=? WHERE id=? AND kind=? AND payload=?',
        JSON.stringify(payload),new Date().toISOString(),id,kind,existing.payload);
      if(!sameQueueIdentity(owner))throw Error('offline_session_changed');
      if(res.changes!==1)throw Error('offline_journal_cas_failed');
      return;
    }
    recheck?.();
    await saveDraft(tx,id,kind,payload);
    recheck?.();
    if(!sameQueueIdentity(owner))throw Error('offline_session_changed');
  });
}

function fieldStartTasks(record:OfflineIntent):string[] {
  if(record.proof.kind!=='signed-field-batch')return [];
  const tasks=(JSON.parse(record.body).operations??[])
    .filter((o:{kind?:string})=>o.kind==='FIELD_START').map((o:{taskId:string})=>o.taskId);
  if(typeof record.proof.fieldStartTaskId==='string')tasks.push(record.proof.fieldStartTaskId);
  return [...new Set<string>(tasks)];
}

/** The online command and signed submission share one durable exclusion gate.
 * Check the immutable operation, not optional presentation metadata. */
export async function writeOnlineFieldSubmissionDraft(db:SQLiteDatabase,id:string,draft:FieldDraft) {
  const owner=currentQueueIdentity();
  const guard=()=>{if(!owner||owner.role!=='REPAIR_CREW'||owner.actor!==draft.actor||owner.scope!==draft.scope||
    owner.environment!==draft.environment||!sameQueueIdentity(owner))throw Error('offline_session_changed');};
  guard();
  await db.withExclusiveTransactionAsync(async tx=>{
    guard();const rows=await (await openOfflineJournal(owner!,tx)).list();guard();
    if(rows.some(r=>containsSubmission(r,draft.projectId,draft.taskId)))throw Error('field_submission_pending');
    if(draft.offlineRepair){
      const previous=await tx.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',id,'T05B_FIELD');
      if(!previous)throw Error('offline_journal_cas_failed');
      assertNormalOfflineTransition(JSON.parse(previous.payload),draft);
    }
    await assertSignedFieldMediaPreserved(tx,draft);
    await saveDraft(tx,id,'T05B_FIELD',{...draft});guard();
  });guard();
}

/** Preserve the old sid and command row while advancing its exact acknowledged NORMAL batch. */
export async function writeNormalOfflineCloseoutDraft(db: SQLiteDatabase, resourceKey: string, id: string, sourcePayload: string,
  draft: FieldDraft, batch: OfflineJournalRecord, overlay?: {id:string; expected:string | null}) {
  const owner = currentQueueIdentity();
  const guard = () => {
    if (!owner || owner.role !== 'REPAIR_CREW' || owner.actor !== draft.actor || owner.environment !== draft.environment ||
        !sameQueueIdentity(owner)) throw Error('offline_session_changed');
    return owner;
  };
  await db.withExclusiveTransactionAsync(async tx => {
    const identity = guard(), rows = await (await openOfflineJournal(identity,tx)).list();
    const latest = rows.find(row => row.id === batch.id);
    if (!latest || latest.phase !== 'RECONCILED' || latest.body !== batch.body || latest.key !== batch.key ||
        rows.some(row => containsSubmission(row,draft.projectId,draft.taskId))) throw Error('field_submission_pending');
    const progress = assertNormalOfflineBatch(latest,draft,identity);
    if (rows.some(row => row.projectId === draft.projectId && row.proof.kind === 'revocation' &&
      row.proof.registrationId === progress.registrationId)) throw Error('offline_device_revocation_requires_online_check');
    const sources = await tx.getAllAsync<{id:string;payload:string}>(
      'SELECT id,payload FROM local_draft WHERE kind=? AND (id=? OR substr(id,1,?)=?)',
      'T05B_FIELD',resourceKey,resourceKey.length+1,resourceKey+':');
    const previous = sources.find(row => row.id === id);
    if (previous?.payload !== sourcePayload) throw Error('offline_journal_cas_failed');
    if (sources.some(row => row.id !== id && JSON.parse(row.payload).command)) throw Error('field_submission_pending');
    const source = JSON.parse(sourcePayload) as FieldDraft;
    assertNormalOfflineTransition(source,draft);
    const claim = draft.repairClaim, original = source.repairClaim, finish = progress.operations.at(-1)!;
    if (!claim || !original || claim.timeBasis !== 'SIGNED_CLAIMED' ||
        claim.finishId !== finish.effectId || claim.signedFinishOriginId !== finish.originId ||
        Object.entries(original).some(([key,value]) => key !== 'itemVersion' && key !== 'timeBasis' &&
          claim[key as keyof typeof claim] !== value) ||
        !sameDraftSourceForTransport(source,{...draft,repairClaim:original,command:source.command,result:source.result}))
      throw Error('normal_offline_source_changed');
    await assertSignedFieldMediaPreserved(tx,draft);guard();
    if (overlay) {
      const existing = await tx.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',overlay.id,'CREW_FIELD_RECOVERY');
      if ((existing?.payload ?? null) !== overlay.expected || !source.command || source.command.key !== draft.command?.key)
        throw Error('offline_journal_cas_failed');
      await saveDraft(tx,overlay.id,'CREW_FIELD_RECOVERY',{source:JSON.stringify(source),draft});
    } else {
      if (source.command || draft.command && (draft.command.phase !== 'pending' ||
        draft.command.body.captureType !== 'REPAIR_CLAIM' || draft.command.body.startOriginId !== progress.firstStartId ||
        draft.command.assignmentId !== progress.operations[0].assignmentId || draft.command.body.parentSubmissionId !== null))
        throw Error('field_submission_pending');
      await saveDraft(tx,id,'T05B_FIELD',{...draft});
    }
    guard();
  });
}

/** Serialize online FIELD writes against offline preparation in the same DB.
 * Neither path may create an independent command while the other is pending.
 */
export async function writeOnlineFieldJournal(db:SQLiteDatabase,record:FieldCommandRecord) {
  const owner=currentQueueIdentity();
  if(!owner||owner.actor!==record.actorId||owner.scope!==record.scope)throw Error('offline_session_changed');
  await db.withExclusiveTransactionAsync(async tx=>{
    const rows=await (await openOfflineJournal(owner,tx)).list();
    if(rows.some(r=>r.projectId===record.projectId&&fieldStartTasks(r).includes(record.taskId)&&r.phase!=='RECONCILED'))throw Error('field_command_pending');
    if(!sameQueueIdentity(owner))throw Error('offline_session_changed');
    await saveDraft(tx,`t05a-field:${record.actorId}:${record.projectId}:${record.taskId}`,'T05A_FIELD_COMMAND',{...record});
    if(!sameQueueIdentity(owner))throw Error('offline_session_changed');
  });
}

export interface DeviceRecoveryBinding {deviceId:string;signingPublicKey:string;encryptionPublicKey:string}

export interface CrewR4VerifiedSource {
  projectId: string;
  taskId: string;
  routeId: string;
  kind: string;
  assignmentId: string;
  revisionId: string;
  deviceRegistrationId: string;
  deviceId: string;
  snapshotId: string;
  timeAnchorId: string;
  taskVersion: string;
  round: number;
  state: string;
  acceptedAt: string | null;
  downloadedAt: string;
  ownerScope: string;
}

type CrewR4WorkSourceBundle = Pick<M05CrewTaskBundleResponse,
  'task' | 'deviceId' | 'snapshotId' | 'timeAnchorId' | 'round' | 'serverTime'>;

export type OfflinePhase='PREPARED'|'IN_FLIGHT'|'UNKNOWN_OUTCOME'|'RECEIVED'|'RECONCILED'|'REJECTED'|'CONFLICT';
export interface OfflineIntent {
  id:string;identity:QueueIdentity;projectId:string;path:string;key:string;body:string;proof:Record<string,unknown>;
}
export interface VerifiedOfflineItem {originId:string;effectId:string;canonicalOriginId:string;kind:string;serverBatchId:string|null;state:string;serverReceivedAt:string}
export interface TerminalOfflineItem {originId:string;kind:string;serverBatchId:string;state:'REJECTED'|'CONFLICT'|'STALE_SNAPSHOT';code:string|null;serverReceivedAt:string;effectId?:string}
export interface OfflineJournalRecord extends OfflineIntent {
  schema:1;phase:OfflinePhase;receipt?:unknown;verifiedItems?:VerifiedOfflineItem[];terminalItems?:TerminalOfflineItem[];
  fastTrackExpiryHistory?:TerminalOfflineItem[];
}
export const fastTrackExpiryCode = 'fast_track_offline_authority_not_activated';
export function fastTrackExpiryCheckpoint(record: OfflineJournalRecord) {
  const item = record.terminalItems?.[0];
  if (record.phase !== 'RECEIVED' || record.proof.kind !== 'signed-field-batch' || record.proof.fastTrackP1 === true ||
      record.terminalItems?.length !== 1 || item?.kind !== 'REPAIR_EXECUTION_START' ||
      item.state !== 'CONFLICT' || item.code !== fastTrackExpiryCode ||
      (record.receipt as {batchId?:string})?.batchId !== item.serverBatchId ||
      record.verifiedItems?.some(ack => ack.originId === item.originId)) return null;
  return item;
}
/** New-intent admission only; exact replay never consumes refreshed authority. */
export type OfflinePrepareGuard=(transaction:SQLiteDatabase)=>Promise<()=>void>;
const KIND='C10BC_IMMUTABLE_COMMAND_V1';
const ARTIFACT_KIND='C10BC_HANDOVER_ARTIFACT_V1';
const R4_SOURCE_KIND='R4_CREW_TASK_SOURCE_V1';
const r4SourceRowId=(prefix:string,projectId:string,taskId:string)=>`r4src:${prefix}${projectId}:${taskId}`;
const DEFAULT_EPOCH_MS = Date.parse('0001-01-01T00:00:00Z');
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function decodeTaskVersionBigEndian(version: string): bigint {
  if (!/^[A-Za-z0-9+/]{10}[AEIMQUYcgkosw048]=$/.test(version)) throw Error('offline_r4_source_invalid');
  const bytes: number[] = [];
  for (let i = 0; i < 12; i += 4) {
    const a = B64_ALPHABET.indexOf(version[i]), b = B64_ALPHABET.indexOf(version[i + 1]);
    const c = version[i + 2] === '=' ? 0 : B64_ALPHABET.indexOf(version[i + 2]);
    const d = version[i + 3] === '=' ? 0 : B64_ALPHABET.indexOf(version[i + 3]);
    bytes.push((a << 2) | (b >> 4));
    if (version[i + 2] !== '=') bytes.push(((b & 15) << 4) | (c >> 2));
    if (version[i + 3] !== '=') bytes.push(((c & 3) << 6) | d);
  }
  if (bytes.length !== 8) throw Error('offline_r4_source_invalid');
  let val = 0n;
  for (const byte of bytes) val = (val << 8n) | BigInt(byte);
  return val >= (1n << 63n) ? val - (1n << 64n) : val;
}
function sameR4BusinessFacts(a: CrewR4VerifiedSource, b: CrewR4VerifiedSource): boolean {
  return (
    a.projectId === b.projectId &&
    a.taskId === b.taskId &&
    a.routeId === b.routeId &&
    a.kind === b.kind &&
    a.assignmentId === b.assignmentId &&
    a.revisionId === b.revisionId &&
    a.deviceRegistrationId === b.deviceRegistrationId &&
    a.deviceId === b.deviceId &&
    a.snapshotId === b.snapshotId &&
    a.timeAnchorId === b.timeAnchorId &&
    a.round === b.round &&
    a.state === b.state &&
    a.acceptedAt === b.acceptedAt
  );
}
function decodeR4TaskSource(payload:string):CrewR4VerifiedSource {
  const s=JSON.parse(payload) as CrewR4VerifiedSource;
  safe(s);
  if(!guid(s.projectId)||!guid(s.taskId)||!guid(s.routeId)||typeof s.kind!=='string'||!s.kind.trim()||
    !guid(s.assignmentId)||!guid(s.revisionId)||!guid(s.deviceRegistrationId)||!guid(s.deviceId)||
    !guid(s.snapshotId)||!guid(s.timeAnchorId)||typeof s.taskVersion!=='string'||!/^[A-Za-z0-9+/]{10}[AEIMQUYcgkosw048]=$/.test(s.taskVersion)||
    typeof s.round!=='number'||!Number.isSafeInteger(s.round)||s.round<1||
    typeof s.state!=='string'||!s.state.trim()||
    (s.acceptedAt!==null&&(typeof s.acceptedAt!=='string'||!Number.isFinite(Date.parse(s.acceptedAt))))||
    typeof s.downloadedAt!=='string'||!Number.isFinite(Date.parse(s.downloadedAt))||
    typeof s.ownerScope!=='string'||!s.ownerScope.trim())throw Error('offline_r4_source_invalid');
  return s;
}
const rowKind=(r:OfflineIntent)=>r.proof.kind==='handover-artifact'?ARTIFACT_KIND:KIND;
const guid=(v:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
function safe(value:unknown,depth=0,seen=new Set<object>()):void {
  if(depth>64)throw Error('offline_journal_invalid');
  if(value===null||['string','boolean'].includes(typeof value))return;
  if(typeof value==='number'&&Number.isFinite(value))return;
  if(value&&typeof value==='object'){if(seen.has(value))throw Error('offline_journal_invalid');seen.add(value);}
  if(Array.isArray(value)){value.forEach(v=>safe(v,depth+1,seen));seen.delete(value);return;}
  if(value&&typeof value==='object') {for(const [k,v] of Object.entries(value)) {
    if(/password|authorization(?!Id$)|token|private.?key|presigned|signedurl/i.test(k))throw Error('offline_secret_forbidden');safe(v,depth+1,seen);
  }seen.delete(value);return;}
  throw Error('offline_journal_invalid');
}
function validateIntent(i:OfflineIntent):OfflineRecord {
  if(!guid(i.id)||!guid(i.projectId)||!guid(i.identity.actor)||i.identity.role!=='REPAIR_CREW'||!i.identity.scope||
    !/^https?:\/\/[^@?#\s]+$/.test(i.identity.environment)||!/^\/[a-zA-Z0-9/-]+$/.test(i.path)||
    !/^[\x21-\x7e]{1,150}$/.test(i.key)||typeof i.body!=='string'||i.body.length>24*1024*1024)throw Error('offline_intent_invalid');
  const body = JSON.parse(i.body) as OfflineRecord;
  safe(body);safe(i.proof);
  return body;
}
function immutable(i:OfflineIntent):OfflineIntent {
  validateIntent(i);
  return JSON.parse(JSON.stringify({id:i.id,identity:i.identity,projectId:i.projectId,path:i.path,key:i.key,body:i.body,proof:i.proof}));
}
const immutableBytes=(i:OfflineIntent)=>JSON.stringify(immutable(i));
/** Shared strict reader for read-only recovery; does not grant dispatch authority. */
export function decodeOfflineJournalRecord(payload:string, onBody?: (record: OfflineJournalRecord, body: OfflineRecord) => void):OfflineJournalRecord {
  const r=JSON.parse(payload) as OfflineJournalRecord, body=validateIntent(r);
  if(r.schema!==1||!['PREPARED','IN_FLIGHT','UNKNOWN_OUTCOME','RECEIVED','RECONCILED','REJECTED','CONFLICT'].includes(r.phase))throw Error('offline_journal_invalid');
  if(r.proof.kind==='session-confirm'){
    if(r.phase!=='RECONCILED'||!guid(String(r.proof.registrationId))||typeof r.proof.confirmedScope!=='string'||r.proof.confirmedScope!==r.identity.scope||
      !Array.isArray(r.proof.snapshotIds)||r.proof.snapshotIds.some(id=>typeof id!=='string'||!guid(id))||
      (r.proof.revokedSnapshotIds!==undefined&&(!Array.isArray(r.proof.revokedSnapshotIds)||r.proof.revokedSnapshotIds.some(id=>typeof id!=='string'||!guid(id))))||
      r.path!==`/projects/${r.projectId}/offline/devices/${r.proof.registrationId}`)throw Error('offline_journal_invalid');
  }
  if(['RECEIVED','RECONCILED','REJECTED','CONFLICT'].includes(r.phase)&&r.receipt===undefined)throw Error('offline_receipt_missing');
  if(r.receipt!==undefined)safe(r.receipt);
  if(r.verifiedItems!==undefined){
    const isV3CaptureBatch = r.proof.kind === 'signed-crew-capture-v3-batch';
    const descriptors = Array.isArray(r.proof.descriptors) ? r.proof.descriptors as {originId?:string;effectId?:string;kind?:string}[] : null;
    if(!Array.isArray(r.verifiedItems)||new Set(r.verifiedItems.map(i=>i.originId)).size!==r.verifiedItems.length||
      (isV3CaptureBatch && !descriptors) ||
      r.verifiedItems.some(i=>
        !guid(i.originId)||!guid(i.effectId)||!guid(i.canonicalOriginId)||
        (isV3CaptureBatch ? (i.serverBatchId===null||!guid(i.serverBatchId)) : (i.serverBatchId!==null&&!guid(i.serverBatchId)))||
        !['COMMITTED','REPLAYED'].includes(i.state)||
        (isV3CaptureBatch
          ? (i.kind!=='CREW_TASK_CAPTURE'||!descriptors!.some(d=>d.originId===i.originId&&d.effectId===i.effectId&&d.kind==='CREW_TASK_CAPTURE'))
          : !['FIELD_ACCEPT','FIELD_START','FIELD_SUBMISSION','REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'].includes(i.kind))||
        !Number.isFinite(Date.parse(i.serverReceivedAt))))throw Error('offline_checkpoint_invalid');
    safe(r.verifiedItems);
  }
  if(r.terminalItems!==undefined){
    const v3=r.proof.kind==='signed-crew-capture-v3-batch';
    const descriptors=r.proof.descriptors as {originId:string;kind:string;effectId?:string}[];
    if(!['signed-field-batch','handover-import','signed-crew-capture-v3-batch'].includes(String(r.proof.kind))||!Array.isArray(descriptors)||!Array.isArray(r.terminalItems)||
      new Set(r.terminalItems.map(i=>i.originId)).size!==r.terminalItems.length||r.terminalItems.some(i=>
        !guid(i.originId)||!guid(i.serverBatchId)||!['REJECTED','CONFLICT','STALE_SNAPSHOT'].includes(i.state)||
        !(i.code===null||typeof i.code==='string')||!Number.isFinite(Date.parse(i.serverReceivedAt))||
        (v3&&(i.kind!=='CREW_TASK_CAPTURE'||typeof i.effectId!=='string'||!guid(i.effectId)||
          i.serverBatchId!==(r.receipt as {batchId?:string})?.batchId))||
        !descriptors.some(d=>d.originId===i.originId&&d.kind===i.kind&&(!v3||d.effectId===i.effectId))||
        (r.verifiedItems??[]).some(v=>v.originId===i.originId)))throw Error('offline_terminal_checkpoint_invalid');
    safe(r.terminalItems);
  }
  if (r.fastTrackExpiryHistory !== undefined) {
    const descriptors=r.proof.descriptors as {originId:string;kind:string}[];
    if (r.proof.kind!=='signed-field-batch'||!Array.isArray(descriptors)||!Array.isArray(r.fastTrackExpiryHistory)||
        !r.fastTrackExpiryHistory.length||r.fastTrackExpiryHistory.some(i=>
          !guid(i.originId)||!guid(i.serverBatchId)||i.kind!=='REPAIR_EXECUTION_START'||i.state!=='CONFLICT'||
          i.code!==fastTrackExpiryCode||!Number.isFinite(Date.parse(i.serverReceivedAt))||
          !descriptors.some(d=>d.originId===i.originId&&d.kind===i.kind))) throw Error('offline_terminal_checkpoint_invalid');
    safe(r.fastTrackExpiryHistory);
  }
  onBody?.(r, body);
  return r;
}
const decode=decodeOfflineJournalRecord;
function partition(i:QueueIdentity):string {return 'c10bc:'+JSON.stringify([i.environment,i.actor,i.role])+':';}
export function sameOfflinePartition(a:QueueIdentity,b:QueueIdentity):boolean {
  return a.actor===b.actor&&a.role===b.role&&a.environment===b.environment&&a.partition===b.partition;
}
const journalListeners = new Set<(owner: QueueIdentity, record: OfflineJournalRecord) => void>();
const sourceRevisions = new Map<string, number>();

export interface OfflineSourceRows {
  identity: QueueIdentity;
  rows: readonly OfflineJournalRecord[];
  body: (row: OfflineJournalRecord) => OfflineRecord;
  assertCurrent: () => void;
}

export function assertOfflineSourceIdentity(source: OfflineSourceRows, identity: QueueIdentity) {
  if (!sameOfflinePartition(source.identity, identity) || source.identity.scope !== identity.scope) {
    throw Error('crew_offline_source_identity_changed');
  }
  source.assertCurrent();
}

export function subscribeOfflineJournal(owner: QueueIdentity, onChange: (record: OfflineJournalRecord) => void, includePreparation = false) {
  const listener = (changed: QueueIdentity, record: OfflineJournalRecord) => {
    if (!sameOfflinePartition(owner, changed) || !sameQueueIdentity(owner)) return;
    if (includePreparation || ['signed-field-batch','signed-crew-capture-v3-batch','session-confirm','revocation'].includes(String(record.proof.kind))) onChange(record);
  };
  journalListeners.add(listener);
  return () => { journalListeners.delete(listener); };
}

export function publishQueueChange(record: OfflineJournalRecord) {
  if (!['signed-field-batch','signed-crew-capture-v3-batch','session-confirm','revocation','enrollment','snapshot'].includes(String(record.proof.kind))) return;
  const key = partition(record.identity);
  sourceRevisions.set(key, (sourceRevisions.get(key) ?? 0) + 1);
  for (const listener of journalListeners) {
    try { listener(record.identity, record); } catch { /* A view listener cannot roll back a durable write. */ }
  }
}
/** Additive use of existing table. Never REPLACE, migrate, delete or adopt historical queues. */
export async function openOfflineJournal(identity:QueueIdentity,connection?:SQLiteDatabase,current= currentQueueIdentity) {
  const owner=JSON.parse(JSON.stringify(identity)) as QueueIdentity;
  const guard=()=>{if(owner.role!=='REPAIR_CREW'||!sameQueueIdentity(owner,current()))throw Error('offline_session_changed');};
  guard();const db=connection??openDatabase();if(!connection)await initDatabase(db);guard();
  const prefix=partition(owner);
  const canActOnRecord=async(tx:SQLiteDatabase,old:OfflineJournalRecord):Promise<boolean>=>{
    if(sameQueueIdentity(old.identity,owner))return true;
    if(!sameOfflinePartition(old.identity,owner))return false;
    const all=await rows(tx);
    let regId='';
    if(['signed-field-batch','signed-crew-capture-v3-batch','handover-export','handover-import','handover-artifact'].includes(String(old.proof.kind)))regId=String(old.proof.registrationId??'');
    else if(old.proof.kind==='admission-upload'){
      const parent=all.find(r=>r.id===old.proof.batchIntentId&&r.projectId===old.projectId&&
        ['signed-field-batch','handover-import'].includes(String(r.proof.kind))&&sameOfflinePartition(r.identity,owner));
      regId=String(parent?.proof.registrationId??'');
    }else return false;
    if(!regId)return false;
    if(all.some(r=>r.projectId===old.projectId&&r.proof.kind==='revocation'&&r.proof.registrationId===regId))return false;
    return all.some(r=>r.projectId===old.projectId&&r.phase==='RECONCILED'&&r.proof.kind==='session-confirm'&&
      sameQueueIdentity(r.identity,owner)&&r.proof.registrationId===regId);
  };
  const readRows=async(tx:SQLiteDatabase)=>{
    const r=await tx.getAllAsync<{id:string;payload:string}>('SELECT id,payload FROM local_draft WHERE kind=? AND substr(id,1,?)=? ORDER BY rowid',KIND,prefix.length,prefix);
    guard();return r;
  };
  const decodeRows=(rows: Awaited<ReturnType<typeof readRows>>, onBody?: Parameters<typeof decode>[1])=>rows.map(x=>{
    const record=decode(x.payload, onBody);
    if(partition(record.identity)!==prefix||x.id!==prefix+record.id)throw Error('offline_owner_invalid');
    return record;
  });
  const rows=async(tx:SQLiteDatabase)=>decodeRows(await readRows(tx));
  const readR4Source = async (tx: SQLiteDatabase, projectId: string, taskId: string) => {
    guard();
    if (!guid(projectId) || !guid(taskId)) throw Error('offline_r4_source_invalid');
    const rowId = r4SourceRowId(prefix, projectId, taskId);
    const row = await tx.getFirstAsync<{ payload: string }>('SELECT payload FROM local_draft WHERE id=? AND kind=?', rowId, R4_SOURCE_KIND);
    guard();
    if (!row) return null;
    const source = decodeR4TaskSource(row.payload);
    if (source.projectId !== projectId || source.taskId !== taskId) throw Error('offline_r4_source_invalid');
    return source;
  };
  const assertR4DeviceNotRevoked = (records: OfflineJournalRecord[], source: CrewR4VerifiedSource) => {
    if (records.some(r => r.projectId === source.projectId && r.proof.kind === 'revocation' &&
      r.proof.registrationId === source.deviceRegistrationId)) throw Error('offline_device_revocation_requires_online_check');
  };
  const readR4WorkConfirmationSource = async (tx: SQLiteDatabase, bundle: CrewR4WorkSourceBundle) => {
    const task = bundle.task;
    const source = await readR4Source(tx, task.projectId, task.taskId);
    if (!source || task.crewId !== owner.actor || source.state !== 'ACCEPTED' ||
      source.assignmentId !== task.assignmentId || source.taskVersion !== task.version ||
      source.revisionId !== task.revisionId || source.routeId !== task.routeId || source.kind !== task.kind ||
      source.round !== bundle.round || source.snapshotId !== bundle.snapshotId || source.timeAnchorId !== bundle.timeAnchorId ||
      source.deviceId !== bundle.deviceId || source.acceptedAt !== bundle.serverTime) {
      throw Error('offline_r4_source_required');
    }
    return source;
  };
  const sourceRead = (raw: Awaited<ReturnType<typeof readRows>>, revision: number): OfflineSourceRows => {
    const bodies = new Map<OfflineJournalRecord, OfflineRecord>();
    const records = decodeRows(raw, (record, body) => {
      if (['enrollment', 'snapshot', 'signed-field-batch', 'signed-crew-capture-v3-batch'].includes(String(record.proof.kind))) bodies.set(record, body);
    });
    const assertCurrent = () => {
      guard();
      if ((sourceRevisions.get(prefix) ?? 0) !== revision) throw Error('crew_offline_source_changed');
    };
    assertCurrent();
    return { identity, rows: records, assertCurrent, body: record => {
      const body = bodies.get(record);
      if (!body) throw Error('crew_offline_source_body_invalid');
      return body;
    } };
  };
  const validateDeviceRecovery=async(tx:SQLiteDatabase,old:OfflineJournalRecord,binding:DeviceRecoveryBinding)=>{
    if(!sameOfflinePartition(old.identity,owner)||!['enrollment','snapshot'].includes(String(old.proof.kind))||
      !guid(binding.deviceId)||typeof binding.signingPublicKey!=='string'||!binding.signingPublicKey||typeof binding.encryptionPublicKey!=='string'||!binding.encryptionPublicKey)throw Error('offline_device_recovery_source_invalid');
    const records=await rows(tx),base=`/projects/${old.projectId}/offline`;
    const enrollments=records.filter(r=>r.projectId===old.projectId&&r.proof.kind==='enrollment');
    if(enrollments.length!==1)throw Error('offline_registration_reconciliation_required');
    const enrollment=enrollments[0],request=JSON.parse(enrollment.body);
    if(!sameOfflinePartition(enrollment.identity,owner)||enrollment.path!==base+'/devices'||
      Object.entries(binding).some(([k,v])=>request[k]!==v))throw Error('offline_device_key_mismatch');
    const regId=String((enrollment.receipt as {id?:string})?.id??'');
    // An uncertain revocation must be resolved separately; recovery never undoes it.
    if(records.some(r=>r.projectId===old.projectId&&r.proof.kind==='revocation'&&(!regId||r.proof.registrationId===regId)))throw Error('offline_device_revocation_requires_online_check');
    if(old.proof.kind==='enrollment'){
      if(old.id!==enrollment.id||old.path!==base+'/devices')throw Error('offline_device_recovery_source_invalid');
    }else{
      const body=JSON.parse(old.body),device=enrollment.receipt as DeviceRecoveryBinding;
      if(old.path!==base+'/snapshots'||!guid(body.taskId)||!guid(regId)||body.deviceRegistrationId!==regId||
        enrollment.phase!=='RECONCILED'||Object.entries(binding).some(([k,v])=>device[k as keyof DeviceRecoveryBinding]!==v)||
        (!sameQueueIdentity(old.identity,owner)&&!records.some(r=>r.projectId===old.projectId&&r.proof.kind==='session-confirm'&&r.phase==='RECONCILED'&&sameQueueIdentity(r.identity,owner)&&r.proof.registrationId===regId)))throw Error('offline_session_recovery_required');
    }
  };
  const transitionRecord=async(old:OfflineJournalRecord,phase:OfflinePhase,receipt?:unknown,binding?:DeviceRecoveryBinding):Promise<OfflineJournalRecord>=>{
      guard();if(!sameOfflinePartition(old.identity,owner))throw Error('offline_session_changed');
      const transitions:Record<OfflinePhase,OfflinePhase[]>={PREPARED:['IN_FLIGHT'],IN_FLIGHT:['UNKNOWN_OUTCOME','RECEIVED','REJECTED','CONFLICT'],
        UNKNOWN_OUTCOME:['IN_FLIGHT','RECEIVED','CONFLICT'],RECEIVED:['RECONCILED','IN_FLIGHT'],RECONCILED:[],REJECTED:[],CONFLICT:[]};
      if(!transitions[old.phase]?.includes(phase))throw Error('offline_transition_invalid');
      if(old.terminalItems?.length&&(old.proof.kind==='signed-field-batch'||
        (['handover-import','signed-crew-capture-v3-batch'].includes(String(old.proof.kind))&&phase==='IN_FLIGHT')))throw Error('offline_terminal_batch_retained');
      const next=decode(JSON.stringify({...old,phase,...(receipt===undefined?{}:{receipt})}));
      await db.withExclusiveTransactionAsync(async tx=>{
        guard();if(binding)await validateDeviceRecovery(tx,old,binding);
        else if(!await canActOnRecord(tx,old))throw Error('offline_session_changed');
        const row=await tx.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',prefix+old.id,rowKind(old));guard();
        if(!row||row.payload!==JSON.stringify(old))throw Error('offline_journal_cas_failed');
        const result=await tx.runAsync('UPDATE local_draft SET payload=?,updated_at=? WHERE id=? AND kind=? AND payload=?',JSON.stringify(next),new Date().toISOString(),prefix+old.id,rowKind(old),row.payload);
        guard();if(result.changes!==1)throw Error('offline_journal_cas_failed');
      });guard();publishQueueChange(next);return next;
  };
  return {
    async list(trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace){
      guard();
      const endRead = trace?.begin('journal-read');
      const raw = await readRows(db).finally(() => endRead?.());
      const endDecode = trace?.begin('journal-decode');
      try { return decodeRows(raw); } finally { endDecode?.(); }
    },
    async readSource(trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
      guard();
      const revision = sourceRevisions.get(prefix) ?? 0;
      const endRead = trace?.begin('journal-read');
      const raw = await readRows(db).finally(() => endRead?.());
      const endDecode = trace?.begin('journal-decode');
      try { return sourceRead(raw, revision); } finally { endDecode?.(); }
    },
    async readEditorSourceFence(trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
      guard();
      const revision = sourceRevisions.get(prefix) ?? 0;
      const endRead = trace?.begin('journal-read');
      const captured = await readRows(db).finally(() => endRead?.());
      const endDecode = trace?.begin('journal-decode');
      let source: OfflineSourceRows;
      try { source = sourceRead(captured, revision); } finally { endDecode?.(); }
      return {
        source,
        async assertUnchanged(tx: SQLiteDatabase) {
          guard();
          const endRead = trace?.begin('journal-read');
          const current = await readRows(tx).finally(() => endRead?.());
          if (captured.length !== current.length || captured.some((row, index) =>
            row.id !== current[index].id || row.payload !== current[index].payload)) throw Error('crew_editor_journal_changed');
        },
      };
    },
    async readArtifact(id:string){
      guard();if(!guid(id))throw Error('offline_intent_invalid');
      const row=await db.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',prefix+id,ARTIFACT_KIND);guard();
      if(!row)return null;
      const record=decode(row.payload);
      if(record.id!==id||rowKind(record)!==ARTIFACT_KIND||!sameOfflinePartition(record.identity,owner))throw Error('offline_owner_invalid');
      return record;
    },
    /** Explicit P0 recheck. Keep the prior refusal as history and leave all signed bytes and ACKs unchanged. */
    async beginFastTrackExpiryReplay(old:OfflineJournalRecord,originId:string,binding:{
      taskId:string;assignmentId:string;packageId:string;itemId:string;bindingId:string;
    }):Promise<OfflineJournalRecord>{
      guard();
      const item=fastTrackExpiryCheckpoint(old);
      const operations=JSON.parse(old.body).operations as OfflineRecord[];
      const start=operations?.find(op=>op.originId===originId);
      if(!item||item.originId!==originId||!start||!sameOfflinePartition(old.identity,owner)||
        old.path!==`/projects/${old.projectId}/offline/sync`||start.kind!=='REPAIR_EXECUTION_START'||start.effectId!==originId||
        start.sourceDeviceId!==old.proof.deviceId||(start.repair as OfflineRecord)?.resourceId!==binding.itemId)
        throw Error('offline_terminal_batch_retained');
      const history=old.fastTrackExpiryHistory??[];
      const next=decode(JSON.stringify({...old,phase:'IN_FLIGHT',terminalItems:undefined,
        fastTrackExpiryHistory:history.some(prior=>JSON.stringify(prior)===JSON.stringify(item))?history:[...history,item]}));
      await db.withExclusiveTransactionAsync(async tx=>{
        guard();
        if(!await canActOnRecord(tx,old))throw Error('offline_session_changed');
        const records=await rows(tx);
        if(records.some(r=>r.projectId===old.projectId&&r.proof.kind==='revocation'&&r.proof.registrationId===old.proof.registrationId))
          throw Error('offline_device_revocation_requires_online_check');
        const snapshot=records.find(r=>r.projectId===old.projectId&&r.phase==='RECONCILED'&&r.proof.kind==='snapshot'&&
          (r.receipt as OfflineRecord)?.id===start.snapshotId)?.receipt as OfflineRecord|undefined;
        if((snapshot?.snapshot as {repair?:{mode?:string}})?.repair?.mode!=='FastTrack'||
          !signedRepairSnapshotMatches(snapshot,start,old.proof.registrationId,{...binding,actor:owner.actor}))
          throw Error('offline_batch_source_changed');
        const result=await tx.runAsync('UPDATE local_draft SET payload=?,updated_at=? WHERE id=? AND kind=? AND payload=?',
          JSON.stringify(next),new Date().toISOString(),prefix+old.id,KIND,JSON.stringify(old));
        guard();if(result.changes!==1)throw Error('offline_journal_cas_failed');
      });
      guard();publishQueueChange(next);return next;
    },
    /** Only the signed-batch reconciler supplies authenticated batch + origin GET facts. */
    async checkpointTerminal(old:OfflineJournalRecord,item:TerminalOfflineItem):Promise<OfflineJournalRecord>{
      guard();if(old.phase!=='RECEIVED'||!['signed-field-batch','handover-import','signed-crew-capture-v3-batch'].includes(String(old.proof.kind))||!sameOfflinePartition(old.identity,owner))throw Error('offline_checkpoint_phase');
      if((old.receipt as {batchId?:string})?.batchId!==item.serverBatchId)throw Error('offline_terminal_checkpoint_invalid');
      const merged=new Map((old.terminalItems??[]).map(i=>[i.originId,i])),prior=merged.get(item.originId);
      if(prior&&JSON.stringify(prior)!==JSON.stringify(item))throw Error('offline_checkpoint_conflict');
      merged.set(item.originId,item);
      const next=decode(JSON.stringify({...old,terminalItems:[...merged.values()]}));
      await db.withExclusiveTransactionAsync(async tx=>{
        guard();if(!await canActOnRecord(tx,old))throw Error('offline_session_changed');
        const result=await tx.runAsync('UPDATE local_draft SET payload=?,updated_at=? WHERE id=? AND kind=? AND payload=?',JSON.stringify(next),new Date().toISOString(),prefix+old.id,KIND,JSON.stringify(old));
        guard();if(result.changes!==1)throw Error('offline_journal_cas_failed');
      });guard();publishQueueChange(next);return next;
    },
    /** Append authenticated per-origin observations without ACKing the batch or changing its immutable bytes. */
    async checkpoint(old:OfflineJournalRecord,items:VerifiedOfflineItem[]):Promise<OfflineJournalRecord>{
      guard();if(!sameOfflinePartition(old.identity,owner))throw Error('offline_session_changed');
      if(!['IN_FLIGHT','UNKNOWN_OUTCOME','RECEIVED'].includes(old.phase))throw Error('offline_checkpoint_phase');
      const merged=new Map((old.verifiedItems??[]).map(i=>[i.originId,i]));
      for(const item of items){const prior=merged.get(item.originId);
        if(prior&&(prior.effectId!==item.effectId||prior.canonicalOriginId!==item.canonicalOriginId||prior.kind!==item.kind||
          (prior.serverBatchId!==null&&prior.serverBatchId!==item.serverBatchId)))throw Error('offline_checkpoint_conflict');
        merged.set(item.originId,item);
      }
      const next=decode(JSON.stringify({...old,verifiedItems:[...merged.values()]}));
      await db.withExclusiveTransactionAsync(async tx=>{
        guard();if(!await canActOnRecord(tx,old))throw Error('offline_session_changed');
        const result=await tx.runAsync('UPDATE local_draft SET payload=?,updated_at=? WHERE id=? AND kind=? AND payload=?',JSON.stringify(next),new Date().toISOString(),prefix+old.id,KIND,JSON.stringify(old));
        guard();if(result.changes!==1)throw Error('offline_journal_cas_failed');
      });guard();publishQueueChange(next);return next;
    },
    async prepare(intent:OfflineIntent,beforeInsert?:OfflinePrepareGuard):Promise<OfflineJournalRecord> {
      guard();const copy=immutable(intent);
      if(['handover-export','handover-import','handover-artifact'].includes(String(copy.proof.kind)))throw Error('offline_write_not_admitted');
      if(!sameQueueIdentity(copy.identity,owner))throw Error('offline_session_changed');
      let result:OfflineJournalRecord={...copy,schema:1,phase:'PREPARED'};
      await db.withExclusiveTransactionAsync(async tx=>{
        guard();const records=await rows(tx),old=records.find(r=>r.id===copy.id||r.key===copy.key);
        if(old){
          const crossAdmission=old.proof.kind==='admission-upload'&&copy.proof.kind==='admission-upload'&&
            immutableBytes({...old,identity:copy.identity})===immutableBytes(copy)&&await canActOnRecord(tx,old);
          if(!crossAdmission&&immutableBytes(old)!==immutableBytes(copy))throw Error('offline_immutable_conflict');
          result=old;return;
        }
        if(copy.proof.kind==='admission-upload'&&copy.proof.restartUploadId&&records.some(r=>r.projectId===copy.projectId&&
          r.proof.kind==='admission-upload'&&r.proof.restartUploadId===copy.proof.restartUploadId))
          throw Error('offline_journal_cas_failed');
        // Resource uniqueness is checked inside the SQLite transaction, across sessions.
        if(copy.proof.kind==='enrollment'&&records.some(r=>r.projectId===copy.projectId&&r.proof.kind==='enrollment'))throw Error('offline_existing_intent_reconciliation_required');
        if(copy.proof.kind==='snapshot'){
          const source=JSON.parse(copy.body);
          const history=records.filter(r=>r.projectId===copy.projectId&&r.proof.kind==='snapshot'&&
            JSON.parse(r.body).taskId===source.taskId&&JSON.parse(r.body).deviceRegistrationId===source.deviceRegistrationId);
          const previous=history.at(-1);
          if(previous){
            if((previous.receipt as {snapshot?:{fastTrackOfflineAuthority?:unknown}})?.snapshot?.fastTrackOfflineAuthority){
              const drafts=await tx.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind=?','T05B_FIELD');guard();
              if(drafts.some(row=>{const d=JSON.parse(row.payload) as FieldDraft;return d.actor===owner.actor&&
                d.environment===owner.environment&&d.projectId===copy.projectId&&d.taskId===source.taskId&&
                (!!d.offlineStart?.p1AuthorityId||!!d.offlineRepair?.fastTrackP1);}))throw Error('fast_track_offline_progress_retained');
            }
            const confirmedDevice=records.some(r=>r.projectId===copy.projectId&&r.phase==='RECONCILED'&&r.proof.kind==='session-confirm'&&sameQueueIdentity(r.identity,owner)&&r.proof.registrationId===source.deviceRegistrationId);
            // Historical lineage only requires RECONCILED snapshots in the same partition once the device is confirmed for this session.
            if(history.some(r=>r.phase!=='RECONCILED'||(!sameQueueIdentity(r.identity,owner)&&!(sameOfflinePartition(r.identity,owner)&&confirmedDevice)))||
              copy.proof.previousSnapshotIntentId!==previous.id||!copy.proof.taskVersion)throw Error('offline_existing_intent_reconciliation_required');
            if(records.some(r=>r.projectId===copy.projectId&&r.proof.kind==='signed-field-batch'&&r.phase!=='RECONCILED'&&
              (JSON.parse(r.body).operations??[]).some((o:{taskId?:string})=>o.taskId===source.taskId)))throw Error('offline_pending_batch_reconciliation_required');
            const online=await tx.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=?',`t05a-field:${owner.actor}:${copy.projectId}:${source.taskId}`);guard();
            if(online){const c=JSON.parse(online.payload);if(!['confirmed','rejected'].includes(c.phase)||c.readbackStatus!==200)throw Error('offline_online_command_reconciliation_required');}
          }else if(copy.proof.previousSnapshotIntentId)throw Error('offline_snapshot_source_mismatch');
        }
        for(const taskId of fieldStartTasks(copy)){
          if(records.some(r=>r.projectId===copy.projectId&&fieldStartTasks(r).includes(taskId)))throw Error('offline_existing_intent_reconciliation_required');
          const online=await tx.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=?',`t05a-field:${copy.identity.actor}:${copy.projectId}:${taskId}`);guard();
          if(online){const command=JSON.parse(online.payload);if(!['confirmed','rejected'].includes(command.phase)||command.readbackStatus!==200)throw Error('offline_online_command_reconciliation_required');}
        }
        if(copy.proof.kind==='signed-crew-capture-v3-batch'){
          const regId=String(copy.proof.registrationId??'');
          if(copy.path!==`/projects/${copy.projectId}/offline/sync`||!guid(regId))throw Error('offline_capture_v3_source_invalid');
          if(records.some(r=>r.projectId===copy.projectId&&r.proof.kind==='revocation'&&r.proof.registrationId===regId))
            throw Error('offline_device_revocation_requires_online_check');
          const ops=(JSON.parse(copy.body) as {operations?:OfflineRecord[]}).operations;
          if(!Array.isArray(ops)||ops.length<1||ops.length>1000)throw Error('offline_capture_v3_source_invalid');
          const nextOrigins=new Set<string>(),nextCaptures=new Set<string>();
          for(const op of ops){
            const oid=String(op.originId??''),cid=String((op.crewCapture as {captureOriginId?:unknown}|undefined)?.captureOriginId??'');
            if(op.schemaVersion!==3||op.kind!=='CREW_TASK_CAPTURE'||!guid(oid)||!guid(cid)||nextOrigins.has(oid)||nextCaptures.has(cid))
              throw Error('offline_capture_v3_source_invalid');
            nextOrigins.add(oid);nextCaptures.add(cid);
          }
          for(const r of records){
            if(r.projectId!==copy.projectId||r.proof.kind!=='signed-crew-capture-v3-batch')continue;
            const prevOps=(JSON.parse(r.body) as {operations?:OfflineRecord[]}).operations??[];
            for(const prev of prevOps){
              const prevCid=String((prev.crewCapture as {captureOriginId?:unknown}|undefined)?.captureOriginId??'');
              if(nextOrigins.has(String(prev.originId??''))||nextCaptures.has(prevCid))
                throw Error('offline_capture_v3_duplicate_pending');
            }
          }
          for(const op of ops){
            const srcRow=await tx.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',r4SourceRowId(prefix,copy.projectId,String(op.taskId)),R4_SOURCE_KIND);
            guard();
            if(!srcRow)throw Error('offline_r4_source_required');
            const src=decodeR4TaskSource(srcRow.payload);
            const confirmedReg=records.some(r=>r.projectId===copy.projectId&&r.phase==='RECONCILED'&&r.proof.kind==='session-confirm'&&sameQueueIdentity(r.identity,owner)&&r.proof.registrationId===src.deviceRegistrationId);
            if(src.ownerScope!==owner.scope&&!confirmedReg)throw Error('offline_session_changed');
            if(src.state!=='ACCEPTED')throw Error('offline_capture_v3_task_not_accepted');
            if(src.acceptedAt===null||Date.parse(src.acceptedAt)<=DEFAULT_EPOCH_MS)throw Error('offline_capture_v3_accepted_at_required');
            const cap=op.crewCapture as {revisionId?:unknown;timeAnchorId?:unknown;round?:unknown;capturedAt?:unknown};
            if(Date.parse(String(cap.capturedAt??''))<Date.parse(src.acceptedAt))throw Error('offline_capture_v3_captured_before_accept');
            if(src.projectId!==copy.projectId||src.taskId!==op.taskId||src.assignmentId!==op.assignmentId||
              src.snapshotId!==op.snapshotId||src.taskVersion!==op.taskVersion||
              src.deviceRegistrationId!==regId||src.deviceId!==op.sourceDeviceId||
              src.revisionId!==cap.revisionId||src.timeAnchorId!==cap.timeAnchorId||src.round!==cap.round)
              throw Error('offline_capture_v3_source_invalid');
          }
        }
        if(copy.proof.kind==='signed-field-batch'){
          if(copy.proof.fastTrackP1===true&&!p1BatchParts(parseOfflineAttachedPreservingDecimals(copy.body).operations as OfflineRecord[]))
            throw Error('fast_track_offline_batch_invalid');
          const repairOperations=new Set<string>();
          for(const op of JSON.parse(copy.body).operations??[]){
            // This bootstrap deliberately has no local assessment lineage. Check
            // the exclusion under the same lock as INSERT, including older sessions.
            if(copy.proof.serverAssessmentOnly===true){
              if(op.kind!=='REPAIR_EXECUTION_START')throw Error('repair_assessment_source_changed');
              if(records.some(r=>r.projectId===copy.projectId&&r.proof.kind==='signed-field-batch'&&
                (JSON.parse(r.body).operations??[]).some((old:{kind?:string;taskId?:string})=>
                  old.kind==='REPAIR_ASSESSMENT'&&old.taskId===op.taskId)))throw Error('repair_assessment_source_changed');
              const drafts=await tx.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind=?','T05B_FIELD');guard();
              if(drafts.some(row=>{const d=JSON.parse(row.payload);return d.actor===owner.actor&&d.environment===owner.environment&&
                d.projectId===copy.projectId&&d.taskId===op.taskId;}))throw Error('repair_assessment_source_changed');
            }
            if(['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'].includes(op.kind)){
              const drafts=await tx.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind=?','T05B_FIELD');guard();
              for(const row of drafts){
                const d=JSON.parse(row.payload) as FieldDraft;
                if(d.actor!==owner.actor||d.environment!==owner.environment||d.projectId!==copy.projectId||d.taskId!==op.taskId||!d.offlineRepair)continue;
                const chain=d.offlineRepair.operations,actual=(parseOfflineAttachedPreservingDecimals(copy.body).operations as OfflineRecord[]).filter(v=>v.taskId===d.taskId);
                const p1=d.offlineRepair.fastTrackP1;
                const retained=p1?[...(d.offlineStart?.operations??[]),...chain]:chain;
                const signed=p1?actual.slice(0,-1):actual;
                if(d.scope!==owner.scope||!normalOfflineFinish(d)||retained.length!==signed.length||
                  !!p1!==(copy.proof.fastTrackP1===true)||!!d.offlineRepair.fastTrack!==(copy.proof.fastTrackDossier===true)||
                  !retained.every((v,i)=>serializeOfflineOperation(v)===serializeOfflineOperation(signed[i])))
                  throw Error('normal_offline_source_changed');
              }
              const operationKey=JSON.stringify([op.kind,op.taskId,op.repair?.resourceId]);
              if(repairOperations.has(operationKey))throw Error('repair_signed_command_pending');
              repairOperations.add(operationKey);
              // An explicit signed FastTrack FINISH can extend a confirmed online START.
              // Serialize this check with the online journal so competing FINISH commands cannot both prepare.
              const online = await readRepairJournalRows(tx, {
                actor: owner.actor, environment: owner.environment, scope: owner.scope,
                projectId: copy.projectId, taskId: op.taskId,
              }, guard);
              const related = online.filter(row => row.identity.itemId === op.repair?.resourceId);
              if (related.length) {
                const snapshot = records.find(row => row.projectId === copy.projectId && row.phase === 'RECONCILED' &&
                  row.proof.kind === 'snapshot' && sameOfflinePartition(row.identity, owner) &&
                  (row.receipt as {id?: string})?.id === op.snapshotId);
                const repair = (snapshot?.receipt as {snapshot?: {repair?: Record<string,unknown>}})?.snapshot?.repair;
                const active = related.filter(row => !row.rejectionResolved);
                const activeStart = active.find(row => row.operation === 'start');
                const start = repair && activeStart && confirmedOnlineFastTrackStart(active, {
                  ...activeStart.identity, scope: owner.scope,
                }, repair);
                if (op.kind !== 'REPAIR_EXECUTION_FINISH' || !snapshot || !repair || !start ||
                  !signedRepairSnapshotMatches(snapshot.receipt as Record<string,unknown>, op, copy.proof.registrationId, start.identity) ||
                  repair.state !== 'InProgress' || repair.currentExecutionFinishId != null ||
                  repair.itemVersion !== start.receipt?.itemVersion || op.repair?.finish?.executionStartId !== repair.currentExecutionStartId)
                  throw Error('repair_online_history_reconciliation_required');
              }
              if(records.some(r=>r.projectId===copy.projectId&&r.proof.kind==='signed-field-batch'&&
                (JSON.parse(r.body).operations??[]).some((old:{kind?:string;taskId?:string;repair?:{resourceId?:string}})=>
                  old.kind===op.kind&&old.taskId===op.taskId&&old.repair?.resourceId===op.repair?.resourceId)))throw Error('repair_signed_command_pending');
            }
            if(op.kind==='FIELD_SUBMISSION'){
              if(records.some(r=>containsSubmission(r,copy.projectId,op.taskId)))throw Error('field_submission_pending');
              const drafts=await tx.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind=?','T05B_FIELD');guard();
              // Do not adopt an online root/revision or an uncertain historical command.
              if(drafts.some(row=>{const d=JSON.parse(row.payload);return d.actor===owner.actor&&d.environment===owner.environment&&
                d.projectId===copy.projectId&&d.taskId===op.taskId&&d.command;}))throw Error('field_submission_pending');
            }
            const localEvidence=(op.fieldSubmission?.evidence??op.repair?.assessment?.evidence??[]).filter((e:{fileId?:string|null})=>e.fileId==null);
            if(localEvidence.length){
              const drafts=await tx.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind=?','T05B_FIELD');guard();
              const candidates=drafts.map(row=>JSON.parse(row.payload) as FieldDraft).filter(d=>d.actor===owner.actor&&d.environment===owner.environment&&
                d.scope===owner.scope&&d.projectId===copy.projectId&&d.taskId===op.taskId);
              if(!candidates.some(d=>localEvidence.every((e:{captureOriginId:string;purpose:string;mediaType:string;checksumSha256:string;sizeBytes?:number})=>
                d.captures.some(c=>c.id===e.captureOriginId&&!c.cancelState&&c.uri&&c.vault&&c.localOnly===true&&!c.upload&&!c.uploadAttempt&&
                  c.purpose===e.purpose&&c.mediaType===e.mediaType&&c.checksum===e.checksumSha256&&(e.sizeBytes==null||c.size===e.sizeBytes)))))throw Error('field_signed_capture_locked');
            }
            const confirmedSnapshots=new Set(records.filter(r=>r.projectId===copy.projectId&&r.phase==='RECONCILED'&&r.proof.kind==='session-confirm'&&sameQueueIdentity(r.identity,owner))
              .flatMap(r=>Array.isArray(r.proof.snapshotIds)?r.proof.snapshotIds.map(String):[]));
            const head=records.filter(r=>r.projectId===copy.projectId&&r.proof.kind==='snapshot'&&JSON.parse(r.body).taskId===op.taskId).at(-1);
            if(head&&(head.phase!=='RECONCILED'||(!sameQueueIdentity(head.identity,owner)&&!(sameOfflinePartition(head.identity,owner)&&confirmedSnapshots.has(head.id)))||(head.receipt as {id?:string})?.id!==op.snapshotId))throw Error('offline_current_snapshot_required');
          }
        }
        // Serialize safety writes per measure inside the durable transaction, including older sessions.
        if(copy.proof.kind==='safety'&&records.some(r=>r.proof.kind==='safety'&&
          (r.proof.resource as {measureId?:string})?.measureId===(copy.proof.resource as {measureId?:string})?.measureId&&
          !['RECONCILED','REJECTED','CONFLICT'].includes(r.phase)))throw Error('safety_pending_command');
        if(copy.proof.kind==='review-request'&&records.some(r=>r.proof.kind==='review-request'&&
          (r.proof.resource as {itemId?:string})?.itemId===(copy.proof.resource as {itemId?:string})?.itemId&&
          !['RECONCILED','REJECTED','CONFLICT'].includes(r.phase)))throw Error('review_pending_command');
        const assertAuthority=await beforeInsert?.(tx);guard();assertAuthority?.();
        const now=new Date().toISOString();
        await tx.runAsync('INSERT INTO local_draft (id,kind,payload,created_at,updated_at) VALUES (?,?,?,?,?)',prefix+copy.id,KIND,JSON.stringify(result),now,now);guard();assertAuthority?.();
      });guard();publishQueueChange(result);return result;
    },
    async confirmSession(intent:OfflineIntent,deviceReceipt:unknown,
      work?: { bundle: CrewR4WorkSourceBundle; assertCurrent: () => void }):Promise<OfflineJournalRecord> {
      guard();const copy=immutable(intent);
      if(!sameQueueIdentity(copy.identity,owner)||copy.proof.kind!=='session-confirm')throw Error('offline_session_changed');
      let saved!:OfflineJournalRecord;
      await db.withExclusiveTransactionAsync(async tx=>{
        guard();const records=await rows(tx);
        if (work) {
          const source = await readR4WorkConfirmationSource(tx, work.bundle);
          work.assertCurrent();
          if (source.projectId !== copy.projectId || source.deviceRegistrationId !== copy.proof.registrationId) {
            throw Error('offline_r4_source_required');
          }
        }
        if(records.some(r=>r.projectId===copy.projectId&&r.proof.kind==='revocation'&&r.proof.registrationId===copy.proof.registrationId))throw Error('offline_device_revocation_requires_online_check');
        const existing=records.find(r=>r.projectId===copy.projectId&&r.phase==='RECONCILED'&&r.proof.kind==='session-confirm'&&
          sameQueueIdentity(r.identity,owner)&&r.proof.registrationId===copy.proof.registrationId);
        const latestByTask=new Map<string,string>();
        for(const r of records){
          if(r.projectId===copy.projectId&&r.phase==='RECONCILED'&&r.proof.kind==='snapshot'){
            const body=JSON.parse(r.body) as {taskId?:string;deviceRegistrationId?:string};
            if(body.deviceRegistrationId===copy.proof.registrationId&&body.taskId)latestByTask.set(body.taskId,r.id);
          }
        }
        const activeHeadIds=new Set(latestByTask.values());
        const revokedIds=new Set(Array.isArray(copy.proof.revokedSnapshotIds)?copy.proof.revokedSnapshotIds.map(String):[]);
        const retainedIds=(Array.isArray(existing?.proof.snapshotIds)?existing.proof.snapshotIds.map(String):[])
          .filter(id=>activeHeadIds.has(id)&&!revokedIds.has(id));
        const copyIds=(Array.isArray(copy.proof.snapshotIds)?copy.proof.snapshotIds.map(String):[])
          .filter(id=>activeHeadIds.has(id)&&!revokedIds.has(id));
        const mergedIds=[...new Set([...retainedIds,...copyIds])];
        const nextIntent=existing?{...existing,body:JSON.stringify({registrationId:copy.proof.registrationId,confirmedScope:owner.scope,snapshotIds:mergedIds}),
          proof:{kind:'session-confirm',registrationId:copy.proof.registrationId,confirmedScope:owner.scope,snapshotIds:mergedIds}}:
          {...copy,body:JSON.stringify({registrationId:copy.proof.registrationId,confirmedScope:owner.scope,snapshotIds:mergedIds}),
          proof:{kind:'session-confirm',registrationId:copy.proof.registrationId,confirmedScope:owner.scope,snapshotIds:mergedIds}};
        saved=decode(JSON.stringify({...nextIntent,schema:1,phase:'RECONCILED',receipt:deviceReceipt}));
        const now=new Date().toISOString();
        if(existing){
          const res=await tx.runAsync('UPDATE local_draft SET payload=?,updated_at=? WHERE id=? AND kind=? AND payload=?',JSON.stringify(saved),now,prefix+existing.id,KIND,JSON.stringify(existing));
          guard();work?.assertCurrent();if(res.changes!==1)throw Error('offline_journal_cas_failed');
        }else{
          await tx.runAsync('INSERT INTO local_draft (id,kind,payload,created_at,updated_at) VALUES (?,?,?,?,?)',prefix+saved.id,KIND,JSON.stringify(saved),now,now);guard();work?.assertCurrent();
        }
      });guard();publishQueueChange(saved);return saved;
    },
    transition:(old:OfflineJournalRecord,phase:OfflinePhase,receipt?:unknown)=>transitionRecord(old,phase,receipt),
    // Dedicated recovery only; ordinary dispatch authority remains unchanged.
    transitionDeviceRecovery:(old:OfflineJournalRecord,phase:OfflinePhase,binding:DeviceRecoveryBinding,receipt?:unknown)=>transitionRecord(old,phase,receipt,binding),
    async saveR4TaskSource(source: Omit<CrewR4VerifiedSource, 'ownerScope'>): Promise<CrewR4VerifiedSource> {
      guard();
      const next = decodeR4TaskSource(JSON.stringify({ ...source, ownerScope: owner.scope }));
      const rowId = r4SourceRowId(prefix, next.projectId, next.taskId);
      await db.withExclusiveTransactionAsync(async tx => {
        guard();
        const records = await rows(tx);
        if (records.some(r => r.projectId === next.projectId && r.proof.kind === 'revocation' && r.proof.registrationId === next.deviceRegistrationId))
          throw Error('offline_device_revocation_requires_online_check');
        const existingRow = await tx.getFirstAsync<{ payload: string }>('SELECT payload FROM local_draft WHERE id=? AND kind=?', rowId, R4_SOURCE_KIND);
        guard();
        if (existingRow) {
          const prev = decodeR4TaskSource(existingRow.payload);
          if (prev.assignmentId === next.assignmentId) {
            if (next.round < prev.round) throw Error('offline_r4_source_stale_round');
            if (next.round === prev.round) {
              const prevVer = decodeTaskVersionBigEndian(prev.taskVersion);
              const nextVer = decodeTaskVersionBigEndian(next.taskVersion);
              if (nextVer < prevVer) throw Error('offline_r4_source_stale_version');
              if (nextVer === prevVer && !sameR4BusinessFacts(prev, next))
                throw Error('offline_r4_source_version_conflict');
              if ((prev.state === 'SUBMITTED' && next.state === 'ACCEPTED') ||
                  (prev.state === 'COMPLETED' && next.state !== 'COMPLETED'))
                throw Error('offline_r4_source_state_regression');
            }
          }
          const res = await tx.runAsync('UPDATE local_draft SET payload=?,updated_at=? WHERE id=? AND kind=? AND payload=?',
            JSON.stringify(next), new Date().toISOString(), rowId, R4_SOURCE_KIND, existingRow.payload);
          guard();
          if (res.changes !== 1) throw Error('offline_journal_cas_failed');
        } else {
          const now = new Date().toISOString();
          await tx.runAsync('INSERT INTO local_draft (id,kind,payload,created_at,updated_at) VALUES (?,?,?,?,?)',
            rowId, R4_SOURCE_KIND, JSON.stringify(next), now, now);
          guard();
        }
      });
      guard();
      return next;
    },
    async readR4TaskSource(projectId: string, taskId: string): Promise<CrewR4VerifiedSource | null> {
      const src = await readR4Source(db, projectId, taskId);
      if (!src) return null;
      const records = await rows(db);
      assertR4DeviceNotRevoked(records, src);
      const confirmedReg = records.some(r => r.projectId === projectId && r.phase === 'RECONCILED' &&
        r.proof.kind === 'session-confirm' && sameQueueIdentity(r.identity, owner) && r.proof.registrationId === src.deviceRegistrationId);
      if (src.ownerScope !== owner.scope && !confirmedReg) throw Error('offline_session_changed');
      return src;
    },
    // Confirmation may inspect the bound registration ID across sessions. Signing still uses the guarded source read.
    async readR4WorkRegistrationForConfirmation(bundle: CrewR4WorkSourceBundle): Promise<string> {
      const source = await readR4WorkConfirmationSource(db, bundle);
      assertR4DeviceNotRevoked(await rows(db), source);
      return source.deviceRegistrationId;
    },
  };
}
