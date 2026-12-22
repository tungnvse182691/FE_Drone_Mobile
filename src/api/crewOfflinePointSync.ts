import { generateChecksum } from '../offline/checksum';
import type { QueueIdentity } from '../offline/upload-queue';
import { uuidv4 } from '../utils/uuid';
import { getFieldInspectionTaskDetailReal, isCrewResourceId, validateCrewTaskDetail } from './crewApi';
import { crewAssignmentEndRevision, hasCrewAssignmentEnded } from './crewAssignmentAuthority';
import { validateAdmissionSource } from './crewOfflineAdmission';
import { offlineP1363 } from './crewOfflineCrypto';
import { crewOfflineNative, deviceBinding, inspectOfflineDevice, readLocalOfflineSources } from './crewOfflineDevice';
import { openOfflineJournal, sameOfflinePartition, type OfflineJournalRecord, type TerminalOfflineItem } from './crewOfflineJournal';
import { buildPointManifest, type PointIntent } from './crewOfflinePoints';
import { checkPointMedia, resumePointMedia } from './crewOfflinePointMedia';
import { dispatchOfflineIntent, offlineProjectPath, readOfflineResource, requireOfflineNativeAcceptance,
  validateBatch, type OfflineBatchReceipt, type OfflineItemReceipt } from './crewOfflineWorkflow';
import { crewReadGuard } from './crewSafetyWorkflow';

const kind = 'signed-point-v3-batch';
const policyKind = 'signed-point-v4-policy-batch';
const sending = new Set<string>();
type Source = { projectId: string; taskId: string; assignmentId: string; snapshotId: string; registrationId: string };
function assertPoint(value: unknown): asserts value {
  if (!value) throw Error('offline_point_source_mismatch');
}

// Only reconciled local receipts supply the snapshot and signing keys. UI IDs are assertions.
async function localSource(identity: QueueIdentity, expected: Source, sourceBatchId: string) {
  crewReadGuard(identity);
  const { projectId, taskId, registrationId, assignmentId, snapshotId } = expected;
  const revision = crewAssignmentEndRevision(identity, projectId, taskId);
  const guard = () => {
    crewReadGuard(identity);
    if (revision !== crewAssignmentEndRevision(identity, projectId, taskId)) throw Error('field_assignment_reassigned');
  };
  if (await hasCrewAssignmentEnded(identity, projectId, taskId)) throw Error('field_assignment_reassigned');
  guard();
  const probe = await inspectOfflineDevice(identity); guard();
  await requireOfflineNativeAcceptance(identity, probe.capability); guard();
  const native = crewOfflineNative(identity), deviceId = probe.deviceId;
  if (!deviceId || !native) throw Error('BLOCKED_NATIVE');
  const journal = await openOfflineJournal(identity); guard();
  const source = await journal.readSource(); guard();
  const { device, snapshots } = await readLocalOfflineSources(identity, projectId, registrationId, deviceId, source); guard();
  const snapshot = snapshots.filter(s => s.taskId === taskId).at(-1);
  assertPoint(snapshot && snapshot.id === snapshotId && snapshot.assignmentId === assignmentId);
  const head = source.rows.filter(r => r.projectId === projectId && r.proof.kind === 'snapshot' && source.body(r).taskId === taskId).at(-1);
  assertPoint(head && head.phase === 'RECONCILED' && (source.body(head).prepareFieldPoints === true || source.body(head).prepareFieldPolicyPoints === true) &&
    (head.receipt as { id: string }).id === snapshot.id);
  const binding = deviceBinding(identity, deviceId);
  const keys = await native.publicKeys(binding); guard(); source.assertCurrent();
  assertPoint(keys.signingPublicKey === device.signingPublicKey && keys.encryptionPublicKey === device.encryptionPublicKey);
  const build = (intents: PointIntent[]) => buildPointManifest({ identity, projectId, registrationId, deviceId, snapshot, sourceBatchId }, intents,
    async text => { guard(); const hash = await generateChecksum(text); guard(); return hash; });
  const protocolKind = (snapshot.snapshot as { fieldPolicyPointAuthority?: unknown }).fieldPolicyPointAuthority != null ? policyKind : kind;
  return { build, native, binding, keys, deviceId, journal, source, guard, snapshot, protocolKind };
}

