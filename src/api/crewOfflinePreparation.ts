import type { QueueIdentity } from '../offline/upload-queue';
import { crewReadGuard } from './crewSafetyWorkflow';
import { openOfflineJournal, sameOfflinePartition, type OfflineJournalRecord, type OfflinePrepareGuard } from './crewOfflineJournal';
import { crewOfflineNative, deviceBinding, inspectOfflineDevice, prepareDeviceEnrollment, prepareDeviceSnapshot, reconcileDeviceIntent, recoverInterruptedDeviceIntent } from './crewOfflineDevice';
import { dispatchOfflineIntent, offlineNativeBlock, offlineProjectPath, readOfflineResource, requireOfflineNativeAcceptance, validateDevice, validateSnapshot, validateRepairSnapshot, validatePointSnapshot, validatePolicyPointSnapshot, type DeviceRegistration, type SourceSnapshot, type OfflineNativeBlock } from './crewOfflineWorkflow';
import { getFieldInspectionTaskDetailReal, getRepairEligibilityReal, isCrewResourceId, crewTaskFromWire, validateCrewTaskDetail, type RepairEligibilityReadView } from './crewApi';
import { retainCrewEditorSource, retainCrewPointTaskSource, readCrewEditorSource } from './crewOfflineEditorSource';
import { downloadPointHistoryCache } from './crewPointHistoryCache';
import { uuidv4 } from '../utils/uuid';
import { prepareCrewTimeAnchor, readFastTrackP1Time } from './crewOfflineTimeAnchor';
import { fastTrackP1Authority, hasFastTrackP1Snapshot, withinP1Execution } from './crewFastTrackP1Contract';
import { initDatabase, openDatabase, saveDraft } from '../offline/database';

