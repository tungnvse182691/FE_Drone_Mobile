import { apiClient } from './client';
import { crewReadGuard } from './crewSafetyWorkflow';
import { isCrewResourceId, isRepairItemVersion, type CrewRepairTimeAssessment } from './crewApi';
import type { QueueIdentity } from '../offline/upload-queue';
import { openOfflineJournal, sameOfflinePartition, type OfflineJournalRecord } from './crewOfflineJournal';
import { offlineNative, offlineQaNativeFor, offlineQaWrappedSoftwareAllowed, unavailableCapability, type NativeCapability } from '../../modules/roadguard-offline-crypto';

export interface DeviceRegistration {
  id:string;projectId?:string;actorId:string;deviceId:string;revision:number;role:string;
  encryptionPublicKey:string;signingPublicKey:string;keyFingerprint:string;registeredAt:string;revokedAt:string|null;
}
export interface SourceSnapshot {
  id:string;taskId:string;assignmentId:string;originalActorId:string;deviceRegistrationId:string;taskVersion:string;
  assignmentHash:string;contentHash:string;downloadedAt:string;snapshot:unknown;
}
export interface OfflinePointAuthority {
  schemaVersion: 3;
  projectId: string; snapshotId: string; taskId: string; assignmentId: string; actorId: string;
  deviceRegistrationId: string; issuedAt: string;
  executionTimeProvenance: 'UNCERTAIN';
  executionPermission: 'REQUIRES_PINNED_GRANT_AND_ORIGINAL_WINDOW';
  points: { id: string; version: string; sourceVersion: string; state: string;
    parentStartOriginId: string | null; originalWindowExpiresAt: string | null }[];
  grants: { grant: import('./crewFieldDiscovery').DiscoveryGrant & { policyRevisionId: string };
    parentStartOriginId: string | null; originalWindowStartedAt: string | null;
    windowExpiresAt: string | null; reasonCode: string | null }[];
}

/** R2 policy authority, kept separate from legacy V3 queues. */
export interface OfflinePolicyPointAuthority extends Omit<OfflinePointAuthority, 'schemaVersion' | 'executionPermission' | 'grants' | 'points'> {
  schemaVersion: 4;
  authorityMode?: string;
  assignmentMode: 'MEASURE_ONLY' | 'POLICY_CONDITIONAL_REPAIR' | string;
  policySetRevisionId: string | null;
  policySet?: unknown;
  policies?: unknown[];
  measurementScope?: unknown;
  executionPermission: 'REQUIRES_PINNED_POLICY_AND_ORIGINAL_WINDOW';
  parentStartOriginId: string | null;
  originalWindowStartedAt: string | null;
  windowExpiresAt: string | null;
  points: { id: string; version: string; state: string;
    subjectVersion: { kind: string; id: string; version: string };
    startOriginId: string | null; finishOriginId: string | null }[];
}

export function validatePolicyPointSnapshot(v: SourceSnapshot, identity: QueueIdentity, projectId: string): OfflinePolicyPointAuthority {
  const source = v.snapshot as Record<string, unknown>;
  const auth = source?.fieldPolicyPointAuthority as OfflinePolicyPointAuthority;
  const instant = (x: unknown) => typeof x === 'string' && Number.isFinite(Date.parse(x));
  if (identity.role !== 'REPAIR_CREW' || ![projectId, v.taskId, v.deviceRegistrationId, identity.actor].every(isCrewResourceId) ||
      source?.fieldPointAuthority != null || source?.fastTrackOfflineAuthority != null || source?.id !== v.taskId || source.projectId !== projectId ||
      source.assignmentId !== v.assignmentId || source.originalActorId !== identity.actor ||
      !['InProgress', 'SupplementRequired'].includes(String(source.status)) || auth?.schemaVersion !== 4 ||
      auth.snapshotId !== v.id || auth.projectId !== projectId || auth.taskId !== v.taskId || auth.assignmentId !== v.assignmentId ||
      auth.actorId !== identity.actor || auth.deviceRegistrationId !== v.deviceRegistrationId || !instant(auth.issuedAt) ||
      !instant(v.downloadedAt) ||
      !['MEASURE_ONLY', 'POLICY_CONDITIONAL_REPAIR'].includes(auth.assignmentMode) ||
      (auth.assignmentMode === 'POLICY_CONDITIONAL_REPAIR' && (typeof auth.policySetRevisionId !== 'string' || !auth.policySetRevisionId.trim())) ||
      auth.executionPermission !== 'REQUIRES_PINNED_POLICY_AND_ORIGINAL_WINDOW' ||
      (auth.parentStartOriginId != null && !isCrewResourceId(auth.parentStartOriginId)) ||
      (auth.originalWindowStartedAt != null && !instant(auth.originalWindowStartedAt)) ||
      (auth.windowExpiresAt != null && !instant(auth.windowExpiresAt)) ||
      (auth.windowExpiresAt != null && auth.originalWindowStartedAt != null && Date.parse(auth.windowExpiresAt) <= Date.parse(auth.originalWindowStartedAt)) ||
      !Array.isArray(auth.points) || auth.points.length > 1000 ||
      auth.points.some(p => !isCrewResourceId(p?.id) || !isRepairItemVersion(p.version) || typeof p.state !== 'string' ||
        !p.state.trim() || !p.subjectVersion || !['ASSIGNED_DEFECT', 'DISCOVERED_SOURCE'].includes(p.subjectVersion.kind) ||
        !isCrewResourceId(p.subjectVersion.id) || !isRepairItemVersion(p.subjectVersion.version) ||
        (p.startOriginId != null && !isCrewResourceId(p.startOriginId)) ||
        (p.finishOriginId != null && !isCrewResourceId(p.finishOriginId))) ||
      new Set(auth.points.map(p => p.id.toLowerCase())).size !== auth.points.length)
    throw Error('offline_policy_point_authority_invalid');
  validateSnapshot(v, identity, { id: auth.snapshotId, taskId: auth.taskId, assignmentId: auth.assignmentId,
    deviceRegistrationId: auth.deviceRegistrationId, taskVersion: v.taskVersion });
  return auth;
}