export async function prepareSignedPointBatch(owner: QueueIdentity, expected: Source, input: PointIntent[]) {
  const identity = { ...owner }, scope = { ...expected };
  crewReadGuard(identity);
  const intents: PointIntent[] = JSON.parse(JSON.stringify(input, (_, value) => {
    if (typeof value === 'number' && !Number.isFinite(value)) throw Error('offline_point_protocol_invalid');
    return value;
  }));
  const sourceBatchId = uuidv4();
  const { build, native, keys, binding, deviceId, journal, source, guard, snapshot, protocolKind } = await localSource(identity, scope, sourceBatchId);
  guard();
  const packet = await build(intents); guard();
  const vaultRefs = await checkPointMedia(identity, scope, intents); guard(); source.assertCurrent();
  const signature = await native.signManifest(binding, packet.manifest); guard(); offlineP1363(signature);
  assertPoint(await native.verifyManifest(keys.signingPublicKey, packet.manifest, signature)); guard(); source.assertCurrent();
  const pointId = intents[0].pointId;
  const result = await journal.prepare({ id: uuidv4(), identity, projectId: scope.projectId,
    path: offlineProjectPath(scope.projectId) + '/sync', key: uuidv4(), body: packet.attach(signature),
    proof: { kind: protocolKind, taskId: scope.taskId, assignmentId: scope.assignmentId, snapshotId: scope.snapshotId,
      registrationId: scope.registrationId, deviceId, sourceBatchId, pointId, snapshotHash: snapshot.contentHash,
      vaultRefs, manifest: packet.manifest, descriptors: packet.descriptors } }, async tx => {
    if (await hasCrewAssignmentEnded(identity, scope.projectId, scope.taskId, tx)) throw Error('field_assignment_reassigned');
    guard();
    const online = await tx.getAllAsync<{ id: string; payload: string }>(
      'SELECT id,payload FROM local_draft WHERE kind=?', 'crew_field_point_online_command');
    guard();
    if (online.some(({ id, payload }) => {
      const [partition, , project, task, assignment] = JSON.parse(id);
      if (partition !== identity.partition || project !== scope.projectId || task !== scope.taskId || assignment !== scope.assignmentId) return false;
      const saved = JSON.parse(payload);
      return saved.phase === 'UNKNOWN_OUTCOME' && (saved.command.pointId === pointId ||
        (intents[0].action === 'record' && saved.command.action === 'record'));
    })) throw Error('offline_online_command_reconciliation_required');
    return () => { guard(); source.assertCurrent(); };
  });
  guard(); return result;
}

export async function listSignedPointBatches(identity: QueueIdentity, projectId: string, taskId: string, assignmentId: string) {
  crewReadGuard(identity);
  const rows = await (await openOfflineJournal(identity)).list(); crewReadGuard(identity);
  return rows.filter(row => [kind, policyKind].includes(String(row.proof.kind)) && row.projectId === projectId && row.proof.taskId === taskId &&
    row.proof.assignmentId === assignmentId && sameOfflinePartition(row.identity, identity) && row.phase !== 'RECONCILED');
}

function receiptOf(record: OfflineJournalRecord) {
  const post = record.receipt as OfflineBatchReceipt;
  validateBatch(post);
  const descriptors = record.proof.descriptors as {originId: string; kind: string}[];
  assertPoint(!post.fastTrackOfflineIntake && post.items.length === descriptors.length &&
    descriptors.every(d => post.items.some(i => i.originId === d.originId && i.kind === d.kind)));
  return post;
}
const terminal = (state: string): state is TerminalOfflineItem['state'] => ['STALE_SNAPSHOT', 'CONFLICT', 'REJECTED'].includes(state);