const fastTrackProofKind = 'CREW_OFFLINE_FAST_TRACK_ELIGIBILITY';
const fastTrackProofRefreshes = new Map<string,Promise<void>>();
const fastTrackProofRevisions = new Map<string,number>();
interface FastTrackProof {
  binding: string;
  eligibility: RepairEligibilityReadView;
  etag: string;
}
function fastTrackProofSource(identity:QueueIdentity,projectId:string,snapshot:SourceSnapshot) {
  crewReadGuard(identity);
  const repair=validateRepairSnapshot(snapshot,identity);
  if(repair.mode!=='FastTrack'||repair.state!=='Assigned'||repair.currentExecutionStartId!=null||
    !['authorizationId','policyRevisionId','originalCrewFirstStartId','currentAssessmentId'].every(k=>isCrewResourceId(repair[k]))||
    typeof repair.policyContentHash!=='string'||!/^[a-f0-9]{64}$/i.test(repair.policyContentHash))throw Error('offline_fasttrack_authority_source_required');
  const id=fastTrackProofKind+':'+JSON.stringify([identity.environment,identity.role,identity.actor,identity.partition,identity.scope,projectId,snapshot.id]);
  const binding=JSON.stringify([identity.environment,identity.role,identity.actor,identity.partition,identity.scope,projectId,
    snapshot.id,snapshot.contentHash,snapshot.taskId,snapshot.assignmentId,snapshot.taskVersion,snapshot.deviceRegistrationId,
    repair.packageId,repair.itemId,repair.bindingId,repair.itemVersion,repair.authorizationId,repair.policyRevisionId,
    repair.policyContentHash,repair.originalCrewFirstStartId,repair.currentAssessmentId]);
  return {id,binding,repair};
}
function validateFastTrackProof(proof:FastTrackProof,binding:string,repair:Record<string,unknown>) {
  const v=proof?.eligibility;
  if(proof?.binding!==binding||!v||v.eligible!==true||v.activation!=='ELIGIBLE'||v.itemId!==repair.itemId||
    v.bindingId!==repair.bindingId||v.assessmentId!==repair.currentAssessmentId||v.policyRevisionId!==repair.policyRevisionId||
    v.policyContentHash!==repair.policyContentHash||v.policyState!=='CONFIGURED'||!Array.isArray(v.missingReasons)||v.missingReasons.length!==0||
    !/^h4-eligibility-v1-[a-f0-9]{64}$/.test(v.version)||proof.etag!==`"${v.version}"`||
    typeof v.originalVerifiedStart!=='string'||typeof v.executionExpiresAt!=='string'||
    !Number.isFinite(Date.parse(v.originalVerifiedStart))||!Number.isFinite(Date.parse(v.executionExpiresAt))||
    Date.parse(v.originalVerifiedStart)>Date.now()||Date.parse(v.executionExpiresAt)<=Date.now()||
    Date.parse(v.executionExpiresAt)<=Date.parse(v.originalVerifiedStart))throw Error('offline_fasttrack_authority_source_required');
  return proof;
}
/** GET evidence only: the original window is never derived, reset or promoted to admission authority. */
export async function retainOfflineFastTrackEligibility(identity:QueueIdentity,projectId:string,snapshot:SourceSnapshot):Promise<void> {
  const {id}=fastTrackProofSource(identity,projectId,snapshot);
  fastTrackProofRevisions.set(id,(fastTrackProofRevisions.get(id)??0)+1);
  // Serialize refreshes so an older positive response cannot overwrite a newer denial.
  const previous=fastTrackProofRefreshes.get(id)??Promise.resolve();
  const refresh=previous.catch(()=>{}).then(()=>retainFastTrackProof(identity,projectId,snapshot));
  fastTrackProofRefreshes.set(id,refresh);
  try {await refresh;} finally {if(fastTrackProofRefreshes.get(id)===refresh)fastTrackProofRefreshes.delete(id);}
}
async function retainFastTrackProof(identity:QueueIdentity,projectId:string,snapshot:SourceSnapshot):Promise<void> {
  const {id,binding,repair}=fastTrackProofSource(identity,projectId,snapshot);
  const db=openDatabase();await initDatabase(db);crewReadGuard(identity);
  // A failed refresh or newer denial must not leave an earlier positive read active.
  await saveDraft(db,id,fastTrackProofKind,{binding,eligibility:null,etag:null});crewReadGuard(identity);
  const read=await getRepairEligibilityReal(projectId,String(repair.packageId),String(repair.itemId));crewReadGuard(identity);
  const proof=validateFastTrackProof({binding,eligibility:read.data,etag:read.etag},binding,repair);
  const detail=await getFieldInspectionTaskDetailReal(projectId,snapshot.taskId);crewReadGuard(identity);
  validateCrewTaskDetail(detail.data,detail.etag,projectId,snapshot.taskId,identity.actor);
  const ctx=detail.data.repairContext;
  if(detail.data.version!==snapshot.taskVersion||detail.data.assignmentId!==snapshot.assignmentId||
    detail.data.assignedToUserId!==identity.actor||detail.data.firstStartOriginId!==repair.originalCrewFirstStartId||
    detail.data.status!=='InProgress'||detail.data.mode!=='CONDITIONAL_FT'||ctx?.mode!=='FAST_TRACK'||
    ctx.packageId!==repair.packageId||ctx.itemId!==repair.itemId||ctx.bindingId!==repair.bindingId||ctx.itemVersion!==repair.itemVersion)
    throw Error('offline_fasttrack_authority_source_required');
  validateFastTrackProof(proof,binding,repair);
  await saveDraft(db,id,fastTrackProofKind,{...proof});crewReadGuard(identity);
}
/** Local read for a new signed start only. Signed/pending bytes never consume a refreshed proof. */
export async function readOfflineFastTrackEligibility(identity:QueueIdentity,projectId:string,snapshot:SourceSnapshot):Promise<FastTrackProof> {
  const {id,binding,repair}=fastTrackProofSource(identity,projectId,snapshot);
  if(fastTrackProofRefreshes.has(id))throw Error('offline_fasttrack_authority_source_required');
  const revision=fastTrackProofRevisions.get(id);
  const db=openDatabase();await initDatabase(db);crewReadGuard(identity);
  const row=await db.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',id,fastTrackProofKind);crewReadGuard(identity);
  if(!row||fastTrackProofRefreshes.has(id)||fastTrackProofRevisions.get(id)!==revision)throw Error('offline_fasttrack_authority_source_required');
  return validateFastTrackProof(JSON.parse(row.payload) as FastTrackProof,binding,repair);
}

/** Recheck proof under the journal's SQLite lock and revision after its final await. */
export async function offlineFastTrackPersistenceGuard(identity:QueueIdentity,projectId:string,snapshot:SourceSnapshot,expectedProof?:FastTrackProof):Promise<OfflinePrepareGuard> {
  const {id,binding,repair}=fastTrackProofSource(identity,projectId,snapshot),revision=fastTrackProofRevisions.get(id);
  const proof=await readOfflineFastTrackEligibility(identity,projectId,snapshot);
  const expected=JSON.stringify(proof);
  if(expectedProof&&JSON.stringify(expectedProof)!==expected)throw Error('offline_fasttrack_authority_source_required');
  const assertCurrent=()=>{
    crewReadGuard(identity);
    if(fastTrackProofRefreshes.has(id)||fastTrackProofRevisions.get(id)!==revision)throw Error('offline_fasttrack_authority_source_required');
    validateFastTrackProof(proof,binding,repair);
  };
  assertCurrent();
  return async tx=>{
    assertCurrent();
    const row=await tx.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',id,fastTrackProofKind);
    assertCurrent();
    if(row?.payload!==expected)throw Error('offline_fasttrack_authority_source_required');
    return assertCurrent;
  };
}

