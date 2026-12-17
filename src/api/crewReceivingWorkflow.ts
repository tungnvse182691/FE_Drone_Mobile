import { randomUUID } from 'expo-crypto';
import { apiClient } from './client';
import { isCrewResourceId, isRepairItemVersion, listCrewProjectsReal } from './crewApi';
import { messageForProblem, type ApiId } from './errorCatalog';
import { currentReceivingIdentity, sameReceivingIdentity, openReceivingJournal, isReceivingSource, isReceivingRejection,
  type ReceivingIdentity, type ReceivingSource, type ReceivingCommand, type ReceivingRejection } from './crewReceivingDraft';

export interface ReceivingView {
  id:string; projectId:string; kind:string; sourceKind:string; sourceId:string; sourceVersion:string;
  scopeId:string; responsibleActorId:string|null; responsibleRole:string; requestedAt:string;
  receivingState:string; waitingSeconds:number; acknowledgmentId:string|null; acknowledgedBy:string|null;
  acknowledgedAt:string|null; claimedDeviceAt:string|null; completedAt:string|null; version:string;
  originalDueAt?:string|null; currentDueAt?:string|null;
}
export interface ReceivingRuntime {
  current:()=>ReceivingIdentity|null; uuid:()=>string; http:Pick<typeof apiClient,'get'|'post'>;
  journal:(i:ReceivingIdentity)=>ReturnType<typeof openReceivingJournal>;
}
export function receivingRuntime(i:ReceivingIdentity):ReceivingRuntime {
  return {current:()=>currentReceivingIdentity(i.projectId),uuid:randomUUID,http:apiClient,journal:openReceivingJournal};
}
function guard(i:ReceivingIdentity,r:ReceivingRuntime) {if(!sameReceivingIdentity(i,r.current()))throw Error('receiving_session_changed');}
async function guarded<T>(i:ReceivingIdentity,r:ReceivingRuntime,fn:()=>Promise<T>) {
  guard(i,r);
  try { return await fn(); }
  finally { guard(i,r); }
}
function base(i:ReceivingIdentity) {if(!isCrewResourceId(i.projectId))throw Error('receiving_identity_invalid');return `/projects/${i.projectId}/receiving-requests`;}
function receivingOwner(v: ReceivingView, i: ReceivingIdentity) {
  return !!v && isCrewResourceId(v.id) && isCrewResourceId(i.projectId) && v.projectId === i.projectId &&
    isCrewResourceId(i.actor) && v.responsibleActorId === i.actor && v.responsibleRole === 'RepairCrew' &&
    isRepairItemVersion(v.version);
}
export function validateReceiving(v:ReceivingView,i:ReceivingIdentity,id?:string):void {
  if (!receivingOwner(v, i) || (id && v.id !== id)) throw Error('receiving_owner_or_version_invalid');
}

function sourceOf(v: ReceivingView): ReceivingSource {
  if (!isReceivingSource(v)) throw Error('receiving_ack_unconfirmed');
  return { kind: v.kind, sourceKind: v.sourceKind, sourceId: v.sourceId, sourceVersion: v.sourceVersion,
    scopeId: v.scopeId, requestedAt: v.requestedAt };
}

function matchesSource(v: ReceivingView, source: ReceivingSource) {
  return v.kind === source.kind && v.sourceKind === source.sourceKind && v.sourceId === source.sourceId &&
    v.sourceVersion === source.sourceVersion && v.scopeId === source.scopeId && v.requestedAt === source.requestedAt;
}

function receivingInstant(value: unknown) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d{1,7})?(Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/.exec(value);
  if (!match || match[1].startsWith('0000')) return null;
  const wall = new Date(`${match[1]}Z`);
  if (!Number.isFinite(wall.getTime()) || wall.toISOString().slice(0, 19) !== match[1]) return null;
  return { seconds: Date.parse(`${match[1]}${match[3]}`) / 1000, fraction: Number(match[2] ?? 0) };
}

function secondsBetween(
  later: NonNullable<ReturnType<typeof receivingInstant>>,
  earlier: NonNullable<ReturnType<typeof receivingInstant>>,
) {
  return (later.seconds - earlier.seconds) + (later.fraction - earlier.fraction);
}

export type ReceivingAckState = 'PENDING' | 'ACKNOWLEDGED' | 'CLOSED' | 'CLOSED_ACKNOWLEDGED' | 'INCONSISTENT';