/** A pin identifies an existing source. The server revalidates the grant and window on admission. */
export function validatePointSnapshot(v: SourceSnapshot, identity: QueueIdentity, projectId: string): OfflinePointAuthority {
  const source = v.snapshot as Record<string, unknown>;
  const auth = source?.fieldPointAuthority as OfflinePointAuthority;
  const instant = (x: unknown) => typeof x === 'string' && Number.isFinite(Date.parse(x));
  if (identity.role !== 'REPAIR_CREW' || ![projectId, v.taskId, v.deviceRegistrationId, identity.actor].every(isCrewResourceId) ||
      source?.fieldPolicyPointAuthority != null || source?.fastTrackOfflineAuthority != null || source?.id !== v.taskId || source.projectId !== projectId ||
      source.assignmentId !== v.assignmentId || source.originalActorId !== identity.actor ||
      !['InProgress', 'SupplementRequired'].includes(String(source.status)) ||
      auth?.schemaVersion !== 3 || auth.snapshotId !== v.id || auth.projectId !== projectId ||
      auth.taskId !== v.taskId || auth.assignmentId !== v.assignmentId || auth.actorId !== identity.actor ||
      auth.deviceRegistrationId !== v.deviceRegistrationId || !instant(auth.issuedAt) || !instant(v.downloadedAt) ||
      auth.executionTimeProvenance !== 'UNCERTAIN' || auth.executionPermission !== 'REQUIRES_PINNED_GRANT_AND_ORIGINAL_WINDOW' ||
      !Array.isArray(auth.points) || auth.points.length > 1000 || auth.points.some(p =>
        !isCrewResourceId(p?.id) || !isRepairItemVersion(p.version) || !isRepairItemVersion(p.sourceVersion) ||
        typeof p.state !== 'string' || !p.state.trim() || (p.parentStartOriginId != null && !isCrewResourceId(p.parentStartOriginId)) ||
        (p.originalWindowExpiresAt != null && !instant(p.originalWindowExpiresAt))) ||
      new Set(auth.points.map(p => p.id.toLowerCase())).size !== auth.points.length ||
      !Array.isArray(auth.grants) || auth.grants.length > 100 || auth.grants.some(pin => {
        const g = pin?.grant;
        return !isCrewResourceId(g?.id) || !isCrewResourceId(g.policyRevisionId) || !isRepairItemVersion(g.version) ||
          g.parentAssignmentId !== v.assignmentId || g.crewId !== identity.actor || g.revokedAt !== null ||
          !isCrewResourceId(g.segmentId) || typeof g.checklistVersion !== 'string' || !g.checklistVersion.trim() ||
          typeof g.defectTypeCode !== 'string' || !g.defectTypeCode.trim() || !Array.isArray(g.measurements) || !Array.isArray(g.stopConditions) ||
          !instant(g.startsAt) || !instant(g.endsAt) || Date.parse(g.endsAt) <= Math.max(Date.parse(auth.issuedAt), Date.parse(g.startsAt)) ||
          (pin.windowExpiresAt == null ? pin.parentStartOriginId != null || pin.originalWindowStartedAt != null :
            !isCrewResourceId(pin.parentStartOriginId) || !instant(pin.originalWindowStartedAt) || !instant(pin.windowExpiresAt) ||
            Date.parse(pin.windowExpiresAt) <= Date.parse(pin.originalWindowStartedAt!));
      }) || new Set(auth.grants.map(p => p.grant.id.toLowerCase())).size !== auth.grants.length)
    throw Error('offline_point_authority_invalid');
  validateSnapshot(v, identity, { id: auth.snapshotId, taskId: auth.taskId, assignmentId: auth.assignmentId,
    deviceRegistrationId: auth.deviceRegistrationId, taskVersion: v.taskVersion });
  return auth;
}
export interface OfflineItemReceipt {
  originId:string;kind:string;state:string;code:string|null;effectId:string|null;canonicalOriginId:string|null;
  durableAcknowledgment:boolean;serverReceivedAt:string;outcome:unknown;admission?:OfflineAdmissionReadback|null;
}
export interface OfflineCaptureReadback {
  captureOriginId:string;fileId:string|null;uploadId:string|null;uploadStatus:string;
  uploadFailureCode?:string|null;
  purpose:string;mediaType:string;checksumSha256:string;declaredSizeBytes:number|null;sizeBytes:number|null;
}
export interface OfflineAdmissionReadback {
  id:string;projectId:string;batchId:string;sourceBatchId:string;sourceDeviceRegistrationId:string;
  originId:string;taskId:string;assignmentId:string;snapshotId:string;originalActorId:string;currentImporterId:string;
  grantId:string|null;status:string;captures:OfflineCaptureReadback[];
  timeAssessment?: CrewRepairTimeAssessment | null;
}
export interface OfflineBatchReceipt {
  batchId:string;items:OfflineItemReceipt[];localQueueInstruction:string;
  fastTrackOfflineIntake?: {authorityId:string;admittedAt:string;syncDueAt:string;evidenceDueAt:string}|null;
}
export interface OfflinePackageDetail {
  id:string;projectId:string;originalActorId:string;sourceDeviceRegistrationId:string;sourceBatchId:string;
  manifestHash:string;payloadHash:string;cipherPackageJson:string;signedManifestJson:string;sourceSignature:string;
}
export interface OfflineGrantDetail {
  id:string;projectId:string;packageId:string;sourceActorId:string;sourceDeviceRegistrationId:string;
  recipientActorId:string;recipientDeviceRegistrationId:string;role:string;issuedBy:string;
  issuedAt:string;expiresAt:string;manifestHash:string;scopeJson:string;revokedAt:string|null;
}
export type OfflineReadKind='artifacts'|'batches'|'devices'|'grants'|'origins'|'packages'|'snapshots';
const reads:OfflineReadKind[]=['artifacts','batches','devices','grants','origins','packages','snapshots'];
export function offlineProjectPath(projectId:string):string {
  if(!isCrewResourceId(projectId))throw Error('offline_project_source_required');
  return `/projects/${projectId}/offline`;
}
/** API-114/115/117/120/123/124/128. No public URLs and no privileged discovery fallback. */
export async function readOfflineResource<T=unknown>(identity:QueueIdentity,projectId:string,kind:OfflineReadKind,id:string,signal?:AbortSignal):Promise<T> {
  crewReadGuard(identity);if(!reads.includes(kind)||!isCrewResourceId(id))throw Error('offline_resource_source_required');
  const r=await apiClient.get<T>(`${offlineProjectPath(projectId)}/${kind}/${id}`,{
    ...(signal ? { signal } : {}),
    ...(kind==='devices' ? { timeout:8_000, skipTransportRetry:true } : {}),
  });crewReadGuard(identity);return r.data;
}
export function validateDevice(v:DeviceRegistration,identity:QueueIdentity,registrationId:string,deviceId?:string):void {
  if(!v||v.id!==registrationId||!isCrewResourceId(v.deviceId)||v.actorId!==identity.actor||v.role!=='RepairCrew'||
    v.revokedAt!==null||(deviceId!==undefined&&v.deviceId!==deviceId)||typeof v.signingPublicKey!=='string'||typeof v.encryptionPublicKey!=='string')throw Error('offline_device_invalid_or_revoked');
}
export function validateSnapshot(v:SourceSnapshot,identity:QueueIdentity,expected:{id:string;taskId:string;assignmentId:string;deviceRegistrationId:string;taskVersion:string}):void {
  if(!v||Object.entries(expected).some(([k,x])=>(v as unknown as Record<string,unknown>)[k]!==x)||v.originalActorId!==identity.actor||
    !isRepairItemVersion(v.taskVersion)||!v.snapshot||!isCrewResourceId(v.id)||!isCrewResourceId(v.assignmentId)||
    !/^[a-f0-9]{64}$/i.test(v.assignmentHash)||!/^[a-f0-9]{64}$/i.test(v.contentHash))throw Error('offline_snapshot_invalid');
}
/** Repair item rowversion and binding are distinct from the task version. Server revalidates authority at admission. */
export function validateRepairSnapshot(v:SourceSnapshot,identity:QueueIdentity,itemId?:unknown):Record<string,unknown> {
  const r=(v.snapshot as {repair?:Record<string,unknown>})?.repair;
  if(!r||r.schemaVersion!==1||!['packageId','itemId','bindingId'].every(k=>isCrewResourceId(r[k]))||
    !isRepairItemVersion(r.itemVersion)||r.taskId!==v.taskId||r.assignmentId!==v.assignmentId||r.crewId!==identity.actor||
    (itemId!==undefined&&r.itemId!==itemId)||!['Normal','FastTrack'].includes(String(r.mode))||
    r.executeAuthority!=='REVALIDATE_CURRENT_SOURCE_AT_ADMISSION')throw Error('offline_repair_snapshot_source_required');
  return r;
}
export function validateBatch(v:OfflineBatchReceipt):void {
  if(!v||!isCrewResourceId(v.batchId)||v.localQueueInstruction!=='KEEP_UNACKNOWLEDGED_OR_CONFLICTED_ITEMS'||!Array.isArray(v.items)||
    v.items.length===0||new Set(v.items.map(i=>i.originId)).size!==v.items.length||v.items.some(i=>!isCrewResourceId(i.originId)||typeof i.state!=='string'||
      typeof i.kind!=='string'||typeof i.durableAcknowledgment!=='boolean'||!Number.isFinite(Date.parse(i.serverReceivedAt))))throw Error('offline_batch_receipt_invalid');
}
export function deviceBinding(identity:QueueIdentity,deviceId:string):string {
  if(!isCrewResourceId(deviceId))throw Error('offline_device_id_invalid');
  return JSON.stringify([identity.actor,identity.environment,identity.role,deviceId]);
}
export function crewOfflineNative(identity:QueueIdentity) {
  return offlineQaNativeFor(identity.environment)??offlineNative;
}
/** Does not provision keys or mutate the journal. */
export async function inspectOfflineDevice(identity:QueueIdentity, trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
  crewReadGuard(identity);
  const native=crewOfflineNative(identity);
  if(!native)return {capability:unavailableCapability,deviceId:null};
  const endProbe=trace?.begin('native-capability');
  try {
    const deviceId=await native.installationId();crewReadGuard(identity);
    const capability=await native.capability(deviceBinding(identity,deviceId));crewReadGuard(identity);
    return {deviceId,capability};
  } finally { endProbe?.(); }
}

