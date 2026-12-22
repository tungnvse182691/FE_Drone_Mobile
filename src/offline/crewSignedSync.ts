import type { QueueIdentity } from './upload-queue';
import { crewReadGuard } from '../api/crewSafetyWorkflow';
import { getFieldInspectionTaskDetailReal, getFieldSubmissionDetailReal, validateCrewTaskDetail, type FieldSubmissionInput } from '../api/crewApi';
import { validateFieldVisitReadback } from '../api/crewFieldReadback';
import { fastTrackExpiryCheckpoint, openOfflineJournal, sameOfflinePartition, type OfflineJournalRecord, type VerifiedOfflineItem, type OfflinePrepareGuard } from '../api/crewOfflineJournal';
import { canonicalOfflineAttached, canonicalOfflineManifest, describeOfflineOperation, validateNewOfflineOperation, type OfflineRecord, type Sha256 } from '../api/crewOfflineProtocol';
import { offlineP1363 } from '../api/crewOfflineCrypto';
import { dispatchOfflineIntent, readOfflineResource, validateDevice, validateSnapshot, validateRepairSnapshot, validateBatch, offlineProjectPath, requireOfflineNativeAcceptance,
  type DeviceRegistration, type SourceSnapshot, type OfflineBatchReceipt, type OfflineItemReceipt } from '../api/crewOfflineWorkflow';
import { inspectOfflineDevice, deviceBinding, readLocalOfflineSources, crewOfflineNative } from '../api/crewOfflineDevice';
import { uuidv4 } from '../utils/uuid';
import { fastTrackP1Authority, hasFastTrackP1Snapshot, p1BatchParts } from '../api/crewFastTrackP1Contract';

/** Explicit Sync action. Reload durable state; stale screen data never supplies
 * new bytes/key. After process death, inspect origins before exact replay.
 */
export type SignedSyncStage=import('../api/crewFieldDraft').FieldUploadStage|'assignment'|'batch_receipt'|'reconcile';
export async function sendSignedFieldIntent(record:OfflineJournalRecord,authority:QueueIdentity=record.identity,onStage?:(stage:SignedSyncStage)=>void,recheckExpiry=false):Promise<OfflineJournalRecord> {
  if(authority!==record.identity&&!sameOfflinePartition(record.identity,authority))throw Error('offline_session_changed');
  crewReadGuard(authority);
  if(record.proof.kind!=='signed-field-batch'||record.path!==offlineProjectPath(record.projectId)+'/sync')throw Error('offline_batch_source_required');
  const journal=await openOfflineJournal(authority),rows=await journal.list();crewReadGuard(authority);
  let current=rows.find(r=>r.id===record.id);
  if(!current||current.body!==record.body||current.key!==record.key||current.path!==record.path||
    JSON.stringify(current.proof)!==JSON.stringify(record.proof))throw Error('offline_batch_source_changed');
  crewReadGuard(authority);
  if(current.phase==='RECONCILED')return current;
  if(recheckExpiry && current.phase==='RECEIVED'){
    onStage?.('reconcile');
    current=await reconcileSignedBatch(current,authority);crewReadGuard(authority);
    if(current.phase==='RECONCILED')return current;
    const checkpoint=fastTrackExpiryCheckpoint(current);
    if(!checkpoint)throw Error('offline_terminal_batch_retained');
    const original=current;
    const start=sourceDescriptors(original).find(op=>op.originId===checkpoint.originId)!;
    const actual=await readOfflineResource<OfflineItemReceipt>(authority,original.projectId,'origins',checkpoint.originId);
    const admission=actual.admission;
    if(!terminal(actual,start)||actual.state!==checkpoint.state||actual.code!==checkpoint.code||
      !admission||
      admission.originId!==start.originId||admission.projectId!==original.projectId||admission.batchId!==checkpoint.serverBatchId||
      admission.sourceBatchId!==original.proof.sourceBatchId||admission.sourceDeviceRegistrationId!==original.proof.registrationId||
      admission.taskId!==start.taskId||admission.assignmentId!==start.assignmentId||admission.snapshotId!==start.snapshotId||
      admission.originalActorId!==authority.actor||admission.currentImporterId!==authority.actor||admission.grantId!==null)
      throw Error('offline_origin_readback_mismatch');
    const task=await getFieldInspectionTaskDetailReal(original.projectId,admission.taskId);crewReadGuard(authority);
    validateCrewTaskDetail(task.data,task.etag,original.projectId,admission.taskId,authority.actor);
    const ctx=task.data.repairContext;
    if(task.data.mode!=='CONDITIONAL_FT'||ctx?.mode!=='FAST_TRACK'||ctx.status!=='Assigned'||
      task.data.status!=='InProgress'||task.data.assignmentId!==admission.assignmentId)throw Error('field_assignment_changed');
    const binding={taskId:admission.taskId,assignmentId:admission.assignmentId,packageId:ctx.packageId,itemId:ctx.itemId,bindingId:ctx.bindingId};
    const received=await dispatchSigned(original,authority,onStage,{originId:checkpoint.originId,binding});
    return continueReceivedBatch(received,authority,onStage);
  }
  if(current.phase==='RECEIVED')return continueReceivedBatch(current,authority,onStage);
  if(['IN_FLIGHT','UNKNOWN_OUTCOME'].includes(current.phase)){
    onStage?.('reconcile');current=await recoverSignedOrigins(current,authority);crewReadGuard(authority);
    if(current.phase==='IN_FLIGHT')current=await journal.transition(current,'UNKNOWN_OUTCOME');
  }
  if(!['PREPARED','UNKNOWN_OUTCOME'].includes(current.phase))throw Error('offline_batch_source_phase_invalid');
  const sending=current;
  const received=await dispatchSigned(sending,authority,onStage);crewReadGuard(authority);
  return continueReceivedBatch(received,authority,onStage);
}

