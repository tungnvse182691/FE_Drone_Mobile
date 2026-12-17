import type { QueueIdentity } from './upload-queue';
import { crewReadGuard } from '../api/crewSafetyWorkflow';
import {
  openOfflineJournal,
  sameOfflinePartition,
  type CrewR4VerifiedSource,
  type OfflineJournalRecord,
  type TerminalOfflineItem,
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
  type OfflineBatchReceipt,
  type OfflineItemReceipt,
} from '../api/crewOfflineWorkflow';
import {
  crewOfflineNative,
  deviceBinding,
  inspectOfflineDevice,
  readCrewR4OfflineSource,
} from '../api/crewOfflineDevice';
import { uuidv4 } from '../utils/uuid';

const PROOF_KIND = 'signed-crew-capture-v3-batch';
const DEFAULT_EPOCH_MS = Date.parse('0001-01-01T00:00:00Z');
const inFlightV3PrepareKeys = new Set<string>();
const inFlightV3SendKeys = new Set<string>();

export interface CrewCaptureExpectedSource {
  projectId?: string;
  taskId?: string;
  assignmentId?: string;
  snapshotId?: string;
  taskVersion?: string;
  revisionId?: string;
  timeAnchorId?: string;
  round?: number;
  state?: string | null;
  acceptedAt?: string | null;
}

