import { apiClient } from './client';
import { crewReadGuard } from './crewSafetyWorkflow';
import { isCrewResourceId, isRepairItemVersion } from './crewApi';
import type { QueueIdentity } from '../offline/upload-queue';
import { openOfflineJournal, sameOfflinePartition, type OfflineJournalRecord } from './crewOfflineJournal';
import { NATIVE_ACCEPTANCE_VERIFIED, offlineQaNativeFor } from '../../modules/roadguard-offline-crypto';

export interface DeviceRegistration {
  id:string;projectId?:string;actorId:string;deviceId:string;revision:number;role:string;
  encryptionPublicKey:string;signingPublicKey:string;keyFingerprint:string;registeredAt:string;revokedAt:string|null;
}
export interface SourceSnapshot {
  id:string;taskId:string;assignmentId:string;originalActorId:string;deviceRegistrationId:string;taskVersion:string;
  assignmentHash:string;contentHash:string;downloadedAt:string;snapshot:unknown;
}
export interface OfflineItemReceipt {
  originId:string;kind:string;state:string;code:string|null;effectId:string|null;canonicalOriginId:string|null;
  durableAcknowledgment:boolean;serverReceivedAt:string;outcome:unknown;admission?:OfflineAdmissionReadback|null;
}
export interface OfflineCaptureReadback {
  captureOriginId:string;fileId:string|null;uploadId:string|null;uploadStatus:string;
  purpose:string;mediaType:string;checksumSha256:string;declaredSizeBytes:number|null;sizeBytes:number|null;
}
export interface OfflineAdmissionReadback {
  id:string;projectId:string;batchId:string;sourceBatchId:string;sourceDeviceRegistrationId:string;
  originId:string;taskId:string;assignmentId:string;snapshotId:string;originalActorId:string;currentImporterId:string;
  grantId:string|null;status:string;captures:OfflineCaptureReadback[];
}
export interface OfflineBatchReceipt {batchId:string;items:OfflineItemReceipt[];localQueueInstruction:string}
export interface OfflineCollectionPage<T> {items:T[];nextCursor:string|null}
export interface OfflineDeviceSummary {
  id:string;projectId:string;actorId:string;deviceId:string;revision:number;role:string;registeredAt:string;revokedAt:string|null;
}
export interface OfflinePackageSummary {
  id:string;projectId:string;originalActorId:string;sourceDeviceRegistrationId:string;sourceBatchId:string;
}
export interface OfflineGrantSummary {
  id:string;projectId:string;packageId:string;issuedAt:string;expiresAt:string;revokedAt:string|null;
}
export interface OfflinePackageDetail {
  id:string;projectId:string;originalActorId:string;sourceDeviceRegistrationId:string;sourceBatchId:string;
  manifestHash:string;payloadHash:string;cipherPackageJson:string;signedManifestJson:string;sourceSignature:string;
}
export interface OfflineGrantItemScope {
  originId:string;kind:string;corePayloadHash:string;envelopeHash:string;
  taskId:string;assignmentId:string;snapshotId:string;repairResourceId?:string|null;
}
export interface OfflineGrantDetail {
  id:string;projectId:string;packageId:string;sourceActorId:string;sourceDeviceRegistrationId:string;
  recipientActorId:string;recipientDeviceRegistrationId:string;role:string;issuedBy:string;
  issuedAt:string;expiresAt:string;manifestHash:string;scopeJson:string;revokedAt:string|null;
}
export type OfflineReadKind='artifacts'|'batches'|'devices'|'grants'|'origins'|'packages'|'snapshots';
export type OfflineDiscoveryKind='devices'|'packages'|'grants';
const reads:OfflineReadKind[]=['artifacts','batches','devices','grants','origins','packages','snapshots'];
const discoveryKinds:OfflineDiscoveryKind[]=['devices','packages','grants'];
export function offlineProjectPath(projectId:string):string {
  if(!isCrewResourceId(projectId))throw Error('offline_project_source_required');
  return `/projects/${projectId}/offline`;
}
/** Scoped collection discovery for Group 2 handover (devices, packages, grants). */
export async function listOfflineCollection<T=unknown>(
  identity:QueueIdentity,
  projectId:string,
  kind:OfflineDiscoveryKind,
  options?:{limit?:number;cursor?:string|null},
):Promise<OfflineCollectionPage<T>> {
  crewReadGuard(identity);
  if(!discoveryKinds.includes(kind))throw Error('offline_resource_source_required');
  const params:Record<string,string|number>={};
  if(options?.limit!==undefined)params.limit=Math.min(100,Math.max(1,Math.trunc(options.limit)));
  if(options?.cursor)params.cursor=options.cursor;
  const r=await apiClient.get<OfflineCollectionPage<T>>(`${offlineProjectPath(projectId)}/${kind}`,{params});
  crewReadGuard(identity);
  if(!r.data||!Array.isArray(r.data.items))throw Error('offline_discovery_response_invalid');
  return r.data;
}
/** API-114/115/117/120/123/124/128. No public URLs and no privileged discovery fallback. */
export async function readOfflineResource<T=unknown>(identity:QueueIdentity,projectId:string,kind:OfflineReadKind,id:string):Promise<T> {
  crewReadGuard(identity);if(!reads.includes(kind)||!isCrewResourceId(id))throw Error('offline_resource_source_required');
  const r=await apiClient.get<T>(`${offlineProjectPath(projectId)}/${kind}/${id}`);crewReadGuard(identity);return r.data;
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
/** Production write gate. Logic tests cannot be substituted for Android custody/interop evidence. */
export function requireOfflineNativeAcceptance(identity?:QueueIdentity):void {
  if(!NATIVE_ACCEPTANCE_VERIFIED&&!(identity&&offlineQaNativeFor(identity.environment)))throw Error('BLOCKED_NATIVE');
}

/** Exact durable bytes only, no body reconstruction or automatic adoption after login. */
export async function dispatchOfflineIntent(record:OfflineJournalRecord,authority:QueueIdentity=record.identity,checkBeforeSend?:()=>Promise<void>):Promise<OfflineJournalRecord> {
  if(authority!==record.identity&&!sameOfflinePartition(record.identity,authority))throw Error('offline_session_changed');
  requireOfflineNativeAcceptance(authority);crewReadGuard(authority);
  const base=offlineProjectPath(record.projectId);
  if(!(record.path==='/offline/uploads'&&record.proof.kind==='admission-upload')&&
    !['/devices','/snapshots','/sync','/starts/reconcile'].some(s=>record.path===base+s)&&
    !new RegExp('^'+base+'/devices/[a-fA-F0-9-]{36}/revoke$').test(record.path))throw Error('offline_write_not_admitted');
  const journal=await openOfflineJournal(authority);
  if(checkBeforeSend)await checkBeforeSend();
  crewReadGuard(authority);
  // CAS before transport makes concurrent taps fail closed; IN_FLIGHT after crash requires explicit reconciliation.
  const pending=await journal.transition(record,'IN_FLIGHT');
  try {
    crewReadGuard(authority);
    const r=await apiClient.post(record.path,record.body,{headers:{'Content-Type':'application/json','Idempotency-Key':record.key},transformRequest:[data=>data]});
    crewReadGuard(authority);
    return await journal.transition(pending,'RECEIVED',r.data);
  } catch(e) {
    // Even 4xx may be after a previous uncertain attempt. Never invent rejection or discard bytes.
    try {crewReadGuard(authority);await journal.transition(pending,'UNKNOWN_OUTCOME');}catch{/* Old owner retains IN_FLIGHT for read-only reconciliation. */}
    throw e;
  }
}

export const HANDOVER_WORKFLOW_SUPPORTED = true;
