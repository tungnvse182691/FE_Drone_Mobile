import { isCrewResourceId, type FieldTaskViewFact } from './crewApi';
import { crewAssignmentEndRevision, hasCrewAssignmentEnded } from './crewAssignmentAuthority';
import { checkFieldPointSession, fieldPointDraftId, pointParentAllowed, readFieldPointHistory, readFieldPointSource,
  readPointDraft, validateFieldPoint, writePointDraft, type FieldPointScope } from './crewFieldRepairPointActions';
import { matchingPointPin, readPointSigningContext } from './crewPointSigningContext';
import type { OfflinePointAuthority, OfflinePolicyPointAuthority, SourceSnapshot } from './crewOfflineWorkflow';
import { generateChecksum } from '../offline/checksum';
import type { QueueIdentity } from '../offline/upload-queue';

const kind = 'crew_field_point_signed_cache_v1';
type History = Awaited<ReturnType<typeof readFieldPointHistory>>;
type Detail = History & { source: Awaited<ReturnType<typeof readFieldPointSource>> | null };
type Index = { binding: string; points: { id: string; checksum: string }[] };
const listeners = new Set<() => void>();
export function subscribePointHistoryCache(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function requireCache(condition: unknown): asserts condition {
  if (!condition) throw Error('field_point_snapshot_changed');
}
async function current(owner: QueueIdentity, scope: FieldPointScope, task: FieldTaskViewFact) {
  checkFieldPointSession(owner);
  requireCache(pointParentAllowed(task, owner, scope));
  const revision = crewAssignmentEndRevision(owner, scope.projectId, scope.taskId);
  const guard = () => {
    checkFieldPointSession(owner);
    requireCache(revision === crewAssignmentEndRevision(owner, scope.projectId, scope.taskId));
  };
  requireCache(!await hasCrewAssignmentEnded(owner, scope.projectId, scope.taskId)); guard();
  const { authority, expected } = await readPointSigningContext(owner, scope, task); guard();
  if (!authority || !expected) return undefined;
  const binding = JSON.stringify([owner.partition, owner.scope, owner.actor, owner.environment, scope.projectId,
    scope.taskId, scope.assignmentId, task.version, task.firstStartOriginId, task.mode, expected.registrationId, expected.snapshotId]);
  const key = (id: string) => fieldPointDraftId(owner, scope, kind, id);
  return { authority, guard, binding, key };
}
function validate(detail: Detail, owner: QueueIdentity, scope: FieldPointScope, task: FieldTaskViewFact,
  authority: OfflinePointAuthority | OfflinePolicyPointAuthority, id: string) {
  const { source, point, entries } = detail;
  validateFieldPoint(point, owner, scope, id);
  requireCache(matchingPointPin(authority, point, task));
  const assignedPolicy = authority.schemaVersion === 4 && point.subjectKind === 'ASSIGNED_DEFECT';
  if (assignedPolicy) {
    requireCache(source === null && point.sourceVersion === null && point.sourceState === null);
  } else {
    if (!source) throw Error('field_point_snapshot_changed');
    requireCache(source.id === id && source.crewId === owner.actor &&
      source.parentTaskId === scope.taskId && source.parentAssignmentId === scope.assignmentId && source.projectId === scope.projectId &&
      source.version === point.sourceVersion && source.state === point.sourceState && Array.isArray(source.reasonCodes));
  }
  for (const history of [entries, source?.history ?? []]) {
    requireCache(Array.isArray(history) && new Set(history.map(e => e.id)).size === history.length);
    for (const e of history) requireCache(isCrewResourceId(e.id) && isCrewResourceId(e.actorId) && typeof e.kind === 'string' &&
      e.payload && typeof e.payload === 'object' && Array.isArray(e.reasonCodes) && e.reasonCodes.every(code => typeof code === 'string'));
  }
  requireCache(entries.every(e => isCrewResourceId(e.originId) && Array.isArray(e.photos)));
}
// Cache only fields rendered or needed to establish signed dependencies. No arbitrary transport payloads.
function projectDetail({ point, source, entries }: Detail): Detail {
  const { id, projectId, parentTaskId, assignmentId, crewId, state, sourceState, version, sourceVersion, flowVersion,
    subjectKind, subjectVersion, assignmentMode, policySetId, policySetRevisionId, evaluation, measurement, normalReferral,
    startOriginId, finishOriginId, latestAssessmentId, latestSubmissionId, startedAt, finishedAt, windowExpiresAt, executionTimeBasis } = point;
  const claimedStartedAt = (point as {claimedStartedAt?: string}).claimedStartedAt;
  const cachedPoint = { id, projectId, parentTaskId, assignmentId, crewId, state, sourceState, version, sourceVersion,
    flowVersion, subjectKind, subjectVersion, assignmentMode, policySetId, policySetRevisionId, evaluation, measurement, normalReferral,
    startOriginId, finishOriginId, latestAssessmentId, latestSubmissionId, startedAt, finishedAt, windowExpiresAt, executionTimeBasis, claimedStartedAt };
  const payload = (value: Record<string, unknown>) => Object.fromEntries(Object.entries(value).filter(([key, v]) =>
    ['reason','dependencyId','decision','submissionId','description','defectTypeCode','observedAt','severity'].includes(key) &&
    (typeof v === 'string' || typeof v === 'number')));
  return { point: cachedPoint, entries: entries.map(({ id, originId, actorId, kind, photos, reasonCodes, payload: data }) =>
    ({ id, originId, actorId, kind, reasonCodes, payload: {
      ...payload(data), ...(kind === 'ASSESSMENT' && isCrewResourceId((data.source as { grantId?: string } | null)?.grantId)
        ? { source: { grantId: (data.source as { grantId: string }).grantId } } : {}),
    }, photos: photos.map(({ fileId, captureOriginId, purpose,
      checksumSha256, fileVersion, capturedAt }) => ({ fileId, captureOriginId, purpose, checksumSha256, fileVersion, capturedAt })) })),
    source: source ? { id, projectId, parentTaskId, parentAssignmentId: assignmentId, crewId, state: source.state, version: source.version,
      createdAt: source.createdAt, reasonCodes: source.reasonCodes, defectId: source.defectId, repair: null,
      history: source.history.map(({ id, kind, actorId, reasonCodes, payload: data }) => ({ id, kind, actorId, reasonCodes, payload: payload(data) })) } : null };
}

/** Explicit download only. Publish the index after all pinned histories are verified. */
export async function downloadPointHistoryCache(owner: QueueIdentity, scope: FieldPointScope, task: FieldTaskViewFact,
  snapshot: SourceSnapshot): Promise<number> {
  const ctx = await current(owner, scope, task);
  requireCache(ctx && ctx.authority.snapshotId === snapshot.id && snapshot.taskVersion === task.version &&
    snapshot.assignmentId === scope.assignmentId && snapshot.taskId === scope.taskId && snapshot.originalActorId === owner.actor &&
    snapshot.deviceRegistrationId === ctx.authority.deviceRegistrationId);
  const { authority, binding, guard, key } = ctx;
  const points: Index['points'] = [];
  for (const { id } of authority.points) {
    guard();
    const history = await readFieldPointHistory(owner, scope, id);
    const source = scope.flowVersion === 3 && history.point.subjectKind === 'ASSIGNED_DEFECT'
      ? null : await readFieldPointSource(owner, scope, id);
    guard();
    const raw = { ...history, source };
    validate(raw, owner, scope, task, authority, id);
    const detail = projectDetail(raw);
    const checksum = await generateChecksum(JSON.stringify([binding, detail])); guard();
    await writePointDraft(owner, key(id), kind, { binding, detail }); guard();
    points.push({ id, checksum });
  }
  requireCache((await current(owner, scope, task))?.binding === binding); guard();
  await writePointDraft(owner, key('index'), kind, { binding, points }); guard();
  for (const refresh of listeners) refresh();
  return points.length;
}

export async function readPointHistoryCache(owner: QueueIdentity, scope: FieldPointScope, task: FieldTaskViewFact, pointId?: string) {
  const ctx = await current(owner, scope, task);
  if (!ctx) return { points: [] };
  const { authority, binding, guard, key } = ctx;
  const index = await readPointDraft<Index>(owner, key('index')); guard();
  if (index?.binding !== binding) return { points: [] };
  requireCache(Array.isArray(index.points) && index.points.length === authority.points.length &&
    authority.points.every((p, i) => index.points[i]?.id === p.id));
  if (!pointId) return { points: authority.points };
  const pin = index.points.find(p => p.id === pointId);
  requireCache(pin);
  const stored = await readPointDraft<{ binding: string; detail: Detail }>(owner, key(pointId)); guard();
  requireCache(stored?.binding === binding && await generateChecksum(JSON.stringify([binding, stored.detail])) === pin.checksum);
  guard();
  validate(stored.detail, owner, scope, task, authority, pointId);
  const context = await readPointSigningContext(owner, scope, task, pointId); guard();
  requireCache(context.authority?.snapshotId === authority.snapshotId && !context.pending);
  return { points: authority.points, detail: stored.detail };
}
