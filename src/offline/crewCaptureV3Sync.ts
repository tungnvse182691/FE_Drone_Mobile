import type { QueueIdentity } from './upload-queue';
import { crewReadGuard } from '../api/crewSafetyWorkflow';
import {
  openOfflineJournal,
  sameOfflinePartition,
  type OfflineJournalRecord,
  type VerifiedOfflineItem,
} from '../api/crewOfflineJournal';
import {
  canonicalOfflineAttached,
  canonicalOfflineManifest,
  describeOfflineOperation,
  type OfflineRecord,
  type Sha256,
} from '../api/crewOfflineProtocol';
import { offlineP1363 } from '../api/crewOfflineCrypto';
import {
  dispatchOfflineIntent,
  offlineProjectPath,
  readOfflineResource,
  requireOfflineNativeAcceptance,
  validateBatch,
  validateDevice,
  validateSnapshot,
  type OfflineBatchReceipt,
  type OfflineItemReceipt,
  type SourceSnapshot,
} from '../api/crewOfflineWorkflow';
import {
  crewOfflineNative,
  deviceBinding,
  inspectOfflineDevice,
  readLocalOfflineSources,
} from '../api/crewOfflineDevice';
import { uuidv4 } from '../utils/uuid';

const PROOF_KIND = 'signed-crew-capture-v3-batch';
const inFlightV3PrepareKeys = new Set<string>();

export interface CrewCaptureTaskSource {
  projectId: string;
  taskId: string;
  assignmentId: string;
  snapshotId: string;
  taskVersion: string;
  revisionId: string;
  timeAnchorId: string;
  round: number;
  state?: string | null;
  acceptedAt?: string | null;
}

const isResourceId = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v) &&
  v !== '00000000-0000-0000-0000-000000000000';

function snapshotOperations(input: OfflineRecord[]): OfflineRecord[] {
  let budget = 100000;
  const seen = new Set<object>();
  const copy = (v: unknown, depth: number): unknown => {
    if (--budget < 0 || depth > 64) throw Error('offline_input_bound');
    if (v === null || v === undefined || ['string', 'boolean'].includes(typeof v)) return v;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw Error('offline_number_invalid');
      return v;
    }
    if (typeof v !== 'object' || seen.has(v)) throw Error('offline_input_invalid');
    seen.add(v);
    const out = Array.isArray(v)
      ? v.map((x) => copy(x, depth + 1))
      : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x, depth + 1)]));
    seen.delete(v);
    return out;
  };
  return copy(input, 0) as OfflineRecord[];
}

function validateTaskSourceAgainstOperation(
  projectId: string,
  op: OfflineRecord,
  snapshot: SourceSnapshot,
  explicitSource?: CrewCaptureTaskSource,
): void {
  const capture = op.crewCapture as Record<string, unknown> | undefined;
  const snapBody = (snapshot.snapshot ?? null) as Record<string, unknown> | null;
  if (!capture || !snapBody) throw Error('offline_capture_v3_source_invalid');

  // If explicit source is supplied, it must agree with both projectId and verified local snapshot.
  if (explicitSource) {
    if (
      explicitSource.projectId !== projectId ||
      explicitSource.taskId !== snapshot.taskId ||
      explicitSource.assignmentId !== snapshot.assignmentId ||
      explicitSource.snapshotId !== snapshot.id ||
      explicitSource.taskVersion !== snapshot.taskVersion
    ) {
      throw Error('offline_capture_v3_source_invalid');
    }
  }

  const revisionId = explicitSource?.revisionId ?? (typeof snapBody.revisionId === 'string' ? snapBody.revisionId : null);
  const timeAnchorId = explicitSource?.timeAnchorId ?? (typeof snapBody.timeAnchorId === 'string' ? snapBody.timeAnchorId : null);
  const round = explicitSource?.round ?? (typeof snapBody.round === 'number' ? snapBody.round : null);
  const state = explicitSource?.state !== undefined ? explicitSource.state : (typeof snapBody.state === 'string' ? snapBody.state : null);
  const acceptedAt = explicitSource?.acceptedAt !== undefined ? explicitSource.acceptedAt : (typeof snapBody.acceptedAt === 'string' ? snapBody.acceptedAt : null);

  if (
    !isResourceId(revisionId) ||
    !isResourceId(timeAnchorId) ||
    typeof round !== 'number' ||
    !Number.isSafeInteger(round) ||
    round < 1 ||
    capture.revisionId !== revisionId ||
    capture.timeAnchorId !== timeAnchorId ||
    capture.round !== round
  ) {
    throw Error('offline_capture_v3_source_invalid');
  }

  // If snapshot body also carries revisionId/timeAnchorId/round, explicitSource cannot override them.
  if (typeof snapBody.revisionId === 'string' && snapBody.revisionId !== revisionId) {
    throw Error('offline_capture_v3_source_invalid');
  }
  if (typeof snapBody.timeAnchorId === 'string' && snapBody.timeAnchorId !== timeAnchorId) {
    throw Error('offline_capture_v3_source_invalid');
  }
  if (typeof snapBody.round === 'number' && snapBody.round !== round) {
    throw Error('offline_capture_v3_source_invalid');
  }

  if (state !== null && state !== 'ACCEPTED') {
    throw Error('offline_capture_v3_source_invalid');
  }
  if (acceptedAt !== null) {
    const acceptedMs = Date.parse(acceptedAt);
    const capturedMs = Date.parse(String(capture.capturedAt ?? ''));
    if (!Number.isFinite(acceptedMs) || !Number.isFinite(capturedMs) || capturedMs < acceptedMs) {
      throw Error('offline_capture_v3_source_invalid');
    }
  }
}

