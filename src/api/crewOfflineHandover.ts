import { crewReadGuard } from './crewSafetyWorkflow';
import { offlineBase64, offlineP1363, offlineSigningPublicKey } from './crewOfflineCrypto';
import { offlineGuid, offlineWebString, type OfflineRecord } from './crewOfflineProtocol';
import { crewOfflineNative, deviceBinding, inspectOfflineDevice, readLocalOfflineSources } from './crewOfflineDevice';
import { sameOfflinePartition, type OfflineJournalRecord } from './crewOfflineJournal';
import { readOfflineResource, validateDevice, type OfflineGrantDetail, type OfflinePackageDetail } from './crewOfflineWorkflow';
import { generateChecksum, sha256HexBytesSync } from '../offline/checksum';
import { utf8ToBytes } from '../utils/base64';
import type { QueueIdentity } from '../offline/upload-queue';

const HASH64 = /^[a-f0-9]{64}$/;
const MAX_CAPTURE_BYTES = 20 * 1024 * 1024;
const MAX_CHUNK_BYTES = 16 * 1024 * 1024;
const MAX_CAPTURE_CHUNKS = 32;
const ARTIFACT_CHUNK_BYTES = 1024 * 1024;

type HandoverEnvelope = {
  header: { version: number; payloadSchema: string; packageId: string; projectId: string; originalActorId: string;
    sourceDeviceId: string; originIds: string[]; payloadSha256: string };
  payloadNonce: string; ciphertext: string; payloadTag: string; senderSigningPublicKey: string; signature: string;
  recipients: { actorId: string; deviceId: string; recipientKeyFingerprint: string; ephemeralPublicKey: string;
    nonce: string; wrappedKey: string; tag: string }[];
};

type CaptureArtifact = {
  id: string; projectId: string; parentPackageId: string; captureOriginId: string; taskId: string; originalActorId: string;
  sourceDeviceRegistrationId: string; chunkIndex: number; chunkOffset: number; chunkLength: number; plaintextChecksum: string;
  envelopeFingerprint: string; manifestHash: string; signedManifestJson: string; manifestSignature: string; cipherEnvelopeJson: string;
};

interface OfflineCaptureChunk {
  artifactId: string;
  index: number;
  offset: number;
  length: number;
  plaintextChecksum: string;
  envelopeFingerprint: string;
}

interface OfflineCaptureManifest {
  version: 1;
  parentPackageId: string;
  parentManifestHash: string;
  projectId: string;
  originalActorId: string;
  sourceDeviceRegistrationId: string;
  captureOriginId: string;
  taskId: string;
  purpose: 'BEFORE' | 'AFTER' | 'MEASUREMENT';
  mediaType: 'image/jpeg' | 'image/png';
  fileSize: number;
  fileChecksum: string;
  chunks: OfflineCaptureChunk[];
}

function assertHash64(v: unknown, code: string): string {
  if (typeof v !== 'string' || !HASH64.test(v)) throw Error(code);
  return v;
}

function requireGuid(v: unknown, code: string): string {
  try {
    return offlineGuid(v);
  } catch {
    throw Error(code);
  }
}

function recipientKeyFingerprint(encryptionPublicKey: string): string {
  const spki = offlineSigningPublicKey(encryptionPublicKey);
  return sha256HexBytesSync(spki);
}