export type OfflineNativeBlock = 'MODULE_UNAVAILABLE' | 'ANDROID_UNSUPPORTED' | 'NATIVE_ACCEPTANCE_PENDING' | 'KEY_UNAVAILABLE' | 'KEY_LOST';
const hardwareLevels = ['STRONGBOX','TRUSTED_ENVIRONMENT'];
const keystoreLevels = [...hardwareLevels,'HARDWARE_UNSPECIFIED','SOFTWARE'];

/** Capability is reported by the bound native provider, never inferred from OS version alone. */
export function offlineNativeBlock(identity:QueueIdentity,cap:NativeCapability,allowProvision=false):OfflineNativeBlock|null {
  if(cap?.available!==true)return 'MODULE_UNAVAILABLE';
  if(!Number.isInteger(cap.apiLevel)||cap.apiLevel<28||cap.securityProfile==='UNAVAILABLE')return 'ANDROID_UNSUPPORTED';
  if(cap.keysetStatus==='PARTIAL_OR_LOST'||cap.reason==='KEY_LOSS_RECOVERY_REQUIRED')return 'KEY_LOST';
  const profile=cap.securityProfile;
  const qa=profile==='WRAPPED_SOFTWARE' && (!!offlineQaNativeFor(identity.environment)||offlineQaWrappedSoftwareAllowed(identity));
  const hardware=profile==='HARDWARE_PROTECTED'&&cap.apiLevel>=31;
  const compatible=profile==='KEYSTORE_SIGN_WRAPPED_ECDH';
  if(!hardware&&!compatible&&!qa)return 'NATIVE_ACCEPTANCE_PENDING';
  const levels=cap.securityLevel;
  if(!levels||cap.storageUsable!==true)return 'KEY_UNAVAILABLE';
  if(cap.keysetStatus==='MISSING'){
    return allowProvision&&cap.canProvision===true&&levels.signing==='MISSING'&&levels.agreement==='MISSING'&&
      cap.existingKeysUsable===false&&cap.signingUsable===false&&cap.agreementUsable===false ? null : 'KEY_UNAVAILABLE';
  }
  if(cap.keysetStatus!=='READY'||cap.existingKeysUsable!==true||cap.signingUsable!==true||cap.agreementUsable!==true)return 'KEY_UNAVAILABLE';
  if(hardware&&(!hardwareLevels.includes(levels.signing)||!hardwareLevels.includes(levels.agreement)))return 'KEY_UNAVAILABLE';
  if(compatible&&(!keystoreLevels.includes(levels.signing)||!keystoreLevels.includes(levels.wrapping??'')||levels.agreement!=='SOFTWARE_WRAPPED_AES_GCM'))return 'KEY_UNAVAILABLE';
  return null;
}

