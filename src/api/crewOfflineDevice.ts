import { apiClient } from './client';
import { requireMobileR4Contract, r4WriteConfig } from './mobileR4Contract';
import { crewReadGuard } from './crewSafetyWorkflow';
import { getFieldInspectionTaskDetailReal, getRepairEligibilityReal, validateCrewTaskDetail, isCrewResourceId, isRepairItemVersion } from './crewApi';
import { offlineP1363, offlineSigningPublicKey } from './crewOfflineCrypto';
import { assertOfflineSourceIdentity, openOfflineJournal, sameOfflinePartition, type CrewR4VerifiedSource } from './crewOfflineJournal';
import { crewOfflineNative, deviceBinding, inspectOfflineDevice, offlineProjectPath, requireOfflineNativeAcceptance, readOfflineResource, validateDevice, validateSnapshot, type DeviceRegistration, type SourceSnapshot } from './crewOfflineWorkflow';
import type { DeviceRecoveryBinding, OfflineJournalRecord, OfflineSourceRows } from './crewOfflineJournal';
import type { QueueIdentity } from '../offline/upload-queue';
import { uuidv4 } from '../utils/uuid';

export { crewOfflineNative, deviceBinding, inspectOfflineDevice };
/** Local preparation source, never an HTTP error fallback or permission to dispatch.
 * Only authenticated GET receipts persisted by reconcileDeviceIntent are admitted.
 * Session adoption and uncertain revocations require separate online recovery.
 */
