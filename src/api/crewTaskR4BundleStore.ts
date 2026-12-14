/**
 * crewTaskR4BundleStore.ts — P1-04 Full M05 Bundle + M06 Reference Evidence Offline Readiness Store
 *
 * Persists the full R4 M05 bundle durably in SQLite `local_draft` (without modifying `database.ts`
 * or Anti's files) and verifies real SHA-256 checksums for every M06 `evidenceRefs` item before
 * marking the task `OFFLINE_READY`. Zero dependency on legacy P1 `FieldInspectionTasks` snapshots.
 */
import { initDatabase, openDatabase } from '../offline/database';
import type {
  M05CrewTaskBundleResponse,
  M06EvidenceDownloadResponse,
} from './crewTaskR4Api';

export interface CrewR4SqlitePort {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: unknown[]): Promise<unknown>;
  getFirstAsync<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
}

export interface CrewR4AccountIdentity {
  environment: string;
  actorId: string;
  role: string;
}

export type CrewR4OfflineReadiness = 'INCOMPLETE' | 'OFFLINE_READY';

export interface CrewR4VerifiedEvidenceRecord {
  fileId: string;
  sourceId: string | null;
  mediaType: string;
  checksumSha256: string;
  localPath: string;
  sizeBytes: number;
  verifiedAt: string;
}

export interface CrewR4StoredBundleRecord {
  schemaVersion: 1;
  accountScope: string;
  projectId: string;
  taskId: string;
  assignmentId: string;
  round: number;
  etag: string | null;
  downloadedAt: string;
  readinessStatus: CrewR4OfflineReadiness;
  offlineReady: boolean;
  bundle: M05CrewTaskBundleResponse;
  verifiedEvidence: Record<string, CrewR4VerifiedEvidenceRecord>;
}

export interface CrewR4EvidenceSyncDeps {
  fetchEvidenceMeta: (
    projectId: string,
    taskId: string,
    fileId: string,
  ) => Promise<M06EvidenceDownloadResponse>;
  downloadBytes: (contentUrl: string) => Promise<Uint8Array>;
  writeLocalFile: (fileId: string, bytes: Uint8Array, mediaType: string) => Promise<string>;
  sha256Bytes: (bytes: Uint8Array) => Promise<string>;
}

export interface CrewR4EvidenceSyncResult {
  record: CrewR4StoredBundleRecord;
  readinessStatus: CrewR4OfflineReadiness;
  offlineReady: boolean;
  missingFileIds: string[];
  mismatchedFileIds: string[];
}

const BUNDLE_DRAFT_KIND = 'crew_r4_bundle';
const EVIDENCE_DRAFT_KIND = 'crew_r4_evidence';

export async function openDefaultCrewR4SqlitePort(): Promise<CrewR4SqlitePort> {
  const db = openDatabase();
  await initDatabase(db);
  return db as unknown as CrewR4SqlitePort;
}

export function buildCrewR4AccountScope(identity: CrewR4AccountIdentity): string {
  const env = identity.environment.trim().toLowerCase();
  const actor = identity.actorId.trim().toLowerCase();
  const role = identity.role.trim().toUpperCase();
  if (!env || !actor || !role) {
    throw new Error('crew_r4_invalid_account_scope');
  }
  return `${env}|${actor}|${role}`;
}

function bundleRowId(accountScope: string, projectId: string, taskId: string): string {
  return `crew-r4-bundle:${accountScope}:${projectId}:${taskId}`;
}

function evidenceRowId(accountScope: string, projectId: string, taskId: string, fileId: string): string {
  return `crew-r4-evidence:${accountScope}:${projectId}:${taskId}:${fileId}`;
}

function normalizeSha256(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(trimmed) ? trimmed : null;
}

function validateM05BundleStructure(bundle: M05CrewTaskBundleResponse): void {
  if (
    !bundle?.task?.taskId ||
    !bundle.task.projectId ||
    !bundle.task.assignmentId ||
    !bundle.task.revisionId ||
    !bundle.task.version ||
    !bundle.snapshotId ||
    !bundle.timeAnchorId ||
    !bundle.deviceId ||
    !bundle.route ||
    !bundle.policy ||
    !bundle.photoRules ||
    !Array.isArray(bundle.defects) ||
    !Array.isArray(bundle.verificationTargets) ||
    !Array.isArray(bundle.approvedItems) ||
    !Array.isArray(bundle.fastTrackWindows) ||
    !Array.isArray(bundle.evidenceRefs)
  ) {
    throw new Error('crew_r4_bundle_invalid');
  }
}