function canonicalCaptureManifest(manifest: OfflineCaptureManifest): string {
  if (
    !manifest ||
    manifest.version !== 1 ||
    !['BEFORE', 'AFTER', 'MEASUREMENT'].includes(manifest.purpose) ||
    !['image/jpeg', 'image/png'].includes(manifest.mediaType) ||
    !Number.isSafeInteger(manifest.fileSize) ||
    manifest.fileSize < 1 ||
    manifest.fileSize > MAX_CAPTURE_BYTES ||
    !Array.isArray(manifest.chunks) ||
    manifest.chunks.length < 1 ||
    manifest.chunks.length > MAX_CAPTURE_CHUNKS
  ) {
    throw Error('handover_artifact_manifest_invalid');
  }
  const parentPackageId = requireGuid(manifest.parentPackageId, 'handover_artifact_manifest_invalid');
  const projectId = requireGuid(manifest.projectId, 'handover_artifact_manifest_invalid');
  const originalActorId = requireGuid(manifest.originalActorId, 'handover_artifact_manifest_invalid');
  const sourceRegId = requireGuid(manifest.sourceDeviceRegistrationId, 'handover_artifact_manifest_invalid');
  const captureOriginId = requireGuid(manifest.captureOriginId, 'handover_artifact_manifest_invalid');
  const taskId = requireGuid(manifest.taskId, 'handover_artifact_manifest_invalid');
  const parentManifestHash = assertHash64(manifest.parentManifestHash, 'handover_artifact_manifest_invalid');
  const fileChecksum = assertHash64(manifest.fileChecksum, 'handover_artifact_manifest_invalid');

  const seenArtifacts = new Set<string>();
  let offset = 0;
  const serializedChunks: string[] = [];
  for (let i = 0; i < manifest.chunks.length; i++) {
    const c = manifest.chunks[i];
    if (!c) throw Error('handover_artifact_manifest_invalid');
    const artifactId = requireGuid(c.artifactId, 'handover_artifact_manifest_invalid');
    const plaintextChecksum = assertHash64(c.plaintextChecksum, 'handover_artifact_manifest_invalid');
    const envelopeFingerprint = assertHash64(c.envelopeFingerprint, 'handover_artifact_manifest_invalid');
    if (
      seenArtifacts.has(artifactId) ||
      c.index !== i ||
      c.offset !== offset ||
      !Number.isSafeInteger(c.length) ||
      c.length < 1 ||
      c.length > MAX_CHUNK_BYTES
    ) {
      throw Error('handover_artifact_manifest_invalid');
    }
    seenArtifacts.add(artifactId);
    offset += c.length;
    if (offset > manifest.fileSize) throw Error('handover_artifact_manifest_invalid');
    serializedChunks.push(
      `{"artifactId":${offlineWebString(artifactId)},"index":${c.index},"offset":${c.offset},"length":${c.length},"plaintextChecksum":${offlineWebString(plaintextChecksum)},"envelopeFingerprint":${offlineWebString(envelopeFingerprint)}}`,
    );
  }
  if (offset !== manifest.fileSize) throw Error('handover_artifact_manifest_invalid');
  return (
    '{"purpose":"roadguard.h5.capture-manifest.v1","manifest":{' +
    `"version":1,"parentPackageId":${offlineWebString(parentPackageId)},"parentManifestHash":${offlineWebString(parentManifestHash)},` +
    `"projectId":${offlineWebString(projectId)},"originalActorId":${offlineWebString(originalActorId)},"sourceDeviceRegistrationId":${offlineWebString(sourceRegId)},` +
    `"captureOriginId":${offlineWebString(captureOriginId)},"taskId":${offlineWebString(taskId)},"purpose":${offlineWebString(manifest.purpose)},` +
    `"mediaType":${offlineWebString(manifest.mediaType)},"fileSize":${manifest.fileSize},"fileChecksum":${offlineWebString(fileChecksum)},` +
    `"chunks":[${serializedChunks.join(',')}]}}`
  );
}

// API-114 has ID lookup only. The signed manifest returned by chunk zero supplies the remaining IDs.
async function handoverArtifactId(packageId:string,captureId:string,index:number):Promise<string> {
  const digest=await generateChecksum(JSON.stringify(['roadguard.h5.capture-artifact.id.v1',packageId,captureId,index]));
  return `${digest.slice(0,8)}-${digest.slice(8,12)}-8${digest.slice(13,16)}-${((parseInt(digest[16],16)&3)|8).toString(16)}${digest.slice(17,20)}-${digest.slice(20,32)}`;
}

// OfflineCryptoFormat.CanonicalUnsignedPackage property order. Valid fields are ASCII IDs and base64.
function unsignedEnvelope(e:HandoverEnvelope):string {
  const {version,payloadSchema,packageId,projectId,originalActorId,sourceDeviceId,originIds,payloadSha256}=e.header;
  return JSON.stringify({header:{version,payloadSchema,packageId,projectId,originalActorId,sourceDeviceId,originIds,payloadSha256},
    payloadNonce:e.payloadNonce,ciphertext:e.ciphertext,payloadTag:e.payloadTag,
    recipients:e.recipients.map(({actorId,deviceId,recipientKeyFingerprint,ephemeralPublicKey,nonce,wrappedKey,tag})=>
      ({actorId,deviceId,recipientKeyFingerprint,ephemeralPublicKey,nonce,wrappedKey,tag})),senderSigningPublicKey:e.senderSigningPublicKey});
}

function authenticatedPackageEnvelope(pkg:OfflinePackageDetail):HandoverEnvelope {
  // API-115 returns the envelope accepted by RegisterPackageAsync under the registered source key.
  const envelope=JSON.parse(pkg.cipherPackageJson) as HandoverEnvelope;
  if(envelope?.header?.packageId!==pkg.id||envelope.header.projectId!==pkg.projectId||
    envelope.header.originalActorId!==pkg.originalActorId||envelope.header.payloadSha256!==pkg.payloadHash)throw Error('handover_package_mismatch');
  offlineSigningPublicKey(envelope.senderSigningPublicKey);
  return envelope;
}