export async function readLocalOfflineSources(identity:QueueIdentity,projectId:string,registrationId:string,deviceId:string,operationSource?: OfflineSourceRows) {
  crewReadGuard(identity);
  const base=offlineProjectPath(projectId), source=operationSource??await (await openOfflineJournal(identity)).readSource();
  assertOfflineSourceIdentity(source,identity);
  const rows=source.rows;
  const owned=(r:OfflineJournalRecord)=>r.projectId===projectId&&r.identity.actor===identity.actor&&
    r.identity.role===identity.role&&r.identity.environment===identity.environment&&r.identity.scope===identity.scope&&r.identity.partition===identity.partition;
  const sessionConfirms=rows.filter(r=>owned(r)&&r.phase==='RECONCILED'&&r.proof.kind==='session-confirm');
  const confirmedRegistrations=new Set(sessionConfirms.map(r=>String(r.proof.registrationId)));
  const confirmedSnapshots=new Set(sessionConfirms.flatMap(r=>Array.isArray(r.proof.snapshotIds)?r.proof.snapshotIds.map(String):[]));
  if(rows.some(r=>r.projectId===projectId&&r.proof.kind==='revocation'&&r.proof.registrationId===registrationId))throw Error('offline_device_revocation_requires_online_check');
  const enrollment=rows.find(r=>r.projectId===projectId&&r.phase==='RECONCILED'&&r.proof.kind==='enrollment'&&r.path===base+'/devices'&&(r.receipt as DeviceRegistration)?.id===registrationId&&
    (owned(r)||(sameOfflinePartition(r.identity,identity)&&confirmedRegistrations.has(registrationId))));
  if(!enrollment)throw Error('offline_verified_device_not_downloaded');
  const device=enrollment.receipt as DeviceRegistration,request=source.body(enrollment);
  validateDevice(device,identity,registrationId,deviceId);
  if(device.projectId!==projectId||request.deviceId!==deviceId||request.signingPublicKey!==device.signingPublicKey||request.encryptionPublicKey!==device.encryptionPublicKey)throw Error('offline_device_source_mismatch');
  const snapshots:SourceSnapshot[]=[];
  const heads=new Map<string,OfflineJournalRecord>();
  for(const r of rows){
    if(r.projectId!==projectId||r.phase!=='RECONCILED'||r.proof.kind!=='snapshot'||r.path!==base+'/snapshots')continue;
    if(!owned(r)&&!sameOfflinePartition(r.identity,identity))continue;
    const request=source.body(r);
    if(request.deviceRegistrationId!==registrationId)continue;
    if(typeof request.taskId!=='string')throw Error('offline_snapshot_source_mismatch');
    const prior=heads.get(request.taskId);
    if((prior&&r.proof.previousSnapshotIntentId!==prior.id)||(!prior&&r.proof.previousSnapshotIntentId))throw Error('offline_snapshot_lineage_invalid');
    heads.set(request.taskId,r);
    if(!owned(r)&&!confirmedSnapshots.has(r.id))continue;
    const snapshot=r.receipt as SourceSnapshot;
    validateSnapshot(snapshot,identity,{id:snapshot?.id,taskId:request.taskId,assignmentId:String(r.proof.assignmentId),deviceRegistrationId:registrationId,taskVersion:String(r.proof.taskVersion)});
    const facts=snapshot.snapshot as Record<string,unknown>;
    if(facts.id!==snapshot.taskId||facts.projectId!==projectId||facts.assignmentId!==snapshot.assignmentId||facts.originalActorId!==identity.actor||!facts.location||!Number.isFinite(Date.parse(snapshot.downloadedAt)))throw Error('offline_snapshot_source_mismatch');
    snapshots.push(snapshot);
  }
  return {device,snapshots};
}
/** Explicit enrollment only. Existing journal (including old sessions) forbids silent regeneration after key loss. */
export async function prepareDeviceEnrollment(identity:QueueIdentity,projectId:string,taskId:string) {
  const offlineNative=crewOfflineNative(identity);
  const {deviceId,capability}=await inspectOfflineDevice(identity);
  await requireOfflineNativeAcceptance(identity,capability,true);
  crewReadGuard(identity);if(!deviceId||!offlineNative)throw Error('BLOCKED_NATIVE');
  const j=await openOfflineJournal(identity);
  const rows=await j.list();crewReadGuard(identity);
  if(rows.some(r=>r.projectId===projectId&&r.proof.kind==='enrollment'))throw Error('offline_existing_intent_reconciliation_required');
  if(capability.keysetStatus==='MISSING'&&rows.some(r=>sameOfflinePartition(r.identity,identity)&&r.proof.kind==='enrollment'))
    throw Error('KEY_LOSS_RECOVERY_REQUIRED');
  const detail=await getFieldInspectionTaskDetailReal(projectId,taskId);crewReadGuard(identity);
  validateCrewTaskDetail(detail.data,detail.etag,projectId,taskId,identity.actor);
  if(!isCrewResourceId(detail.data.assignmentId))throw Error('offline_assignment_required');
  const binding=deviceBinding(identity,deviceId),cap=capability.keysetStatus==='MISSING'?await offlineNative.createKeys(binding):capability;
  await requireOfflineNativeAcceptance(identity,cap);crewReadGuard(identity);
  const keys=await offlineNative.publicKeys(binding);crewReadGuard(identity);
  offlineSigningPublicKey(keys.signingPublicKey);offlineSigningPublicKey(keys.encryptionPublicKey);
  const challenge=`roadguard.offline.enrollment.v1:${uuidv4()}`;
  const signature=await offlineNative.signManifest(binding,challenge);crewReadGuard(identity);
  offlineP1363(signature);
  if(!await offlineNative.verifyManifest(keys.signingPublicKey,challenge,signature))throw Error('offline_signature_self_verify_failed');
  crewReadGuard(identity);
  return j.prepare({id:uuidv4(),identity,projectId,path:offlineProjectPath(projectId)+'/devices',key:uuidv4(),
    body:JSON.stringify({deviceId,...keys}),proof:{kind:'enrollment',taskId,assignmentId:detail.data.assignmentId,taskVersion:detail.data.version}});
}

export interface CrewR4BundlePayload {
  task: {
    taskId: string;
    projectId: string;
    routeId: string;
    kind: string;
    state: string;
    assignmentId: string;
    crewId: string;
    revisionId: string;
    version: string;
  };
  deviceId: string;
  snapshotId: string;
  timeAnchorId: string;
  serverTime?: string | null;
  round: number;
}