async function upsertLocalDraft(
  port: CrewR4SqlitePort,
  id: string,
  kind: string,
  payload: unknown,
): Promise<void> {
  const now = new Date().toISOString();
  await port.runAsync(
    `INSERT OR REPLACE INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
    id,
    kind,
    JSON.stringify(payload),
    now,
    now,
  );
}

async function readLocalDraft<T>(port: CrewR4SqlitePort, id: string): Promise<T | null> {
  const row = await port.getFirstAsync<{ payload: string }>(
    `SELECT payload FROM local_draft WHERE id = ?`,
    id,
  );
  if (!row?.payload) return null;
  try {
    return JSON.parse(row.payload) as T;
  } catch {
    return null;
  }
}

async function computeReadiness(
  port: CrewR4SqlitePort,
  accountScope: string,
  bundle: M05CrewTaskBundleResponse,
  options: { fileExists?: (localPath: string) => Promise<boolean> } = {},
): Promise<{
  readinessStatus: CrewR4OfflineReadiness;
  offlineReady: boolean;
  verifiedEvidence: Record<string, CrewR4VerifiedEvidenceRecord>;
  missingFileIds: string[];
}> {
  const verifiedEvidence: Record<string, CrewR4VerifiedEvidenceRecord> = {};
  const missingFileIds: string[] = [];

  for (const ref of bundle.evidenceRefs) {
    const rowId = evidenceRowId(accountScope, bundle.task.projectId, bundle.task.taskId, ref.fileId);
    const stored = await readLocalDraft<CrewR4VerifiedEvidenceRecord>(port, rowId);
    if (!stored || !normalizeSha256(stored.checksumSha256) || !stored.localPath) {
      missingFileIds.push(ref.fileId);
      continue;
    }
    if (options.fileExists) {
      const exists = await options.fileExists(stored.localPath);
      if (!exists) {
        missingFileIds.push(ref.fileId);
        continue;
      }
    }
    verifiedEvidence[ref.fileId] = stored;
  }

  const offlineReady = missingFileIds.length === 0;
  return {
    readinessStatus: offlineReady ? 'OFFLINE_READY' : 'INCOMPLETE',
    offlineReady,
    verifiedEvidence,
    missingFileIds,
  };
}

/**
 * Persists the full M05 bundle durably in SQLite `local_draft`.
 * Marks `OFFLINE_READY` ONLY if all `evidenceRefs` are already verified (or `evidenceRefs` is empty);
 * otherwise marks `INCOMPLETE` until M06 reference images pass SHA-256 verification.
 */
export async function saveCrewR4FullBundle(
  port: CrewR4SqlitePort,
  accountScope: string,
  bundle: M05CrewTaskBundleResponse,
  etag: string | null = null,
  options: { fileExists?: (localPath: string) => Promise<boolean> } = {},
): Promise<CrewR4StoredBundleRecord> {
  validateM05BundleStructure(bundle);
  const round = typeof bundle.round === 'number' && Number.isSafeInteger(bundle.round) && bundle.round >= 1
    ? bundle.round
    : 1;
  const normalizedBundle: M05CrewTaskBundleResponse = { ...bundle, round };
  const readiness = await computeReadiness(port, accountScope, normalizedBundle, options);

  const record: CrewR4StoredBundleRecord = {
    schemaVersion: 1,
    accountScope,
    projectId: bundle.task.projectId,
    taskId: bundle.task.taskId,
    assignmentId: bundle.task.assignmentId,
    round,
    etag: etag ?? (bundle.task.version ? `"${bundle.task.version}"` : null),
    downloadedAt: new Date().toISOString(),
    readinessStatus: readiness.readinessStatus,
    offlineReady: readiness.offlineReady,
    bundle: normalizedBundle,
    verifiedEvidence: readiness.verifiedEvidence,
  };

  await upsertLocalDraft(
    port,
    bundleRowId(accountScope, bundle.task.projectId, bundle.task.taskId),
    BUNDLE_DRAFT_KIND,
    record,
  );
  return record;
}

/**
 * Downloads every M06 reference evidence file listed in the persisted M05 bundle,
 * computes real SHA-256 over the downloaded bytes, and rejects any mismatch.
 * Only marks `OFFLINE_READY` when 100% of `evidenceRefs` pass checksum verification.
 */
export async function downloadAndVerifyCrewR4EvidenceRefs(
  port: CrewR4SqlitePort,
  accountScope: string,
  projectId: string,
  taskId: string,
  deps: CrewR4EvidenceSyncDeps,
): Promise<CrewR4EvidenceSyncResult> {
  const key = bundleRowId(accountScope, projectId, taskId);
  const existing = await readLocalDraft<CrewR4StoredBundleRecord>(port, key);
  if (!existing) {
    throw new Error('crew_r4_bundle_not_found');
  }

  const missingFileIds: string[] = [];
  const mismatchedFileIds: string[] = [];
  const verifiedEvidence: Record<string, CrewR4VerifiedEvidenceRecord> = {};

  for (const ref of existing.bundle.evidenceRefs) {
    try {
      const meta = await deps.fetchEvidenceMeta(projectId, taskId, ref.fileId);
      const expectedHash = normalizeSha256(meta.checksumSha256);
      if (!expectedHash || !meta.contentUrl) {
        missingFileIds.push(ref.fileId);
        continue;
      }
      const bytes = await deps.downloadBytes(meta.contentUrl);
      const actualHash = normalizeSha256(await deps.sha256Bytes(bytes));
      if (!actualHash || actualHash !== expectedHash) {
        mismatchedFileIds.push(ref.fileId);
        continue;
      }
      const localPath = await deps.writeLocalFile(ref.fileId, bytes, meta.mediaType);
      const evRecord: CrewR4VerifiedEvidenceRecord = {
        fileId: ref.fileId,
        sourceId: ref.sourceId ?? null,
        mediaType: meta.mediaType,
        checksumSha256: actualHash,
        localPath,
        sizeBytes: bytes.byteLength,
        verifiedAt: new Date().toISOString(),
      };
      await upsertLocalDraft(
        port,
        evidenceRowId(accountScope, projectId, taskId, ref.fileId),
        EVIDENCE_DRAFT_KIND,
        evRecord,
      );
      verifiedEvidence[ref.fileId] = evRecord;
    } catch {
      missingFileIds.push(ref.fileId);
    }
  }

  const offlineReady = missingFileIds.length === 0 && mismatchedFileIds.length === 0;
  const readinessStatus: CrewR4OfflineReadiness = offlineReady ? 'OFFLINE_READY' : 'INCOMPLETE';

  const updated: CrewR4StoredBundleRecord = {
    ...existing,
    readinessStatus,
    offlineReady,
    verifiedEvidence,
  };
  await upsertLocalDraft(port, key, BUNDLE_DRAFT_KIND, updated);

  return {
    record: updated,
    readinessStatus,
    offlineReady,
    missingFileIds,
    mismatchedFileIds,
  };
}

/**
 * Reads a persisted M05 bundle offline (zero network), re-verifying that all required M06
 * reference files are present and verified under the same account scope.
 */
export async function readCrewR4OfflineBundle(
  port: CrewR4SqlitePort,
  accountScope: string,
  projectId: string,
  taskId: string,
  options: { fileExists?: (localPath: string) => Promise<boolean> } = {},
): Promise<CrewR4StoredBundleRecord | null> {
  const key = bundleRowId(accountScope, projectId, taskId);
  const existing = await readLocalDraft<CrewR4StoredBundleRecord>(port, key);
  if (!existing || existing.accountScope !== accountScope) {
    return null;
  }
  const readiness = await computeReadiness(port, accountScope, existing.bundle, options);
  return {
    ...existing,
    readinessStatus: readiness.readinessStatus,
    offlineReady: readiness.offlineReady,
    verifiedEvidence: readiness.verifiedEvidence,
  };
}

/**
 * Applies a NORMAL round transition (e.g. round 1 -> round 2) without calling M03 again:
 * validates same assignmentId and strictly higher round, updates snapshotId/timeAnchorId/version/roundDueAt,
 * and preserves already-verified M06 evidence refs while requiring verification of any new refs.
 */
export async function applyNormalRoundTransition(
  port: CrewR4SqlitePort,
  accountScope: string,
  nextBundle: M05CrewTaskBundleResponse,
  etag: string | null = null,
  options: { fileExists?: (localPath: string) => Promise<boolean> } = {},
): Promise<CrewR4StoredBundleRecord> {
  validateM05BundleStructure(nextBundle);
  const nextRound = nextBundle.round ?? 1;
  const existing = await readCrewR4OfflineBundle(
    port,
    accountScope,
    nextBundle.task.projectId,
    nextBundle.task.taskId,
    options,
  );
  if (existing) {
    if (existing.assignmentId !== nextBundle.task.assignmentId) {
      throw new Error('crew_r4_round_transition_assignment_mismatch');
    }
    if (nextRound <= existing.round) {
      throw new Error('crew_r4_round_transition_not_advancing');
    }
  }
  return saveCrewR4FullBundle(port, accountScope, { ...nextBundle, round: nextRound }, etag, options);
}
