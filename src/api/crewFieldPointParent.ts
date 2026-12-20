import { apiClient } from './client';
import {
  createFieldCommand, getFieldTaskHistoryReal, getFieldTaskStartOriginReal, isCrewResourceId, listCrewInspectionTasksReal,
  validateCrewAssignment, validateCrewTaskDetail, type FieldCommandAction, type FieldCommandRecord,
  type FieldStartInput, type FieldTaskActionInput, type FieldTaskViewFact,
} from './crewApi';
import { readAssignedCrewInspectionTask } from './crewInspectionTaskRead';
import {
  checkFieldPointSession, fieldPointParentPath, pointFailureStatus,
  readPointDraft, writePointDraft, type FieldPointScope,
} from './crewFieldPointOnline';
import type { QueueIdentity } from '../offline/upload-queue';
import { uuidv4 } from '../utils/uuid';

const kind = 'crew_field_point_parent_command';
const busy = new Set<string>();
interface ParentJournal {
  repairBinding?: string;
  command: FieldCommandRecord; phase: 'UNKNOWN_OUTCOME' | 'CONFIRMED' | 'REJECTED';
}
type ParentRoute = Pick<FieldPointScope, 'projectId' | 'taskId'>;

export function isTaskMeasurement(task: FieldTaskViewFact) {
  if (task.mode !== 'MEASURE_ONLY' || task.repairContext ||
      !['PreMeasurement', 'Verification', 'PostRepair'].includes(task.purpose ?? '') ||
      !Number.isInteger(task.requiredMeasurementType) || task.requiredMeasurementType < 1 || task.requiredMeasurementType > 6) return false;
  if (task.sourceKind === 'FIELD_OBSERVATION') return task.surveyId == null && isCrewResourceId(task.fieldDiscoveryId);
  return task.purpose === 'PostRepair' && task.fieldDiscoveryId == null &&
    (task.sourceKind === 'SURVEY' ? isCrewResourceId(task.surveyId) : task.sourceKind === 'REPORTER' && task.surveyId == null);
}

export function assertMeasurementBinding(task: FieldTaskViewFact, fresh: FieldTaskViewFact) {
  if (!isTaskMeasurement(fresh) || !isCrewResourceId(task.assignmentId) || !isCrewResourceId(task.firstStartOriginId) ||
      (['id', 'projectId', 'assignedToUserId', 'assignmentId', 'firstStartOriginId', 'sourceKind', 'surveyId',
        'fieldDiscoveryId', 'purpose', 'requiredMeasurementType'] as const).some(k => task[k] !== fresh[k]))
    throw Error('field_assignment_changed');
}

export function isFieldPointParent(task: FieldTaskViewFact) {
  return isTaskMeasurement(task) || (['PreMeasurement', 'Verification'].includes(task.purpose ?? '') && task.mode === 'MEASURE_ONLY' &&
    !task.repairContext && !task.fieldDiscoveryId && task.sourceKind !== 'FIELD_OBSERVATION');
}

function parentDraftId(owner: QueueIdentity, route: ParentRoute) {
  if (![route.projectId, route.taskId].every(isCrewResourceId)) throw Error('field_point_lineage_invalid');
  return JSON.stringify([owner.partition, owner.scope, route.projectId, route.taskId, kind]);
}

function isParentCommandScoped(command: FieldCommandRecord, owner: QueueIdentity, route: ParentRoute) {
  return command.scope === owner.scope && command.actorId === owner.actor &&
    command.taskId === route.taskId && command.projectId === route.projectId && isCrewResourceId(command.assignmentId);
}

export async function pendingFieldParentRejection(owner: QueueIdentity, route: ParentRoute) {
  const row = await readPointDraft<ParentJournal>(owner, parentDraftId(owner, route));
  if (row?.phase !== 'UNKNOWN_OUTCOME' || row.command.action !== 'reject') return null;
  if (!isParentCommandScoped(row.command, owner, route)) throw Error('field_point_lineage_invalid');
  return { ...route, assignmentId: row.command.assignmentId };
}

export function pointParentPending(owner: QueueIdentity, scope: FieldPointScope) {
  return readPointDraft<ParentJournal>(owner, parentDraftId(owner, scope)).then(
    row => row?.phase === 'UNKNOWN_OUTCOME' ? row.command.action : null);
}

async function rejectedAssignment(owner: QueueIdentity, scope: FieldPointScope) {
  const visited = new Set<string>();
  let cursor: string | null = null;
  do {
    checkFieldPointSession(owner);
    const page = await listCrewInspectionTasksReal(cursor, 50, undefined, { acceptance: 'REJECTED' });
    checkFieldPointSession(owner);
    if (!Array.isArray(page?.items)) throw Error('field_point_lineage_invalid');
    for (const item of page.items) {
      validateCrewAssignment(item, owner.actor);
      if (item.id === scope.taskId && item.projectId === scope.projectId && item.assignmentId === scope.assignmentId &&
          item.isHistory && item.assignmentStatus === 'REJECTED' && item.acceptanceOutcome === 'REJECTED' &&
          Number.isFinite(Date.parse(item.rejectedAt ?? ''))) return true;
    }
    cursor = page.nextCursor ?? null;
    if (cursor !== null) {
      if (typeof cursor !== 'string' || !cursor || cursor.length > 4096 || visited.has(cursor)) throw Error('field_point_cursor_invalid');
      visited.add(cursor);
    }
  } while (cursor !== null);
  return false;
}

