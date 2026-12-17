import type { QueueIdentity } from '../offline/upload-queue';
import { uuidv4 } from '../utils/uuid';
import { crewReadGuard } from './crewSafetyWorkflow';
import { openDefaultCrewR4SqlitePort } from './crewTaskR4BundleStore';
import { readScopedCrewR4Progress } from './crewR4SubmissionJournal';
import {
  canCrewR4SubmitIncidentVerification,
  hasCrewR4AcceptedResult,
  readCrewR4IncidentVerification,
  readCrewR4ReportedIncident,
} from './crewR4Incidents';
import {
  classifyCrewR4Error,
  reportCrewR4Incident,
  submitCrewR4IncidentVerification,
  type M05CrewTaskBundleResponse,
  type M07IncidentReportRequest,
  type M07IncidentVerificationRequest,
  type M07ResultEntry,
  type M08ProgressResponse,
} from './crewTaskR4Api';

type Selection = { operation: 'REPORT'; clientResultId: string } |
  { operation: 'VERIFY'; incidentId: string; verificationAttemptId: string };

type Intent = { operation: 'REPORT'; request: M07IncidentReportRequest; entry: M07ResultEntry } |
  { operation: 'VERIFY'; request: M07IncidentVerificationRequest };

type Command = Intent & { idempotencyKey: string; ifMatch: string; originalSession: string };
type Journal = { command: Command; staleCommands: Command[]; preconditionRejected?: true };

const kind = 'crew-r4-incident-command';
const active = new Set<string>();

function incidentCommandKey(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, selection: Selection) {
  const { projectId, taskId, assignmentId } = bundle.task;
  const { round, snapshotId, deviceId } = bundle;
  const resource = selection.operation === 'REPORT' ? [selection.clientResultId] : [selection.incidentId, selection.verificationAttemptId];
  return JSON.stringify([kind, identity.partition, projectId, taskId, assignmentId, round, snapshotId, deviceId,
    selection.operation, ...resource]);
}

function assertIncidentScope(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse) {
  crewReadGuard(identity);
  if (bundle.task.crewId !== identity.actor || !bundle.round) throw Error('assignment_revoked');
}

export async function hasCrewR4IncidentCommand(
  identity: QueueIdentity, bundle: M05CrewTaskBundleResponse, selection: Selection,
): Promise<boolean> {
  assertIncidentScope(identity, bundle);
  const id = incidentCommandKey(identity, bundle, selection);
  if (active.has(id)) return true;
  const db = await openDefaultCrewR4SqlitePort();
  assertIncidentScope(identity, bundle);
  const row = await db.getFirstAsync<{ id: string }>('SELECT id FROM local_draft WHERE id = ? AND kind = ?', id, kind);
  assertIncidentScope(identity, bundle);
  return !!row || active.has(id);
}

function eligibleReceipt(progress: M08ProgressResponse, request: M07IncidentReportRequest) {
  const batches = progress.batches.filter(batch => batch.batchId === request.batchId);
  if (batches.length !== 1) return false;
  const receipts = batches[0].receipts.filter(receipt => receipt.clientResultId === request.clientResultId);
  return receipts.length === 1 && receipts[0].status === 'REJECTED' && receipts[0].code === 'photo_set_incomplete' &&
    receipts[0].recoveryAction === 'CHECK_BEFORE_SOURCE';
}

