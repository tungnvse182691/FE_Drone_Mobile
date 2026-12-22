import { Directory, File, Paths } from 'expo-file-system';
import type { CaptureMetadata } from '../components/ViewFinder';
import type { QueueIdentity } from '../offline/upload-queue';
import { sameQueueIdentity } from '../offline/upload-queue';
import type { MediaVaultReference } from '../offline/mediaVaultAccess';
import { uuidv4 } from '../utils/uuid';
import { apiClient } from './client';
import {
  getCrewUploadSession, isCrewResourceId, isRepairItemVersion, putCrewUploadPartBytes,
  requestCrewUploadPartUrls, type CrewUploadSessionDto, type CrewFileMetadataDto,
} from './crewApi';
import {
  checkFieldPointSession, fieldPointDraftId, readPointDraft, writePointDraft, readFieldPoint,
  type FieldPoint, type FieldPointScope, type FieldPointPhoto, type FieldPointPhotoPurpose,
} from './crewFieldRepairPointActions';
import { computePollBackoffMs, MAX_PHOTO_BYTES, planUploadParts, sha256HexOfBytes } from './uploads';
import { expiredPartUrlReceipt } from './uploadPartUrlRenewal';
import { readCrewPhotoBytes, sealCrewPhoto } from './crewMediaVault';

const photoKind = 'crew_field_point_online_photos';
const uploading = new Set<string>();
const processing = new Set<string>();
const captureListeners = new Set<() => void>();
export function subscribeFieldPointCaptures(listener: () => void) {
  captureListeners.add(listener);
  return () => captureListeners.delete(listener);
}
function notifyCaptureChange() { captureListeners.forEach(listener => listener()); }
const uploadPurpose = {
  BEFORE: 'FIELD_OBSERVATION_BEFORE', MEASUREMENT: 'FIELD_POINT_MEASUREMENT', AFTER: 'FIELD_POINT_AFTER',
};
type Part = { partNumber: number; eTag: string };
export interface PointCapture {
  id: string; uri: string; purpose: FieldPointPhotoPurpose; mediaType: string; size: number;
  checksum: string; capturedAt: string; coordinates: FieldPointPhoto['captureFacts'];
  /** Visible after the native copy. Only LOCAL_READY captures may be sent. */
  localState?: 'LOCAL_SAVING' | 'LOCAL_READY' | 'LOCAL_FAILED';
  vault?: MediaVaultReference;
  createKey: string; upload?: { id: string; fileId: string };
  parts: Part[]; issuance: Record<number, { key: string; expiresAt?: string }>;
  complete?: { key: string; version: string; parts: Part[] };
  verified?: FieldPointPhoto;
}

export function pointCaptureAllowed(point: FieldPoint, purpose: FieldPointPhotoPurpose) {
  return purpose === 'AFTER' ? point.executionTimeBasis === 'ONLINE_SERVER_OBSERVED' && !!point.finishedAt &&
    ['FINISHED', 'SUPPLEMENT_REQUIRED'].includes(point.state) : point.executionTimeBasis === 'NOT_STARTED' &&
    ['RECORDED', 'ASSESSED', 'NORMAL_REFERRED'].includes(point.state) && point.sourceState !== 'REJECT';
}

const captureId = (owner: QueueIdentity, scope: FieldPointScope, pointId: string) =>
  fieldPointDraftId(owner, scope, photoKind, pointId);

export async function readFieldPointCaptures(owner: QueueIdentity, scope: FieldPointScope, pointId: string) {
  return (await readPointDraft<{ captures: PointCapture[] }>(owner, captureId(owner, scope, pointId)))?.captures ?? [];
}

async function withCaptures<T>(owner: QueueIdentity, scope: FieldPointScope, pointId: string,
  action: (captures: PointCapture[], persist: () => Promise<void>) => Promise<T>) {
  const id = captureId(owner, scope, pointId);
  if (uploading.has(id)) throw Error('field_point_busy');
  uploading.add(id);
  try {
    const captures = await readFieldPointCaptures(owner, scope, pointId);
    return await action(captures, () => writePointDraft(owner, id, photoKind, { captures }));
  } finally {
    uploading.delete(id);
  }
}

