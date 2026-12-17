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
  readPreparedEvidence?: (fileId: string, checksum: string) => Promise<Uint8Array | null>;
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
}

const BUNDLE_DRAFT_KIND = 'crew_r4_bundle';
const EVIDENCE_DRAFT_KIND = 'crew_r4_evidence';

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
  return `crew-r4-bundle:${accountScope}:${projectId}:${taskId}`;
}

/** Local discovery. Opening the task rechecks the assignment and each reference file. */
export async function listStoredCrewR4TaskBundles(port: CrewR4SqlitePort, identity: CrewR4AccountIdentity) {
  const scope = buildCrewR4AccountScope(identity);
  const prefix = `crew-r4-bundle:${scope}:`;
  const rows = await port.getAllAsync<{ id: string; payload: string }>(
    'SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ? ORDER BY updated_at DESC',
    BUNDLE_DRAFT_KIND, prefix.length, prefix,
  );
  return rows.flatMap(row => {
    try {
      const record = JSON.parse(row.payload) as CrewR4StoredBundleRecord;
      const task = record.bundle.task;
      if (record.schemaVersion !== 1 || record.accountScope !== scope || task.crewId !== identity.actorId ||
          task.projectId !== record.projectId || task.taskId !== record.taskId || task.assignmentId !== record.assignmentId ||
          typeof task.kind !== 'string' || typeof task.state !== 'string' || !Array.isArray(task.actions) ||
          row.id !== bundleRowId(scope, task.projectId, task.taskId)) return [];
      return [record.bundle];
    } catch {
      return [];
    }
  });
}

export async function listStoredCrewR4Tasks(port: CrewR4SqlitePort, identity: CrewR4AccountIdentity) {
  return (await listStoredCrewR4TaskBundles(port, identity)).map(({ task }) => task);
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
  return async (fileId, bytes, mediaType) => {
    const safeExt = mediaType.includes('png') ? 'png' : mediaType.includes('webp') ? 'webp' : 'jpg';
    const scopeTag = (await sha256BytesStrict(new TextEncoder().encode(accountScope))).slice(0, 16);
    const { Paths, Directory, File } = require('expo-file-system') as typeof import('expo-file-system');
    const dir = new Directory(Paths.document, 'crew-r4-cache', scopeTag, projectId, taskId, assignmentId, `r${round}`);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const file = new File(dir, `${fileId}.${safeExt}`);
    file.write(bytes);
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
      file(fileId).write(bytes);
    },
    read(fileId: string) {
      return file(fileId).bytes();
    },
  };
}

export async function decryptCrewR4PreparedEvidence(bytes: Uint8Array, activationKey: string) {
  const { AESEncryptionKey, AESSealedData, aesDecryptAsync } = require('expo-crypto') as typeof import('expo-crypto');
  const key = await AESEncryptionKey.import(activationKey, 'base64');
  // R4 ciphertext is nonce (12 bytes), GCM tag (16 bytes), then the encrypted file.
  const sealed = AESSealedData.fromParts(bytes.slice(0, 12), bytes.slice(28), bytes.slice(12, 28));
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
  } else if (nextVer < prevVer) {
    throw new Error('crew_r4_bundle_stale_version');
  }
}

type LocalFileVerifyStatus = 'OK' | 'MISSING' | 'CHECKSUM_MISMATCH' | 'READ_ERROR';