function sourceCaptureDescriptors(record: OfflineJournalRecord): {
  descriptors: OfflineRecord[];
  operationsByOrigin: Map<string, OfflineRecord>;
} {
  if (
    record.proof.kind !== PROOF_KIND ||
    record.path !== `${offlineProjectPath(record.projectId)}/sync`
  ) {
    throw Error('offline_capture_v3_source_required');
  }
  const expected = record.proof.descriptors as OfflineRecord[];
  const body = JSON.parse(record.body) as { operations?: OfflineRecord[] };
  const operations = body.operations;
  if (
    !Array.isArray(expected) ||
    !Array.isArray(operations) ||
    expected.length < 1 ||
    expected.length !== operations.length ||
    new Set(expected.map((d) => d.originId)).size !== expected.length
  ) {
    throw Error('offline_capture_v3_source_invalid');
  }
  const operationsByOrigin = new Map<string, OfflineRecord>();
  for (const d of expected) {
    const o = operations.find((v) => v.originId === d.originId);
    if (
      !o ||
      o.schemaVersion !== 3 ||
      o.kind !== 'CREW_TASK_CAPTURE' ||
      d.kind !== 'CREW_TASK_CAPTURE' ||
      o.originalActorId !== record.identity.actor ||
      !isResourceId(o.sourceDeviceId) ||
      !isResourceId(d.effectId) ||
      ['originId', 'effectId', 'kind', 'taskId', 'assignmentId', 'snapshotId'].some((k) => d[k] !== o[k])
    ) {
      throw Error('offline_capture_v3_source_invalid');
    }
    operationsByOrigin.set(String(d.originId), o);
  }
  return { descriptors: expected, operationsByOrigin };
}

function isDurableV3Item(
  item: OfflineItemReceipt | undefined,
  descriptor: OfflineRecord,
  operation: OfflineRecord,
): item is OfflineItemReceipt {
  if (!item) return false;
  const capture = operation.crewCapture as { captureOriginId?: string; clientResultId?: string } | undefined;
  const outcome = item.outcome as { captureOriginId?: string; clientResultId?: string } | null | undefined;
  return (
    item.originId === descriptor.originId &&
    item.kind === 'CREW_TASK_CAPTURE' &&
    item.effectId === descriptor.effectId &&
    isResourceId(item.canonicalOriginId) &&
    item.durableAcknowledgment === true &&
    (item.state === 'COMMITTED' || item.state === 'REPLAYED') &&
    Number.isFinite(Date.parse(item.serverReceivedAt)) &&
    !!capture &&
    !!outcome &&
    outcome.captureOriginId === capture.captureOriginId &&
    outcome.clientResultId === capture.clientResultId
  );
}

function toVerifiedObservation(item: OfflineItemReceipt, serverBatchId: string): VerifiedOfflineItem {
  return {
    originId: item.originId,
    effectId: item.effectId!,
    canonicalOriginId: item.canonicalOriginId!,
    kind: item.kind,
    state: item.state,
    serverReceivedAt: item.serverReceivedAt,
    serverBatchId,
  };
}

/**
 * Dedicated R4 v3 signed capture batch preparation.
 * Strictly isolated from legacy FIELD/REPAIR/FastTrack P1 whitelist in crewSignedSync.ts.
 * Verifies device, snapshot, assignment, revision, timeAnchor, round, and session BEFORE signing,
 * and enforces duplicate originId/captureOriginId atomically inside SQLite's exclusive transaction.
 */
