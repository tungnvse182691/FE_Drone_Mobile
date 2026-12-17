import type { QueueIdentity } from '../offline/upload-queue';
import { uuidv4 } from '../utils/uuid';
import { crewReadGuard } from './crewSafetyWorkflow';
import {
  completeCrewTaskR4,
  extractRequiredNormalResultIds,
  getCrewTaskProgressR4,
  submitNormalCrewTaskR4,
  type M05CrewTaskBundleResponse,
  type M07Receipt,
  type M07ResultBatchRequest,
  type M07ResultEntry,
  type M08ProgressResponse,
  type M09CompleteRequest,
  type M10SubmitNormalRequest,
} from './crewTaskR4Api';
import { openDefaultCrewR4SqlitePort } from './crewTaskR4BundleStore';

export interface CrewR4ResultAttempt {
  request: M07ResultBatchRequest;
  idempotencyKey: string;
  fileVersions: Record<string, string[] | null>;
  receipts?: M07Receipt[];
  reconciled?: boolean;
}

export interface CrewR4WorkSubmission {
  batchId: string;
  retryBatchId?: string;
  finalizeKey?: string;
  entries: M07ResultEntry[];
  lateReason: string | null;
  attempts?: CrewR4ResultAttempt[];
  receipts?: M07Receipt[];
}

type WorkDraft = { submission?: CrewR4WorkSubmission; terminal?: boolean; captures?: unknown[]; pendingCapture?: unknown };

export function mergeCrewR4Receipts(previous: M07Receipt[], next: M07Receipt[]): M07Receipt[] {
  const receipts = new Map(previous.map((receipt) => [receipt.clientResultId, receipt]));
  for (const item of next) {
    const prior = receipts.get(item.clientResultId);
    if (!prior || prior.status === 'RETRY' || (prior.status === 'REJECTED' && item.status === 'ACCEPTED')) {
      receipts.set(item.clientResultId, item);
    }
  }
  return [...receipts.values()];
}

export function findCrewR4ProgressBatch(progress: M08ProgressResponse, batchId: string) {
  const batches = (progress.batches ?? []).filter((item) => item.batchId === batchId);
  if (batches.length > 1) throw Error('crew_results_pending');
  return batches[0];
}

export function readCrewR4DraftReceipts(submission: CrewR4WorkSubmission, progress: M08ProgressResponse) {
  const attempts = submission.attempts ?? [];
  const receiptScopes = new Map<string, M07ResultEntry[]>(attempts.map(({ request }) => [request.batchId, request.entries]));
  if (!attempts.length) {
    receiptScopes.set(submission.batchId, submission.entries);
    if (submission.retryBatchId) receiptScopes.set(submission.retryBatchId, submission.entries);
  }
  const receipts = [...receiptScopes].flatMap(([batchId, scope]) => {
    const batch = findCrewR4ProgressBatch(progress, batchId);
    if (!batch) return [];
    const { receipts } = batch;
    const clientIds = new Set(scope.map(({ clientResultId }) => clientResultId));
    const matching = receipts.filter((receipt) => clientIds.has(receipt.clientResultId));
    if (matching.length !== receipts.length || new Set(matching.map(r => r.clientResultId)).size !== matching.length) return [];
    return matching.filter((r) => r.status === 'RETRY' || r.status === 'REJECTED' ||
      (r.status === 'ACCEPTED' && !!r.resultId && progress.receivedIds.includes(r.resultId)));
  });
  return mergeCrewR4Receipts(submission.receipts ?? [], receipts);
}