function dispatchSigned(record: OfflineJournalRecord, owner: QueueIdentity, onStage?: (stage: SignedSyncStage) => void,
  replay?: Parameters<typeof dispatchOfflineIntent>[3]) {
  onStage?.('assignment');
  return dispatchOfflineIntent(record, owner, () => assertSignedAssignments(record, owner), replay,
    () => onStage?.('batch_receipt'));
}

async function continueReceivedBatch(record:OfflineJournalRecord,authority:QueueIdentity=record.identity,onStage?:(stage:SignedSyncStage)=>void):Promise<OfflineJournalRecord> {
  onStage?.('reconcile');
  const reconciled=await reconcileSignedBatch(record,authority);crewReadGuard(authority);
  if(reconciled.phase==='RECONCILED')return reconciled;
  const items=(reconciled.receipt as OfflineBatchReceipt).items;
  // Conflicts, stale snapshots and rejected members are never blindly replayed.
  const pending=items.filter(i=>!reconciled.terminalItems?.some(t=>t.originId===i.originId)&&!reconciled.verifiedItems?.some(v=>v.originId===i.originId)&&
    !i.durableAcknowledgment&&i.state==='PENDING_DEPENDENCY'&&['evidence_upload_required','evidence_verification_pending'].includes(i.code??''));
  if(!pending.length)return reconciled;
  await requireOfflineNativeAcceptance(authority);crewReadGuard(authority);
  await (await import('../api/crewOfflineAdmission')).resumeSignedEvidence(reconciled,authority,onStage);crewReadGuard(authority);
  // Independent pending media may progress, but a mixed terminal packet is never POSTed blindly.
  if(reconciled.terminalItems?.length||items.some(i=>!i.durableAcknowledgment&&i.state!=='PENDING_DEPENDENCY'))return reconciled;
  // The original journal row still owns body/signature/key. Transport only changed
  // capture mapping and upload state, so dispatch exactly these persisted bytes.
  const received=await dispatchSigned(reconciled,authority,onStage);crewReadGuard(authority);
  onStage?.('reconcile');return reconcileSignedBatch(received,authority);
}