/** R4 device registration directly via POST /projects/{projectId}/offline/devices without legacy FieldInspectionTasks. */
export async function prepareCrewR4DeviceEnrollment(identity: QueueIdentity, projectId: string) {
  const offlineNative = crewOfflineNative(identity);
  const { deviceId, capability } = await inspectOfflineDevice(identity);
  await requireOfflineNativeAcceptance(identity, capability, true);
  crewReadGuard(identity);
  if (!deviceId || !offlineNative) throw Error('BLOCKED_NATIVE');
  const j = await openOfflineJournal(identity);
  const rows = await j.list();
  crewReadGuard(identity);
  if (rows.some(r => r.projectId === projectId && r.proof.kind === 'enrollment'))
    throw Error('offline_existing_intent_reconciliation_required');
  if (capability.keysetStatus === 'MISSING' && rows.some(r => sameOfflinePartition(r.identity, identity) && r.proof.kind === 'enrollment'))
    throw Error('KEY_LOSS_RECOVERY_REQUIRED');
  const binding = deviceBinding(identity, deviceId);
  const cap = capability.keysetStatus === 'MISSING' ? await offlineNative.createKeys(binding) : capability;
  await requireOfflineNativeAcceptance(identity, cap);
  crewReadGuard(identity);
  const keys = await offlineNative.publicKeys(binding);
  crewReadGuard(identity);
  offlineSigningPublicKey(keys.signingPublicKey);
  offlineSigningPublicKey(keys.encryptionPublicKey);
  const challenge = `roadguard.offline.enrollment.v1:${uuidv4()}`;
  const signature = await offlineNative.signManifest(binding, challenge);
  crewReadGuard(identity);
  offlineP1363(signature);
  if (!await offlineNative.verifyManifest(keys.signingPublicKey, challenge, signature))
    throw Error('offline_signature_self_verify_failed');
  crewReadGuard(identity);
  return j.prepare({
    id: uuidv4(),
    identity,
    projectId,
    path: `${offlineProjectPath(projectId)}/devices`,
    key: uuidv4(),
    body: JSON.stringify({ deviceId, ...keys }),
    proof: { kind: 'enrollment', r4: true },
  });
}

/** Validates an M05 bundle payload against verified actor/project/device without any P1 FieldInspectionTasks dependency. */
export function validateCrewR4BundlePayload(
  bundle: CrewR4BundlePayload,
  identity: QueueIdentity,
  projectId: string,
  registrationId: string,
  deviceId: string,
  expectedEtag?: string | null,
): Omit<CrewR4VerifiedSource, 'ownerScope'> {
  const t = bundle?.task;
  if (
    !t ||
    !isCrewResourceId(t.taskId) ||
    t.projectId !== projectId ||
    !isCrewResourceId(t.routeId) ||
    typeof t.kind !== 'string' || !t.kind.trim() ||
    typeof t.state !== 'string' || !t.state.trim() ||
    !isCrewResourceId(t.assignmentId) ||
    t.crewId !== identity.actor ||
    !isCrewResourceId(t.revisionId) ||
    !isRepairItemVersion(t.version) ||
    (expectedEtag != null && expectedEtag.trim() !== `"${t.version}"`) ||
    bundle.deviceId !== deviceId ||
    !isCrewResourceId(bundle.snapshotId) ||
    !isCrewResourceId(bundle.timeAnchorId) ||
    !isCrewResourceId(registrationId) ||
    typeof bundle.round !== 'number' || !Number.isSafeInteger(bundle.round) || bundle.round < 1
  ) {
    throw Error('offline_r4_source_invalid');
  }
  const rawServerTime = bundle.serverTime ?? null;
  if (rawServerTime !== null && (typeof rawServerTime !== 'string' || !Number.isFinite(Date.parse(rawServerTime)))) {
    throw Error('offline_r4_source_invalid');
  }
  return {
    projectId,
    taskId: t.taskId,
    routeId: t.routeId,
    kind: t.kind,
    assignmentId: t.assignmentId,
    revisionId: t.revisionId,
    deviceRegistrationId: registrationId,
    deviceId,
    snapshotId: bundle.snapshotId,
    timeAnchorId: bundle.timeAnchorId,
    taskVersion: t.version,
    round: bundle.round,
    state: t.state,
    acceptedAt: rawServerTime,
    downloadedAt: new Date().toISOString(),
  };
}

/** Persists a verified R4 M05 bundle durably in SQLite (works offline after restart & supports NORMAL round transitions). */
export async function saveCrewR4BundleSource(
  identity: QueueIdentity,
  projectId: string,
  registrationId: string,
  bundle: CrewR4BundlePayload,
  expectedEtag?: string | null,
): Promise<CrewR4VerifiedSource> {
  crewReadGuard(identity);
  const probe = await inspectOfflineDevice(identity);
  await requireOfflineNativeAcceptance(identity, probe.capability);
  crewReadGuard(identity);
  if (!probe.deviceId) throw Error('BLOCKED_NATIVE');
  const local = await readLocalOfflineSources(identity, projectId, registrationId, probe.deviceId);
  crewReadGuard(identity);
  validateDevice(local.device, identity, registrationId, probe.deviceId);
  const verified = validateCrewR4BundlePayload(bundle, identity, projectId, registrationId, probe.deviceId, expectedEtag);
  const j = await openOfflineJournal(identity);
  return j.saveR4TaskSource(verified);
}