export function assessReceivingAck(v: ReceivingView, i: ReceivingIdentity, source?: ReceivingSource): ReceivingAckState {
  if (!receivingOwner(v, i) || !isReceivingSource(v) || (source && !matchesSource(v, source)) ||
      !Number.isFinite(v.waitingSeconds) || v.waitingSeconds < 0) return 'INCONSISTENT';
  const requested = receivingInstant(v.requestedAt);
  const completed = receivingInstant(v.completedAt);
  if (!requested || (v.completedAt !== null && (!completed || secondsBetween(completed, requested) < 0))) {
    return 'INCONSISTENT';
  }
  if (v.acknowledgmentId === null && v.acknowledgedBy === null && v.acknowledgedAt === null) {
    if (v.receivingState !== 'Chưa xác nhận nhận') return 'INCONSISTENT';
    return completed ? 'CLOSED' : 'PENDING';
  }
  const acknowledged = receivingInstant(v.acknowledgedAt);
  if (!isCrewResourceId(v.acknowledgmentId) || v.acknowledgedBy !== i.actor || !acknowledged ||
      v.receivingState !== 'Đã nhận yêu cầu') return 'INCONSISTENT';
  const elapsed = secondsBetween(acknowledged, requested);
  if (elapsed < 0 || (completed && secondsBetween(completed, acknowledged) < 0) ||
      Math.abs(elapsed - v.waitingSeconds) > 0.000001) return 'INCONSISTENT';
  return completed ? 'CLOSED_ACKNOWLEDGED' : 'ACKNOWLEDGED';
}
export async function discoverReceivingProjects(i:ReceivingIdentity,cursor?:string,r=receivingRuntime(i)) {
  return guarded(i,r,()=>listCrewProjectsReal({cursor,limit:25}));
}
export async function listReceiving(i:ReceivingIdentity,params:{scopeId?:string;after?:string;limit?:number}={},r=receivingRuntime(i)) {
  if((params.after&&!isCrewResourceId(params.after)) || (params.scopeId&&!isCrewResourceId(params.scopeId)) ||
      (params.limit!=null&&(!Number.isInteger(params.limit)||params.limit<1||params.limit>100)))throw Error('receiving_query_invalid');
  const response=await guarded(i,r,()=>r.http.get<{items:ReceivingView[];continuation:string|null}>(base(i),{params}));
  response.data.items.forEach(v=>validateReceiving(v,i));
  if(response.data.continuation!==null&&!isCrewResourceId(response.data.continuation))throw Error('receiving_cursor_invalid');
  const receipts = response.data.items.filter(view => isAcknowledged(assessReceivingAck(view, i)));
  const needsReviewIds: string[] = [];
  if (receipts.length) {
    try {
      const journal = await guarded(i, r, () => r.journal(i));
      const results = await guarded(i, r, () => Promise.allSettled(receipts.map(view => journal.read(view.id))));
      results.forEach((result, index) => {
        const view = receipts[index];
        if (result.status === 'rejected' || !isAcknowledged(assessReceivingAck(view, i, result.value?.source))) {
          needsReviewIds.push(view.id);
        }
      });
    } catch {
      guard(i, r);
      needsReviewIds.push(...receipts.map(view => view.id));
    }
  }
  return { ...response.data, needsReviewIds };
}
export async function readReceiving(i:ReceivingIdentity,id:string,r=receivingRuntime(i)) {
  if(!isCrewResourceId(id))throw Error('receiving_identity_invalid');
  const response=await guarded(i,r,()=>r.http.get<ReceivingView>(`${base(i)}/${id}`));
  validateReceiving(response.data,i,id);
  if(response.headers.etag!==`"${response.data.version}"`)throw Error('receiving_etag_invalid');
  return response.data;
}
export class ReceivingAckUnknownOutcome extends Error {
  constructor(cause: unknown) {
    super('receiving_ack_unknown_outcome', { cause });
  }
}

export function receivingSourceChanged(error: unknown): boolean {
  const cause = error instanceof ReceivingAckUnknownOutcome ? error.cause : error;
  return cause instanceof Error && cause.message === 'receiving_intent_source_changed';
}

function definitiveRejection(error: unknown): ReceivingRejection | null {
  const response = (error as { response?: { status?: number; data?: { code?: string } } } | null)?.response;
  const status = response?.status;
  const code = response?.data?.code;
  return typeof status === 'number' && typeof code === 'string' && isReceivingRejection(status, code)
    ? { status, code } : null;
}

export function receivingErrorMessage(error: unknown, operation: Extract<ApiId, 'API-135' | 'API-136' | 'API-137'>) {
  switch (error instanceof Error ? error.message : undefined) {
    case 'receiving_ack_unknown_outcome':
      return 'Chưa xác nhận được kết quả. Hãy tải lại chi tiết để kiểm tra trạng thái trên máy chủ.';
    case 'receiving_ack_unconfirmed':
    case 'receiving_readback_inconsistent':
      return 'Dữ liệu xác nhận chưa đầy đủ. Hãy tải lại chi tiết yêu cầu.';
    case 'receiving_intent_source_changed':
      return 'Nguồn yêu cầu hiện tại khác với lần xác nhận đã lưu. Cần đối soát trước khi tiếp tục.';
    case 'receiving_intent_source_missing':
      return 'Thiếu thông tin để kiểm tra lần xác nhận đã lưu. Cần đối soát trước khi tiếp tục.';
    case 'receiving_intent_version_changed':
      return 'Yêu cầu đã thay đổi kể từ lần xác nhận đã lưu. Cần đối soát trước khi tiếp tục.';
    case 'receiving_request_closed':
      return 'Yêu cầu đã đóng. Hãy tải lại chi tiết để xem trạng thái hiện tại.';
    case 'receiving_session_changed':
      return 'Phiên đăng nhập đã thay đổi. Hãy mở lại yêu cầu trong phiên hiện tại.';
  }
  const response = (error as { response?: { data?: unknown } } | null)?.response;
  return messageForProblem(response?.data, operation);
}