function snapshotOperations(input:OfflineRecord[]):OfflineRecord[] {
  let budget=100000;const seen=new Set<object>();
  const copy=(v:unknown,depth:number):unknown=>{
    if(--budget<0||depth>64)throw Error('offline_input_bound');
    if(v===null||v===undefined||['string','boolean'].includes(typeof v))return v;
    if(typeof v==='number'){if(!Number.isFinite(v))throw Error('offline_number_invalid');return v;}
    if(typeof v!=='object'||seen.has(v))throw Error('offline_input_invalid');seen.add(v);
    const result=Array.isArray(v)?v.map(x=>copy(x,depth+1)):Object.fromEntries(Object.entries(v).map(([k,x])=>[k,copy(x,depth+1)]));
    seen.delete(v);return result;
  };
  return copy(input,0) as OfflineRecord[];
}

/** No legacy queue/T06 journal conversion. FIELD remains an independently bounded capability. */
export function prepareSignedRepairBatch(identity:QueueIdentity,projectId:string,registrationId:string,input:OfflineRecord[],sha:Sha256,beforePersist?:()=>Promise<void>,serverAssessmentOnly=false,persistenceGuard?:OfflinePrepareGuard,fastTrackDossier=false) {
  return prepareSignedBatch(identity,projectId,registrationId,input,sha,true,beforePersist,serverAssessmentOnly,persistenceGuard,fastTrackDossier);
}
export function prepareSignedFieldBatch(identity:QueueIdentity,projectId:string,registrationId:string,input:OfflineRecord[],sha:Sha256) {
  return prepareSignedBatch(identity,projectId,registrationId,input,sha,false);
}
export function prepareSignedFastTrackP1Batch(identity:QueueIdentity,projectId:string,registrationId:string,input:OfflineRecord[],sha:Sha256,persistenceGuard:OfflinePrepareGuard) {
  return prepareSignedBatch(identity,projectId,registrationId,input,sha,true,undefined,false,persistenceGuard,false,true);
}
async function prepareSignedBatch(identity:QueueIdentity,projectId:string,registrationId:string,input:OfflineRecord[],sha:Sha256,repairMode:boolean,beforePersist?:()=>Promise<void>,serverAssessmentOnly=false,persistenceGuard?:OfflinePrepareGuard,fastTrackDossier=false,fastTrackP1=false) {
  const offlineNative=crewOfflineNative(identity);
  crewReadGuard(identity);
  if(!offlineNative||input.length<1||input.length>1000)throw Error('offline_batch_invalid');
  // Freeze caller input before the first await; lexical decimals remain strings in their wrapper.
  const operations=snapshotOperations(input);
  if(fastTrackP1&&!p1BatchParts(operations))throw Error('fast_track_offline_batch_invalid');
  operations.forEach(validateNewOfflineOperation);
  const probe=await inspectOfflineDevice(identity);
  await requireOfflineNativeAcceptance(identity,probe.capability);crewReadGuard(identity);
  if(!probe.deviceId)throw Error('BLOCKED_NATIVE');
  const local=await readLocalOfflineSources(identity,projectId,registrationId,probe.deviceId);crewReadGuard(identity);
  const device=local.device;
  validateDevice(device,identity,registrationId,probe.deviceId);
  const binding=deviceBinding(identity,probe.deviceId),keys=await offlineNative.publicKeys(binding);crewReadGuard(identity);
  if(keys.signingPublicKey!==device.signingPublicKey||keys.encryptionPublicKey!==device.encryptionPublicKey)throw Error('offline_key_mismatch');
  const descriptors:OfflineRecord[]=[];
  for(const o of operations) {
    if(!(repairMode?['FIELD_ACCEPT','FIELD_START','REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH',...(fastTrackP1?['FIELD_SUBMISSION']:[])]:['FIELD_ACCEPT','FIELD_START','FIELD_SUBMISSION']).includes(String(o.kind))||o.originalActorId!==identity.actor||o.sourceDeviceId!==probe.deviceId)throw Error('offline_operation_source_invalid');
    const snapshot=local.snapshots.find(s=>s.id===o.snapshotId);
    if(!snapshot)throw Error('offline_verified_snapshot_not_downloaded');
    validateSnapshot(snapshot,identity,{id:String(o.snapshotId),taskId:String(o.taskId),assignmentId:String(o.assignmentId),deviceRegistrationId:registrationId,taskVersion:String(o.taskVersion)});
    if(repairMode) {
      validateRepairSnapshot(snapshot,identity,(o.repair as OfflineRecord|null)?.resourceId);
      if(hasFastTrackP1Snapshot(snapshot)!==fastTrackP1)throw Error('fast_track_offline_authority_invalid');
      if(fastTrackP1)fastTrackP1Authority(snapshot,projectId,identity.actor);
    }
    else if((snapshot.snapshot as OfflineRecord)?.repair!=null)throw Error('offline_repair_snapshot_source_required');
    descriptors.push(await describeOfflineOperation(o,sha));crewReadGuard(identity);
  }
  const batchId=uuidv4(),manifest=canonicalOfflineManifest(projectId,batchId,registrationId,descriptors);
  const signature=await offlineNative.signManifest(binding,manifest);crewReadGuard(identity);offlineP1363(signature);
  if(!await offlineNative.verifyManifest(device.signingPublicKey,manifest,signature))throw Error('offline_signature_self_verify_failed');
  crewReadGuard(identity);
  const body=await canonicalOfflineAttached(batchId,registrationId,operations,signature,sha);crewReadGuard(identity);
  const journal=await openOfflineJournal(identity);
  await beforePersist?.();crewReadGuard(identity);
  return journal.prepare({id:uuidv4(),identity,projectId,path:offlineProjectPath(projectId)+'/sync',key:uuidv4(),body,
    proof:{kind:'signed-field-batch',sourceBatchId:batchId,registrationId,deviceId:probe.deviceId,manifest,descriptors,
      ...(fastTrackDossier?{fastTrackDossier:true}:{}),
      ...(fastTrackP1?{fastTrackP1:true}:{}),
      ...(serverAssessmentOnly?{serverAssessmentOnly:true}:{}),
      ...(operations.filter(o=>o.kind==='FIELD_START').length===1
        ?{fieldStartTaskId:operations.find(o=>o.kind==='FIELD_START')!.taskId}:{} )}},persistenceGuard);
}

