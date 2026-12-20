import { apiClient } from './client';
import { isCrewResourceId, isRepairItemVersion, type FieldTaskViewFact } from './crewApi';
import { activeDiscoveryGrant, type Discovery, type DiscoveryGrant } from './crewFieldDiscovery';
import { getDraft, initDatabase, openDatabase, saveDraft } from '../offline/database';
import { sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { uuidv4 } from '../utils/uuid';

export interface FieldPointScope { projectId: string; taskId: string; assignmentId: string }
export interface FieldPointSummary {
  id: string; parentTaskId: string; crewId: string; state: string; sourceState: string; version: string;
}
export interface FieldPoint extends FieldPointSummary {
  projectId: string; assignmentId: string; flowVersion: number; sourceVersion: string;
  latestAssessmentId: string | null; latestSubmissionId: string | null;
  windowExpiresAt: string | null; startedAt: string | null; finishedAt: string | null;
  executionTimeBasis: string;
}
export type FieldPointPhotoPurpose = 'BEFORE' | 'MEASUREMENT' | 'AFTER';
export interface FieldPointPhoto {
  fileId: string; captureOriginId: string; purpose: FieldPointPhotoPurpose;
  checksumSha256: string; fileVersion: string; capturedAt: string | null;
  captureFacts?: { longitude: number; latitude: number } | null;
}
export interface FieldPointEntry {
  id: string; originId: string; actorId: string; kind: string;
  payload: Record<string, unknown>; photos: FieldPointPhoto[]; reasonCodes: string[];
}
interface FieldPointHistoryPage {
  point: FieldPoint; entries: FieldPointEntry[]; nextAfterEntryId: string | null;
}
type FieldPointAction = 'source-submissions' | 'assessments' | 'starts' | 'finishes' | 'submissions' | 'incidents';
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
};
const actionState = {
  assessments: 'ASSESSED', starts: 'IN_PROGRESS', finishes: 'FINISHED', submissions: 'PENDING_REVIEW', incidents: 'INCIDENT_REVIEW',
};
const published = ['PENDING_PM', 'KEEP_NEW', 'LINK_EXISTING'];

export function checkFieldPointSession(owner: QueueIdentity) {
  if (owner.role !== 'REPAIR_CREW' || !sameQueueIdentity(owner)) throw Error('field_point_session_changed');
}

function projectPath(scope: FieldPointScope) {
  if (![scope.projectId, scope.taskId, scope.assignmentId].every(isCrewResourceId)) throw Error('field_point_lineage_invalid');
  return `/projects/${scope.projectId}`;
}

export const fieldPointParentPath = (scope: FieldPointScope) => `${projectPath(scope)}/field-inspection-tasks/${scope.taskId}`;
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

function validateSummary(item: FieldPointSummary, owner: QueueIdentity, scope: FieldPointScope) {
  if (!isCrewResourceId(item?.id) || item.parentTaskId !== scope.taskId || item.crewId !== owner.actor ||
      !isRepairItemVersion(item.version)) throw Error('field_point_lineage_invalid');
}

export function validateFieldPoint(point: FieldPoint, owner: QueueIdentity, scope: FieldPointScope, id: string, etag?: unknown) {
  validateSummary(point, owner, scope);
  if (point.id !== id || point.projectId !== scope.projectId || point.assignmentId !== scope.assignmentId ||
      point.flowVersion !== 2 || !isRepairItemVersion(point.sourceVersion) ||
      (etag !== undefined && etag !== `"${point.version}"`)) throw Error('field_point_lineage_invalid');
  return point;
}

export async function listFieldPoints(owner: QueueIdentity, scope: FieldPointScope) {
  const items = new Map<string, FieldPointSummary>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    checkFieldPointSession(owner);
    const params: { parentTaskId: string; limit: number; cursor?: string } = { parentTaskId: scope.taskId, limit: 50 };
    if (cursor !== null) params.cursor = cursor;
    const response = await apiClient.get<{ items: FieldPointSummary[]; nextCursor: string | null }>(pointsPath(scope), { params });
    checkFieldPointSession(owner);
    if (!Array.isArray(response.data?.items)) throw Error('field_point_lineage_invalid');
    for (const item of response.data.items) {
      validateSummary(item, owner, scope);
      items.set(item.id, item);
    }
    cursor = response.data.nextCursor;
    if (cursor !== null) {
      if (typeof cursor !== 'string' || !cursor || cursor.length > 4096 || cursors.has(cursor)) throw Error('field_point_cursor_invalid');
      cursors.add(cursor);
    }
  } while (cursor !== null);
  return [...items.values()];
}

