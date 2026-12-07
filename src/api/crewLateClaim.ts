import { apiClient } from './client';
import { getCrewFileMetadata, getFieldInspectionTaskDetailReal, isCrewResourceId, isRepairItemVersion, validateCrewTaskDetail } from './crewApi';
import { openOfflineJournal, type OfflineJournalRecord } from './crewOfflineJournal';
import { crewReadGuard } from './crewSafetyWorkflow';
import { readOfflineResource, validateBatch, type OfflineBatchReceipt, type OfflineItemReceipt } from './crewOfflineWorkflow';
import { initDatabase, openDatabase, saveDraft } from '../offline/database';
import { uuidv4 } from '../utils/uuid';
import { decodeFieldDraft, newFieldDraft, openFieldRuntime, type FieldDraft, type FieldRuntime } from './crewFieldDraft';
import type { QueueIdentity } from '../offline/upload-queue';

export interface LateClaimScope {
  projectId: string;
  taskId: string;
  packageId: string;
  itemId: string;
  bindingId: string;
  assignmentId: string;
}

export const lateClaimLabels = {
  DRAFT: 'Nháp khai báo muộn',
  PENDING_PM: 'Chờ quản lý đánh giá',
  SUPPLEMENT_REQUIRED: 'Cần bổ sung',
  REJECTED: 'Hồ sơ bị từ chối',
  ACCEPTED_RESULT_ONLY: 'Đã ghi nhận kết quả theo ngoại lệ',
};
type ClaimState = keyof typeof lateClaimLabels;
export interface LateClaimEvidence { fileId: string; checksumSha256: string; capturedAt: string }
interface ClaimFacts {
  originalTimeVerified: false;
  executionAuthorizationCreated: false;
  formalRepairResolved: false;
}
export interface LateClaimSummary { id: string; taskId: string; crewId: string; revision: number; state: ClaimState; version: string }
export interface LateClaim extends LateClaimSummary, ClaimFacts {
  projectId: string;
  packageId: string;
  itemId: string;
  startOriginId: string;
  history: (ClaimFacts & {
    id: string; previousEntryId: string | null; kind: string; reason: string; recordedAt: string; missingReasons: string[];
    source: { startOriginId: string; finishOriginId?: string | null; claimedStartAt: string; claimedFinishAt?: string | null };
    evidence: { fileId: string; checksumSha256: string; claimedCapturedAt: string }[];
  })[];
}

export interface RetainedLateClaimSource { startOriginId: string; finishOriginId: string | null }
interface SignedOperation {
  originId: string; effectId: string; kind: string; originalActorId: string; snapshotId: string;
  taskId: string; assignmentId: string; sourceDeviceId: string; dependencies: string[];
  repair?: { resourceId: string; finish?: { executionStartId?: string } };
}
const expired = 'fast_track_offline_authority_not_activated';
const blockedDependency = 'dependency_not_committed';

export function lateClaimScope(projectId: string, taskId: string, assignmentId: unknown, repair: unknown): LateClaimScope | null {
  const r = repair as Partial<LateClaimScope> & { mode?: string } | null | undefined;
  if (r?.mode !== 'FAST_TRACK' && r?.mode !== 'FastTrack') return null;
  const scope = { projectId, taskId, assignmentId, packageId: r.packageId, itemId: r.itemId, bindingId: r.bindingId };
  return Object.values(scope).every(isCrewResourceId) ? scope as LateClaimScope : null;
}

export function lateClaimEditable(state: ClaimState) {
  return state === 'DRAFT' || state === 'SUPPLEMENT_REQUIRED';
}

function pathFor(scope: LateClaimScope) {
  const { projectId, packageId, itemId, taskId } = scope;
  if (!Object.values(scope).every(isCrewResourceId)) throw Error('late_claim_scope_invalid');
  return `/projects/${projectId}/repair-packages/${packageId}/items/${itemId}/tasks/${taskId}/late-claims`;
}

