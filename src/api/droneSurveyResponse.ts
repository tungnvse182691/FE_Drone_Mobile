import { Platform } from 'react-native';
import { initDatabase, openDatabase } from '../offline/database';
import { uuidv4 } from '../utils/uuid';
import { apiClient } from './client';
import { extractEtagFromResponse, getOperatorSurveyTaskDetailReal, type OperatorSurveyTask } from './droneApi';

const KIND = 'DRONE_SURVEY_RESPONSE_V1';
const busyTasks = new Set<string>();

type Operation = 'accept' | 'decline';
type Authority = {
  actorId: string;
  projectId: string;
  taskId: string;
  scopeKey: string;
  isCurrent: () => boolean;
  signal?: AbortSignal;
};
type Decision = { operation: Operation; etag: string; reason?: string };
type Command = {
  key: string;
  session: string;
  operation: Operation;
  etag: string;
  reason: string | null;
  phase: 'UNKNOWN_OUTCOME' | 'RECEIPT' | 'REJECTED';
  receiptEtag?: string;
};
type Row = { id: string; payload: string };

const uuid = (value: unknown): value is string => typeof value === 'string' &&
  value !== '00000000-0000-0000-0000-000000000000' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const validEtag = (value: unknown): value is string => typeof value === 'string' && /^"[A-Za-z0-9+/]{10}[AEIMQUYcgkosw048]="$/.test(value);
const validReason = (reason: unknown): reason is string =>
  typeof reason === 'string' && reason === reason.trim() && reason.length > 0 && reason.length <= 1000;
const equalId = (left: unknown, right: string) => uuid(left) && left.toLowerCase() === right.toLowerCase();

export const surveyResponseAvailable = Platform.OS === 'android' || Platform.OS === 'ios';
export function surveyTaskCanRespond(task: OperatorSurveyTask, etag: unknown): etag is string {
  return (task.status === 'NEW_ASSIGNED' || task.status === 'REASSIGNED') &&
    validEtag(etag) && etag === `"${task.version}"`;
}

export function surveyResponseHttpStatus(error: unknown): number | undefined {
  return (error as { response?: { status?: number } })?.response?.status;
}

function matchesReceipt(data: OperatorSurveyTask | undefined, etag: unknown, authority: Authority, command: Command): etag is string {
  return data != null && equalId(data.id, authority.taskId) && equalId(data.projectId, authority.projectId) &&
    equalId(data.operatorId, authority.actorId) && validEtag(etag) && etag !== command.etag &&
    etag === `"${data.version}"` && data.status === (command.operation === 'accept' ? 'ACCEPTED' : 'REJECTED');
}