export async function readFieldPoint(owner: QueueIdentity, scope: FieldPointScope, pointId: string) {
  checkFieldPointSession(owner);
  const response = await apiClient.get<FieldPoint>(pointPath(scope, pointId));
  checkFieldPointSession(owner);
  return validateFieldPoint(response.data, owner, scope, pointId, response.headers.etag ?? null);
}

export async function readFieldPointHistory(owner: QueueIdentity, scope: FieldPointScope, pointId: string) {
  const entries = new Map<string, FieldPointEntry>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  const point = await readFieldPoint(owner, scope, pointId);
  do {
    checkFieldPointSession(owner);
    const params: { afterEntryId?: string } = cursor ? { afterEntryId: cursor } : {};
    const response = await apiClient.get<FieldPointHistoryPage>(`${pointPath(scope, pointId)}/history`, { params });
    checkFieldPointSession(owner);
    const page = response.data;
    validateFieldPoint(page.point, owner, scope, pointId);
    if (page.point.version !== point.version || page.point.sourceVersion !== point.sourceVersion ||
        !Array.isArray(page.entries)) throw Error('field_point_snapshot_changed');
    for (const entry of page.entries) {
      if (!isCrewResourceId(entry?.id) || !isCrewResourceId(entry.originId) || !isCrewResourceId(entry.actorId) ||
          !Array.isArray(entry.photos) || !Array.isArray(entry.reasonCodes)) throw Error('field_point_lineage_invalid');
      entries.set(entry.id, entry);
    }
    cursor = page.nextAfterEntryId;
    if (cursor !== null) {
      if (!isCrewResourceId(cursor) || cursors.has(cursor)) throw Error('field_point_cursor_invalid');
      cursors.add(cursor);
    }
  } while (cursor !== null);
  return { point, entries: [...entries.values()] };
}

export async function listFieldPointGrants(owner: QueueIdentity, scope: FieldPointScope) {
  checkFieldPointSession(owner);
  const { data } = await apiClient.get<{ flowVersion: number; executionMode: string; grant: DiscoveryGrant }[]>(
    `${fieldPointParentPath(scope)}/point-execution-grants`);
  checkFieldPointSession(owner);
  if (!Array.isArray(data) || data.some(({ flowVersion, executionMode, grant }) =>
    flowVersion !== 2 || executionMode !== 'CONDITIONAL_FT' || !isCrewResourceId(grant?.id) ||
    grant.parentAssignmentId !== scope.assignmentId || grant.crewId !== owner.actor ||
    !isRepairItemVersion(grant.version) || !isCrewResourceId(grant.segmentId) ||
    !isCrewResourceId(grant.scope?.routeVersionId) || !Array.isArray(grant.measurements) ||
    !Array.isArray(grant.stopConditions))) throw Error('field_point_lineage_invalid');
  return data.map(item => item.grant);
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

export const fieldPointSourceEditable = (point: FieldPoint) => ['DRAFT', 'SUPPLEMENT_REQUIRED'].includes(point.sourceState);
export const fieldPointSourcePublished = (point: FieldPoint) => published.includes(point.sourceState);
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
  const kind = actionKind[command.action];
  const history = await readFieldPointHistory(owner, scope, command.pointId);
  return history.entries.some(entry => entry.originId === command.body.originId && entry.actorId === owner.actor &&
    entry.kind === kind && sameIntent(entry.payload, command.body));
}

export function fieldPointPending(owner: QueueIdentity, scope: FieldPointScope, slot: string) {
  return readPointDraft<CommandRow>(owner, fieldPointDraftId(owner, scope, journalKind, slot))
    .then(row => row?.phase === 'UNKNOWN_OUTCOME');
}