function requireFlags(value: ClaimFacts) {
  if (value.originalTimeVerified !== false || value.executionAuthorizationCreated !== false || value.formalRepairResolved !== false)
    throw Error('late_claim_readback_invalid');
}

function validateSummary(value: LateClaimSummary, scope: LateClaimScope, actor: string) {
  if (!value || !isCrewResourceId(value.id) || value.taskId !== scope.taskId || value.crewId !== actor ||
      !Object.prototype.hasOwnProperty.call(lateClaimLabels, value.state) || !Number.isSafeInteger(value.revision) || value.revision < 1 ||
      !isRepairItemVersion(value.version)) throw Error('late_claim_readback_invalid');
}

export function validateLateClaim(value: LateClaim, etag: unknown, scope: LateClaimScope, actor: string, id?: string) {
  validateSummary(value, scope, actor);
  if (etag !== `"${value.version}"` || (id && value.id !== id) || value.projectId !== scope.projectId || value.packageId !== scope.packageId ||
      value.itemId !== scope.itemId || !isCrewResourceId(value.startOriginId) || !Array.isArray(value.history) || !value.history.length)
    throw Error('late_claim_readback_invalid');
  requireFlags(value);
  if (value.history.length !== value.revision) throw Error('late_claim_readback_invalid');
  let previousId: string | null = null;
  for (const entry of value.history) {
    requireFlags(entry);
    if (entry.previousEntryId !== previousId) throw Error('late_claim_readback_invalid');
    previousId = entry.id;
    if (!isCrewResourceId(entry.id) || entry.source?.startOriginId !== value.startOriginId || !Array.isArray(entry.evidence) ||
        !Array.isArray(entry.missingReasons) || !entry.missingReasons.every(reason => typeof reason === 'string') ||
        typeof entry.reason !== 'string' || !Number.isFinite(Date.parse(entry.recordedAt))) throw Error('late_claim_readback_invalid');
  }
  return value;
}

export function retainedLateClaimSources(rows: readonly OfflineJournalRecord[], scope: LateClaimScope, actor: string) {
  const candidates = new Map<string, { operation: SignedOperation; receipt: OfflineItemReceipt; registration: unknown }>();
  const dependencies = new Map<string, SignedOperation>();
  const ambiguous = new Set<string>();
  const committed = new Set<string>();
  for (const row of rows) {
    if (row.projectId !== scope.projectId || row.identity.actor !== actor || row.proof.kind !== 'signed-field-batch' || !row.receipt) continue;
    const receipt = row.receipt as OfflineBatchReceipt;
    validateBatch(receipt);
    const operations = (JSON.parse(row.body).operations ?? []) as SignedOperation[];
    for (const operation of operations) {
      if (operation.taskId !== scope.taskId || operation.assignmentId !== scope.assignmentId ||
          operation.originalActorId !== actor) continue;
      const prior = dependencies.get(operation.originId);
      if (prior && JSON.stringify(prior) !== JSON.stringify(operation)) ambiguous.add(operation.originId);
      dependencies.set(operation.originId, operation);
      if (operation.repair?.resourceId !== scope.itemId ||
          !['REPAIR_EXECUTION_START', 'REPAIR_EXECUTION_FINISH'].includes(operation.kind)) continue;
      const checkpoint = row.terminalItems?.find(item => item.originId === operation.originId && item.serverBatchId === receipt.batchId);
      const result = receipt.items.find(item => item.originId === operation.originId && item.kind === operation.kind);
      if (result?.durableAcknowledgment || row.verifiedItems?.some(item => item.originId === operation.originId)) {
        committed.add(operation.originId);
        continue;
      }
      if (!result) continue;
      candidates.set(operation.originId, { operation, registration: row.proof.registrationId, receipt: checkpoint ? { ...result, ...checkpoint } : result });
    }
  }
  function dependsOn(finish: SignedOperation, start: SignedOperation) {
    const pending = [...finish.dependencies];
    const visited = new Set<string>();
    while (pending.length) {
      const id = pending.pop()!;
      if (ambiguous.has(id) || visited.has(id)) continue;
      if (id === start.originId) return true;
      visited.add(id);
      const parent = dependencies.get(id);
      if (parent?.sourceDeviceId === start.sourceDeviceId) pending.push(...parent.dependencies);
    }
    return false;
  }
  const result: RetainedLateClaimSource[] = [];
  for (const start of candidates.values()) {
    if (ambiguous.has(start.operation.originId) || committed.has(start.operation.originId) || start.operation.kind !== 'REPAIR_EXECUTION_START' || start.receipt.state !== 'CONFLICT' || start.receipt.code !== expired) continue;
    const finishes = [...candidates.values()].filter(finish => {
      const op = finish.operation;
      return !ambiguous.has(op.originId) && !committed.has(op.originId) && op.kind === 'REPAIR_EXECUTION_FINISH' && finish.receipt.state === 'PENDING_DEPENDENCY' &&
        finish.receipt.code === blockedDependency && finish.registration === start.registration && op.sourceDeviceId === start.operation.sourceDeviceId &&
        op.repair?.finish?.executionStartId === start.operation.effectId && dependsOn(op, start.operation);
    });
    result.push({ startOriginId: start.operation.originId, finishOriginId: finishes.length === 1 ? finishes[0].operation.originId : null });
  }
  return result;
}