/** Explicit retry uses only stored bytes. An interrupted IN_FLIGHT row requires explicit recovery. */
export async function sendSignedPointBatch(owner: QueueIdentity, intentId: string, recoverInterrupted = false) {
  const identity = { ...owner };
  crewReadGuard(identity);
  assertPoint(isCrewResourceId(intentId));
  if (sending.has(intentId)) throw Error('offline_point_sync_busy');
  sending.add(intentId);
  try {
    const rows = await (await openOfflineJournal(identity)).list(); crewReadGuard(identity);
    const row = rows.find(r => r.id === intentId);
    assertPoint(row && [kind, policyKind].includes(String(row.proof.kind)) && sameOfflinePartition(row.identity, identity));
    if (row.phase === 'RECONCILED' || row.terminalItems?.length) return row;
    const { projectId, proof } = row;
    const taskId = String(proof.taskId), assignmentId = String(proof.assignmentId);
    const { build, native, keys, guard, journal, snapshot } = await localSource(identity, { projectId, taskId, assignmentId,
      snapshotId: String(proof.snapshotId), registrationId: String(proof.registrationId) }, String(proof.sourceBatchId));
    guard();
    const body = JSON.parse(row.body);
    const packet = await build(body.operations.map((op: { point: PointIntent }) => op.point)); guard();
    offlineP1363(body.signature);
    assertPoint(proof.snapshotHash === snapshot.contentHash && packet.manifest === proof.manifest &&
      JSON.stringify(proof.descriptors) === JSON.stringify(packet.descriptors) && packet.attach(body.signature) === row.body &&
      await native.verifyManifest(keys.signingPublicKey, packet.manifest, body.signature)); guard();
    const check = async () => {
      guard();
      const detail = await getFieldInspectionTaskDetailReal(projectId, taskId); guard();
      validateCrewTaskDetail(detail.data, detail.etag, projectId, taskId, identity.actor);
      assertPoint(detail.data.assignmentId === assignmentId && detail.data.assignedToUserId === identity.actor &&
        ['InProgress', 'SupplementRequired'].includes(detail.data.status ?? ''));
      const current = await journal.list(); guard();
      assertPoint(!current.some(r => r.projectId === projectId && r.proof.kind === 'revocation' && r.proof.registrationId === proof.registrationId));
    };
    let record: OfflineJournalRecord = row;
    let observed = (record.receipt as OfflineBatchReceipt | undefined)?.batchId;
    if (record.phase === 'IN_FLIGHT' || record.phase === 'UNKNOWN_OUTCOME') {
      if (record.phase === 'IN_FLIGHT' && !recoverInterrupted) throw Error('offline_point_sync_busy');
      let rejected = false, missing = false;
      for (const d of packet.descriptors) {
        let fresh: OfflineItemReceipt;
        try { fresh = await readOfflineResource(identity, projectId, 'origins', d.originId); }
        catch (e) {
          guard();
          if (!observed && !record.receipt && (e as {response?: {status?: number}})?.response?.status === 404) {
            missing = true;
            continue;
          }
          throw e;
        }
        guard();
        assertPoint(!missing && fresh.originId === d.originId && fresh.kind === d.kind && fresh.admission && isCrewResourceId(fresh.admission.batchId));
        observed ??= fresh.admission.batchId;
        if (terminal(fresh.state)) {
          assertPoint(fresh.admission.batchId === observed && fresh.admission.sourceBatchId === proof.sourceBatchId &&
            fresh.admission.originalActorId === identity.actor && fresh.admission.currentImporterId === identity.actor &&
            fresh.admission.sourceDeviceRegistrationId === proof.registrationId && fresh.admission.grantId === null);
          rejected = true;
          continue;
        }
        validateAdmissionSource({ ...record, receipt: { batchId: observed } }, fresh);
      }
      if (record.phase === 'IN_FLIGHT') record = await journal.transition(record, 'UNKNOWN_OUTCOME');
      guard();
      if (rejected && observed) {
        // Never replay a known terminal command. GET cannot supply a missing POINT canonical ACK.
        const batch = await readOfflineResource<OfflineBatchReceipt>(identity, projectId, 'batches', observed); guard();
        validateBatch(batch);
        assertPoint(batch.batchId === observed && batch.items.some(i => terminal(i.state)));
        receiptOf({ ...record, receipt: batch });
        record = await journal.transition(record, 'RECEIVED', batch); guard();
      }
    }
    // A combined chain may need one admission round per media-bearing predecessor.
    for (let round = 0; round <= packet.operations.length + 1; round++) {
      guard();
      if (record.phase !== 'RECEIVED') {
        assertPoint(['PREPARED', 'UNKNOWN_OUTCOME'].includes(record.phase));
        record = await dispatchOfflineIntent(record, identity, check); guard();
      }
      const post = receiptOf(record);
      assertPoint(!observed || observed === post.batchId); observed = post.batchId;
      const rejected = post.items.filter(i => terminal(i.state));
      if (!rejected.length || post.items.every(i => !i.durableAcknowledgment || i.canonicalOriginId === i.originId)) {
        const verified = await packet.readback(post, undefined, true); guard();
        if (verified.length) record = await journal.checkpoint(record, verified);
        guard();
        if (verified.length === packet.operations.length) return await journal.transition(record, 'RECONCILED');
      }
      if (rejected.length) {
        const batch = await readOfflineResource<OfflineBatchReceipt>(identity, projectId, 'batches', post.batchId); guard();
        validateBatch(batch); assertPoint(batch.batchId === post.batchId);
        for (const item of rejected) {
          const current = await readOfflineResource<OfflineItemReceipt>(identity, projectId, 'origins', item.originId); guard();
          assertPoint(terminal(item.state) && !item.durableAcknowledgment && isCrewResourceId(item.admission?.id) &&
            [item, batch.items.find(i => i.originId === item.originId), current].every(i =>
            i && i.originId === item.originId && i.kind === item.kind && i.state === item.state && i.code === item.code &&
            i.durableAcknowledgment === false && i.serverReceivedAt === item.serverReceivedAt && i.admission?.status === i.state &&
            i.admission.batchId === post.batchId && i.admission.sourceBatchId === proof.sourceBatchId &&
            i.admission.id === item.admission?.id && i.admission.originId === i.originId &&
            i.admission.taskId === taskId && i.admission.assignmentId === assignmentId && i.admission.projectId === projectId &&
            i.admission.snapshotId === proof.snapshotId &&
            i.admission.originalActorId === identity.actor && i.admission.currentImporterId === identity.actor &&
            i.admission.grantId === null && i.admission.sourceDeviceRegistrationId === proof.registrationId));
          record = await journal.checkpointTerminal(record, { originId: item.originId, state: item.state, kind: item.kind,
            code: item.code, serverReceivedAt: item.serverReceivedAt, serverBatchId: post.batchId }); guard();
        }
        return record;
      }
      assertPoint(post.items.every(i => i.durableAcknowledgment || (i.state === 'PENDING_DEPENDENCY' &&
        ['dependency_not_committed','evidence_upload_required','evidence_verification_pending'].includes(i.code ?? ''))));
      const pending = post.items.find(i => !i.durableAcknowledgment && i.code !== 'dependency_not_committed');
      if (!pending || round === packet.operations.length + 1) return record;
      await check();
      const ready = await resumePointMedia(identity, record, pending, check, recoverInterrupted); guard();
      if (!ready) return record;
      record = await dispatchOfflineIntent(record, identity, check); guard();
      assertPoint(receiptOf(record).batchId === post.batchId);
    }
    return record;
  } finally { sending.delete(intentId); }
}