export async function prepareSignedCrewCaptureBatch(
  identity: QueueIdentity,
  projectId: string,
  registrationId: string,
  input: OfflineRecord[],
  sha: Sha256,
  taskSource?: CrewCaptureTaskSource,
): Promise<OfflineJournalRecord> {
  const offlineNative = crewOfflineNative(identity);
  crewReadGuard(identity);
  if (!offlineNative || !Array.isArray(input) || input.length < 1 || input.length > 1000) {
    throw Error('offline_capture_v3_source_invalid');
  }
  const operations = snapshotOperations(input);

  // Build in-flight double-tap guard keys; SQLite BEGIN IMMEDIATE remains the durable atomic gate.
  const lockKeys: string[] = [];
  for (const op of operations) {
    const oid = String(op.originId ?? '');
    const cid = String((op.crewCapture as { captureOriginId?: unknown } | undefined)?.captureOriginId ?? '');
    if (oid) lockKeys.push(`${identity.partition}:${projectId}:o:${oid}`);
    if (cid) lockKeys.push(`${identity.partition}:${projectId}:c:${cid}`);
  }
  if (lockKeys.some((k) => inFlightV3PrepareKeys.has(k))) {
    throw Error('offline_capture_v3_duplicate_pending');
  }
  lockKeys.forEach((k) => inFlightV3PrepareKeys.add(k));

  try {
    const probe = await inspectOfflineDevice(identity);
    await requireOfflineNativeAcceptance(identity, probe.capability);
    crewReadGuard(identity);
    if (!probe.deviceId) throw Error('BLOCKED_NATIVE');

    const local = await readLocalOfflineSources(identity, projectId, registrationId, probe.deviceId);
    crewReadGuard(identity);
    const device = local.device;
    validateDevice(device, identity, registrationId, probe.deviceId);
    const binding = deviceBinding(identity, probe.deviceId);
    const keys = await offlineNative.publicKeys(binding);
    crewReadGuard(identity);
    if (keys.signingPublicKey !== device.signingPublicKey || keys.encryptionPublicKey !== device.encryptionPublicKey) {
      throw Error('offline_key_mismatch');
    }

    const descriptors: OfflineRecord[] = [];
    const nextCaptureOrigins = new Set<string>();
    const nextOriginIds = new Set<string>();

    for (const op of operations) {
      if (
        op.schemaVersion !== 3 ||
        op.kind !== 'CREW_TASK_CAPTURE' ||
        op.originalActorId !== identity.actor ||
        op.sourceDeviceId !== probe.deviceId
      ) {
        throw Error('offline_capture_v3_source_invalid');
      }
      const snapshot = local.snapshots.find((s) => s.id === op.snapshotId);
      if (!snapshot) throw Error('offline_verified_snapshot_not_downloaded');
      validateSnapshot(snapshot, identity, {
        id: String(op.snapshotId),
        taskId: String(op.taskId),
        assignmentId: String(op.assignmentId),
        deviceRegistrationId: registrationId,
        taskVersion: String(op.taskVersion),
      });
      validateTaskSourceAgainstOperation(projectId, op, snapshot, taskSource);

      const desc = await describeOfflineOperation(op, sha);
      crewReadGuard(identity);
      const captureOriginId = String((op.crewCapture as { captureOriginId?: unknown }).captureOriginId ?? '');
      if (nextOriginIds.has(String(desc.originId)) || nextCaptureOrigins.has(captureOriginId)) {
        throw Error('offline_capture_v3_source_invalid');
      }
      nextOriginIds.add(String(desc.originId));
      nextCaptureOrigins.add(captureOriginId);
      descriptors.push(desc);
    }

    const journal = await openOfflineJournal(identity);
    const batchId = uuidv4();
    const manifest = canonicalOfflineManifest(projectId, batchId, registrationId, descriptors);
    const signature = await offlineNative.signManifest(binding, manifest);
    crewReadGuard(identity);
    offlineP1363(signature);
    if (!(await offlineNative.verifyManifest(device.signingPublicKey, manifest, signature))) {
      throw Error('offline_signature_self_verify_failed');
    }
    crewReadGuard(identity);
    const body = await canonicalOfflineAttached(batchId, registrationId, operations, signature, sha);
    crewReadGuard(identity);

    return await journal.prepare({
      id: uuidv4(),
      identity,
      projectId,
      path: `${offlineProjectPath(projectId)}/sync`,
      key: uuidv4(),
      body,
      proof: {
        kind: PROOF_KIND,
        sourceBatchId: batchId,
        registrationId,
        deviceId: probe.deviceId,
        manifest,
        descriptors,
      },
    });
  } finally {
    lockKeys.forEach((k) => inFlightV3PrepareKeys.delete(k));
  }
}

