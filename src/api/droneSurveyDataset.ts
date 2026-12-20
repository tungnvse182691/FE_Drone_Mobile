import { Platform } from 'react-native';
import { initDatabase, openDatabase } from '../offline/database';
import { uuidv4 } from '../utils/uuid';
import { apiClient } from './client';
import {
  completeOperatorUploadReal, extractEtagFromResponse, getOperatorFileMetadataReal,
  getOperatorSurveyTaskDetailReal, getOperatorUploadPartUrlsReal, getOperatorUploadSessionReal,
  type CompletedUploadPartDto, type UploadSessionResponseDto,
} from './droneApi';
import { readSurveyWorkPackage, type BandScope, type SurveyResource } from './droneSurveyResources';
import { Sha256 } from './droneSha256';
import { putDroneStorageBytes } from './droneStorageTransfer';
import { expiredPartUrlReceipt, type RetiredPartUrlIssuance } from './uploadPartUrlRenewal';

export type SurveyDatasetAuthority = SurveyResource & { scopeKey: string };
export type SurveyFilePurpose = 'SURVEY_VIDEO' | 'TELEMETRY';
type Purpose = SurveyFilePurpose;
type UploadInput = { onProgress?: (sent: number, total: number, verifying: boolean) => void; purpose: Purpose; fileName: string; sizeBytes: number;
  readRange: (start: number, end: number) => Promise<Uint8Array> };
type UploadBody = { purpose: Purpose; projectId: string; targetId: string; fileName: string;
  mediaType: string; sizeBytes: number; checksumSha256: string };
type UploadReceipt = { uploadId: string; fileId: string; partSizeBytes: number };
type UploadCommand = { body: UploadBody; key: string; receipt?: UploadReceipt; parts: CompletedUploadPartDto[];
  pendingPart?: { partNumber: number; key: string }; retired?: RetiredPartUrlIssuance[];
  cancel?: 'UNKNOWN_OUTCOME' | 'CONFIRMED';
  complete?: { key: string; etag: string } };
export type SurveyUploadReference = { purpose: Purpose; checksumSha256: string };
type UploadReference = SurveyUploadReference;
type DatasetPair = { videoFileId: string; telemetryFileId: string | null; timeOffsetMilliseconds: number };
type DatasetInput = { files: UploadReference[]; recordedAt: string; deviceId: string; etag: string; pairs?: DatasetPair[] };
type DatasetBody = { videoFileIds: string[]; telemetryFileIds: string[]; recordedAt: string;
  deviceId: string; scope: BandScope[]; pairs?: DatasetPair[] };
type DatasetReceipt = { id: string; surveyTaskId: string; dataVersionId: string; version: string };
type DatasetCommand = { body: DatasetBody; etag: string; key: string; phase: 'UNKNOWN_OUTCOME' | 'RECEIPT' | 'REJECTED';
  receipt?: DatasetReceipt; warranty?: ReturnType<typeof warrantyDetails> };

function warrantyDetails(value: unknown) {
  const data = value as Record<string, unknown> | null;
  if (data?.code !== 'survey_outside_warranty' || data.field !== 'recordedAt') return;
  const validDay = (day: unknown): day is string => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
  const { warrantyStartDate, warrantyEndDate } = data;
  if (!validDay(warrantyStartDate) || !validDay(warrantyEndDate) || warrantyStartDate > warrantyEndDate) return;
  return { code: data.code, field: data.field, warrantyStartDate, warrantyEndDate };
}

const KIND = 'DRONE_SURVEY_DATASET_V1';
const active = new Set<string>();
const uploadLimits = {
  SURVEY_VIDEO: { suffix: /\.mp4$/i, mediaType: 'video/mp4', size: 8 * 1024 ** 3 },
  TELEMETRY: { suffix: /\.srt$/i, mediaType: 'application/x-subrip', size: 10 * 1024 ** 2 },
};
const guid = (value: unknown): value is string => typeof value === 'string' && value !== '00000000-0000-0000-0000-000000000000' &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const equalId = (actual: unknown, expected: string) => guid(actual) && actual.toLowerCase() === expected.toLowerCase();
const checksum = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const strongEtag = (value: unknown): value is string => typeof value === 'string' && /^"[A-Za-z0-9+/]{10}[AEIMQUYcgkosw048]="$/.test(value);
const writable = (status: string) => status === 'ACCEPTED' || status === 'IN_PROGRESS';
export const surveyDatasetAvailable = Platform.OS === 'android' || Platform.OS === 'ios';