/** HTTP200 and even a durable POST receipt are not a verified batch. GET115 must agree per item. */
export function matchBatchReadback(record:OfflineJournalRecord,readback:OfflineBatchReceipt):boolean {
  const received=record.receipt as OfflineBatchReceipt;validateBatch(received);validateBatch(readback);
  const expected=record.proof.descriptors as OfflineRecord[];
  if(!Array.isArray(expected)||readback.batchId!==received.batchId||expected.length!==readback.items.length||received.items.length!==expected.length)return false;
  return expected.every(d=>{
    const a=received.items.find(i=>i.originId===d.originId),b=readback.items.find(i=>i.originId===d.originId);
    return !!a&&!!b&&a.kind===d.kind&&b.kind===d.kind&&a.durableAcknowledgment&&b.durableAcknowledgment&&
      ['COMMITTED','REPLAYED'].includes(a.state)&&['COMMITTED','REPLAYED'].includes(b.state)&&
      a.effectId===d.effectId&&b.effectId===d.effectId&&resourceId(a.canonicalOriginId)&&a.canonicalOriginId===b.canonicalOriginId;
  });
}
export async function reconcileSignedBatch(record:OfflineJournalRecord,authority:QueueIdentity=record.identity):Promise<OfflineJournalRecord> {
  if(authority!==record.identity&&!sameOfflinePartition(record.identity,authority))throw Error('offline_session_changed');
  crewReadGuard(authority);
  if(record.phase!=='RECEIVED'||record.path!==offlineProjectPath(record.projectId)+'/sync'||record.proof.kind!=='signed-field-batch')throw Error('offline_batch_receipt_required');
  const received=record.receipt as OfflineBatchReceipt;validateBatch(received);
  const expected=sourceDescriptors(record);
  // One shared budget for the whole NORMAL receipt. Never repeat a mutation
  // or a checkpoint, and don't stack retries on top of the HTTP client's.
  const normalKinds = ['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'];
  const normal = !record.proof.fastTrackP1 && !record.proof.fastTrackDossier && expected.length===normalKinds.length &&
    expected.every((d,index)=>d.kind===normalKinds[index] && resourceId(d.taskId) && d.taskId===expected[0].taskId);
  const delays = normal && !record.terminalItems?.length ? [1000, 2500] : [];
  async function read<T>(kind:'batches'|'origins', id:string, pending?:(value:T)=>boolean):Promise<T> {
    for (;;) {
      crewReadGuard(authority);
      try {
        const value=await readOfflineResource<T>(authority,record.projectId,kind,id);
        crewReadGuard(authority);
        if(!delays.length || !pending?.(value))return value;
      } catch(error) {
        const e=error as {code?:string;config?:{__transportRetries?:number};response?:{status?:number;data?:{retryable?:boolean};headers?:Record<string,unknown>}};
        const status=e?.response?.status;
        if(!delays.length || e?.config?.__transportRetries || e?.response?.data?.retryable===false ||
          e?.response?.headers?.['retry-after'] || !(status===undefined
            ? ['ERR_NETWORK','ETIMEDOUT','ECONNABORTED'].includes(e?.code??'')
            : [408,502,503,504].includes(status)))throw error;
      }
      await new Promise<void>(resolve=>setTimeout(resolve,delays.shift()!));
    }
  }
  function checkBatch(batch:OfflineBatchReceipt) {
    validateBatch(batch);
    if(batch.batchId!==received.batchId || batch.items.length!==expected.length || received.items.length!==expected.length)
      throw Error('offline_batch_readback_mismatch');
  }
  const readback=await read<OfflineBatchReceipt>('batches',received.batchId,batch=>{
    checkBatch(batch);
    return batch.items.some(i=>i.state==='PENDING_DEPENDENCY') && expected.every(d=>{
      const a=received.items.find(i=>i.originId===d.originId), b=batch.items.find(i=>i.originId===d.originId);
      if(!a||!b||a.kind!==d.kind||b.kind!==d.kind)return false;
      if(durable(b,d))return durable(a,d) ? a.canonicalOriginId===b.canonicalOriginId : a.state==='PENDING_DEPENDENCY'&&!a.durableAcknowledgment;
      return a.state==='PENDING_DEPENDENCY' && !a.durableAcknowledgment && b.state==='PENDING_DEPENDENCY' &&
        !b.durableAcknowledgment && b.effectId===null && b.canonicalOriginId===null &&
        ['not_processed','dependency_not_committed','evidence_verification_pending'].includes(b.code??'');
    });
  });
  checkBatch(readback);
  const journal=await openOfflineJournal(authority);
  let next=record,verifiedCount=0;
  for(const d of expected){
    const a=received.items.find(i=>i.originId===d.originId),b=readback.items.find(i=>i.originId===d.originId);
    if(!a||!b||a.kind!==d.kind||b.kind!==d.kind)throw Error('offline_batch_readback_mismatch');
    if((a.effectId!==null&&a.effectId!==d.effectId)||(b.effectId!==null&&b.effectId!==d.effectId))throw Error('offline_batch_readback_mismatch');
    // A POST may precede evidence verification. Its pending fact is immutable,
    // but authenticated batch + origin GET can prove the later committed result.
    // Retain conflicts/stale members and never replace an earlier positive fact.
    const wasDurable=durable(a,d);
    if((a.durableAcknowledgment||['COMMITTED','REPLAYED'].includes(a.state))&&!wasDurable)throw Error('offline_batch_readback_mismatch');
    if(!wasDurable&&['PENDING_DEPENDENCY','REJECTED','CONFLICT','STALE_SNAPSHOT'].includes(a.state)&&terminal(b,d)){
      if(a.state!=='PENDING_DEPENDENCY'&&(a.state!==b.state||a.code!==b.code))throw Error('offline_batch_readback_mismatch');
      const origin=await read<OfflineItemReceipt>('origins',String(d.originId));crewReadGuard(authority);
      if(!terminal(origin,d)||origin.state!==b.state||origin.code!==b.code||origin.serverReceivedAt!==b.serverReceivedAt)throw Error('offline_origin_readback_mismatch');
      const previousExpiry=fastTrackExpiryCheckpoint(next);
      // A server replay can retain the same refusal with a fresh observation time.
      // Keep the historical checkpoint after verifying the current batch and origin agree.
      if(previousExpiry?.originId===origin.originId&&previousExpiry.code===origin.code&&previousExpiry.state===origin.state)continue;
      next=await journal.checkpointTerminal(next,{originId:origin.originId,kind:origin.kind,serverBatchId:received.batchId,
        state:origin.state as 'REJECTED'|'CONFLICT'|'STALE_SNAPSHOT',code:origin.code,serverReceivedAt:origin.serverReceivedAt});
      continue;
    }
    if(!wasDurable&&a.state!=='PENDING_DEPENDENCY')continue;
    if(!durable(b,d)){
      if(b.durableAcknowledgment||['COMMITTED','REPLAYED'].includes(b.state))throw Error('offline_batch_readback_mismatch');
      continue;
    }
    if(a.canonicalOriginId!==null&&a.canonicalOriginId!==b.canonicalOriginId)throw Error('offline_origin_readback_mismatch');
    const origin=await read<OfflineItemReceipt>('origins',String(d.originId));
    crewReadGuard(authority);
    if(!durable(origin,d)||origin.canonicalOriginId!==b.canonicalOriginId)throw Error('offline_origin_readback_mismatch');
    await verifyVisitEffect(record,d,origin,authority);crewReadGuard(authority);
    next=await journal.checkpoint(next,[observation(origin,received.batchId)]);verifiedCount++;
  }
  // Never ACK the whole batch merely because HTTP200 or one member is durable.
  return verifiedCount===expected.length?journal.transition(next,'RECONCILED',readback):next;
}
export {
  resourceId as isOfflineResourceId,
  durable as isDurableOfflineItem,
  terminal as isTerminalOfflineItem,
  observation as toVerifiedOfflineObservation,
};
const resourceId=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
function terminal(i:OfflineItemReceipt,d:OfflineRecord):boolean {
  return !!i&&i.originId===d.originId&&i.kind===d.kind&&i.durableAcknowledgment===false&&i.effectId===null&&i.canonicalOriginId===null&&
    ['REJECTED','CONFLICT','STALE_SNAPSHOT'].includes(i.state)&&(i.code===null||typeof i.code==='string')&&Number.isFinite(Date.parse(i.serverReceivedAt));
}
function durable(i:OfflineItemReceipt,d:OfflineRecord):boolean {
  return !!i&&i.originId===d.originId&&i.kind===d.kind&&i.effectId===d.effectId&&resourceId(i.canonicalOriginId)&&
    i.durableAcknowledgment===true&&['COMMITTED','REPLAYED'].includes(i.state)&&Number.isFinite(Date.parse(i.serverReceivedAt));
}
function observation(i:OfflineItemReceipt,serverBatchId:string|null):VerifiedOfflineItem {
  return {originId:i.originId,effectId:i.effectId!,canonicalOriginId:i.canonicalOriginId!,kind:i.kind,state:i.state,serverReceivedAt:i.serverReceivedAt,serverBatchId};
}
/** New visit packets need the saved business fact as well as the durable origin.
 * Legacy packets keep their original reconciliation path and immutable bytes. */
