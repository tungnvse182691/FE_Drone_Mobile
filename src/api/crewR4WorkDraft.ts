import { File } from 'expo-file-system';
import type { CameraCapturedPicture } from 'expo-camera';
import type { CaptureMetadata } from '../components/ViewFinder';
import { generateChecksum } from '../offline/checksum';
import { prepareSignedCrewCaptureBatch, sendSignedCrewCaptureBatch } from '../offline/crewCaptureV3Sync';
import type { MediaVaultReference } from '../offline/mediaVaultAccess';
import type { QueueIdentity } from '../offline/upload-queue';
import type { DefectTypeCode } from '../constants/defect-types';
import { uuidv4 } from '../utils/uuid';
import { bytesToBase64ForMedia } from '../utils/base64';
import type { CrewR4UploadMeasure } from './crewR4EvidenceUpload';
import { crewOfflineNative, deviceBinding, inspectOfflineDevice, readCrewR4OfflineSource } from './crewOfflineDevice';
import { openOfflineJournal, type OfflineJournalRecord } from './crewOfflineJournal';
import { canonicalOfflineAttached, canonicalOfflineManifest, crewCaptureCoreHash, describeOfflineOperation, type OfflineRecord } from './crewOfflineProtocol';
import { offlineP1363 } from './crewOfflineCrypto';
import { requireOfflineNativeAcceptance } from './crewOfflineWorkflow';
import { readCrewPhotoBytes, sealCrewPhoto } from './crewMediaVault';
import { canonicalCrewR4BeforeLock, canCrewR4SubmitIncidentVerification, crewR4CurrentConditionError } from './crewR4Incidents';
import { crewReadGuard } from './crewSafetyWorkflow';
import {
  classifyNormalPhotoDistance, computeSignedMaxCapturedAt, createCrewCaptureAdmissionR4, crewFastTrackSectionAtPoint,
  crewGpsDistanceMeters, crewR4DiscoveryLocationError, crewR4LocationErrorMessage, evaluateFastTrackEligibilityR4,
  isCrewR4GpsAccurate, readCrewR4Measurements, validateCrewPhotoSet,
  type CrewR4BeforeLockProof, type CrewR4Incident, type CrewR4IncidentReason, type CrewR4PhotoEvidence,
  type M05CrewTaskBundleResponse, type M07ResultEntry,
} from './crewTaskR4Api';
import type { CrewR4WorkSubmission } from './crewR4SubmissionJournal';
import { openDefaultCrewR4SqlitePort, sha256BytesStrict } from './crewTaskR4BundleStore';

export type CrewR4CapturePhase = 'before' | 'after';
export type CrewR4RepairMode = 'NORMAL' | 'FAST_TRACK';
type CapturePhase = CrewR4CapturePhase | 'condition';
const capturePurpose = { before: 'BEFORE', after: 'AFTER', condition: 'CURRENT_CONDITION' } as const;

interface CrewR4RepairProgress {
  mode: CrewR4RepairMode;
  beforeCaptureIds: string[];
  beforeLock?: CrewR4BeforeLockProof;
  beforeLockSubject?: { defectId: string | null; localDefectId: string | null };
  completedAt?: string;
}

interface StoredCapture<Phase extends CapturePhase = CrewR4CapturePhase> {
  admissionKey: string;
  clientResultId: string;
  evidence: CrewR4PhotoEvidence;
  operation: OfflineRecord;
  originId: string;
  phase: Phase;
  registrationId: string;
  vault: MediaVaultReference;
}

interface CaptureDraft<Phase extends CapturePhase> {
  clientResultId: string;
  captures: StoredCapture<Phase>[];
  pendingCapture?: { capture: StoredCapture<Phase>; sourceUri: string };
}

export interface CrewR4WorkDraft extends CaptureDraft<CrewR4CapturePhase> {
  localDefectId: string;
  repair?: CrewR4RepairProgress;
  submission?: CrewR4WorkSubmission;
  terminal?: boolean;
}

export interface CrewR4ConditionDraft extends CaptureDraft<'condition'> {
  incidentId: string;
}

export interface CrewR4WorkFields {
  defectCode: DefectTypeCode;
  lengthMm: string;
  widthMm: string;
  depthMm: string;
  maxOpeningMm: string;
  lengthM: string;
  areaM2?: string;
  fieldOutcome: 'CONFIRMED' | 'NO_DEFECT' | 'INSUFFICIENT' | null;
  fastTrackEnabled: boolean;
  checklist: Record<string, boolean>;
  note: string;
  showDiscoveryMeasurements: boolean;
}

function draftId(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string, namespace = 'crew-r4-work') {
  const { task, round } = bundle;
  return JSON.stringify([namespace, identity.partition, task.projectId, task.taskId, task.assignmentId, round, bundle.snapshotId, rowKey]);
}

type CrewR4AssignmentScope = Pick<M05CrewTaskBundleResponse['task'], 'projectId' | 'taskId' | 'assignmentId'>;

function workAssignmentPrefix(identity: QueueIdentity, task: CrewR4AssignmentScope) {
  return JSON.stringify(['crew-r4-work', identity.partition, task.projectId, task.taskId, task.assignmentId]).slice(0, -1) + ',';
}

export async function countCrewR4HistoricalDrafts(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse) {
  crewReadGuard(identity);
  const assignmentPrefix = workAssignmentPrefix(identity, bundle.task);
  const snapshotPrefix = draftId(identity, bundle, '').slice(0, -3);
  const db = await openDefaultCrewR4SqlitePort();
  const row = await db.getFirstAsync<{ count: number }>(
    'SELECT count(*) AS count FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ? AND substr(id, 1, ?) <> ?',
    'crew_r4_work', assignmentPrefix.length, assignmentPrefix, snapshotPrefix.length, snapshotPrefix,
  );
  crewReadGuard(identity);
  return row?.count ?? 0;
}

export async function listCrewR4WorkDraftRows(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse) {
  crewReadGuard(identity);
  const prefix = draftId(identity, bundle, '').slice(0, -3);
  const db = await openDefaultCrewR4SqlitePort();
  const rows = await db.getAllAsync<{ id: string; payload: string }>(
    'SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ?', 'crew_r4_work', prefix.length, prefix,
  );
  crewReadGuard(identity);
  return rows.map((row) => ({
    rowKey: JSON.parse(row.id).at(-1) as string,
    draft: JSON.parse(row.payload) as CrewR4WorkDraft,
  }));
}

export async function listCrewR4WorkDrafts(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse): Promise<CrewR4WorkDraft[]> {
  return (await listCrewR4WorkDraftRows(identity, bundle)).map(({ draft }) => draft);
}

export async function readCrewR4WorkDraft(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string): Promise<CrewR4WorkDraft | null> {
  crewReadGuard(identity);
  const db = await openDefaultCrewR4SqlitePort();
  const row = await db.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM local_draft WHERE id = ? AND kind = ?', draftId(identity, bundle, rowKey), 'crew_r4_work',
  );
  crewReadGuard(identity);
  return row ? JSON.parse(row.payload) as CrewR4WorkDraft : null;
}

export async function readCrewR4WorkFields(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string): Promise<CrewR4WorkFields | null> {
  crewReadGuard(identity);
  const db = await openDefaultCrewR4SqlitePort();
  const row = await db.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM local_draft WHERE id = ? AND kind = ?', draftId(identity, bundle, rowKey, 'crew-r4-fields'), 'crew_r4_fields',
  );
  crewReadGuard(identity);
  return row ? JSON.parse(row.payload) as CrewR4WorkFields : null;
}