function journalScope(scope: SurveyDatasetAuthority) {
  const guard = () => {
    if (scope.signal.aborted || !scope.isCurrent()) throw new Error('survey_dataset_session');
  };
  guard();
  const [environment, identity, resource] = JSON.parse(scope.scopeKey) as string[];
  const [actorId, session] = JSON.parse(identity) as string[];
  if (!surveyDatasetAvailable || !guid(scope.actorId) || !guid(scope.projectId) ||
      !guid(scope.taskId) || actorId !== scope.actorId || typeof session !== 'string' || !session ||
      !/^https?:\/\/[^@?#\s]+$/.test(environment) || environment !== apiClient.defaults.baseURL ||
      resource !== `survey-v2:${scope.projectId}:${scope.taskId}`) throw new Error('survey_dataset_scope');
  const partition = JSON.stringify([environment, scope.actorId.toLowerCase(), scope.projectId.toLowerCase(), scope.taskId.toLowerCase()]);
  return { guard, session, partition };
}

async function openSurveyJournal(scope: ReturnType<typeof journalScope>) {
  const db = openDatabase();
  await initDatabase(db);
  scope.guard();
  return function slot<T>(resource: string) {
    const id = `${KIND}:${scope.partition}:${resource}`;
    let original: string | undefined;
    return {
      async read() {
        scope.guard();
        const rows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM local_draft WHERE id = ? AND kind = ?', id, KIND);
        scope.guard();
        original = rows[0]?.payload;
        if (original === undefined) return null;
        const row = JSON.parse(original) as { session: string; command: T };
        if (row.session !== scope.session || !row.command) throw new Error('survey_dataset_session');
        return row.command;
      },
      async save(command: T) {
        scope.guard();
        const payload = JSON.stringify({ session: scope.session, command });
        const now = new Date().toISOString();
        const saved = original === undefined
          ? await db.runAsync('INSERT OR IGNORE INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
            id, KIND, payload, now, now)
          : await db.runAsync('UPDATE local_draft SET payload = ?, updated_at = ? WHERE id = ? AND kind = ? AND payload = ?',
            payload, now, id, KIND, original);
        scope.guard();
        if (saved.changes !== 1) throw new Error('survey_dataset_concurrent');
        original = payload;
      },
    };
  };
}

async function exclusive<T>(authority: SurveyDatasetAuthority, operation: (scope: ReturnType<typeof journalScope>) => Promise<T>) {
  const scope = journalScope(authority);
  if (active.has(scope.partition)) throw new Error('survey_dataset_busy');
  active.add(scope.partition);
  try {
    return await operation(scope);
  } finally {
    active.delete(scope.partition);
  }
}

function fileSlot(ref: UploadReference) {
  if (!(ref.purpose === 'SURVEY_VIDEO' || ref.purpose === 'TELEMETRY') || !checksum(ref.checksumSha256)) {
    throw new Error('survey_file_scope');
  }
  return `${ref.purpose}:${ref.checksumSha256}`;
}

function validateUpload(command: UploadCommand | null, scope: Pick<SurveyResource, 'taskId' | 'projectId'>, ref: UploadReference): asserts command is UploadCommand {
  const receipt = command?.receipt;
  const limit = uploadLimits[ref.purpose];
  const partCount = receipt && command ? Math.ceil(command.body.sizeBytes / receipt.partSizeBytes) : 0;
  if (!command || !guid(command.key) || !command.body || command.body.purpose !== ref.purpose ||
      command.body.checksumSha256 !== ref.checksumSha256 || command.body.mediaType !== limit.mediaType ||
      !Number.isSafeInteger(command.body.sizeBytes) || command.body.sizeBytes < 1 || command.body.sizeBytes > limit.size ||
      !equalId(command.body.projectId, scope.projectId) || !equalId(command.body.targetId, scope.taskId) ||
      !Array.isArray(command.parts) || command.parts.length > partCount ||
      command.parts.some((part, index) => part.partNumber !== index + 1 || typeof part.etag !== 'string' || !part.etag.trim()) ||
      (receipt && (!guid(receipt.uploadId) || !guid(receipt.fileId) || !Number.isSafeInteger(receipt.partSizeBytes) || receipt.partSizeBytes < 1)) ||
      (command.pendingPart && (!guid(command.pendingPart.key) || command.pendingPart.partNumber !== command.parts.length + 1)) ||
      (command.complete && (!guid(command.complete.key) || !strongEtag(command.complete.etag) || command.parts.length !== partCount))) {
    throw new Error('survey_file_scope');
  }
}

function matchUpload(expected: UploadReceipt, actual: UploadSessionResponseDto) {
  if (!equalId(actual?.id, expected.uploadId) || !equalId(actual.fileId, expected.fileId) ||
      actual.partSizeBytes !== expected.partSizeBytes) throw new Error('survey_upload_receipt');
}

async function checkFile(scope: SurveyResource, command: UploadCommand, session: UploadSessionResponseDto) {
  if (!command.receipt) throw new Error('survey_upload_receipt');
  matchUpload(command.receipt, session);
  if (session.status !== 'VERIFIED') {
    if (session.status === 'VERIFYING') return null;
    throw new Error('survey_upload_not_verified');
  }
  const file = await getOperatorFileMetadataReal(command.receipt.fileId, scope.signal);
  if (!scope.isCurrent() || scope.signal.aborted) throw new Error('survey_dataset_session');
  if (!equalId(file?.id, command.receipt.fileId) || file.status !== 'VERIFIED' ||
      file.checksumSha256 !== command.body.checksumSha256 || file.sizeBytes !== command.body.sizeBytes ||
      file.mediaType !== command.body.mediaType) throw new Error('survey_file_receipt');
  return file.id;
}

async function verifiedFile(scope: SurveyDatasetAuthority, command: UploadCommand, guard: () => void) {
  if (!command.receipt) throw new Error('survey_upload_receipt');
  const session = await getOperatorUploadSessionReal(command.receipt.uploadId, scope.signal);
  guard();
  const fileId = await checkFile(scope, command, session);
  guard();
  return fileId;
}

export async function readSurveyUploadedFile(scope: SurveyDatasetAuthority, ref: UploadReference) {
  const local = journalScope(scope);
  const journal = await openSurveyJournal(local);
  const command = await journal<UploadCommand>(fileSlot(ref)).read();
  validateUpload(command, scope, ref);
  if (!command.receipt) return null;
  return verifiedFile(scope, command, local.guard);
}

export async function readSurveyDatasetDraft(scope: SurveyDatasetAuthority) {
  const { guard, partition, session } = journalScope(scope);
  const prefix = `${KIND}:${partition}:`;
  const db = openDatabase();
  await initDatabase(db);
  guard();
  const rows = await db.getAllAsync<{ id: string; payload: string }>(
    'SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ?', KIND, prefix.length, prefix,
  );
  guard();
  const files = [];
  let correction: { key: string; recordedAt: string; deviceId: string; videos: string[]; start: string; end: string } | undefined;
  let pending: 'current' | 'other' | null = null;
  for (const row of rows) {
    const stored = JSON.parse(row.payload) as { session: string; command: UploadCommand | DatasetCommand };
    if (row.id === prefix + 'submission') {
      const { phase, warranty, body, key } = stored.command as DatasetCommand;
      const range = warrantyDetails(warranty);
      if (phase === 'REJECTED' && stored.session === session && range && guid(key) && guid(body?.deviceId) &&
          typeof body.recordedAt === 'string' && Number.isFinite(Date.parse(body.recordedAt)) &&
          Array.isArray(body.videoFileIds) && body.videoFileIds.length && body.videoFileIds.every(guid) &&
          Array.isArray(body.telemetryFileIds) && !body.telemetryFileIds.length && !body.pairs) {
        correction = { key, recordedAt: body.recordedAt, deviceId: body.deviceId, videos: body.videoFileIds,
          start: range.warrantyStartDate, end: range.warrantyEndDate };
      }
      if (phase === 'UNKNOWN_OUTCOME') pending = stored.session === session ? 'current' : 'other';
      continue;
    }
    if (stored.session !== session) continue;
    const command = stored.command as UploadCommand;
    if (command.cancel === 'CONFIRMED') continue;
    const ref = { purpose: command.body.purpose, checksumSha256: command.body.checksumSha256 };
    validateUpload(command, scope, ref);
    if (row.id !== prefix + fileSlot(ref)) throw new Error('survey_file_scope');
    files.push({ ref, name: command.body.fileName, canCheck: Boolean(command.receipt) });
  }
  return { files, pending, correction };
}

export async function cancelSurveyUpload(scope: SurveyDatasetAuthority, ref: SurveyUploadReference) {
  return exclusive(scope, async local => {
    const { guard } = local;
    const journal = await openSurveyJournal(local);
    const slot = journal<UploadCommand>(fileSlot(ref));
    const command = await slot.read();
    if (!command?.receipt) throw Error('survey_upload_cancel_missing');
    const session = await getOperatorUploadSessionReal(command.receipt.uploadId, scope.signal);
    guard(); matchUpload(command.receipt, session);
    if (!['PENDING', 'UPLOADING'].includes(session.status)) {
      if (session.status === 'FAILED' && session.failureCode === 'upload_cancelled') {
        command.cancel = 'CONFIRMED'; await slot.save(command); return;
      }
      throw Error('survey_upload_cancel_not_writable');
    }
    command.cancel = 'UNKNOWN_OUTCOME'; await slot.save(command); guard();
    try {
      const response = await apiClient.post('/uploads/' + encodeURIComponent(command.receipt.uploadId) + '/cancel', null, { signal: scope.signal });
      guard();
      if (response.status !== 200 || response.data?.failureCode !== 'upload_cancelled') throw Error('survey_upload_cancel_receipt');
      command.cancel = 'CONFIRMED'; await slot.save(command);
    } catch (error) {
      guard();
      const latest = await getOperatorUploadSessionReal(command.receipt.uploadId, scope.signal);
      guard();
      if (latest.status === 'FAILED' && latest.failureCode === 'upload_cancelled') {
        command.cancel = 'CONFIRMED'; await slot.save(command); return;
      }
      throw error;
    }
  });
}

export async function uploadSurveyFile(scope: SurveyDatasetAuthority, input: UploadInput) {
  return exclusive(scope, async local => {
    const { guard } = local;
    const { fileName, purpose, sizeBytes } = input;
    const limit = uploadLimits[purpose];
    if (!limit || !limit.suffix.test(fileName) || fileName.length > 255 || /[\/\\\u0000-\u001f]/.test(fileName) ||
        !Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > limit.size) throw new Error('survey_file_input');
    async function readRange(start: number, end: number) {
      guard();
      const bytes = await input.readRange(start, end);
      guard();
      if (bytes.byteLength !== end - start) throw new Error('survey_file_changed');
      return bytes;
    }
    const hash = new Sha256();
    const chunkSize = 1024 ** 2;
    for (let start = 0; start < sizeBytes; start += chunkSize) {
      hash.update(await readRange(start, Math.min(start + chunkSize, sizeBytes)));
      guard();
    }
    const checksumSha256 = hash.digest();
    const ref = { purpose, checksumSha256 };
    const body = { purpose, projectId: scope.projectId, targetId: scope.taskId, fileName,
      mediaType: limit.mediaType, sizeBytes, checksumSha256 };
    const journal = await openSurveyJournal(local);
    const slot = journal<UploadCommand>(fileSlot(ref));
    let command = await slot.read();
    guard();
    if (command) {
      validateUpload(command, scope, ref);
    } else {
      const { data } = await getOperatorSurveyTaskDetailReal(scope, scope.projectId, scope.taskId, scope.signal);
      guard();
      if (!writable(data.status)) throw new Error('survey_upload_task_status');
      command = { body, key: uuidv4(), parts: [] };
      await slot.save(command);
    }
    if (!command.receipt) {
      guard();
      const { status, data } = await apiClient.post<UploadSessionResponseDto>('/uploads', command.body,
        { headers: { 'Idempotency-Key': command.key }, signal: scope.signal });
      guard();
      if (status !== 201 || !guid(data?.id) || !guid(data.fileId) || !Number.isSafeInteger(data.partSizeBytes) ||
          data.partSizeBytes < 1) throw new Error('survey_upload_receipt');
      command.receipt = { uploadId: data.id, fileId: data.fileId, partSizeBytes: data.partSizeBytes };
      await slot.save(command);
    }
    const receipt = command.receipt;
    const readSession = async () => {
      guard();
      const session = await getOperatorUploadSessionReal(receipt.uploadId, scope.signal);
      guard();
      matchUpload(receipt, session);
      return session;
    };
    let session = await readSession();
    const verificationStarted = () => ['VERIFYING', 'VERIFIED'].includes(session.status);
    const progress = (verifying = false) => {
      guard();
      const sent = verifying ? sizeBytes : Math.min(sizeBytes, command.parts.length * receipt.partSizeBytes);
      input.onProgress?.(sent, sizeBytes, verifying);
    };
    if (!verificationStarted() && !command.complete) {
      if (session.status !== 'PENDING' && session.status !== 'UPLOADING') throw new Error('survey_upload_not_writable');
      if (Math.ceil(sizeBytes / receipt.partSizeBytes) > 10000) throw new Error('survey_upload_part_count');
      progress();
      for (let start = command.parts.length * receipt.partSizeBytes; start < sizeBytes; start += receipt.partSizeBytes) {
        const partNumber = command.parts.length + 1;
        if (!command.pendingPart) {
          command.pendingPart = { partNumber, key: uuidv4() };
          await slot.save(command);
        }
        guard();
        const issuance = { key: command.pendingPart.key, partNumbers: [partNumber] };
        const urls = await getOperatorUploadPartUrlsReal(receipt.uploadId, issuance.partNumbers, issuance.key, scope.signal)
          .catch(async error => {
            guard();
            const proof = expiredPartUrlReceipt(error, receipt.uploadId, issuance);
            if (!proof) throw error;
            const latest = await readSession();
            if (latest.status !== 'UPLOADING' || !(Date.parse(latest.expiresAt) > Date.parse(proof.serverTime))) throw error;
            command.retired = [...(command.retired ?? []), { ...issuance, proof }];
            command.pendingPart = { partNumber, key: uuidv4() };
            await slot.save(command);
            guard();
            return getOperatorUploadPartUrlsReal(receipt.uploadId, issuance.partNumbers, command.pendingPart.key, scope.signal);
          });
        guard();
        const part = urls?.parts?.[0];
        if (urls?.parts?.length !== 1 || part?.partNumber !== partNumber || !/^https?:\/\/[^@\s]+$/.test(part.url) ||
            !Number.isFinite(Date.parse(part.expiresAt))) {
          throw new Error('survey_upload_part_receipt');
        }
        const bytes = await readRange(start, Math.min(start + receipt.partSizeBytes, sizeBytes));
        guard();
        const etag = await putDroneStorageBytes(part.url, bytes, command.body.mediaType, scope.signal);
        guard();
        command.parts.push({ partNumber, etag });
        delete command.pendingPart;
        await slot.save(command);
        progress();
      }
      session = await readSession();
      const etag = `"${session.version}"`;
      if (session.status !== 'UPLOADING' || !strongEtag(etag)) throw new Error('survey_upload_complete_precondition');
      command.complete = { etag, key: uuidv4() };
      await slot.save(command);
    }
    if (!verificationStarted()) {
      if (!command.complete) throw new Error('survey_upload_complete_precondition');
      guard();
      const completed = await completeOperatorUploadReal(receipt.uploadId,
        { parts: command.parts, checksumSha256 }, command.complete.etag, command.complete.key, scope.signal);
      guard();
      matchUpload(receipt, completed);
      session = await readSession();
    }
    if (verificationStarted()) progress(true);
    const fileId = await checkFile(scope, command, session);
    guard();
    return { ref, fileId };
  });
}

export async function submitSurveyDataset(scope: SurveyDatasetAuthority, input?: DatasetInput) {
  return exclusive(scope, async local => {
    const { guard } = local;
    const journal = await openSurveyJournal(local);
    const slot = journal<DatasetCommand>('submission');
    let command = await slot.read();
    guard();
    if (command?.phase === 'RECEIPT') {
      if (input) throw new Error('survey_dataset_already_submitted');
      if (!command.receipt || !guid(command.receipt.id) || !guid(command.receipt.dataVersionId) ||
          !equalId(command.receipt.surveyTaskId, scope.taskId)) throw new Error('survey_dataset_receipt');
      return command.receipt;
    }
    if (input) {
      if (command && command.phase !== 'REJECTED') throw new Error('survey_dataset_pending');
      if (!guid(input.deviceId) || !strongEtag(input.etag) || !Number.isFinite(Date.parse(input.recordedAt))) {
        throw new Error('survey_dataset_input');
      }
      const { data, etag } = await getOperatorSurveyTaskDetailReal(scope, scope.projectId, scope.taskId, scope.signal);
      guard();
      if (!writable(data.status) || etag !== input.etag) throw new Error('survey_dataset_stale');
      const work = await readSurveyWorkPackage(scope);
      guard();
      if (etag !== `"${work.scopeVersion}"` || work.task.scope.length === 0) throw new Error('survey_dataset_stale');
      const videoFileIds: string[] = [];
      const telemetryFileIds: string[] = [];
      const seen = new Set<string>();
      for (const file of input.files) {
        const stored = await journal<UploadCommand>(fileSlot(file)).read();
        validateUpload(stored, scope, file);
        const fileId = await verifiedFile(scope, stored, guard);
        if (!fileId || seen.has(fileId.toLowerCase())) throw new Error('survey_upload_not_verified');
        seen.add(fileId.toLowerCase());
        (file.purpose === 'SURVEY_VIDEO' ? videoFileIds : telemetryFileIds).push(fileId);
      }
      const pairs = input.pairs?.map(pair => ({ videoFileId: pair.videoFileId, telemetryFileId: pair.telemetryFileId,
        timeOffsetMilliseconds: pair.timeOffsetMilliseconds }));
      if (!videoFileIds.length || (pairs && (
        pairs.length !== videoFileIds.length || new Set(pairs.map(pair => pair.videoFileId)).size !== pairs.length ||
        new Set(pairs.flatMap(pair => pair.telemetryFileId ?? [])).size !== pairs.filter(pair => pair.telemetryFileId !== null).length ||
        pairs.some(pair => !videoFileIds.includes(pair.videoFileId) || !Number.isSafeInteger(pair.timeOffsetMilliseconds) ||
          (pair.telemetryFileId !== null && !telemetryFileIds.includes(pair.telemetryFileId)))))) throw new Error('survey_dataset_files');
      command = { body: { videoFileIds, telemetryFileIds, recordedAt: new Date(input.recordedAt).toISOString(),
        deviceId: input.deviceId, scope: work.task.scope.map(({ routeVersionId, segmentSetId, segmentIds, targetBand }) =>
          ({ routeVersionId, segmentSetId, segmentIds, targetBand })), pairs }, etag, key: uuidv4(), phase: 'UNKNOWN_OUTCOME' };
      await slot.save(command);
    }
    if (!command || command.phase !== 'UNKNOWN_OUTCOME' || !strongEtag(command.etag) || !guid(command.key)) {
      throw new Error('survey_dataset_no_pending');
    }
    guard();
    const response = await apiClient.post<DatasetReceipt>(`/survey-tasks/${scope.taskId}/datasets`, command.body,
      { headers: { 'If-Match': command.etag, 'Idempotency-Key': command.key }, signal: scope.signal })
      .catch(async error => {
        guard();
        const status = (error as { response?: { status?: number } })?.response?.status;
        if (input && status && [400, 401, 403, 404, 409, 412, 422, 428].includes(status)) {
          const warranty = status === 422 ? warrantyDetails(error.response?.data) : undefined;
          await slot.save({ ...command!, phase: 'REJECTED', warranty });
        }
        throw error;
      });
    guard();
    const receipt = response.data;
    const etag = extractEtagFromResponse(response, true);
    if (response.status !== 201 || !guid(receipt?.id) || !equalId(receipt.surveyTaskId, scope.taskId) ||
        !guid(receipt.dataVersionId) || !strongEtag(etag) || etag !== `"${receipt.version}"`) {
      throw new Error('survey_dataset_receipt');
    }
    await slot.save({ ...command, phase: 'RECEIPT', receipt });
    return receipt;
  });
}

export type SurveyRecoveryItem = {
  projectId: string;
  taskId: string;
  state: 'UPLOAD' | 'UNKNOWN_OUTCOME' | 'REJECTED';
};

/** Read-only index over the existing journal. Opening a task rechecks its assignment online. */
export async function listSurveyRecovery(scopeKey: string | null, isCurrent: () => boolean): Promise<SurveyRecoveryItem[]> {
  if (!scopeKey || !isCurrent()) throw new Error('survey_dataset_session');
  const [environment, identity] = JSON.parse(scopeKey);
  const [actor, session] = JSON.parse(identity);
  const guard = () => {
    if (!isCurrent() || !guid(actor) || typeof session !== 'string' || !session ||
        !environment || environment !== apiClient.defaults.baseURL) throw new Error('survey_dataset_session');
  };
  guard();
  const prefix = KIND + ':' + JSON.stringify([environment, actor.toLowerCase()]).slice(0, -1) + ',';
  const db = openDatabase();
  await initDatabase(db);
  guard();
  const rows = await db.getAllAsync<{ id: string; payload: string }>(
    'SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ?', KIND, prefix.length, prefix,
  );
  guard();
  const tasks = new Map<string, { projectId: string; taskId: string; phase?: DatasetCommand['phase'] }>();
  for (const row of rows) {
    const stored = JSON.parse(row.payload);
    if (stored.session !== session) continue;
    const end = row.id.indexOf(']:', prefix.length);
    const partition = row.id.slice(KIND.length + 1, end + 1);
    const [, , projectId, taskId] = JSON.parse(partition);
    if (!guid(projectId) || !guid(taskId) ||
        partition !== JSON.stringify([environment, actor.toLowerCase(), projectId, taskId])) throw new Error('survey_dataset_scope');
    if (!tasks.has(partition)) tasks.set(partition, { projectId, taskId });
    const task = tasks.get(partition)!;
    const slot = row.id.slice(end + 2);
    if (slot === 'submission') {
      const command = stored.command as DatasetCommand;
      if (!guid(command.key) || !strongEtag(command.etag) ||
          !['UNKNOWN_OUTCOME', 'RECEIPT', 'REJECTED'].includes(command.phase) ||
          (command.phase === 'RECEIPT' && (!equalId(command.receipt?.surveyTaskId, taskId) ||
            !guid(command.receipt?.id) || !guid(command.receipt.dataVersionId)))) throw new Error('survey_dataset_receipt');
      task.phase = command.phase;
    } else {
      const command = stored.command as UploadCommand;
      const ref = { purpose: command.body.purpose, checksumSha256: command.body.checksumSha256 };
      if (slot !== fileSlot(ref)) throw new Error('survey_file_scope');
      validateUpload(command, task, ref);
    }
  }
  const result: SurveyRecoveryItem[] = [];
  for (const { projectId, taskId, phase } of tasks.values()) {
    // The submission slot is terminal after a receipt, even when optional files were omitted.
    if (phase !== 'RECEIPT') result.push({ projectId, taskId, state: phase ?? 'UPLOAD' });
  }
  return result;
}
