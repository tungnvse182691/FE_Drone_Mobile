import { Directory, File, Paths } from 'expo-file-system';
import type { QueueIdentity } from '../offline/upload-queue';
import type { MediaVaultReference } from '../offline/mediaVaultAccess';
import { uuidv4 } from '../utils/uuid';
import { completeCrewUpload, getCrewUploadSession, isCrewResourceId, isRepairItemVersion,
  putCrewUploadPartBytes, requestCrewUploadPartUrls, type CrewCompletedPartDto } from './crewApi';
import { readFieldPointCaptures } from './crewFieldPointPhotos';
import type { FieldPointScope } from './crewFieldRepairPoints';
import { readCrewPhotoBytes } from './crewMediaVault';
import { validateAdmissionSource } from './crewOfflineAdmission';
import { openOfflineJournal, type OfflineJournalRecord } from './crewOfflineJournal';
import type { PointCapture, PointIntent } from './crewOfflinePoints';
import { dispatchOfflineIntent, readOfflineResource, type OfflineItemReceipt } from './crewOfflineWorkflow';
import { crewReadGuard } from './crewSafetyWorkflow';
import { expiredPartUrlReceipt } from './uploadPartUrlRenewal';
import { MAX_PHOTO_BYTES, planUploadParts, sha256HexOfBytes } from './uploads';

type VaultRefs = Record<string, MediaVaultReference>;
function valid(condition: unknown): asserts condition {
  if (!condition) throw Error('offline_point_media_mismatch');
}
const nameOf = (c: PointCapture) => `${c.captureOriginId}.${c.mediaType === 'image/jpeg' ? 'jpg' : 'png'}`;
async function photoBytes(owner: QueueIdentity, c: PointCapture, vault?: MediaVaultReference, uri?: string) {
  crewReadGuard(owner);
  valid(isCrewResourceId(c.captureOriginId) && c.sizeBytes > 0 && c.sizeBytes <= MAX_PHOTO_BYTES);
  let bytes: Uint8Array;
  if (vault) {
    bytes = await readCrewPhotoBytes(owner, { vault, uri: '', size: c.sizeBytes, checksum: c.checksumSha256 }, () => {
      crewReadGuard(owner); return true;
    });
  } else {
    const file = new File(new Directory(Paths.document, 'crew-field-point-online'), nameOf(c));
    valid((uri === undefined || file.uri === uri) && file.size === c.sizeBytes);
    bytes = new Uint8Array(await file.arrayBuffer());
  }
  crewReadGuard(owner);
  valid(bytes.length === c.sizeBytes && await sha256HexOfBytes(bytes) === c.checksumSha256);
  crewReadGuard(owner); return bytes;
}

/** Bind custody to the signed declarations. Never persist URLs or camera paths in the journal. */
export async function checkPointMedia(owner: QueueIdentity, scope: FieldPointScope, intents: PointIntent[]) {
  const refs: VaultRefs = {}, unique = new Map(intents.flatMap(i => i.captures.map(c => [c.captureOriginId, c] as const)));
  if (!unique.size) return refs;
  const photos = await readFieldPointCaptures(owner, scope, intents[0].pointId); crewReadGuard(owner);
  for (const [id, c] of unique) {
    const local = photos.filter(p => p.id === id);
    const p = local[0];
    valid(local.length === 1 && !p.upload && !p.verified && p.purpose === c.purpose && p.size === c.sizeBytes &&
      p.checksum === c.checksumSha256 && p.mediaType === c.mediaType && p.capturedAt === c.capturedAt &&
      JSON.stringify(c.facts ?? null) === JSON.stringify(p.coordinates ?? null));
    await photoBytes(owner, c, p.vault, p.uri); crewReadGuard(owner);
    if (p.vault) refs[id] = p.vault;
  }
  return refs;
}

