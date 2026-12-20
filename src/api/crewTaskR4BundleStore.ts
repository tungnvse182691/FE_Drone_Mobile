/**
 * crewTaskR4BundleStore.ts — P1-04 / P0-02 Full M05 Bundle + M06 Reference Evidence Offline Readiness Store
 *
 * Persists the full R4 M05 bundle durably in SQLite `local_draft` with:
 * - Atomic SQLite transactions (`withExclusiveTransactionAsync` or serialized `BEGIN IMMEDIATE`)
 * - Big-endian Int64 `task.version` monotonicity, round monotonicity, same-version conflict detection,
 *   and `SUBMITTED -> ACCEPTED` same-round regression blocking
 * - Out-of-transaction M06 network downloads + in-transaction identity/round/version/snapshot/timeAnchor
 *   verification before publishing (stale round M06 can never overwrite a newer round)
 * - Default real-file + SHA-256 verification (fail closed to `INCOMPLETE` when file is missing,
 *   tampered, or unverifiable).
 */
import { initDatabase, openDatabase } from '../offline/database';
import * as SecureStore from 'expo-secure-store';
import { isCrewResourceId } from './crewApi';
import type {
  M05CrewTaskBundleResponse,
  M06EvidenceDownloadResponse,
} from './crewTaskR4Api';

export interface CrewR4SqlitePort {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: unknown[]): Promise<unknown>;
  getFirstAsync<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  withExclusiveTransactionAsync?<T>(task: (tx: CrewR4SqlitePort) => Promise<T>): Promise<T>;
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
  missingFileIds?: string[];
  mismatchedFileIds?: string[];
  bundle: M05CrewTaskBundleResponse;
  verifiedEvidence: Record<string, CrewR4VerifiedEvidenceRecord>;
}

export interface CrewR4ReadinessOptions {
  fileExists?: (localPath: string) => Promise<boolean>;
  readFileBytes?: (localPath: string) => Promise<Uint8Array>;
  sha256Bytes?: (bytes: Uint8Array) => Promise<string>;
  verifyFile?: (localPath: string, expectedSha256: string) => Promise<boolean>;
}

export interface CrewR4EvidenceSyncDeps {
  fetchEvidenceMeta: (
    projectId: string,
    taskId: string,
    fileId: string,
  ) => Promise<M06EvidenceDownloadResponse>;
  downloadBytes: (contentUrl: string, context: { projectId: string; taskId: string; fileId: string }) => Promise<Uint8Array>;
  readPreparedEvidence?: (fileId: string) => Promise<Uint8Array | null>;
  onProgress?: (verified: number, total: number) => void;
  assertCurrent?: () => void;
  writeLocalFile: (fileId: string, bytes: Uint8Array, mediaType: string) => Promise<string>;
  sha256Bytes: (bytes: Uint8Array) => Promise<string>;
  fileExists?: (localPath: string) => Promise<boolean>;
  verifyFile?: (localPath: string, expectedSha256: string) => Promise<boolean>;
}

export interface CrewR4EvidenceSyncResult {
  record: CrewR4StoredBundleRecord;
  readinessStatus: CrewR4OfflineReadiness;
  offlineReady: boolean;
  missingFileIds: string[];
  mismatchedFileIds: string[];
  failures: Partial<Record<CrewR4EvidenceFailureStage, number>>;
}

type CrewR4EvidenceFailureStage = 'metadata' | 'download' | 'checksum' | 'write' | 'readback';

const BUNDLE_DRAFT_KIND = 'crew_r4_bundle';
const EVIDENCE_DRAFT_KIND = 'crew_r4_evidence';
const BUNDLE_AUTHORITY_DRAFT_KIND = 'crew_r4_bundle_authority';
const BUNDLE_ROW_PREFIX = 'crew-r4-bundle:';
const BUNDLE_AUTHORITY_ROW_PREFIX = 'crew-r4-bundle-authority:';

type CrewR4BundleOnlineDetail = Pick<M05CrewTaskBundleResponse['task'],
  'projectId' | 'taskId' | 'crewId' | 'assignmentId' | 'version' | 'round' | 'revisionId' | 'actions'>;
type CrewR4BundleAuthority = { revalidationRequired: true } | { revoked: true } | {
  revoked: false;
  assignmentId: string;
  version: string;
  round: number | null;
  revisionId: string;
  canWork: boolean;
};

type CrewR4AuthorityPersistence = 'PERSISTED' | 'VOLATILE' | 'UNCHANGED';
interface CrewR4AuthorityState {
  write: Promise<CrewR4AuthorityPersistence> | null;
  volatile: CrewR4BundleAuthority | null;
  generation: number;
  readers: number;
}

const authorityStates = new Map<string, CrewR4AuthorityState>();

const portTxQueues = new WeakMap<object, Promise<void>>();

async function withTransaction<T>(
  port: CrewR4SqlitePort,
  fn: (tx: CrewR4SqlitePort) => Promise<T>,
): Promise<T> {
  if (typeof port.withExclusiveTransactionAsync === 'function') {
    let result!: T;
    await port.withExclusiveTransactionAsync(async (tx) => {
      result = await fn(tx);
    });
    return result;
  }

  const prev = portTxQueues.get(port) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  portTxQueues.set(port, prev.then(() => gate));

  await prev;
  try {
    await port.execAsync('BEGIN IMMEDIATE');
    try {
      const result = await fn(port);
      await port.execAsync('COMMIT');
      return result;
    } catch (err) {
      try {
        await port.execAsync('ROLLBACK');
      } catch {
        // Ignore rollback failure when transaction is already aborted.
      }
      throw err;
    }
  } finally {
    release();
  }
}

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
  return `${BUNDLE_ROW_PREFIX}${accountScope}:${projectId}:${taskId}`;
}

function bundleAuthorityRowId(accountScope: string, projectId: string, taskId: string): string {
  return `${BUNDLE_AUTHORITY_ROW_PREFIX}${accountScope}:${projectId.toLowerCase()}:${taskId.toLowerCase()}`;
}