async function verifyVisitEffect(record:OfflineJournalRecord,d:OfflineRecord,item:OfflineItemReceipt,authority:QueueIdentity):Promise<void>{
  if(d.kind!=='FIELD_SUBMISSION')return;
  const op=(JSON.parse(record.body).operations as OfflineRecord[]).find(o=>o.originId===d.originId);
  const body=op?.fieldSubmission as FieldSubmissionInput|undefined;
  if(!body?.visitObservation)return;
  const read=await getFieldSubmissionDetailReal(record.projectId,String(d.taskId),item.effectId!);crewReadGuard(authority);
  if(read.data.id!==item.effectId||read.data.taskId!==d.taskId||
    read.data.parentId!==(body.parentSubmissionId??null)||(!body.parentSubmissionId&&read.data.rootId!==read.data.id))
    throw Error('field_readback_mismatch');
  validateFieldVisitReadback(read.data,body);
}
/** Journal metadata must describe the immutable payload, not an unrelated route or actor. */
function sourceDescriptors(r:OfflineJournalRecord):OfflineRecord[]{
  const expected=r.proof.descriptors as OfflineRecord[],body=JSON.parse(r.body),operations=body.operations;
  if(!Array.isArray(expected)||!Array.isArray(operations)||expected.length<1||expected.length!==operations.length||
    new Set(expected.map(d=>d.originId)).size!==expected.length||expected.some(d=>{
      const o=operations.find((v:OfflineRecord)=>v.originId===d.originId);
      return !o||o.originalActorId!==r.identity.actor||!resourceId(o.sourceDeviceId)||!resourceId(d.effectId)||
        !['FIELD_ACCEPT','FIELD_START','FIELD_SUBMISSION','REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'].includes(String(d.kind))||
        ['originId','effectId','kind','taskId','assignmentId','snapshotId'].some(k=>d[k]!==o[k]);
    }))throw Error('offline_origin_source_invalid');
  return expected;
}