async function readActiveHandoverGrant(identity:QueueIdentity,projectId:string,packageId:string,grantId:string,registrationId:string) {
  const grant=await readOfflineResource<OfflineGrantDetail>(identity,projectId,'grants',grantId);crewReadGuard(identity);
  if(!grant||grant.id!==grantId||grant.projectId!==projectId||grant.packageId!==packageId||
    grant.recipientActorId!==identity.actor||grant.recipientDeviceRegistrationId!==registrationId||grant.role!=='RepairCrew')throw Error('handover_grant_mismatch');
  if(grant.revokedAt)throw Error('handover_grant_revoked');
  if(!Number.isFinite(Date.parse(grant.expiresAt))||Date.now()>=Date.parse(grant.expiresAt))throw Error('handover_grant_expired');
  return grant;
}

function offlineBase64BytesUnbounded(b64: string, maxBytes=16*1024*1024): Uint8Array {
  if (!b64 || b64.length>4*Math.ceil(maxBytes/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)||b64.length%4!==0) {
    throw Error('offline_base64_invalid');
  }
  if (b64.length <= 172) return offlineBase64(b64);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = b64.replace(/=+$/, '');
  const padLen = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const out = new Uint8Array(Math.floor((b64.length * 3) / 4) - padLen);
  if(out.length>maxBytes)throw Error('offline_base64_bound');
  let idx = 0;
  let bits = 0;
  let val = 0;
  for (let i = 0; i < clean.length; i++) {
    val = (val << 6) | alphabet.indexOf(clean[i]);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[idx++] = (val >> bits) & 0xff;
    }
  }
  if(bits&&(val&((1<<bits)-1)))throw Error('offline_base64_noncanonical');
  return out;
}