export function captureFieldPointPhoto(owner: QueueIdentity, scope: FieldPointScope, pointId: string,
  purpose: FieldPointPhotoPurpose, uri: string, metadata: CaptureMetadata,
  excluded: ReadonlySet<string> = new Set(), retainedCount = 0) {
  return withCaptures(owner, scope, pointId, async (captures, persist) => {
    const { capturedAt, coordinates } = metadata;
    if (!uri.startsWith('file:///') || !Number.isFinite(Date.parse(capturedAt)) || Date.parse(capturedAt) > Date.now())
      throw Error('field_point_capture_invalid');
    // Copy the shutter output before a network read so a transient network failure cannot lose the photo.
    if (retainedCount + captures.filter(photo => photo.purpose === purpose && !excluded.has(photo.id)).length >= 5)
      throw Error('field_point_evidence_incomplete');
    const source = new File(uri);
    if (!source.size || source.size > MAX_PHOTO_BYTES) throw Error('field_point_capture_invalid');
    const id = uuidv4();
    // Native copy first. Hashing and vault sealing continue after the draft is
    // visible, so the shutter is not held by JS SHA work. The small fallback
    // keeps the API usable in the legacy test/native shim where File.copy is
    // unavailable.
    const extension = /\.png(?:\?|$)/i.test(uri) ? 'png' : 'jpg';
    const mediaType = extension === 'png' ? 'image/png' : 'image/jpeg';
    const directory = new Directory(Paths.document, 'crew-field-point-online');
    directory.create({ idempotent: true, intermediates: true });
    const file = new File(directory, `${id}.${extension}`);
    if (typeof (source as File & { copy?: unknown }).copy !== 'function') {
      const bytes = new Uint8Array(await source.arrayBuffer());
      const actual = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg' :
        [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value) ? 'image/png' : null;
      if (!actual) throw Error('field_point_capture_invalid');
      const checksum = await sha256HexOfBytes(bytes);
      if (captures.some(photo => photo.checksum === checksum)) throw Error('field_point_evidence_incomplete');
      file.write(bytes);
      captures.push({ id, uri: file.uri, purpose, mediaType: actual, size: bytes.length, checksum, localState: 'LOCAL_READY', capturedAt,
        coordinates: coordinates ? { latitude: coordinates.latitude, longitude: coordinates.longitude } : null,
        createKey: uuidv4(), parts: [], issuance: {} });
      await persist();
      return;
    }
    await source.copy(file);
    checkFieldPointSession(owner);
    captures.push({ id, uri: file.uri, purpose, mediaType, size: source.size, checksum: '', localState: 'LOCAL_SAVING', capturedAt,
      coordinates: coordinates ? { latitude: coordinates.latitude, longitude: coordinates.longitude } : null,
      createKey: uuidv4(), parts: [], issuance: {} });
    await persist();
    const draftId = captureId(owner, scope, pointId);
    const processingId = `${draftId}:${id}`;
    if (!processing.has(processingId)) {
      processing.add(processingId);
      void finalizeLocalCapture(owner, scope, pointId, id).finally(() => processing.delete(processingId));
    }
  });
}