export type CrewOfflinePreparationStatus =
  | 'UNAVAILABLE'
  | 'NOT_DOWNLOADED'
  | 'NEEDS_CONFIRMATION'
  | 'NEEDS_UPDATE'
  | 'PARTIAL'
  | 'READY';

export interface CrewOfflinePreparationState {
  status: CrewOfflinePreparationStatus;
  reason?: OfflineNativeBlock | 'DEVICE_REVOKED' | 'P1_TIME_ANCHOR' | 'P1_EXECUTION_EXPIRED' | 'P1_AUTHORITY_INVALID';
  snapshot: SourceSnapshot | null;
  editorReady: boolean;
}

export interface OfflineTaskDownloadResult {
  snapshot: SourceSnapshot;
  editorReady: boolean;
}

/** Explicit task-scoped action. Persist each step before transport; resume the same
 * bytes/key after response loss. A session change never adopts an earlier command.
 */
export async function downloadCrewOfflineTask(identity:QueueIdentity,projectId:string,taskId:string,refresh=false):Promise<SourceSnapshot> {
  return (await downloadCrewOfflineTaskDetailed(identity,projectId,taskId,refresh)).snapshot;
}

export async function downloadCrewOfflineTaskDetailed(identity:QueueIdentity,projectId:string,taskId:string,refresh=false, mode:'task'|'field-points'|'policy-points'='task'):Promise<OfflineTaskDownloadResult> {
  const preparePoints = mode !== 'task';
  if (preparePoints && identity.role !== 'REPAIR_CREW') throw Error('offline_point_authority_invalid');
  await requireOfflineNativeAcceptance(identity,undefined,true);crewReadGuard(identity);
  const journal=await openOfflineJournal(identity);
  const owned=(r:OfflineJournalRecord)=>r.identity.actor===identity.actor&&r.identity.role===identity.role&&
    r.identity.environment===identity.environment&&r.identity.scope===identity.scope&&r.identity.partition===identity.partition;
  const rows=await journal.list();crewReadGuard(identity);
  if (rows.some(r => r.projectId === projectId && ['signed-point-v3-batch', 'signed-point-v4-policy-batch'].includes(String(r.proof.kind)) &&
      r.proof.taskId === taskId && r.phase !== 'RECONCILED'))
    throw Error('offline_pending_batch_reconciliation_required');
  const sessionConfirms=rows.filter(r=>r.projectId===projectId&&owned(r)&&r.phase==='RECONCILED'&&r.proof.kind==='session-confirm');
  const confirmedRegistrations=new Set(sessionConfirms.map(r=>String(r.proof.registrationId)));
  const confirmedSnapshots=new Set(sessionConfirms.flatMap(r=>Array.isArray(r.proof.snapshotIds)?r.proof.snapshotIds.map(String):[]));
  const registrations=rows.filter(r=>r.projectId===projectId&&r.proof.kind==='enrollment');
  if(registrations.some(r=>!owned(r)&&!(r.phase==='RECONCILED'&&sameOfflinePartition(r.identity,identity)&&confirmedRegistrations.has(String((r.receipt as {id?:string})?.id)))))throw Error('offline_session_recovery_required');
  if(registrations.length>1)throw Error('offline_registration_reconciliation_required');
  const finish=async(record:OfflineJournalRecord)=>{
    crewReadGuard(identity);
    let next=record;
    if(['PREPARED','UNKNOWN_OUTCOME'].includes(next.phase))next=await dispatchOfflineIntent(next);
    if(next.phase==='RECEIVED')next=await reconcileDeviceIntent(next);
    crewReadGuard(identity);
    if(next.phase!=='RECONCILED')throw Error('offline_uncertain_command_requires_reconciliation');
    return next;
  };
  const registration=await finish(registrations[0]??await prepareDeviceEnrollment(identity,projectId,taskId));
  const device=registration.receipt as DeviceRegistration;
  if(rows.some(r=>r.projectId===projectId&&r.proof.kind==='revocation'&&r.proof.registrationId===device.id))throw Error('offline_device_revocation_requires_online_check');
  const snapshots=rows.filter(r=>r.projectId===projectId&&r.proof.kind==='snapshot'&&JSON.parse(r.body).taskId===taskId&&JSON.parse(r.body).deviceRegistrationId===device.id);
  if(snapshots.some(r=>!sameOfflinePartition(r.identity,identity)))throw Error('offline_session_recovery_required');
  if(snapshots.some(r=>r.phase!=='RECONCILED'&&!owned(r)))throw Error('offline_snapshot_reconciliation_required');
  if(snapshots.some((r,index)=>index===0?!!r.proof.previousSnapshotIntentId:r.proof.previousSnapshotIntentId!==snapshots[index-1].id||snapshots[index-1].phase!=='RECONCILED'))throw Error('offline_snapshot_reconciliation_required');
  const head=snapshots.at(-1);
  // A pending refresh resumes the same intent; confirmed history is immutable.
  const headConfirmed=!!head&&(owned(head)||confirmedSnapshots.has(head.id));
  const previousPointMode = !!head && (JSON.parse(head.body).prepareFieldPoints === true || JSON.parse(head.body).prepareFieldPolicyPoints === true);
  const modeChanged = !!head && (previousPointMode !== preparePoints || (mode === 'policy-points' && JSON.parse(head.body).prepareFieldPolicyPoints !== true));
  if (modeChanged && head?.phase !== 'RECONCILED') throw Error('offline_snapshot_reconciliation_required');
  const next=(refresh||!headConfirmed||modeChanged)&&head?.phase==='RECONCILED'
    ?await prepareDeviceSnapshot(identity,projectId,taskId,device.id,head.id,mode === 'policy-points' ? mode : preparePoints)
    :head??await prepareDeviceSnapshot(identity,projectId,taskId,device.id,undefined,mode === 'policy-points' ? mode : preparePoints);
  const downloaded=await finish(next);
  const snapshot=downloaded.receipt as SourceSnapshot;
  if (preparePoints) {
    const body = JSON.parse(downloaded.body) as { prepareFieldPoints?: boolean; prepareFieldPolicyPoints?: boolean };
    if (mode === 'policy-points' && body.prepareFieldPolicyPoints !== true) throw Error('offline_point_authority_invalid');
    if (body.prepareFieldPoints !== true && body.prepareFieldPolicyPoints !== true) throw Error('offline_point_authority_invalid');
    if (body.prepareFieldPolicyPoints === true) validatePolicyPointSnapshot(snapshot, identity, projectId);
    else validatePointSnapshot(snapshot, identity, projectId);
  } else if (JSON.parse(downloaded.body).prepareFastTrackOffline === true && !hasFastTrackP1Snapshot(snapshot))
    throw Error('fast_track_offline_authority_invalid');
  // The editor needs fields absent from the signed snapshot. Keep the official
  // snapshot as signing authority and save API-080 only when both sources match.
  let editorReady=false;
  try {
    const detail=await getFieldInspectionTaskDetailReal(projectId,taskId);
    crewReadGuard(identity);
    validateCrewTaskDetail(detail.data,detail.etag,projectId,taskId,identity.actor);
    if(detail.data.version===snapshot.taskVersion&&detail.data.assignmentId===snapshot.assignmentId&&
       detail.data.assignedToUserId===snapshot.originalActorId){
      const task=crewTaskFromWire({id:taskId,projectId,crewId:identity.actor,mode:detail.data.mode??'',
        status:detail.data.status??'',version:detail.data.version!,defectIds:[detail.data.defectId],policyVersionId:null},detail.data,detail.etag);
      if (preparePoints) {
        await downloadPointHistoryCache(identity, { projectId, taskId, assignmentId: snapshot.assignmentId,
          ...(JSON.parse(downloaded.body).prepareFieldPolicyPoints === true ? { flowVersion: 3 as const } : {}) }, detail.data, snapshot);
        crewReadGuard(identity);
        await retainCrewPointTaskSource(identity, task, snapshot.id);
        crewReadGuard(identity);
        return { snapshot, editorReady: false };
      }
      await retainCrewEditorSource(identity,task);
      editorReady=true;
    }
  } catch (error) {
    if (preparePoints) throw error;
    // A regular snapshot remains usable for signed commands without the editor.
  }
  crewReadGuard(identity);
  if (preparePoints) throw Error('offline_point_source_mismatch');
  if (hasFastTrackP1Snapshot(snapshot)) {
    const authority=fastTrackP1Authority(snapshot,projectId,identity.actor);
    validateDevice(device,identity,snapshot.deviceRegistrationId);
    await prepareCrewTimeAnchor(identity,projectId,device);crewReadGuard(identity);
    const clock=await readFastTrackP1Time(identity,projectId,device.id,device.deviceId);crewReadGuard(identity);
    if(!clock)throw Error('fast_track_offline_time_anchor_required');
    if(!withinP1Execution(clock.ms,authority))throw Error('fast_track_offline_execution_expired');
  } else if ((snapshot.snapshot as { repair?: { mode?: string } })?.repair?.mode === 'FastTrack') {
    try { await retainOfflineFastTrackEligibility(identity,projectId,snapshot); }
    catch { /* Missing/current denial stays unavailable for signed FastTrack start. */ }
    crewReadGuard(identity);
  }
  if ((snapshot.snapshot as { repair?: { mode?: string } })?.repair?.mode === 'Normal') {
    try {
      validateDevice(device, identity, snapshot.deviceRegistrationId);
      await prepareCrewTimeAnchor(identity, projectId, device);
    } catch { /* Timing diagnostics are optional for the signed NORMAL workflow. */ }
    crewReadGuard(identity);
  }
  return {snapshot,editorReady};
}