function bundleAuthorityGuardKey(accountScope: string, projectId: string, taskId: string): string {
  const scope = JSON.stringify([accountScope, projectId.toLowerCase(), taskId.toLowerCase()]);
  return `roadguard.crew.authority.v1.${sha256PureJs(new TextEncoder().encode(scope))}`;
}

function getAuthorityState(key: string): CrewR4AuthorityState {
  let state = authorityStates.get(key);
  if (!state) {
    state = { write: null, volatile: null, generation: 0, readers: 0 };
    authorityStates.set(key, state);
  }
  return state;
}

function releaseAuthorityState(key: string, state: CrewR4AuthorityState): void {
  if (!state.write && !state.volatile && state.readers === 0) authorityStates.delete(key);
}

/** Local discovery. Opening the task rechecks the assignment and each reference file. */
export async function listStoredCrewR4TaskBundles(port: CrewR4SqlitePort, identity: CrewR4AccountIdentity) {
  const scope = buildCrewR4AccountScope(identity);
  const prefix = `${BUNDLE_ROW_PREFIX}${scope}:`;
  const rows = await port.getAllAsync<{ id: string; payload: string }>(
    `SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ? ORDER BY updated_at DESC`,
    BUNDLE_DRAFT_KIND, prefix.length, prefix,
  );
  const bundles = await Promise.all(rows.map(async row => {
    try {
      const record = parseStoredBundle(row.payload, scope);
      if (!record || row.id !== bundleRowId(scope, record.projectId, record.taskId) ||
        !await canReadCachedCrewR4Bundle(port, record)) return null;
      return record.bundle;
    } catch {
      return null;
    }
  }));
  return bundles.filter(bundle => bundle !== null);
}

export async function listStoredCrewR4Tasks(port: CrewR4SqlitePort, identity: CrewR4AccountIdentity) {
  return (await listStoredCrewR4TaskBundles(port, identity)).map(({ task }) => task);
}

export interface CrewR4CompletionCandidate {
  projectId: string;
  taskId: string;
  assignmentIds: Set<string>;
}

/** Discovery only. An older bundle can still identify a task whose latest M02 superseded it. */
export async function listCrewR4CompletionCandidates(
  port: CrewR4SqlitePort, identity: CrewR4AccountIdentity & { partition: string },
): Promise<CrewR4CompletionCandidate[]> {
  const scope = buildCrewR4AccountScope(identity);
  const bundlePrefix = `${BUNDLE_ROW_PREFIX}${scope}:`;
  const workPrefix = JSON.stringify(['crew-r4-work', identity.partition]).slice(0, -1) + ',';
  const finishKind = 'crew-r4-finish';
  const finishPrefix = `${finishKind}:${JSON.stringify([identity.partition]).slice(0, -1)},`;
  const rows = await port.getAllAsync<{ id: string; kind: string; bundle: string | null }>(
    `SELECT id, kind, CASE WHEN kind = ? THEN payload END AS bundle FROM local_draft
     WHERE (kind = ? AND substr(id, 1, ?) = ?) OR (kind = ? AND substr(id, 1, ?) = ?)
       OR (kind = ? AND substr(id, 1, ?) = ?) ORDER BY updated_at DESC, id`,
    BUNDLE_DRAFT_KIND, BUNDLE_DRAFT_KIND, bundlePrefix.length, bundlePrefix,
    'crew_r4_work', workPrefix.length, workPrefix, finishKind, finishPrefix.length, finishPrefix,
  );
  const candidates = new Map<string, CrewR4CompletionCandidate>();
  for (const { id, kind, bundle } of rows) {
    try {
      let projectId: unknown, taskId: unknown, assignmentId: unknown;
      if (bundle) {
        const record = parseStoredBundle(bundle, scope);
        if (!record || id !== bundleRowId(scope, record.projectId, record.taskId)) continue;
        ({ projectId, taskId, assignmentId } = record);
      } else if (kind === finishKind) {
        [, projectId, taskId, assignmentId] = JSON.parse(id.slice(finishKind.length + 1));
      } else if (kind === 'crew_r4_work') {
        [, , projectId, taskId, assignmentId] = JSON.parse(id);
      }
      if (!isCrewResourceId(projectId) || !isCrewResourceId(taskId) || !isCrewResourceId(assignmentId)) continue;
      const key = `${projectId.toLowerCase()}:${taskId.toLowerCase()}`;
      let candidate = candidates.get(key);
      if (!candidate) {
        candidate = { projectId, taskId, assignmentIds: new Set() };
        candidates.set(key, candidate);
      }
      candidate.assignmentIds.add(assignmentId.toLowerCase());
    } catch {
      // A damaged row cannot identify a candidate. Other retained records remain discoverable.
    }
  }
  return [...candidates.values()];
}

function evidenceRowId(
  accountScope: string,
  projectId: string,
  taskId: string,
  assignmentId: string,
  round: number,
  fileId: string,
): string {
  return `crew-r4-evidence:${accountScope}:${projectId}:${taskId}:${assignmentId}:r${round}:${fileId}`;
}