async function execute(owner: QueueIdentity, scope: FieldPointScope, slot: string, next?: () => Command, replay = false) {
  const id = fieldPointDraftId(owner, scope, journalKind, slot);
  const lock = JSON.stringify([owner.partition, scope.projectId, scope.taskId, scope.assignmentId, slot]);
  if (inFlight.has(lock)) throw Error('field_point_busy');
  inFlight.add(lock);
  try {
    const saved = await readPointDraft<CommandRow>(owner, id);
    const unknown = saved?.phase === 'UNKNOWN_OUTCOME';
    const finish = (command: Command, phase: CommandRow['phase']) =>
      writePointDraft(owner, id, journalKind, { command, phase });
    let command: Command;
    if (unknown) {
      if (next) throw Error('field_point_pending');
      command = saved.command;
      if (slot !== 'record' && command.pointId !== slot) throw Error('field_point_lineage_invalid');
      if (await reconcile(owner, scope, command).catch(error => {
        checkFieldPointSession(owner);
        if (command.action === 'record' && pointFailureStatus(error) === 404) return false;
        throw error;
      })) {
        await finish(command, 'CONFIRMED');
        return { pointId: command.pointId };
      }
      if (!replay) throw Error('field_point_pending');
    } else {
      if (!next) throw Error('field_point_no_pending');
      command = next();
      await finish(command, 'UNKNOWN_OUTCOME');
    }
    const url = command.action === 'record' ? `${fieldPointParentPath(scope)}/repair-points` :
      `${pointPath(scope, command.pointId)}/${command.action}`;
    try {
      checkFieldPointSession(owner);
      const response = await apiClient.post(url, command.body, {
        headers: { 'If-Match': command.ifMatch, 'Idempotency-Key': command.key },
      });
      checkFieldPointSession(owner);
      const etag = response.headers.etag ?? null;
      if (command.action === 'record') validateFieldPoint(response.data, owner, scope, command.pointId, etag);
      else if (command.action === 'source-submissions') {
        const source = validateSource(response.data, etag, owner, scope, command.pointId);
        if (!sourceHasReceipt(source, owner, command))
          throw Error('field_point_lineage_invalid');
      } else {
        const receipt = response.data as ActionReceipt;
        const point = validateFieldPoint(receipt?.point, owner, scope, command.pointId, etag);
        if (!isCrewResourceId(receipt.entryId) || point.state !== actionState[command.action] ||
            (command.action === 'assessments' && point.latestAssessmentId !== receipt.entryId) ||
            (command.action === 'submissions' && point.latestSubmissionId !== receipt.entryId) ||
            !Array.isArray(receipt.reasonCodes)) throw Error('field_point_lineage_invalid');
      }
      await finish(command, 'CONFIRMED');
      return { pointId: command.pointId };
    } catch (error) {
      checkFieldPointSession(owner);
      const status = pointFailureStatus(error);
      const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
      if (!unknown && status && [400, 401, 403, 404, 409, 412, 428].includes(status) &&
          code !== 'idempotency_key_reused' && code !== 'idempotency_in_progress') await finish(command, 'REJECTED');
      throw error;
    }
  } finally {
    inFlight.delete(lock);
  }
}

export function recordFieldPoint(owner: QueueIdentity, scope: FieldPointScope, parentEtag: string) {
  if (!/^"[A-Za-z0-9+/]{11}="$/.test(parentEtag)) throw Error('field_point_lineage_invalid');
  return execute(owner, scope, 'record', () => {
    const pointId = uuidv4();
    return { action: 'record', pointId, key: uuidv4(), ifMatch: parentEtag,
      body: { clientObservationId: pointId, assignmentId: scope.assignmentId } };
  });
}

export function sendFieldPointAction(owner: QueueIdentity, scope: FieldPointScope, point: FieldPoint,
  action: FieldPointAction, body: (originId: string) => Record<string, unknown>) {
  checkFieldPointSession(owner);
  validateFieldPoint(point, owner, scope, point.id);
  if (!['NOT_STARTED', 'ONLINE_SERVER_OBSERVED'].includes(point.executionTimeBasis))
    throw Error('field_point_lineage_invalid');
  const version = action === 'source-submissions' ? point.sourceVersion : point.version;
  return execute(owner, scope, point.id, () => {
    const originId = uuidv4();
    return { action, pointId: point.id, key: uuidv4(), ifMatch: `"${version}"`, body: { ...body(originId), originId } };
  });
}

export function recoverFieldPointCommand(owner: QueueIdentity, scope: FieldPointScope, slot: string, replay = false) {
  return execute(owner, scope, slot, undefined, replay);
}