export interface SendCrewCaptureBatchOptions {
  /**
   * Explicitly recover an orphaned IN_FLIGHT row after process death / restart.
   * Default false: an active IN_FLIGHT row is NEVER auto-flipped to UNKNOWN_OUTCOME.
   */
  recoverOrphanedInFlight?: boolean;
  assertCurrent?: () => void;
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

/**
 * Verified persisted R4 M05 source is the ONLY authority for state, acceptedAt, round, revisionId,
 * timeAnchorId, snapshotId, assignmentId, and taskVersion.
 * Caller-supplied expectedSource can ONLY assert equality and can NEVER override verified fields.
 */
function validateVerifiedR4SourceAgainstOperation(
  projectId: string,
  registrationId: string,
  deviceId: string,
  op: OfflineRecord,
  verified: CrewR4VerifiedSource,
  expectedSource?: CrewCaptureExpectedSource,
): void {
  const capture = op.crewCapture as Record<string, unknown> | undefined;
  if (!capture) throw Error('offline_capture_v3_source_invalid');

  // 1. Authoritative checks purely on verified SQLite R4 source (never overridable)
  if (verified.state !== 'ACCEPTED') {
    throw Error('offline_capture_v3_task_not_accepted');
  }
  if (verified.acceptedAt === null || !Number.isFinite(Date.parse(verified.acceptedAt)) || Date.parse(verified.acceptedAt) <= DEFAULT_EPOCH_MS) {
    throw Error('offline_capture_v3_accepted_at_required');
  }
  const capturedMs = Date.parse(String(capture.capturedAt ?? ''));
  if (!Number.isFinite(capturedMs) || capturedMs < Date.parse(verified.acceptedAt)) {
    throw Error('offline_capture_v3_captured_before_accept');
  }
  if (
    verified.projectId !== projectId ||
    verified.taskId !== op.taskId ||
    verified.assignmentId !== op.assignmentId ||
    verified.snapshotId !== op.snapshotId ||
    verified.taskVersion !== op.taskVersion ||
    verified.deviceRegistrationId !== registrationId ||
    verified.deviceId !== deviceId ||
    verified.revisionId !== capture.revisionId ||
    verified.timeAnchorId !== capture.timeAnchorId ||
    verified.round !== capture.round
  ) {
    throw Error('offline_capture_v3_source_invalid');
  }

  // 2. If caller passes expectedSource, assert strict equality only (never override verified source)
  if (expectedSource) {
    if (
      (expectedSource.projectId !== undefined && expectedSource.projectId !== verified.projectId) ||
      (expectedSource.taskId !== undefined && expectedSource.taskId !== verified.taskId) ||
      (expectedSource.assignmentId !== undefined && expectedSource.assignmentId !== verified.assignmentId) ||
      (expectedSource.snapshotId !== undefined && expectedSource.snapshotId !== verified.snapshotId) ||
      (expectedSource.taskVersion !== undefined && expectedSource.taskVersion !== verified.taskVersion) ||
      (expectedSource.revisionId !== undefined && expectedSource.revisionId !== verified.revisionId) ||
      (expectedSource.timeAnchorId !== undefined && expectedSource.timeAnchorId !== verified.timeAnchorId) ||
      (expectedSource.round !== undefined && expectedSource.round !== verified.round) ||
      (expectedSource.state !== undefined && expectedSource.state !== verified.state) ||
      (expectedSource.acceptedAt !== undefined && expectedSource.acceptedAt !== verified.acceptedAt)
    ) {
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
): boolean {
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

function isUncommittedV3Item(item: OfflineItemReceipt, descriptor: OfflineRecord): boolean {
  return item.originId === descriptor.originId && item.kind === descriptor.kind &&
    (item.effectId === null || item.effectId === descriptor.effectId) &&
    item.canonicalOriginId === null && item.durableAcknowledgment === false &&
    Number.isFinite(Date.parse(item.serverReceivedAt));
}

function v3TerminalState(state: string): state is TerminalOfflineItem['state'] {
  return state === 'REJECTED' || state === 'CONFLICT' || state === 'STALE_SNAPSHOT';
}

/**
 * Dedicated R4 v3 signed capture batch preparation.
 * Uses ONLY persisted R4 device registration + M05 bundle source (ZERO P1 FieldInspectionTasks dependency).
 * Enforces verified state === 'ACCEPTED', non-null acceptedAt, capturedAt >= acceptedAt BEFORE signing,
 * and serializes duplicate originId/captureOriginId atomically inside SQLite's exclusive transaction.
 */
export async function prepareSignedCrewCaptureBatch(
  identity: QueueIdentity,
  projectId: string,
  registrationId: string,
  input: OfflineRecord[],
  sha: Sha256,
  expectedSource?: CrewCaptureExpectedSource,
): Promise<OfflineJournalRecord> {
  const offlineNative = crewOfflineNative(identity);
  crewReadGuard(identity);
  if (!offlineNative || !Array.isArray(input) || input.length < 1 || input.length > 1000) {
    throw Error('offline_capture_v3_source_invalid');
  }
  const operations = snapshotOperations(input);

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

    const binding = deviceBinding(identity, probe.deviceId);
    const keys = await offlineNative.publicKeys(binding);
    crewReadGuard(identity);

    const descriptors: OfflineRecord[] = [];
    const nextCaptureOrigins = new Set<string>();
    const nextOriginIds = new Set<string>();
    let verifiedDevice: Awaited<ReturnType<typeof readCrewR4OfflineSource>>['device'] | null = null;

    for (const op of operations) {
      if (
        op.schemaVersion !== 3 ||
        op.kind !== 'CREW_TASK_CAPTURE' ||
        op.originalActorId !== identity.actor ||
        op.sourceDeviceId !== probe.deviceId ||
        !isResourceId(op.taskId)
      ) {
        throw Error('offline_capture_v3_source_invalid');
      }

      const { device, source } = await readCrewR4OfflineSource(
        identity,
        projectId,
        op.taskId,
        registrationId,
        probe.deviceId,
      );
      crewReadGuard(identity);
      validateDevice(device, identity, registrationId, probe.deviceId);
      if (keys.signingPublicKey !== device.signingPublicKey || keys.encryptionPublicKey !== device.encryptionPublicKey) {
        throw Error('offline_key_mismatch');
      }
      verifiedDevice = device;

      validateVerifiedR4SourceAgainstOperation(projectId, registrationId, probe.deviceId, op, source, expectedSource);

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

    if (!verifiedDevice) throw Error('offline_capture_v3_source_invalid');

    const journal = await openOfflineJournal(identity);
    const batchId = uuidv4();
    const manifest = canonicalOfflineManifest(projectId, batchId, registrationId, descriptors);
    const signature = await offlineNative.signManifest(binding, manifest);
    crewReadGuard(identity);
    offlineP1363(signature);
    if (!(await offlineNative.verifyManifest(verifiedDevice.signingPublicKey, manifest, signature))) {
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
  assertCurrent?: () => void,
): Promise<OfflineJournalRecord> {
  if (authority !== record.identity && !sameOfflinePartition(record.identity, authority)) {
    throw Error('offline_session_changed');
  }
  crewReadGuard(authority);
  if (record.phase !== 'RECEIVED') throw Error('offline_capture_v3_receipt_required');
  const { descriptors, operationsByOrigin } = sourceCaptureDescriptors(record);
  const received = record.receipt as OfflineBatchReceipt;
  validateBatch(received);

  assertCurrent?.();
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
  let resolvedCount = 0;

  for (const d of descriptors) {
    const op = operationsByOrigin.get(String(d.originId))!;
    const a = received.items.find((i) => i.originId === d.originId);
    const b = readback.items.find((i) => i.originId === d.originId);
    if (!a || !b) throw Error('offline_capture_v3_readback_mismatch');
    const wasPending = a.state === 'PENDING_DEPENDENCY' && isUncommittedV3Item(a, d);
    if (isDurableV3Item(b, d, op)) {
      if (!wasPending && (!isDurableV3Item(a, d, op) || a.canonicalOriginId !== b.canonicalOriginId)) {
        throw Error('offline_capture_v3_readback_mismatch');
      }
      next = await journal.checkpoint(next, [toVerifiedObservation(b, received.batchId)]);
    } else {
      if (!isUncommittedV3Item(a, d) || !isUncommittedV3Item(b, d)) {
        throw Error('offline_capture_v3_readback_mismatch');
      }
      if (wasPending && b.state === 'PENDING_DEPENDENCY') continue;
      if (!v3TerminalState(b.state) || (!wasPending && (a.state !== b.state || a.code !== b.code))) {
        throw Error('offline_capture_v3_readback_mismatch');
      }
      assertCurrent?.();
      const origin = await readOfflineResource<OfflineItemReceipt>(authority, record.projectId, 'origins', String(d.originId));
      crewReadGuard(authority);
      if (!origin || !isUncommittedV3Item(origin, d) || origin.state !== b.state || origin.code !== b.code ||
        Date.parse(origin.serverReceivedAt) !== Date.parse(b.serverReceivedAt) ||
        (origin.admission && origin.admission.batchId !== received.batchId)) {
        throw Error('offline_origin_readback_mismatch');
      }
      next = await journal.checkpointTerminal(next, {
        originId: b.originId, kind: b.kind, effectId: String(d.effectId), serverBatchId: received.batchId,
        state: b.state, code: b.code, serverReceivedAt: b.serverReceivedAt,
      });
    }
    resolvedCount += 1;
  }

  // Batch reconciliation can include terminal refusals. Only verifiedItems authorize evidence admission.
  return resolvedCount === descriptors.length ? journal.transition(next, 'RECONCILED', readback) : next;
}

/**
 * Dispatches exact durable v3 bytes + Idempotency-Key and reconciles via batch readback.
 * - Prevents concurrent overlapping sends on the same batch (strictly 1 HTTP POST).
 * - Never auto-flips an active IN_FLIGHT row to UNKNOWN_OUTCOME without explicit recoverOrphanedInFlight.
 */
export async function sendSignedCrewCaptureBatch(
  record: OfflineJournalRecord,
  authority: QueueIdentity = record.identity,
  options: SendCrewCaptureBatchOptions = {},
): Promise<OfflineJournalRecord> {
  if (authority !== record.identity && !sameOfflinePartition(record.identity, authority)) {
    throw Error('offline_session_changed');
  }
  crewReadGuard(authority);
  options.assertCurrent?.();
  sourceCaptureDescriptors(record);

  const sendKey = `${authority.partition}:${record.projectId}:${record.id}`;
  if (inFlightV3SendKeys.has(sendKey)) {
    throw Error('offline_capture_v3_send_in_progress');
  }
  inFlightV3SendKeys.add(sendKey);

  try {
    const journal = await openOfflineJournal(authority);
    const rows = await journal.list();
    crewReadGuard(authority);
    options.assertCurrent?.();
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
    if (current.phase === 'RECEIVED') return await reconcileSignedCrewCaptureBatch(current, authority, options.assertCurrent);
    if (current.phase === 'IN_FLIGHT') {
      if (options.recoverOrphanedInFlight !== true) {
        throw Error('offline_capture_v3_in_flight_active');
      }
      current = await journal.transition(current, 'UNKNOWN_OUTCOME');
    }
    if (current.phase !== 'PREPARED' && current.phase !== 'UNKNOWN_OUTCOME') {
      throw Error('offline_capture_v3_phase_invalid');
    }

    options.assertCurrent?.();
    const received = await dispatchOfflineIntent(current, authority, undefined, undefined, options.assertCurrent);
    crewReadGuard(authority);
    return await reconcileSignedCrewCaptureBatch(received, authority, options.assertCurrent);
  } finally {
    inFlightV3SendKeys.delete(sendKey);
  }
}