function bytesToHexLower(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256PureJs(bytes: Uint8Array): string {
  const len = bytes.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const paddedLen = ((len + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, '0')).join('');
}

/**
 * Computes real SHA-256 directly over raw bytes (NEVER over a hex string) and returns 64-char lowercase hex.
 */
export async function sha256BytesStrict(bytes: Uint8Array): Promise<string> {
  // Metro only resolves literal require calls. Aliasing require works in Node but not in a native bundle.
  try {
    const crypto = require('expo-crypto') as typeof import('expo-crypto');
    const digest = await crypto.digest(crypto.CryptoDigestAlgorithm.SHA256, new Uint8Array(bytes));
    return bytesToHexLower(new Uint8Array(digest));
  } catch {
    // A sandbox without the Expo module can still use WebCrypto or the byte-for-byte fallback.
  }

  try {
    const subtle = (globalThis as { crypto?: { subtle?: { digest?: (alg: string, data: BufferSource) => Promise<ArrayBuffer> } } }).crypto?.subtle;
    if (subtle && typeof subtle.digest === 'function') {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const buf = await subtle.digest('SHA-256', copy.buffer);
      return bytesToHexLower(new Uint8Array(buf));
    }
  } catch {
    // Fallback to pure-JS SHA-256.
  }

  return sha256PureJs(bytes);
}

/**
 * Writes M06 reference bytes using Expo SDK 58 File/Directory APIs partitioned by account, project, assignment, and round.
 */
export function createDefaultCrewR4LocalFileWriter(
  accountScope: string,
  projectId: string,
  taskId: string,
  assignmentId: string,
  round: number,
): (fileId: string, bytes: Uint8Array, mediaType: string) => Promise<string> {
  let scopeTag: string | undefined;
  return async (fileId, bytes, mediaType) => {
    const safeExt = mediaType.includes('png') ? 'png' : mediaType.includes('webp') ? 'webp' : 'jpg';
    scopeTag ??= (await sha256BytesStrict(new TextEncoder().encode(accountScope))).slice(0, 16);
    const { Paths, Directory, File } = require('expo-file-system') as typeof import('expo-file-system');
    const dir = new Directory(Paths.document, 'crew-r4-cache', scopeTag, projectId, taskId, assignmentId, `r${round}`);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const file = new File(dir, `${fileId}.${safeExt}`);
    await file.write(bytes);
    return file.uri;
  };
}

/** Keep pre-accept ciphertext separate from verified, readable reference files. */
export async function openCrewR4PreparationFiles(scope: string) {
  const scopeTag = await sha256BytesStrict(new TextEncoder().encode(scope));
  const { Paths, Directory, File } = require('expo-file-system') as typeof import('expo-file-system');
  const dir = new Directory(Paths.document, 'crew-r4-preparation', scopeTag);
  const file = (fileId: string) => new File(dir, `${encodeURIComponent(fileId)}.bin`);
  return {
    write(fileId: string, bytes: Uint8Array) {
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      return file(fileId).write(bytes);
    },
    read(fileId: string) {
      return file(fileId).bytes();
    },
  };
}

export async function decryptCrewR4PreparedEvidence(bytes: Uint8Array, activationKey: string) {
  const nonceLength = 12;
  const tagLength = 16;
  if (bytes.byteLength <= nonceLength + tagLength) throw Error('crew_r4_preparation_file_invalid');
  const { AESEncryptionKey, AESSealedData, aesDecryptAsync } = require('expo-crypto') as typeof import('expo-crypto');
  const key = await AESEncryptionKey.import(activationKey, 'base64');
  // R4 sends the nonce followed by ciphertext with the GCM tag appended.
  const sealed = AESSealedData.fromParts(bytes.slice(0, nonceLength), bytes.slice(nonceLength), tagLength);
  return aesDecryptAsync(sealed, key);
}

function normalizeSha256(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(trimmed) ? trimmed : null;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64Strict(input: string): Uint8Array {
  if (typeof input !== 'string' || !input.trim()) {
    throw new Error('crew_r4_bundle_version_invalid');
  }
  const s = input.trim();
  if (s.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) {
    throw new Error('crew_r4_bundle_version_invalid');
  }
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  let oi = 0;
  for (let i = 0; i < s.length; i += 4) {
    const a = BASE64_ALPHABET.indexOf(s[i]);
    const b = BASE64_ALPHABET.indexOf(s[i + 1]);
    const c = s[i + 2] === '=' ? 0 : BASE64_ALPHABET.indexOf(s[i + 2]);
    const d = s[i + 3] === '=' ? 0 : BASE64_ALPHABET.indexOf(s[i + 3]);
    if (a < 0 || b < 0 || c < 0 || d < 0) {
      throw new Error('crew_r4_bundle_version_invalid');
    }
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    out[oi++] = (triple >> 16) & 0xff;
    if (oi < out.length) out[oi++] = (triple >> 8) & 0xff;
    if (oi < out.length) out[oi++] = triple & 0xff;
  }
  return out;
}

export function decodeTaskVersionBigEndian(versionBase64: string): bigint {
  const bytes = decodeBase64Strict(versionBase64);
  if (bytes.length !== 8) {
    throw new Error('crew_r4_bundle_version_invalid');
  }
  let value = BigInt(0);
  for (let i = 0; i < 8; i += 1) {
    value = (value << BigInt(8)) | BigInt(bytes[i]);
  }
  return value;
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
  decodeTaskVersionBigEndian(bundle.task.version);
}

function bundleMatchesAccount(scope: string, task: { crewId: string }): boolean {
  const actorId = typeof task.crewId === 'string' ? task.crewId.trim().toLowerCase() : '';
  return !!actorId && scope.endsWith(`|${actorId}|REPAIR_CREW`);
}

function validateBundleLineage(scope: string, bundle: M05CrewTaskBundleResponse, etag: string | null): void {
  validateM05BundleStructure(bundle);
  const { task, round } = bundle;
  if (!bundleMatchesAccount(scope, task)) throw Error('crew_r4_bundle_account_mismatch');
  if (typeof task.kind !== 'string' || typeof task.state !== 'string' || !Array.isArray(task.actions) ||
    round == null || !Number.isSafeInteger(round) || round < 1 || (task.round != null && task.round !== round) ||
    task.revisionId !== bundle.policy.revisionId || (etag != null && etag !== `"${task.version}"`)) {
    throw Error('crew_r4_bundle_invalid');
  }
}

function parseStoredBundle(payload: string, scope: string): CrewR4StoredBundleRecord | null {
  try {
    const record = JSON.parse(payload) as CrewR4StoredBundleRecord;
    if (record?.schemaVersion !== 1 || !record.bundle?.task) throw Error('crew_r4_bundle_invalid');
    const { bundle } = record;
    if (record.accountScope !== scope || !bundleMatchesAccount(scope, bundle.task)) return null;
    validateBundleLineage(scope, bundle, record.etag);
    if (record.projectId !== bundle.task.projectId || record.taskId !== bundle.task.taskId ||
        record.assignmentId !== bundle.task.assignmentId || record.round !== bundle.round) {
      throw Error('crew_r4_bundle_invalid');
    }
    return record;
  } catch {
    throw Error('crew_r4_offline_storage_corrupted');
  }
}

async function readStoredBundle(
  port: CrewR4SqlitePort,
  accountScope: string,
  projectId: string,
  taskId: string,
): Promise<CrewR4StoredBundleRecord | null> {
  const row = await port.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM local_draft WHERE id = ?', bundleRowId(accountScope, projectId, taskId),
  );
  if (!row?.payload) return null;
  const record = parseStoredBundle(row.payload, accountScope);
  if (record && (record.projectId !== projectId || record.taskId !== taskId)) {
    throw Error('crew_r4_offline_storage_corrupted');
  }
  return record;
}

function readBundleAuthorityPayload(payload: string | null): CrewR4BundleAuthority | null {
  if (payload === null) return null;
  try {
    const authority = JSON.parse(payload) as CrewR4BundleAuthority;
    if (!authority || typeof authority !== 'object') throw Error('crew_r4_offline_storage_corrupted');
    if ('revalidationRequired' in authority) {
      if (authority.revalidationRequired === true) return { revalidationRequired: true };
    } else if (authority.revoked === true) {
      return { revoked: true };
    } else if (authority.revoked === false && typeof authority.assignmentId === 'string' && authority.assignmentId.trim() &&
      typeof authority.revisionId === 'string' && authority.revisionId.trim() && typeof authority.version === 'string' &&
      typeof authority.canWork === 'boolean' &&
      (authority.round === null || Number.isSafeInteger(authority.round) && authority.round >= 1)) {
      decodeTaskVersionBigEndian(authority.version);
      return authority;
    }
  } catch { /* A malformed observation cannot authorize a cached bundle. */ }
  throw Error('crew_r4_offline_storage_corrupted');
}

async function readBundleAuthorityRow(port: CrewR4SqlitePort, scope: string, projectId: string, taskId: string) {
  const sql = 'SELECT payload FROM local_draft WHERE id = ?';
  const key = bundleAuthorityRowId(scope, projectId, taskId);
  const row = await port.getFirstAsync<{ payload: string }>(sql, key);
  if (row) return row.payload;
  const legacyKey = `${BUNDLE_AUTHORITY_ROW_PREFIX}${scope}:${projectId}:${taskId}`;
  return legacyKey === key ? null
    : (await port.getFirstAsync<{ payload: string }>(sql, legacyKey))?.payload ?? null;
}

function authorityAllowsCachedBundle(authority: CrewR4BundleAuthority | null, record: CrewR4StoredBundleRecord): boolean {
  if (!authority) return true;
  if ('revalidationRequired' in authority || authority.revoked || authority.assignmentId !== record.assignmentId) return false;
  const task = record.bundle.task;
  const cachedVersion = decodeTaskVersionBigEndian(task.version);
  const currentVersion = decodeTaskVersionBigEndian(authority.version);
  if (cachedVersion > currentVersion) return authority.round === null || record.round >= authority.round;
  return cachedVersion === currentVersion && task.revisionId === authority.revisionId &&
    (authority.round === null || record.round === authority.round) && (authority.canWork || !task.actions.includes('WORK'));
}

async function canReadCachedCrewR4Bundle(port: CrewR4SqlitePort, record: CrewR4StoredBundleRecord): Promise<boolean> {
  const { accountScope, projectId, taskId } = record;
  const guardKey = bundleAuthorityGuardKey(accountScope, projectId, taskId);
  const state = getAuthorityState(guardKey);
  if (state.write) return false;
  const generation = state.generation;
  state.readers++;
  try {
    const payloads = await Promise.all([
      readBundleAuthorityRow(port, accountScope, projectId, taskId),
      SecureStore.getItemAsync(guardKey),
    ]);
    return generation === state.generation && authorityAllowsCachedBundle(state.volatile, record) &&
      payloads.every(payload => authorityAllowsCachedBundle(readBundleAuthorityPayload(payload), record));
  } finally {
    state.readers--;
    releaseAuthorityState(guardKey, state);
  }
}

function repairableAuthority(payload: string | null): CrewR4BundleAuthority | null {
  try {
    return readBundleAuthorityPayload(payload);
  } catch {
    // Only an authenticated M02 result can replace a corrupt authority record.
    return null;
  }
}

function isOlderAuthority(observation: CrewR4BundleAuthority, prior: CrewR4BundleAuthority | null): boolean {
  return 'version' in observation && !!prior && 'version' in prior &&
    decodeTaskVersionBigEndian(observation.version) < decodeTaskVersionBigEndian(prior.version);
}

/** Records what the authenticated M02 proved while preserving the bundle, evidence, and drafts. */
export async function recordCrewR4BundleAuthority(
  openPort: () => Promise<CrewR4SqlitePort>,
  scope: string,
  projectId: string,
  taskId: string,
  source: CrewR4BundleOnlineDetail | 'REVALIDATION_REQUIRED' | null,
): Promise<CrewR4AuthorityPersistence> {
  const detail = typeof source === 'object' ? source : null;
  if (detail && (!bundleMatchesAccount(scope, detail) || detail.projectId.toLowerCase() !== projectId.toLowerCase() ||
    detail.taskId.toLowerCase() !== taskId.toLowerCase())) throw Error('crew_r4_bundle_account_mismatch');
  const observation: CrewR4BundleAuthority = detail
    ? { revoked: false, assignmentId: detail.assignmentId, version: detail.version, round: detail.round ?? null,
      revisionId: detail.revisionId, canWork: detail.actions.includes('WORK') }
    : source === 'REVALIDATION_REQUIRED' ? { revalidationRequired: true } : { revoked: true };
  const payload = JSON.stringify(observation);
  readBundleAuthorityPayload(payload);
  const guardKey = bundleAuthorityGuardKey(scope, projectId, taskId);
  const rowId = bundleAuthorityRowId(scope, projectId, taskId);
  const state = getAuthorityState(guardKey);
  const write = Promise.resolve(state.write).then(async (): Promise<CrewR4AuthorityPersistence> => {
    const sqlite = Promise.resolve().then(openPort);
    const writeSqlite = (port: CrewR4SqlitePort) => withTransaction(port, tx =>
      upsertLocalDraft(tx, rowId, BUNDLE_AUTHORITY_DRAFT_KIND, observation));
    const writeSecure = () => SecureStore.setItemAsync(guardKey, payload, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    let saves: Promise<unknown>[];

    if ('revalidationRequired' in observation || observation.revoked) {
      // An offline block needs no local read. SQLite initialization must not delay its independent write.
      saves = [sqlite.then(writeSqlite), Promise.resolve().then(writeSecure)];
    } else {
      const [local, secure] = await Promise.allSettled([
        sqlite.then(async port => ({ port, payload: await readBundleAuthorityRow(port, scope, projectId, taskId) })),
        Promise.resolve().then(() => SecureStore.getItemAsync(guardKey)),
      ]);
      const previous = [
        state.volatile,
        local.status === 'fulfilled' ? repairableAuthority(local.value.payload) : null,
        secure.status === 'fulfilled' ? repairableAuthority(secure.value) : null,
      ];
      if (previous.some(prior => isOlderAuthority(observation, prior))) return 'UNCHANGED';

      saves = [Promise.resolve().then(async () => {
        if (secure.status !== 'fulfilled' || secure.value !== payload) await writeSecure();
      })];
      if (local.status === 'fulfilled') {
        const { port, payload: stored } = local.value;
        saves.push(stored === payload ? Promise.resolve() : writeSqlite(port));
      }
    }
    state.volatile = observation;
    const results = await Promise.allSettled(saves);
    if (results.some(result => result.status === 'fulfilled')) {
      state.volatile = null;
      return 'PERSISTED';
    }
    return 'VOLATILE';
  });
  state.generation++;
  state.write = write;
  try {
    return await write;
  } finally {
    if (state.write === write) state.write = null;
    releaseAuthorityState(guardKey, state);
  }
}

function canonicalBundleFacts(bundle: M05CrewTaskBundleResponse): string {
  return JSON.stringify({
    task: {
      taskId: bundle.task.taskId,
      projectId: bundle.task.projectId,
      routeId: bundle.task.routeId,
      kind: bundle.task.kind,
      state: bundle.task.state,
      assignmentId: bundle.task.assignmentId,
      crewId: bundle.task.crewId,
      revisionId: bundle.task.revisionId,
      assignedAt: bundle.task.assignedAt,
      endsAt: bundle.task.endsAt,
      transferCount: bundle.task.transferCount,
      version: bundle.task.version,
    },
    round: bundle.round ?? 1,
    roundDueAt: bundle.roundDueAt ?? null,
    normalContinuation: bundle.normalContinuation ?? null,
    snapshotId: bundle.snapshotId,
    timeAnchorId: bundle.timeAnchorId,
    deviceId: bundle.deviceId,
    route: bundle.route,
    policy: bundle.policy,
    defects: bundle.defects,
    verificationTargets: bundle.verificationTargets,
    approvedItems: bundle.approvedItems,
    photoRules: bundle.photoRules,
    fastTrackWindows: bundle.fastTrackWindows,
    evidenceRefs: bundle.evidenceRefs,
  });
}

function assertMonotonicBundleUpdate(
  existing: CrewR4StoredBundleRecord | null,
  next: M05CrewTaskBundleResponse,
  opts: { requireRoundAdvance?: boolean } = {},
): void {
  if (!existing) return;
  const nextRound = next.round ?? 1;
  const prevVer = decodeTaskVersionBigEndian(existing.bundle.task.version);
  const nextVer = decodeTaskVersionBigEndian(next.task.version);

  if (opts.requireRoundAdvance) {
    if (existing.assignmentId !== next.task.assignmentId) {
      throw new Error('crew_r4_round_transition_assignment_mismatch');
    }
    if (nextRound <= existing.round) {
      throw new Error('crew_r4_round_transition_not_advancing');
    }
    if (nextVer < prevVer) {
      throw new Error('crew_r4_bundle_stale_version');
    }
    return;
  }

  if (existing.assignmentId === next.task.assignmentId) {
    if (nextRound < existing.round) {
      throw new Error('crew_r4_bundle_stale_round');
    }
    if (nextRound === existing.round) {
      if (nextVer < prevVer) {
        throw new Error('crew_r4_bundle_stale_version');
      }
      if (nextVer === prevVer && canonicalBundleFacts(existing.bundle) !== canonicalBundleFacts(next)) {
        throw new Error('crew_r4_bundle_version_conflict');
      }
      if (
        (existing.bundle.task.state === 'SUBMITTED' && next.task.state === 'ACCEPTED') ||
        (existing.bundle.task.state === 'COMPLETED' && next.task.state !== 'COMPLETED')
      ) {
        throw new Error('crew_r4_bundle_state_regression');
      }
    }
  } else {
    if (nextVer < prevVer) throw Error('crew_r4_bundle_stale_version');
    if (nextVer === prevVer) throw Error('crew_r4_bundle_version_conflict');
  }
}

type LocalFileVerifyStatus = 'OK' | 'MISSING' | 'CHECKSUM_MISMATCH' | 'READ_ERROR';

async function defaultVerifyLocalFileStatus(
  localPath: string,
  expectedSha256: string,
): Promise<LocalFileVerifyStatus> {
  if (!localPath || !expectedSha256) return 'MISSING';
  const expected = expectedSha256.toLowerCase();
  try {
    const { File } = require('expo-file-system') as typeof import('expo-file-system');
    const file = new File(localPath);
    if (!file.exists) return 'MISSING';
    const actual = await sha256BytesStrict(await file.bytes());
    return actual === expected ? 'OK' : 'CHECKSUM_MISMATCH';
  } catch {
    return 'READ_ERROR';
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
  options: CrewR4ReadinessOptions = {},
): Promise<{
  readinessStatus: CrewR4OfflineReadiness;
  offlineReady: boolean;
  verifiedEvidence: Record<string, CrewR4VerifiedEvidenceRecord>;
  missingFileIds: string[];
  mismatchedFileIds: string[];
}> {
  const verifiedEvidence: Record<string, CrewR4VerifiedEvidenceRecord> = {};
  const missingFileIds: string[] = [];
  const mismatchedFileIds: string[] = [];

  const round =
    typeof bundle.round === 'number' && Number.isSafeInteger(bundle.round) && bundle.round >= 1
      ? bundle.round
      : 1;

  for (const ref of bundle.evidenceRefs) {
    const rowId = evidenceRowId(
      accountScope,
      bundle.task.projectId,
      bundle.task.taskId,
      bundle.task.assignmentId,
      round,
      ref.fileId,
    );
    const stored = await readLocalDraft<CrewR4VerifiedEvidenceRecord>(port, rowId);
    const storedHash = normalizeSha256(stored?.checksumSha256);
    if (!stored || stored.fileId !== ref.fileId || stored.sourceId !== (ref.sourceId ?? null) ||
      !storedHash || !stored.localPath) {
      missingFileIds.push(ref.fileId);
      continue;
    }

    let status: LocalFileVerifyStatus = 'MISSING';
    try {
      if (options.verifyFile) {
        status = (await options.verifyFile(stored.localPath, storedHash)) ? 'OK' : 'MISSING';
      } else if (options.fileExists) {
        const exists = await options.fileExists(stored.localPath);
        if (!exists) {
          status = 'MISSING';
        } else if (options.readFileBytes && options.sha256Bytes) {
          const bytes = await options.readFileBytes(stored.localPath);
          const actual = normalizeSha256(await options.sha256Bytes(bytes));
          status = actual === storedHash ? 'OK' : 'CHECKSUM_MISMATCH';
        } else {
          status = 'OK';
        }
      } else {
        status = await defaultVerifyLocalFileStatus(stored.localPath, storedHash);
      }
    } catch {
      status = 'READ_ERROR';
    }

    if (status !== 'OK') {
      missingFileIds.push(ref.fileId);
      if (status === 'CHECKSUM_MISMATCH') {
        mismatchedFileIds.push(ref.fileId);
      }
      continue;
    }
    verifiedEvidence[ref.fileId] = stored;
  }

  const offlineReady = missingFileIds.length === 0 && mismatchedFileIds.length === 0;
  return {
    readinessStatus: offlineReady ? 'OFFLINE_READY' : 'INCOMPLETE',
    offlineReady,
    verifiedEvidence,
    missingFileIds,
    mismatchedFileIds,
  };
}

/**
 * Persists the full M05 bundle durably in SQLite `local_draft` inside an atomic transaction.
 * Rejects stale round, stale Int64 big-endian version, same-version payload conflict,
 * and same-round `SUBMITTED -> ACCEPTED` regression.
 */
export async function saveCrewR4FullBundle(
  port: CrewR4SqlitePort,
  accountScope: string,
  bundle: M05CrewTaskBundleResponse,
  etag: string | null = null,
  options: CrewR4ReadinessOptions & Pick<CrewR4EvidenceSyncDeps, 'assertCurrent'> = {},
): Promise<CrewR4StoredBundleRecord> {
  const round =
    typeof bundle.round === 'number' && Number.isSafeInteger(bundle.round) && bundle.round >= 1
      ? bundle.round
      : 1;
  const normalizedBundle: M05CrewTaskBundleResponse = { ...bundle, round };
  validateBundleLineage(accountScope, normalizedBundle, etag);
  const key = bundleRowId(accountScope, bundle.task.projectId, bundle.task.taskId);

  return withTransaction(port, async (tx) => {
    options.assertCurrent?.();
    const existing = await readLocalDraft<CrewR4StoredBundleRecord>(tx, key);
    options.assertCurrent?.();
    if (existing && existing.accountScope === accountScope) {
      assertMonotonicBundleUpdate(existing, normalizedBundle);
    }

    const readiness = await computeReadiness(tx, accountScope, normalizedBundle, options);
    options.assertCurrent?.();
    const sameGeneration = existing?.accountScope === accountScope && existing.assignmentId === bundle.task.assignmentId &&
      existing.round === round && existing.bundle.task.version === bundle.task.version;
    const failedDownloads = new Set(sameGeneration ? existing.mismatchedFileIds : []);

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
      missingFileIds: readiness.missingFileIds,
      mismatchedFileIds: readiness.missingFileIds.filter(id => failedDownloads.has(id)),
      bundle: normalizedBundle,
      verifiedEvidence: readiness.verifiedEvidence,
    };

    await upsertLocalDraft(tx, key, BUNDLE_DRAFT_KIND, record);
    options.assertCurrent?.();
    return record;
  });
}

/** The initial disk check from saving this M05 can only be reused by this preparation. */
export async function saveAndPrepareCrewR4Bundle(
  port: CrewR4SqlitePort,
  accountScope: string,
  bundle: M05CrewTaskBundleResponse,
  etag: string | null,
  deps: CrewR4EvidenceSyncDeps,
): Promise<CrewR4EvidenceSyncResult> {
  const saved = await saveCrewR4FullBundle(port, accountScope, bundle, etag, deps);
  return syncCrewR4StoredEvidence(port, saved, deps, true);
}

/**
 * Downloads every M06 reference evidence file listed in the persisted M05 bundle OUTSIDE
 * SQLite transactions, computes real SHA-256 over downloaded bytes, and then atomically
 * verifies that identity/assignment/round/version/snapshot/timeAnchor have NOT changed
 * before publishing evidence rows and recomputing readiness.
 */
export async function downloadAndVerifyCrewR4EvidenceRefs(
  port: CrewR4SqlitePort,
  accountScope: string,
  projectId: string,
  taskId: string,
  deps: CrewR4EvidenceSyncDeps,
): Promise<CrewR4EvidenceSyncResult> {
  const existing = await readStoredBundle(port, accountScope, projectId, taskId);
  if (!existing) {
    throw new Error('crew_r4_bundle_not_found');
  }
  return syncCrewR4StoredEvidence(port, existing, deps);
}

async function syncCrewR4StoredEvidence(
  port: CrewR4SqlitePort,
  existing: CrewR4StoredBundleRecord,
  deps: CrewR4EvidenceSyncDeps,
  reuseSavedReadiness = false,
): Promise<CrewR4EvidenceSyncResult> {
  const { accountScope, projectId, taskId } = existing;
  const key = bundleRowId(accountScope, projectId, taskId);
  const expected = {
    assignmentId: existing.assignmentId,
    round: existing.round,
    version: existing.bundle.task.version,
    snapshotId: existing.bundle.snapshotId,
    timeAnchorId: existing.bundle.timeAnchorId,
  };

  const check = () => deps.assertCurrent?.();
  const mismatchedFileIds: string[] = [];
  const failuresByFile = new Map<string, CrewR4EvidenceFailureStage>();
  const total = existing.bundle.evidenceRefs.length;

  // Each durable file can be reused after losing connectivity or restarting. Verify
  // the bundle generation in the same transaction as every evidence write.
  const currentBundle = async (tx: CrewR4SqlitePort) => {
    check();
    const current = await readStoredBundle(tx, accountScope, projectId, taskId);
    check();
    if (!current) {
      throw new Error('crew_r4_bundle_not_found');
    }
    if (
      current.assignmentId !== expected.assignmentId ||
      current.round !== expected.round ||
      current.bundle.task.version !== expected.version ||
      current.bundle.snapshotId !== expected.snapshotId ||
      current.bundle.timeAnchorId !== expected.timeAnchorId
    ) {
      throw new Error('crew_r4_evidence_stale_bundle');
    }

    return current;
  };
  const options = { fileExists: deps.fileExists, verifyFile: deps.verifyFile };
  if (reuseSavedReadiness) await currentBundle(port);
  const cached = reuseSavedReadiness ? existing : await computeReadiness(port, accountScope, existing.bundle, options);
  check();
  let verified = total - (cached.missingFileIds?.length ?? total);
  deps.onProgress?.(verified, total);
  const statusOf = (error: unknown) => (error as { response?: { status?: number } })?.response?.status;
  for (const ref of existing.bundle.evidenceRefs) {
    if (cached.verifiedEvidence[ref.fileId]) continue;
    check();
    let record: CrewR4VerifiedEvidenceRecord;
    let stage: CrewR4EvidenceFailureStage = 'metadata';
    try {
      let meta = await deps.fetchEvidenceMeta(projectId, taskId, ref.fileId);
      check();
      const context = { projectId, taskId, fileId: ref.fileId };
      const refresh = async () => {
        stage = 'metadata';
        check();
        const next = await deps.fetchEvidenceMeta(projectId, taskId, ref.fileId);
        check();
        return next;
      };
      const renewed = Date.parse(meta.expiresAt) <= Date.now();
      if (renewed) meta = await refresh();
      stage = 'checksum';
      let expectedHash = normalizeSha256(meta.checksumSha256);
      let bytes = expectedHash ? await deps.readPreparedEvidence?.(ref.fileId) : null;
      check();
      let actualHash = bytes?.byteLength ? normalizeSha256(await deps.sha256Bytes(bytes)) : null;
      check();
      if (!bytes?.byteLength || actualHash !== expectedHash) {
        stage = 'download';
        try {
          bytes = await deps.downloadBytes(meta.contentUrl, context);
        } catch (error) {
          // A 404 can mean the proof expired. M06 checks authority again and renews it once.
          if (renewed || statusOf(error) !== 404) throw error;
          meta = await refresh();
          stage = 'download';
          bytes = await deps.downloadBytes(meta.contentUrl, context);
        }
        check();
        stage = 'checksum';
        expectedHash = normalizeSha256(meta.checksumSha256);
        actualHash = normalizeSha256(await deps.sha256Bytes(bytes));
      }
      check();
      if (!expectedHash || !bytes.byteLength || expectedHash !== actualHash) {
        mismatchedFileIds.push(ref.fileId);
        failuresByFile.set(ref.fileId, 'checksum');
        continue;
      }
      stage = 'write';
      const localPath = await deps.writeLocalFile(ref.fileId, bytes, meta.mediaType);
      check();
      stage = 'readback';
      const verification = deps.verifyFile
        ? ((await deps.verifyFile(localPath, actualHash)) ? 'OK' : 'MISSING')
        : deps.fileExists
          ? ((await deps.fileExists(localPath)) ? 'OK' : 'MISSING')
          : await defaultVerifyLocalFileStatus(localPath, actualHash);
      check();
      if (verification !== 'OK') {
        if (verification === 'CHECKSUM_MISMATCH') mismatchedFileIds.push(ref.fileId);
        failuresByFile.set(ref.fileId, verification === 'CHECKSUM_MISMATCH' ? 'checksum' : 'readback');
        continue;
      }
      record = { fileId: ref.fileId, sourceId: ref.sourceId ?? null, mediaType: meta.mediaType,
        checksumSha256: actualHash, localPath, sizeBytes: bytes.byteLength, verifiedAt: new Date().toISOString() };
    } catch (error) {
      check();
      const status = statusOf(error);
      if (status === 401 || status === 404) throw error;
      const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
      if (status === 403 || code === 'assignment_revoked' || (error as Error)?.message === 'assignment_revoked')
        throw Error('assignment_revoked');
      failuresByFile.set(ref.fileId, stage);
      continue;
    }
    await withTransaction(port, async (tx) => {
      const current = await currentBundle(tx);
      await upsertLocalDraft(tx, evidenceRowId(accountScope, projectId, taskId, current.assignmentId,
        current.round, ref.fileId), EVIDENCE_DRAFT_KIND, record);
      check();
    });
    check();
    deps.onProgress?.(++verified, total);
  }

  const result = await withTransaction(port, async (tx): Promise<CrewR4EvidenceSyncResult> => {
    const current = await currentBundle(tx);
    const readiness = await computeReadiness(tx, accountScope, current.bundle, options);
    check();

    const failedDownloads = new Set([...(current.mismatchedFileIds ?? []), ...mismatchedFileIds]);
    const persistedMismatches = readiness.missingFileIds.filter(id => failedDownloads.has(id));
    const mismatchedSet = new Set([...persistedMismatches, ...readiness.mismatchedFileIds]);
    const missingFileIds = readiness.missingFileIds.filter((id) => !mismatchedSet.has(id));
    const failures: CrewR4EvidenceSyncResult['failures'] = {};
    for (const id of readiness.missingFileIds) {
      const stage = failuresByFile.get(id) ?? (readiness.mismatchedFileIds.includes(id) ? 'checksum' : 'readback');
      failures[stage] = (failures[stage] ?? 0) + 1;
    }
    const offlineReady = readiness.offlineReady;
    const readinessStatus: CrewR4OfflineReadiness = offlineReady ? 'OFFLINE_READY' : 'INCOMPLETE';

    const updated: CrewR4StoredBundleRecord = {
      ...current,
      readinessStatus,
      offlineReady,
      missingFileIds,
      mismatchedFileIds: persistedMismatches,
      verifiedEvidence: readiness.verifiedEvidence,
    };
    await upsertLocalDraft(tx, key, BUNDLE_DRAFT_KIND, updated);
    check();

    return {
      record: updated,
      readinessStatus,
      offlineReady,
      missingFileIds,
      mismatchedFileIds: [...mismatchedSet],
      failures,
    };
  });
  check();
  return result;
}

/**
 * Reads a persisted M05 bundle offline (zero network), re-verifying real file existence
 * and SHA-256 checksums by default (never trusting SQLite metadata alone).
 */
export async function readCrewR4OfflineBundle(
  port: CrewR4SqlitePort,
  accountScope: string,
  projectId: string,
  taskId: string,
  options: CrewR4ReadinessOptions = {},
): Promise<CrewR4StoredBundleRecord | null> {
  const existing = await readStoredBundle(port, accountScope, projectId, taskId);
  if (!existing) return null;
  if (!await canReadCachedCrewR4Bundle(port, existing)) return null;
  const readiness = await computeReadiness(port, accountScope, existing.bundle, options);
  if (!await canReadCachedCrewR4Bundle(port, existing)) return null;
  const failedDownloads = new Set(existing.mismatchedFileIds);
  const mismatchedFileIds = new Set([
    ...readiness.mismatchedFileIds, ...readiness.missingFileIds.filter(id => failedDownloads.has(id)),
  ]);
  return {
    ...existing,
    readinessStatus: readiness.readinessStatus,
    offlineReady: readiness.offlineReady,
    missingFileIds: readiness.missingFileIds,
    mismatchedFileIds: [...mismatchedFileIds],
    verifiedEvidence: readiness.verifiedEvidence,
  };
}

/**
 * Atomically applies a NORMAL round transition (e.g. round 1 -> round 2) without calling M03 again:
 * validates same assignmentId, strictly higher round, and non-decreasing Int64 version inside
 * the same SQLite transaction.
 */
export async function applyNormalRoundTransition(
  port: CrewR4SqlitePort,
  accountScope: string,
  nextBundle: M05CrewTaskBundleResponse,
  etag: string | null = null,
  options: CrewR4ReadinessOptions = {},
): Promise<CrewR4StoredBundleRecord> {
  const nextRound =
    typeof nextBundle.round === 'number' && Number.isSafeInteger(nextBundle.round) && nextBundle.round >= 1
      ? nextBundle.round
      : 1;
  const normalizedBundle: M05CrewTaskBundleResponse = { ...nextBundle, round: nextRound };
  validateBundleLineage(accountScope, normalizedBundle, etag);
  const key = bundleRowId(accountScope, nextBundle.task.projectId, nextBundle.task.taskId);

  return withTransaction(port, async (tx) => {
    const existing = await readLocalDraft<CrewR4StoredBundleRecord>(tx, key);
    if (existing && existing.accountScope === accountScope) {
      assertMonotonicBundleUpdate(existing, normalizedBundle, { requireRoundAdvance: true });
      // Carry forward already-verified evidence rows ONLY within the same assignment when advancing round.
      for (const ref of normalizedBundle.evidenceRefs) {
        const prevRow = await readLocalDraft<CrewR4VerifiedEvidenceRecord>(
          tx,
          evidenceRowId(
            accountScope,
            nextBundle.task.projectId,
            nextBundle.task.taskId,
            existing.assignmentId,
            existing.round,
            ref.fileId,
          ),
        );
        if (prevRow) {
          await upsertLocalDraft(
            tx,
            evidenceRowId(
              accountScope,
              nextBundle.task.projectId,
              nextBundle.task.taskId,
              nextBundle.task.assignmentId,
              nextRound,
              ref.fileId,
            ),
            EVIDENCE_DRAFT_KIND,
            prevRow,
          );
        }
      }
    }

    const readiness = await computeReadiness(tx, accountScope, normalizedBundle, options);
    const record: CrewR4StoredBundleRecord = {
      schemaVersion: 1,
      accountScope,
      projectId: nextBundle.task.projectId,
      taskId: nextBundle.task.taskId,
      assignmentId: nextBundle.task.assignmentId,
      round: nextRound,
      etag: etag ?? (nextBundle.task.version ? `"${nextBundle.task.version}"` : null),
      downloadedAt: new Date().toISOString(),
      readinessStatus: readiness.readinessStatus,
      offlineReady: readiness.offlineReady,
      missingFileIds: readiness.missingFileIds,
      bundle: normalizedBundle,
      verifiedEvidence: readiness.verifiedEvidence,
    };

    await upsertLocalDraft(tx, key, BUNDLE_DRAFT_KIND, record);
    return record;
  });
}