/** Reads verified R4 device + persisted M05 source from SQLite without depending on legacy P1 snapshots. */
export async function readCrewR4OfflineSource(
  identity: QueueIdentity,
  projectId: string,
  taskId: string,
  registrationId: string,
  deviceId: string,
): Promise<{ device: DeviceRegistration; source: CrewR4VerifiedSource }> {
  crewReadGuard(identity);
  const local = await readLocalOfflineSources(identity, projectId, registrationId, deviceId);
  crewReadGuard(identity);
  validateDevice(local.device, identity, registrationId, deviceId);
  const j = await openOfflineJournal(identity);
  const source = await j.readR4TaskSource(projectId, taskId);
  crewReadGuard(identity);
  if (!source) throw Error('offline_r4_source_required');
  if (source.deviceRegistrationId !== registrationId || source.deviceId !== deviceId) {
    throw Error('offline_r4_source_invalid');
  }
  return { device: local.device, source };
}
export async function prepareDeviceSnapshot(identity:QueueIdentity,projectId:string,taskId:string,registrationId:string,previousSnapshotIntentId?:string) {
  const offlineNative=crewOfflineNative(identity);
  const probe=await inspectOfflineDevice(identity);
  await requireOfflineNativeAcceptance(identity,probe.capability);crewReadGuard(identity);
  if(!probe.deviceId||!offlineNative)throw Error('BLOCKED_NATIVE');
  const device=await readOfflineResource<DeviceRegistration>(identity,projectId,'devices',registrationId);
  validateDevice(device,identity,registrationId,probe.deviceId);
  const keys=await offlineNative.publicKeys(deviceBinding(identity,probe.deviceId));crewReadGuard(identity);
  if(keys.signingPublicKey!==device.signingPublicKey||keys.encryptionPublicKey!==device.encryptionPublicKey)throw Error('offline_device_key_mismatch');
  const t=await getFieldInspectionTaskDetailReal(projectId,taskId);crewReadGuard(identity);
  validateCrewTaskDetail(t.data,t.etag,projectId,taskId,identity.actor);
  if(!isCrewResourceId(t.data.assignmentId)||!['NewAssigned','Accepted','InProgress','SupplementRequired'].includes(t.data.status??''))throw Error('offline_assignment_not_active');
  const j=await openOfflineJournal(identity);
  const repair = t.data.repairContext;
  let prepareFastTrackOffline = t.data.mode === 'CONDITIONAL_FT' && !t.data.fieldDiscoveryId &&
    repair?.mode === 'FAST_TRACK' && repair.status === 'Assigned' && !repair.executionTime?.start &&
    !repair.executionTime?.finish && !repair.attempt && ['NewAssigned','Accepted','InProgress'].includes(t.data.status ?? '') &&
    !(await j.list()).some(row => row.projectId === projectId && row.proof.kind === 'signed-field-batch' &&
      (JSON.parse(row.body).operations as {taskId?: string}[] | undefined)?.some(op => op.taskId === taskId));
  crewReadGuard(identity);
  // An online assessment leaves API080's repair status at Assigned. Preserve P0
  // for that item; API146 is read only during online preparation, never at START.
  if(prepareFastTrackOffline&&t.data.status==='InProgress'&&repair){
    const {data:view,etag}=await getRepairEligibilityReal(projectId,repair.packageId,repair.itemId);
    crewReadGuard(identity);
    if(view.itemId!==repair.itemId||view.bindingId!==repair.bindingId||
      !/^h4-eligibility-v1-[a-f0-9]{64}$/.test(view.version)||etag!==`"${view.version}"`||
      (view.assessmentId!=null&&!isCrewResourceId(view.assessmentId)))throw Error('offline_fasttrack_authority_source_required');
    prepareFastTrackOffline=view.assessmentId==null;
  }
  // A predecessor requests a fresh server snapshot. RepairItem has its own
  // rowversion; an unchanged task version cannot prove repair facts are fresh.
  // Journal uniqueness serializes successors and refuses unresolved history.
  return j.prepare({id:uuidv4(),identity,projectId,path:offlineProjectPath(projectId)+'/snapshots',key:uuidv4(),
    body:JSON.stringify({deviceRegistrationId:registrationId,taskId,...(prepareFastTrackOffline?{prepareFastTrackOffline:true}:{})}),proof:{kind:'snapshot',assignmentId:t.data.assignmentId,taskVersion:t.data.version,
      ...(previousSnapshotIntentId?{previousSnapshotIntentId}:{})}});
}

