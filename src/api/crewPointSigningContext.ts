import { type FieldTaskViewFact, isCrewResourceId } from './crewApi';
import { inspectOfflineDevice, readLocalOfflineSources } from './crewOfflineDevice';
import { openOfflineJournal } from './crewOfflineJournal';
import { validatePointSnapshot, validatePolicyPointSnapshot, type OfflinePointAuthority, type OfflinePolicyPointAuthority } from './crewOfflineWorkflow';
import { type FieldPoint, type FieldPointScope, type FieldPointPhotoPurpose } from './crewFieldRepairPoints';
import type { PointCapture } from './crewFieldPointPhotos';
import type { PointCapture as SignedCapture } from './crewOfflinePoints';
import { checkFieldPointSession, pointParentAllowed } from './crewFieldRepairPointActions';
import type { QueueIdentity } from '../offline/upload-queue';

// A snapshot is only usable for a previously read point with both versions intact.
export function matchingPointPin(authority: OfflinePointAuthority | OfflinePolicyPointAuthority, point: FieldPoint, task: FieldTaskViewFact) {
  if (authority.projectId !== point.projectId || authority.taskId !== point.parentTaskId ||
      authority.assignmentId !== point.assignmentId || authority.actorId !== point.crewId) return undefined;
  if (authority.schemaVersion === 4) return authority.points.find(p => p.id === point.id && p.state === point.state &&
    p.version === point.version && point.subjectKind === p.subjectVersion.kind && point.subjectVersion?.kind === p.subjectVersion.kind &&
    point.subjectVersion.id === p.subjectVersion.id &&
    point.subjectVersion.version === p.subjectVersion.version);
  return authority.points.find(p => p.id === point.id && p.state === point.state && p.version === point.version &&
    p.sourceVersion === point.sourceVersion && (!p.parentStartOriginId || p.parentStartOriginId === task.firstStartOriginId));
}

export async function readPointSigningContext(owner: QueueIdentity, scope: FieldPointScope, task: FieldTaskViewFact, pointId?: string) {
  checkFieldPointSession(owner);
  const journal = await openOfflineJournal(owner);
  checkFieldPointSession(owner);
  const source = await journal.readSource();
  checkFieldPointSession(owner);
  const rows = source.rows.filter(r => r.projectId === scope.projectId);
  const expectedBatchKind = scope.flowVersion === 3 ? 'signed-point-v4-policy-batch' : 'signed-point-v3-batch';
  const batches = rows.filter(r => !!pointId && r.proof.kind === expectedBatchKind && r.proof.pointId === pointId);
  if (batches.some(r => r.phase !== 'RECONCILED')) return { pending: true };
  const head = rows.filter(r => r.proof.kind === 'snapshot' && source.body(r).taskId === scope.taskId).at(-1);
  if (!head || head.phase !== 'RECONCILED' || (source.body(head).prepareFieldPoints !== true && source.body(head).prepareFieldPolicyPoints !== true) ||
      head.proof.assignmentId !== scope.assignmentId || !pointParentAllowed(task, owner, scope)) return { pending: false };
  const registrationId = source.body(head).deviceRegistrationId;
  if (!isCrewResourceId(registrationId)) return { pending: false };
  const probe = await inspectOfflineDevice(owner);
  checkFieldPointSession(owner);
  if (!probe.deviceId) return { pending: false };
  const { snapshots } = await readLocalOfflineSources(owner, scope.projectId, registrationId, probe.deviceId, source);
  checkFieldPointSession(owner);
  source.assertCurrent();
  const snapshot = snapshots.filter(s => s.taskId === scope.taskId).at(-1);
  if (!snapshot || snapshot.id !== (head.receipt as { id: string }).id || snapshot.taskVersion !== task.version ||
      batches.some(r => r.proof.snapshotId === snapshot.id)) return { pending: false };
  if ((scope.flowVersion === 3) !== (source.body(head).prepareFieldPolicyPoints === true)) return { pending: false };
  const authority = scope.flowVersion === 3
    ? validatePolicyPointSnapshot(snapshot, owner, scope.projectId)
    : validatePointSnapshot(snapshot, owner, scope.projectId);
  const signedStarts = batches.filter(row => row.phase === 'RECONCILED' && row.proof.registrationId === registrationId &&
    row.proof.taskId === scope.taskId && row.proof.assignmentId === scope.assignmentId)
    .flatMap(row => (row.proof.descriptors as { kind: string; originId: string }[])
      .filter(d => d.kind === 'POINT_START').map(d => d.originId));
  return { pending: false, authority, signedStarts, expected: { ...scope, registrationId, snapshotId: snapshot.id } };
}

export function signedPointCaptures(photos: PointCapture[], excluded: ReadonlySet<string>, purposes: FieldPointPhotoPurpose[], min: number) {
  const captures: SignedCapture[] = [];
  for (const purpose of purposes) {
    const selected = photos.filter(p => p.purpose === purpose && !excluded.has(p.id));
    if (selected.length < min || selected.length > 5) throw Error(min === 1 ? 'field_point_before_required' : 'field_point_evidence_incomplete');
    for (const photo of selected) {
      if (photo.localState === 'LOCAL_SAVING') throw Error('field_point_capture_pending');
      if (photo.localState === 'LOCAL_FAILED' || !photo.checksum || photo.upload || photo.verified ||
          (photo.mediaType !== 'image/jpeg' && photo.mediaType !== 'image/png'))
        throw Error('offline_point_media_mismatch');
      captures.push({ captureOriginId: photo.id, purpose, checksumSha256: photo.checksum, mediaType: photo.mediaType,
        sizeBytes: photo.size, capturedAt: photo.capturedAt, ...(photo.coordinates ? { facts: photo.coordinates } : {}) });
    }
  }
  return captures;
}