/** Decode evidence for an existing server-received import under its original grant and device binding. */
export async function readHandoverCapture(record:OfflineJournalRecord,identity:QueueIdentity,taskId:string,evidence:OfflineRecord) {
  if(record.proof.kind!=='handover-import'||record.phase!=='RECEIVED'||!sameOfflinePartition(record.identity,identity))throw Error('handover_import_source_required');
  const projectId=record.projectId,packageId=String(record.proof.packageId),registrationId=String(record.proof.registrationId);
  const grant=await readActiveHandoverGrant(identity,projectId,packageId,String(record.proof.grantId),registrationId);
  const pkg=await readOfflineResource<OfflinePackageDetail>(identity,projectId,'packages',packageId);crewReadGuard(identity);
  if(pkg.id!==packageId||pkg.projectId!==projectId||pkg.sourceBatchId!==record.proof.sourceBatchId||pkg.payloadHash!==record.proof.payloadHash||
    pkg.originalActorId!==record.proof.sourceActorId||pkg.originalActorId!==grant.sourceActorId||
    pkg.sourceDeviceRegistrationId!==record.proof.sourceDeviceRegistrationId||pkg.sourceDeviceRegistrationId!==grant.sourceDeviceRegistrationId||
    pkg.manifestHash!==record.proof.manifestHash||pkg.manifestHash!==grant.manifestHash)throw Error('handover_package_mismatch');
  const parent=authenticatedPackageEnvelope(pkg);
  const native=crewOfflineNative(identity),probe=await inspectOfflineDevice(identity);crewReadGuard(identity);
  if(!native||!probe.deviceId||!probe.capability.signingUsable||!probe.capability.agreementUsable)throw Error('BLOCKED_NATIVE');
  const local=await readLocalOfflineSources(identity,projectId,registrationId,probe.deviceId);crewReadGuard(identity);
  validateDevice(local.device,identity,registrationId,probe.deviceId);
  const binding=deviceBinding(identity,probe.deviceId),keys=await native.publicKeys(binding);crewReadGuard(identity);
  const fingerprint=recipientKeyFingerprint(local.device.encryptionPublicKey);
  if(keys.signingPublicKey!==local.device.signingPublicKey||keys.encryptionPublicKey!==local.device.encryptionPublicKey||
    !parent.recipients.some(w=>w.actorId===identity.actor&&w.deviceId===probe.deviceId&&w.recipientKeyFingerprint===fingerprint))throw Error('offline_device_key_mismatch');
  const captureId=requireGuid(evidence.captureOriginId,'handover_artifact_manifest_invalid');
  const firstId=await handoverArtifactId(packageId,captureId,0);
  const readArtifact=async(id:string)=>{
    try{return await readOfflineResource<CaptureArtifact>(identity,projectId,'artifacts',id);}
    catch(error){
      crewReadGuard(identity);
      if((error as {response?:{status?:number}})?.response?.status===404)throw Error('handover_artifact_waiting');
      throw error;
    }
  };
  const first=await readArtifact(firstId);crewReadGuard(identity);
  const {manifest}=JSON.parse(first.signedManifestJson) as {manifest:OfflineCaptureManifest};
  const canonical=canonicalCaptureManifest(manifest);
  if(canonical!==first.signedManifestJson||manifest.parentPackageId!==packageId||manifest.parentManifestHash!==pkg.manifestHash||
    manifest.projectId!==projectId||manifest.originalActorId!==pkg.originalActorId||manifest.sourceDeviceRegistrationId!==pkg.sourceDeviceRegistrationId||
    manifest.captureOriginId!==captureId||manifest.taskId!==taskId||manifest.purpose!==evidence.purpose||manifest.mediaType!==evidence.mediaType||
    manifest.fileChecksum!==evidence.checksumSha256||(evidence.sizeBytes!=null&&manifest.fileSize!==evidence.sizeBytes)||
    manifest.chunks[0].artifactId!==firstId||manifest.chunks.some(c=>c.length>ARTIFACT_CHUNK_BYTES))throw Error('handover_artifact_manifest_invalid');
  const manifestHash=await generateChecksum(canonical);crewReadGuard(identity);
  offlineP1363(first.manifestSignature);
  if(!await native.verifyManifest(parent.senderSigningPublicKey,canonical,first.manifestSignature))throw Error('handover_source_signature_invalid');
  crewReadGuard(identity);
  const {sha256HexOfBytes}=await import('./uploads');
  const bytes=new Uint8Array(manifest.fileSize);
  try{
    for(const chunk of manifest.chunks){
      const artifact=chunk.index===0?first:await readArtifact(chunk.artifactId);crewReadGuard(identity);
      if(artifact.id!==chunk.artifactId||artifact.projectId!==projectId||artifact.parentPackageId!==packageId||artifact.captureOriginId!==captureId||
        artifact.taskId!==taskId||artifact.originalActorId!==pkg.originalActorId||artifact.sourceDeviceRegistrationId!==pkg.sourceDeviceRegistrationId||
        artifact.chunkIndex!==chunk.index||artifact.chunkOffset!==chunk.offset||artifact.chunkLength!==chunk.length||
        artifact.plaintextChecksum!==chunk.plaintextChecksum||artifact.envelopeFingerprint!==chunk.envelopeFingerprint||
        artifact.manifestHash!==manifestHash||artifact.signedManifestJson!==canonical||artifact.manifestSignature!==first.manifestSignature||
        artifact.cipherEnvelopeJson.length>4*Math.ceil(ARTIFACT_CHUNK_BYTES/3)+32768)throw Error('handover_artifact_readback_mismatch');
      const envelope=JSON.parse(artifact.cipherEnvelopeJson) as HandoverEnvelope,header=envelope.header;
      if(header.packageId!==chunk.artifactId||header.projectId!==projectId||header.originalActorId!==pkg.originalActorId||
        header.sourceDeviceId!==parent.header.sourceDeviceId||header.originIds.length!==1||header.originIds[0]!==captureId||
        header.payloadSha256!==chunk.plaintextChecksum||envelope.senderSigningPublicKey!==parent.senderSigningPublicKey||
        await sha256HexOfBytes(utf8ToBytes(unsignedEnvelope(envelope)))!==chunk.envelopeFingerprint)throw Error('handover_artifact_readback_mismatch');
      crewReadGuard(identity);
      const plaintext=offlineBase64BytesUnbounded(await native.openPackage(binding,artifact.cipherEnvelopeJson,parent.senderSigningPublicKey),chunk.length);
      try{
        crewReadGuard(identity);
        if(plaintext.length!==chunk.length||await sha256HexOfBytes(plaintext)!==chunk.plaintextChecksum)throw Error('handover_artifact_checksum_mismatch');
        crewReadGuard(identity);bytes.set(plaintext,chunk.offset);
      }finally{plaintext.fill(0);}
    }
    if(await sha256HexOfBytes(bytes)!==manifest.fileChecksum)throw Error('handover_artifact_checksum_mismatch');
    crewReadGuard(identity);
    return {bytes,manifest};
  }catch(error){bytes.fill(0);throw error;}
}