/** API118 is an explicit command, never called by logout. Existing receipts/keys are preserved. */
export async function prepareDeviceRevocation(identity:QueueIdentity,projectId:string,registrationId:string,reason:string) {
  await requireOfflineNativeAcceptance(identity);crewReadGuard(identity);
  if(typeof reason!=='string'||!reason.trim()||reason.length>2000)throw Error('offline_revocation_reason_required');
  const text=reason,device=await readOfflineResource<DeviceRegistration>(identity,projectId,'devices',registrationId);
  validateDevice(device,identity,registrationId);
  if(device.projectId!==projectId)throw Error('offline_revocation_source_invalid');
  const j=await openOfflineJournal(identity);return j.prepare({id:uuidv4(),identity,projectId,
    path:offlineProjectPath(projectId)+`/devices/${registrationId}/revoke`,key:uuidv4(),body:JSON.stringify({reason:text}),
    proof:{kind:'revocation',registrationId,deviceId:device.deviceId,signingPublicKey:device.signingPublicKey,encryptionPublicKey:device.encryptionPublicKey}});
}
/** Device/snapshot POST views are provisional until the own GET returns the same server source. */
export async function reconcileDeviceIntent(record:OfflineJournalRecord) {
  return reconcileDeviceReceipt(record,record.identity);
}
async function reconcileDeviceReceipt(record:OfflineJournalRecord,authority:QueueIdentity,binding?:DeviceRecoveryBinding) {
  crewReadGuard(authority);
  const finish=async(actual:unknown)=>{
    crewReadGuard(authority);const j=await openOfflineJournal(authority);
    return binding?j.transitionDeviceRecovery(record,'RECONCILED',binding,actual):j.transition(record,'RECONCILED',actual);
  };
  if(record.phase!=='RECEIVED')throw Error('offline_receipt_required');
  const kind=record.proof.kind,body=JSON.parse(record.body),receipt=record.receipt as {id?:string};
  if(!isCrewResourceId(receipt?.id))throw Error('offline_server_receipt_required');
  if(kind==='enrollment'&&record.path===offlineProjectPath(record.projectId)+'/devices') {
    const actual=await readOfflineResource<DeviceRegistration>(authority,record.projectId,'devices',receipt.id);
    validateDevice(actual,record.identity,receipt.id,body.deviceId);
    if(actual.signingPublicKey!==body.signingPublicKey||actual.encryptionPublicKey!==body.encryptionPublicKey)throw Error('offline_device_key_mismatch');
    return finish(actual);
  }
  if(kind==='snapshot'&&record.path===offlineProjectPath(record.projectId)+'/snapshots') {
    const actual=await readOfflineResource<SourceSnapshot>(authority,record.projectId,'snapshots',receipt.id);
    validateSnapshot(actual,record.identity,{id:receipt.id,taskId:body.taskId,deviceRegistrationId:body.deviceRegistrationId,
      assignmentId:String(record.proof.assignmentId),taskVersion:String(record.proof.taskVersion)});
    return finish(actual);
  }
  if(kind==='revocation'&&record.path===offlineProjectPath(record.projectId)+`/devices/${record.proof.registrationId}/revoke`){
    const actual=await readOfflineResource<DeviceRegistration>(authority,record.projectId,'devices',receipt.id);crewReadGuard(record.identity);
    const matches=(v:DeviceRegistration)=>v.id===record.proof.registrationId&&v.projectId===record.projectId&&v.actorId===record.identity.actor&&
      v.role==='RepairCrew'&&v.deviceId===record.proof.deviceId&&isCrewResourceId(v.deviceId)&&
      typeof record.proof.signingPublicKey==='string'&&!!record.proof.signingPublicKey&&v.signingPublicKey===record.proof.signingPublicKey&&
      typeof record.proof.encryptionPublicKey==='string'&&!!record.proof.encryptionPublicKey&&v.encryptionPublicKey===record.proof.encryptionPublicKey&&
      typeof v.revokedAt==='string'&&Number.isFinite(Date.parse(v.revokedAt));
    // A pre-existing revoked GET alone does not attribute this command. Require its POST receipt too.
    if(!matches(record.receipt as DeviceRegistration)||!matches(actual)||actual.revokedAt!==(record.receipt as DeviceRegistration).revokedAt)throw Error('offline_revocation_readback_mismatch');
    return finish(actual);
  }
  throw Error('offline_reconciliation_source_not_supported');
}

