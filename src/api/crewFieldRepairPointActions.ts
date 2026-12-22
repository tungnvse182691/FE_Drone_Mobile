import { apiClient } from './client';
import { isCrewResourceId, isRepairItemVersion, type FieldTaskViewFact } from './crewApi';
import { activeDiscoveryGrant, type Discovery, type DiscoveryGrant } from './crewFieldDiscovery';
import { getDraft, getDraftsByKind, initDatabase, openDatabase, saveDraft } from '../offline/database';
import { openOfflineJournal } from './crewOfflineJournal';
import { sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { uuidv4 } from '../utils/uuid';

import { listFieldPointGrants, fieldPointParentPath, readFieldPoint, readFieldPointHistory, validateFieldPoint,
  type FieldPoint, type FieldPointEntry, type FieldPointPhoto, type FieldPointPhotoPurpose, type FieldPointScope } from './crewFieldRepairPoints';
import { getFieldInspectionTaskDetailReal, validateCrewTaskDetail } from './crewApi';
export { validateFieldPoint, listFieldPointGrants, listFieldPoints, readFieldPoint, readFieldPointHistory } from './crewFieldRepairPoints';
export type { FieldPoint, FieldPointScope, FieldPointPhoto, FieldPointPhotoPurpose } from './crewFieldRepairPoints';

export function canRecordAssignedPoint(mode: string | null, points: readonly {
  subjectKind?: string | null; subjectVersion?: { kind: string } | null;
}[]) {
  return mode !== 'NORMAL' && points.every(p => (p.subjectKind ?? p.subjectVersion?.kind) === 'DISCOVERED_SOURCE');
}

type AssessmentEvidence = Pick<FieldPointEntry, 'id' | 'reasonCodes'>;

export function needsPolicyMeasurement(point: FieldPoint, assessment: AssessmentEvidence) {
  // READY can carry reasons against repair while the measurements are ready for PM.
  return point.evaluation?.measurementReadiness === 'NEEDS_SUPPLEMENT' ||
    (point.evaluation?.measurementReadiness !== 'READY' && assessment.reasonCodes.length > 0);
}

function eligibleOnlinePoint(point: FieldPoint) {
  // Coverage is offline-only. Only an acknowledged START permits execution.
  return point.flowVersion === 3 && point.state === 'ASSESSED' && point.assignmentMode === 'POLICY_CONDITIONAL_REPAIR' &&
    !point.startedAt && !point.startOriginId && point.executionTimeBasis === 'NOT_STARTED' &&
    isCrewResourceId(point.latestAssessmentId) &&
    point.evaluation?.measurementReadiness === 'READY' && point.evaluation.fastTrackDisposition === 'ELIGIBLE' &&
    point.evaluation.executionAdmission === 'NOT_GRANTED_UNTIL_START' &&
    (point.evaluation.reasonCodes ?? []).every(code => code === 'FIELD_COVERAGE_UNVERIFIED');
}

export function canRequestOnlineStart(point: FieldPoint, assessment: AssessmentEvidence) {
  return eligibleOnlinePoint(point) && point.latestAssessmentId === assessment.id &&
    assessment.reasonCodes.every(code => code === 'FIELD_COVERAGE_UNVERIFIED');
}

export function canReferPoint(point: FieldPoint) {
  return point.flowVersion === 3 && ['ASSESSED', 'NORMAL_REFERRED'].includes(point.state) &&
    !point.startOriginId && !point.startedAt && point.executionTimeBasis === 'NOT_STARTED' &&
    isCrewResourceId(point.latestAssessmentId) && !!point.subjectVersion &&
    point.normalReferral?.assessmentId !== point.latestAssessmentId &&
    point.evaluation?.measurementReadiness === 'READY' &&
    ['NORMAL_CANDIDATE', 'ELIGIBLE'].includes(point.evaluation.fastTrackDisposition ?? '');
}

export function pointParentAllowed(task: FieldTaskViewFact, owner: QueueIdentity, scope: FieldPointScope) {
  return [scope.projectId, scope.taskId, owner.actor].every(isCrewResourceId) &&
    owner.role === 'REPAIR_CREW' && task.assignedToUserId === owner.actor && task.id === scope.taskId &&
    task.projectId === scope.projectId && task.assignmentId === scope.assignmentId && isCrewResourceId(task.assignmentId) &&
    (task.mode === 'CONDITIONAL_FT' || task.mode === 'NORMAL' ||
      (task.mode === 'MEASURE_ONLY' && !task.repairContext && !task.fieldDiscoveryId && task.sourceKind !== 'FIELD_OBSERVATION' &&
        ['PreMeasurement', 'Verification'].includes(task.purpose ?? ''))) && isCrewResourceId(task.firstStartOriginId) &&
    (task.status === 'InProgress' || task.status === 'SupplementRequired');
}

export async function readPointParent(owner: QueueIdentity, scope: FieldPointScope) {
  checkFieldPointSession(owner);
  const result = await getFieldInspectionTaskDetailReal(scope.projectId, scope.taskId);
  checkFieldPointSession(owner);
  validateCrewTaskDetail(result.data, result.etag, scope.projectId, scope.taskId, owner.actor);
  if (!pointParentAllowed(result.data, owner, scope)) throw Error('field_point_parent_locked');
  return result;
}

export type FieldPointAction = 'source-submissions' | 'assessments' | 'starts' | 'finishes' | 'submissions' | 'incidents' | 'normal-referrals' | 'reviews' | 'final-confirmation' | 'stop-orders' | 'dispositions';
type Command = {
  action: FieldPointAction | 'record'; pointId: string; key: string; ifMatch: string;
  body: Record<string, unknown>;
};
interface CommandRow { phase: 'UNKNOWN_OUTCOME' | 'CONFIRMED' | 'REJECTED'; command: Command }
interface ActionReceipt { point: FieldPoint; entryId: string; reasonCodes: string[] }
type PointSource = Omit<Discovery, 'history'> & {
  history: (Discovery['history'][number] & { actorId: string; reasonCodes: string[] })[];
};
interface SourcePhoto {
  fileId: string; checksumSha256: string; capturedAt: string | null;
  longitude: number | null; latitude: number | null;
}
const journalKind = 'crew_field_point_online_command';
const inFlight = new Set<string>();
const actionKind = {
  assessments: 'ASSESSMENT', starts: 'START', finishes: 'FINISH', submissions: 'SUBMISSION', incidents: 'INCIDENT',
  'normal-referrals': 'NORMAL_REFERRAL',
  reviews: 'REVIEWED', 'final-confirmation': 'FINAL_CONFIRMED', 'stop-orders': 'STOP_ORDER', dispositions: 'DISPOSITION',
};
const actionState = {
  assessments: 'ASSESSED', starts: 'IN_PROGRESS', finishes: 'FINISHED', submissions: 'PENDING_REVIEW', incidents: 'INCIDENT_REVIEW',
  'normal-referrals': 'NORMAL_REFERRED',
  reviews: null, 'final-confirmation': 'CONFIRMED', 'stop-orders': 'INCIDENT_REVIEW', dispositions: 'INCIDENT_REVIEW',
};
const published = ['PENDING_PM', 'KEEP_NEW', 'LINK_EXISTING'];

export function checkFieldPointSession(owner: QueueIdentity) {
  if (owner.role !== 'REPAIR_CREW' || !sameQueueIdentity(owner)) throw Error('field_point_session_changed');
}

function projectPath(scope: FieldPointScope) {
  if (![scope.projectId, scope.taskId, scope.assignmentId].every(isCrewResourceId)) throw Error('field_point_lineage_invalid');
  return `/projects/${scope.projectId}`;
}

const pointsPath = (scope: FieldPointScope) => `${projectPath(scope)}/field-repair-points`;
function pointPath(scope: FieldPointScope, id: string) {
  if (!isCrewResourceId(id)) throw Error('field_point_lineage_invalid');
  return `${pointsPath(scope)}/${id}`;
}

export function fieldPointDraftId(owner: QueueIdentity, scope: FieldPointScope, kind: string, slot: string) {
  projectPath(scope);
  return JSON.stringify([owner.partition, owner.scope, scope.projectId, scope.taskId, scope.assignmentId, kind, slot]);
}

export async function readPointDraft<T>(owner: QueueIdentity, id: string) {
  checkFieldPointSession(owner);
  const db = openDatabase();
  await initDatabase(db);
  checkFieldPointSession(owner);
  const result = await getDraft<T>(db, id);
  checkFieldPointSession(owner);
  return result;
}

export async function writePointDraft(owner: QueueIdentity, id: string, kind: string, value: Record<string, unknown>) {
  checkFieldPointSession(owner);
  const db = openDatabase();
  await initDatabase(db);
  checkFieldPointSession(owner);
  await saveDraft(db, id, kind, value);
  checkFieldPointSession(owner);
}

export function currentFieldPointGrant(grant: DiscoveryGrant, task: FieldTaskViewFact, now: number) {
  return activeDiscoveryGrant(grant, now) && grant.scope.routeVersionId === task.routeVersionId &&
    (!task.segmentSetId || grant.scope.segmentSetId === task.segmentSetId) &&
    grant.scope.layoutRevisionId === task.layoutRevisionId && !task.slabId && !grant.scope.slabId &&
    now < Date.parse(task.dueAt ?? '');
}

export function pointEvidenceSet(photos: readonly FieldPointPhoto[], counts: FieldPointPhotoPurpose[]) {
  if (counts.some(kind => {
    const count = photos.filter(photo => photo.purpose === kind).length;
    return count < 3 || count > 5;
  }) || photos.some(photo => !counts.includes(photo.purpose) || !isCrewResourceId(photo.fileId) ||
    !isCrewResourceId(photo.captureOriginId) || !isRepairItemVersion(photo.fileVersion) ||
    !/^[a-f0-9]{64}$/.test(photo.checksumSha256)) ||
    [photos.map(photo => photo.fileId), photos.map(photo => photo.captureOriginId), photos.map(photo => photo.checksumSha256)]
      .some(values => new Set(values).size !== values.length)) throw Error('field_point_evidence_incomplete');
  return photos;
}

export const fieldPointSourceEditable = (point: FieldPoint) => typeof point.sourceState === 'string' && ['DRAFT', 'SUPPLEMENT_REQUIRED'].includes(point.sourceState);
export const fieldPointSourcePublished = (point: FieldPoint) => typeof point.sourceState === 'string' && published.includes(point.sourceState);
export const fieldPointWindowOpen = (point: FieldPoint, now: number) => now < Date.parse(point.windowExpiresAt ?? '');
export const fieldPointFinishAllowed = (point: Pick<FieldPoint, 'state' | 'startedAt'>,
  start: Pick<FieldPointEntry, 'originId'> | undefined) =>
  point.state === 'IN_PROGRESS' && !!point.startedAt && !!start?.originId;

export function fieldPointResultLabel(point: Pick<FieldPoint, 'state' | 'latestSubmissionId'>, history: FieldPointEntry[]) {
  if (point.state === 'CONFIRMED') return 'Đã nghiệm thu';
  if (point.state === 'PENDING_REVIEW' && history.some(entry =>
      entry.kind === 'REVIEWED' && entry.payload.decision === 'ACCEPT' && entry.payload.submissionId === point.latestSubmissionId))
    return 'Quản lý đã chấp nhận · chờ nghiệm thu';
  return ({
    RECORDED: 'Đã tạo điểm', ASSESSED: 'Đã kiểm tra điều kiện', IN_PROGRESS: 'Đang sửa',
    FINISHED: 'Đã kết thúc sửa', PENDING_REVIEW: 'Chờ xem xét kết quả', SUPPLEMENT_REQUIRED: 'Cần bổ sung kết quả',
    INCIDENT_REVIEW: 'Đã dừng · chờ xử lý', NORMAL_REQUIRED: 'Chờ phân công sửa chữa', SOURCE_REJECTED: 'Nguồn đã bị từ chối',
  } as Record<string, string>)[point.state] ?? 'Chưa xác định trạng thái';
}

export function pointFailureStatus(error: unknown) {
  return (error as { response?: { status?: number } } | null)?.response?.status;
}

function validateSource(data: PointSource, etag: unknown, owner: QueueIdentity, scope: FieldPointScope, id: string) {
  if (data?.id !== id || data.projectId !== scope.projectId || data.crewId !== owner.actor ||
      data.parentTaskId !== scope.taskId || data.parentAssignmentId !== scope.assignmentId ||
      !isRepairItemVersion(data.version) || etag !== `"${data.version}"` || !Array.isArray(data.history))
    throw Error('field_point_lineage_invalid');
  return data;
}

export async function readFieldPointSource(owner: QueueIdentity, scope: FieldPointScope, id: string) {
  pointPath(scope, id);
  checkFieldPointSession(owner);
  const response = await apiClient.get<PointSource>(`${projectPath(scope)}/field-observations/${id}`);
  checkFieldPointSession(owner);
  return validateSource(response.data, response.headers.etag, owner, scope, id);
}

function isSourcePhoto(value: unknown): value is SourcePhoto {
  const photo = value as Partial<SourcePhoto> | null;
  if (!photo || !isCrewResourceId(photo.fileId) || typeof photo.checksumSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(photo.checksumSha256) ||
      (photo.capturedAt !== null && !(typeof photo.capturedAt === 'string' && Number.isFinite(Date.parse(photo.capturedAt))))) return false;
  const { longitude, latitude } = photo;
  return (longitude === null && latitude === null) || (typeof longitude === 'number' &&
    typeof latitude === 'number' && Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90);
}

export function fieldPointSourceEvidence(source: PointSource, actorId: string, selected: SourcePhoto[], excluded: ReadonlySet<string>) {
  const prior = source.state === 'SUPPLEMENT_REQUIRED' ? source.history.findLast(entry =>
    entry.kind === 'SUBMISSION' && entry.actorId === actorId)?.payload.evidence : null;
  const evidence = new Map(selected.map(photo => [photo.fileId, photo]));
  if (Array.isArray(prior)) {
    for (const photo of prior) {
      if (!isSourcePhoto(photo)) throw Error('field_point_lineage_invalid');
      if (!excluded.has(photo.fileId) && !evidence.has(photo.fileId)) evidence.set(photo.fileId, photo);
    }
  }
  return [...evidence.values()];
}

const sameIntent = (actual: unknown, expected: unknown): boolean => {
  if (actual === expected) return true;
  if (!actual || !expected || typeof actual !== 'object' || typeof expected !== 'object') return false;
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length &&
    expected.every((value, index) => sameIntent(actual[index], value));
  return !Array.isArray(actual) && Object.entries(expected).every(([key, value]) => {
    const received = (actual as Record<string, unknown>)[key];
    if (key === 'observedAt' || key === 'capturedAt') {
      if (typeof received === 'string' && typeof value === 'string') return Date.parse(received) === Date.parse(value);
    }
    return sameIntent(received, value);
  });
};

function sourceHasReceipt(source: PointSource, owner: QueueIdentity, command: Command) {
  return source.history.some(entry => entry.kind === 'SUBMISSION' && entry.actorId === owner.actor &&
    entry.payload?.originId === command.body.originId && sameIntent(entry.payload, command.body));
}

async function reconcile(owner: QueueIdentity, scope: FieldPointScope, command: Command) {
  if (command.action === 'record') {
    await readFieldPoint(owner, scope, command.pointId);
    return true;
  }
  if (command.action === 'source-submissions') {
    const source = await readFieldPointSource(owner, scope, command.pointId);
    return sourceHasReceipt(source, owner, command);
  }
  const kind = actionKind[command.action as keyof typeof actionKind];
  const history = await readFieldPointHistory(owner, scope, command.pointId);
  return history.entries.some(entry => {
    if (entry.originId !== command.body.originId || entry.actorId !== owner.actor || entry.kind !== kind) return false;
    // PolicyAssessmentStored projects the input as facts + photos. The origin belongs to the entry.
    if (scope.flowVersion === 3 && command.action === 'assessments') {
      return command.body.source == null && !!command.body.policyFacts && Array.isArray(command.body.photos) &&
        sameIntent(entry.payload.facts, command.body.policyFacts) && sameIntent(entry.payload.photos, command.body.photos);
    }
    return sameIntent(entry.payload, command.body);
  });
}

async function pendingCommand(owner: QueueIdentity, scope: FieldPointScope, slot: string, tx?: ReturnType<typeof openDatabase>) {
  checkFieldPointSession(owner);
  const db = tx ?? openDatabase();
  if (!tx) await initDatabase(db);
  checkFieldPointSession(owner);
  const rows = await getDraftsByKind<CommandRow>(db, journalKind);
  checkFieldPointSession(owner);
  const matches = rows.filter(({ id, payload }) => {
    if (payload.phase !== 'UNKNOWN_OUTCOME') return false;
    const [partition, session, project, task, assignment, kind, target] = JSON.parse(id);
    return partition === owner.partition && !!session && project === scope.projectId && task === scope.taskId &&
      assignment === scope.assignmentId && kind === journalKind && target === slot;
  });
  if (matches.length > 1) throw Error('field_point_pending');
  return matches[0];
}

export async function fieldPointPending(owner: QueueIdentity, scope: FieldPointScope, slot: string) {
  return !!await pendingCommand(owner, scope, slot);
}

async function authorizeCommand(owner: QueueIdentity, scope: FieldPointScope, command: Command) {
  const { data: task } = await readPointParent(owner, scope);
  checkFieldPointSession(owner);
  if (command.action === 'record') return;
  if (command.action === 'source-submissions') {
    if (task.mode === 'MEASURE_ONLY' && command.body.grantId != null) throw Error('field_point_parent_locked');
    return;
  }
  if (task.mode === 'MEASURE_ONLY' && scope.flowVersion !== 3) throw Error('field_point_parent_locked');
  if (command.action === 'normal-referrals') {
    const subject = command.body.subjectVersion as { kind?: unknown; id?: unknown; version?: unknown } | undefined;
    // R2 referral is a policy-point operation. NORMAL parents are valid when
    // the server created the point under the current policy authority.
    if (scope.flowVersion !== 3) throw Error('field_point_parent_locked');
    const current = await readFieldPointHistory(owner, scope, command.pointId);
    checkFieldPointSession(owner);
    const p = current.point;
    if (!canReferPoint(p) || command.ifMatch !== `"${p.version}"` || command.body.assessmentId !== p.latestAssessmentId ||
        subject?.id !== p.subjectVersion?.id || subject?.kind !== p.subjectVersion?.kind ||
        subject?.version !== p.subjectVersion?.version) throw Error('field_point_parent_locked');
    if (!isCrewResourceId(command.body.assessmentId) || !subject || typeof subject.kind !== 'string' ||
        !isCrewResourceId(subject.id) || typeof subject.version !== 'string' || !subject.version.trim())
      throw Error('field_point_lineage_invalid');
    return;
  }
  if (command.action === 'incidents') {
    const { reason, startOriginId, photos } = command.body;
    if (!isCrewResourceId(startOriginId) || typeof reason !== 'string' || !reason.trim() || reason.length > 1000 ||
        !Array.isArray(photos) || photos.length > 5) throw Error('field_point_lineage_invalid');
  }
  if (command.action !== 'starts') return;
  const { point, entries } = await readFieldPointHistory(owner, scope, command.pointId);
  checkFieldPointSession(owner);
  const assessment = entries.find(entry => entry.id === point.latestAssessmentId && entry.actorId === owner.actor && entry.kind === 'ASSESSMENT');
  const policyFlow = scope.flowVersion === 3 && ['MEASURE_ONLY', 'POLICY_CONDITIONAL_REPAIR'].includes(point.assignmentMode ?? '');
  // The parent task mode is legacy metadata. R2 admission is decided per
  // point, so a MEASURE_ONLY parent must not block a conditional point that
  // the server admitted for repair.
  if (task.mode === 'MEASURE_ONLY' && !policyFlow && command.action === 'starts')
    throw Error('field_point_parent_locked');
  if (!assessment || (!policyFlow && assessment.reasonCodes.length) || assessment.id !== command.body.dependencyId ||
      point.state !== 'ASSESSED' || (!policyFlow && !fieldPointSourcePublished(point)) || command.ifMatch !== `"${point.version}"` ||
      point.executionTimeBasis !== 'NOT_STARTED') throw Error('field_point_parent_locked');
  if (policyFlow) {
    if (!canRequestOnlineStart(point, assessment))
      throw Error('field_point_parent_locked');
    return;
  }
  const grantId = (assessment.payload.source as { grantId?: string } | undefined)?.grantId;
  const grants = await listFieldPointGrants(owner, scope);
  checkFieldPointSession(owner);
  if (!grants.some(grant => grant.id === grantId && currentFieldPointGrant(grant, task, Date.now())))
    throw Error('field_point_window_closed');
}

async function execute(owner: QueueIdentity, scope: FieldPointScope, slot: string, next?: () => Command, replay = false) {
  const id = fieldPointDraftId(owner, scope, journalKind, slot);
  const lock = JSON.stringify([owner.partition, scope.projectId, scope.taskId, scope.assignmentId, slot]);
  if (inFlight.has(lock)) throw Error('field_point_busy');
  inFlight.add(lock);
  try {
    const retained = await pendingCommand(owner, scope, slot);
    const saved = retained?.payload;
    const unknown = saved?.phase === 'UNKNOWN_OUTCOME';
    const requireNoSignedCommand = async (command: Command, tx?: Parameters<typeof openOfflineJournal>[1]) => {
      const journal = await openOfflineJournal(owner, tx);
      checkFieldPointSession(owner);
      const rows = await journal.list();
      checkFieldPointSession(owner);
      if (rows.some(r => r.projectId === scope.projectId && ['signed-point-v3-batch', 'signed-point-v4-policy-batch'].includes(String(r.proof.kind)) &&
        r.proof.taskId === scope.taskId && r.phase !== 'RECONCILED' &&
        (r.proof.pointId === command.pointId || (command.action === 'record' && r.proof.assignmentId === scope.assignmentId &&
          (r.proof.descriptors as { kind: string }[]).some(d => d.kind === 'POINT_RECORD')))))
        throw Error('offline_point_command_retained');
    };
    const finish = async (command: Command, phase: CommandRow['phase']) => {
      if (phase !== 'UNKNOWN_OUTCOME') return writePointDraft(owner, retained?.id ?? id, journalKind, { command, phase });
      checkFieldPointSession(owner);
      const db = openDatabase();
      await initDatabase(db);
      checkFieldPointSession(owner);
      await db.withExclusiveTransactionAsync(async tx => {
        await requireNoSignedCommand(command, tx);
        const prior = await pendingCommand(owner, scope, slot, tx);
        checkFieldPointSession(owner);
        if (prior) throw Error('field_point_pending');
        await saveDraft(tx, id, journalKind, { command, phase });
        checkFieldPointSession(owner);
      });
      checkFieldPointSession(owner);
    };
    let command: Command;
    if (unknown) {
      if (next) throw Error('field_point_pending');
      // After sign-in, recheck the live assignment before reconciling any prior session.
      if (retained?.id !== id) await readPointParent(owner, scope);
      command = saved.command;
      if (!isCrewResourceId(command.key) || !isCrewResourceId(command.pointId) || !/^"[A-Za-z0-9+/]{11}="$/.test(command.ifMatch) ||
          (slot === 'record' ? command.action !== 'record' || command.body.clientObservationId !== command.pointId ||
            command.body.assignmentId !== scope.assignmentId || (scope.flowVersion === 3 &&
              (command.body.flowVersion !== 3 || !['ASSIGNED_DEFECT', 'DISCOVERED_SOURCE'].includes(String(command.body.subjectKind)))) : command.pointId !== slot || !isCrewResourceId(command.body.originId) ||
            !['source-submissions','assessments','starts','finishes','submissions','incidents','normal-referrals','reviews','final-confirmation','stop-orders','dispositions'].includes(command.action))) throw Error('field_point_lineage_invalid');
      if (await reconcile(owner, scope, command).catch(error => {
        checkFieldPointSession(owner);
        if (command.action === 'record' && pointFailureStatus(error) === 404) return false;
        throw error;
      })) {
        await finish(command, 'CONFIRMED');
        return { pointId: command.pointId };
      }
      if (!replay || retained?.id !== id) throw Error('field_point_pending');
    } else {
      if (!next) throw Error('field_point_no_pending');
      command = next();
    }
    await authorizeCommand(owner, scope, command);
    if (!unknown) await finish(command, 'UNKNOWN_OUTCOME');
    else await requireNoSignedCommand(command);
    checkFieldPointSession(owner);
    const url = command.action === 'record' ? `${fieldPointParentPath(scope)}/repair-points` :
      `${pointPath(scope, command.pointId)}/${command.action}`;
    let acknowledged = false;
    try {
      checkFieldPointSession(owner);
      const response = await apiClient.post(url, command.body, {
        headers: { 'If-Match': command.ifMatch, 'Idempotency-Key': command.key },
      });
      checkFieldPointSession(owner);
      acknowledged = true;
      const etag = response.headers.etag ?? null;
      if (command.action === 'record') validateFieldPoint(response.data, owner, scope, command.pointId, etag);
      else if (command.action === 'source-submissions') {
        const source = validateSource(response.data, etag, owner, scope, command.pointId);
        if (!sourceHasReceipt(source, owner, command))
          throw Error('field_point_lineage_invalid');
      } else {
    const receipt = response.data as ActionReceipt;
        const point = validateFieldPoint(receipt?.point, owner, scope, command.pointId, etag);
        if (!isCrewResourceId(receipt.entryId) || (actionState[command.action] && point.state !== actionState[command.action]) ||
            (command.action === 'assessments' && point.latestAssessmentId !== receipt.entryId) ||
            (command.action === 'submissions' && point.latestSubmissionId !== receipt.entryId) ||
            !Array.isArray(receipt.reasonCodes)) throw Error('field_point_lineage_invalid');
      }
      if (!await reconcile(owner, scope, command)) throw Error('field_point_pending');
      checkFieldPointSession(owner);
      await finish(command, 'CONFIRMED');
      return { pointId: command.pointId };
    } catch (error) {
      checkFieldPointSession(owner);
      const status = pointFailureStatus(error);
      const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
      if (!acknowledged && !unknown && status && [400, 401, 403, 404, 409, 412, 422, 428].includes(status) &&
          code !== 'idempotency_key_reused' && code !== 'idempotency_in_progress') await finish(command, 'REJECTED');
      throw error;
    }
  } finally {
    inFlight.delete(lock);
  }
}

export function recordFieldPoint(owner: QueueIdentity, scope: FieldPointScope, parentEtag: string) {
  if (scope.flowVersion === 3 && !scope.subjectKind) throw Error('field_point_lineage_invalid');
  if (!/^"[A-Za-z0-9+/]{11}="$/.test(parentEtag)) throw Error('field_point_lineage_invalid');
  return execute(owner, scope, 'record', () => {
    const pointId = uuidv4();
    return { action: 'record', pointId, key: uuidv4(), ifMatch: parentEtag,
      body: { clientObservationId: pointId, assignmentId: scope.assignmentId,
        ...(scope.flowVersion === 3 ? { flowVersion: 3, subjectKind: scope.subjectKind } : {}) } };
  });
}

export function sendFieldPointAction(owner: QueueIdentity, scope: FieldPointScope, point: FieldPoint,
  action: FieldPointAction, body: (originId: string) => Record<string, unknown>) {
  checkFieldPointSession(owner);
  validateFieldPoint(point, owner, scope, point.id);
  if (!['NOT_STARTED', 'ONLINE_SERVER_OBSERVED'].includes(point.executionTimeBasis))
    throw Error('field_point_lineage_invalid');
  const policyFlow = scope.flowVersion === 3 && ['MEASURE_ONLY', 'POLICY_CONDITIONAL_REPAIR'].includes(point.assignmentMode ?? '');
  const allowed = {
    'source-submissions': fieldPointSourceEditable(point),
    assessments: ['RECORDED', 'ASSESSED', 'NORMAL_REFERRED'].includes(point.state) &&
      (point.state !== 'NORMAL_REFERRED' || ['SUPPLEMENT_REQUIRED', 'REJECTED'].includes(point.normalReferral?.state ?? '')),
    starts: point.state === 'ASSESSED' && (policyFlow || fieldPointSourcePublished(point)) && isCrewResourceId(point.latestAssessmentId) &&
      (!policyFlow || eligibleOnlinePoint(point)),
    finishes: point.state === 'IN_PROGRESS',
    submissions: ['FINISHED', 'SUPPLEMENT_REQUIRED'].includes(point.state),
    incidents: ['IN_PROGRESS', 'FINISHED', 'PENDING_REVIEW', 'SUPPLEMENT_REQUIRED'].includes(point.state),
    'normal-referrals': canReferPoint(point),
    reviews: ['PENDING_REVIEW', 'SUPPLEMENT_REQUIRED'].includes(point.state),
    'final-confirmation': point.state === 'PENDING_REVIEW',
    'stop-orders': ['IN_PROGRESS', 'FINISHED', 'PENDING_REVIEW', 'SUPPLEMENT_REQUIRED', 'INCIDENT_REVIEW'].includes(point.state),
    dispositions: point.state === 'INCIDENT_REVIEW',
  };
  if (scope.flowVersion === 3 && point.assignmentMode !== 'POLICY_CONDITIONAL_REPAIR' &&
      ['starts', 'finishes', 'submissions', 'incidents'].includes(action)) throw Error('field_point_parent_locked');
  if (!allowed[action]) throw Error('field_point_parent_locked');
  const version = action === 'source-submissions' ? point.sourceVersion : point.version;
  return execute(owner, scope, point.id, () => {
    const originId = uuidv4();
    return { action, pointId: point.id, key: uuidv4(), ifMatch: `"${version}"`, body: { ...body(originId), originId } };
  });
}

/** R2 measurement-only / out-of-policy transition. The server remains authoritative. */
export function sendNormalReferral(owner: QueueIdentity, scope: FieldPointScope, point: FieldPoint,
  assessmentId: string, subjectVersion: { kind: string; id: string; version: string }) {
  if (scope.flowVersion !== 3 || !isCrewResourceId(assessmentId) || !subjectVersion.id || !subjectVersion.version)
    throw Error('field_point_lineage_invalid');
  return sendFieldPointAction(owner, scope, point, 'normal-referrals', () => ({ assessmentId, subjectVersion }));
}

export function recoverFieldPointCommand(owner: QueueIdentity, scope: FieldPointScope, slot: string, replay = false) {
  return execute(owner, scope, slot, undefined, replay);
}