export function withCrewFieldProgress(bundle: M05CrewTaskBundleResponse, progress: M08ProgressResponse, drafts: WorkDraft[]) {
  if (bundle.task.kind !== 'FIELD' || progress.submitted || progress.pendingVerificationTargetIds.length ||
    Array.isArray(progress.incidents)) return progress;

  // The old M08 returns an empty pending list for FIELD. Count proven target identities from
  // the matching round and batch receipts. An unrelated accepted result cannot satisfy a point.
  const covered = new Set<string>();
  if (progress.taskId === bundle.task.taskId && progress.assignmentId === bundle.task.assignmentId &&
    progress.round === bundle.round) for (const { submission } of drafts) {
    if (!submission) continue;
    const accepted = new Set(readCrewR4DraftReceipts(submission, progress)
      .filter((r) => r.status === 'ACCEPTED' && r.resultId && progress.receivedIds.includes(r.resultId))
      .map((r) => r.clientResultId));
    for (const entry of submission.entries) {
      if (entry.verificationTargetId && accepted.has(entry.clientResultId)) covered.add(entry.verificationTargetId);
    }
  }
  return { ...progress, pendingVerificationTargetIds: bundle.verificationTargets
    .map(({ pointId }) => pointId).filter((id) => !covered.has(id)) };
}

export async function readScopedCrewR4Progress(
  bundle: M05CrewTaskBundleResponse,
  assertCurrent: () => void,
  batchId?: string,
) {
  const { projectId, taskId, assignmentId } = bundle.task;
  assertCurrent();
  const progress = await getCrewTaskProgressR4(projectId, taskId, { assignmentId, round: bundle.round, ...(batchId ? { batchId } : {}) });
  assertCurrent();
  if (progress.data.taskId !== taskId || progress.data.assignmentId !== assignmentId ||
    progress.data.round !== bundle.round) throw Error('crew_results_pending');
  return progress;
}

export type CrewR4FinalAttempt = {
  idempotencyKey: string;
  ifMatch: string;
} & ({ operation: 'M09'; request: M09CompleteRequest } | { operation: 'M10'; request: M10SubmitNormalRequest });

interface FinalJournal {
  read(): Promise<CrewR4FinalAttempt | null | undefined>;
  save(attempt: CrewR4FinalAttempt): Promise<void>;
}

function finalScope(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse) {
  const { projectId, taskId, assignmentId } = bundle.task;
  return JSON.stringify([identity.partition, projectId, taskId, assignmentId, bundle.round]);
}

const finalDraftKind = 'crew-r4-finish';

export function crewR4FinalJournal(identity: QueueIdentity, bundle: M05CrewTaskBundleResponse): FinalJournal {
  const id = `${finalDraftKind}:${finalScope(identity, bundle)}`;
  return {
    async read() {
      crewReadGuard(identity);
      const db = await openDefaultCrewR4SqlitePort();
      const row = await db.getFirstAsync<{ payload: string }>(
        'SELECT payload FROM local_draft WHERE id = ? AND kind = ?', id, finalDraftKind,
      );
      crewReadGuard(identity);
      return row ? JSON.parse(row.payload) as CrewR4FinalAttempt : null;
    },
    async save(attempt) {
      crewReadGuard(identity);
      const db = await openDefaultCrewR4SqlitePort();
      crewReadGuard(identity);
      const now = new Date().toISOString();
      const result = await db.runAsync(
        'INSERT OR IGNORE INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        id, finalDraftKind, JSON.stringify(attempt), now, now,
      ) as { changes: number };
      crewReadGuard(identity);
      if (result.changes !== 1) throw Error('crew_work_draft_changed');
    },
  };
}

export function latestCrewProvenFinish(progress: M08ProgressResponse, resultIds: string[]): string | null {
  const expected = new Set(resultIds);
  const finishes = progress.history.filter(({ resultId }) => expected.has(resultId)).map(({ timing }) => Date.parse(timing?.finishedAt ?? ''));
  if (!resultIds.length || finishes.length !== expected.size || !finishes.every(Number.isFinite)) return null;
  return new Date(Math.max(...finishes)).toISOString();
}