export async function resumePointMedia(owner: QueueIdentity, batch: OfflineJournalRecord, pending: OfflineItemReceipt,
  check: () => Promise<void>, recoverInterrupted: boolean): Promise<boolean> {
  const guard = () => crewReadGuard(owner);
  guard();
  const journal = await openOfflineJournal(owner); guard();
  const { projectId } = batch, { originId } = pending;
  const read = async () => {
    const item = await readOfflineResource<OfflineItemReceipt>(owner, projectId, 'origins', originId); guard();
    valid(item.originId === originId && item.kind === pending.kind && !item.durableAcknowledgment &&
      item.state === 'PENDING_DEPENDENCY' && ['evidence_upload_required','evidence_verification_pending'].includes(item.code ?? ''));
    const result = validateAdmissionSource(batch, item);
    valid(result.admission.status !== 'UPLOAD_FAILED' && (!pending.admission || pending.admission.id === result.admission.id));
    return result;
  };
  const { admission, evidence } = await read(); guard();
  valid(evidence.length > 0);
  for (const c of evidence as unknown as PointCapture[]) {
    const captureOriginId = c.captureOriginId;
    const mapping = async () => {
      const fresh = await read(); guard();
      const remote = fresh.admission.captures.find(x => x.captureOriginId === captureOriginId);
      valid(fresh.admission.id === admission.id && remote && remote.uploadStatus !== 'FAILED');
      return remote;
    };
    const child = async (kind: string, path: string, payload: object, extra: Record<string, unknown> = {}) => {
      const body = JSON.stringify(payload), proof = { kind, batchIntentId: batch.id, originId, admissionId: admission.id, captureOriginId, ...extra };
      const found = (await journal.list()).filter(r => r.proof.batchIntentId === batch.id && r.proof.kind === kind &&
        r.proof.originId === originId && r.proof.captureOriginId === captureOriginId && r.proof.partNumber === extra.partNumber &&
        r.phase !== 'REJECTED'); guard();
      valid(found.length <= 1);
      if (!found.length) return journal.prepare({ identity: owner, projectId, id: uuidv4(), key: uuidv4(), path, body, proof });
      const old = found[0];
      if (kind === 'point-upload-complete') Object.assign(proof, { version: old.proof.version });
      valid(old.projectId === projectId && old.path === path && old.body === body && JSON.stringify(old.proof) === JSON.stringify(proof));
      if (old.phase !== 'IN_FLIGHT') return old;
      if (!recoverInterrupted) throw Error('offline_point_sync_busy');
      return journal.transition(old, 'UNKNOWN_OUTCOME');
    };
    let remote = await mapping(); guard();
    const children = (await journal.list()).filter(r => r.proof.batchIntentId === batch.id &&
      r.proof.originId === originId && r.proof.captureOriginId === captureOriginId); guard();
    const createdHere = children.some(r => r.proof.kind === 'admission-upload');
    if (!remote.uploadId || createdHere) {
      const row = await child('admission-upload', '/offline/uploads', { admissionId: admission.id, captureOriginId,
        upload: { purpose: c.purpose, projectId, targetId: batch.proof.taskId, fileName: nameOf(c), mediaType: c.mediaType,
          sizeBytes: c.sizeBytes, checksumSha256: c.checksumSha256 } }); guard();
      let created = row;
      if (remote.uploadId && row.phase === 'UNKNOWN_OUTCOME') {
        const actual = await getCrewUploadSession(remote.uploadId); guard();
        valid(actual.id === remote.uploadId && actual.fileId === remote.fileId);
        created = await journal.transition(row, 'RECEIVED', actual); guard();
      } else if (row.phase !== 'RECEIVED') {
        valid(!remote.uploadId);
        created = await dispatchOfflineIntent(row, owner, check); guard();
      }
      const receipt = created.receipt as { id: string; fileId: string };
      remote = await mapping(); guard();
      valid(receipt.id === remote.uploadId && receipt.fileId === remote.fileId);
    }
    const { uploadId, fileId } = remote;
    valid(uploadId && fileId);
    const session = async () => {
      const s = await getCrewUploadSession(uploadId); guard();
      valid(s.id === uploadId && s.fileId === fileId && isRepairItemVersion(s.version));
      return s;
    };
    let current = await session(); guard();
    const completion = children.find(r => r.proof.kind === 'point-upload-complete');
    if (completion && ['VERIFYING', 'VERIFIED'].includes(current.status)) {
      valid(completion.proof.uploadId === uploadId && completion.proof.fileId === fileId &&
        completion.proof.admissionId === admission.id && JSON.parse(completion.body).checksumSha256 === c.checksumSha256);
      let recovered = completion;
      if (completion.phase === 'IN_FLIGHT') {
        if (!recoverInterrupted) throw Error('offline_point_sync_busy');
        recovered = await journal.transition(completion, 'UNKNOWN_OUTCOME'); guard();
      }
      if (recovered.phase === 'UNKNOWN_OUTCOME') {
        await journal.transition(recovered, 'RECEIVED', { id: uploadId, fileId, status: current.status }); guard();
      }
    }
    if (['PENDING', 'UPLOADING'].includes(current.status)) {
      valid(Date.parse(current.expiresAt) > Date.now() && Number.isSafeInteger(current.partSizeBytes) && current.partSizeBytes > 0 &&
        Math.ceil(c.sizeBytes / current.partSizeBytes) <= 10000);
      const bytes = await photoBytes(owner, c, (batch.proof.vaultRefs as VaultRefs)[captureOriginId]); guard();
      const parts: CrewCompletedPartDto[] = [];
      for (const { partNumber, start, end } of planUploadParts(bytes.length, current.partSizeBytes)) {
        for (let renewal = 0; ; renewal++) {
          const row = await child('point-upload-part', `/uploads/${uploadId}/part-urls`, { partNumbers: [partNumber] },
            { uploadId, fileId, partNumber, start, end }); guard();
          if (row.phase === 'RECEIVED') {
            const saved = row.receipt as CrewCompletedPartDto;
            valid(saved.partNumber === partNumber && saved.etag.trim()); parts.push({ partNumber, etag: saved.etag }); break;
          }
          await check(); guard();
          const active = await journal.transition(row, 'IN_FLIGHT'); guard();
          let issuing = true;
          try {
            const urls = await requestCrewUploadPartUrls(uploadId, [partNumber], row.key); guard(); issuing = false;
            await check(); guard();
            const { etag } = await putCrewUploadPartBytes(urls.parts[0].url, bytes.subarray(start, end), c.mediaType); guard();
            valid(etag.trim());
            await journal.transition(active, 'RECEIVED', { partNumber, etag }); guard();
            parts.push({ partNumber, etag }); break;
          } catch (error) {
            guard();
            const expired = issuing && expiredPartUrlReceipt(error, uploadId, { key: row.key, partNumbers: [partNumber] });
            if (expired) {
              await journal.transition(active, 'REJECTED', expired); guard();
              if (!renewal) continue;
            } else await journal.transition(active, 'UNKNOWN_OUTCOME');
            throw error;
          }
        }
      }
      current = await session(); guard();
      valid(['PENDING', 'UPLOADING'].includes(current.status));
      const row = await child('point-upload-complete', `/uploads/${uploadId}/complete`, { parts, checksumSha256: c.checksumSha256 },
        { uploadId, fileId, version: current.version }); guard();
      const version = row.proof.version;
      valid(typeof version === 'string' && isRepairItemVersion(version));
      if (row.phase !== 'RECEIVED') {
        await check(); guard();
        const active = await journal.transition(row, 'IN_FLIGHT'); guard();
        try {
          const done = await completeCrewUpload(uploadId, parts, c.checksumSha256, version, row.key); guard();
          valid(done.id === uploadId && done.fileId === fileId);
          await journal.transition(active, 'RECEIVED', { id: uploadId, fileId, status: done.status }); guard();
        } catch (error) { guard(); await journal.transition(active, 'UNKNOWN_OUTCOME'); throw error; }
      }
      current = await session(); guard();
    }
    if (current.status === 'VERIFYING') return false;
    valid(current.status === 'VERIFIED');
    const confirmed = await mapping(); guard();
    valid(confirmed.uploadId === uploadId && confirmed.fileId === fileId);
    if (confirmed.uploadStatus !== 'VERIFIED') return false;
    valid(confirmed.sizeBytes === c.sizeBytes);
  }
  return true;
}