async function assertSignedAssignments(record:OfflineJournalRecord,authority:QueueIdentity):Promise<void> {
  const assignments = new Map<string, unknown>();
  for (const descriptor of sourceDescriptors(record)) {
    if (!resourceId(descriptor.taskId) || !resourceId(descriptor.assignmentId) ||
        assignments.has(descriptor.taskId) && assignments.get(descriptor.taskId) !== descriptor.assignmentId) {
      throw Error('offline_batch_source_invalid');
    }
    assignments.set(descriptor.taskId, descriptor.assignmentId);
  }
  for (const [taskId, assignmentId] of assignments) {
    crewReadGuard(authority);
    const task = await getFieldInspectionTaskDetailReal(record.projectId,taskId,undefined,true);
    crewReadGuard(authority);
    validateCrewTaskDetail(task.data,task.etag,record.projectId,taskId,authority.actor);
    if(task.data.assignmentId!==assignmentId)throw Error('field_assignment_changed');
  }
}
/** API123 cannot supply a server batch ID. Preserve UNKNOWN_OUTCOME until exact POST replay yields a receipt. */
export async function recoverSignedOrigins(record:OfflineJournalRecord,authority:QueueIdentity=record.identity):Promise<OfflineJournalRecord>{
  if(authority!==record.identity&&!sameOfflinePartition(record.identity,authority))throw Error('offline_session_changed');
  crewReadGuard(authority);
  if(!['IN_FLIGHT','UNKNOWN_OUTCOME'].includes(record.phase)||record.proof.kind!=='signed-field-batch'||
    record.path!==offlineProjectPath(record.projectId)+'/sync')throw Error('offline_recovery_source_required');
  const expected=sourceDescriptors(record),journal=await openOfflineJournal(authority);let next=record;
  for(const d of expected){
    let actual:OfflineItemReceipt;
    try {actual=await readOfflineResource<OfflineItemReceipt>(authority,record.projectId,'origins',String(d.originId));}
    catch(error){
      crewReadGuard(authority);
      const response=(error as {response?:{status?:number;data?:{code?:string}}})?.response;
      // Pinned API123: binding absent is 404/not_found; ownership denial is 403.
      // Absence is not an ACK. Keep the exact intent for idempotent POST replay.
      if(response?.status===404&&response.data?.code==='not_found')continue;
      throw error;
    }
    crewReadGuard(authority);
    if(actual.originId!==d.originId||actual.kind!==d.kind||(actual.effectId!==null&&actual.effectId!==d.effectId))throw Error('offline_origin_readback_mismatch');
    if(durable(actual,d)){
      await verifyVisitEffect(record,d,actual,authority);crewReadGuard(authority);
      next=await journal.checkpoint(next,[observation(actual,null)]);
    }
  }
  return next;
}
/** API129 uses the SERVER batch receipt and only an exact FIELD_START member. */
export async function prepareStartReconciliation(record:OfflineJournalRecord,originId:string) {
  await requireOfflineNativeAcceptance(record.identity);crewReadGuard(record.identity);
  const receipt=record.receipt as OfflineBatchReceipt;validateBatch(receipt);
  const descriptors=record.proof.descriptors as OfflineRecord[];
  if(record.path!==offlineProjectPath(record.projectId)+'/sync'||!['RECEIVED','RECONCILED'].includes(record.phase)||
    !Array.isArray(descriptors)||descriptors.length!==1||descriptors[0].originId!==originId||descriptors[0].kind!=='FIELD_START'||
    receipt.items.length!==1||receipt.items[0].originId!==originId||receipt.items[0].kind!=='FIELD_START')throw Error('offline_field_start_source_required');
  sourceDescriptors(record);
  const j=await openOfflineJournal(record.identity);return j.prepare({id:uuidv4(),identity:record.identity,projectId:record.projectId,
    path:offlineProjectPath(record.projectId)+'/starts/reconcile',key:uuidv4(),body:JSON.stringify({batchId:receipt.batchId,originId}),
    proof:{kind:'start-reconciliation',sourceIntentId:record.id,descriptors,serverBatchId:receipt.batchId}});
}