export async function requireOfflineNativeAcceptance(identity:QueueIdentity,capability?:NativeCapability,allowProvision=false):Promise<void> {
  crewReadGuard(identity);
  const cap=capability??(await inspectOfflineDevice(identity)).capability;
  crewReadGuard(identity);
  const reason=offlineNativeBlock(identity,cap,allowProvision);
  if(reason)throw Object.assign(Error(reason==='KEY_LOST'?'KEY_LOSS_RECOVERY_REQUIRED':'BLOCKED_NATIVE'),{nativeBlock:reason});
}

/** Exact durable bytes only, no body reconstruction or automatic adoption after login. */
export async function dispatchOfflineIntent(record:OfflineJournalRecord,authority:QueueIdentity=record.identity,checkBeforeSend?:()=>Promise<void>,
  expiryReplay?: {originId:string;binding:Parameters<Awaited<ReturnType<typeof openOfflineJournal>>['beginFastTrackExpiryReplay']>[2]}, onDispatch?:()=>void):Promise<OfflineJournalRecord> {
  if(authority!==record.identity&&!sameOfflinePartition(record.identity,authority))throw Error('offline_session_changed');
  await requireOfflineNativeAcceptance(authority);crewReadGuard(authority);
  const base=offlineProjectPath(record.projectId);
  if(!(record.path==='/offline/uploads'&&record.proof.kind==='admission-upload')&&
    !['/devices','/snapshots','/sync','/starts/reconcile'].some(s=>record.path===base+s)&&
    !new RegExp('^'+base+'/devices/[a-fA-F0-9-]{36}/revoke$').test(record.path))throw Error('offline_write_not_admitted');
  const journal=await openOfflineJournal(authority);
  if(checkBeforeSend)await checkBeforeSend();
  crewReadGuard(authority);
  // CAS before transport makes concurrent taps fail closed; IN_FLIGHT after crash requires explicit reconciliation.
  const pending=expiryReplay
    ? await journal.beginFastTrackExpiryReplay(record,expiryReplay.originId,expiryReplay.binding)
    : await journal.transition(record,'IN_FLIGHT');
  try {
    crewReadGuard(authority);
    onDispatch?.();
    crewReadGuard(authority);
    // An explicit offline sync must return control promptly when transport is
    // unavailable. The journal remains UNKNOWN_OUTCOME and the user can run
    // the existing reconciliation action, so axios retries do not hold the
    // screen for multiple 30-second windows.
    const r=await apiClient.post(record.path,record.body,{headers:{'Content-Type':'application/json','Idempotency-Key':record.key},transformRequest:[data=>data],...{ skipTransportRetry: true }});
    crewReadGuard(authority);
    if(record.proof.kind==='admission-upload'&&record.proof.restartUploadId&&r.status!==201)
      throw Error('offline_evidence_restart_receipt_invalid');
    if(pending.fastTrackExpiryHistory?.length){
      validateBatch(r.data);
      if(r.data.batchId!==pending.fastTrackExpiryHistory[0].serverBatchId)throw Error('offline_batch_readback_mismatch');
    }
    return await journal.transition(pending,'RECEIVED',r.data);
  } catch(e) {
    // Even 4xx may be after a previous uncertain attempt. Never invent rejection or discard bytes.
    try {crewReadGuard(authority);await journal.transition(pending,'UNKNOWN_OUTCOME');}catch{/* Old owner retains IN_FLIGHT for read-only reconciliation. */}
    throw e;
  }
}