/**
 * Reconciles a RECEIVED v3 CREW_TASK_CAPTURE batch via GET /projects/{projectId}/offline/batches/{batchId}.
 * Matches BE OfflineWorkflowRepository.Transfer.cs (batch-get) and OfflineWorkflowRepository.CrewCaptures.cs.
 */
export async function reconcileSignedCrewCaptureBatch(
  record: OfflineJournalRecord,
  authority: QueueIdentity = record.identity,
): Promise<OfflineJournalRecord> {
  if (authority !== record.identity && !sameOfflinePartition(record.identity, authority)) {
    throw Error('offline_session_changed');
  }
  crewReadGuard(authority);
  if (record.phase !== 'RECEIVED') throw Error('offline_capture_v3_receipt_required');
  const { descriptors, operationsByOrigin } = sourceCaptureDescriptors(record);
  const received = record.receipt as OfflineBatchReceipt;
  validateBatch(received);

  const readback = await readOfflineResource<OfflineBatchReceipt>(
    authority,
    record.projectId,
    'batches',
    received.batchId,
  );
  crewReadGuard(authority);
  validateBatch(readback);
  if (
    readback.batchId !== received.batchId ||
    readback.items.length !== descriptors.length ||
    received.items.length !== descriptors.length
  ) {
    throw Error('offline_capture_v3_readback_mismatch');
  }

  const journal = await openOfflineJournal(authority);
  let next = record;
  let verifiedCount = 0;

  for (const d of descriptors) {
    const op = operationsByOrigin.get(String(d.originId))!;
    const a = received.items.find((i) => i.originId === d.originId);
    const b = readback.items.find((i) => i.originId === d.originId);
    if (!isDurableV3Item(a, d, op) || !isDurableV3Item(b, d, op) || a.canonicalOriginId !== b.canonicalOriginId) {
      throw Error('offline_capture_v3_readback_mismatch');
    }
    next = await journal.checkpoint(next, [toVerifiedObservation(b, received.batchId)]);
    verifiedCount += 1;
  }

  return verifiedCount === descriptors.length ? journal.transition(next, 'RECONCILED', readback) : next;
}

/**
 * Dispatches exact durable v3 bytes + Idempotency-Key and reconciles via batch readback.
 * Timeout/503/network loss preserves UNKNOWN_OUTCOME and exact bytes for idempotent replay.
 */
export async function sendSignedCrewCaptureBatch(
  record: OfflineJournalRecord,
  authority: QueueIdentity = record.identity,
): Promise<OfflineJournalRecord> {
  if (authority !== record.identity && !sameOfflinePartition(record.identity, authority)) {
    throw Error('offline_session_changed');
  }
  crewReadGuard(authority);
  sourceCaptureDescriptors(record);

  const journal = await openOfflineJournal(authority);
  const rows = await journal.list();
  crewReadGuard(authority);
  const regId = String(record.proof.registrationId ?? '');
  if (rows.some((r) => r.projectId === record.projectId && r.proof.kind === 'revocation' && r.proof.registrationId === regId)) {
    throw Error('offline_device_revocation_requires_online_check');
  }

  let current = rows.find((r) => r.id === record.id);
  if (
    !current ||
    current.body !== record.body ||
    current.key !== record.key ||
    current.path !== record.path ||
    JSON.stringify(current.proof) !== JSON.stringify(record.proof)
  ) {
    throw Error('offline_capture_v3_source_changed');
  }

  if (current.phase === 'RECONCILED') return current;
  if (current.phase === 'RECEIVED') return reconcileSignedCrewCaptureBatch(current, authority);
  if (current.phase === 'IN_FLIGHT') {
    current = await journal.transition(current, 'UNKNOWN_OUTCOME');
  }
  if (current.phase !== 'PREPARED' && current.phase !== 'UNKNOWN_OUTCOME') {
    throw Error('offline_capture_v3_phase_invalid');
  }

  const received = await dispatchOfflineIntent(current, authority);
  crewReadGuard(authority);
  return reconcileSignedCrewCaptureBatch(received, authority);
}
