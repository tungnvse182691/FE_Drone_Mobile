import { useAuthStore } from '../store/auth';
import { apiClient } from './client';
import { passwordSessionIdentity } from './authApi';
import { cancelOperatorUploadReal, completeOperatorUploadReal, createOperatorUploadSessionReal, getOperatorUploadPartUrlsReal, getOperatorUploadSessionReal, getOperatorFileMetadataReal, putUploadPartBytesDirect, getOperatorDatasetReal, getOperatorDatasetCoverageReal, getOperatorSurveyTaskDetailReal, submitOperatorDatasetReal, type BandScopeDto, type UploadSessionResponseDto, type SubmitDatasetRequestDto } from './droneApi';
import { openDroneUploadJournal, type DroneUploadIntent, type DroneUploadIntentError } from './droneTaskJournal';
import { expiredPartUrlReceipt, sameUploadPartNumbers, type PartUrlIssuance } from './uploadPartUrlRenewal';

// Neither a seed ID nor a user-entered UUID proves an active aircraft assignment.
// Also requires immutable durable upload/dataset commands before reopening writes.
export const DRONE_TASK_COMMAND_BLOCK_REASON = 'Tạm khóa nhận/từ chối nhiệm vụ vì chưa có cơ chế lưu bền vững yêu cầu và đối soát kết quả sau gián đoạn. Bạn vẫn có thể đọc nhiệm vụ và gói công việc.';

export const DRONE_DATASET_BLOCK_REASON = 'Chưa có nguồn thiết bị bay đang hoạt động và cơ chế khôi phục yêu cầu nộp dữ liệu. Chức năng tải lên/nộp dữ liệu đang tạm khóa; tệp đã chọn vẫn ở thiết bị.';

export const isDroneResourceId = (value: unknown): value is string => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) && value !== '00000000-0000-0000-0000-000000000000';

/** Continuity check only; server independently grants reads. No persisted tokens/PII. */
export function operatorDatasetScope(): string | null {
  const state = useAuthStore.getState();
  const identity = passwordSessionIdentity(state.token);
  if (!identity || !isDroneResourceId(state.user?.id) || JSON.parse(identity)[0] !== state.user.id ||
      state.user.role_code !== 'DRONE_OPERATOR' || state.user.must_change_password ||
      !['AUTHENTICATED', 'REFRESHING'].includes(state.status)) return null;
  return JSON.stringify([apiClient.defaults.baseURL, identity]);
}

function requireScope(scope: string) {
  if (!scope || operatorDatasetScope() !== scope) throw Error('operator_session_changed');
}
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
function scopeKeys(scopes: BandScopeDto[]): string[] {
  if (!Array.isArray(scopes) || scopes.length === 0) throw Error('dataset_scope_missing');
  const keys = scopes.flatMap(s => {
    if (!s || !isDroneResourceId(s.routeVersionId) || !isDroneResourceId(s.segmentSetId) ||
        !['SURFACE', 'LEFT_EDGE', 'RIGHT_EDGE'].includes(s.targetBand) ||
        !Array.isArray(s.segmentIds) || s.segmentIds.length === 0 || !s.segmentIds.every(isDroneResourceId)) throw Error('dataset_scope_invalid');
    return s.segmentIds.map(segment => JSON.stringify([s.routeVersionId, s.segmentSetId, segment, s.targetBand]));
  });
  if (new Set(keys).size !== keys.length) throw Error('dataset_scope_duplicate');
  return keys.sort();
}

/** O-07/O-08 explicit GET readback. Never treats receipt/integrity as coverage PASS. */
export async function readOperatorDatasetReadback(scope: string, datasetId: string) {
  requireScope(scope);
  if (!isDroneResourceId(datasetId)) throw Error('invalid_dataset_id');
  let invalidated = false;
  const unsubscribe = useAuthStore.subscribe(() => { if (operatorDatasetScope() !== scope) invalidated = true; });
  const guard = () => { if (invalidated) throw Error('operator_session_changed'); requireScope(scope); };
  try {
  const first = await getOperatorDatasetReal(datasetId);
  guard();
  const dataset = first.data;
  const actorId = useAuthStore.getState().user?.id;
  if (!dataset || dataset.id !== datasetId || !isDroneResourceId(dataset.surveyTaskId) ||
      !isDroneResourceId(dataset.projectId) || !isDroneResourceId(dataset.dataVersionId) ||
      dataset.submittedBy !== actorId || !text(dataset.version) || first.etag !== `"${dataset.version}"` ||
      !text(dataset.integrityStatus) || !text(dataset.telemetryStatus)) throw Error('dataset_source_mismatch');
  const pins = scopeKeys(dataset.scope);
  const task = await getOperatorSurveyTaskDetailReal(dataset.surveyTaskId, undefined, { requireFreshEtag: true });
  guard();
  if (task.data?.id !== dataset.surveyTaskId || task.data.operatorId !== actorId ||
      task.data.projectId !== dataset.projectId || !text(task.data.version) || task.etag !== `"${task.data.version}"` ||
      !pins.every(pin => scopeKeys(task.data.scope).includes(pin))) throw Error('dataset_task_mismatch');
  const coverage = await getOperatorDatasetCoverageReal(datasetId);
  guard();
  if (!coverage || coverage.datasetId !== datasetId || !text(coverage.methodVersion) ||
      !Array.isArray(coverage.items) || !coverage.items.length ||
      coverage.items.some(item => !item || !text(item.positionCoverage) || !text(item.qualityCoverage) ||
        !text(item.overallCoverage) || !Array.isArray(item.reasons) || !item.reasons.every(text)) ||
      JSON.stringify(scopeKeys(coverage.items.map(item => item.scope))) !== JSON.stringify(pins)) throw Error('coverage_source_mismatch');
  const final = await getOperatorDatasetReal(datasetId);
  guard();
  if (final.data?.id !== datasetId || final.data.version !== dataset.version || final.etag !== first.etag ||
      final.data.projectId !== dataset.projectId || final.data.surveyTaskId !== dataset.surveyTaskId ||
      final.data.submittedBy !== actorId || JSON.stringify(scopeKeys(final.data.scope)) !== JSON.stringify(pins)) throw Error('dataset_source_changed');
  return { dataset, coverage };
  } finally { unsubscribe(); }
}