export async function readLateClaimSources(identity: QueueIdentity, scope: LateClaimScope) {
  crewReadGuard(identity);
  const rows = await (await openOfflineJournal(identity)).list();
  crewReadGuard(identity);
  return retainedLateClaimSources(rows, scope, identity.actor);
}

export async function listLateClaims(identity: QueueIdentity, scope: LateClaimScope, afterId: string | null = null) {
  crewReadGuard(identity);
  if (afterId !== null && !isCrewResourceId(afterId)) throw Error('late_claim_cursor_invalid');
  const { data } = await apiClient.get<{ items: LateClaimSummary[]; nextAfterId: string | null }>(pathFor(scope), {
    params: { limit: 50, ...(afterId ? { afterId } : {}) },
  });
  crewReadGuard(identity);
  if (!Array.isArray(data?.items) || (data.nextAfterId !== null && (!isCrewResourceId(data.nextAfterId) || data.nextAfterId === afterId)))
    throw Error('late_claim_readback_invalid');
  for (const row of data.items) validateSummary(row, scope, identity.actor);
  return data;
}

export async function readLateClaim(identity: QueueIdentity, scope: LateClaimScope, id: string) {
  crewReadGuard(identity);
  if (!isCrewResourceId(id)) throw Error('late_claim_scope_invalid');
  const response = await apiClient.get<LateClaim>(`${pathFor(scope)}/${id}`);
  crewReadGuard(identity);
  return validateLateClaim(response.data, response.headers.etag, scope, identity.actor, id);
}

export async function assertLateClaimAssignment(identity: QueueIdentity, scope: LateClaimScope) {
  crewReadGuard(identity);
  const { data, etag } = await getFieldInspectionTaskDetailReal(scope.projectId, scope.taskId);
  crewReadGuard(identity);
  validateCrewTaskDetail(data, etag, scope.projectId, scope.taskId, identity.actor);
  const repair = lateClaimScope(scope.projectId, scope.taskId, data.assignmentId, data.repairContext);
  if (!repair || repair.assignmentId !== scope.assignmentId || repair.bindingId !== scope.bindingId ||
      repair.packageId !== scope.packageId || repair.itemId !== scope.itemId) throw Error('late_claim_assignment_changed');
  if (data.status !== 'InProgress' || data.repairContext?.status !== 'Assigned') throw Error('late_claim_binding_not_current');
  return data;
}

