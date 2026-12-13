import { create } from 'zustand';
import { AppState, type AppStateStatus } from 'react-native';
import { readReporterPhotoBytes } from '../api/reporterMediaVault';
import { REPORTER_PRIVATE_PLAINTEXT } from '../api/reporterLocalMedia';
import type { MediaVaultReference } from '../offline/mediaVaultAccess';
import type { SQLiteDatabase } from 'expo-sqlite';
import { openDatabase } from '../offline/database';
import { uuidv4 } from '../utils/uuid';
import {
  MAX_PHOTO_BYTES,
  PART_SIZE_BYTES,
  computePollBackoffMs,
  httpUploadTransport,
  parseFileStatus,
  planUploadParts,
  sha256HexOfBytes,
  uploadErrorCode,
  uploadFailureMessage,
  UPLOAD_FAILURE_STAGES,
  isReporterSession,
} from '../api/uploads';
import { useAuthStore } from './auth';
import type {
  CompletedUploadPartDto,
  LocationSource,
  UploadPartUrlResponseDto,
  UploadTransport,
  UploadFailureStage,
} from '../api/uploads';
import { hasUsableCoordinate } from '../types/position';

import { apiClient } from '../api/client';
import { passwordSessionIdentity } from '../api/authApi';
import { expiredPartUrlReceipt, sameUploadPartNumbers, type PartUrlIssuance, type RetiredPartUrlIssuance } from '../api/uploadPartUrlRenewal';

let reporterContextEpoch = 0;
// Explicit, memory-only access to one previous storage partition. Authentication
// stays bound to the current login; neither journals nor their provenance move.
let recoveryAccess: { ownerId: string; environment: string; session: string; storageSession: string; epoch: number; draftStorageKey?: string } | null = null;
/** Continuity/provenance only; never grants authority. No token is persisted. */
export function reporterContext() {
  const auth = useAuthStore.getState();
  const environment = apiClient.defaults.baseURL ?? '';
  const ownerId = isReporterSession(auth) ? auth.user!.id : null;
  const session = ownerId ? passwordSessionIdentity(auth.token) : null;
  if (ownerId && (!session || JSON.parse(session)[0] !== ownerId)) throw { code: 'auth_unauthorized', status: 401 };
  const access = recoveryAccess;
  const matches = access && access.ownerId === ownerId && access.environment === environment &&
    access.session === session && access.epoch === reporterContextEpoch;
  const storageSession = matches ? access.storageSession : session;
  // Visiting another environment permanently revokes this recovery grant (ABA safe).
  if (access && !matches) recoveryAccess = null;
  return { ownerId, environment, session, storageSession, draftStorageKey: matches ? access.draftStorageKey : undefined, epoch: reporterContextEpoch,
    partition: `reporter-v2:${JSON.stringify([environment, ownerId, storageSession])}` };
}
/** Called only after live /me and persisted same-owner/environment validation. */
export function openReporterRecoveryPartition(context: ReturnType<typeof reporterContext>, storageSession: string, draftStorageKey?: string) {
  assertReporterContext(context);
  if (!context.ownerId || !context.session || !storageSession) throw { code: 'access_forbidden', status: 403 };
  if (activeUploadControllers.size || useUploadsStore.getState().busyItemIds.length ||
      useUploadsStore.getState().cancelBusyItemIds.length) throw { code: 'draft_locked' };
  useUploadsStore.getState().stopWatch();
  reporterContextEpoch++;
  recoveryAccess = { ownerId: context.ownerId, environment: context.environment, session: context.session,
    storageSession, draftStorageKey, epoch: reporterContextEpoch };
  useUploadsStore.setState({ items: [], hydrated: false, partitionId: reporterContext().partition });
}
export function closeReporterRecoveryPartition() {
  if (!recoveryAccess) return;
  recoveryAccess = null;
  reporterContextEpoch++;
  useUploadsStore.getState().stopWatch();
  for (const controller of activeUploadControllers.values()) controller.abort();
  useUploadsStore.setState({ items: [], hydrated: false, partitionId: reporterContext().partition });
}
/** New-form navigation selects an empty slot without changing existing drafts.
 * No HTTP, file deletion, or durable command is created until the user sends. */
export function startNewReporterForm() {
  closeReporterRecoveryPartition();
  const context = reporterContext();
  if (!context.ownerId || !context.session) return;
  reporterContextEpoch++;
  recoveryAccess = { ownerId: context.ownerId, environment: context.environment, session: context.session,
    storageSession: context.session, epoch: reporterContextEpoch,
    draftStorageKey: `reporter-command-v1:${context.partition}:${uuidv4()}` };
  useUploadsStore.getState().stopWatch();
  for (const controller of activeUploadControllers.values()) controller.abort();
  useUploadsStore.setState({ items: [], hydrated: false, partitionId: '' });
}
export function assertReporterContext(context: ReturnType<typeof reporterContext>) {
  const live = reporterContext();
  if (live.session !== context.session || live.partition !== context.partition ||
      live.epoch !== context.epoch || live.draftStorageKey !== context.draftStorageKey)
    throw { code: 'auth_unauthorized', status: 401 };
}
function requestedPartition(requested?: string) {
  const context = reporterContext();
  // Existing capture/upload callers supply actor hints, never a storage provenance.
  if (requested && requested !== context.partition && requested !== `reporter-${context.ownerId ?? 'guest'}`)
    throw { code: 'access_forbidden', status: 403 };
  return context;
}

/**
 * Hàng đợi upload ảnh private của Reporter (RPT-05/RPT-06).
 *
 * Vòng đời lấy đúng `media_state` của `src/offline/schema.sql`
 * (LOCAL_READY → SESSION_CREATED → UPLOADING → COMPLETE_REQUESTED → VERIFYING → VERIFIED, kèm FAILED).
 *
 * Ledger nằm trong SQLite và phân vùng theo tài khoản: mọi bước trung gian (session id, file id,
 * checksum, ETag từng part, version) đều ghi xuống đĩa để resume qua API-212 sau khi app bị kill.
 */