/** Explicit online re-verification of an existing RECONCILED device registration after re-login. */
export async function reconcileDeviceSessionForProject(identity:QueueIdentity,projectId:string,taskId:string,registrationOnly?:string,signal?:AbortSignal,expectedDeviceId?:string):Promise<DeviceRegistration> {
  const guard=()=>{if(signal?.aborted)throw Error('offline_recovery_cancelled');crewReadGuard(identity);};
  guard();
  const native=crewOfflineNative(identity);
  const probe=await inspectOfflineDevice(identity);guard();
  await requireOfflineNativeAcceptance(identity,probe.capability);guard();
  if(!native||!probe.deviceId)throw Error('BLOCKED_NATIVE');
  if(expectedDeviceId!==undefined&&probe.deviceId!==expectedDeviceId)throw Error('offline_device_key_mismatch');
  const journal=await openOfflineJournal(identity),rows=await journal.list();guard();
  const registrations=rows.filter(r=>r.projectId===projectId&&r.proof.kind==='enrollment');
  if(registrations.length!==1)throw Error('offline_registration_reconciliation_required');
  const enrollment=registrations[0];
  if(enrollment.phase!=='RECONCILED'||!sameOfflinePartition(enrollment.identity,identity))throw Error('offline_registration_reconciliation_required');
  const oldDevice=enrollment.receipt as DeviceRegistration;
  if(!oldDevice?.id||rows.some(r=>r.projectId===projectId&&r.proof.kind==='revocation'&&r.proof.registrationId===oldDevice.id))throw Error('offline_device_revocation_requires_online_check');
  if(registrationOnly && oldDevice.id!==registrationOnly)throw Error('offline_registration_reconciliation_required');
  const keys=await native.publicKeys(deviceBinding(identity,probe.deviceId));guard();
  if(keys.signingPublicKey!==oldDevice.signingPublicKey||keys.encryptionPublicKey!==oldDevice.encryptionPublicKey)throw Error('offline_device_key_mismatch');
  const actual=await readOfflineResource<DeviceRegistration>(identity,projectId,'devices',oldDevice.id,signal);guard();
  validateDevice(actual,identity,oldDevice.id,probe.deviceId);
  if(actual.projectId!==projectId||actual.keyFingerprint!==oldDevice.keyFingerprint||
    actual.signingPublicKey!==keys.signingPublicKey||actual.encryptionPublicKey!==keys.encryptionPublicKey||actual.revokedAt!==null)throw Error('offline_device_key_mismatch');
  const detail=await getFieldInspectionTaskDetailReal(projectId,taskId,signal);guard();
  validateCrewTaskDetail(detail.data,detail.etag,projectId,taskId,identity.actor);
  const taskSnapshots=registrationOnly?[]:rows.filter(r=>r.projectId===projectId&&r.proof.kind==='snapshot'&&
    (JSON.parse(r.body) as {taskId?:string;deviceRegistrationId?:string}).taskId===taskId&&
    (JSON.parse(r.body) as {deviceRegistrationId?:string}).deviceRegistrationId===actual.id);
  if(taskSnapshots.some(r=>!sameOfflinePartition(r.identity,identity)))throw Error('offline_snapshot_reconciliation_required');
  const reconciledSnapshots=taskSnapshots.filter(r=>r.phase==='RECONCILED');
  if(reconciledSnapshots.some((r,index)=>index===0?!!r.proof.previousSnapshotIntentId:r.proof.previousSnapshotIntentId!==reconciledSnapshots[index-1].id))throw Error('offline_snapshot_reconciliation_required');
  const confirmedSnapshotIds:string[]=[];
  const revokedSnapshotIds:string[]=taskSnapshots.map(s=>s.id);
  const head=reconciledSnapshots.at(-1);
  if(head&&head.id===taskSnapshots.at(-1)?.id&&head.identity.scope!==identity.scope){
    const snapReceipt=head.receipt as SourceSnapshot;
    const snapActual=await readOfflineResource<SourceSnapshot>(identity,projectId,'snapshots',snapReceipt.id,signal);guard();
    validateSnapshot(snapActual,identity,{id:snapReceipt.id,taskId,assignmentId:String(head.proof.assignmentId),deviceRegistrationId:actual.id,taskVersion:String(head.proof.taskVersion)});
    if (JSON.parse(head.body).prepareFieldPoints === true || JSON.parse(head.body).prepareFieldPolicyPoints === true) {
      if (snapActual.contentHash !== snapReceipt.contentHash) throw Error('offline_point_snapshot_readback_mismatch');
      if (JSON.parse(head.body).prepareFieldPolicyPoints === true) validatePolicyPointSnapshot(snapActual, identity, projectId);
      else validatePointSnapshot(snapActual, identity, projectId);
    }
    if(detail.data.version===snapActual.taskVersion&&detail.data.assignmentId===snapActual.assignmentId&&
      detail.data.assignedToUserId===identity.actor&&['NewAssigned','Accepted','InProgress','SupplementRequired'].includes(detail.data.status??'')){
      confirmedSnapshotIds.push(head.id);
      revokedSnapshotIds.splice(revokedSnapshotIds.indexOf(head.id),1);
    }
  }
  await journal.confirmSession({
    id:uuidv4(),identity,projectId,
    path:offlineProjectPath(projectId)+'/devices/'+actual.id,
    key:uuidv4(),
    body:JSON.stringify({registrationId:actual.id,confirmedScope:identity.scope,snapshotIds:confirmedSnapshotIds,revokedSnapshotIds}),
    proof:{kind:'session-confirm',registrationId:actual.id,confirmedScope:identity.scope,snapshotIds:confirmedSnapshotIds,revokedSnapshotIds},
  },actual);
  guard();
  return actual;
}