async function finalizeLocalCapture(owner: QueueIdentity, scope: FieldPointScope, pointId: string, id: string) {
  const draftId = captureId(owner, scope, pointId);
  try {
    const current = await readFieldPointCaptures(owner, scope, pointId);
    const capture = current.find(value => value.id === id);
    if (!capture || capture.localState !== 'LOCAL_SAVING') return;
    const bytes = new Uint8Array(await new File(capture.uri).arrayBuffer());
    const mediaType = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg' :
      [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value) ? 'image/png' : null;
    if (!mediaType || bytes.length !== capture.size) throw Error('field_point_capture_invalid');
    const checksum = await sha256HexOfBytes(bytes);
    checkFieldPointSession(owner);
    if (current.some(photo => photo.id !== id && photo.localState !== 'LOCAL_FAILED' && photo.checksum === checksum))
      throw Error('field_point_evidence_incomplete');
    const vault = await sealCrewPhoto(owner, { uri: capture.uri, size: bytes.length, checksum }, () => sameQueueIdentity(owner));
    checkFieldPointSession(owner);
    const latest = await readFieldPointCaptures(owner, scope, pointId);
    const target = latest.find(value => value.id === id);
    if (!target || target.localState !== 'LOCAL_SAVING') return;
    Object.assign(target, { mediaType, checksum, vault, localState: 'LOCAL_READY' as const });
    await writePointDraft(owner, draftId, photoKind, { captures: latest });
    notifyCaptureChange();
  } catch (error) {
    const latest = await readFieldPointCaptures(owner, scope, pointId).catch(() => [] as PointCapture[]);
    const target = latest.find(value => value.id === id);
    if (target) {
      target.localState = 'LOCAL_FAILED';
      await writePointDraft(owner, draftId, photoKind, { captures: latest }).catch(() => undefined);
      notifyCaptureChange();
    }
    // The draft exposes LOCAL_FAILED. Never surface an unhandled background
    // promise rejection from custody processing.
    void error;
  }
}

export function uploadFieldPointPhotos(owner: QueueIdentity, scope: FieldPointScope, pointId: string,
  purposes: FieldPointPhotoPurpose[], serverPhotoIds: ReadonlySet<string> = new Set()) {
  return withCaptures(owner, scope, pointId, async (captures, persist) => {
    const selected = captures.filter(photo => purposes.includes(photo.purpose) && !serverPhotoIds.has(photo.id));
    if (selected.some(photo => photo.localState === 'LOCAL_SAVING')) throw Error('field_point_capture_pending');
    if (selected.some(photo => photo.localState === 'LOCAL_FAILED')) throw Error('field_point_capture_invalid');
    for (const capture of selected) {
      if (capture.verified) continue;
      const current = await readFieldPoint(owner, scope, pointId);
      if (!pointCaptureAllowed(current, capture.purpose)) throw Error('field_point_photo_locked');
      await uploadPhoto(owner, scope, pointId, capture, persist);
    }
    return selected.map(photo => {
      if (!photo.verified) throw Error('field_verification_pending');
      if (photo.verified.captureOriginId !== photo.id || photo.verified.fileId !== photo.upload?.fileId ||
          photo.verified.purpose !== photo.purpose || photo.verified.checksumSha256 !== photo.checksum ||
          !isRepairItemVersion(photo.verified.fileVersion)) throw Error('field_point_lineage_invalid');
      return photo.verified;
    });
  });
}

