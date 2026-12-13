import { apiClient } from './client';
import { getCrewFileMetadata, getFieldInspectionTaskDetailReal, isCrewResourceId, isRepairItemVersion, validateCrewTaskDetail } from './crewApi';
import { assertNormalOfflineBatch, fastTrackExpiryCode as expired, openOfflineJournal, sameOfflinePartition, type OfflineJournalRecord } from './crewOfflineJournal';
import { signedRepairSnapshotMatches, type OfflineRecord } from './crewOfflineProtocol';
import { p1BatchParts } from './crewFastTrackP1Contract';
import { crewReadGuard } from './crewSafetyWorkflow';
import { readOfflineResource, validateBatch, type OfflineBatchReceipt, type OfflineItemReceipt } from './crewOfflineWorkflow';
import { initDatabase, openDatabase, saveDraft } from '../offline/database';
import { uuidv4 } from '../utils/uuid';
import { decodeFieldDraft, newFieldDraft, openFieldRuntime, readHistoricalFieldDraft, signedCaptureReady, type FieldDraft, type FieldRuntime } from './crewFieldDraft';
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
    source: { startOriginId: string; finishOriginId?: string | null; claimedStartAt: string; claimedFinishAt?: string | null;
      startEffectId?: string; startContentHash?: string; deviceRegistrationId?: string; authorizationId?: string; assessmentId?: string };
    evidence: { fileId: string; checksumSha256: string; claimedCapturedAt: string }[];
  })[];
}

export interface RetainedLateClaimSource { startOriginId: string; finishOriginId: string | null; fastTrackP1?: true }
interface SignedOperation {
  originId: string; effectId: string; kind: string; originalActorId: string; snapshotId: string;
  taskId: string; assignmentId: string; sourceDeviceId: string; dependencies: string[];
  repair?: { resourceId: string; finish?: { executionStartId?: string } };
}
const blockedDependency = 'dependency_not_committed';
const p1Expired = 'fast_track_offline_sync_deadline_exceeded';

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

function retainedLateClaimOperations(rows: readonly OfflineJournalRecord[], scope: LateClaimScope, actor: string) {
  const candidates = new Map<string, { operation: SignedOperation; receipt: OfflineItemReceipt; row: OfflineJournalRecord }>();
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
          operation.originalActorId !== actor || operation.sourceDeviceId !== row.proof.deviceId) continue;
      const historical = rows.find(snapshot => snapshot.projectId === scope.projectId && sameOfflinePartition(snapshot.identity,row.identity) &&
        snapshot.phase === 'RECONCILED' && snapshot.proof.kind === 'snapshot' &&
        (snapshot.receipt as OfflineRecord)?.id === operation.snapshotId)?.receipt as OfflineRecord | undefined;
      if ((historical?.snapshot as {repair?:{mode?:string}})?.repair?.mode !== 'FastTrack' ||
          !signedRepairSnapshotMatches(historical,{...operation},row.proof.registrationId,{...scope,actor})) continue;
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
      if (!result || result.durableAcknowledgment !== false || operation.effectId !== operation.originId ||
          (operation.kind === 'REPAIR_EXECUTION_START' && !checkpoint)) continue;
      if (candidates.has(operation.originId)) ambiguous.add(operation.originId);
      candidates.set(operation.originId, { operation, row, receipt: checkpoint ? { ...result, ...checkpoint } : result });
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
  const result = [];
  for (const start of candidates.values()) {
    const p1 = start.row.proof.fastTrackP1 === true;
    if (ambiguous.has(start.operation.originId) || committed.has(start.operation.originId) || start.operation.kind !== 'REPAIR_EXECUTION_START' || start.receipt.state !== 'CONFLICT' || start.receipt.code !== (p1 ? p1Expired : expired)) continue;
    const finishes = [...candidates.values()].filter(finish => {
      const op = finish.operation;
      return !ambiguous.has(op.originId) && !committed.has(op.originId) && op.kind === 'REPAIR_EXECUTION_FINISH' && finish.receipt.state === 'PENDING_DEPENDENCY' &&
        (p1 ? finish.row.id === start.row.id : finish.row.proof.fastTrackP1 !== true) &&
        finish.receipt.code === blockedDependency && finish.row.proof.registrationId === start.row.proof.registrationId && op.sourceDeviceId === start.operation.sourceDeviceId &&
        op.repair?.finish?.executionStartId === start.operation.effectId && dependsOn(op, start.operation);
    });
    if (p1) {
      const parts = p1BatchParts(JSON.parse(start.row.body).operations ?? []);
      const batch = start.row.receipt as OfflineBatchReceipt;
      const report = parts && batch.items.find(item => item.originId === parts.report.originId && item.kind === 'FIELD_SUBMISSION');
      if (!parts || parts.start.originId !== start.operation.originId || finishes.length !== 1 ||
        parts.finish.originId !== finishes[0].operation.originId || report?.durableAcknowledgment !== false ||
        report.state !== 'PENDING_DEPENDENCY' || report.code !== blockedDependency) continue;
    }
    result.push({ start, finish: finishes.length === 1 ? finishes[0] : null });
  }
  return result;
}