// Guard every authenticated call, including foreground/background queue entry points.
export const uploadTransport: UploadTransport = Object.fromEntries(
  Object.entries(httpUploadTransport).map(([name, method]) => [name, (...args: unknown[]) => {
    if (!isReporterSession(useAuthStore.getState())) throw { code: 'auth_unauthorized', status: 401 };
    return (method as (...values: unknown[]) => unknown)(...args);
  }]),
) as unknown as UploadTransport;

export type UploadMediaState =
  | 'LOCAL_READY'
  | 'SESSION_CREATED'
  | 'UPLOADING'
  | 'COMPLETE_REQUESTED'
  | 'VERIFYING'
  | 'VERIFIED'
  | 'FAILED';

export type UploadCancelState = 'REQUESTED' | 'UNKNOWN' | 'CONFIRMED' | 'BLOCKED' | null;

export const UPLOAD_STATE_LABELS: Record<UploadMediaState, string> = {
  LOCAL_READY: 'Chờ tải lên',
  SESSION_CREATED: 'Đã mở phiên tải',
  UPLOADING: 'Đang tải lên',
  COMPLETE_REQUESTED: 'Chờ máy chủ xác minh',
  VERIFYING: 'Đang xác minh toàn vẹn',
  VERIFIED: 'Đã xác minh',
  FAILED: 'Tải lên thất bại',
};