async function verifyRetainedOrigin(identity: QueueIdentity, scope: LateClaimScope, origin: string, finish: boolean) {
  const fact = await readOfflineResource<OfflineItemReceipt>(identity, scope.projectId, 'origins', origin);
  if (fact.originId !== origin || fact.durableAcknowledgment !== false ||
      fact.kind !== (finish ? 'REPAIR_EXECUTION_FINISH' : 'REPAIR_EXECUTION_START') ||
      fact.admission?.projectId !== scope.projectId || fact.admission.taskId !== scope.taskId ||
      fact.admission.assignmentId !== scope.assignmentId || fact.admission.originalActorId !== identity.actor ||
      fact.admission.currentImporterId !== identity.actor || fact.admission.grantId !== null ||
      fact.state !== (finish ? 'PENDING_DEPENDENCY' : 'CONFLICT') || fact.code !== (finish ? blockedDependency : expired))
    throw Error('late_claim_source_invalid');
}

interface CreateInput { startOriginId: string; explanation: string }
interface SubmitInput { finishOriginId: string | null; claimedCompleted: boolean; explanation: string; evidence: LateClaimEvidence[] }
type ClaimCommand = { key: string; type: 'create'; body: CreateInput } |
  { key: string; type: 'submit'; claimId: string; startOriginId: string; version: string; body: SubmitInput };
const commandKind = 'CREW_LATE_CLAIM_COMMAND';

async function commandStore(identity: QueueIdentity, scope: LateClaimScope) {
  crewReadGuard(identity);
  pathFor(scope);
  const db = openDatabase();
  await initDatabase(db);
  crewReadGuard(identity);
  const id = JSON.stringify([identity.partition, identity.scope, scope.projectId, scope.taskId, scope.packageId, scope.itemId, scope.bindingId, scope.assignmentId]);
  return { db, id };
}

export async function pendingLateClaimCommand(identity: QueueIdentity, scope: LateClaimScope): Promise<ClaimCommand | null> {
  const { db, id } = await commandStore(identity, scope);
  const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM local_draft WHERE id=? AND kind=?', id, commandKind);
  crewReadGuard(identity);
  return row ? JSON.parse(row.payload) as ClaimCommand : null;
}

async function storeCommand(identity: QueueIdentity, scope: LateClaimScope, command: ClaimCommand) {
  const { db, id } = await commandStore(identity, scope);
  crewReadGuard(identity);
  const now = new Date().toISOString();
  const saved = await db.runAsync('INSERT OR IGNORE INTO local_draft(id,kind,payload,created_at,updated_at) VALUES(?,?,?,?,?)',
    id, commandKind, JSON.stringify(command), now, now);
  crewReadGuard(identity);
  if (saved.changes !== 1) throw Error('late_claim_command_pending');
}

async function settleCommand(identity: QueueIdentity, scope: LateClaimScope, command: ClaimCommand) {
  const { db, id } = await commandStore(identity, scope);
  crewReadGuard(identity);
  await db.runAsync('DELETE FROM local_draft WHERE id=? AND kind=? AND payload=?', id, commandKind, JSON.stringify(command));
  crewReadGuard(identity);
}

export function lateClaimFailure(error: unknown) {
  const e = error as { message?: string; response?: { status?: number; data?: { code?: string; traceId?: string; correlationId?: string }; headers?: Record<string, unknown> } } | null;
  const response = e?.response;
  const trace = response?.data?.traceId ?? response?.data?.correlationId ?? response?.headers?.['x-correlation-id'];
  return { status: response?.status, code: response?.data?.code ?? (response ? '' : e?.message ?? ''),
    trace: typeof trace === 'string' && /^[a-zA-Z0-9_.:-]{1,100}$/.test(trace) ? trace : null };
}

const terminalWrites = new Set(['validation_error', 'late_claim_source_invalid', 'late_claim_exists', 'concurrency_conflict',
  'invalid_state_transition', 'evidence_pending', 'late_claim_evidence_time_conflict', 'idempotency_key_reused',
  'evidence_version_mismatch']);
// Binding, project and access failures can precede receipt lookup. Preserve the
// command when the server cannot establish the outcome of an earlier dispatch.