export async function writeCrewR4WorkFields(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string, fields: CrewR4WorkFields) {
  crewReadGuard(identity);
  const db = await openDefaultCrewR4SqlitePort();
  crewReadGuard(identity);
  const time = new Date().toISOString();
  await db.runAsync(`INSERT INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
  draftId(identity, bundle, rowKey, 'crew-r4-fields'), 'crew_r4_fields', JSON.stringify(fields), time, time);
  crewReadGuard(identity);
}

export async function writeCrewR4WorkDraft(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string, draft: CrewR4WorkDraft, expected: CrewR4WorkDraft | null, assertCurrent?: () => void) {
  return persistCrewR4WorkDraft(identity, bundle, rowKey, draft, expected, false, assertCurrent);
}

async function persistCrewR4WorkDraft(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string,
  draft: CrewR4WorkDraft, expected: CrewR4WorkDraft | null, repairTransition = false, assertCurrent?: () => void,
) {
  crewReadGuard(identity);
  const original = expected?.repair;
  const next = draft.repair;
  const fixedCaptures = expected?.submission || expected?.terminal || (expected && isCrewR4LegacyRepairDraft(expected));
  if ((!repairTransition && JSON.stringify(original) !== JSON.stringify(next)) ||
    (fixedCaptures && JSON.stringify(expected?.captures) !== JSON.stringify(draft.captures)) ||
    (original && (expected?.clientResultId !== draft.clientResultId || expected?.localDefectId !== draft.localDefectId ||
      JSON.stringify(workPhotos(expected, 'before')) !== JSON.stringify(workPhotos(draft, 'before'))))) {
    throw Error('photo_set_locked');
  }
  if ((!next?.completedAt && draft.captures.some((photo) => photo.phase === 'after')) &&
    (!expected || !isCrewR4LegacyRepairDraft(expected))) throw Error('crew_repair_not_completed');

  return persistCaptureDraft(identity, draftId(identity, bundle, rowKey), 'crew_r4_work', draft, expected, assertCurrent);
}

async function persistCaptureDraft<Draft>(
  identity: QueueIdentity, key: string, kind: string, draft: Draft, expected: Draft | null, assertCurrent?: () => void,
) {
  const check = () => { crewReadGuard(identity); assertCurrent?.(); };
  check();
  const db = await openDefaultCrewR4SqlitePort();
  check();
  const payload = JSON.stringify(draft);
  const time = new Date().toISOString();
  const res = (expected
    ? await db.runAsync('UPDATE local_draft SET payload = ?, updated_at = ? WHERE id = ? AND kind = ? AND payload = ?', payload, time, key, kind, JSON.stringify(expected))
    : await db.runAsync('INSERT OR IGNORE INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', key, kind, payload, time, time)) as { changes: number };
  check();
  if (res.changes !== 1) throw Error('crew_work_draft_changed');
}

function workPhotos(draft: CrewR4WorkDraft | null, phase: CrewR4CapturePhase) {
  return draft?.captures.filter((capture) => capture.phase === phase) ?? [];
}

export function isCrewR4LegacyRepairDraft(draft: CrewR4WorkDraft | null): boolean {
  return !!draft && !draft.repair && draft.captures.some((capture) => capture.phase === 'after');
}

export function crewR4WorkPhotoMax(
  bundle: M05CrewTaskBundleResponse, rowKey: string, phase: CrewR4CapturePhase, repairMode?: CrewR4RepairMode,
): number {
  const rules = bundle.photoRules;
  const value = phase === 'after' ? rules?.repairAfterMax
    : repairMode || rowKey.startsWith('repair:') ? rules?.repairBeforeMax
    : bundle.task?.kind === 'MEASURE' ? rules?.measurementMax : rules?.observationMax;
  return value != null && Number.isInteger(value) && value >= 3 && value <= 5 ? value : 5;
}

function assertEditableDraft(draft: CrewR4WorkDraft) {
  if (draft.submission || draft.terminal) throw Error('photo_set_locked');
  if (draft.pendingCapture) throw Error('crew_capture_recovery_pending');
  if (isCrewR4LegacyRepairDraft(draft)) throw Error('crew_legacy_repair_requires_review');
}

export const emptyCrewR4WorkDraft = (): CrewR4WorkDraft => ({
  clientResultId: uuidv4(),
  localDefectId: uuidv4(),
  captures: [],
});

async function locateSignedCapture(identity: QueueIdentity, projectId: string, capture: StoredCapture<CapturePhase>, allowPrepare = false,
  assertCurrent?: () => void) {
  const journal = await openOfflineJournal(identity);
  const rows = await journal.list();
  crewReadGuard(identity);
  assertCurrent?.();
  const existing = rows.find((r) => r.projectId === projectId && r.proof.kind === 'signed-crew-capture-v3-batch' &&
    Array.isArray(r.proof.descriptors) && r.proof.descriptors.some((d) => d.originId === capture.originId));
  if (!existing) {
    if (!allowPrepare) throw Error('crew_signed_photo_required');
    return prepareSignedCrewCaptureBatch(identity, projectId, capture.registrationId, [capture.operation], generateChecksum);
  }
  const descriptor = await describeOfflineOperation(capture.operation, generateChecksum);
  crewReadGuard(identity);
  if (existing.proof.registrationId !== capture.registrationId || existing.proof.deviceId !== capture.operation.sourceDeviceId ||
    !(existing.proof.descriptors as OfflineRecord[]).some((item) => JSON.stringify(item) === JSON.stringify(descriptor))) {
    throw Error('crew_signed_photo_required');
  }
  return existing;
}

async function verifyStoredCrewR4Capture(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, stored: StoredCapture<CapturePhase>) {
  const { projectId, taskId, assignmentId, revisionId, version } = bundle.task;
  const { snapshotId, timeAnchorId, deviceId, round } = bundle;
  const { evidence, operation, registrationId, vault } = stored;
  const signedCapture = operation.crewCapture as OfflineRecord | undefined;
  const timestamp = evidence.capture?.capturedAt ?? evidence.capturedAt;
  const purpose = capturePurpose[stored.phase];
  if (operation.originalActorId !== identity.actor || operation.sourceDeviceId !== deviceId ||
    operation.taskId !== taskId || operation.assignmentId !== assignmentId || operation.taskVersion !== version ||
    operation.snapshotId !== snapshotId || operation.originId !== stored.originId || !signedCapture ||
    signedCapture.revisionId !== revisionId || signedCapture.timeAnchorId !== timeAnchorId || signedCapture.round !== round ||
    signedCapture.captureOriginId !== evidence.captureOriginId || signedCapture.clientResultId !== stored.clientResultId ||
    signedCapture.purpose !== purpose || signedCapture.capturedAt !== timestamp || signedCapture.mediaType !== 'image/jpeg' ||
    signedCapture.sizeBytes !== vault.sizeBytes || signedCapture.checksumSha256 !== vault.checksumSha256 ||
    evidence.checksumSha256 !== vault.checksumSha256 ||
    signedCapture.latitude !== (evidence.capture?.latitude ?? null) ||
    signedCapture.longitude !== (evidence.capture?.longitude ?? null) ||
    signedCapture.accuracyMeters !== (evidence.capture?.accuracyMeters ?? null)) throw Error('crew_signed_photo_required');

  const prepared = await locateSignedCapture(identity, projectId, stored);
  const { device } = await readCrewR4OfflineSource(identity, projectId, taskId, registrationId, deviceId);
  const descriptor = await verifySignedCapture(identity, stored, prepared, device.signingPublicKey);
  return { descriptor, signingPublicKey: device.signingPublicKey };
}

async function verifySignedCapture(
  identity: QueueIdentity, capture: StoredCapture<CapturePhase>, prepared: OfflineJournalRecord, signingPublicKey: string,
) {
  crewReadGuard(identity);
  const { operation, registrationId } = capture;
  const native = crewOfflineNative(identity);
  if (typeof prepared.proof.sourceBatchId !== 'string' || !native) throw Error('crew_signed_photo_required');
  const { signature } = JSON.parse(prepared.body) as { signature: string };
  offlineP1363(signature);
  const descriptor = await describeOfflineOperation(operation, generateChecksum);
  const manifest = canonicalOfflineManifest(prepared.projectId, prepared.proof.sourceBatchId, registrationId, [descriptor]);
  if (prepared.proof.manifest !== manifest ||
    prepared.body !== await canonicalOfflineAttached(prepared.proof.sourceBatchId, registrationId, [operation], signature, generateChecksum) ||
    !await native.verifyManifest(signingPublicKey, manifest, signature)) throw Error('crew_signed_photo_required');
  crewReadGuard(identity);
  return descriptor;
}

async function readStoredCrewR4PhotoBytes(identity: QueueIdentity, stored: StoredCapture<CapturePhase>) {
  const { vault } = stored;
  const bytes = await readCrewPhotoBytes(identity, { uri: '', size: vault.sizeBytes, checksum: vault.checksumSha256, vault },
    () => { crewReadGuard(identity); return true; });
  try {
    // The vault's readAll already verifies SHA-256 over the decrypted bytes against this reference.
    if (bytes.length !== vault.sizeBytes) throw Error('crew_capture_file_invalid');
    crewReadGuard(identity);
    return bytes;
  } catch (error) {
    bytes.fill(0);
    throw error;
  }
}

async function assertStoredCrewR4PhotoBytes(identity: QueueIdentity, stored: StoredCapture<CapturePhase>) {
  (await readStoredCrewR4PhotoBytes(identity, stored)).fill(0);
}

export async function readCrewR4WorkPhotoPreview(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse,
  rowKey: string, captureOriginId: string) {
  const draft = await readCrewR4WorkDraft(identity, bundle, rowKey);
  const vault = draft?.captures.find(({ evidence }) => evidence.captureOriginId === captureOriginId)?.vault;
  if (!vault) throw Error('crew_signed_photo_required');
  return readCrewR4PhotoPreview(identity, vault);
}

async function readCrewR4PhotoPreview(identity: QueueIdentity, vault: MediaVaultReference) {
  const guard = () => { crewReadGuard(identity); return true; };
  const bytes = await readCrewPhotoBytes(identity, { uri: '', size: vault.sizeBytes, checksum: vault.checksumSha256, vault }, guard);
  try {
    guard();
    return `data:image/jpeg;base64,${bytesToBase64ForMedia(bytes)}`;
  } finally {
    bytes.fill(0);
  }
}

function acceptedCrewR4DraftPhotos(draft: CrewR4WorkDraft) {
  if (draft.terminal !== true || !draft.submission) return [];
  const accepted = new Set(draft.submission.receipts?.filter(({ status, resultId }) => status === 'ACCEPTED' && !!resultId)
    .map(({ clientResultId }) => clientResultId));
  return draft.captures.filter(({ clientResultId, evidence, phase }) => accepted.has(clientResultId) &&
    draft.submission?.entries.some((entry) => entry.clientResultId === clientResultId &&
      entry[phase]?.some(({ captureOriginId }) => captureOriginId === evidence.captureOriginId)));
}

export async function listCrewR4SubmittedPhotos(identity: QueueIdentity, task: CrewR4AssignmentScope) {
  crewReadGuard(identity);
  const prefix = workAssignmentPrefix(identity, task);
  const db = await openDefaultCrewR4SqlitePort();
  const rows = await db.getAllAsync<{ id: string; payload: string }>(
    'SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ? ORDER BY updated_at DESC',
    'crew_r4_work', prefix.length, prefix,
  );
  crewReadGuard(identity);
  return rows.flatMap(({ id, payload }) => {
    const [, , , , , round] = JSON.parse(id);
    if (!Number.isInteger(round)) return [];
    return acceptedCrewR4DraftPhotos(JSON.parse(payload) as CrewR4WorkDraft).map(({ phase, evidence }) => ({
      id, round: round as number, phase, captureOriginId: evidence.captureOriginId,
    }));
  });
}

export async function readCrewR4SubmittedPhotoPreview(identity: QueueIdentity, task: CrewR4AssignmentScope, id: string, captureOriginId: string) {
  crewReadGuard(identity);
  if (!id.startsWith(workAssignmentPrefix(identity, task))) throw Error('crew_signed_photo_required');
  const db = await openDefaultCrewR4SqlitePort();
  const row = await db.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM local_draft WHERE id = ? AND kind = ?', id, 'crew_r4_work',
  );
  crewReadGuard(identity);
  const capture = row && acceptedCrewR4DraftPhotos(JSON.parse(row.payload) as CrewR4WorkDraft)
    .find(({ evidence }) => evidence.captureOriginId === captureOriginId);
  if (!capture) throw Error('crew_signed_photo_required');
  return readCrewR4PhotoPreview(identity, capture.vault);
}

const activeCaptures = new Set<string>();

async function finishStagedCrewR4Photo<Draft extends CaptureDraft<CapturePhase>>(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, draft: Draft, recovering: boolean,
  save: (draft: Draft, expected: Draft) => Promise<void>,
  assertCurrent?: () => void,
) {
  const check = () => { crewReadGuard(identity); assertCurrent?.(); return true; };
  check();
  const pending = draft.pendingCapture;
  if (!pending) return draft;
  const { capture, sourceUri } = pending;
  const { projectId, taskId, assignmentId, revisionId, version } = bundle.task;
  const { deviceId, snapshotId, timeAnchorId, round } = bundle;
  const { operation, vault } = capture;
  const proof = operation.crewCapture as OfflineRecord;
  const { device, source } = await readCrewR4OfflineSource(identity, projectId, taskId, capture.registrationId, deviceId);
  check();
  if (source.state !== 'ACCEPTED' || source.snapshotId !== snapshotId || source.assignmentId !== assignmentId ||
    source.round !== round || source.revisionId !== revisionId || source.timeAnchorId !== timeAnchorId || source.taskVersion !== version ||
    operation.snapshotId !== snapshotId || operation.assignmentId !== assignmentId || operation.taskId !== taskId ||
    operation.originalActorId !== identity.actor || operation.sourceDeviceId !== deviceId || operation.taskVersion !== version ||
    proof.revisionId !== revisionId || proof.timeAnchorId !== timeAnchorId || proof.round !== round ||
    proof.clientResultId !== draft.clientResultId || capture.clientResultId !== draft.clientResultId) {
    throw Error('offline_r4_source_invalid');
  }

  const seal = async () => {
    check();
    const saved = await sealCrewPhoto(identity, { uri: sourceUri, size: vault.sizeBytes, checksum: vault.checksumSha256 }, check, vault.assetId);
    check();
    if (!saved) throw Error('BLOCKED_NATIVE');
    if (saved.assetId !== vault.assetId || saved.sizeBytes !== vault.sizeBytes || saved.checksumSha256 !== vault.checksumSha256) {
      throw Error('crew_capture_file_invalid');
    }
  };
  if (recovering) {
    try {
      await assertStoredCrewR4PhotoBytes(identity, capture);
    } catch {
      check();
      // Native publication is no-replace. An existing unreadable vault asset stays intact.
      const original = await readCrewR4JpegProof(sourceUri);
      check();
      if (original.checksum !== vault.checksumSha256 || original.sizeBytes !== vault.sizeBytes) {
        throw Error('crew_capture_file_invalid');
      }
      await seal();
    }
  } else {
    await seal();
  }

  check();
  const prepared = await locateSignedCapture(identity, projectId, capture, true, assertCurrent);
  check();
  if (recovering) await verifySignedCapture(identity, capture, prepared, device.signingPublicKey);
  check();
  const updated = { ...draft, captures: [...draft.captures, capture], pendingCapture: undefined };
  await save(updated, draft);
  check();
  return updated;
}

export async function recoverCrewR4WorkDraft(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string, assertCurrent?: () => void) {
  const draft = await readCrewR4WorkDraft(identity, bundle, rowKey);
  assertCurrent?.();
  if (!draft?.pendingCapture) return draft;
  const key = draftId(identity, bundle, rowKey);
  if (activeCaptures.has(key)) throw Error('crew_work_busy');
  activeCaptures.add(key);
  try {
    return await finishStagedCrewR4Photo(identity, bundle, draft, true,
      (updated, expected) => writeCrewR4WorkDraft(identity, bundle, rowKey, updated, expected, assertCurrent), assertCurrent);
  } finally {
    activeCaptures.delete(key);
  }
}

async function readCrewR4JpegProof(uri: string) {
  const bytes = new Uint8Array(await new File(uri).arrayBuffer());
  try {
    if (bytes.length < 3 || bytes.length > 20 * 1024 * 1024 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      throw Error('crew_capture_file_invalid');
    }
    return { sizeBytes: bytes.length, checksum: await sha256BytesStrict(bytes) };
  } finally {
    bytes.fill(0);
  }
}

export async function removeCrewR4WorkPhoto(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string, captureOriginId: string) {
  const draft = await readCrewR4WorkDraft(identity, bundle, rowKey);
  if (!draft) throw Error('crew_work_draft_changed');
  assertEditableDraft(draft);
  const photo = draft.captures.find((item) => item.evidence.captureOriginId === captureOriginId);
  if (!photo) throw Error('crew_work_draft_changed');
  if (photo.phase === 'before' && draft.repair) throw Error('photo_set_locked');
  const updated = { ...draft, captures: draft.captures.filter((item) => item !== photo) };
  await writeCrewR4WorkDraft(identity, bundle, rowKey, updated, draft);
  return updated;
}

async function crewR4BeforeLockClaim(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, draft: CrewR4WorkDraft,
  subject: NonNullable<CrewR4RepairProgress['beforeLockSubject']>, lockedAt: string, requireBytes: boolean,
) {
  const captures = workPhotos(draft, 'before');
  const registrationId = captures[0]?.registrationId;
  const lastCapturedAt = computeSignedMaxCapturedAt(captures.map(({ evidence }) => evidence));
  if (!registrationId || !lastCapturedAt || !(Date.parse(lockedAt) >= Date.parse(lastCapturedAt)) ||
    Date.parse(lockedAt) > Date.now()) throw Error('incident_lock_invalid');
  const declared = [];
  let signingPublicKey: string | undefined;
  for (const capture of captures) {
    if (capture.registrationId !== registrationId || capture.clientResultId !== draft.clientResultId) throw Error('incident_lock_invalid');
    const verified = await verifyStoredCrewR4Capture(identity, bundle, capture);
    if (signingPublicKey && signingPublicKey !== verified.signingPublicKey) throw Error('incident_lock_invalid');
    if (requireBytes) await assertStoredCrewR4PhotoBytes(identity, capture);
    crewReadGuard(identity);
    signingPublicKey = verified.signingPublicKey;
    declared.push({
      originId: capture.originId,
      captureOriginId: capture.evidence.captureOriginId,
      signedPayloadSha256: String(verified.descriptor.envelopeHash),
    });
  }
  const { projectId, taskId, crewId, assignmentId, revisionId } = bundle.task;
  const { deviceId, snapshotId, timeAnchorId, round } = bundle;
  if (!round) throw Error('incident_lock_invalid');
  const claim = canonicalCrewR4BeforeLock({
    projectId, taskId, crewId, assignmentId, revisionId, deviceId, snapshotId, timeAnchorId, round,
    deviceRegistrationId: registrationId, clientResultId: draft.clientResultId, ...subject,
  }, lockedAt, declared);
  if (!signingPublicKey) throw Error('incident_lock_invalid');
  return { claim, captures, signingPublicKey };
}

async function signCrewR4BeforeLock(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, draft: CrewR4WorkDraft,
  subject: NonNullable<CrewR4RepairProgress['beforeLockSubject']>,
): Promise<CrewR4BeforeLockProof> {
  const native = crewOfflineNative(identity);
  if (!native) throw Error('BLOCKED_NATIVE');
  const lockedAt = new Date().toISOString();
  const { claim, signingPublicKey } = await crewR4BeforeLockClaim(identity, bundle, draft, subject, lockedAt, true);
  crewReadGuard(identity);
  const signature = await native.signManifest(deviceBinding(identity, bundle.deviceId), claim);
  crewReadGuard(identity);
  offlineP1363(signature);
  if (!await native.verifyManifest(signingPublicKey, claim, signature)) throw Error('incident_lock_invalid');
  crewReadGuard(identity);
  return { lockedAt, signature };
}

export async function confirmCrewR4BeforePhotos(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string, mode: CrewR4RepairMode,
) {
  const draft = await readCrewR4WorkDraft(identity, bundle, rowKey);
  if (!draft) throw Error('photo_set_incomplete');
  assertEditableDraft(draft);
  if (draft.repair) {
    if (draft.repair.mode !== mode) throw Error('photo_set_locked');
    return draft;
  }

  const captures = workPhotos(draft, 'before');
  const before = captures.map(({ evidence }) => ({ ...evidence, fileId: evidence.captureOriginId }));
  const check = validateCrewPhotoSet(before, { requireGps: true, max: crewR4WorkPhotoMax(bundle, rowKey, 'before', mode) });
  if (!check.ok) throw Error(check.code ?? 'photo_set_incomplete');
  const kind = bundle.task.kind;
  const defect = bundle.defects.find((item) => rowKey === 'repair:' + item.defectId || rowKey === 'defect:' + item.defectId);
  if (mode === 'NORMAL') {
    if (kind !== 'NORMAL' || !defect || !rowKey.startsWith('repair:') ||
      !bundle.approvedItems.some((item) => item.defectId === defect.defectId)) throw Error('crew_repair_mode_invalid');
  } else {
    const isDiscovery = (kind === 'SURVEY' && /^survey:\d+$/.test(rowKey)) ||
      ((kind === 'MEASURE' || kind === 'NORMAL') && /^new-defect:\d+$/.test(rowKey));
    if (!isDiscovery && !(kind === 'MEASURE' && defect && rowKey.startsWith('defect:'))) throw Error('crew_repair_mode_invalid');
    const fields = await readCrewR4WorkFields(identity, bundle, rowKey);
    if (!fields) throw Error('crew_repair_mode_invalid');
    const code = defect?.code ?? fields.defectCode;
    const pinnedMeasurements = readCrewR4Measurements(bundle.measurementRules, code, fields);
    if (bundle.measurementRules != null && (!pinnedMeasurements || Object.keys(pinnedMeasurements.issues).length > 0)) {
      throw Error('fast_track_not_eligible');
    }
    const section = crewFastTrackSectionAtPoint(bundle, defect?.point ?? before[0]?.capture, !defect);
    const eligibility = evaluateFastTrackEligibilityR4({
      policy: bundle.policy,
      code,
      measurements: {
        ...(pinnedMeasurements ? pinnedMeasurements.measurements : {
          lengthMm: Number(fields.lengthMm), widthMm: Number(fields.widthMm), depthMm: Number(fields.depthMm),
          lengthM: fields.lengthM.trim(), maxOpeningMm: fields.maxOpeningMm.trim(),
        }),
        checklist: fields.checklist,
      },
      fastTrackWindows: bundle.fastTrackWindows,
      sectionId: section?.sectionId ?? null,
      warrantyEndsAt: section?.warrantyEndsAt ?? null,
      expectedRevisionId: bundle.task.revisionId,
      beforePhotos: before,
    });
    if (!eligibility.canStart) throw Error('fast_track_not_eligible');
  }
  const repair: CrewR4RepairProgress = { mode, beforeCaptureIds: before.map(({ captureOriginId }) => captureOriginId) };
  try {
    if (mode === 'FAST_TRACK') {
      repair.beforeLockSubject = { defectId: defect?.defectId ?? null, localDefectId: defect ? null : draft.localDefectId };
      repair.beforeLock = await signCrewR4BeforeLock(identity, bundle, draft, repair.beforeLockSubject);
    } else {
      for (const capture of captures) {
        if (capture.clientResultId !== draft.clientResultId) throw Error('crew_signed_photo_required');
        await verifyStoredCrewR4Capture(identity, bundle, capture);
        await assertStoredCrewR4PhotoBytes(identity, capture);
      }
    }
  } catch {
    crewReadGuard(identity);
    throw Error('crew_before_photo_unavailable');
  }
  const updated = { ...draft, repair };
  await persistCrewR4WorkDraft(identity, bundle, rowKey, updated, draft, true);
  return updated;
}

export async function completeCrewR4Repair(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string) {
  const draft = await readCrewR4WorkDraft(identity, bundle, rowKey);
  if (!draft?.repair) throw Error('crew_before_confirmation_required');
  assertEditableDraft(draft);
  if (draft.repair.completedAt) return draft;
  const updated = { ...draft, repair: { ...draft.repair, completedAt: new Date().toISOString() } };
  await persistCrewR4WorkDraft(identity, bundle, rowKey, updated, draft, true);
  return updated;
}

const isCrewDiscoveryRow = (rowKey: string) => /^(survey|new-defect):\d+$/.test(rowKey);

export function crewR4WorkCaptureLocationError(
  bundle: M05CrewTaskBundleResponse,
  rowKey: string,
  phase: CrewR4CapturePhase,
  draft: CrewR4WorkDraft | null,
  coordinates: CaptureMetadata['coordinates'] | undefined,
) {
  if (phase === 'after' && draft?.repair?.mode === 'FAST_TRACK') return null;
  if (!isCrewR4GpsAccurate(coordinates)) return 'gps_invalid';
  if (phase === 'before' && isCrewDiscoveryRow(rowKey) && workPhotos(draft, 'before').length === 0) {
    return crewR4DiscoveryLocationError(coordinates, bundle.route);
  }
  if (phase === 'after' && draft?.repair?.mode === 'NORMAL') {
    const defect = bundle.defects.find((item) => rowKey === 'repair:' + item.defectId);
    if (defect?.point && classifyNormalPhotoDistance(crewGpsDistanceMeters(defect.point, coordinates)) === 'BLOCKED_OUTSIDE') {
      return 'normal_photo_outside';
    }
  }
  return null;
}

function assertCrewR4ResultLocation(bundle: M05CrewTaskBundleResponse, entry: M07ResultEntry) {
  const before = entry.before ?? [];
  if (before.some(photo => !isCrewR4GpsAccurate(photo.capture))) throw Error('gps_invalid');
  const point = entry.point ?? before[0]?.capture;
  if (entry.point && !before.some(({ capture }) => capture?.latitude === entry.point?.latitude &&
    capture?.longitude === entry.point?.longitude && capture?.accuracyMeters === entry.point?.accuracyMeters &&
    Date.parse(capture?.capturedAt ?? '') === Date.parse(entry.point?.capturedAt ?? ''))) throw Error('gps_invalid');
  if (entry.localDefectId && !entry.defectId && !entry.verificationTargetId &&
    (entry.kind === 'OBSERVATION' || entry.kind === 'FAST_TRACK')) {
    if (!isCrewR4GpsAccurate(point)) throw Error('gps_invalid');
    const code = crewR4DiscoveryLocationError(point, bundle.route);
    if (code) throw Error(code);
  }
  if (entry.kind === 'NORMAL') {
    const target = bundle.defects.find(defect => defect.defectId === entry.defectId)?.point;
    if (!target) throw Error('crew_repair_mode_invalid');
    for (const { capture } of entry.after ?? []) {
      if (!isCrewR4GpsAccurate(capture)) throw Error('gps_invalid');
      if (classifyNormalPhotoDistance(crewGpsDistanceMeters(target, capture)) === 'BLOCKED_OUTSIDE') throw Error('normal_photo_outside');
    }
  }
  if (entry.kind === 'FAST_TRACK' && entry.after?.some(photo => photo.capture != null)) throw Error('gps_invalid');
}

export function assertCrewR4NewWorkSubmission(bundle: M05CrewTaskBundleResponse, rowKey: string, draft: CrewR4WorkDraft, entries: readonly M07ResultEntry[]) {
  assertEditableDraft(draft);
  const entry = entries[0];
  if (!entry || entries.length !== 1 || entry.clientResultId !== draft.clientResultId) throw Error('crew_work_draft_changed');
  if (rowKey.startsWith('point:') || entry.kind === 'VERIFICATION') {
    const samePoint = entry.kind === 'VERIFICATION' &&
      bundle.verificationTargets.some(({ pointId }) => rowKey === 'point:' + pointId && entry.verificationTargetId === pointId);
    const validPhase = (bundle.task.kind === 'FIELD' && entry.outcome != null && entry.round == null) ||
      (bundle.task.kind === 'NORMAL' && entry.outcome == null && entry.round === bundle.round);
    if (!samePoint || !validPhase) throw Error('crew_work_draft_changed');
  }
  if (rowKey.startsWith('defect:') && entry.defectId !== rowKey.slice('defect:'.length)) throw Error('crew_work_draft_changed');
  if (isCrewDiscoveryRow(rowKey) &&
    (entry.localDefectId !== draft.localDefectId || entry.defectId != null)) throw Error('crew_work_draft_changed');

  const before = workPhotos(draft, 'before').map((shot) => shot.evidence);
  const after = workPhotos(draft, 'after').map((shot) => shot.evidence);
  if (JSON.stringify(entry.before ?? []) !== JSON.stringify(before) ||
    JSON.stringify(entry.after ?? []) !== JSON.stringify(after)) throw Error('crew_work_draft_changed');

  const repairMode = entry.kind === 'NORMAL' || entry.kind === 'FAST_TRACK' ? entry.kind : undefined;
  if (repairMode !== draft.repair?.mode || (repairMode && !draft.repair?.completedAt)) throw Error('crew_repair_not_completed');
  const beforeCheck = validateCrewPhotoSet(before.map((photo) => ({ ...photo, fileId: photo.captureOriginId })), {
    requireGps: true, max: crewR4WorkPhotoMax(bundle, rowKey, 'before', repairMode),
  });
  if (!beforeCheck.ok) throw Error(beforeCheck.code ?? 'photo_set_incomplete');
  assertCrewR4ResultLocation(bundle, entry);
  if (!repairMode) return;

  const afterCheck = validateCrewPhotoSet(after.map((photo) => ({ ...photo, fileId: photo.captureOriginId })), {
    ...(repairMode === 'FAST_TRACK' ? { forbidGps: true } : { requireGps: true }),
    max: crewR4WorkPhotoMax(bundle, rowKey, 'after', repairMode),
  });
  if (!afterCheck.ok) throw Error(afterCheck.code ?? 'photo_set_incomplete');
  const beforeTime = computeSignedMaxCapturedAt(before);
  const afterTime = computeSignedMaxCapturedAt(after);
  if (!beforeTime || !afterTime || entry.performedAt !== beforeTime || entry.finishedAt !== afterTime ||
    after.some((photo) => Date.parse(photo.capture?.capturedAt ?? photo.capturedAt ?? '') < Date.parse(beforeTime))) {
    throw Error('crew_capture_time_invalid');
  }
  if (entry.kind === 'NORMAL' && rowKey !== 'repair:' + entry.defectId) throw Error('crew_repair_mode_invalid');
}

export async function stageCrewR4WorkPhoto(params: {
  identity: QueueIdentity;
  bundle: M05CrewTaskBundleResponse;
  rowKey: string;
  registrationId: string;
  phase: CrewR4CapturePhase;
  omitGps: boolean;
  photo: CameraCapturedPicture;
  metadata?: CaptureMetadata;
  assertCurrent?: () => void;
}) {
  const { identity, bundle, rowKey, registrationId, phase, omitGps, photo, metadata, assertCurrent } = params;
  await requireCrewR4CaptureSource(identity, bundle, registrationId);
  assertCurrent?.();

  const currentDraft = await readCrewR4WorkDraft(identity, bundle, rowKey);
  assertCurrent?.();
  const draft = currentDraft ?? emptyCrewR4WorkDraft();
  assertEditableDraft(draft);
  if (phase === 'before' && draft.repair) throw Error('photo_set_locked');
  if (phase === 'after' && !draft.repair?.completedAt) throw Error('crew_repair_not_completed');
  if (omitGps !== (phase === 'after' && draft.repair?.mode === 'FAST_TRACK')) throw Error('crew_repair_mode_invalid');
  if (workPhotos(draft, phase).length >= crewR4WorkPhotoMax(bundle, rowKey, phase, draft.repair?.mode)) throw Error('photo_set_incomplete');

  const capturedAt = metadata?.capturedAt;
  const coords = metadata?.coordinates;
  if (!capturedAt || !Number.isFinite(Date.parse(capturedAt)) || Date.parse(capturedAt) < Date.parse(bundle.serverTime) ||
    !Number.isFinite(Date.parse(bundle.serverTime))) throw Error('crew_capture_time_invalid');
  const locationError = crewR4WorkCaptureLocationError(bundle, rowKey, phase, draft, coords);
  if (locationError) throw Error(locationError);
  const gps = !omitGps && coords
    ? { latitude: coords.latitude, longitude: coords.longitude, accuracyMeters: coords.accuracyMeters }
    : null;

  if (phase === 'after') {
    const lastBefore = computeSignedMaxCapturedAt(workPhotos(draft, 'before').map((photo) => photo.evidence));
    if (!lastBefore || Date.parse(capturedAt) < Date.parse(lastBefore) ||
      Date.parse(capturedAt) < Date.parse(draft.repair?.completedAt ?? '')) throw Error('crew_capture_time_invalid');
  }
  const capture = await prepareCrewR4StoredCapture(identity, bundle, draft, registrationId, phase, photo.uri, capturedAt, gps);
  return stageCrewR4Capture(identity, bundle, draftId(identity, bundle, rowKey), draft, currentDraft, capture, photo.uri,
    (updated, expected) => writeCrewR4WorkDraft(identity, bundle, rowKey, updated, expected, assertCurrent), assertCurrent);
}

async function requireCrewR4CaptureSource(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, registrationId: string) {
  const { projectId, taskId, crewId } = bundle.task;
  crewReadGuard(identity);
  if (crewId !== identity.actor || !bundle.round) throw Error('offline_r4_source_invalid');
  const probe = await inspectOfflineDevice(identity);
  await requireOfflineNativeAcceptance(identity, probe.capability);
  crewReadGuard(identity);
  if (!probe.deviceId || probe.deviceId !== bundle.deviceId) throw Error('offline_device_mismatch');
  await readCrewR4OfflineSource(identity, projectId, taskId, registrationId, probe.deviceId);
  crewReadGuard(identity);
}

async function prepareCrewR4StoredCapture<Phase extends CapturePhase>(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, draft: CaptureDraft<Phase>,
  registrationId: string, phase: Phase, uri: string, capturedAt: string,
  gps: CaptureMetadata['coordinates'],
): Promise<StoredCapture<Phase>> {
  const { taskId, assignmentId, revisionId, version } = bundle.task;
  crewReadGuard(identity);
  const { checksum, sizeBytes } = await readCrewR4JpegProof(uri);
  crewReadGuard(identity);
  if (draft.captures.some((capture) => capture.vault.checksumSha256 === checksum)) throw Error('photo_set_incomplete');
  if (phase === 'condition') await assertFreshCrewR4ConditionBytes(identity, bundle, checksum);
  const originId = uuidv4();
  const captureOriginId = uuidv4();
  const operation: OfflineRecord = {
    schemaVersion: 3, kind: 'CREW_TASK_CAPTURE', originId, effectId: originId,
    originalActorId: identity.actor, sourceDeviceId: bundle.deviceId,
    snapshotId: bundle.snapshotId, taskId, assignmentId, taskVersion: version, dependencies: [],
    crewCapture: {
      revisionId, timeAnchorId: bundle.timeAnchorId, round: bundle.round, clientResultId: draft.clientResultId,
      captureOriginId, purpose: capturePurpose[phase], capturedAt, latitude: gps?.latitude ?? null, longitude: gps?.longitude ?? null,
      accuracyMeters: gps?.accuracyMeters ?? null, mediaType: 'image/jpeg', sizeBytes, checksumSha256: checksum,
    },
  };
  operation.corePayloadHash = await crewCaptureCoreHash(operation, generateChecksum);
  crewReadGuard(identity);
  const vault: MediaVaultReference = {
    version: 1, actor: identity.actor, environment: identity.environment, role: 'REPAIR_CREW',
    assetId: uuidv4(), sizeBytes, checksumSha256: checksum,
  };
  return {
    admissionKey: uuidv4(), clientResultId: draft.clientResultId, originId, operation, phase, registrationId, vault,
    evidence: {
      fileId: '', captureOriginId, checksumSha256: checksum,
      ...(gps?.accuracyMeters != null ? { capture: { ...gps, accuracyMeters: gps.accuracyMeters, capturedAt } } : { capturedAt }),
    },
  };
}

async function assertFreshCrewR4ConditionBytes(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, checksum: string) {
  const { projectId, taskId, assignmentId } = bundle.task;
  const journal = await openOfflineJournal(identity);
  const rows = await journal.list();
  crewReadGuard(identity);
  for (const row of rows) {
    if (row.projectId !== projectId || row.proof.kind !== 'signed-crew-capture-v3-batch' ||
      !Array.isArray(row.proof.descriptors) || !row.proof.descriptors.some(item => item.taskId === taskId && item.assignmentId === assignmentId)) continue;
    const { operations } = JSON.parse(row.body) as { operations: OfflineRecord[] };
    if (operations.some(operation => operation.taskId === taskId && operation.assignmentId === assignmentId &&
      operation.originalActorId === identity.actor && (operation.crewCapture as OfflineRecord | undefined)?.checksumSha256 === checksum)) {
      throw Error('photo_set_incomplete');
    }
  }
}

async function stageCrewR4Capture<Draft extends CaptureDraft<CapturePhase>>(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, key: string,
  draft: Draft, currentDraft: Draft | null, capture: Draft['captures'][number], sourceUri: string,
  save: (draft: Draft, expected: Draft | null) => Promise<void>,
  assertCurrent?: () => void,
) {
  assertCurrent?.();
  if (activeCaptures.has(key)) throw Error('crew_work_busy');
  activeCaptures.add(key);
  try {
    const staged = { ...draft, pendingCapture: { capture, sourceUri } };
    await save(staged, currentDraft);
    return await finishStagedCrewR4Photo(identity, bundle, staged, false, save, assertCurrent);
  } finally {
    activeCaptures.delete(key);
  }
}

const conditionDraftKind = 'crew_r4_condition';

function conditionDraftKey(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, incident: CrewR4Incident) {
  crewReadGuard(identity);
  if (bundle.task.crewId !== identity.actor || !canCrewR4SubmitIncidentVerification(incident)) throw Error('incident_state_conflict');
  return draftId(identity, bundle, JSON.stringify([incident.incidentId, incident.verificationAttemptId]), 'crew-r4-condition');
}

function assertConditionCapture(incident: CrewR4Incident, capture: StoredCapture<'condition'>) {
  if (capture.phase !== 'condition' || capture.clientResultId !== incident.verificationAttemptId) throw Error('crew_signed_photo_required');
  const failure = crewR4CurrentConditionError(incident, capture.evidence.capture);
  if (failure) throw Error(failure);
}

export async function readCrewR4ConditionDraft(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, incident: CrewR4Incident, assertCurrent?: () => void,
) {
  const key = conditionDraftKey(identity, bundle, incident);
  assertCurrent?.();
  const db = await openDefaultCrewR4SqlitePort();
  crewReadGuard(identity);
  assertCurrent?.();
  const row = await db.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM local_draft WHERE id = ? AND kind = ?', key, conditionDraftKind,
  );
  crewReadGuard(identity);
  assertCurrent?.();
  if (!row) return null;
  const draft = JSON.parse(row.payload) as CrewR4ConditionDraft;
  if (draft.incidentId !== incident.incidentId || draft.clientResultId !== incident.verificationAttemptId) throw Error('crew_incident_scope_changed');
  return draft;
}

export async function recoverCrewR4ConditionDraft(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, incident: CrewR4Incident, assertCurrent?: () => void,
) {
  const key = conditionDraftKey(identity, bundle, incident);
  const draft = await readCrewR4ConditionDraft(identity, bundle, incident, assertCurrent);
  assertCurrent?.();
  if (!draft?.pendingCapture) return draft;
  assertConditionCapture(incident, draft.pendingCapture.capture);
  if (activeCaptures.has(key)) throw Error('crew_work_busy');
  activeCaptures.add(key);
  try {
    return await finishStagedCrewR4Photo(identity, bundle, draft, true,
      (updated, expected) => persistCaptureDraft(identity, key, conditionDraftKind, updated, expected, assertCurrent), assertCurrent);
  } finally {
    activeCaptures.delete(key);
  }
}

export async function stageCrewR4ConditionPhoto(params: {
  identity: QueueIdentity;
  bundle: M05CrewTaskBundleResponse;
  incident: CrewR4Incident;
  registrationId: string;
  photo: CameraCapturedPicture;
  metadata?: CaptureMetadata;
  assertCurrent?: () => void;
}) {
  const { identity, bundle, incident, registrationId, photo, metadata, assertCurrent } = params;
  assertCurrent?.();
  const key = conditionDraftKey(identity, bundle, incident);
  const capturedAt = metadata?.capturedAt;
  const coords = metadata?.coordinates;
  const location = coords && capturedAt ? { ...coords, capturedAt } : null;
  const failure = crewR4CurrentConditionError(incident, location);
  if (failure || !location) throw Error(failure ?? 'gps_invalid');
  await requireCrewR4CaptureSource(identity, bundle, registrationId);
  assertCurrent?.();
  const current = await readCrewR4ConditionDraft(identity, bundle, incident, assertCurrent);
  assertCurrent?.();
  const draft: CrewR4ConditionDraft = current ?? {
    incidentId: incident.incidentId, clientResultId: incident.verificationAttemptId!, captures: [],
  };
  if (draft.pendingCapture) throw Error('crew_capture_recovery_pending');
  if (draft.captures.length >= 5) throw Error('photo_set_incomplete');
  const capture = await prepareCrewR4StoredCapture(identity, bundle, draft, registrationId, 'condition', photo.uri, location.capturedAt, coords ?? null);
  return stageCrewR4Capture(identity, bundle, key, draft, current, capture, photo.uri,
    (updated, expected) => persistCaptureDraft(identity, key, conditionDraftKind, updated, expected, assertCurrent), assertCurrent);
}

export async function removeCrewR4ConditionPhoto(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, incident: CrewR4Incident, captureOriginId: string, assertCurrent?: () => void,
) {
  const key = conditionDraftKey(identity, bundle, incident);
  const draft = await readCrewR4ConditionDraft(identity, bundle, incident, assertCurrent);
  if (!draft || !draft.captures.some(({ evidence }) => evidence.captureOriginId === captureOriginId)) throw Error('crew_work_draft_changed');
  if (draft.pendingCapture) throw Error('crew_capture_recovery_pending');
  const updated = { ...draft, captures: draft.captures.filter(({ evidence }) => evidence.captureOriginId !== captureOriginId) };
  await persistCaptureDraft(identity, key, conditionDraftKind, updated, draft, assertCurrent);
  return updated;
}

export async function readCrewR4ConditionPhotoPreview(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, incident: CrewR4Incident, captureOriginId: string,
) {
  const draft = await readCrewR4ConditionDraft(identity, bundle, incident);
  const capture = draft?.captures.find(({ evidence }) => evidence.captureOriginId === captureOriginId);
  if (!capture) throw Error('crew_signed_photo_required');
  assertConditionCapture(incident, capture);
  return readCrewR4PhotoPreview(identity, capture.vault);
}

export function crewR4WorkPhotoError(error: unknown): string {
  const code = (error as Error | undefined)?.message ?? '';
  const locationMessage = crewR4LocationErrorMessage(code);
  if (locationMessage) return locationMessage;
  switch (code) {
    case 'gps_invalid': return 'Chờ vị trí GPS có sai số từ 0–60 m rồi chụp lại.';
    case 'photo_set_incomplete': return 'Mỗi bộ cần 3–5 ảnh khác nhau. Chọn vị trí chụp khác hoặc thay ảnh mờ.';
    case 'crew_capture_time_invalid': return 'Thời gian ảnh không hợp lệ. Kiểm tra giờ thiết bị rồi thử lại.';
    case 'photo_set_locked': return 'Bộ ảnh đã khóa và không thể thay đổi.';
    case 'crew_capture_recovery_pending': return 'Có ảnh chụp đang lưu dở. Mở lại hồ sơ để phục hồi ảnh.';
    case 'offline_session_changed': return 'Kết nối mạng và mở lại bằng tài khoản đã chụp để xác nhận thiết bị.';
    case 'crew_signed_photo_terminal': return 'Máy chủ đã từ chối bản ký của ảnh. Ảnh gốc được giữ để đối soát.';
    case 'crew_before_photo_unavailable': return 'Không đọc được ảnh gốc hoặc chữ ký đã lưu. Kiểm tra bộ trước sửa trước khi tiến hành.';
    case 'crew_legacy_repair_requires_review': return 'Hồ sơ cũ đã có ảnh sau sửa. Bản gốc được giữ chỉ đọc. Báo trưởng nhóm để đối soát.';
    case 'crew_before_confirmation_required': return 'Xác nhận bộ ảnh trước sửa trước khi tiếp tục.';
    case 'crew_r4_finish_pending': return 'Chờ đối soát lệnh chốt trước khi cập nhật hồ sơ.';
    case 'crew_repair_mode_invalid': return 'Bước chụp không phù hợp với hạng mục hoặc vị trí đã giao.';
    case 'crew_repair_not_completed': return 'Xác nhận bộ ảnh trước và đánh dấu đã sửa xong trước khi chụp ảnh sau.';
    case 'fast_track_not_eligible': return 'Sửa nhanh cần số đo và danh sách kiểm tra đạt chính sách đã tải.';
    case 'normal_photo_outside': return 'Có ảnh sau sửa cách điểm giao trên 120 m. Hồ sơ vẫn được giữ trên thiết bị.';
    default: return 'Chưa thể xác nhận ảnh hiện trường. Kiểm tra dữ liệu đã tải và thiết bị đã đăng ký.';
  }
}

function lockedBeforeFileLoss(error: unknown): CrewR4IncidentReason | null {
  // Match only concrete integrity/absence results from an otherwise valid MediaVault reference.
  const reasons = (error instanceof Error ? error.message : '').split(/\r?\n/).map(line => line.trim().replace(/^(?:→\s*)?Caused by:\s*/, ''));
  if (reasons.includes('media_path_invalid')) return 'BEFORE_FILE_LOST';
  if (reasons.some(reason => [
    'media_checksum_changed', 'crew_capture_file_invalid', 'local_file_range_invalid',
    'java.io.EOFException', 'javax.crypto.AEADBadTagException', 'Tag mismatch!',
  ].includes(reason))) {
    return 'BEFORE_FILE_CORRUPTED';
  }
  return null;
}

async function verifyCrewR4CompletedBeforeLock(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, draft: CrewR4WorkDraft) {
  const { repair } = draft;
  if (repair?.mode !== 'FAST_TRACK' || !repair.beforeLock || !repair.beforeLockSubject || !repair.completedAt) return null;
  const { lockedAt, signature } = repair.beforeLock;
  if (!(Date.parse(repair.completedAt) >= Date.parse(lockedAt)) || Date.parse(repair.completedAt) > Date.now()) {
    throw Error('incident_lock_invalid');
  }
  const native = crewOfflineNative(identity);
  if (!native) throw Error('BLOCKED_NATIVE');
  const { claim, captures, signingPublicKey } = await crewR4BeforeLockClaim(identity, bundle, draft, repair.beforeLockSubject, lockedAt, false);
  if (JSON.stringify(captures.map(({ evidence }) => evidence.captureOriginId)) !== JSON.stringify(repair.beforeCaptureIds)) {
    throw Error('incident_lock_invalid');
  }
  offlineP1363(signature);
  if (!await native.verifyManifest(signingPublicKey, claim, signature)) throw Error('incident_lock_invalid');
  crewReadGuard(identity);
  return captures;
}

export async function observeCrewR4LockedBeforeLoss(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, draft: CrewR4WorkDraft,
): Promise<CrewR4IncidentReason | null> {
  crewReadGuard(identity);
  const repair = draft.repair;
  const completedAt = Date.parse(repair?.completedAt ?? '');
  if (repair?.mode !== 'FAST_TRACK' || !Number.isFinite(completedAt) || completedAt > Date.now()) return null;
  const captures = repair.beforeLock ? await verifyCrewR4CompletedBeforeLock(identity, bundle, draft) : workPhotos(draft, 'before');
  if (!captures || JSON.stringify(captures.map(({ evidence }) => evidence.captureOriginId)) !== JSON.stringify(repair.beforeCaptureIds)) {
    throw Error('incident_lock_invalid');
  }
  if (!repair.beforeLock) {
    // Historical drafts may document a locked set without a separate lock claim.
    // The existing signed captures can support a report from an already-rejected M07.
    const latest = computeSignedMaxCapturedAt(captures.map(({ evidence }) => evidence));
    const set = validateCrewPhotoSet(captures.map(({ evidence }) => ({ ...evidence, fileId: evidence.captureOriginId })), { requireGps: true });
    if (!set.ok || !latest || Date.parse(latest) > completedAt) throw Error('incident_lock_invalid');
    for (const capture of captures) {
      if (capture.clientResultId !== draft.clientResultId) throw Error('incident_lock_invalid');
      await verifyStoredCrewR4Capture(identity, bundle, capture);
    }
  }
  for (const capture of captures) {
    try {
      await assertStoredCrewR4PhotoBytes(identity, capture);
    } catch (error) {
      crewReadGuard(identity);
      const reason = lockedBeforeFileLoss(error);
      if (reason) return reason;
      throw error;
    }
  }
  return null;
}

async function admitCrewR4StoredPhoto(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, stored: StoredCapture<CapturePhase>,
  check: () => void, measure?: CrewR4UploadMeasure, acceptMissing?: () => Promise<boolean>, cancel?: boolean,
) {
  check();
  const { evidence: photo } = stored;
  const purpose = capturePurpose[stored.phase];
  const { task, snapshotId, timeAnchorId, deviceId } = bundle;
  const { projectId, taskId, assignmentId, revisionId } = task;
  let bytes: Uint8Array | null;
  let lostBefore: { sizeBytes: number; cancel: boolean } | undefined;
  const vaultStarted = Date.now();
  try {
    bytes = await readStoredCrewR4PhotoBytes(identity, stored);
  } catch (error) {
    check();
    if (!acceptMissing || !lockedBeforeFileLoss(error) || !await acceptMissing()) throw error;
    check();
    bytes = null;
    lostBefore = { sizeBytes: stored.vault.sizeBytes, cancel: cancel === true };
  }
  measure?.('vaultReadAndHash', Date.now() - vaultStarted);
  try {
    check();
    const sourceStarted = Date.now();
    const prepared = await locateSignedCapture(identity, projectId, stored);
    check();
    const receipt = await sendSignedCrewCaptureBatch(prepared, identity, { recoverOrphanedInFlight: true, assertCurrent: check });
    check();
    if (receipt.terminalItems?.some((item) => item.originId === stored.originId && item.effectId === stored.operation.effectId)) {
      throw Error('crew_signed_photo_terminal');
    }
    if (receipt.phase !== 'RECONCILED' || !receipt.verifiedItems?.some((i) =>
      i.originId === stored.originId && i.effectId === stored.operation.effectId && i.kind === 'CREW_TASK_CAPTURE')) {
      throw Error('crew_signed_photo_receipt_required');
    }
    measure?.('sourceSync', Date.now() - sourceStarted);
    const capturedAt = stored.evidence.capture?.capturedAt ?? stored.evidence.capturedAt;
    if (!capturedAt) throw Error('crew_capture_time_invalid');
    const checksumSha256 = stored.vault.checksumSha256;
    const admissionStarted = Date.now();
    const { data: admission } = await createCrewCaptureAdmissionR4(projectId, taskId, {
      assignmentId, deviceId, snapshotId, revisionId, timeAnchorId, originId: stored.originId,
      captureOriginId: photo.captureOriginId, clientResultId: stored.clientResultId, purpose, capturedAt, checksumSha256,
    }, stored.admissionKey);
    check();
    measure?.('admission', Date.now() - admissionStarted);
    if (!admission.admissionId || admission.captureOriginId !== photo.captureOriginId ||
      admission.uploadTargetId !== taskId) throw Error('crew_capture_admission_mismatch');
    return { projectId, admissionId: admission.admissionId, uploadTargetId: admission.uploadTargetId,
      captureOriginId: photo.captureOriginId, purpose, mediaType: 'image/jpeg', checksumSha256, bytes, lostBefore,
      identity, assertCurrent: check };
  } catch (error) {
    bytes?.fill(0);
    throw error;
  }
}

export type CrewR4PhotoProgress =
  | { phase: 'transferring'; percent?: number }
  | { phase: 'verifying' };

export interface CrewR4PhotoTransferProgress {
  phase: 'preparing' | 'transferring' | 'verifying';
  acknowledgedBytes: number;
  inFlightBytes?: number;
  totalBytes: number;
  totalPhotos: number;
  activePhotos: number[];
  photoProgress?: Readonly<Record<string, CrewR4PhotoProgress>>;
}

const manualPhotoUploads = new Map<string, Promise<void>>();

function manualPhotoKey(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string, captureOriginId: string) {
  return JSON.stringify([identity.actor, identity.role, identity.environment, identity.scope,
    draftId(identity, bundle, rowKey), bundle.task.version, bundle.task.revisionId, bundle.timeAnchorId,
    bundle.deviceId, captureOriginId]);
}

/** An explicit upload stages the signed source and file, without creating a result or locking the draft. */
export async function uploadCrewR4WorkPhoto(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, rowKey: string, captureOriginId: string,
  options: {
    assertCurrent: () => void;
    assertDevice: (registrationId: string) => Promise<void>;
    onProgress?: (progress: CrewR4PhotoTransferProgress) => void;
  },
) {
  const check = () => { crewReadGuard(identity); options.assertCurrent(); };
  check();
  const key = manualPhotoKey(identity, bundle, rowKey, captureOriginId);
  const existing = manualPhotoUploads.get(key);
  if (existing) {
    await existing;
    check();
    return;
  }
  const readPhoto = async (starting: boolean) => {
    check();
    const draft = await readCrewR4WorkDraft(identity, bundle, rowKey);
    check();
    const capture = draft?.captures.find(item => item.evidence.captureOriginId === captureOriginId);
    if (!draft || !capture || capture.clientResultId !== draft.clientResultId || !capture.registrationId) {
      throw Error('crew_signed_photo_required');
    }
    if (starting) assertEditableDraft(draft);
    return capture;
  };
  const pending = (async () => {
    const capture = await readPhoto(true);
    const assertSamePhoto = async () => {
      if (JSON.stringify(await readPhoto(false)) !== JSON.stringify(capture)) throw Error('crew_work_draft_changed');
      check();
    };
    await uploadCrewR4StoredPhotos([capture], check, options.onProgress, async (stored, measure) => {
      await options.assertDevice(stored.registrationId);
      check();
      await verifyStoredCrewR4Capture(identity, bundle, stored);
      await assertSamePhoto();
      return admitCrewR4StoredPhoto(identity, bundle, stored, check, measure);
    });
    await assertSamePhoto();
  })().finally(() => { manualPhotoUploads.delete(key); });
  manualPhotoUploads.set(key, pending);
  await pending;
  check();
}

export async function verifyAndUploadCrewR4WorkPhotos(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, draft: CrewR4WorkDraft, entry: M07ResultEntry,
  onProgress?: (progress: CrewR4PhotoTransferProgress) => void,
  options?: { rowKey?: string; allowLockedBeforeCancellation?: boolean; assertCurrent?: () => void },
) {
  const check = () => { crewReadGuard(identity); options?.assertCurrent?.(); };
  check();
  assertCrewR4ResultLocation(bundle, entry);
  const group = (phase: CrewR4CapturePhase) => (entry[phase] ?? []).map(photo => ({ photo, phase }));
  const captures = [...group('before'), ...group('after')].map(({ photo, phase }) => {
    const stored = draft.captures.find(c => c.evidence.captureOriginId === photo.captureOriginId);
    if (!stored || stored.clientResultId !== entry.clientResultId || stored.phase !== phase ||
      JSON.stringify(stored.evidence) !== JSON.stringify(photo)) throw Error('crew_signed_photo_required');
    return stored;
  });
  const rowKey = options?.rowKey;
  if (rowKey !== undefined) {
    const pending = captures.flatMap(({ evidence }) => {
      const upload = manualPhotoUploads.get(manualPhotoKey(identity, bundle, rowKey, evidence.captureOriginId));
      return upload ? [upload] : [];
    });
    if (pending.length) {
      onProgress?.({ phase: 'preparing', totalPhotos: captures.length,
        totalBytes: captures.reduce((sum, photo) => sum + photo.vault.sizeBytes, 0), acknowledgedBytes: 0, activePhotos: [] });
      // Both actions recover through the same M30 journal. Re-read M28/M29 for final submission.
      await Promise.allSettled(pending);
      check();
    }
  }
  let verifiedLock: ReturnType<typeof verifyCrewR4CompletedBeforeLock> | undefined;
  const acceptMissing = async (stored: StoredCapture<CapturePhase>) => {
    const subject = draft.repair?.beforeLockSubject;
    if (stored.phase !== 'before' || entry.kind !== 'FAST_TRACK' || !entry.code || entry.code === 'REPAIR_PATCH' ||
      !subject || (entry.defectId ?? null) !== subject.defectId || (entry.localDefectId ?? null) !== subject.localDefectId ||
      entry.verificationTargetId != null || JSON.stringify(entry.before?.map(photo => photo.captureOriginId)) !==
        JSON.stringify(draft.repair?.beforeCaptureIds)) return false;
    verifiedLock ??= verifyCrewR4CompletedBeforeLock(identity, bundle, draft);
    return (await verifiedLock)?.some(capture => capture === stored) === true;
  };
  return uploadCrewR4StoredPhotos(captures, check, onProgress, (stored, measure) =>
    admitCrewR4StoredPhoto(identity, bundle, stored, check, measure, () => acceptMissing(stored), options?.allowLockedBeforeCancellation));
}

export async function verifyAndUploadCrewR4ConditionPhotos(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, incident: CrewR4Incident, draft: CrewR4ConditionDraft,
  onProgress?: (progress: CrewR4PhotoTransferProgress) => void,
  assertCurrent?: () => void,
) {
  const check = () => { conditionDraftKey(identity, bundle, incident); assertCurrent?.(); };
  check();
  const persisted = await readCrewR4ConditionDraft(identity, bundle, incident, assertCurrent);
  check();
  if (!persisted || JSON.stringify(persisted) !== JSON.stringify(draft)) throw Error('crew_work_draft_changed');
  if (persisted.pendingCapture) throw Error('crew_capture_recovery_pending');
  const photos = persisted.captures.map(stored => {
    assertConditionCapture(incident, stored);
    return { ...stored.evidence, fileId: stored.evidence.captureOriginId };
  });
  const valid = validateCrewPhotoSet(photos, { requireGps: true });
  if (!valid.ok) throw Error(valid.code ?? 'photo_set_incomplete');
  return uploadCrewR4StoredPhotos(persisted.captures, check, onProgress, async (stored, measure) => {
    await verifyStoredCrewR4Capture(identity, bundle, stored);
    return admitCrewR4StoredPhoto(identity, bundle, stored, check, measure);
  });
}

async function uploadCrewR4StoredPhotos(
  captures: StoredCapture<CapturePhase>[], check: () => void,
  onProgress: ((progress: CrewR4PhotoTransferProgress) => void) | undefined,
  admit: (capture: StoredCapture<CapturePhase>, measure?: CrewR4UploadMeasure) => ReturnType<typeof admitCrewR4StoredPhoto>,
): Promise<CrewR4PhotoEvidence[]> {
  const { transferCrewR4Evidence, runCrewR4Transfers, verifyCrewR4Transfers } = await import('./crewR4EvidenceUpload');
  check();
  const photos = captures.map((capture, index) => {
    const size = capture.vault.sizeBytes;
    if (!Number.isSafeInteger(size) || size <= 0) throw Error('crew_signed_photo_required');
    return { capture, index, size };
  });
  const started = Date.now();
  const timings: Partial<Record<Parameters<CrewR4UploadMeasure>[0], { calls: number; ms: number; bytes: number }>> = {};
  let firstPutFromPreparationMs: number | undefined;
  let verificationObservedMs: number | undefined;
  const measure: CrewR4UploadMeasure | undefined = __DEV__ ? (stage, ms, bytes = 0) => {
    if (stage === 'firstPut') firstPutFromPreparationMs ??= Date.now() - started;
    const sample = timings[stage] ??= { calls: 0, ms: 0, bytes: 0 };
    sample.calls++;
    sample.ms += ms;
    sample.bytes += bytes;
  } : undefined;
  const totalBytes = photos.reduce((sum, photo) => sum + photo.size, 0);
  const acknowledged = new Map<number, number>();
  const inFlight = new Map<number, number>();
  const observedBytes = new Map<number, number>();
  const active = new Set<number>();
  const awaitingVerification = new Set<number>();
  const publish = (phase: CrewR4PhotoTransferProgress['phase']) => onProgress?.({
    phase, totalBytes, totalPhotos: photos.length,
    acknowledgedBytes: [...acknowledged.values()].reduce((sum, size) => sum + size, 0),
    inFlightBytes: [...inFlight.values()].reduce((sum, size) => sum + size, 0),
    activePhotos: [...active].sort((a, b) => a - b).map(index => index + 1),
    photoProgress: Object.fromEntries(photos.flatMap<[string, CrewR4PhotoProgress]>(({ capture, index, size }) => {
      if (!active.has(index) && !awaitingVerification.has(index)) return [];
      const bytes = Math.max(acknowledged.get(index) ?? 0, observedBytes.get(index) ?? 0);
      const progress: CrewR4PhotoProgress = awaitingVerification.has(index) || bytes >= size
        ? { phase: 'verifying' }
        : bytes ? { phase: 'transferring', percent: Math.min(99, Math.floor(100 * bytes / size)) }
          : { phase: 'transferring' };
      return [[capture.evidence.captureOriginId, progress]];
    })),
  });
  try {
    if (photos.length) publish('preparing');
    const files = await runCrewR4Transfers(photos, async ({ capture, index, size }) => {
      check();
      const input = await admit(capture, measure);
      return async () => {
        try {
          const ticket = await transferCrewR4Evidence({ ...input, measure,
            onPartStarted: () => {
              active.add(index);
              publish('transferring');
            },
            onInFlight: onProgress ? bytes => {
              const ack = acknowledged.get(index) ?? 0;
              const loaded = Math.min(bytes, size - ack);
              inFlight.set(index, loaded);
              // The PUT callback clears its provisional bytes before the part ACK is saved.
              if (loaded > 0) observedBytes.set(index, Math.max(observedBytes.get(index) ?? 0, ack + loaded));
              publish('transferring');
            } : undefined,
            onAcknowledged: bytes => {
              acknowledged.set(index, Math.min(bytes, size));
              if (bytes || active.size) publish('transferring');
            },
          });
          if (!ticket.lostBefore && (ticket.status === 'VERIFYING' || ticket.status === 'VERIFIED')) {
            awaitingVerification.add(index);
          }
          return ticket;
        } finally {
          input.bytes?.fill(0);
          inFlight.delete(index);
          active.delete(index);
          check();
          publish(active.size || photos.every(item => acknowledged.get(item.index) === item.size) ? 'transferring' : 'preparing');
        }
      };
    }, async tickets => {
      const verificationStarted = Date.now();
      if (tickets.length) publish('verifying');
      try { return await verifyCrewR4Transfers(tickets, check); }
      finally { verificationObservedMs = Date.now() - verificationStarted; }
    });
    check();
    return photos.map(({ capture }, i) => ({
      ...capture.evidence, fileId: files[i].fileId, fileVersion: files[i].fileVersion,
    }));
  } finally {
    if (measure) console.info('[Crew timing]', JSON.stringify({
      photos: photos.length, firstPutFromPreparationMs, verificationObservedMs, totalMs: Date.now() - started, timings,
    }));
  }
}