export function crewR4HasPendingWork(drafts: WorkDraft[]) {
  return drafts.some((draft) => !draft.terminal && (draft.submission || draft.pendingCapture || draft.captures?.length));
}

export async function finishCrewWorkR4(options: {
  bundle: M05CrewTaskBundleResponse;
  drafts: WorkDraft[];
  assertCurrent(): void;
  journal: FinalJournal;
  lateReason?: string | null;
}) {
  const { bundle, drafts, assertCurrent, journal } = options;
  const { projectId, taskId, assignmentId, kind } = bundle.task;
  const prior = await journal.read();
  assertCurrent();
  if (!prior && crewR4HasPendingWork(drafts)) throw Error('crew_results_pending');
  const scoped = await readScopedCrewR4Progress(bundle, assertCurrent);
  const progress = withCrewFieldProgress(bundle, scoped.data, drafts);
  const resultIds = kind === 'NORMAL' ? progress.requiredResultIds : progress.receivedIds;
  if (progress.submitted === true) {
    if (prior && !prior.request.resultIds.every((id) => progress.receivedIds.includes(id))) {
      throw Error('crew_results_pending');
    }
    return { progress, etag: scoped.etag, completion: null };
  }

  if (progress.incidents?.some(incident => incident.state !== 'CONCLUDED' && incident.state !== 'RECOVERED')) {
    throw Error('crew_incident_open');
  }
  if (progress.nextRound != null || progress.pendingDefectIds.length || progress.pendingVerificationTargetIds.length ||
    (!resultIds.length && kind !== 'SURVEY')) throw Error('crew_results_pending');
  const etag = scoped.etag ?? progress.version;
  const finishedAt = prior?.request.finishedAt ?? latestCrewProvenFinish(progress, resultIds) ?? new Date().toISOString();
  const common = { assignmentId, finishedAt, lateReason: options.lateReason ?? null };
  const request: CrewR4FinalAttempt = prior ?? (kind === 'NORMAL' ? {
    operation: 'M10', idempotencyKey: uuidv4(), ifMatch: etag,
    request: { ...common, round: progress.round, resultIds: extractRequiredNormalResultIds(progress) },
  } : {
    operation: 'M09', idempotencyKey: uuidv4(), ifMatch: etag,
    request: { ...common, resultIds: [...resultIds], zeroFindings: kind === 'SURVEY' && resultIds.length === 0 },
  });
  if (request.request.assignmentId !== assignmentId ||
    (request.operation === 'M10' ? kind !== 'NORMAL' || request.request.round !== bundle.round : kind === 'NORMAL') ||
    new Set(request.request.resultIds).size !== request.request.resultIds.length ||
    request.request.resultIds.length !== resultIds.length ||
    !request.request.resultIds.every((id) => resultIds.includes(id))) throw Error('crew_results_pending');
  if (!prior) await journal.save(request);
  assertCurrent();
  let completion;
  try {
    completion = request.operation === 'M10'
      ? await submitNormalCrewTaskR4(projectId, taskId, request.request, request.ifMatch, request.idempotencyKey, progress)
      : await completeCrewTaskR4(projectId, taskId, request.request, request.ifMatch, request.idempotencyKey);
  } catch (error) {
    assertCurrent();
    const status = (error as { response?: { status?: number } })?.response?.status;
    if (status != null && status !== 408 && status !== 409 && status !== 412 && status < 500) {
      throw error;
    }
    // The durable command remains available if readback is unavailable or inconclusive.
    const readback = await readScopedCrewR4Progress(bundle, assertCurrent).catch(() => null);
    assertCurrent();
    if (readback?.data.submitted !== true || !request.request.resultIds.every((id) => readback.data.receivedIds.includes(id))) {
      throw error;
    }
    return { progress: readback.data, etag: readback.etag, completion: null };
  }
  assertCurrent();
  if (completion.data.taskId !== taskId) throw Error('crew_results_pending');
  return { progress, etag: completion.etag, completion };
}