function isAcknowledged(state: ReceivingAckState) {
  return state === 'ACKNOWLEDGED' || state === 'CLOSED_ACKNOWLEDGED';
}

function previousRejection(command: ReceivingCommand) {
  const failure = { response: { status: command.rejection?.status, data: { code: command.rejection?.code } } };
  return command.rejection?.outcome === 'REJECTED' ? failure : new ReceivingAckUnknownOutcome(failure);
}

function pendingBlockedReason(view: ReceivingView, command: ReceivingCommand | null): unknown {
  if (!command) return null;
  if (command.phase === 'CONFIRMED') return Error('receiving_readback_inconsistent');
  if (command.rejection) return previousRejection(command);
  if (!command.source) return Error('receiving_intent_source_missing');
  if (command.version !== view.version) return Error('receiving_intent_version_changed');
  return null;
}

/** A detail refresh uses only GET on the server. A verified receipt can settle the local journal. */
export async function readReceivingForAck(i: ReceivingIdentity, id: string, r = receivingRuntime(i)) {
  const view = await readReceiving(i, id, r);
  const journal = await guarded(i, r, () => r.journal(i));
  const command = await guarded(i, r, () => journal.read(id));
  const sourceChanged = !!command?.source && !matchesSource(view, command.source);
  const state = assessReceivingAck(view, i, command?.source);
  if (isAcknowledged(state) && command?.source && command.phase !== 'CONFIRMED') {
    await guarded(i, r, () => journal.confirm(command));
  }
  const blocked = sourceChanged ? Error('receiving_intent_source_changed') :
    state === 'PENDING' ? pendingBlockedReason(view, command) : null;
  const action: 'retry' | 'acknowledge' | null = state === 'PENDING' && !blocked ? (command ? 'retry' : 'acknowledge') : null;
  return { view, action, blocked, sourceChanged };
}
const busy=new Set<string>();
/** Explicit user intent only. Never regenerate a pending command, including after 409. */
export async function acknowledgeReceiving(i:ReceivingIdentity,id:string,r=receivingRuntime(i)) {
  const lock = JSON.stringify([i.environment, i.actor, i.projectId, id]);
  if (busy.has(lock)) throw Error('receiving_busy');
  busy.add(lock);
  try {
    const journal = await guarded(i, r, () => r.journal(i));
    const previousCommand = await guarded(i, r, () => journal.read(id));
    const view = await readReceiving(i, id, r);
    if (previousCommand?.source && !matchesSource(view, previousCommand.source)) throw Error('receiving_intent_source_changed');
    const state = assessReceivingAck(view, i, previousCommand?.source);
    if (isAcknowledged(state)) {
      if (previousCommand?.source && previousCommand.phase !== 'CONFIRMED') {
        await guarded(i, r, () => journal.confirm(previousCommand));
      }
      return view;
    }
    if (state === 'INCONSISTENT') throw Error('receiving_ack_unconfirmed');
    if (state === 'CLOSED') throw Error('receiving_request_closed');
    const blocked = pendingBlockedReason(view, previousCommand);
    if (blocked) throw blocked;
    const source = sourceOf(view);
    let command = previousCommand ?? await guarded(i, r, () => journal.prepare({
      identity: i, requestId: id, key: r.uuid(), version: view.version, body: { claimedDeviceAt: null }, phase: 'PENDING',
      source,
    }));
    // A fresh recipient read authorizes a retry under the current session. Keep the original command intact.
    let failure: unknown;
    try {
      await guarded(i, r, () => r.http.post(`${base(i)}/${id}/ack`, command.body, {
        headers: { 'If-Match': `"${command.version}"`, 'Idempotency-Key': command.key },
      }));
    } catch (error) {
      guard(i, r);
      failure = error;
    }
    const rejection = definitiveRejection(failure);
    if (rejection) {
      command = await guarded(i, r, () => journal.recordRejection(command, rejection, previousCommand !== null));
    }
    // A rejection of a replay does not settle an earlier attempt without a receipt.
    const rejected = rejection && !previousCommand;
    let readback: ReceivingView;
    try {
      readback = await readReceiving(i, id, r);
    } catch (readError) {
      guard(i, r);
      throw rejected ? failure : new ReceivingAckUnknownOutcome(failure ?? readError);
    }
    const readbackState = assessReceivingAck(readback, i, source);
    if (!isAcknowledged(readbackState)) {
      const cause = matchesSource(readback, source) ? failure ?? Error('receiving_readback_inconsistent') :
        Error('receiving_intent_source_changed');
      throw rejected ? failure : new ReceivingAckUnknownOutcome(cause);
    }
    await guarded(i, r, () => journal.confirm(command));
    return readback;
  } finally {busy.delete(lock);}
}