type ReadUploadRange = ((offset: number, length: number) => Promise<Uint8Array>) & { supportsParallelReads?: boolean };
export type DroneUploadTransport = {
  readTask: typeof getOperatorSurveyTaskDetailReal;
  createSession: typeof createOperatorUploadSessionReal;
  getSession: typeof getOperatorUploadSessionReal;
  getPartUrls: typeof getOperatorUploadPartUrlsReal;
  putPart: typeof putUploadPartBytesDirect;
  complete: typeof completeOperatorUploadReal;
  getMetadata: typeof getOperatorFileMetadataReal;
};
export type DroneUploadPlan = {
  taskId: string; projectId: string; targetId: string; file: { id: string; uri: string; name: string; sizeBytes: number; checksumSha256: string; purpose: 'SURVEY_VIDEO'|'TELEMETRY'; mediaType: 'video/mp4'|'application/x-subrip' };
  openReader?: (signal?: AbortSignal) => Promise<ReadUploadRange>;
  onProgress?: (sent: number, total: number) => void;
  resumeVerificationKey?: string;
  onVerificationPending?: () => void;
  timing?: { completeAcknowledgedAt?: number };
  shouldPause?: () => boolean;
  signal?: AbortSignal;
};
const realDroneUploadTransport: DroneUploadTransport = {
  readTask: (taskId, signal) => getOperatorSurveyTaskDetailReal(taskId, signal, { requireFreshEtag: true }),
  createSession: createOperatorUploadSessionReal,
  getSession: getOperatorUploadSessionReal,
  getPartUrls: getOperatorUploadPartUrlsReal,
  putPart: putUploadPartBytesDirect,
  complete: completeOperatorUploadReal,
  getMetadata: getOperatorFileMetadataReal,
};
const uploadErrorStatus = (error: unknown): number | undefined => typeof error === 'object' && error !== null && 'response' in error && typeof (error as { response?: { status?: unknown } }).response?.status === 'number' ? (error as { response: { status: number } }).response.status : undefined;
function safeStorageCode(error: unknown): string {
  const code = typeof error === 'object' && error !== null && 'storageCode' in error ? error.storageCode : undefined;
  return typeof code === 'string' && /^(AccessDenied|SignatureDoesNotMatch|RequestExpired|ExpiredToken|InvalidAccessKeyId|RequestTimeTooSkewed|InvalidToken|NoSuchUpload)$/.test(code) ? code : 'UNKNOWN';
}
const isUncertain = (error: unknown) => uploadErrorStatus(error) === undefined || (uploadErrorStatus(error) ?? 0) >= 500 || [408,429].includes(uploadErrorStatus(error) ?? 0);
function ensureStatus(status: string, allowed: string[]): void { if (!allowed.includes(status)) throw Error(`drone_upload_state_${status}`); }

const activeUploads = new Set<string>();
let foregroundUploadActive = false;
// The journal is scoped to the actor, not the auth session. A fresh login must
// wait for a previous transfer under the same actor to finish draining.
const uploadLockKey = (taskId: string) => JSON.stringify([apiClient.defaults.baseURL, useAuthStore.getState().user?.id, taskId]);
const uploadClock = () => typeof performance === 'undefined' ? Date.now() : performance.now();
const verificationDelaysMs = [0, 1000, 2000, 4000, 8000, 8000, 8000, 8000, 8000, 8000, 8000];
// The BE assessment exercised a single repeat of a transient storage 5xx.
// Use the Mobile transport's one-second base backoff. Ambiguous transport
// failures still follow the existing journal/resume path.
const RETRYABLE_PART_STATUSES = [500, 502, 503, 504];
const PART_RETRY_BACKOFF_MS = 1000;
function waitForUploadDelay(delay: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal.aborted) { resolve(); return; }
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, delay);
    signal.addEventListener('abort', finish);
  });
}