export interface UploadQueueItem {
  vault?: MediaVaultReference;
  storagePolicy?: typeof REPORTER_PRIVATE_PLAINTEXT;
  id: string;
  partitionId: string;
  uriLocal: string;
  fileName: string;
  mediaType: string;
  sizeBytes: number;
  checksumSha256: string;
  mediaState: UploadMediaState;
  uploadId: string | null;
  cancelState: UploadCancelState;
  fileId: string | null;
  sessionVersion: string | null;
  partSizeBytes: number;
  /** partNumber (chuỗi) → ETag do storage trả về */
  partETags: Record<string, string>;
  serverStatus: string | null;
  verifiedVersion: string | null;
  attempt: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  lastErrorStage?: UploadFailureStage;
  lastErrorStatus?: number;
  locationSource: LocationSource;
  latitude: number | null;
  longitude: number | null;
  /** Bán kính sai số GPS (mét, 68%); `null` khi thiết bị không cung cấp. */
  accuracyMeters: number | null;
  capturedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface EnqueuePhotoInput {
  id?: string;
  vault?: MediaVaultReference;
  storagePolicy?: typeof REPORTER_PRIVATE_PLAINTEXT;
  uriLocal: string;
  fileName: string;
  mediaType: string;
  sizeBytes: number;
  checksumSha256: string;
  capturedAt?: string;
  locationSource?: LocationSource;
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  partitionId?: string;
}

export function isTerminalMediaState(state: UploadMediaState): boolean {
  return state === 'VERIFIED' || state === 'FAILED';
}

/** Tỉ lệ byte đã tải lên theo số part đã có ETag. */
export function uploadedRatio(item: UploadQueueItem): number {
  if (item.sizeBytes <= 0) {
    return 0;
  }
  const parts = planUploadParts(item.sizeBytes, item.partSizeBytes);
  if (parts.length === 0) {
    return 0;
  }
  const done = parts.filter((part) => Boolean(item.partETags[String(part.partNumber)]))
    .reduce((bytes, part) => bytes + part.end - part.start, 0);
  return done / item.sizeBytes;
}

const UPLOAD_LEDGER_DDL = `
CREATE TABLE IF NOT EXISTS upload_ledger (
  id                TEXT PRIMARY KEY,
  partition_id      TEXT NOT NULL,
  uri_local         TEXT NOT NULL,
  file_name         TEXT NOT NULL,
  media_type        TEXT NOT NULL,
  size_bytes        INTEGER NOT NULL,
  checksum_sha256   TEXT NOT NULL,
  media_state       TEXT NOT NULL,
  upload_id         TEXT,
  cancel_state      TEXT,
  file_id           TEXT,
  session_version   TEXT,
  part_size_bytes   INTEGER NOT NULL,
  part_etags        TEXT NOT NULL DEFAULT '{}',
  server_status     TEXT,
  verified_version  TEXT,
  attempt           INTEGER NOT NULL DEFAULT 0,
  last_error_code   TEXT,
  last_error_message TEXT,
  location_source   TEXT NOT NULL DEFAULT 'UNKNOWN',
  latitude          REAL,
  longitude         REAL,
  accuracy_meters   REAL,
  captured_at       TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_upload_ledger_partition
  ON upload_ledger (partition_id, media_state, created_at ASC);`;

interface UploadLedgerRow {
  media_vault?: string | null;
  id: string;
  partition_id: string;
  uri_local: string;
  file_name: string;
  media_type: string;
  size_bytes: number;
  checksum_sha256: string;
  media_state: string;
  upload_id: string | null;
  cancel_state: string | null;
  file_id: string | null;
  session_version: string | null;
  part_size_bytes: number;
  part_etags: string;
  server_status: string | null;
  verified_version: string | null;
  attempt: number;
  last_error_code: string | null;
  last_error_message: string | null;
  location_source: string;
  latitude: number | null;
  longitude: number | null;
  accuracy_meters: number | null;
  captured_at: string;
  created_at: string;
  updated_at: string;
}

let database: SQLiteDatabase | null = null;

/**
 * Bổ sung cột thêm sau cho ledger đã tạo từ bản cũ (Phần 2): ledger cũ thiếu `accuracy_meters`.
 * `CREATE TABLE IF NOT EXISTS` không tự thêm cột nên phải migrate thủ công, idempotent.
 */
async function migrateLedger(db: SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(upload_ledger)');
  if (!columns.some((column) => column.name === 'accuracy_meters')) {
    await db.execAsync('ALTER TABLE upload_ledger ADD COLUMN accuracy_meters REAL');
  }
  if (!columns.some((column) => column.name === 'cancel_state')) {
    await db.execAsync('ALTER TABLE upload_ledger ADD COLUMN cancel_state TEXT');
  }
  if (!columns.some((column) => column.name === 'media_vault')) {
    await db.execAsync('ALTER TABLE upload_ledger ADD COLUMN media_vault TEXT');
  }
}

async function ledger(): Promise<SQLiteDatabase> {
  if (!database) {
    const opened = openDatabase();
    await opened.execAsync(UPLOAD_LEDGER_DDL);
    await migrateLedger(opened);
    database = opened;
  }
  return database;
}

function parsePartETags(raw: string): Record<string, string> {
  try {
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function toMediaState(raw: string): UploadMediaState {
  return raw in UPLOAD_STATE_LABELS ? (raw as UploadMediaState) : 'LOCAL_READY';
}

function mapRow(row: UploadLedgerRow): UploadQueueItem {
  // Additive diagnostic envelope in the existing text column. Legacy rows remain
  // readable and untouched; this is not a schema or command migration.
  let diagnostic: { stage?: UploadFailureStage; status?: number; message: string | null } = { message: row.last_error_message };
  try {
    const value = JSON.parse(row.last_error_message ?? 'null');
    if (value?.schema === 'upload-diagnostic-v1' && UPLOAD_FAILURE_STAGES.includes(value.stage) && typeof value.message === 'string')
      diagnostic = { stage: value.stage, status: Number.isInteger(value.status) ? value.status : undefined, message: value.message };
  } catch { /* Historical human-readable message. */ }
  const storage = row.media_vault == null ? undefined : JSON.parse(row.media_vault);
  return {
    ...(storage === REPORTER_PRIVATE_PLAINTEXT ? { storagePolicy: REPORTER_PRIVATE_PLAINTEXT }
      : storage !== undefined ? { vault: storage as MediaVaultReference } : {}),
    id: row.id,
    partitionId: row.partition_id,
    uriLocal: row.uri_local,
    fileName: row.file_name,
    mediaType: row.media_type,
    sizeBytes: row.size_bytes,
    checksumSha256: row.checksum_sha256,
    mediaState: toMediaState(row.media_state),
    uploadId: row.upload_id,
    cancelState: ['REQUESTED', 'UNKNOWN', 'CONFIRMED', 'BLOCKED'].includes(row.cancel_state ?? '')
      ? row.cancel_state as UploadCancelState : null,
    fileId: row.file_id,
    sessionVersion: row.session_version,
    partSizeBytes: row.part_size_bytes,
    partETags: parsePartETags(row.part_etags),
    serverStatus: row.server_status,
    verifiedVersion: row.verified_version,
    attempt: row.attempt,
    lastErrorCode: row.last_error_code,
    lastErrorMessage: diagnostic.message,
    lastErrorStage: diagnostic.stage,
    lastErrorStatus: diagnostic.status,
    locationSource: row.location_source as LocationSource,
    latitude: row.latitude,
    longitude: row.longitude,
    accuracyMeters: row.accuracy_meters,
    capturedAt: row.captured_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const pendingLedgerWrites = new Map<string, Promise<void>>();

async function writeItem(item: UploadQueueItem): Promise<void> {
  const db = await ledger();
  await db.runAsync(
    `INSERT OR REPLACE INTO upload_ledger (
      id, partition_id, uri_local, file_name, media_type, size_bytes, checksum_sha256,
      media_state, upload_id, cancel_state, file_id, session_version, part_size_bytes, part_etags,
      server_status, verified_version, attempt, last_error_code, last_error_message,
      location_source, latitude, longitude, accuracy_meters, captured_at, created_at, updated_at, media_vault
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    item.id,
    item.partitionId,
    item.uriLocal,
    item.fileName,
    item.mediaType,
    item.sizeBytes,
    item.checksumSha256,
    item.mediaState,
    item.uploadId,
    item.cancelState,
    item.fileId,
    item.sessionVersion,
    item.partSizeBytes,
    JSON.stringify(item.partETags),
    item.serverStatus,
    item.verifiedVersion,
    item.attempt,
    item.lastErrorCode,
    item.lastErrorCode && item.lastErrorStage ? JSON.stringify({ schema: 'upload-diagnostic-v1',
      stage: item.lastErrorStage, status: item.lastErrorStatus, message: item.lastErrorMessage }) : item.lastErrorMessage,
    item.locationSource,
    item.latitude,
    item.longitude,
    item.accuracyMeters,
    item.capturedAt,
    item.createdAt,
    item.updatedAt,
    item.vault === undefined && item.storagePolicy === undefined ? null : JSON.stringify(item.vault ?? item.storagePolicy),
  );
}

async function persistItem(item: UploadQueueItem): Promise<void> {
  // A pipeline write may already be waiting on SQLite when cancel starts. Serialize
  // by local item so its older snapshot cannot overwrite the durable cancel intent.
  const previous = pendingLedgerWrites.get(item.id) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(() => writeItem(item));
  pendingLedgerWrites.set(item.id, current);
  try {
    await current;
  } finally {
    if (pendingLedgerWrites.get(item.id) === current) pendingLedgerWrites.delete(item.id);
  }
}

async function loadItems(partitionId: string): Promise<UploadQueueItem[]> {
  const db = await ledger();
  const rows = await db.getAllAsync<UploadLedgerRow>(
    `SELECT * FROM upload_ledger WHERE partition_id = ? ORDER BY created_at ASC`,
    partitionId,
  );
  return rows.map(mapRow);
}

type ItemPatch = Partial<UploadQueueItem>;
type ItemUpdater = (patch: ItemPatch) => Promise<UploadQueueItem>;

/** Bước 2→6 của 03_Private-Photo-Upload.md. Idempotent: chạy lại sẽ resume từ part còn thiếu. */
async function runPipeline(item: UploadQueueItem, update: ItemUpdater, transport: UploadTransport): Promise<UploadQueueItem> {
  if (item.mediaState === 'COMPLETE_REQUESTED' || item.mediaState === 'VERIFYING') {
    const checked = await pollVerification(item, update, transport);
    if (checked.mediaState === 'VERIFIED' || checked.mediaState === 'FAILED') return checked;
    const session = await transport.getSession(item.uploadId!);
    if (session.id !== item.uploadId || session.fileId !== item.fileId) throw { code: 'upload_validation_failed' };
    if (['VERIFYING', 'VERIFIED', 'COMPLETED'].includes(session.status?.toUpperCase() ?? '')) return checked;
    // Unknown complete outcome: replay the frozen command, never adopt a new precondition.
    const parts = planUploadParts(item.sizeBytes, item.partSizeBytes).map(part => ({
      partNumber: part.partNumber, eTag: item.partETags[String(part.partNumber)],
    }));
    await transport.completeUpload(item.uploadId!, { parts, checksumSha256: item.checksumSha256 },
      item.sessionVersion!, `complete:${item.id}:${item.checksumSha256}`);
    return update({ mediaState: 'VERIFYING' });
  }
  const context=reporterContext();
  const bytes = await readReporterPhotoBytes({...item,uri:item.uriLocal},()=>{
    try {assertReporterContext(context);return true;} catch {return false;}
  });
  if (bytes.byteLength <= 0) {
    throw { code: 'upload_validation_failed', message: 'Tệp ảnh rỗng, vui lòng chụp lại.' };
  }
  if (bytes.byteLength > MAX_PHOTO_BYTES) {
    throw { code: 'upload_validation_failed', message: 'Ảnh vượt quá 20 MiB.' };
  }

  // A vault read verified this exact buffer against the ledger-bound reference.
  const checksum = item.vault !== undefined ? item.checksumSha256 : await sha256HexOfBytes(bytes);
  assertReporterContext(context);
  let current = item;
  if (current.sizeBytes !== bytes.byteLength || current.checksumSha256 !== checksum) {
    if (current.storagePolicy || current.uploadId || current.attempt > 0) {
      throw { code: 'upload_bytes_changed', message: 'Ảnh đã thay đổi. Giữ nguyên phiên cũ; vui lòng chọn lại ảnh cho một lần gửi mới.' };
    }
    current = await update({ sizeBytes: bytes.byteLength, checksumSha256: checksum });
  }

  if (!current.uploadId || !current.fileId) {
    const created = await transport.createSession(
      {
        fileName: current.fileName,
        mediaType: current.mediaType,
        sizeBytes: bytes.byteLength,
        checksumSha256: checksum,
      },
      `create:${current.id}:${checksum}`,
    );
    current = await update({
      uploadId: created.id,
      fileId: created.fileId,
      sessionVersion: created.version,
      serverStatus: created.status,
      mediaState: 'SESSION_CREATED',
      partSizeBytes: created.partSizeBytes,
    });
  }

  if (!current.uploadId || !current.fileId) {
    throw { code: 'upload_validation_failed', message: 'Thiếu phiên tải lên.' };
  }
  const uploadId = current.uploadId;

  if (current.mediaState === 'COMPLETE_REQUESTED' || current.mediaState === 'VERIFYING') {
    return current;
  }

  const parts = planUploadParts(bytes.byteLength, current.partSizeBytes);
  const missingParts = parts.filter((part) => !current.partETags[String(part.partNumber)]);
  if (missingParts.length > 0) {
    const numbers = parts.map(part => part.partNumber);
    const savedNumbers = current.partETags._urlsParts;
    const partNumbers: number[] = savedNumbers === undefined ? numbers : JSON.parse(savedNumbers);
    if (!sameUploadPartNumbers(numbers, partNumbers)) throw { code: 'upload_validation_failed' };
    let issuance: PartUrlIssuance = {
      key: current.partETags._urlsKey || uuidv4(), partNumbers,
      expiresAt: current.partETags._urlsExpireAt || undefined,
    };
    let history: RetiredPartUrlIssuance[] = JSON.parse(current.partETags._urlsHistory ?? '[]');
    if (!Array.isArray(history)) throw { code: 'upload_validation_failed' };
    const persistIssuance = async () => {
      current = await update({ partETags: {
        ...current.partETags,
        _urlsKey: issuance.key,
        _urlsParts: JSON.stringify(issuance.partNumbers),
        _urlsExpireAt: issuance.expiresAt ?? '',
        _urlsHistory: JSON.stringify(history),
      }});
    };
    if (!current.partETags._urlsKey || savedNumbers === undefined) await persistIssuance();
    let renewed = false;
    const admit = async () => {
      const send = () => transport.requestPartUrls(uploadId, { partNumbers: issuance.partNumbers }, issuance.key);
      let result;
      try { result = await send(); }
      catch (error) {
        assertReporterContext(context);
        const proof = expiredPartUrlReceipt(error, uploadId, issuance);
        if (!proof || renewed) throw error;
        renewed = true;
        history = [...history, { ...issuance, proof }];
        issuance = { key: uuidv4(), partNumbers: issuance.partNumbers };
        await persistIssuance();
        result = await send();
      }
      const issued = result.parts ?? [];
      if (!sameUploadPartNumbers(issued.map(part => part.partNumber), numbers)) throw { code: 'upload_storage_unavailable', status: 503 };
      const expiries = issued.map(part => part.expiresAt).filter((value): value is string => value !== undefined);
      if (expiries.some(expiry => !Number.isFinite(Date.parse(expiry)))) throw { code: 'upload_storage_unavailable', status: 503 };
      if (expiries.length) {
        issuance.expiresAt = expiries.reduce((earliest, expiry) => Date.parse(expiry) < Date.parse(earliest) ? expiry : earliest);
        await persistIssuance();
      }
      return new Map<number, UploadPartUrlResponseDto>(issued.flatMap(part =>
        part.partNumber === undefined ? [] : [[part.partNumber, part]],
      ));
    };
    let urlByPartNumber = await admit();
    for (const range of missingParts) {
      let partUrl = urlByPartNumber.get(range.partNumber);
      if (partUrl?.expiresAt && Date.parse(partUrl.expiresAt) <= Date.now()) {
        urlByPartNumber = await admit();
        partUrl = urlByPartNumber.get(range.partNumber);
        if (partUrl?.expiresAt && Date.parse(partUrl.expiresAt) <= Date.now()) throw { code: 'upload_storage_unavailable', status: 503 };
      }
      if (!partUrl?.url) {
        throw {
          code: 'upload_storage_unavailable',
          message: 'Không lấy được URL tải lên cho một phần của ảnh.',
        };
      }
      const stored = await transport.putPart(
        partUrl,
        bytes.subarray(range.start, range.end),
        current.mediaType,
      );
      current = await update({
        partETags: { ...current.partETags, [String(range.partNumber)]: stored.eTag },
        mediaState: 'UPLOADING',
      });
    }
  }

  const completedParts: CompletedUploadPartDto[] = parts.map((part) => ({
    partNumber: part.partNumber,
    eTag: current.partETags[String(part.partNumber)],
  }));
  if (completedParts.some((part) => !part.eTag)) {
    throw { code: 'upload_validation_failed', message: 'Thiếu ETag của một số phần ảnh.' };
  }

  const session = await transport.getSession(uploadId);
  if (!session.version) throw { code: 'precondition_required', status: 428 };
  current = await update({ sessionVersion: session.version, mediaState: 'COMPLETE_REQUESTED' });
  const completed = await transport.completeUpload(
    uploadId,
    { parts: completedParts, checksumSha256: checksum },
    current.sessionVersion ?? '',
    `complete:${current.id}:${checksum}`,
  );
  return update({
    mediaState: 'COMPLETE_REQUESTED',
    serverStatus: completed.status,
  });
}

/** Bước 7: poll API-208 tới khi terminal. `UNKNOWN` KHÔNG được coi là xong. */
async function pollVerification(item: UploadQueueItem, update: ItemUpdater, transport: UploadTransport): Promise<UploadQueueItem> {
  if (!item.fileId) {
    throw { code: 'upload_validation_failed', message: 'Thiếu mã tệp để xác minh.' };
  }
  const metadata = await transport.getFileMetadata(item.fileId);
  const status = parseFileStatus(metadata.status);
  if (status === 'VERIFIED' && metadata.id === item.fileId && metadata.version &&
      (!item.verifiedVersion || item.verifiedVersion === metadata.version) &&
      (metadata.mediaType == null || metadata.mediaType === item.mediaType) &&
      metadata.checksumSha256 === item.checksumSha256 && metadata.sizeBytes === item.sizeBytes) {
    return update({
      mediaState: 'VERIFIED',
      serverStatus: metadata.status,
      verifiedVersion: metadata.version,
      lastErrorCode: null,
      lastErrorMessage: null,
      lastErrorStage: undefined,
      lastErrorStatus: undefined,
    });
  }
  if (status === 'FAILED') {
    return update({
      mediaState: 'FAILED',
      serverStatus: metadata.status,
      lastErrorCode: 'upload_validation_failed',
      lastErrorMessage: 'Máy chủ từ chối tệp sau khi xác minh. Hãy chọn ảnh thay thế; ảnh và lần tải cũ vẫn được giữ.',
      lastErrorStage: 'upload_verify',
      lastErrorStatus: undefined,
    });
  }
  // A new successful read of this completed upload supersedes the previous
  // interrupted attempt's diagnostic. Pending is still NOT verified or sent.
  const recovered = metadata.id === item.fileId && status !== 'UNKNOWN' &&
    (item.mediaState === 'COMPLETE_REQUESTED' || item.mediaState === 'VERIFYING');
  return update({ mediaState: item.mediaState === 'FAILED' ? 'FAILED' : 'VERIFYING', serverStatus: metadata.status,
    ...(recovered ? { lastErrorCode: null, lastErrorMessage: null, lastErrorStage: undefined, lastErrorStatus: undefined } : {}),
  });
}

/** No authoritative cancellation/retirement or atomic cross-draft reference proof yet.
 * Retain ALL durable rows, including apparently local/failed/verified ones. A stale
 * in-memory state is never sufficient evidence for destructive cleanup. */
export const UPLOAD_RETENTION_NOTICE = 'Chưa thể xoá ảnh trong hàng đợi: cần giữ tệp và thông tin tải lên để khôi phục, xác minh và đối soát nháp. Ảnh vẫn được giữ trên thiết bị.';

interface UploadsState {
  partitionId: string;
  hydrated: boolean;
  items: UploadQueueItem[];
  busyItemIds: string[];
  cancelBusyItemIds: string[];
  watching: boolean;
  setPartition(partitionId: string): void;
  hydrate(partitionId?: string): Promise<void>;
  enqueuePhoto(input: EnqueuePhotoInput): Promise<string>;
  advanceItem(id: string, mode?: 'explicit' | 'observe', beforeRequest?: () => void,
    onProgress?: (loadedBytes: number, totalBytes: number) => void): Promise<void>;
  advanceAll(mode?: 'explicit' | 'observe'): Promise<void>;
  retryItem(id: string): Promise<void>;
  cancelItem(id: string): Promise<void>;
  removeItem(id: string): Promise<boolean>;
  allVerified(): boolean;
  startWatch(): void;
  stopWatch(): void;
}

let watchTimer: ReturnType<typeof setTimeout> | null = null;
let watchSubscription: { remove: () => void } | null = null;
let watchAttempt = 0;
const activeUploadControllers = new Map<string, AbortController>();
const cancelGates = new Set<string>();

function clearWatchTimer(): void {
  if (watchTimer) {
    clearTimeout(watchTimer);
    watchTimer = null;
  }
}

export const useUploadsStore = create<UploadsState>()((set, get) => ({
  partitionId: '',
  hydrated: false,
  items: [],
  busyItemIds: [],
  cancelBusyItemIds: [],
  watching: false,

  setPartition(partitionId) {
    const context = requestedPartition(partitionId);
    set({ partitionId: context.partition, items: [], hydrated: false });
    void get().hydrate(context.partition);
  },

  async hydrate(partitionId) {
    const context = requestedPartition(partitionId);
    const target = context.partition;
    set({ partitionId: target, hydrated: false });
    const items = await loadItems(target);
    assertReporterContext(context);
    if (get().partitionId === target) set({ items, hydrated: true });
  },

  async enqueuePhoto(input) {
    const context = requestedPartition(input.partitionId);
    if (input.vault !== undefined && input.storagePolicy !== undefined) throw { code: 'upload_validation_failed' };
    const now = new Date().toISOString();
    // Toạ độ rác (0,0) hoặc không hợp lệ → bỏ hẳn, ép nguồn UNKNOWN (KHÔNG bịa GPS).
    const usable = hasUsableCoordinate(input.latitude, input.longitude);
    const accuracy =
      usable && typeof input.accuracyMeters === 'number' && Number.isFinite(input.accuracyMeters)
        ? input.accuracyMeters
        : null;
    const item: UploadQueueItem = {
      id: input.id ?? uuidv4(),
      partitionId: context.partition,
      uriLocal: input.uriLocal,
      ...(input.vault===undefined?{}:{vault:{...input.vault}}),
      ...(input.storagePolicy===undefined?{}:{storagePolicy:input.storagePolicy}),
      fileName: input.fileName,
      mediaType: input.mediaType,
      sizeBytes: input.sizeBytes,
      checksumSha256: input.checksumSha256,
      mediaState: 'LOCAL_READY',
      uploadId: null,
      cancelState: null,
      fileId: null,
      sessionVersion: null,
      partSizeBytes: PART_SIZE_BYTES,
      partETags: {},
      serverStatus: null,
      verifiedVersion: null,
      attempt: 0,
      lastErrorCode: null,
      lastErrorMessage: null,
      locationSource: usable ? input.locationSource ?? 'UNKNOWN' : 'UNKNOWN',
      latitude: usable ? input.latitude ?? null : null,
      longitude: usable ? input.longitude ?? null : null,
      accuracyMeters: accuracy,
      capturedAt: input.capturedAt ?? now,
      createdAt: now,
      updatedAt: now,
    };
    assertReporterContext(context);
    await persistItem(item);
    assertReporterContext(context);
    set((state) => ({ items: [...state.items, item] }));
    return item.id;
  },

  async advanceItem(id, mode = 'explicit', beforeRequest, onProgress) {
    const start = get().items.find((item) => item.id === id);
    const auth = useAuthStore.getState();
    if (!isReporterSession(auth) || !start) return;
    const context = reporterContext();
    if (start.partitionId !== context.partition || get().partitionId !== context.partition) return;
    if (start.cancelState || cancelGates.has(id)) return;
    const storageRejected = start.lastErrorStage === 'upload_put' && start.lastErrorStatus === 403;
    if (start.mediaState === 'FAILED' && mode !== 'observe' && !storageRejected) {
      return;
    }
    if (mode === 'observe' && !start.fileId) return;
    if (get().busyItemIds.includes(id)) {
      return;
    }
    set((state) => ({ busyItemIds: [...state.busyItemIds, id] }));
    const controller = new AbortController();
    activeUploadControllers.set(id, controller);

    let stage: UploadFailureStage = 'local_read';
    // Transient UI observation only. Never persist native progress as a receipt.
    const reportBytes = (item: UploadQueueItem, inFlight = 0) => {
      try {
        assertReporterContext(context); beforeRequest?.();
        if (get().partitionId !== start.partitionId || controller.signal.aborted || cancelGates.has(id)) return;
        const confirmed = uploadedRatio(item) * item.sizeBytes;
        onProgress?.(Math.min(item.sizeBytes, confirmed + inFlight), item.sizeBytes);
      } catch { /* Ignore events from interrupted or stale screens/sessions. */ }
    };
    reportBytes(start);
    const update: ItemUpdater = async (patch) => {
      assertReporterContext(context);
      if (get().partitionId !== start.partitionId) throw { status: 401 };
      if (cancelGates.has(id) || get().items.find(item => item.id === id)?.cancelState) throw { code: 'upload_cancel_pending' };
      const latest = get().items.find((item) => item.id === id) ?? start;
      const next: UploadQueueItem = { ...latest, ...patch, updatedAt: new Date().toISOString() };
      const previousStage = stage;
      stage = 'local_persist';
      await persistItem(next);
      stage = previousStage;
      assertReporterContext(context);
      if (get().partitionId !== start.partitionId) throw { status: 401 };
      if (cancelGates.has(id)) throw { code: 'upload_cancel_pending' };
      set((state) => ({ items: state.items.map((item) => (item.id === id ? next : item)) }));
      reportBytes(next);
      return next;
    };

    const transport = Object.fromEntries(Object.entries(uploadTransport).map(([name, method]) => [name, async (...args: unknown[]) => {
      assertReporterContext(context);
      beforeRequest?.();
      if (get().partitionId !== start.partitionId) throw { status: 401, code: 'auth_unauthorized' };
      if (cancelGates.has(id) || controller.signal.aborted) throw { code: 'upload_cancel_pending' };
      stage = ({ createSession: 'upload_create', getSession: 'upload_session', requestPartUrls: 'upload_part_urls',
        putPart: 'upload_put', completeUpload: 'upload_complete', getFileMetadata: 'upload_verify' } as Record<string, UploadFailureStage>)[name];
      if (name === 'putPart') {
        const item = get().items.find(item => item.id === id) ?? start;
        const partBytes = (args[1] as Uint8Array).byteLength;
        args[3] = controller.signal;
        args[4] = (loaded: number) => {
          if (Number.isFinite(loaded)) reportBytes(item, Math.max(0, Math.min(loaded, partBytes * 0.99)));
        };
      }
      const result = await (method as (...values: unknown[]) => unknown)(...args);
      assertReporterContext(context);
      return result;
    }])) as unknown as UploadTransport;
    try {
      // Foreground observation and FAILED reconciliation are GET-only. In particular,
      // a timeout must not cause the watcher to replay a mutation without user intent.
      let source = start;
      if (mode === 'explicit' && start.mediaState === 'FAILED' && storageRejected) {
        const session = await transport.getSession(start.uploadId!);
        if (session.id !== start.uploadId || session.fileId !== start.fileId || session.status?.toUpperCase() !== 'UPLOADING' ||
            (session.expiresAt && Date.parse(session.expiresAt) <= Date.now())) throw { code: 'source_not_ready' };
        source = await update({ mediaState: Object.keys(start.partETags).some(key => /^\d+$/.test(key)) ? 'UPLOADING' : 'SESSION_CREATED' });
      }
      let current = mode === 'observe' || source.mediaState === 'VERIFIED'
        ? await pollVerification(source, update, transport) : await runPipeline(source, update, transport);
      if (mode === 'explicit' && (current.mediaState === 'COMPLETE_REQUESTED' || current.mediaState === 'VERIFYING')) {
        await pollVerification(current, update, transport);
      }
    } catch (error) {
      const latest = get().items.find(item => item.id === id) ?? start;
      const status = (error as { response?: { status?: number }; status?: number }).response?.status ?? (error as { status?: number }).status;
      await update({
        mediaState: (stage as UploadFailureStage) !== 'upload_put' && status && [400, 403, 409, 412, 422, 428].includes(status) ? 'FAILED' : latest.mediaState,
        attempt: start.attempt + 1,
        lastErrorCode: uploadErrorCode(error) ?? 'upload_validation_failed',
        lastErrorStage: stage,
        lastErrorStatus: status,
        lastErrorMessage: uploadFailureMessage(uploadErrorCode(error), status, stage),
      }).catch(() => undefined);
    } finally {
      if (activeUploadControllers.get(id) === controller) activeUploadControllers.delete(id);
      set((state) => ({ busyItemIds: state.busyItemIds.filter((itemId) => itemId !== id) }));
    }
  },

  async advanceAll(mode = 'explicit') {
    const ids = get()
      .items.filter((item) => !isTerminalMediaState(item.mediaState) && !item.cancelState)
      .map((item) => item.id);
    for (const id of ids) {
      await get().advanceItem(id, mode);
    }
  },

  async retryItem(id) {
    const current = get().items.find((item) => item.id === id);
    if (!current) {
      return;
    }
    // Never reset FAILED to LOCAL_READY or clear its identity/version/ETags. A
    // server-verified matching file can recover; other rejections need new evidence.
    await get().advanceItem(id, current.mediaState === 'FAILED' && !(current.lastErrorStage === 'upload_put' && current.lastErrorStatus === 403) ? 'observe' : 'explicit');
  },

  async cancelItem(id) {
    const context = reporterContext();
    const item = get().items.find(entry => entry.id === id && entry.partitionId === context.partition);
    if (!item?.uploadId || get().partitionId !== context.partition || item.cancelState === 'CONFIRMED' ||
        get().cancelBusyItemIds.includes(id)) return;
    if (!item.cancelState && !['SESSION_CREATED', 'UPLOADING'].includes(item.mediaState)) return;
    cancelGates.add(id);
    activeUploadControllers.get(id)?.abort();
    set(state => ({ cancelBusyItemIds: [...state.cancelBusyItemIds, id] }));
    const save = async (patch: Partial<UploadQueueItem>) => {
      assertReporterContext(context);
      const latest = get().items.find(entry => entry.id === id);
      if (!latest || latest.partitionId !== context.partition) throw { code: 'auth_unauthorized' };
      const next = { ...latest, ...patch, updatedAt: new Date().toISOString() };
      await persistItem(next);
      assertReporterContext(context);
      set(state => ({ items: state.items.map(entry => entry.id === id ? next : entry) }));
    };
    const readback = async () => {
      const observed = await uploadTransport.getSession(item.uploadId!);
      assertReporterContext(context);
      if (observed.id !== item.uploadId) throw { code: 'upload_cancel_readback_invalid' };
      if (observed.status?.toUpperCase() === 'FAILED' && observed.failureCode === 'upload_cancelled') {
        await save({ cancelState: 'CONFIRMED', mediaState: 'FAILED', serverStatus: observed.status,
          lastErrorCode: 'upload_cancelled', lastErrorMessage: null });
        return;
      }
      let verified: Partial<UploadQueueItem> = {};
      if (observed.status?.toUpperCase() === 'VERIFIED' && item.fileId && observed.fileId === item.fileId) {
        const metadata = await uploadTransport.getFileMetadata(item.fileId);
        assertReporterContext(context);
        if (metadata.id === item.fileId && metadata.status?.toUpperCase() === 'VERIFIED' && metadata.version &&
            metadata.checksumSha256 === item.checksumSha256 && metadata.sizeBytes === item.sizeBytes) {
          verified = { mediaState: 'VERIFIED', verifiedVersion: metadata.version };
        }
      }
      await save({ ...verified, cancelState: 'BLOCKED', serverStatus: observed.status,
        lastErrorCode: 'upload_not_cancellable',
        lastErrorMessage: observed.status?.toUpperCase() === 'VERIFYING' || observed.status?.toUpperCase() === 'VERIFIED'
          ? 'Máy chủ đã nhận phiên; đang đối soát trạng thái ảnh.' :
            'Phiên đã chuyển trạng thái; không thể hủy. Ảnh trên thiết bị vẫn được giữ.' });
    };
    try {
      if (item.cancelState === 'BLOCKED') {
        try { await readback(); }
        catch { await save({ cancelState: 'BLOCKED', lastErrorCode: 'upload_cancel_readback_unavailable',
          lastErrorMessage: 'Chưa đọc được trạng thái phiên; thử kiểm tra lại sau.' }).catch(() => undefined); }
        return;
      }
      await save({ cancelState: 'REQUESTED', lastErrorCode: null, lastErrorMessage: null });
      const result = await uploadTransport.cancelUpload(item.uploadId);
      assertReporterContext(context);
      if (result.id !== item.uploadId || result.status?.toUpperCase() !== 'FAILED' ||
          result.failureCode !== 'upload_cancelled') throw { code: 'upload_cancel_receipt_invalid' };
      await save({ cancelState: 'CONFIRMED', mediaState: 'FAILED', serverStatus: result.status,
        lastErrorCode: 'upload_cancelled', lastErrorMessage: null });
    } catch (error) {
      const status = (error as { response?: { status?: number }; status?: number }).response?.status ??
        (error as { status?: number }).status;
      if (status === 409) {
        try {
          await readback();
        } catch {
          await save({ cancelState: 'BLOCKED', lastErrorCode: 'upload_cancel_readback_unavailable',
            lastErrorMessage: 'Máy chủ chưa cho hủy phiên; chưa đọc được trạng thái mới. Thử đối soát lại sau.' }).catch(() => undefined);
        }
      } else {
        const message = status === 401 ? 'Cần đăng nhập lại để đối soát phiên tải ảnh.' :
          status === 403 || status === 404 ? 'Không có quyền hoặc không tìm thấy phiên tải ảnh; ảnh vẫn được giữ.' :
          'Chưa xác nhận kết quả hủy. Giữ nguyên phiên và thử lại cùng mã phiên.';
        await save({ cancelState: status === 401 || status === 403 || status === 404 ? 'BLOCKED' : 'UNKNOWN',
          lastErrorCode: uploadErrorCode(error) ?? 'upload_cancel_unknown', lastErrorMessage: message }).catch(() => undefined);
      }
    } finally {
      set(state => ({ cancelBusyItemIds: state.cancelBusyItemIds.filter(itemId => itemId !== id) }));
    }
  },

  async removeItem(id) {
    const context = reporterContext();
    assertReporterContext(context);
    // Fail closed at the storage boundary even for direct/stale UI callers, unknown
    // states, missing memory rows, actor switches and concurrent upload callbacks.
    // Do not delete bytes, receipts, or references. No hidden cleanup on restart.
    void id;
    return false;
  },

  allVerified() {
    const { items } = get();
    return items.length > 0 && items.every((item) => item.mediaState === 'VERIFIED');
  },

  startWatch() {
    if (get().watching) {
      return;
    }
    set({ watching: true });
    watchAttempt = 0;
    watchSubscription = AppState.addEventListener('change', (status: AppStateStatus) => {
      if (status === 'active') {
        watchAttempt = 0;
        void watchTick();
      } else {
        clearWatchTimer();
      }
    });
    void watchTick();
  },

  stopWatch() {
    clearWatchTimer();
    if (watchSubscription) {
      watchSubscription.remove();
      watchSubscription = null;
    }
    set({ watching: false });
  },
}));

useAuthStore.subscribe?.((state, previous) => {
  if (state.user?.id !== previous.user?.id || passwordSessionIdentity(state.token) !== passwordSessionIdentity(previous.token) ||
      isReporterSession(state) !== isReporterSession(previous)) {
    reporterContextEpoch++;
    recoveryAccess = null;
    useUploadsStore.getState().stopWatch();
    for (const controller of activeUploadControllers.values()) controller.abort();
    activeUploadControllers.clear();
    cancelGates.clear();
    useUploadsStore.setState({ items: [], hydrated: false, partitionId: '', busyItemIds: [], cancelBusyItemIds: [] });
  }
});

/** Một nhịp poll: chỉ chạy khi app đang foreground, dừng hẳn khi mọi ảnh đã terminal. */
async function watchTick(): Promise<void> {
  const store = useUploadsStore.getState();
  if (!store.watching) {
    return;
  }
  await store.advanceAll('observe');

  const latest = useUploadsStore.getState();
  const hasPending = latest.items.some((item) => !isTerminalMediaState(item.mediaState) && !item.cancelState);
  if (!hasPending) {
    latest.stopWatch();
    return;
  }
  if (AppState.currentState !== 'active') {
    clearWatchTimer();
    return;
  }
  const delayMs = computePollBackoffMs(watchAttempt);
  watchAttempt += 1;
  clearWatchTimer();
  watchTimer = setTimeout(() => {
    void watchTick();
  }, delayMs);
}