export async function runCrewR4IncidentCommand(options: {
  identity: QueueIdentity;
  bundle: M05CrewTaskBundleResponse;
  assertCurrent(): void;
  selection: Selection;
  prepare?(progress: M08ProgressResponse): Promise<Intent> | Intent;
}) {
  const { identity, bundle, selection, prepare } = options;
  const { projectId, taskId, assignmentId } = bundle.task;
  const { round, deviceId } = bundle;
  const assertCurrent = () => {
    assertIncidentScope(identity, bundle);
    options.assertCurrent();
  };
  const id = incidentCommandKey(identity, bundle, selection);
  assertCurrent();
  if (active.has(id)) throw Error('crew_work_busy');
  active.add(id);
  try {
    const db = await openDefaultCrewR4SqlitePort();
    assertCurrent();
    let row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM local_draft WHERE id = ? AND kind = ?', id, kind);
    assertCurrent();
    let journal = row ? JSON.parse(row.payload) as Journal : null;

    const persist = async (next: Journal) => {
      const now = new Date().toISOString();
      const payload = JSON.stringify(next);
      assertCurrent();
      const saved = (row
        ? await db.runAsync('UPDATE local_draft SET payload = ?, updated_at = ? WHERE id = ? AND kind = ? AND payload = ?', payload, now, id, kind, row.payload)
        : await db.runAsync('INSERT OR IGNORE INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', id, kind, payload, now, now)) as { changes: number };
      assertCurrent();
      if (saved.changes !== 1) throw Error('crew_work_draft_changed');
      row = { payload };
    };

    let scoped = await readScopedCrewR4Progress(bundle, assertCurrent);
    if (!Array.isArray(scoped.data.incidents)) throw Error('crew_incident_unavailable');
    const prepared = journal?.command ?? await prepare?.(scoped.data);
    assertCurrent();
    if (!prepared) throw Error('crew_incident_result_pending');
    const intent = journal?.command ?? JSON.parse(JSON.stringify(prepared)) as Intent;
    if (intent.request.assignmentId !== assignmentId || intent.request.deviceId !== deviceId ||
      !(intent.operation === 'REPORT' && selection.operation === 'REPORT' && intent.request.round === round &&
        intent.request.clientResultId === selection.clientResultId && intent.entry.clientResultId === selection.clientResultId &&
        intent.entry.kind === 'FAST_TRACK' && intent.entry.before?.length === intent.request.beforeCaptureOriginIds.length &&
        new Set(intent.request.beforeCaptureOriginIds).size === intent.request.beforeCaptureOriginIds.length &&
        intent.entry.before.every(photo => intent.request.beforeCaptureOriginIds.includes(photo.captureOriginId)) ||
      intent.operation === 'VERIFY' && selection.operation === 'VERIFY' &&
        intent.request.verificationAttemptId === selection.verificationAttemptId)) throw Error('crew_incident_scope_changed');

    const readback = (progress: M08ProgressResponse) => intent.operation === 'REPORT'
      ? eligibleReceipt(progress, intent.request) && readCrewR4ReportedIncident(progress, intent.request, intent.entry)
      : selection.operation === 'VERIFY' && readCrewR4IncidentVerification(progress, selection.incidentId, intent.request);
    const batchId = intent.operation === 'REPORT' ? intent.request.batchId : undefined;
    const readAcknowledgment = async (progress: M08ProgressResponse) => {
      const incident = readback(progress);
      if (!incident) return null;
      if (!batchId) return { incident, progress };
      const full = await readScopedCrewR4Progress(bundle, assertCurrent);
      const current = readback(full.data);
      if (!current || current.incidentId !== incident.incidentId) throw Error('crew_incident_result_pending');
      return { incident: current, progress: full.data };
    };
    // Preparing verified photos can cross several calls. Refresh authority before the first POST.
    if (!journal) scoped = await readScopedCrewR4Progress(bundle, assertCurrent);
    const acceptedElsewhere = intent.operation === 'REPORT' && hasCrewR4AcceptedResult(scoped.data, intent.request.clientResultId);
    if (batchId) scoped = await readScopedCrewR4Progress(bundle, assertCurrent, batchId);
    if (!Array.isArray(scoped.data.incidents)) throw Error('crew_incident_unavailable');
    const found = await readAcknowledgment(scoped.data);
    assertCurrent();
    if (found) return found;
    if (scoped.data.submitted) throw Error('incident_state_conflict');

    let ifMatch: string;
    if (intent.operation === 'REPORT') {
      if (acceptedElsewhere || !eligibleReceipt(scoped.data, intent.request)) throw Error('incident_source_unavailable');
      ifMatch = scoped.etag ?? scoped.data.version;
    } else {
      if (selection.operation !== 'VERIFY') throw Error('crew_incident_scope_changed');
      const matches = scoped.data.incidents.filter(incident => incident.incidentId === selection.incidentId);
      const [incident] = matches;
      if (matches.length !== 1 || incident.verificationAttemptId !== intent.request.verificationAttemptId ||
        !canCrewR4SubmitIncidentVerification(incident)) throw Error('incident_state_conflict');
      ifMatch = incident.version;
    }
    if (!ifMatch) throw Error('precondition_required');

    if (!journal || journal.preconditionRejected) {
      // A definite 412 may be retried against a new version after readback. Keep the earlier audit record intact.
      if (journal?.command.ifMatch === ifMatch) throw Error('precondition_required');
      journal = {
        command: { ...intent, ifMatch, idempotencyKey: uuidv4(), originalSession: identity.scope },
        staleCommands: journal ? [...journal.staleCommands, journal.command] : [],
      };
      await persist(journal);
    }

    const command = journal.command;
    assertCurrent();
    try {
      if (command.operation === 'REPORT') {
        await reportCrewR4Incident(projectId, taskId, command.request, command.ifMatch, command.idempotencyKey);
      } else if (selection.operation === 'VERIFY') {
        await submitCrewR4IncidentVerification(projectId, taskId, selection.incidentId, command.request, command.ifMatch, command.idempotencyKey);
      }
    } catch (error) {
      assertCurrent();
      const { status, code } = classifyCrewR4Error(error);
      if (status === 401 || status === 403 || code === 'assignment_revoked') throw error;
      const after = await readScopedCrewR4Progress(bundle, assertCurrent, batchId).catch(() => null);
      assertCurrent();
      const committed = after && await readAcknowledgment(after.data);
      assertCurrent();
      if (committed) return committed;
      if (status === 412) await persist({ ...journal, preconditionRejected: true });
      throw error;
    }
    assertCurrent();
    const after = await readScopedCrewR4Progress(bundle, assertCurrent, batchId);
    const committed = await readAcknowledgment(after.data);
    assertCurrent();
    if (!committed) throw Error('crew_incident_result_pending');
    return committed;
  } finally {
    active.delete(id);
  }
}