/** Foreground multipart transfer; all commands are retained before sending. */
export async function orchestrateDroneUpload(plan: DroneUploadPlan, transport: DroneUploadTransport = realDroneUploadTransport): Promise<DroneUploadIntent> {
  const fileName = plan.file?.name;
  const trimmedName = typeof fileName === 'string' ? fileName.trim() : '';
  if (!trimmedName || fileName.length > 255 || trimmedName.length > 255 || trimmedName === '.' || trimmedName === '..' || /[\x00-\x1f<>:"/\\|?*]/.test(fileName)) throw Error('drone_file_name_invalid');
  const resumingVerification = plan.resumeVerificationKey !== undefined;
  if (!isDroneResourceId(plan.taskId) || !isDroneResourceId(plan.projectId) || plan.targetId !== plan.taskId ||
      (resumingVerification ? !isDroneResourceId(plan.resumeVerificationKey) : typeof plan.openReader !== 'function') ||
      !isDroneResourceId(plan.file.id) || !text(plan.file.uri) || !Number.isSafeInteger(plan.file.sizeBytes) || plan.file.sizeBytes <= 0 ||
      !/^[a-f0-9]{64}$/.test(plan.file.checksumSha256) ||
      !(plan.file.purpose === 'SURVEY_VIDEO' ? plan.file.mediaType === 'video/mp4' : plan.file.purpose === 'TELEMETRY' && plan.file.mediaType === 'application/x-subrip')) throw Error('drone_upload_plan_invalid');
  const scope = operatorDatasetScope(); if (!scope) throw Error('operator_session_invalid');
  const lock = uploadLockKey(plan.taskId);
  if (foregroundUploadActive || activeUploads.has(lock)) throw Error('drone_upload_busy');
  const controller = new AbortController();
  const signal = controller.signal;
  const abort = () => controller.abort();
  plan.signal?.addEventListener('abort', abort);
  if (plan.signal?.aborted) abort();
  let invalid = false;
  const unsubscribe = useAuthStore.subscribe(() => {
    if (operatorDatasetScope() !== scope) { invalid = true; abort(); }
  });
  const guard = () => { if (invalid) throw Error('operator_session_changed'); requireScope(scope); };
  const pause = () => { guard(); if (signal.aborted || plan.shouldPause?.()) throw Error('drone_upload_paused'); };
  foregroundUploadActive = true;
  activeUploads.add(lock);
  let journal: Awaited<ReturnType<typeof openDroneUploadJournal>> | undefined;
  try {
    pause();
    const requireTaskAuthority = async (expectedVersion?: string) => {
      pause();
      const current = await transport.readTask(plan.taskId, signal); guard();
      const task = current.data;
      if (task?.id !== plan.taskId || task.operatorId !== useAuthStore.getState().user?.id ||
          task.projectId !== plan.projectId || !['ACCEPTED', 'IN_PROGRESS'].includes(task.status) ||
          !/^[A-Za-z0-9+/]{10}[AEIMQUYcgkosw048]=$/.test(task.version) || current.etag !== `"${task.version}"` ||
          (expectedVersion !== undefined && task.version !== expectedVersion)) throw Error('drone_upload_assignment_changed');
      return { version: task.version, ifMatch: current.etag };
    };
    const taskAuthority = resumingVerification ? null : await requireTaskAuthority();
    pause();
    journal = await openDroneUploadJournal(plan.taskId); guard();
    const body = { projectId: plan.projectId, targetId: plan.targetId, fileName: plan.file.name, mediaType: plan.file.mediaType, sizeBytes: plan.file.sizeBytes, checksumSha256: plan.file.checksumSha256 };
    let intent: DroneUploadIntent;
    if (!taskAuthority) {
      const retained = (await journal.read('upload')).find(item => item.key === plan.resumeVerificationKey);
      guard();
      if (!retained || !['VERIFY_PENDING', 'VERIFIED'].includes(retained.status) ||
          retained.localFileId !== plan.file.id || retained.localUri !== plan.file.uri ||
          retained.projectId !== plan.projectId || retained.sizeBytes !== plan.file.sizeBytes ||
          retained.checksumSha256 !== plan.file.checksumSha256 || retained.purpose !== plan.file.purpose ||
          retained.mimeType !== plan.file.mediaType || Object.entries(body).some(([key, value]) => retained.body[key] !== value)) {
        throw Error('drone_upload_verification_intent_changed');
      }
      intent = retained;
    } else {
      intent = await journal.prepare({ kind: 'upload', projectId: plan.projectId, localFileId: plan.file.id, localUri: plan.file.uri, sizeBytes: plan.file.sizeBytes, checksumSha256: plan.file.checksumSha256, purpose: plan.file.purpose, mimeType: plan.file.mediaType, ...taskAuthority, body });
      guard();
    }
    if (intent.cancelRequest?.phase === 'UNKNOWN') throw Error('drone_upload_cancel_pending');
    const resumedSession = !!intent.uploadId;
    pause();
    const recoverStorageFailure = intent.status === 'FAILED' && intent.error?.code === 'part_transport_unknown' && intent.error.status === 403 && !!intent.uploadId && !intent.completeRequest;
    if (!recoverStorageFailure) ensureStatus(intent.status, ['PREPARED','SESSION_CREATED','PARTS_IN_PROGRESS','COMPLETE_UNKNOWN','VERIFY_PENDING','VERIFIED']);
    const update = async (patch: Parameters<NonNullable<typeof journal>['update']>[1]) => { guard(); intent = await journal!.update(intent.key, patch); guard(); return intent; };
    const readSession = async () => {
      pause();
      if (!isDroneResourceId(intent.uploadId) || !isDroneResourceId(intent.fileId)) throw Error('drone_upload_session_invalid');
      const value = await transport.getSession(intent.uploadId, signal); pause();
      if (value.id !== intent.uploadId || value.fileId !== intent.fileId || !text(value.version)) throw Error('drone_upload_session_invalid');
      if (value.status === 'FAILED') { await update({status:'FAILED',error:{code:value.failureCode ?? 'upload_failed'}}); throw Error('drone_upload_failed'); }
      return value;
    };
    const awaitVerified = async (first?: UploadSessionResponseDto) => {
      if (intent.status !== 'VERIFY_PENDING' && intent.status !== 'VERIFIED') {
        await update({status:'VERIFY_PENDING'});
      }
      for (const delay of verificationDelaysMs) {
        pause();
        if (delay) await waitForUploadDelay(delay, signal);
        pause();
        const session = first ?? await readSession();
        first = undefined;
        if (session.status === 'VERIFIED') {
          const metadata = await transport.getMetadata(session.fileId, signal); pause();
          if (metadata.id!==session.fileId || metadata.status!=='VERIFIED' || metadata.checksumSha256!==plan.file.checksumSha256 || metadata.sizeBytes!==plan.file.sizeBytes || metadata.mediaType!==plan.file.mediaType || !text(metadata.version)) throw Error('drone_upload_metadata_mismatch');
          if (typeof __DEV__ !== 'undefined' && __DEV__ && plan.timing?.completeAcknowledgedAt !== undefined) {
            console.info('[OperatorTransfer]', JSON.stringify({ completeToVerifiedMs: uploadClock() - plan.timing.completeAcknowledgedAt }));
          }
          const verified = await update({status:'VERIFIED',receipt:{uploadId:session.id,fileId:metadata.id,status:metadata.status,checksumSha256:metadata.checksumSha256},error:null});
          pause();
          return verified;
        }
        if (session.status !== 'VERIFYING') throw Error('drone_upload_completion_requires_review');
        if (delay === 0) plan.onVerificationPending?.();
      }
      throw Error('drone_upload_verify_pending');
    };
    // An acknowledged Complete is a read-only recovery path even if it
    // retains the original Complete command for historical reconciliation.
    if (intent.status === 'VERIFY_PENDING' || intent.status === 'VERIFIED') return await awaitVerified();
    if (!taskAuthority) throw Error('drone_upload_verification_intent_changed');
    let readRange: ReadUploadRange | undefined;
    const openReader = async () => {
      pause();
      if (!readRange) {
        if (!plan.openReader) throw Error('drone_upload_plan_invalid');
        readRange = await plan.openReader(signal);
        pause();
      }
      return readRange;
    };
    const complete = async (command: NonNullable<typeof intent.completeRequest>) => {
      pause();
      try {
        await transport.complete(intent.uploadId!, {parts:command.parts,checksumSha256:command.checksumSha256}, command.version, intent.key, signal);
      } catch (error) {
        guard();
        const status = uploadErrorStatus(error);
        await update({status:status === 401 || isUncertain(error)?'COMPLETE_UNKNOWN':'FAILED',error:{status,code:'complete_transport_unknown'}});
        throw error;
      }
      guard();
      if (plan.timing) plan.timing.completeAcknowledgedAt ??= uploadClock();
      await update({status:'VERIFY_PENDING'});
    };
    // A lost create can be recovered only by replaying its original key/body.
    if (!intent.uploadId) {
      await openReader();
      try {
        const created = await transport.createSession({ purpose: plan.file.purpose, ...body }, intent.key, signal); guard();
        if (!isDroneResourceId(created.id) || !isDroneResourceId(created.fileId) || !text(created.version) || created.status === 'FAILED') throw Error('drone_upload_session_invalid');
        await update({ status: 'SESSION_CREATED', uploadId: created.id, fileId: created.fileId, version: created.version, ifMatch: `"${created.version}"`, error: null });
      } catch (error) { guard(); await update({ status: isUncertain(error) ? 'COMPLETE_UNKNOWN' : 'FAILED', error: { status: uploadErrorStatus(error), code: isUncertain(error) ? 'transport_unknown' : 'upload_session_rejected' } }); throw error; }
    }
    let session = await readSession();
    if (recoverStorageFailure) {
      if (session.status !== 'UPLOADING') throw Error('drone_upload_completion_requires_review');
      await update({status:'PARTS_IN_PROGRESS',error:null});
    }
    // A completion was prepared before POST: never upload its bytes again.
    if (session.status === 'VERIFIED' || session.status === 'VERIFYING') return await awaitVerified(session);
    if (intent.completeRequest) {
      if (session.status !== 'UPLOADING') throw Error('drone_upload_completion_requires_review');
      await complete(intent.completeRequest);
      return await awaitVerified();
    } else {
      if (intent.status === 'COMPLETE_UNKNOWN' && intent.error?.code === 'complete_transport_unknown') throw Error('drone_upload_completion_requires_review');
      const partSize = session.partSizeBytes;
      if (!Number.isSafeInteger(partSize) || partSize <= 0 || partSize > 64 * 1024 ** 2) throw Error('drone_upload_part_size_invalid');
      const count = Math.ceil(plan.file.sizeBytes / partSize);
      if (count > 10000) throw Error('drone_upload_parts_invalid');
      const parts = Array.from({length:count}, (_,i) => {
        const offset = i * partSize;
        return { partNumber: i + 1, offset, sizeBytes: Math.min(partSize, plan.file.sizeBytes - offset) };
      });
      // URL admission can initialize multipart storage and advance its version.
      let byNumber = new Map<number, {partNumber:number;url:string;expiresAt:string}>();
      let renewed = false;
      const admit = async (checkDispatch = pause) => {
        const previous = intent.partUrlRequest;
        let generation = previous?.generation ?? 0;
        const numbers = parts.map(p=>p.partNumber);
        const expectedKey = () => `${intent.key}:parts:${generation}`;
        if (previous?.key !== undefined && previous.key !== expectedKey()) throw Error('drone_upload_part_url_invalid');
        if (previous?.partNumbers !== undefined && !sameUploadPartNumbers(previous.partNumbers,numbers)) throw Error('drone_upload_part_url_invalid');
        let issuance: PartUrlIssuance = { key: expectedKey(), partNumbers: previous?.partNumbers ?? numbers };
        // Older records rounded the receipt's expiry to milliseconds. The
        // exact replay response supplies the authoritative expiry for those rows.
        if (previous?.partNumbers && previous.expiresAt) issuance.expiresAt = previous.expiresAt;
        let history = previous?.history ?? [];
        const persistIssuance = () => update({partUrlRequest:{generation,...issuance,history}});
        const send = async () => {
          checkDispatch();
          const result = await transport.getPartUrls(intent.uploadId!,issuance.partNumbers,issuance.key,signal);
          checkDispatch();
          return result;
        };
        if (!previous) await persistIssuance();
        let urls;
        try { urls = await send(); }
        catch (error) {
          checkDispatch();
          const proof = expiredPartUrlReceipt(error,intent.uploadId!,issuance);
          if (!proof || renewed) throw error;
          renewed = true;
          history = [...history,{...issuance,...(previous?.expiresAt ? {expiresAt:previous.expiresAt} : {}),proof}];
          generation++;
          issuance = {key:expectedKey(),partNumbers:issuance.partNumbers};
          await persistIssuance();
          urls = await send();
        }
        const issuedUrls = new Map(urls.parts.map(p=>[p.partNumber,p]));
        if (issuedUrls.size !== parts.length || urls.parts.length !== parts.length || parts.some(p=>!issuedUrls.has(p.partNumber)) || urls.parts.some(p=>!Number.isFinite(Date.parse(p.expiresAt)))) throw Error('drone_upload_part_url_invalid');
        issuance.expiresAt = urls.parts.reduce((earliest,part)=>Date.parse(part.expiresAt)<Date.parse(earliest)?part.expiresAt:earliest,urls.parts[0].expiresAt);
        await persistIssuance();
        byNumber = issuedUrls;
      };
      const retainedParts = intent.parts ?? [];
      const retainedNumbers = new Set(retainedParts.map(part => part.partNumber));
      if (retainedNumbers.size !== retainedParts.length || retainedParts.some(part => parts[part.partNumber - 1]?.sizeBytes !== part.sizeBytes || !text(part.etag))) throw Error('drone_upload_part_receipt_invalid');
      const missing = parts.filter(part => !retainedNumbers.has(part.partNumber));
      let acknowledgedBytes = retainedParts.reduce((total, part) => total + part.sizeBytes, 0);
      if (missing.length) {
        const readPartRange = await openReader();
        await admit();
        const dev = typeof __DEV__ !== 'undefined' && __DEV__;
        const workerFlag = dev ? process.env.EXPO_PUBLIC_OPERATOR_VIDEO_PART_WORKERS : undefined;
        const concurrency = dev && plan.file.purpose === 'SURVEY_VIDEO' && readPartRange.supportsParallelReads
          ? workerFlag === '3' ? 3 : workerFlag === '1' ? 1 : 2
          : 1;
        // A short tail can yield a durable receipt while the first full part is
        // still in flight. Change dispatch only, never ranges or completion order.
        const tail = missing[missing.length - 1];
        if (concurrency > 1 && missing.length > concurrency && tail.sizeBytes < partSize / 2) {
          missing.pop();
          missing.splice(1, 0, tail);
        }
        const baselineBytes = acknowledgedBytes;
        const startedAt = uploadClock();
        let cursor = 0, inFlightPuts = 0, peakInFlightPuts = 0, putFailures = 0, automaticPutRetries = 0;
        let failure: { error: unknown } | undefined;
        let storageFailure: { error: unknown; uncertain: boolean } | undefined;
        let assignmentLost = false;
        let journalTail = Promise.resolve();
        // Compute the ACK merge inside this queue, from the last durable
        // result. URL issuance uses the same queue because it writes the intent.
        const serialize = (work: () => Promise<void>) => {
          const result = journalTail.then(work).catch(error => { failure ??= {error}; throw error; });
          journalTail = result.catch(() => {});
          return result;
        };
        const checkDispatch = () => { pause(); if (failure) throw failure.error; };
        const urlsExpired = () => Date.parse(intent.partUrlRequest!.expiresAt!) <= Date.now();
        const refreshUrls = () => serialize(async () => {
          checkDispatch();
          if (urlsExpired()) await admit(checkDispatch);
        });
        const authorizePut = async () => {
          checkDispatch();
          try { await requireTaskAuthority(taskAuthority.version); }
          catch (error) {
            assignmentLost ||= (error as Error | undefined)?.message === 'drone_upload_assignment_changed' || [401,403,404].includes(uploadErrorStatus(error) ?? 0);
            failure ??= {error};
            throw error;
          }
          checkDispatch();
        };
        const put = async (part: typeof parts[number], bytes: Uint8Array) => {
          if (urlsExpired()) await refreshUrls();
          // Each signed PUT needs its own fresh assignment check.
          await authorizePut();
          if (urlsExpired()) {
            await refreshUrls();
            await authorizePut();
          }
          checkDispatch();
          const url = byNumber.get(part.partNumber);
          if (!url || !/^https?:\/\//.test(url.url) || Date.parse(url.expiresAt) <= Date.now()) throw Error('drone_upload_part_url_invalid');
          const putStarted = uploadClock();
          const concurrentPuts = ++inFlightPuts;
          peakInFlightPuts = Math.max(peakInFlightPuts, concurrentPuts);
          try {
            const etag = await transport.putPart(url.url, bytes, plan.file.mediaType, signal);
            if (!text(etag)) throw Error('drone_upload_part_etag_missing');
            return {etag, putMs: uploadClock() - putStarted, concurrentPuts};
          } catch (error) {
            pause();
            putFailures++;
            return {error} as const;
          } finally { inFlightPuts--; }
        };
        const sendPart = async (part: typeof parts[number]) => {
          const readStarted = uploadClock();
          const bytes = await readPartRange(part.offset, part.sizeBytes);
          const readMs = uploadClock() - readStarted;
          checkDispatch();
          if (bytes.byteLength !== part.sizeBytes) throw Error('drone_upload_part_size_changed');
          let result = await put(part, bytes);
          if ('error' in result && RETRYABLE_PART_STATUSES.includes(uploadErrorStatus(result.error) ?? 0)) {
            await waitForUploadDelay(PART_RETRY_BACKOFF_MS, signal);
            checkDispatch();
            automaticPutRetries++;
            result = await put(part, bytes);
          }
          if ('error' in result) {
            const {error} = result;
            const uncertain = isUncertain(error) || uploadErrorStatus(error) === 403;
            if (!storageFailure || (uncertain && !storageFailure.uncertain)) storageFailure = {error, uncertain};
            failure ??= {error};
            throw error;
          }
          return {...result, readMs};
        };
        const worker = async () => {
          try {
            while (cursor < missing.length) {
              checkDispatch();
              const part = missing[cursor++];
              const {etag, readMs, putMs, concurrentPuts} = await sendPart(part);
              await serialize(async () => {
                guard();
                if (assignmentLost) return;
                const next = [...(intent.parts ?? []), {partNumber: part.partNumber, sizeBytes: part.sizeBytes, etag}]
                  .sort((left, right) => left.partNumber - right.partNumber);
                const persistStarted = uploadClock();
                await update({status:'PARTS_IN_PROGRESS',parts:next});
                const ackPersistenceMs = uploadClock() - persistStarted;
                acknowledgedBytes += part.sizeBytes;
                if (dev) console.info('[OperatorTransfer]', JSON.stringify({concurrency, partNumber:part.partNumber,
                  bytes:part.sizeBytes, readMs, putMs, inFlightPuts:concurrentPuts, ackPersistenceMs, acknowledgedBytes}));
                plan.onProgress?.(acknowledgedBytes, plan.file.sizeBytes);
              });
            }
          } catch (error) { failure ??= {error}; }
        };
        plan.onProgress?.(baselineBytes, plan.file.sizeBytes);
        // Workers absorb their errors until every already-started PUT and ACK
        // write drains. The outer finally can then release the journal and lock.
        await Promise.all(Array.from({length:Math.min(concurrency,missing.length)}, worker));
        if (dev) {
          const uploadWallMs = uploadClock() - startedAt;
          const newAcknowledgedBytes = acknowledgedBytes - baselineBytes;
          console.info('[OperatorTransfer]', JSON.stringify({concurrency, resumedSession, uploadWallMs, acknowledgedBytes,
            newAcknowledgedBytes, throughputMBps:uploadWallMs > 0 ? newAcknowledgedBytes / uploadWallMs / 1000 : null,
            peakInFlightPuts, putFailures, automaticPutRetries, urlRenewals:Number(renewed), drainedWithError:!!failure}));
        }
        guard();
        if (storageFailure && !assignmentLost) {
          const {error, uncertain} = storageFailure;
          await update({status:uncertain ? 'COMPLETE_UNKNOWN' : 'FAILED', error:{status:uploadErrorStatus(error),
            code:'part_transport_unknown',storageCode:safeStorageCode(error)}});
        }
        if (failure) throw failure.error;
      } else plan.onProgress?.(acknowledgedBytes, plan.file.sizeBytes);
      pause();
      const uploaded = [...(intent.parts ?? [])].sort((left, right) => left.partNumber - right.partNumber);
      if (acknowledgedBytes !== plan.file.sizeBytes || uploaded.length !== parts.length ||
          uploaded.some((receipt, index) => receipt.partNumber !== parts[index].partNumber || receipt.sizeBytes !== parts[index].sizeBytes || !text(receipt.etag))) {
        throw Error('drone_upload_part_receipt_invalid');
      }
      session=await readSession();
      if (session.status === 'VERIFIED' || session.status === 'VERIFYING') return await awaitVerified(session);
      const completeRequest={version:session.version,parts:uploaded.map(({partNumber,etag})=>({partNumber,etag})),checksumSha256:plan.file.checksumSha256};
      await update({status:'COMPLETE_UNKNOWN',parts:uploaded,completeRequest,version:session.version,ifMatch:`"${session.version}"`});
      await complete(completeRequest);
      return await awaitVerified();
    }
  } catch (error) {
    pause();
    throw error;
  } finally {
    plan.signal?.removeEventListener('abort', abort);
    unsubscribe();
    activeUploads.delete(lock);
    foregroundUploadActive = false;
    journal?.close();
  }
}

export type DroneUploadCancelTransport = {
  cancel: typeof cancelOperatorUploadReal;
  getSession: typeof getOperatorUploadSessionReal;
};
const realDroneUploadCancelTransport: DroneUploadCancelTransport = {
  cancel: cancelOperatorUploadReal,
  getSession: getOperatorUploadSessionReal,
};

/**
 * Explicit Operator recovery action. It only cancels an existing durable
 * upload identity; it never creates a replacement session or changes its key.
 */
export async function cancelOperatorUploadSession(
  taskId: string,
  uploadId: string,
  transport: DroneUploadCancelTransport = realDroneUploadCancelTransport,
): Promise<DroneUploadIntent> {
  if (!isDroneResourceId(taskId) || !isDroneResourceId(uploadId)) throw Error('drone_upload_cancel_input_invalid');
  const scope = operatorDatasetScope(); if (!scope) throw Error('operator_session_invalid');
  let invalid = false;
  const unsubscribe = useAuthStore.subscribe(() => { if (operatorDatasetScope() !== scope) invalid = true; });
  const guard = () => { if (invalid) throw Error('operator_session_changed'); requireScope(scope); };
  const lock = uploadLockKey(taskId);
  if (activeUploads.has(lock)) { unsubscribe(); throw Error('drone_upload_busy'); }
  activeUploads.add(lock);
  let journal: Awaited<ReturnType<typeof openDroneUploadJournal>> | undefined;
  try {
    journal = await openDroneUploadJournal(taskId); guard();
    const items = await journal.read('upload'); guard();
    const intent = items.find(item => item.kind === 'DRONE_UPLOAD_INTENT' && item.taskId === taskId && item.uploadId === uploadId);
    if (!intent) throw Error('drone_upload_cancel_intent_missing');
    // An unknown cancel is replayed against its original upload ID. The
    // server returns the cancel receipt or a conflict that needs readback.
    const request = { requestedAt: intent.cancelRequest?.requestedAt ?? new Date().toISOString(), phase: 'UNKNOWN' as const };
    await journal.update(intent.key,{cancelRequest:request}); guard();
    try {
      const receipt = await transport.cancel(uploadId); guard();
      if (receipt.id !== uploadId || receipt.status !== 'FAILED' || receipt.failureCode !== 'upload_cancelled') throw Error('drone_upload_cancel_receipt_invalid');
      const observed = await transport.getSession(uploadId); guard();
      // API-234 exposes status, while cancellation reason belongs to API-237's receipt.
      if (observed.id !== uploadId || observed.status !== 'FAILED') throw Error('cancel_readback_pending');
      return await journal.update(intent.key, { status: 'FAILED', cancelRequest:{...request,phase:'CONFIRMED'}, error: { status: 200, code: 'upload_cancelled' } });
    } catch (error) {
      guard();
      const status = uploadErrorStatus(error);
      if (status === 409) {
        const observed = await transport.getSession(uploadId); guard();
        if (observed.id !== uploadId) throw Error('drone_upload_session_invalid');
        const nextStatus = ['VERIFYING', 'VERIFIED'].includes(observed.status) ? 'VERIFY_PENDING' : intent.status;
        const next = await journal.update(intent.key, { status: nextStatus, cancelRequest:{...request,phase:'REJECTED'}, error: { status, code: 'upload_not_cancellable' } });
        throw Object.assign(new Error('upload_not_cancellable'), { response: { status, data: { code: 'upload_not_cancellable' } }, intent: next });
      }
      const code = status === 401 ? 'cancel_auth_required' : status === 403 ? 'cancel_access_forbidden' : status === 404 ? 'upload_session_not_found' : isUncertain(error) ? 'cancel_unknown' : 'cancel_rejected';
      await journal.update(intent.key, { cancelRequest:{...request,phase:isUncertain(error)?'UNKNOWN':'REJECTED'}, error: { status, code } });
      throw error;
    }
  } finally {
    journal?.close(); unsubscribe(); activeUploads.delete(lock);
  }
}

export type DroneDatasetPlan = { taskId: string; projectId: string; ifMatch: string; payload: SubmitDatasetRequestDto };
export type DroneDatasetTransport = {
  submitDataset: typeof submitOperatorDatasetReal;
  readTask: typeof getOperatorSurveyTaskDetailReal;
};
const realDroneDatasetTransport: DroneDatasetTransport = { submitDataset: submitOperatorDatasetReal, readTask: (taskId, signal) => getOperatorSurveyTaskDetailReal(taskId, signal, { requireFreshEtag: true }) };
const strongIfMatch = (value: string): string => `"${value.trim().replace(/^"+|"+$/g, '')}"`;
const sameJson = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);
function validateDatasetPlan(plan: DroneDatasetPlan): void {
  if (!isDroneResourceId(plan.taskId) || !isDroneResourceId(plan.projectId) || !text(plan.ifMatch) ||
      !plan.payload || !Array.isArray(plan.payload.videoFileIds) || !plan.payload.videoFileIds.length || !plan.payload.videoFileIds.every(isDroneResourceId) ||
      !Array.isArray(plan.payload.telemetryFileIds) || !plan.payload.telemetryFileIds.every(isDroneResourceId) || !text(plan.payload.recordedAt) ||
      !isDroneResourceId(plan.payload.deviceId) || !Array.isArray(plan.payload.scope) || !plan.payload.scope.length) throw Error('drone_dataset_plan_invalid');
  scopeKeys(plan.payload.scope);
  const { videoFileIds, telemetryFileIds, scope, pairs } = plan.payload;
  const all = [...videoFileIds, ...telemetryFileIds].map(id => id.toLowerCase());
  const bands = scope.map(s => JSON.stringify([s.routeVersionId.toLowerCase(), s.segmentSetId.toLowerCase(), s.targetBand]));
  if (new Set(all).size !== all.length || new Set(bands).size !== bands.length ||
      scope.some(s => new Set(s.segmentIds.map(id => id.toLowerCase())).size !== s.segmentIds.length)) throw Error('drone_dataset_plan_invalid');
  if (pairs != null) {
    if (!Array.isArray(pairs) || pairs.length !== videoFileIds.length) throw Error('drone_dataset_plan_invalid');
    const videos = new Set(videoFileIds.map(id => id.toLowerCase()));
    const telemetry = new Set(telemetryFileIds.map(id => id.toLowerCase()));
    for (const pair of pairs) {
      if (!pair || !isDroneResourceId(pair.videoFileId) || !videos.delete(pair.videoFileId.toLowerCase()) ||
          !Number.isSafeInteger(pair.timeOffsetMilliseconds) || (pair.telemetryFileId != null &&
            (!isDroneResourceId(pair.telemetryFileId) || !telemetry.delete(pair.telemetryFileId.toLowerCase())))) throw Error('drone_dataset_plan_invalid');
    }
  }
}
function datasetIntentInput(plan: DroneDatasetPlan) {
  return { kind: 'dataset' as const, projectId: plan.projectId, version: plan.ifMatch.trim().replace(/^"+|"+$/g, ''), ifMatch: strongIfMatch(plan.ifMatch), body: plan.payload as unknown as Record<string, unknown> };
}
function datasetResponseError(status: number, code: string): Error & { response: { status: number; data: { code: string } } } {
  const error = new Error(code) as Error & { response: { status: number; data: { code: string } } };
  error.response = { status, data: { code } };
  return error;
}
const datasetRejectionStatuses = [403, 404, 409, 412, 422, 428];
const canReplayDataset = (intent: DroneUploadIntent) => intent.status === 'DATASET_UNKNOWN' ||
  (intent.status === 'FAILED' && intent.error?.status === 401);

function datasetRejection(error: unknown, status: number): DroneUploadIntentError {
  const data = (error as { response?: { data?: Record<string, unknown> } })?.response?.data;
  const fallback = status === 409 ? 'idempotency_key_reused' : status === 412 ? 'task_version_changed' : 'dataset_submission_rejected';
  const code = typeof data?.code === 'string' && /^[a-z_]{1,64}$/.test(data.code) ? data.code : fallback;
  const result: DroneUploadIntentError = { status, code };
  if (status === 422 && code === 'survey_outside_warranty' && data?.field === 'recordedAt') {
    result.field = 'recordedAt';
    for (const key of ['warrantyStartDate', 'warrantyEndDate'] as const) {
      const value = data[key];
      if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) result[key] = value;
    }
  }
  return result;
}

async function reconcileDatasetRejection(
  journal: Awaited<ReturnType<typeof openDroneUploadJournal>>,
  intent: DroneUploadIntent,
  transport: DroneDatasetTransport,
  guard: () => void,
): Promise<DroneUploadIntent> {
  const rejection = intent.error;
  if (!rejection?.status || !datasetRejectionStatuses.includes(rejection.status) ||
      (intent.status !== 'FAILED' && intent.status !== 'CONFLICT')) throw Error('drone_dataset_rejection_missing');
  const current = await transport.readTask(intent.taskId);
  guard();
  const task = current.data;
  if (task?.id !== intent.taskId || task.projectId !== intent.projectId || task.operatorId !== intent.actor ||
      !text(task.version) || current.etag !== strongIfMatch(task.version)) throw Error('dataset_task_mismatch');
  if (rejection.field === 'recordedAt' && !['ACCEPTED', 'IN_PROGRESS'].includes(task.status)) {
    throw Error('drone_upload_assignment_changed');
  }
  return journal.update(intent.key, { error: { ...rejection, reconciled: true } });
}

async function sendDatasetIntent(journal: Awaited<ReturnType<typeof openDroneUploadJournal>>, intent: DroneUploadIntent, transport: DroneDatasetTransport, replay: boolean, guard: () => void): Promise<DroneUploadIntent> {
  if (intent.kind !== 'DRONE_DATASET_INTENT' || (replay ? !canReplayDataset(intent) : intent.status !== 'PREPARED')) throw Error('drone_dataset_intent_not_dispatchable');
  if (!intent.ifMatch || !intent.body || !isDroneResourceId(intent.projectId)) throw Error('drone_dataset_intent_invalid');
  guard();
  await journal.update(intent.key, { status: 'DATASET_UNKNOWN' }); guard();
  try {
    const response = await transport.submitDataset(intent.taskId, intent.body as unknown as SubmitDatasetRequestDto, intent.ifMatch, intent.key); guard();
    const receipt = response?.data;
    if (!receipt || !isDroneResourceId(receipt.id) || receipt.surveyTaskId !== intent.taskId ||
        receipt.dataVersionId !== receipt.id || !text(receipt.integrityStatus) ||
        receipt.telemetryStatus !== ((intent.body.telemetryFileIds as string[]).length ? 'PRESENT' : 'MISSING') ||
        !text(receipt.version) || response.etag !== `"${receipt.version}"`) throw Error('drone_dataset_receipt_invalid');
    const location = response.location === `/api/v1/datasets/${response.data.id}` ? response.location : undefined;
    return journal.update(intent.key, {
      status: 'DATASET_CONFIRMED',
      receipt: { datasetId: response.data.id, surveyTaskId: response.data.surveyTaskId, etag: response.etag, replayed: replay, ...(location ? { location } : {}) },
      error: null,
    });
  } catch (error) {
    guard();
    const status = uploadErrorStatus(error);
    if (status !== undefined && datasetRejectionStatuses.includes(status)) {
      const rejected = await journal.update(intent.key, {
        status: status === 409 || status === 412 ? 'CONFLICT' : 'FAILED',
        error: datasetRejection(error, status),
      });
      guard();
      try {
        await reconcileDatasetRejection(journal, rejected, transport, guard);
      } catch {
        // Leave the recorded rejection pending readback. Preserve the original response.
        guard();
      }
      throw error;
    }
    const uncertain = status === 401 || isUncertain(error);
    const code = status === 401 ? 'dataset_authentication_required' : uncertain ? 'dataset_transport_unknown' : 'dataset_submission_rejected';
    await journal.update(intent.key, { status: uncertain ? 'DATASET_UNKNOWN' : 'FAILED', error: { status, code } });
    throw error;
  }
}

const activeDatasets = new Set<string>();
async function withDatasetJournal<T>(taskId: string, run: (journal: Awaited<ReturnType<typeof openDroneUploadJournal>>, guard: () => void) => Promise<T>): Promise<T> {
  const scope = operatorDatasetScope(); if (!scope) throw Error('operator_session_invalid');
  let invalid = false;
  const unsubscribe = useAuthStore.subscribe(() => { if (operatorDatasetScope() !== scope) invalid = true; });
  const guard = () => { if (invalid) throw Error('operator_session_changed'); requireScope(scope); };
  const lock = JSON.stringify([scope,taskId]);
  if (activeDatasets.has(lock)) { unsubscribe(); throw Error('drone_dataset_busy'); }
  activeDatasets.add(lock);
  let journal: Awaited<ReturnType<typeof openDroneUploadJournal>> | undefined;
  try { journal = await openDroneUploadJournal(taskId); guard(); const result = await run(journal,guard); guard(); return result; }
  finally { journal?.close(); unsubscribe(); activeDatasets.delete(lock); }
}

/** Persist the immutable dataset body/key/version without network transport. */
export async function prepareDroneDatasetIntent(plan: DroneDatasetPlan): Promise<DroneUploadIntent> {
  validateDatasetPlan(plan);
  return withDatasetJournal(plan.taskId, async (journal,guard) => { guard(); return journal.prepare(datasetIntentInput(plan)); });
}

/** Initial send. Unknown outcomes require the separate explicit replay path. */
export async function submitDroneDataset(plan: DroneDatasetPlan, transport: DroneDatasetTransport = realDroneDatasetTransport): Promise<DroneUploadIntent> {
  validateDatasetPlan(plan);
  return withDatasetJournal(plan.taskId, async (journal,guard) => {
    const intent = await journal.prepare(datasetIntentInput(plan)); guard();
    return sendDatasetIntent(journal,intent,transport,false,guard);
  });
}

/** Explicit replay: stored body, key and original If-Match stay immutable. */
export async function replayDroneDataset(plan: DroneDatasetPlan, transport: DroneDatasetTransport = realDroneDatasetTransport): Promise<DroneUploadIntent> {
  validateDatasetPlan(plan);
  return withDatasetJournal(plan.taskId, async (journal,guard) => {
    const intents = (await journal.read('dataset')).filter(canReplayDataset); guard();
    if (intents.length !== 1) throw Error('drone_dataset_intent_missing');
    const intent = intents[0];
    if (intent.projectId !== plan.projectId || !sameJson(intent.body,plan.payload)) throw datasetResponseError(409,'idempotency_key_reused');
    return sendDatasetIntent(journal,intent,transport,true,guard);
  });
}

/** Reconcile a rejected command using GET only. It never re-sends the rejected body. */
export async function reconcileDroneDataset(taskId: string, key: string): Promise<DroneUploadIntent> {
  return withDatasetJournal(taskId, async (journal, guard) => {
    const intent = (await journal.read('dataset')).find(item => item.key === key);
    guard();
    if (!intent) throw Error('drone_dataset_intent_missing');
    return reconcileDatasetRejection(journal, intent, realDroneDatasetTransport, guard);
  });
}