async function defaultVerifyLocalFileStatus(
  localPath: string,
  expectedSha256: string,
): Promise<LocalFileVerifyStatus> {
  if (!localPath || !expectedSha256) return 'MISSING';
  const expected = expectedSha256.toLowerCase();
  const dynamicRequire = typeof require === 'function' ? require : null;

  // 1. Node runtime (tests / CLI): read real file bytes + verify SHA-256 content match.
  try {
    if (dynamicRequire) {
      const nodeFs = dynamicRequire('node:fs') as {
        existsSync?: (p: string) => boolean;
        statSync?: (p: string) => { isFile(): boolean };
        readFileSync?: (p: string) => Uint8Array;
      };
      if (
        nodeFs &&
        typeof nodeFs.existsSync === 'function' &&
        typeof nodeFs.statSync === 'function' &&
        typeof nodeFs.readFileSync === 'function'
      ) {
        if (!nodeFs.existsSync(localPath)) return 'MISSING';
        const stat = nodeFs.statSync(localPath);
        if (!stat.isFile()) return 'MISSING';
        const bytes = nodeFs.readFileSync(localPath);
        const actual = await sha256BytesStrict(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
        return actual === expected ? 'OK' : 'CHECKSUM_MISMATCH';
      }
    }
  } catch {
    // Not running under Node or fs unavailable; try Expo FileSystem SDK 58 File API next.
  }

  // 2. React Native / Expo SDK 58 runtime: use `File` class to read real bytes and verify SHA-256.
  try {
    const expoFs = require('expo-file-system') as
      | {
          File?: new (uri: string) => {
            exists?: boolean;
            bytes?: () => Promise<Uint8Array>;
            arrayBuffer?: () => Promise<ArrayBuffer>;
          };
        }
      | undefined;
    if (expoFs && typeof expoFs.File === 'function') {
      const file = new expoFs.File(localPath);
      if (!file.exists) return 'MISSING';
      let bytes: Uint8Array | null = null;
      if (typeof file.bytes === 'function') {
        bytes = await file.bytes();
      } else if (typeof file.arrayBuffer === 'function') {
        bytes = new Uint8Array(await file.arrayBuffer());
      }
      if (!bytes) return 'READ_ERROR';
      const actual = await sha256BytesStrict(bytes);
      return actual === expected ? 'OK' : 'CHECKSUM_MISMATCH';
    }
  } catch {
    // expo-file-system File API unavailable.
  }

  // 3. Fail closed: never claim OFFLINE_READY when file bytes & checksum cannot be verified.
  return 'READ_ERROR';
}

async function defaultVerifyLocalFile(localPath: string, expectedSha256: string): Promise<boolean> {
  return (await defaultVerifyLocalFileStatus(localPath, expectedSha256)) === 'OK';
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
    if (!stored || !storedHash || !stored.localPath) {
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
  options: CrewR4ReadinessOptions = {},
): Promise<CrewR4StoredBundleRecord> {
  validateM05BundleStructure(bundle);
  const round =
    typeof bundle.round === 'number' && Number.isSafeInteger(bundle.round) && bundle.round >= 1
      ? bundle.round
      : 1;
  const normalizedBundle: M05CrewTaskBundleResponse = { ...bundle, round };
  const key = bundleRowId(accountScope, bundle.task.projectId, bundle.task.taskId);

  return withTransaction(port, async (tx) => {
    const existing = await readLocalDraft<CrewR4StoredBundleRecord>(tx, key);
    if (existing && existing.accountScope === accountScope) {
      assertMonotonicBundleUpdate(existing, normalizedBundle);
    }

    const readiness = await computeReadiness(tx, accountScope, normalizedBundle, options);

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
      bundle: normalizedBundle,
      verifiedEvidence: readiness.verifiedEvidence,
    };

    await upsertLocalDraft(tx, key, BUNDLE_DRAFT_KIND, record);
    return record;
  });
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
  const key = bundleRowId(accountScope, projectId, taskId);
  const existing = await readLocalDraft<CrewR4StoredBundleRecord>(port, key);
  if (!existing || existing.accountScope !== accountScope) {
    throw new Error('crew_r4_bundle_not_found');
  }

  const expected = {
    assignmentId: existing.assignmentId,
    round: existing.round,
    version: existing.bundle.task.version,
    snapshotId: existing.bundle.snapshotId,
    timeAnchorId: existing.bundle.timeAnchorId,
  };

  const check = () => deps.assertCurrent?.();
  const mismatchedFileIds: string[] = [];
  const total = existing.bundle.evidenceRefs.length;
  const options = { fileExists: deps.fileExists, verifyFile: deps.verifyFile };
  const cached = await computeReadiness(port, accountScope, existing.bundle, options);
  check();
  let verified = total - cached.missingFileIds.length;
  deps.onProgress?.(verified, total);

  // Each durable file can be reused after losing connectivity or restarting. Verify
  // the bundle generation in the same transaction as every evidence write.
  const currentBundle = async (tx: CrewR4SqlitePort) => {
    check();
    const current = await readLocalDraft<CrewR4StoredBundleRecord>(tx, key);
    if (!current || current.accountScope !== accountScope) {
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
  const statusOf = (error: unknown) => (error as { response?: { status?: number } })?.response?.status;
  for (const ref of existing.bundle.evidenceRefs) {
    if (cached.verifiedEvidence[ref.fileId]) continue;
    check();
    let record: CrewR4VerifiedEvidenceRecord;
    try {
      let meta = await deps.fetchEvidenceMeta(projectId, taskId, ref.fileId);
      check();
      const context = { projectId, taskId, fileId: ref.fileId };
      const refresh = async () => {
        check();
        const next = await deps.fetchEvidenceMeta(projectId, taskId, ref.fileId);
        check();
        return next;
      };
      const renewed = Date.parse(meta.expiresAt) <= Date.now();
      if (renewed) meta = await refresh();
      let bytes: Uint8Array;
      try {
        const prepared = await deps.readPreparedEvidence?.(ref.fileId, meta.checksumSha256);
        check();
        bytes = prepared ?? await deps.downloadBytes(meta.contentUrl, context);
      } catch (error) {
        // The controller masks expired proofs as 404. An authenticated metadata
        // read checks permission again. A second failure never loops.
        if (renewed || statusOf(error) !== 404) throw error;
        meta = await refresh();
        bytes = await deps.downloadBytes(meta.contentUrl, context);
      }
      check();
      const expectedHash = normalizeSha256(meta.checksumSha256);
      const actualHash = normalizeSha256(await deps.sha256Bytes(bytes));
      check();
      if (!expectedHash || !bytes.byteLength || expectedHash !== actualHash) {
        mismatchedFileIds.push(ref.fileId);
        continue;
      }
      const localPath = await deps.writeLocalFile(ref.fileId, bytes, meta.mediaType);
      check();
      const intact = deps.verifyFile ? await deps.verifyFile(localPath, actualHash)
        : deps.fileExists ? await deps.fileExists(localPath) : await defaultVerifyLocalFile(localPath, actualHash);
      if (!intact) continue;
      record = { fileId: ref.fileId, sourceId: ref.sourceId ?? null, mediaType: meta.mediaType,
        checksumSha256: actualHash, localPath, sizeBytes: bytes.byteLength, verifiedAt: new Date().toISOString() };
    } catch (error) {
      check();
      const status = statusOf(error);
      if (status === 401 || status === 404) throw error;
      if (status === 403 || (error as Error)?.message === 'assignment_revoked')
        throw Error('assignment_revoked');
      continue;
    }
    await withTransaction(port, async (tx) => {
      const current = await currentBundle(tx);
      check();
      await upsertLocalDraft(tx, evidenceRowId(accountScope, projectId, taskId, current.assignmentId,
        current.round, ref.fileId), EVIDENCE_DRAFT_KIND, record);
    });
    check();
    deps.onProgress?.(++verified, total);
  }

  return withTransaction(port, async (tx) => {
    const current = await currentBundle(tx);
    const readiness = await computeReadiness(tx, accountScope, current.bundle, {
      fileExists: deps.fileExists,
      verifyFile: deps.verifyFile,
    });

    const mismatchedSet = new Set(mismatchedFileIds);
    const missingFileIds = readiness.missingFileIds.filter((id) => !mismatchedSet.has(id));
    const offlineReady = readiness.offlineReady && mismatchedFileIds.length === 0;
    const readinessStatus: CrewR4OfflineReadiness = offlineReady ? 'OFFLINE_READY' : 'INCOMPLETE';

    const updated: CrewR4StoredBundleRecord = {
      ...current,
      readinessStatus,
      offlineReady,
      missingFileIds,
      verifiedEvidence: readiness.verifiedEvidence,
    };
    await upsertLocalDraft(tx, key, BUNDLE_DRAFT_KIND, updated);

    return {
      record: updated,
      readinessStatus,
      offlineReady,
      missingFileIds,
      mismatchedFileIds,
    };
  });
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
  const key = bundleRowId(accountScope, projectId, taskId);
  const row = await port.getFirstAsync<{ payload: string }>(
    `SELECT payload FROM local_draft WHERE id = ?`,
    key,
  );
  if (!row?.payload) {
    return null;
  }
  let existing: CrewR4StoredBundleRecord;
  try {
    existing = JSON.parse(row.payload) as CrewR4StoredBundleRecord;
  } catch {
    throw new Error('crew_r4_offline_storage_corrupted');
  }
  if (
    !existing ||
    typeof existing !== 'object' ||
    existing.schemaVersion !== 1 ||
    !existing.bundle ||
    !existing.bundle.task ||
    !Array.isArray(existing.bundle.evidenceRefs)
  ) {
    throw new Error('crew_r4_offline_storage_corrupted');
  }
  if (existing.accountScope !== accountScope) {
    return null;
  }
  if (
    existing.projectId !== projectId ||
    existing.taskId !== taskId ||
    existing.bundle.task.projectId !== projectId ||
    existing.bundle.task.taskId !== taskId
  ) {
    throw new Error('crew_r4_offline_storage_corrupted');
  }
  const readiness = await computeReadiness(port, accountScope, existing.bundle, options);
  return {
    ...existing,
    readinessStatus: readiness.readinessStatus,
    offlineReady: readiness.offlineReady,
    missingFileIds: readiness.missingFileIds,
    mismatchedFileIds: readiness.mismatchedFileIds,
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
  validateM05BundleStructure(nextBundle);
  const nextRound =
    typeof nextBundle.round === 'number' && Number.isSafeInteger(nextBundle.round) && nextBundle.round >= 1
      ? nextBundle.round
      : 1;
  const normalizedBundle: M05CrewTaskBundleResponse = { ...nextBundle, round: nextRound };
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