function signedSnapshotConsumed(rows: readonly OfflineJournalRecord[], identity: QueueIdentity, projectId: string, taskId: string, snapshotId: string,
  readBody: (row: OfflineJournalRecord) => { operations?: unknown } = row => JSON.parse(row.body)): boolean {
  return rows.some(r => r.projectId === projectId && sameOfflinePartition(r.identity, identity) &&
    r.phase === 'RECONCILED' && (['signed-point-v3-batch', 'signed-point-v4-policy-batch'].includes(String(r.proof.kind))
      ? r.proof.taskId === taskId && r.proof.snapshotId === snapshotId
      : r.proof.kind === 'signed-field-batch' && (readBody(r).operations as {taskId?: string; snapshotId?: string}[] | undefined)?.some(
        op => op.taskId === taskId && op.snapshotId === snapshotId) === true));
}

/** Read-only persisted state inspection for CrewOfflinePreparation. Never mutates or dispatches. */
export async function inspectCrewOfflinePreparationState(
  identity: QueueIdentity,
  projectId: string,
  taskId: string,
  serverVersion?: string,
  trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace,
): Promise<CrewOfflinePreparationState> {
  let missingKeys = false;
  let probe: Awaited<ReturnType<typeof inspectOfflineDevice>>;
  try {
    crewReadGuard(identity);
    // Read capability only. Missing aliases before enrollment are not proof of
    // unsupported hardware, and this inspection must never generate keys.
    probe = await inspectOfflineDevice(identity, trace);
    const cap = probe.capability;
    crewReadGuard(identity);
    const reason=offlineNativeBlock(identity,cap,true);
    if(reason)return {status:'UNAVAILABLE',reason,snapshot:null,editorReady:false};
    missingKeys=cap.keysetStatus==='MISSING';
  } catch (error) {
    crewReadGuard(identity);
    if ((error as Error)?.message === 'BLOCKED_NATIVE') {
      return {status:'UNAVAILABLE', reason:'NATIVE_ACCEPTANCE_PENDING', snapshot:null, editorReady:false};
    }
    throw error;
  }
  const owned = (r: OfflineJournalRecord) =>
    r.identity.actor === identity.actor && r.identity.role === identity.role &&
    r.identity.environment === identity.environment && r.identity.scope === identity.scope && r.identity.partition === identity.partition;
  const journal = await openOfflineJournal(identity);
  const source = await journal.readSource(trace);
  source.assertCurrent();
  const rows = source.rows;
  if(missingKeys&&rows.some(r=>sameOfflinePartition(r.identity,identity)&&r.proof.kind==='enrollment')){
    return {status:'UNAVAILABLE',reason:'KEY_LOST',snapshot:null,editorReady:false};
  }

  const sessionConfirms = rows.filter(r => r.projectId === projectId && owned(r) && r.phase === 'RECONCILED' && r.proof.kind === 'session-confirm');
  const confirmedRegistrations = new Set(sessionConfirms.map(r => String(r.proof.registrationId)));
  const confirmedSnapshots = new Set(sessionConfirms.flatMap(r => Array.isArray(r.proof.snapshotIds) ? r.proof.snapshotIds.map(String) : []));

  const registrations = rows.filter(r => r.projectId === projectId && r.proof.kind === 'enrollment');
  if (registrations.some(r => !sameOfflinePartition(r.identity, identity))) {
    return { status: 'NEEDS_CONFIRMATION', snapshot: null, editorReady: false };
  }
  const reg = registrations[0];
  if (reg) {
    if (reg.phase !== 'RECONCILED') {
      return { status: 'NEEDS_CONFIRMATION', snapshot: null, editorReady: false };
    }
    const regId = String((reg.receipt as { id?: string } | undefined)?.id ?? '');
    if (rows.some(r => r.projectId === projectId && r.proof.kind === 'revocation' && r.proof.registrationId === regId)) {
      return { status: 'UNAVAILABLE', reason:'DEVICE_REVOKED', snapshot: null, editorReady: false };
    }
    if (!owned(reg) && !confirmedRegistrations.has(regId)) {
      return { status: 'NEEDS_CONFIRMATION', snapshot: null, editorReady: false };
    }
  }

  const snapshots = rows.filter(
    r => r.projectId === projectId && r.proof.kind === 'snapshot' && source.body(r).taskId === taskId,
  );
  if (snapshots.some(r => !sameOfflinePartition(r.identity, identity))) {
    return { status: 'NEEDS_CONFIRMATION', snapshot: null, editorReady: false };
  }
  if (snapshots.some(r => r.phase !== 'RECONCILED')) {
    return { status: 'NEEDS_CONFIRMATION', snapshot: null, editorReady: false };
  }
  const head = snapshots.at(-1);
  if (!head) {
    return { status: 'NOT_DOWNLOADED', snapshot: null, editorReady: false };
  }
  const snapshot = head.receipt as SourceSnapshot;
  const headAuthorized = owned(head) || confirmedSnapshots.has(head.id);
  if (!headAuthorized) {
    if (serverVersion && snapshot?.taskVersion && snapshot.taskVersion !== serverVersion) {
      return { status: 'NEEDS_UPDATE', snapshot, editorReady: false };
    }
    return { status: 'NEEDS_CONFIRMATION', snapshot, editorReady: false };
  }
  if (serverVersion && snapshot?.taskVersion && snapshot.taskVersion !== serverVersion) {
    return { status: 'NEEDS_UPDATE', snapshot, editorReady: false };
  }
  if (signedSnapshotConsumed(rows, identity, projectId, taskId, snapshot.id, source.body)) {
    return { status: 'NEEDS_UPDATE', snapshot, editorReady: false };
  }
  if (source.body(head).prepareFieldPoints === true || source.body(head).prepareFieldPolicyPoints === true) {
    // A point download does not prepare the separate task editor or Fast Track authority.
    return { status: 'NEEDS_UPDATE', snapshot, editorReady: false };
  }
  if (hasFastTrackP1Snapshot(snapshot) || source.body(head).prepareFastTrackOffline === true) {
    let authority;
    try { authority=fastTrackP1Authority(snapshot,projectId,identity.actor); }
    catch { return {status:'UNAVAILABLE',reason:'P1_AUTHORITY_INVALID',snapshot,editorReady:false}; }
    const device=reg?.receipt as DeviceRegistration|undefined;
    const clock=device?.id===snapshot.deviceRegistrationId
      ?await readFastTrackP1Time(identity,projectId,device.id,device.deviceId):null;
    source.assertCurrent();
    if(!clock)return {status:'NEEDS_UPDATE',reason:'P1_TIME_ANCHOR',snapshot,editorReady:false};
    if(!withinP1Execution(clock.ms,authority))
      return {status:'UNAVAILABLE',reason:'P1_EXECUTION_EXPIRED',snapshot,editorReady:false};
  }
  let editorReady = false;
  try {
    const editor = await readCrewEditorSource(identity, projectId, taskId, { source, probe }, trace);
    editorReady = !!editor.detail &&
      editor.detail.version === snapshot.taskVersion &&
      editor.detail.assignmentId === snapshot.assignmentId &&
      editor.detail.assignedToUserId === snapshot.originalActorId;
  } catch {
    editorReady = false;
  }
  source.assertCurrent();
  return {
    status: editorReady ? 'READY' : 'PARTIAL',
    snapshot,
    editorReady,
  };
}