function taskAuthority(authority: Authority) {
  const { actorId, projectId, taskId, scopeKey, isCurrent } = authority;
  const guard = () => { if (!isCurrent() || authority.signal?.aborted) throw new Error('survey_response_session'); };
  guard();
  if (!surveyResponseAvailable) throw new Error('survey_response_storage');
  const [environment, identity, resource] = JSON.parse(scopeKey) as [string, string, string];
  const [actor, session] = JSON.parse(identity) as [string, string];
  if (!uuid(actorId) || !uuid(projectId) || !uuid(taskId) || actor !== actorId ||
      typeof session !== 'string' || !session || !/^https?:\/\/[^@?#\s]+$/.test(environment) ||
      environment !== apiClient.defaults.baseURL || resource !== `survey-v2:${projectId}:${taskId}`) {
    throw new Error('survey_response_scope_invalid');
  }
  // Keep the partition across sign-ins so an unresolved write cannot be replaced
  // after restart. Only its originating session may replay it.
  const prefix = `${KIND}:${JSON.stringify([environment, actorId.toLowerCase(), projectId.toLowerCase(), taskId.toLowerCase()])}:`;
  return { guard, prefix, session };
}

async function openJournal(authority: ReturnType<typeof taskAuthority>) {
  const { guard, prefix } = authority;
  const db = openDatabase();
  await initDatabase(db);
  guard();
  async function pending() {
    guard();
    const rows = await db.getAllAsync<Row>(
      'SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ?',
      KIND, prefix.length, prefix,
    );
    guard();
    let pendingRow: (Row & { command: Command }) | null = null;
    for (const row of rows) {
      const command = JSON.parse(row.payload) as Command;
      if (!uuid(command.key) || row.id !== prefix + command.key || !validEtag(command.etag) ||
          typeof command.session !== 'string' || !command.session ||
          (command.operation === 'accept' ? command.reason !== null :
            command.operation !== 'decline' || !validReason(command.reason)) ||
          !['UNKNOWN_OUTCOME', 'RECEIPT', 'REJECTED'].includes(command.phase) ||
          (command.phase === 'RECEIPT' ? !validEtag(command.receiptEtag) : command.receiptEtag !== undefined)) {
        throw new Error('survey_response_journal_invalid');
      }
      if (command.phase !== 'UNKNOWN_OUTCOME') continue;
      if (pendingRow) throw new Error('survey_response_journal_invalid');
      pendingRow = { ...row, command };
    }
    return pendingRow;
  }

  return {
    pending,
    async save(command: Command) {
      const id = prefix + command.key;
      const payload = JSON.stringify(command);
      const now = new Date().toISOString();
      guard();
      const result = await db.runAsync(
        `INSERT INTO local_draft (id, kind, payload, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ?
           AND json_extract(payload, '$.phase') = 'UNKNOWN_OUTCOME')`,
        id, KIND, payload, now, now, KIND, prefix.length, prefix,
      );
      guard();
      if (result.changes !== 1) throw new Error('survey_response_pending');
      return { id, payload, command };
    },
    async settle(row: Row & { command: Command }, phase: 'RECEIPT' | 'REJECTED', receiptEtag?: string) {
      guard();
      const result = await db.runAsync(
        'UPDATE local_draft SET payload = ?, updated_at = ? WHERE id = ? AND kind = ? AND payload = ?',
        JSON.stringify({ ...row.command, phase, receiptEtag }), new Date().toISOString(), row.id, KIND, row.payload,
      );
      guard();
      if (result.changes !== 1) throw new Error('survey_response_journal_invalid');
    },
  };
}

export async function readPendingSurveyResponse(authority: Authority) {
  const scope = taskAuthority(authority);
  const journal = await openJournal(scope);
  const row = await journal.pending();
  scope.guard();
  return row ? {
    operation: row.command.operation,
    replayEtag: row.command.session === scope.session ? row.command.etag : null,
  } : null;
}

/** A fresh decision uses the version shown to the operator. Omit it to reconcile an existing command. */
export async function respondToSurveyTask(authority: Authority, decision?: Decision) {
  const scope = taskAuthority(authority);
  const { prefix, guard, session } = scope;
  if (busyTasks.has(prefix)) throw new Error('survey_response_busy');
  busyTasks.add(prefix);
  try {
    const journal = await openJournal(scope);
    let row = await journal.pending();
    if (decision && row) throw new Error('survey_response_pending');
    if (!decision && !row) throw new Error('survey_response_no_pending');
    if (row && row.command.session !== session) throw new Error('survey_response_session');
    const desiredEtag = row?.command.etag ?? decision?.etag;
    const current = await getOperatorSurveyTaskDetailReal(
      authority, authority.projectId, authority.taskId, authority.signal,
    ).catch(error => {
      guard();
      // An ended assignment has no operator detail access. BE still guards replay
      // of its latest decline and returns the original receipt for the saved key.
      if (row?.command.operation === 'decline' && surveyResponseHttpStatus(error) === 403) return null;
      throw error;
    });
    guard();
    if (row?.command.operation === 'accept' && current && matchesReceipt(current.data, current.etag, authority, row.command)) {
      await journal.settle(row, 'RECEIPT', current.etag);
      guard();
      return { data: current.data, etag: current.etag };
    }
    if (!validEtag(desiredEtag) || (current && (!surveyTaskCanRespond(current.data, desiredEtag) || current.etag !== desiredEtag))) {
      throw new Error('survey_response_stale');
    }
    if (!row && decision) {
      const reason = decision.operation === 'decline' ? decision.reason?.trim() : null;
      if ((decision.operation === 'decline' && !validReason(reason)) || !['accept', 'decline'].includes(decision.operation)) {
        throw new Error('survey_response_invalid');
      }
      row = await journal.save({ key: uuidv4(), session, operation: decision.operation, etag: desiredEtag,
        reason: reason ?? null, phase: 'UNKNOWN_OUTCOME' });
    }
    if (!row) throw new Error('survey_response_no_pending');
    const command = row.command;
    guard();
    let response;
    try {
      response = await apiClient.post(
        `/survey-tasks/${authority.taskId.toLowerCase()}/${command.operation}`,
        command.operation === 'decline' ? { reason: command.reason } : undefined,
        { headers: { 'If-Match': command.etag, 'Idempotency-Key': command.key }, signal: authority.signal },
      );
    } catch (error) {
      guard();
      if (decision && [401, 403, 404, 409, 412, 422, 428].includes(surveyResponseHttpStatus(error) ?? 0)) {
        await journal.settle(row, 'REJECTED');
      }
      throw error;
    }
    guard();
    const data = response.data;
    const etag = extractEtagFromResponse(response, true);
    if (response.status !== 200 || !matchesReceipt(data, etag, authority, command)) {
      throw new Error('survey_response_receipt_invalid');
    }
    await journal.settle(row, 'RECEIPT', etag);
    guard();
    return { data: data as OperatorSurveyTask, etag };
  } finally {
    busyTasks.delete(prefix);
  }
}