async function findExisting(identity: QueueIdentity, scope: LateClaimScope, startOriginId: string) {
  const visited = new Set<string>();
  let afterId: string | null = null;
  do {
    const page = await listLateClaims(identity, scope, afterId);
    for (const item of page.items) {
      const detail = await readLateClaim(identity, scope, item.id);
      if (detail.startOriginId === startOriginId) return detail;
    }
    afterId = page.nextAfterId;
    if (afterId && visited.has(afterId)) throw Error('late_claim_cursor_invalid');
    if (afterId) visited.add(afterId);
  } while (afterId);
  throw Error('late_claim_existing_unavailable');
}

async function sendCommand(identity: QueueIdentity, scope: LateClaimScope, command: ClaimCommand) {
  const claimId = command.type === 'submit' ? command.claimId : undefined;
  const startOriginId = command.type === 'create' ? command.body.startOriginId : command.startOriginId;
  crewReadGuard(identity);
  let response;
  try {
    response = await apiClient.post<LateClaim>(`${pathFor(scope)}${claimId ? `/${claimId}/submissions` : ''}`, JSON.stringify(command.body), {
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': command.key,
        ...(command.type === 'submit' ? { 'If-Match': `"${command.version}"` } : {}) },
    });
  } catch (error) {
    crewReadGuard(identity);
    const { status, code } = lateClaimFailure(error);
    if (status === 409 && code === 'late_claim_exists' && command.type === 'create') {
      const existing = await findExisting(identity, scope, startOriginId);
      await settleCommand(identity, scope, command);
      return existing;
    }
    if ((status === 400 || status === 409) && terminalWrites.has(code)) await settleCommand(identity, scope, command);
    throw error;
  }
  crewReadGuard(identity);
  if (![200, 201].includes(response.status)) throw Error('late_claim_readback_invalid');
  const saved = validateLateClaim(response.data, response.headers.etag, scope, identity.actor, claimId);
  if (saved.startOriginId !== startOriginId || saved.state !== (command.type === 'create' ? 'DRAFT' : 'PENDING_PM'))
    throw Error('late_claim_readback_invalid');
  const latest = await readLateClaim(identity, scope, saved.id);
  if (latest.startOriginId !== startOriginId || latest.revision < saved.revision) throw Error('late_claim_readback_invalid');
  await settleCommand(identity, scope, command);
  return latest;
}

function validateExplanation(explanation: string) {
  if (!explanation.trim() || explanation.length > 2000) throw Error('late_claim_explanation_required');
}

export async function createLateClaim(identity: QueueIdentity, scope: LateClaimScope, startOriginId: string, explanation: string) {
  validateExplanation(explanation);
  if (!(await readLateClaimSources(identity, scope)).some(source => source.startOriginId === startOriginId)) throw Error('late_claim_source_invalid');
  await verifyRetainedOrigin(identity, scope, startOriginId, false);
  await assertLateClaimAssignment(identity, scope);
  const command: ClaimCommand = { type: 'create', key: uuidv4(), body: { startOriginId, explanation } };
  await storeCommand(identity, scope, command);
  return dispatch(identity, scope, command);
}

export async function submitLateClaim(identity: QueueIdentity, scope: LateClaimScope, claim: LateClaim, input: SubmitInput) {
  validateExplanation(input.explanation);
  const head = await readLateClaim(identity, scope, claim.id);
  if (head.version !== claim.version || !lateClaimEditable(head.state)) throw Error('concurrency_conflict');
  if (input.finishOriginId) {
    if (!(await readLateClaimSources(identity, scope)).some(s => s.startOriginId === head.startOriginId && s.finishOriginId === input.finishOriginId))
      throw Error('late_claim_source_invalid');
    await verifyRetainedOrigin(identity, scope, input.finishOriginId, true);
  }
  if ((!input.finishOriginId && input.claimedCompleted) || input.evidence.length > 30 ||
      new Set(input.evidence.map(e => e.fileId)).size !== input.evidence.length || input.evidence.some(e => !isCrewResourceId(e.fileId) ||
      !/^[a-f0-9]{64}$/i.test(e.checksumSha256) || !Number.isFinite(Date.parse(e.capturedAt)))) throw Error('late_claim_evidence_invalid');
  if (input.evidence.length) {
    const runtime = await lateClaimPhotoRuntime(identity, scope, head);
    const draft = await runtime.read();
    for (const entry of input.evidence) {
      const capture = draft?.captures.find(c => c.upload?.fileId === entry.fileId);
      if (!capture?.verified || capture.upload?.status !== 'VERIFIED' || capture.checksum !== entry.checksumSha256 ||
          capture.capturedAt !== entry.capturedAt) throw Error('late_claim_evidence_invalid');
      const file = await getCrewFileMetadata(entry.fileId);
      crewReadGuard(identity);
      if (file.id !== entry.fileId || file.status !== 'VERIFIED' || file.checksumSha256 !== capture.checksum ||
          file.mediaType !== capture.mediaType || file.sizeBytes !== capture.size) throw Error('late_claim_evidence_invalid');
    }
  }
  await assertLateClaimAssignment(identity, scope);
  const command: ClaimCommand = { type: 'submit', key: uuidv4(), claimId: head.id,
    startOriginId: head.startOriginId, version: head.version, body: input };
  await storeCommand(identity, scope, command);
  return dispatch(identity, scope, command);
}