export function retainedLateClaimSources(rows: readonly OfflineJournalRecord[], scope: LateClaimScope, actor: string): RetainedLateClaimSource[] {
  return retainedLateClaimOperations(rows,scope,actor).map(({start,finish})=>({
    startOriginId:start.operation.originId,finishOriginId:finish?.operation.originId??null,
    ...(start.row.proof.fastTrackP1===true ? {fastTrackP1:true as const} : {}),
  }));
}

export async function readLateClaimSources(identity: QueueIdentity, scope: LateClaimScope, trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
  crewReadGuard(identity);
  const rows = await (await openOfflineJournal(identity)).list(trace);
  crewReadGuard(identity);
  return retainedLateClaimSources(rows.filter(row=>sameOfflinePartition(row.identity,identity)), scope, identity.actor);
}

export async function confirmLateClaimSources(identity: QueueIdentity, scope: LateClaimScope, trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
  const sources = await readLateClaimSources(identity,scope,trace);
  if (!sources.length) return sources;
  const endDetail=trace?.begin('API-080');
  await assertLateClaimAssignment(identity,scope).finally(() => endDetail?.());
  const confirmed: RetainedLateClaimSource[] = [];
  for (const source of sources) {
    try {
      await verifyRetainedOrigin(identity,scope,source.startOriginId,false,trace);
    } catch (error) {
      if ((error as Error)?.message === 'late_claim_source_invalid') continue;
      throw error;
    }
    confirmed.push(source);
  }
  return confirmed;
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

async function verifyRetainedOrigin(identity: QueueIdentity, scope: LateClaimScope, origin: string, finish: boolean,
  trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
  const rows = await (await openOfflineJournal(identity)).list(trace);crewReadGuard(identity);
  const source = retainedLateClaimOperations(rows.filter(row=>sameOfflinePartition(row.identity,identity)),scope,identity.actor)
    .map(pair=>finish?pair.finish:pair.start).find(member=>member?.operation.originId===origin);
  if (!source) throw Error('late_claim_source_invalid');
  const endOrigin=trace?.begin('signed-origin');
  const fact = await readOfflineResource<OfflineItemReceipt>(identity, scope.projectId, 'origins', origin).finally(() => endOrigin?.());
  crewReadGuard(identity);
  const batch = source.row.receipt as OfflineBatchReceipt, admission = fact.admission;
  if (fact.originId !== origin || fact.durableAcknowledgment !== false ||
      fact.kind !== (finish ? 'REPAIR_EXECUTION_FINISH' : 'REPAIR_EXECUTION_START') ||
      fact.effectId !== null || fact.canonicalOriginId !== null ||
      admission?.projectId !== scope.projectId || admission.taskId !== scope.taskId ||
      admission.assignmentId !== scope.assignmentId || admission.originalActorId !== identity.actor ||
      admission.currentImporterId !== identity.actor || admission.grantId !== null ||
      admission.originId !== origin || admission.snapshotId !== source.operation.snapshotId ||
      admission.sourceDeviceRegistrationId !== source.row.proof.registrationId ||
      admission.sourceBatchId !== source.row.proof.sourceBatchId || admission.batchId !== batch.batchId ||
      fact.state !== (finish ? 'PENDING_DEPENDENCY' : 'CONFLICT') ||
      fact.code !== (finish ? blockedDependency : source.row.proof.fastTrackP1===true ? p1Expired : expired))
    throw Error('late_claim_source_invalid');
  return source;
}

/** P1 AFTER is owned by the original signed submission admission. */
export async function readLateClaimP1After(identity: QueueIdentity, scope: LateClaimScope, startOriginId: string) {
  const { row } = await verifyRetainedOrigin(identity, scope, startOriginId, false);
  const parts = row.proof.fastTrackP1 === true && p1BatchParts(JSON.parse(row.body).operations ?? []);
  if (!parts || typeof parts.report.originId !== 'string') throw Error('late_claim_source_invalid');
  const fact = await readOfflineResource<OfflineItemReceipt>(identity, scope.projectId, 'origins', parts.report.originId);
  crewReadGuard(identity);
  if (fact.originId !== parts.report.originId || fact.kind !== 'FIELD_SUBMISSION' || fact.durableAcknowledgment !== false ||
    fact.state !== 'PENDING_DEPENDENCY' || fact.code !== blockedDependency) throw Error('late_claim_source_invalid');
  const { validateAdmissionSource } = await import('./crewOfflineAdmission');
  const { admission, evidence } = validateAdmissionSource(row, fact);
  if (!evidence.length || evidence.length > 100 || !evidence.every(e => e.purpose === 'AFTER' &&
    e.fileId === null && e.attemptChecklist === 'POST_REPAIR_CAPTURE' && Number.isFinite(Date.parse(String(e.capturedAt)))))
    throw Error('late_claim_evidence_invalid');
  return evidence.map(e => {
    const remote = admission.captures.find(c => c.captureOriginId === e.captureOriginId);
    if (remote?.uploadStatus !== 'VERIFIED' || !isCrewResourceId(remote.fileId)) throw Error('evidence_pending');
    return { fileId:remote.fileId!, checksumSha256:String(e.checksumSha256), capturedAt:String(e.capturedAt) };
  });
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
  const endpoint = `${pathFor(scope)}${claimId ? `/${claimId}/submissions` : ''}`;
  let response;
  try {
    response = await apiClient.post<LateClaim>(endpoint, JSON.stringify(command.body), {
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': command.key,
        ...(command.type === 'submit' ? { 'If-Match': `"${command.version}"` } : {}) },
    });
  } catch (error) {
    crewReadGuard(identity);
    const { status, code, trace } = lateClaimFailure(error);
    if (code === 'late_claim_source_invalid') {
      const {db,id}=await commandStore(identity,scope);
      await saveDraft(db,JSON.stringify([id,'diagnostic']),'CREW_LATE_CLAIM_DIAGNOSTIC',
        {code,correlationId:trace,endpoint,recordedAt:new Date().toISOString()});
      crewReadGuard(identity);
    }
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
  await verifyRetainedOrigin(identity, scope, startOriginId, false);
  await assertLateClaimAssignment(identity, scope);
  const command: ClaimCommand = { type: 'create', key: uuidv4(), body: { startOriginId, explanation } };
  await storeCommand(identity, scope, command);
  return dispatch(identity, scope, command);
}

export async function submitLateClaim(identity: QueueIdentity, scope: LateClaimScope, claim: LateClaim, input: SubmitInput) {
  validateExplanation(input.explanation);
  const head = await readLateClaim(identity, scope, claim.id);
  if (head.version !== claim.version || head.startOriginId !== claim.startOriginId || !lateClaimEditable(head.state))
    throw Error('concurrency_conflict');
  const source = await verifyRetainedOrigin(identity, scope, head.startOriginId, false);
  const p1 = source.row.proof.fastTrackP1 === true;
  if (input.finishOriginId) {
    if (!(await readLateClaimSources(identity, scope)).some(s => s.startOriginId === head.startOriginId && s.finishOriginId === input.finishOriginId))
      throw Error('late_claim_source_invalid');
    await verifyRetainedOrigin(identity, scope, input.finishOriginId, true);
  }
  const signedAfter = p1 ? await readLateClaimP1After(identity, scope, head.startOriginId) : null;
  if (p1 && (!input.finishOriginId || !signedAfter ||
    input.evidence.length !== signedAfter.length || !signedAfter.every(a => input.evidence.some(e =>
      e.fileId === a.fileId && e.checksumSha256 === a.checksumSha256 && e.capturedAt === a.capturedAt))))
    throw Error('late_claim_evidence_invalid');
  const evidence = new Map<string, LateClaimEvidence>();
  if (head.state === 'SUPPLEMENT_REQUIRED') {
    const prior = [...head.history].reverse().find(entry => entry.kind === 'SUBMITTED');
    for (const photo of prior?.evidence ?? []) evidence.set(photo.fileId, {
      fileId: photo.fileId, checksumSha256: photo.checksumSha256, capturedAt: photo.claimedCapturedAt,
    });
  }
  for (const photo of input.evidence) {
    const prior = evidence.get(photo.fileId);
    if (prior && (prior.checksumSha256 !== photo.checksumSha256 || Date.parse(prior.capturedAt) !== Date.parse(photo.capturedAt)))
      throw Error('late_claim_evidence_invalid');
    evidence.set(photo.fileId, photo);
  }
  const newIds = new Set(input.evidence.map(entry => entry.fileId));
  if ((!input.finishOriginId && input.claimedCompleted) || evidence.size > (p1 ? 100 : 30) || newIds.size !== input.evidence.length)
    throw Error('late_claim_evidence_invalid');
  const draft = !p1 && input.evidence.length ? await (await lateClaimPhotoRuntime(identity, scope, head)).read() : null;
  for (const entry of evidence.values()) {
    if (!isCrewResourceId(entry.fileId) || !/^[a-f0-9]{64}$/i.test(entry.checksumSha256) || !Number.isFinite(Date.parse(entry.capturedAt)))
      throw Error('late_claim_evidence_invalid');
    const capture = draft?.captures.find(c => c.upload?.fileId === entry.fileId);
    if (p1 && !signedAfter?.some(a => a.fileId === entry.fileId && a.checksumSha256 === entry.checksumSha256 &&
        Date.parse(a.capturedAt) === Date.parse(entry.capturedAt))) throw Error('late_claim_evidence_invalid');
    if (!p1 && newIds.has(entry.fileId) && (!capture?.verified || capture.upload?.status !== 'VERIFIED' ||
        capture.checksum !== entry.checksumSha256 || capture.capturedAt !== entry.capturedAt))
      throw Error('late_claim_evidence_invalid');
    const file = await getCrewFileMetadata(entry.fileId);
    crewReadGuard(identity);
    if (file.id !== entry.fileId || file.status !== 'VERIFIED' || file.checksumSha256 !== entry.checksumSha256 ||
        (capture && (file.mediaType !== capture.mediaType || file.sizeBytes !== capture.size)))
      throw Error('late_claim_evidence_invalid');
  }
  await assertLateClaimAssignment(identity, scope);
  const command: ClaimCommand = { type: 'submit', key: uuidv4(), claimId: head.id,
    startOriginId: head.startOriginId, version: head.version, body: { ...input, evidence: [...evidence.values()] } };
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

/** Restore evidence from the sealed dossier into a separate upload draft. */
export async function reuseLateClaimAfter(identity: QueueIdentity, scope: LateClaimScope, claim: LateClaim) {
  const sources=await readLateClaimSources(identity,scope);
  const finishOrigin=sources.find(source=>source.startOriginId===claim.startOriginId)?.finishOriginId;
  if(!finishOrigin)throw Error('late_claim_original_after_unavailable');
  const start=await verifyRetainedOrigin(identity,scope,claim.startOriginId,false);
  const finish=await verifyRetainedOrigin(identity,scope,finishOrigin,true);
  const pin=claim.history[0]?.source;
  if(start.row.id!==finish.row.id||start.row.proof.fastTrackDossier!==true||
    pin?.startOriginId!==start.operation.originId||pin.startEffectId!==start.operation.effectId||
    pin.deviceRegistrationId!==start.row.proof.registrationId)throw Error('late_claim_original_after_unavailable');
  const context={actor:identity.actor,scope:identity.scope,environment:identity.environment,projectId:scope.projectId,taskId:scope.taskId};
  const original=await readHistoricalFieldDraft(context,start.row.identity.scope);crewReadGuard(identity);
  const progress=assertNormalOfflineBatch(start.row,original,identity);
  const startOp=progress.operations[0],finishOp=progress.operations[1],claimSource=original.repairClaim;
  if(!progress.fastTrack||progress.bindingId!==scope.bindingId||progress.packageId!==scope.packageId||progress.itemId!==scope.itemId||
    startOp.assignmentId!==scope.assignmentId||pin.startContentHash!==startOp.corePayloadHash||
    pin.authorizationId!==progress.fastTrack.authorizationId||pin.assessmentId!==progress.fastTrack.assessmentId||
    finishOp.originId!==finishOrigin||claimSource?.signedFinishOriginId!==finishOrigin||
    claimSource.executionStartId!==start.operation.effectId||!Number.isFinite(Date.parse(claimSource.finishAt)))
    throw Error('late_claim_source_invalid');
  const runtime=await lateClaimPhotoRuntime(identity,scope,claim);
  await runtime.lateClaimAfter?.();
  const draft=await runtime.read();
  if(!draft||!runtime.readSealedPhoto)throw Error('late_claim_original_after_unavailable');
  const photos=original.captures.filter(photo=>photo.purpose==='AFTER');
  if(!photos.length)throw Error('late_claim_original_after_unavailable');
  const additions=[];
  for(const photo of photos){
    const existing=draft.captures.find(c=>c.id===photo.id);
    if(existing){
      if(existing.checksum!==photo.checksum||existing.capturedAt!==photo.capturedAt||existing.size!==photo.size||
        existing.mediaType!==photo.mediaType||existing.purpose!==photo.purpose||
        JSON.stringify(existing.vault)!==JSON.stringify(photo.vault))throw Error('late_claim_evidence_invalid');
      continue;
    }
    const capturedAt=Date.parse(photo.capturedAt??'');
    if(!photo.postRepairCapture||!photo.localOnly||photo.upload||!signedCaptureReady(photo)||
      !Number.isFinite(capturedAt)||capturedAt<Date.parse(claimSource.finishAt)||capturedAt>Date.now())
      throw Error('late_claim_evidence_invalid');
    const bytes=await runtime.readSealedPhoto(photo);crewReadGuard(identity);
    if(bytes.length!==photo.size)throw Error('late_claim_evidence_invalid');
    crewReadGuard(identity);
    additions.push({...photo,createKey:uuidv4(),completeKey:uuidv4(),parts:[]});
  }
  if(draft.captures.length+additions.length>30)throw Error('late_claim_evidence_invalid');
  if(additions.length){
    await runtime.lateClaimAfter?.();
    draft.captures.push(...additions);
    await runtime.write(draft);
  }
  return draft;
}

export async function lateClaimPhotoRuntime(identity: QueueIdentity, scope: LateClaimScope, claim: LateClaim): Promise<FieldRuntime> {
  const { db, id } = await commandStore(identity, scope);
  const key = JSON.stringify([id, claim.id]);
  const context = { actor: identity.actor, scope: identity.scope, environment: identity.environment,
    projectId: scope.projectId, taskId: scope.taskId };
  const runtime = await openFieldRuntime(context, identity);
  let loaded: string | null | undefined;
  async function assertEditableAfter() {
    const current = await readLateClaim(identity, scope, claim.id);
    if (current.version !== claim.version || current.startOriginId !== claim.startOriginId || !lateClaimEditable(current.state))
      throw Error('concurrency_conflict');
    const task = await assertLateClaimAssignment(identity, scope);
    if (task.purpose !== 'PostRepair' || task.mode !== 'CONDITIONAL_FT') throw Error('late_claim_after_not_allowed');
    // Recheck the signed admission before allowing the existing PostRepair upload workflow.
    const source = await verifyRetainedOrigin(identity, scope, current.startOriginId, false);
    if (source.row.proof.fastTrackP1 === true) throw Error('late_claim_evidence_invalid');
    if (await pendingLateClaimCommand(identity, scope)) throw Error('late_claim_command_pending');
  }
  return {
    ...runtime,
    lateClaimAfter: assertEditableAfter,
    async read() {
      crewReadGuard(identity);
      const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM local_draft WHERE id=? AND kind=?', key, photoKind);
      crewReadGuard(identity);
      loaded = row?.payload ?? null;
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
      if(loaded===undefined)throw Error('late_claim_evidence_invalid');
      const payload=JSON.stringify(draft),now=new Date().toISOString();
      const result=loaded===null
        ? await db.runAsync('INSERT OR IGNORE INTO local_draft (id,kind,payload,created_at,updated_at) VALUES (?,?,?,?,?)',key,photoKind,payload,now,now)
        : await db.runAsync('UPDATE local_draft SET payload=?,updated_at=? WHERE id=? AND kind=? AND payload=?',payload,now,key,photoKind,loaded);
      crewReadGuard(identity);
      if(result.changes!==1)throw Error('concurrency_conflict');
      loaded=payload;
    },
  };
}