/** Single user-initiated flow: recovers interrupted intents with current device authority, revalidates cross-session device authority if needed, and downloads/refreshes snapshot + editor source. */
export async function recoverAndDownloadCrewOfflineTask(
  identity: QueueIdentity,
  projectId: string,
  taskId: string,
  serverVersion?: string,
  forceRefresh = false,
  mode: 'task' | 'field-points' = 'task',
): Promise<OfflineTaskDownloadResult> {
  if (mode === 'field-points' && identity.role !== 'REPAIR_CREW') throw Error('offline_point_authority_invalid');
  await requireOfflineNativeAcceptance(identity,undefined,true);
  crewReadGuard(identity);
  const owned = (r: OfflineJournalRecord) =>
    r.identity.actor === identity.actor && r.identity.role === identity.role &&
    r.identity.environment === identity.environment && r.identity.scope === identity.scope && r.identity.partition === identity.partition;

  const journal = await openOfflineJournal(identity);
  const rows = await journal.list();
  crewReadGuard(identity);

  // 1. Recover enrollment first, then task snapshots, retaining exact identity/key/body.
  for (const r of [...rows].sort((a,b)=>Number(a.proof.kind==='snapshot')-Number(b.proof.kind==='snapshot'))) {
    if (r.projectId !== projectId || !sameOfflinePartition(r.identity,identity) || !['enrollment', 'snapshot'].includes(String(r.proof.kind))) continue;
    if (r.proof.kind === 'snapshot' && (JSON.parse(r.body) as { taskId?: string }).taskId !== taskId) continue;
    if (!owned(r)&&['PREPARED','UNKNOWN_OUTCOME','IN_FLIGHT','RECEIVED'].includes(r.phase)) {
      if(r.proof.kind==='snapshot')await reconcileDeviceSessionForProject(identity,projectId,taskId);
      await recoverInterruptedDeviceIntent(r,identity);
      continue;
    }
    if (r.phase === 'IN_FLIGHT') {
      const next = r.receipt && typeof (r.receipt as { id?: string }).id === 'string'
        ? await journal.transition(r, 'RECEIVED', r.receipt)
        : await journal.transition(r, 'UNKNOWN_OUTCOME');
      if (next.phase === 'UNKNOWN_OUTCOME') {
        const received = await dispatchOfflineIntent(next);
        await reconcileDeviceIntent(received);
      } else if (next.phase === 'RECEIVED') {
        await reconcileDeviceIntent(next);
      }
    } else if (r.phase === 'UNKNOWN_OUTCOME') {
      const received = await dispatchOfflineIntent(r);
      await reconcileDeviceIntent(received);
    } else if (r.phase === 'RECEIVED') {
      await reconcileDeviceIntent(r);
    }
  }

  // 2. Re-check if cross-session device/snapshot confirmation is needed.
  const latestRows = await journal.list();
  crewReadGuard(identity);
  const confirms = latestRows.filter(r => r.projectId === projectId && owned(r) && r.phase === 'RECONCILED' && r.proof.kind === 'session-confirm');
  const confirmedRegs = new Set(confirms.map(r => String(r.proof.registrationId)));
  const confirmedSnaps = new Set(confirms.flatMap(r => Array.isArray(r.proof.snapshotIds) ? r.proof.snapshotIds.map(String) : []));
  const reg = latestRows.find(r => r.projectId === projectId && r.proof.kind === 'enrollment');
  const taskSnapshots = latestRows.filter(
    r => r.projectId === projectId && r.proof.kind === 'snapshot' && (JSON.parse(r.body) as { taskId?: string }).taskId === taskId,
  );
  const head = taskSnapshots.at(-1);
  const regNeedsConfirm = !!reg && reg.phase === 'RECONCILED' && sameOfflinePartition(reg.identity, identity) &&
    !owned(reg) && !confirmedRegs.has(String((reg.receipt as { id?: string } | undefined)?.id ?? ''));
  const headNeedsConfirm = !!head && head.phase === 'RECONCILED' && sameOfflinePartition(head.identity, identity) &&
    !owned(head) && !confirmedSnaps.has(head.id);

  if (regNeedsConfirm || headNeedsConfirm) {
    await reconcileDeviceSessionForProject(identity, projectId, taskId);
  }

  const headReceipt = head?.receipt as SourceSnapshot | undefined;
  const shouldRefresh = !!head && head.phase === 'RECONCILED' && (forceRefresh ||
    !!serverVersion && !!headReceipt?.taskVersion && headReceipt.taskVersion !== serverVersion ||
    !!headReceipt?.id && signedSnapshotConsumed(latestRows, identity, projectId, taskId, headReceipt.id));
  return downloadCrewOfflineTaskDetailed(identity, projectId, taskId, shouldRefresh, mode);
}