async function uploadPhoto(owner: QueueIdentity, scope: FieldPointScope, pointId: string,
  capture: PointCapture, persist: () => Promise<void>) {
  const check = () => checkFieldPointSession(owner);
  const checked = <T,>(promise: Promise<T>) => promise.finally(check);
  if (!capture.upload) {
    check();
    const response = await checked(apiClient.post<CrewUploadSessionDto>('/uploads', {
      projectId: scope.projectId, targetId: pointId, purpose: uploadPurpose[capture.purpose],
      fileName: `${capture.id}.${capture.mediaType === 'image/jpeg' ? 'jpg' : 'png'}`,
      mediaType: capture.mediaType, sizeBytes: capture.size, checksumSha256: capture.checksum,
    }, { headers: { 'Idempotency-Key': capture.createKey } }));
    const session = response.data;
    if (!isCrewResourceId(session?.id) || !isCrewResourceId(session.fileId)) throw Error('field_point_lineage_invalid');
    capture.upload = { id: session.id, fileId: session.fileId };
    await persist();
  }
  const upload = capture.upload;
  const readSession = async () => {
    check();
    const session = await checked(getCrewUploadSession(upload.id));
    if (session.id !== upload.id || session.fileId !== upload.fileId || !isRepairItemVersion(session.version))
      throw Error('field_point_lineage_invalid');
    return session;
  };
  let session = await readSession();
  if (session.status === 'PENDING' || session.status === 'UPLOADING') {
    if (Date.parse(session.expiresAt) <= Date.now()) throw Error('field_upload_failed');
    if (!capture.complete) {
      if (!Number.isSafeInteger(session.partSizeBytes) || session.partSizeBytes < 1) throw Error('field_point_lineage_invalid');
      const bytes = capture.vault
        ? await checked(readCrewPhotoBytes(owner, capture, () => sameQueueIdentity(owner)))
        : new Uint8Array(await checked(new File(capture.uri).arrayBuffer()));
      if (bytes.length !== capture.size || await checked(sha256HexOfBytes(bytes)) !== capture.checksum)
        throw Error('field_point_capture_invalid');
      for (const part of planUploadParts(bytes.length, session.partSizeBytes)) {
        const number = part.partNumber;
        if (capture.parts.some(saved => saved.partNumber === number)) continue;
        if (!capture.issuance[number]) {
          capture.issuance[number] = { key: uuidv4() };
          await persist();
        }
        const issue = () => checked(requestCrewUploadPartUrls(upload.id, [number], capture.issuance[number].key));
        let urls;
        try {
          urls = await issue();
        } catch (error) {
          check();
          if (!expiredPartUrlReceipt(error, upload.id, { ...capture.issuance[number], partNumbers: [number] })) throw error;
          capture.issuance[number] = { key: uuidv4() };
          await persist();
          urls = await issue();
        }
        const signed = urls.parts[0];
        if (!signed?.url || signed.partNumber !== number || !(Date.parse(signed.expiresAt) > Date.now()))
          throw Error('field_point_part_url_missing');
        capture.issuance[number].expiresAt = signed.expiresAt;
        await persist();
        const { etag } = await checked(putCrewUploadPartBytes(signed.url, bytes.subarray(part.start, part.end), capture.mediaType));
        if (!etag.trim()) throw Error('field_point_part_receipt_missing');
        capture.parts.push({ partNumber: number, eTag: etag });
        await persist();
      }
      session = await readSession();
      capture.complete = { key: uuidv4(), version: session.version, parts: [...capture.parts] };
      await persist();
    }
    if (session.status === 'PENDING' || session.status === 'UPLOADING') {
      const command = capture.complete;
      await checked(apiClient.post(`/uploads/${upload.id}/complete`, {
        parts: command.parts, checksumSha256: capture.checksum,
      }, { headers: { 'If-Match': `"${command.version}"`, 'Idempotency-Key': command.key } }));
      session = await readSession();
    }
  }
  for (let attempt = 0; session.status === 'VERIFYING' && attempt < 4; attempt++) {
    await new Promise(resolve => setTimeout(resolve, computePollBackoffMs(attempt)));
    session = await readSession();
  }
  if (session.status === 'FAILED') throw Error('field_upload_failed');
  if (session.status !== 'VERIFIED') throw Error('field_verification_pending');
  const file = await checked(apiClient.get<CrewFileMetadataDto>(`/files/${upload.fileId}`));
  const metadata = file.data;
  if (metadata?.id !== upload.fileId || metadata.status !== 'VERIFIED' || metadata.checksumSha256 !== capture.checksum ||
      metadata.mediaType !== capture.mediaType || metadata.sizeBytes !== capture.size || !isRepairItemVersion(metadata.version) ||
      file.headers.etag !== `"${metadata.version}"`) throw Error('field_point_lineage_invalid');
  capture.verified = {
    fileId: metadata.id, captureOriginId: capture.id, checksumSha256: capture.checksum, purpose: capture.purpose,
    fileVersion: metadata.version, capturedAt: capture.capturedAt, captureFacts: capture.coordinates,
  };
  await persist();
}