/** Explicit recovery keeps the old command identity and bytes. Current native keys
 * prove installation continuity; snapshot recovery additionally needs a confirmed
 * registration in this session. The generic dispatcher cannot adopt these rows. */
export async function recoverInterruptedDeviceIntent(record:OfflineJournalRecord,authority:QueueIdentity) {
  crewReadGuard(authority);
  if(!sameOfflinePartition(record.identity,authority)||!['enrollment','snapshot'].includes(String(record.proof.kind)))throw Error('offline_session_recovery_required');
  const native=crewOfflineNative(authority),probe=await inspectOfflineDevice(authority);
  await requireOfflineNativeAcceptance(authority,probe.capability);crewReadGuard(authority);
  if(!native||!probe.deviceId)throw Error('BLOCKED_NATIVE');
  const keys=await native.publicKeys(deviceBinding(authority,probe.deviceId));crewReadGuard(authority);
  offlineSigningPublicKey(keys.signingPublicKey);offlineSigningPublicKey(keys.encryptionPublicKey);
  const binding:DeviceRecoveryBinding={deviceId:probe.deviceId,signingPublicKey:keys.signingPublicKey,encryptionPublicKey:keys.encryptionPublicKey};
  const journal=await openOfflineJournal(authority),rows=await journal.list();crewReadGuard(authority);
  const enrollments=rows.filter(r=>r.projectId===record.projectId&&r.proof.kind==='enrollment');
  if(enrollments.length!==1)throw Error('offline_registration_reconciliation_required');
  const enrollment=enrollments[0],request=JSON.parse(enrollment.body);
  if(!sameOfflinePartition(enrollment.identity,authority)||Object.entries(binding).some(([k,v])=>request[k]!==v))throw Error('offline_device_key_mismatch');
  const regId=(enrollment.receipt as DeviceRegistration)?.id;
  if(rows.some(r=>r.projectId===record.projectId&&r.proof.kind==='revocation'&&(!regId||r.proof.registrationId===regId)))throw Error('offline_device_revocation_requires_online_check');
  if(record.proof.kind==='snapshot'){
    if(enrollment.phase!=='RECONCILED'||!isCrewResourceId(regId))throw Error('offline_registration_reconciliation_required');
    const device=await readOfflineResource<DeviceRegistration>(authority,record.projectId,'devices',regId);crewReadGuard(authority);
    validateDevice(device,authority,regId,probe.deviceId);
    if(device.projectId!==record.projectId||Object.entries(binding).some(([k,v])=>(device as unknown as Record<string,unknown>)[k]!==v))throw Error('offline_device_key_mismatch');
  }
  let next=record;
  const transition=(phase:Parameters<typeof journal.transitionDeviceRecovery>[1],receipt?:unknown)=>journal.transitionDeviceRecovery(next,phase,binding,receipt);
  if(next.phase==='IN_FLIGHT')next=await transition(isCrewResourceId((next.receipt as {id?:string})?.id)?'RECEIVED':'UNKNOWN_OUTCOME');
  if(['PREPARED','UNKNOWN_OUTCOME'].includes(next.phase)){
    const r4 = next.proof.kind === 'enrollment' && next.proof.r4 === true;
    if (r4) requireMobileR4Contract(authority.environment);
    next=await transition('IN_FLIGHT');
    try {
      crewReadGuard(authority);
      const result=await apiClient.post(next.path,next.body,{...(r4 ? r4WriteConfig : {}),
        headers:{'Content-Type':'application/json','Idempotency-Key':next.key},transformRequest:[data=>data]});
      crewReadGuard(authority);next=await transition('RECEIVED',result.data);
    }catch(error){
      try{crewReadGuard(authority);await transition('UNKNOWN_OUTCOME');}catch{/* Preserve IN_FLIGHT when authority changes. */}
      throw error;
    }
  }
  if(next.phase!=='RECEIVED')throw Error('offline_receipt_required');
  return reconcileDeviceReceipt(next,authority,binding);
}
