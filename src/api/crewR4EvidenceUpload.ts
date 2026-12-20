import { apiClient } from './client';
import * as crew from './crewApi';
import { sha256BytesStrict } from './crewTaskR4BundleStore';
import { openDatabase, initDatabase } from '../offline/database';
import { sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { uuidv4 } from '../utils/uuid';
import { expiredPartUrlReceipt, type RetiredPartUrlIssuance } from './uploadPartUrlRenewal';

export type CrewR4UploadMeasure = (stage: 'vaultReadAndHash' | 'sourceSync' | 'admission' |
  'snapshot' | 'hash' | 'sessionSetup' | 'partUrl' | 'partCopy' | 'firstPut' | 'put', ms: number, bytes?: number) => void;

export interface CrewR4EvidenceUpload {
  identity: QueueIdentity;
  projectId: string;
  uploadTargetId: string;
  purpose: string;
  admissionId: string;
  captureOriginId: string;
  mediaType: string;
  checksumSha256: string;
  bytes: Uint8Array | null;
  lostBefore?: { sizeBytes: number; cancel: boolean };
  assertCurrent: () => void;
  measure?: CrewR4UploadMeasure;
  onAcknowledged?: (bytes: number) => void;
  onPartStarted?: () => void;
  onInFlight?: (bytes: number) => void;
}

type UploadBinding = Pick<crew.CrewUploadSessionDto, 'id' | 'fileId' | 'partSizeBytes'>;
type RestartIntent = { request: string; key: string; expiresAt: string };
type TransferAttempt = {
  session?: UploadBinding;
  parts: crew.CrewCompletedPartDto[];
  issuance?: { key: string; expiresAt?: string };
  retiredIssuances?: RetiredPartUrlIssuance[];
  completion?: { key: string; version: string; rejectedByPrecondition?: true };
};
type Transfer = TransferAttempt & {
  request: string;
  key: string;
  restartIntent?: RestartIntent;
  retiredTransfers?: (TransferAttempt & { restartIntent: RestartIntent })[];
  cancelIntent?: Pick<crew.CrewUploadSessionDto, 'id' | 'fileId'> & { acknowledged?: true };
};

const active = new Set<string>();
const kind = 'crew-r4-admitted-upload';
const MAX_CAPTURE_BYTES = 20 * 1024 * 1024;

/** An M30 receipt binds an upload session before M29 verification or scoped BEFORE cancellation. */
export async function transferCrewR4Evidence(input: CrewR4EvidenceUpload) {
  const { identity, admissionId, captureOriginId, projectId, uploadTargetId, mediaType, purpose,
    bytes: originalBytes, checksumSha256: expectedChecksum } = input;
  const check = () => {
    input.assertCurrent();
    if (identity.role !== 'REPAIR_CREW' || !sameQueueIdentity(identity)) throw Error('crew_r4_session_changed');
  };
  check();
  const missing = input.lostBefore && { ...input.lostBefore };
  const sizeBytes = originalBytes?.length ?? missing?.sizeBytes ?? 0;
  if (![admissionId, captureOriginId, projectId, uploadTargetId].every(crew.isCrewResourceId) ||
      !['BEFORE', 'AFTER', 'CURRENT_CONDITION'].includes(purpose) ||
      !['image/jpeg', 'image/png'].includes(mediaType) ||
      !/^[a-f0-9]{64}$/.test(expectedChecksum) ||
      (missing ? originalBytes !== null || purpose !== 'BEFORE' || typeof missing.cancel !== 'boolean' ||
        !Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_CAPTURE_BYTES : !originalBytes?.length)) {
    throw Error('crew_r4_capture_invalid');
  }
  const id = kind + ':' + JSON.stringify([identity.partition, projectId, captureOriginId]);
  if (active.has(id)) throw Error('crew_r4_upload_busy');
  active.add(id);
  let bytes: Uint8Array | null = null;
  const transferStarted = Date.now();
  try {
    // Snapshot the exact byte range, including when the caller supplies a view into a larger buffer.
    bytes = originalBytes ? new Uint8Array(originalBytes) : null;
    if (bytes) input.measure?.('snapshot', Date.now() - transferStarted, bytes.length);
    const hashStarted = Date.now();
    const checksumSha256 = bytes ? await sha256BytesStrict(bytes) : expectedChecksum;
    if (bytes) input.measure?.('hash', Date.now() - hashStarted, bytes.length);
    check();
    if (expectedChecksum !== checksumSha256) throw Error('crew_r4_checksum_mismatch');
    const sessionStarted = Date.now();
    const upload = { projectId, targetId: uploadTargetId, purpose, mediaType, sizeBytes,
      checksumSha256, fileName: captureOriginId + (mediaType === 'image/png' ? '.png' : '.jpg') };
    const request = JSON.stringify({ admissionId, captureOriginId, upload });
    const db = openDatabase();
    await initDatabase(db);
    check();
    if (!missing || missing.cancel) {
      const now = new Date().toISOString();
      const first: Transfer = { request, key: uuidv4(), parts: [] };
      await db.runAsync('INSERT OR IGNORE INTO local_draft(id,kind,payload,created_at,updated_at) VALUES(?,?,?,?,?)',
        id, kind, JSON.stringify(first), now, now);
      check();
    }
    const row = await db.getFirstAsync<{payload: string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?', id, kind);
    check();
    if (!row) throw Error(missing ? 'crew_r4_locked_before_unreadable' : 'crew_r4_upload_record_missing');
    let previous = row.payload;
    const record: Transfer = JSON.parse(previous);
    if (record.request !== request || !record.key || !Array.isArray(record.parts)) throw Error('crew_r4_capture_changed');
    const save = async () => {
      check();
      const next = JSON.stringify(record);
      const result = await db.runAsync('UPDATE local_draft SET payload=?, updated_at=? WHERE id=? AND kind=? AND payload=?',
        next, new Date().toISOString(), id, kind, previous);
      check();
      if (result.changes !== 1) throw Error('crew_r4_upload_changed');
      previous = next;
    };

    if (!record.session) {
      if (missing && !missing.cancel) throw Error('crew_r4_locked_before_unreadable');
      const { data } = await apiClient.post<crew.CrewUploadSessionDto>('/offline/uploads',
        JSON.parse(record.request), { headers: { 'Idempotency-Key': record.key } });
      check();
      if (!crew.isCrewResourceId(data.id) || !crew.isCrewResourceId(data.fileId) ||
          !Number.isSafeInteger(data.partSizeBytes) || data.partSizeBytes <= 0) throw Error('crew_r4_upload_invalid');
      record.session = { id: data.id, fileId: data.fileId, partSizeBytes: data.partSizeBytes };
      await save();
    }
    let session = record.session;
    if (record.cancelIntent && (record.cancelIntent.id !== session.id ||
        record.cancelIntent.fileId !== session.fileId || purpose !== 'BEFORE')) {
      throw Error('crew_r4_upload_mismatch');
    }
    const read = async (binding: UploadBinding = session) => {
      check();
      const status = await crew.getCrewUploadSession(binding.id);
      check();
      if (status.id !== binding.id || status.fileId !== binding.fileId || !status.version?.trim() ||
          status.partSizeBytes !== binding.partSizeBytes) throw Error('crew_r4_upload_mismatch');
      return status;
    };
    let current = await read();
    input.measure?.('sessionSetup', Date.now() - sessionStarted);
    const writable = () => current.status === 'PENDING' || current.status === 'UPLOADING';
    // M28 does not expose failureCode. A durable prior cancel can be replayed against FAILED
    // to recover its 200 receipt. BE only returns that receipt for an already cancelled session.
    const recoverCancelReceipt = current.status === 'FAILED' && !!record.cancelIntent;
    if (missing?.cancel && !record.cancelIntent?.acknowledged && (writable() || recoverCancelReceipt)) {
      if (!record.cancelIntent) {
        record.cancelIntent = { id: session.id, fileId: session.fileId };
        await save();
      }
      check();
      const outcome = await crew.cancelCrewUpload(session.id).then(receipt => ({ receipt }), error => ({ error }));
      check();
      if ('error' in outcome) {
        const { error } = outcome;
        const status = (error as { response?: { status?: number } })?.response?.status;
        if (status !== undefined && status !== 408 && status !== 409 && status < 500) throw error;
      } else {
        const { receipt } = outcome;
        if (receipt?.id !== session.id || receipt.status !== 'FAILED' || receipt.failureCode !== 'upload_cancelled') {
          throw Error('crew_r4_upload_mismatch');
        }
        record.cancelIntent.acknowledged = true;
        await save();
      }
      current = await read();
      if (writable()) {
        throw ('error' in outcome ? outcome.error : undefined) ?? Error('crew_r4_upload_completion_pending');
      }
    }
    const lostBefore = !!missing && record.cancelIntent?.acknowledged === true && current.status === 'FAILED';
    if (missing && !lostBefore && current.status !== 'VERIFYING' && current.status !== 'VERIFIED') {
      throw Error('crew_r4_locked_before_unreadable');
    }
    if (lostBefore) {
      return { session, status: current.status, checksumSha256, mediaType, sizeBytes, lostBefore, version: current.version };
    }
    const deadline = Date.parse(current.expiresAt);
    if (bytes && !record.cancelIntent && current.status === 'FAILED' && Number.isFinite(deadline) &&
        (record.restartIntent || deadline > Date.now())) {
      // M30 checks the terminal reason and original deadline for the already-bound admission.
      const restartRequest = JSON.stringify({ ...JSON.parse(record.request), restartUploadId: session.id });
      let restart = record.restartIntent;
      if (restart) {
        if (!restart.key || restart.request !== restartRequest || Date.parse(restart.expiresAt) !== deadline) {
          throw Error('crew_r4_upload_mismatch');
        }
      } else {
        restart = { request: restartRequest, key: uuidv4(), expiresAt: current.expiresAt };
        record.restartIntent = restart;
        await save();
      }
      check();
      const { data: replacement } = await apiClient.post<crew.CrewUploadSessionDto>('/offline/uploads',
        JSON.parse(restart.request), { headers: { 'Idempotency-Key': restart.key } });
      check();
      if (!crew.isCrewResourceId(replacement.id) || replacement.id === session.id || replacement.fileId !== session.fileId ||
          replacement.partSizeBytes !== session.partSizeBytes || Date.parse(replacement.expiresAt) !== deadline) {
        throw Error('crew_r4_upload_mismatch');
      }
      const next = { id: replacement.id, fileId: replacement.fileId, partSizeBytes: replacement.partSizeBytes };
      current = await read(next);
      if (Date.parse(current.expiresAt) !== deadline) throw Error('crew_r4_upload_mismatch');
      record.retiredTransfers ??= [];
      record.retiredTransfers.push({ session, parts: record.parts, issuance: record.issuance,
        retiredIssuances: record.retiredIssuances, completion: record.completion, restartIntent: restart });
      session = next;
      record.session = next;
      record.parts = [];
      delete record.issuance;
      delete record.retiredIssuances;
      delete record.completion;
      delete record.restartIntent;
      await save();
    }
    if (writable()) {
      if (!bytes || record.cancelIntent) throw Error('crew_r4_upload_completion_pending');
      const payload = bytes;
      const count = Math.ceil(sizeBytes / session.partSizeBytes);
      if (count > 10000 || record.parts.length > count ||
          record.parts.some((part,i) => part.partNumber !== i + 1 || !part.etag)) throw Error('crew_r4_parts_invalid');
      const reportAcknowledged = () => input.onAcknowledged?.(Math.min(payload.length, record.parts.length * session.partSizeBytes));
      const issuePart = async (n: number) => {
        if (!record.issuance || (record.issuance.expiresAt && Date.parse(record.issuance.expiresAt) <= Date.now())) {
          record.issuance = { key: uuidv4() };
          await save();
        }
        const issuance = { ...record.issuance, partNumbers: [n] };
        check();
        try {
          return await crew.requestCrewUploadPartUrls(session.id, issuance.partNumbers, issuance.key);
        } catch (error) {
          check();
          const proof = expiredPartUrlReceipt(error, session.id, issuance);
          if (!proof || record.completion) throw error;
          const latest = await read();
          const deadline = Date.parse(latest.expiresAt);
          if (latest.status !== 'UPLOADING' || !Number.isFinite(deadline) || deadline <= Date.parse(proof.serverTime)) throw error;
          record.retiredIssuances ??= [];
          record.retiredIssuances.push({ ...issuance, proof });
          record.issuance = { key: uuidv4() };
          await save();
          check();
          return crew.requestCrewUploadPartUrls(session.id, issuance.partNumbers, record.issuance.key);
        }
      };
      reportAcknowledged();
      let firstPut = true;
      for (let n = record.parts.length + 1; n <= count; n++) {
        const urlStarted = Date.now();
        const { parts } = await issuePart(n);
        check();
        const part = parts[0];
        if (parts.length !== 1 || part.partNumber !== n || !Number.isFinite(Date.parse(part.expiresAt)))
          throw Error('crew_r4_part_invalid');
        if (!record.issuance) throw Error('crew_r4_part_invalid');
        record.issuance.expiresAt = part.expiresAt;
        await save(); // Never persist the presigned URL.
        if (Date.parse(part.expiresAt) <= Date.now()) throw Error('crew_r4_part_expired');
        input.measure?.('partUrl', Date.now() - urlStarted);
        const copyStarted = Date.now();
        // The storage adapter sends the backing ArrayBuffer. Multipart slices must own their exact range.
        const chunk = count === 1 ? payload : payload.slice((n - 1) * session.partSizeBytes, n * session.partSizeBytes);
        if (chunk !== payload) input.measure?.('partCopy', Date.now() - copyStarted, chunk.length);
        const started = Date.now();
        if (firstPut) input.measure?.('firstPut', started - transferStarted);
        firstPut = false;
        let loaded = 0;
        let sending = true;
        const reportInFlight = input.onInFlight;
        const report = (value: number) => {
          try { check(); } catch { return; }
          reportInFlight?.(value);
        };
        let etag: string;
        try {
          input.onPartStarted?.();
          ({ etag } = await crew.putCrewUploadPartBytes(part.url, chunk, mediaType, undefined, reportInFlight ? value => {
            const next = Math.min(chunk.length, value);
            if (!sending || !Number.isFinite(next) || next <= loaded) return;
            loaded = next;
            report(loaded);
          } : undefined));
          input.measure?.('put', Date.now() - started, chunk.length);
        } finally {
          sending = false;
          if (chunk !== payload) chunk.fill(0);
          if (loaded) report(0);
        }
        check();
        if (!etag?.trim()) throw Error('crew_r4_part_etag_missing');
        record.parts.push({ partNumber: n, etag });
        delete record.issuance;
        await save();
        reportAcknowledged();
      }
      current = await read();
      let replacedRejectedIntent = false;
      while (writable()) {
        let intent = record.completion;
        if (intent?.rejectedByPrecondition) {
          if (replacedRejectedIntent || intent.version === current.version) {
            throw Error('crew_r4_upload_completion_conflict');
          }
          replacedRejectedIntent = true;
          intent = undefined;
        }
        if (!intent) {
          intent = { key: uuidv4(), version: current.version };
          record.completion = intent;
          await save();
        }
        try {
          await crew.completeCrewUpload(session.id, record.parts, checksumSha256, intent.version, intent.key);
        } catch (error) {
          check();
          // An unknown outcome keeps the original command. Only a rejected precondition releases it.
          if ((error as { response?: { status?: number } } | null)?.response?.status !== 412) throw error;
          record.completion = { ...intent, rejectedByPrecondition: true };
          await save();
          current = await read();
          continue;
        }
        current = await read();
        break;
      }
    } else if (current.status === 'VERIFYING' || current.status === 'VERIFIED') {
      input.onAcknowledged?.(sizeBytes);
    }
    return { session, status: current.status, checksumSha256, mediaType, sizeBytes, lostBefore, version: current.version };
  } finally {
    bytes?.fill(0);
    active.delete(id);
  }
}

type Ticket = Awaited<ReturnType<typeof transferCrewR4Evidence>>;
const verificationBackoffMs = [1000, 2000, 4000, 6000, 8000];

/** Only small tickets survive Complete. One backoff clock serves all pending photos. */
export async function verifyCrewR4Transfers(tickets: Ticket[], check: () => void) {
  for (const delay of verificationBackoffMs) {
    check();
    if (tickets.some(ticket => ticket.status === 'FAILED' && !ticket.lostBefore)) throw Error('crew_r4_upload_failed');
    if (!tickets.some(ticket => ticket.status === 'VERIFYING')) break;
    await new Promise(resolve => setTimeout(resolve, delay));
    for (const ticket of tickets) {
      if (ticket.status !== 'VERIFYING') continue;
      check();
      const current = await crew.getCrewUploadSession(ticket.session.id);
      check();
      if (current.id !== ticket.session.id || current.fileId !== ticket.session.fileId || !current.version?.trim() ||
          current.partSizeBytes !== ticket.session.partSizeBytes) throw Error('crew_r4_upload_mismatch');
      ticket.status = current.status;
      ticket.version = current.version;
    }
  }
  if (tickets.some(ticket => ticket.status === 'FAILED' && !ticket.lostBefore)) throw Error('crew_r4_upload_failed');
  if (tickets.some(ticket => ticket.status === 'VERIFYING')) throw Error('crew_r4_verification_pending');
  if (tickets.some(ticket => ticket.status !== 'VERIFIED' && !ticket.lostBefore)) throw Error('crew_r4_upload_completion_pending');
  const verified = [];
  for (const { session, checksumSha256, sizeBytes, mediaType, lostBefore, version } of tickets) {
    check();
    if (lostBefore) {
      // M29 and M28 both expose the current UploadSession row version for this file.
      verified.push({ fileId: session.fileId, fileVersion: version, lostBefore: true as const });
      continue;
    }
    const file = await crew.getCrewFileMetadata(session.fileId);
    check();
    if (file.id !== session.fileId || file.status !== 'VERIFIED' || file.checksumSha256 !== checksumSha256 ||
        file.mediaType !== mediaType || file.sizeBytes !== sizeBytes || !file.version?.trim())
      throw Error('crew_r4_file_not_verified');
    verified.push({ fileId: file.id, fileVersion: file.version });
  }
  return verified;
}

export async function uploadCrewR4Evidence(input: CrewR4EvidenceUpload) {
  const ticket = await transferCrewR4Evidence(input);
  return (await verifyCrewR4Transfers([ticket], () => {
    input.assertCurrent();
    if (!sameQueueIdentity(input.identity)) throw Error('crew_r4_session_changed');
  }))[0];
}

const crewTransferWaiters: (() => void)[] = [];
let reservedCrewTransfers = 0;

/** Reserve before opening the vault so queued photos do not hold decrypted bytes in memory. */
async function reserveCrewTransfer() {
  if (reservedCrewTransfers < 2) reservedCrewTransfers++;
  else await new Promise<void>(resolve => crewTransferWaiters.push(resolve));
  return () => {
    const next = crewTransferWaiters.shift();
    if (next) next();
    else reservedCrewTransfers--;
  };
}

/** Serial admission per batch, at most two transfers across actions, output in capture order. */
export async function runCrewR4Transfers<T, U, R>(
  photos: readonly T[], admit: (photo: T) => Promise<() => Promise<U>>,
  verify: (tickets: U[]) => Promise<R>, concurrency: 1 | 2 = 2,
): Promise<R> {
  const activeTransfers = new Set<Promise<void>>();
  const tickets: U[] = [];
  const failures: unknown[] = [];
  try {
    for (const [index, photo] of photos.entries()) {
      if (activeTransfers.size >= concurrency) await Promise.race(activeTransfers);
      if (failures.length) break;
      const release = await reserveCrewTransfer();
      if (failures.length) {
        release();
        break;
      }
      let transfer: () => Promise<U>;
      try {
        transfer = await admit(photo);
      } catch (error) {
        release();
        throw error;
      }
      const pending = Promise.resolve().then(transfer).then(ticket => { tickets[index] = ticket; })
        .catch(error => { failures.push(error); })
        .finally(() => { activeTransfers.delete(pending); release(); });
      activeTransfers.add(pending);
    }
  } finally {
    await Promise.all(activeTransfers);
  }
  if (failures.length) throw failures[0];
  return verify(tickets);
}