function matchesParent(task: FieldTaskViewFact, actor: string, binding?: string) {
  if (!binding) return isFieldPointParent(task);
  const { repairAnchor } = require('./crewBoundRepair') as typeof import('./crewBoundRepair');
  return repairAnchor(task, actor) === binding;
}

async function reconcile(owner: QueueIdentity, scope: FieldPointScope, row: ParentJournal) {
  const { command } = row;
  if (command.action === 'reject') return rejectedAssignment(owner, scope);
  const fresh = await readAssignedCrewInspectionTask(owner, scope.projectId, scope.taskId);
  checkFieldPointSession(owner);
  if (fresh.assignmentId !== scope.assignmentId || !matchesParent(fresh.data, owner.actor, row.repairBinding)) throw Error('field_point_lineage_invalid');
  if (command.action === 'start') {
    if (!isCrewResourceId(fresh.data.firstStartOriginId)) return false;
    const origin = await getFieldTaskStartOriginReal(scope.projectId, scope.taskId);
    checkFieldPointSession(owner);
    return origin.taskId === scope.taskId && origin.assignmentId === scope.assignmentId &&
      origin.id === fresh.data.firstStartOriginId && origin.originId === (command.body as FieldStartInput).originId;
  }
  if (fresh.etag === command.ifMatch || fresh.data.status === 'NewAssigned') return false;
  const history = await getFieldTaskHistoryReal(scope.projectId, scope.taskId);
  checkFieldPointSession(owner);
  return history.events.some(event => event.assignmentId === scope.assignmentId && event.actorId === owner.actor &&
    event.kind === 'ACCEPTED' && event.reason === (command.body as FieldTaskActionInput).reason);
}

export async function actOnFieldPointParent(owner: QueueIdentity, scope: FieldPointScope,
  intent?: { action: FieldCommandAction; reason: string }, replay = false, repairBinding?: string) {
  const id = parentDraftId(owner, scope);
  const lock = JSON.stringify([owner.partition, scope.projectId, scope.taskId]);
  if (busy.has(lock)) throw Error('field_point_busy');
  busy.add(lock);
  try {
    const saved = await readPointDraft<ParentJournal>(owner, id);
    const recovering = saved?.phase === 'UNKNOWN_OUTCOME';
    const persist = (record: ParentJournal) => writePointDraft(owner, id, kind, { ...record });
    let row: ParentJournal;
    if (recovering) {
      if (intent) throw Error('field_point_pending');
      row = saved;
      if (row.repairBinding !== repairBinding && !(row.command.action === 'reject' && !replay))
        throw Error('field_point_lineage_invalid');
      const command = row.command;
      if (!isParentCommandScoped(command, owner, scope) || command.assignmentId !== scope.assignmentId)
        throw Error('field_point_lineage_invalid');
      if (await reconcile(owner, scope, row)) {
        await persist({ ...row, phase: 'CONFIRMED' });
        return command.action;
      }
      if (!replay) throw Error('field_point_pending');
      // The reject journal survives loss of task authority. Resend only while
      // the same assignment still has a legitimate current task read.
      const parent = await readAssignedCrewInspectionTask(owner, scope.projectId, scope.taskId);
      if (parent.assignmentId !== scope.assignmentId || !matchesParent(parent.data, owner.actor, repairBinding))
        throw Error('field_point_lineage_invalid');
    } else {
      if (!intent) throw Error('field_point_no_pending');
      const parent = await readAssignedCrewInspectionTask(owner, scope.projectId, scope.taskId);
      if (parent.assignmentId !== scope.assignmentId || !matchesParent(parent.data, owner.actor, repairBinding))
        throw Error('field_point_lineage_invalid');
      const at = new Date().toISOString();
      const command = createFieldCommand({ task: parent.data, etag: parent.etag, actorId: owner.actor, scope: owner.scope,
        action: intent.action, reason: intent.reason, key: uuidv4(), originId: uuidv4(), claimedAt: at });
      row = { command, phase: 'UNKNOWN_OUTCOME', ...(repairBinding ? { repairBinding } : {}) };
      await persist(row);
    }
    const command = row.command;
    checkFieldPointSession(owner);
    const response = await apiClient.post<FieldTaskViewFact>(`${fieldPointParentPath(scope)}/${command.action}`, command.body,
      { headers: { 'Idempotency-Key': command.key, 'If-Match': command.ifMatch } }).catch(async error => {
      checkFieldPointSession(owner);
      const status = pointFailureStatus(error);
      const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
      if (!recovering && status && [400, 401, 403, 404, 409, 412, 428].includes(status) &&
          code !== 'idempotency_key_reused' && code !== 'idempotency_in_progress') await persist({ ...row, phase: 'REJECTED' });
      throw error;
    });
    checkFieldPointSession(owner);
    if (command.action === 'start' || command.action === 'reject') {
      if (!await reconcile(owner, scope, row)) throw Error('field_point_pending');
    } else {
      validateCrewTaskDetail(response.data, response.headers.etag, scope.projectId, scope.taskId, owner.actor);
      if (!matchesParent(response.data, owner.actor, repairBinding) || response.data.assignmentId !== scope.assignmentId ||
          response.data.status !== 'Accepted' || response.headers.etag === command.ifMatch) throw Error('field_point_pending');
    }
    await persist({ ...row, phase: 'CONFIRMED' });
    return command.action;
  } finally {
    busy.delete(lock);
  }
}