/** API129 receipt is checked against its already-known server batch and API115/123, including lost responses. */
export async function reconcileStartIntent(record:OfflineJournalRecord):Promise<OfflineJournalRecord>{
  crewReadGuard(record.identity);
  const body=JSON.parse(record.body),descriptors=record.proof.descriptors as OfflineRecord[];
  if(record.proof.kind!=='start-reconciliation'||record.path!==offlineProjectPath(record.projectId)+'/starts/reconcile'||
    !['IN_FLIGHT','UNKNOWN_OUTCOME','RECEIVED'].includes(record.phase)||body.batchId!==record.proof.serverBatchId||!resourceId(body.batchId)||
    !Array.isArray(descriptors)||descriptors.length!==1||descriptors[0].originId!==body.originId||descriptors[0].kind!=='FIELD_START')throw Error('offline_field_start_source_required');
  const readback=await readOfflineResource<OfflineBatchReceipt>(record.identity,record.projectId,'batches',body.batchId);validateBatch(readback);
  if(readback.batchId!==body.batchId||readback.items.length!==1)throw Error('offline_batch_readback_mismatch');
  const item=readback.items[0],d=descriptors[0];
  if(!durable(item,d))return record;
  const origin=await readOfflineResource<OfflineItemReceipt>(record.identity,record.projectId,'origins',body.originId);crewReadGuard(record.identity);
  if(!durable(origin,d)||origin.canonicalOriginId!==item.canonicalOriginId)throw Error('offline_origin_readback_mismatch');
  if(record.phase==='RECEIVED'&&!matchBatchReadback(record,readback))throw Error('offline_batch_readback_mismatch');
  const j=await openOfflineJournal(record.identity),observed=await j.checkpoint(record,[observation(origin,body.batchId)]);
  const received=observed.phase==='RECEIVED'?observed:await j.transition(observed,'RECEIVED',readback);
  return j.transition(received,'RECONCILED',readback);
}