const sending = new Set<string>();
async function dispatch(identity: QueueIdentity, scope: LateClaimScope, command: ClaimCommand) {
  const { id } = await commandStore(identity, scope);
  if (sending.has(id)) throw Error('late_claim_command_pending');
  sending.add(id);
  try {
    const pending = await pendingLateClaimCommand(identity, scope);
    if (JSON.stringify(pending) !== JSON.stringify(command)) throw Error('late_claim_command_missing');
    return await sendCommand(identity, scope, command);
  } finally {
    sending.delete(id);
  }
}

export async function replayLateClaim(identity: QueueIdentity, scope: LateClaimScope) {
  const command = await pendingLateClaimCommand(identity, scope);
  if (!command) throw Error('late_claim_command_missing');
  // The server still checks current access before returning a previous receipt.
  return dispatch(identity, scope, command);
}

const photoKind = 'CREW_LATE_CLAIM_AFTER';
export async function lateClaimPhotoRuntime(identity: QueueIdentity, scope: LateClaimScope, claim: LateClaim): Promise<FieldRuntime> {
  const { db, id } = await commandStore(identity, scope);
  const key = JSON.stringify([id, claim.id]);
  const context = { actor: identity.actor, scope: identity.scope, environment: identity.environment,
    projectId: scope.projectId, taskId: scope.taskId };
  const runtime = await openFieldRuntime(context, identity);
  async function assertEditableAfter() {
    const current = await readLateClaim(identity, scope, claim.id);
    if (current.version !== claim.version || !lateClaimEditable(current.state)) throw Error('concurrency_conflict');
    const task = await assertLateClaimAssignment(identity, scope);
    if (task.purpose !== 'PostRepair' || task.mode !== 'CONDITIONAL_FT') throw Error('late_claim_after_not_allowed');
    // Recheck the signed admission before allowing the existing PostRepair upload workflow.
    await verifyRetainedOrigin(identity, scope, current.startOriginId, false);
    if (await pendingLateClaimCommand(identity, scope)) throw Error('late_claim_command_pending');
  }
  return {
    ...runtime,
    lateClaimAfter: assertEditableAfter,
    async read() {
      crewReadGuard(identity);
      const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM local_draft WHERE id=? AND kind=?', key, photoKind);
      crewReadGuard(identity);
      if (!row) return newFieldDraft(context);
      const draft = decodeFieldDraft(row.payload);
      if (Object.entries(context).some(([name, value]) => draft[name as keyof typeof context] !== value) ||
          !Array.isArray(draft.captures) || draft.command || draft.repairClaim || draft.offlineStart ||
          draft.captures.some(c => c.purpose !== 'AFTER' || !c.postRepairCapture || c.offlineUpload))
        throw Error('late_claim_evidence_invalid');
      return draft;
    },
    async write(draft) {
      crewReadGuard(identity);
      await saveDraft(db, key, photoKind, { ...draft });
      crewReadGuard(identity);
    },
  };
}
