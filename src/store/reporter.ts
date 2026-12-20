import { reportDescriptionError, reporterCaptureError, validatePrimaryCaptureEvidence, validatePrimaryEvidenceList, REPORTER_CAPTURE_POLICY } from '../api/reporterValidation';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { appStorage } from './storage';
import type { CreateReporterReportRequestDto } from '../types/reporterReport';
import { openDatabase, initDatabase, saveDraft, getDraft } from '../offline/database';
import { readReporterPhotoBytes } from '../api/reporterMediaVault';
import type { MediaVaultReference } from '../offline/mediaVaultAccess';
import { useAuthStore } from './auth';
import { useUploadsStore, reporterContext, assertReporterContext, uploadedRatio } from './uploads';
import { isReporterSession, MAX_PHOTO_BYTES, sha256HexOfBytes, strongUploadETag, uploadFailureMessage, UPLOAD_FAILURE_STAGES, type UploadFailureStage } from '../api/uploads';
import { REPORTER_PRIVATE_PLAINTEXT, reporterPhotoFailureMessage } from '../api/reporterLocalMedia';
import { submitReportReal, submitReportSupplementReal, getOwnReportReal, getReporterProgressReal } from '../api/reporterApi';
import { uuidv4 } from '../utils/uuid';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { isTemporaryVerificationFailure, waitForReporterVerification } from './reporterVerification';
import { buildReportEvidenceLocation, locationSourceFor as sourceFor } from '../types/position';

export interface DraftPhoto {
  captureRole?: 'PRIMARY' | 'SECONDARY';
  vault?: MediaVaultReference;
  storagePolicy?: typeof REPORTER_PRIVATE_PLAINTEXT;
  uri: string;
  fileName: string;
  mediaType: string;
  capturedAt: string;
  photoLocation?: { latitude: number; longitude: number; accuracyMeters: number | null } | null;
  locationSource?: import('../types/position').ReportLocationSource;
  itemId?: string;
  /** Durable reservation written before the upload ledger row. */
  uploadReservationId?: string;
  /** Admission proof for NEW durable selections; never backfilled onto historical media. */
  sizeBytes?: number;
  checksumSha256?: string;
}

export interface ReporterDraft {
  capturePolicy?: typeof REPORTER_CAPTURE_POLICY;
  id: string;
  ownerId: string | null;
  provenance: { environment: string; session: string | null };
  commandKey: string;
  description: string;
  photos: DraftPhoto[];
  coords: { latitude: number; longitude: number; accuracyMeters: number | null } | null;
  targetReportId?: string;
  supplementRequestId?: string;
  ifMatch?: string;
  request?: CreateReporterReportRequestDto;
  resultReportId?: string;
  commandOutcome?: 'PREPARED' | 'UNKNOWN_OUTCOME' | 'REJECTED';
  rejection?: { status: 412; code: 'concurrency_conflict' } | { status: 409; code: 'reference_scope_conflict' };
  /** History write for a replacement is provisional until the active slot advances. */
  replacementSlot?: string;
  retired?: boolean;
  submitRequested: boolean;
}

type DraftInput = Pick<ReporterDraft, 'photos' | 'coords'> & { capturePolicy: typeof REPORTER_CAPTURE_POLICY } &
  Pick<Partial<ReporterDraft>, 'description' | 'targetReportId' | 'supplementRequestId' | 'ifMatch' | 'submitRequested'>;
type DraftDescriptionEdit = { descriptionOnly: string } & Pick<ReporterDraft, 'targetReportId' | 'supplementRequestId' | 'ifMatch'>;

type ReporterContext = ReturnType<typeof reporterContext>;
const draftKey = (context: ReporterContext) => context.draftStorageKey ?? `reporter-pending-v3:${context.partition}`;
export function isStartedReporterCommand(draft: ReporterDraft): boolean {
  return Boolean(draft.submitRequested || draft.request || draft.resultReportId || draft.commandOutcome || draft.photos.some(photo => photo.itemId));
}
const provenanceMatches = (draft: ReporterDraft, context: ReporterContext) => draft.ownerId === context.ownerId &&
  draft.provenance?.environment === context.environment && draft.provenance?.session === context.storageSession;
// Hold the native handle for the store lifetime. Serialize initialization and
// retry initialization failures on that handle; never delete/recreate the DB.
let draftDatabase: ReturnType<typeof openDatabase> | undefined;
let draftInitialization: Promise<ReturnType<typeof openDatabase>> | undefined;
async function draftDb() {
  const db = draftDatabase ?? (draftDatabase = openDatabase());
  if (!draftInitialization) {
    draftInitialization = initDatabase(db).then(() => db).catch(error => {
      draftInitialization = undefined;
      throw error;
    });
  }
  return draftInitialization;
}
async function persistDraft(draft: ReporterDraft, context: ReporterContext) {
  const db = await draftDb();
  assertReporterContext(context);
  await saveDraft(db, draftKey(context), 'reporter_pending_v1', draft as unknown as Record<string, unknown>);
}
let submission: Promise<string> | null = null;
let submissionOwner: string | null = null;
let draftMutation: Promise<unknown> = Promise.resolve();
function serializeDraft<T>(action: () => Promise<T>): Promise<T> {
  const next = draftMutation.catch(() => undefined).then(action);
  draftMutation = next;
  return next;
}
async function readPending(context: ReporterContext): Promise<ReporterDraft | null> {
  let phase = 'storage_open';
  try {
  const db = await draftDb();
  phase = 'draft_read';
  assertReporterContext(context);
  const draft = await getDraft<ReporterDraft>(db, draftKey(context)) ?? (context.draftStorageKey ? null
    : await getDraft<ReporterDraft>(db, `reporter-pending-v2:${context.partition}`));
  assertReporterContext(context);
  if (draft && !draft.retired && provenanceMatches(draft, context)) return draft;
  // Same device/environment is not ownership proof. No guest claim contract exists;
  // never read or rewrite guest/legacy rows on behalf of an authenticated account.
  return null;
  } catch (error) {
    // Only bounded diagnostic categories. Never log native messages, paths or payloads.
    const message = error instanceof Error ? error.message : '';
    const category = /locked|busy/i.test(message) ? 'storage_busy'
      : /prepareAsync|NullPointerException/i.test(message) ? 'native_statement'
      : /syntax|no such|column/i.test(message) ? 'storage_structure'
      : error instanceof SyntaxError ? 'draft_format' : 'storage_read_failed';
    console.warn(`[Reporter restore] ${phase}/${category}`);
    throw error;
  }
}

export const GUEST_DRAFT_NOTICE = 'Nháp khách được giữ riêng trên thiết bị, không tự chuyển vào tài khoản khi đăng nhập hoặc xác thực OTP. Chưa có cơ chế xác minh chủ sở hữu để gửi nháp đó.';

/** Bind screen callbacks to the render that initiated them, including delayed autosaves.
 * Token refresh may invalidate UI work conservatively; it never moves pending data. */
export function useReporterDraftScope() {
  useAuthStore(state => state);
  useUploadsStore(() => JSON.stringify(reporterContext()));
  const context = reporterContext();
  const mounted = useRef(true);
  const generation = useRef(0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; }; }, []);
  return {
    key: JSON.stringify(context),
    invalidate: () => { generation.current++; },
    capture: () => {
      const capturedGeneration = generation.current;
      return () => {
        if (!mounted.current || capturedGeneration !== generation.current) return false;
        try { assertReporterContext(context); return true; } catch { return false; }
      };
    },
  };
}

/** Safe Vietnamese messages; transport/server bodies may contain private implementation details. */
export function reporterFailureMessage(error: unknown): string {
  const e = error as { code?: string; stage?: string; status?: number; response?: { status?: number; data?: { code?: string } } };
  const status = e.response?.status ?? e.status;
  const code = e.response?.data?.code ?? e.code;
  if (code === 'reporter_capture_invalid') {
    const rawMsg = (error as { message?: unknown })?.message;
    if (typeof rawMsg === 'string' && rawMsg.trim()) return rawMsg;
    return 'Chỉ dùng tối đa 2 ảnh chụp trong lượt này; chụp lại ảnh chính với GPS từ 0 đến 60 m. Ảnh phụ không dùng GPS của ảnh khác.';
  }
  if (code === 'verification_timeout') return 'Máy chủ chưa xác minh xong ảnh trong thời gian theo dõi. Chưa gửi phản ánh; ảnh và lệnh vẫn được giữ. Bạn có thể kiểm tra lại sau.';
  if (code === 'submission_paused') return 'Lần gửi đã tạm dừng khi ứng dụng bị gián đoạn. Ảnh và nội dung đã được giữ. Khi có mạng, bấm nút gửi để tiếp tục kiểm tra và gửi.';
  if (e.stage === 'upload_put' && status === 403) return 'Đường tải ảnh bị từ chối hoặc đã hết hạn. Ảnh vẫn được giữ; thử lại để kiểm tra đường tải mới.';
  if (status === 401 || code === 'auth_unauthorized') return 'Vui lòng đăng nhập lại. Nháp và ảnh vẫn được giữ.';
  if (status === 403 || code === 'access_forbidden') return 'Tài khoản không có quyền gửi nháp này.';
  if (status === 412 || code === 'concurrency_conflict') return 'Phiên bản đã thay đổi. Nháp được giữ nguyên; cần kiểm tra trước khi gửi lại.';
  if (status === 428) return 'Thiếu điều kiện gửi. Nháp được giữ nguyên.';
  const admission = reporterPhotoFailureMessage(error);
  if (admission) return admission;
  if (UPLOAD_FAILURE_STAGES.includes(e.stage as UploadFailureStage)) return uploadFailureMessage(code ?? null, status, e.stage as UploadFailureStage);
  if (e.stage === 'readback') return 'Chưa đối soát được kết quả đã gửi. Nháp, ảnh và khóa lệnh vẫn được giữ; chưa xác nhận hoàn tất.';
  if (code === 'local_photo_read_failed') return 'Không đọc được ảnh cục bộ. Chưa xác định nguyên nhân; nháp và ảnh vẫn được giữ.';
  if ((e.stage === 'submitReport' || e.stage === 'submitSupplement') && code === 'source_not_ready')
    return 'Chưa xác nhận kết quả gửi. Nháp và khóa lệnh được giữ nguyên để đối soát.';
  if (code === 'source_not_ready') return 'Ảnh đang chờ xác minh. Chưa gửi phản ánh; ảnh và lệnh vẫn được giữ.';
  if (code === 'local_photo_missing') return 'Không đọc được ảnh cục bộ. Nháp vẫn còn; vui lòng chọn lại ảnh.';
  if (code === 'reporter_upload_binding_unknown') return 'Chưa xác định được ảnh thuộc lần gửi nào. Nháp và ảnh vẫn được giữ trên máy.';
  if (code === 'draft_locked') return 'Lần gửi trước chưa được xác nhận. Giữ nguyên nội dung và bấm gửi lại để kiểm tra.';
  if (status === 400 || status === 422) return 'Thông tin hoặc điều kiện gửi chưa hợp lệ. Nháp được giữ nguyên.';
  if (status === 409) return 'Yêu cầu xung đột với dữ liệu máy chủ. Nháp và khóa lệnh được giữ nguyên.';
  if (!status && ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(code ?? ''))
    return 'Chưa xác nhận kết quả gửi do kết nối bị gián đoạn. Nội dung và ảnh đã được giữ. Kiểm tra mạng rồi bấm nút gửi để đối soát và tiếp tục lần gửi trước.';
  if (status === 503) return 'Dịch vụ tạm thời không sẵn sàng. Chưa xác nhận kết quả; vui lòng thử lại.';
  return 'Chưa xác nhận kết quả gửi. Nháp được giữ nguyên; bấm gửi lại để kiểm tra với cùng khóa lệnh.';
}

export interface ReporterSubmissionProgress {
  phase: 'uploading' | 'verifying' | 'verified' | 'submitting' | 'readback';
  index: number;
  total: number;
  elapsedMs: number;
  uploadPercent?: number;
  photoPercentages?: Record<string, number>;
}
export function reporterProgressLabel(progress: ReporterSubmissionProgress): string {
  switch (progress.phase) {
    case 'uploading': return `Đang tải ảnh ${progress.index}/${progress.total}${progress.uploadPercent === undefined ? '…' : ` · ${progress.uploadPercent}%`}`;
    case 'verifying': return `Đang chờ máy chủ xác minh ảnh ${progress.index}/${progress.total} · ${Math.floor(progress.elapsedMs / 1000)} giây. Phản ánh chưa được gửi.`;
    case 'verified': return 'Ảnh đã xác minh. Đang chuẩn bị gửi…';
    case 'submitting': return 'Đang gửi phản ánh…';
    case 'readback': return 'Đang đối soát phản ánh đã gửi…';
  }
}
interface SubmissionOptions {
  draftId?: string;
  isCurrent?: () => boolean;
  onProgress?: (progress: ReporterSubmissionProgress) => void;
}

interface SupplementReview {
  voluntary?: boolean;
  draftId: string;
  reportId: string;
  requestId?: string;
  isCurrent: () => boolean;
}

interface ReporterSessionState {
  email: string | null;
  verifiedEmail: string | null;
  pendingReport: CreateReporterReportRequestDto | null;
  /** Id bản nháp đang chờ đăng nhập — dùng làm scope Idempotency-Key ổn định. */
  pendingDraftId: string | null;
  pendingDraft: ReporterDraft | null;
  restorePendingDraft: () => Promise<ReporterDraft | null>;
  restoreStartedCommand: () => Promise<ReporterDraft | null>;
  savePendingDraft: (input: DraftInput | DraftDescriptionEdit) => Promise<ReporterDraft>;
  bindPendingDraft: () => Promise<ReporterDraft | null>;
  submitPendingDraft: (options?: SubmissionOptions) => Promise<string>;
  renewSupplementDraft: (review?: SupplementReview) => Promise<ReporterDraft>;
  setEmail: (email: string) => void;
  markVerified: (email: string) => void;
  setPendingReport: (report: CreateReporterReportRequestDto | null, draftId?: string) => void;
  clearPendingReport: () => void;
  clearSession: () => void;
}

export const useReporterStore = create<ReporterSessionState>()(
  persist(
    (set, get) => ({
      email: null,
      verifiedEmail: null,
      pendingReport: null,
      pendingDraftId: null,
      pendingDraft: null,
      restorePendingDraft: () => {
        const context = reporterContext();
        return serializeDraft(async () => {
        const draft = await readPending(context);
        assertReporterContext(context);
        set({ pendingDraft: draft, pendingDraftId: draft?.id ?? null });
        return draft;
        });
      },
      restoreStartedCommand: async () => {
        const draft = await get().restorePendingDraft();
        if (draft && !isStartedReporterCommand(draft) && draft.capturePolicy !== REPORTER_CAPTURE_POLICY) {
          set({ pendingDraft: null, pendingDraftId: null });
          return null;
        }
        return draft;
      },
      savePendingDraft: (change) => {
        const context = reporterContext();
        return serializeDraft(async () => {
        assertReporterContext(context);
        const ownerId = context.ownerId;
        let previous = await readPending(context);
        assertReporterContext(context);
        if (submission) throw { code: 'draft_locked' };
        if (previous?.ownerId && previous.ownerId !== ownerId) throw { code: 'access_forbidden', status: 403 };
        // Preserve legacy unsent rows byte-for-byte before using the active pointer.
        if (previous && !isStartedReporterCommand(previous) && previous.capturePolicy !== REPORTER_CAPTURE_POLICY) {
          const db = await draftDb();
          assertReporterContext(context);
          await saveDraft(db, `reporter-unstarted-history-v1:${context.partition}:${previous.id}`, 'reporter_pending_v1', previous as unknown as Record<string, unknown>);
          assertReporterContext(context);
          previous = null;
        }
        const input: DraftInput = 'descriptionOnly' in change
          ? { description: change.descriptionOnly, targetReportId: change.targetReportId, supplementRequestId: change.supplementRequestId ?? previous?.supplementRequestId, ifMatch: change.ifMatch,
            photos: previous?.photos ?? [], coords: previous?.coords ?? null, capturePolicy: REPORTER_CAPTURE_POLICY }
          : change;
        const description = input.description ?? previous?.description ?? '';
        if (previous?.request || (previous && isStartedReporterCommand(previous))) {
          const same = previous.targetReportId === input.targetReportId &&
            (input.supplementRequestId === undefined || previous.supplementRequestId === input.supplementRequestId) &&
            JSON.stringify(previous.coords) === JSON.stringify(input.coords) && previous.description === description &&
            previous.photos.map(p => p.uri).join('\n') === input.photos.map(p => p.uri).join('\n');
          if (!same) throw { code: 'draft_locked' };
          return previous;
        }
        if (input.submitRequested && reportDescriptionError(description)) throw { code: 'validation_error', status: 400 };
        if (previous && input.targetReportId && previous.supplementRequestId !== input.supplementRequestId)
          throw { code: 'draft_locked' };
        if (input.capturePolicy !== REPORTER_CAPTURE_POLICY) throw {code:'reporter_capture_invalid'};
        const capturePolicy = input.capturePolicy;
        if (capturePolicy === REPORTER_CAPTURE_POLICY) {
          const requirePrimaryGps = !input.targetReportId || Boolean(input.supplementRequestId ?? previous?.supplementRequestId);
          const message = reporterCaptureError(input.photos, input.submitRequested, { requirePrimaryGps });
          if (message) throw {code:'reporter_capture_invalid', status: 400, message};
          // Retain removed/retaken media provenance; no file or historical row is deleted.
          if (previous?.capturePolicy && JSON.stringify(previous.photos) !== JSON.stringify(input.photos)) {
            const db = await draftDb(); assertReporterContext(context);
            await saveDraft(db, `reporter-capture-history-v1:${context.partition}:${previous.id}:${uuidv4()}`, 'reporter_capture_history_v1', previous as unknown as Record<string,unknown>);
            assertReporterContext(context);
          }
        }
        if (previous && previous.targetReportId !== input.targetReportId) throw { code: 'draft_locked' };
        const draft: ReporterDraft = {
          ...(capturePolicy ? {capturePolicy} : {}),
          id: previous?.id ?? uuidv4(), commandKey: previous?.commandKey ?? uuidv4(), ownerId: previous?.ownerId ?? ownerId,
          provenance: { environment: context.environment, session: context.storageSession },
          description, photos: input.photos.map(photo => {
            return input.submitRequested ? { ...photo, uploadReservationId: uuidv4() } : photo;
          }),
          coords: input.coords, targetReportId: input.targetReportId, supplementRequestId: input.supplementRequestId ?? previous?.supplementRequestId, ifMatch: input.ifMatch ?? previous?.ifMatch,
          submitRequested: input.submitRequested ?? previous?.submitRequested ?? false,
        };
        await persistDraft(draft, context);
        assertReporterContext(context);
        set({ pendingDraft: draft, pendingDraftId: draft.id });
        return draft;
        });
      },
      bindPendingDraft: () => {
        const context = reporterContext();
        return serializeDraft(async () => {
        assertReporterContext(context);
        if (!context.ownerId) throw { code: 'auth_unauthorized', status: 401 };
        const draft = await readPending(context);
        if (!draft) return null;
        assertReporterContext(context);
        // Compatibility entry point: restore an already-owned draft, never assign ownership.
        set({ pendingDraft: draft, pendingDraftId: draft.id });
        return draft;
        });
      },
      renewSupplementDraft: (review) => {
        const context = reporterContext();
        return serializeDraft(async () => {
          const assertCurrent = () => {
            assertReporterContext(context);
            if (review?.isCurrent() === false) throw { code: 'submission_paused' };
          };
          assertCurrent();
          if (!context.ownerId || submission) throw { code: 'draft_locked' };
          const old = await readPending(context);
          assertCurrent();
          if (!old?.targetReportId || (review && (review.draftId !== old.id || review.reportId !== old.targetReportId)))
            throw { code: 'draft_locked' };
          const provenRejection = old.request && !old.resultReportId && old.commandOutcome === 'REJECTED' &&
            old.rejection?.status === 412 && old.rejection.code === 'concurrency_conflict';
          const requestId = review?.requestId;
          const switchToRequest = Boolean(requestId && !old.supplementRequestId && (provenRejection || !isStartedReporterCommand(old)));
          if (!switchToRequest && (!provenRejection || old.supplementRequestId !== requestId))
            throw { code: 'draft_locked' };
          const found = await getOwnReportReal(old.targetReportId);
          assertCurrent();
          // Conservative append-only readback: any matching evidence may belong to
          // this command. Do not mint a second command when that lineage is ambiguous.
          const voluntary = review?.voluntary && !old.supplementRequestId && !requestId;
          if (found.report.id !== old.targetReportId ||
              (found.report.routingStatus !== 'UNASSIGNED' && !(voluntary && found.report.routingStatus === 'ASSIGNED')) || !found.etag ||
              !Array.isArray(found.report.evidence) ||
              (provenRejection && (!old.request?.evidence?.length || old.request.evidence.some(expected =>
                found.report.evidence.some(actual => actual.fileId === expected.fileId && actual.fileVersion === expected.fileVersion)))))
            throw { code: 'draft_locked' };
          const version = strongUploadETag(found.etag);
          if (provenRejection && version === strongUploadETag(old.ifMatch ?? '')) throw { code: 'draft_locked' };
          if (!voluntary) {
            const progress = await getReporterProgressReal(old.targetReportId);
            assertCurrent();
            if (progress.reportId !== old.targetReportId || progress.supplementRequest?.requestId !== requestId)
              throw { code: 'draft_locked' };
          }
          const db = await draftDb();
          assertCurrent();
          await saveDraft(db, `reporter-history-v1:${context.partition}:${old.id}`, 'reporter_pending_v1',
            { ...old, retired: true, replacementSlot: draftKey(context) } as unknown as Record<string, unknown>);
          assertCurrent();
          const next: ReporterDraft = { id: uuidv4(), commandKey: uuidv4(), ownerId: old.ownerId,
            provenance: { ...old.provenance }, description: switchToRequest ? '' : old.description,
            photos: requestId ? [] : old.photos.map(p => ({ ...p })), coords: requestId ? null : old.coords,
            targetReportId: old.targetReportId, supplementRequestId: requestId, ifMatch: version,
            ...(requestId && { capturePolicy: REPORTER_CAPTURE_POLICY }), submitRequested: !requestId };
          await persistDraft(next, context);
          assertCurrent();
          set({ pendingDraft: next, pendingDraftId: next.id });
          return next;
        });
      },
      submitPendingDraft: (options = {}) => {
        const context = reporterContext();
        const caller = context.ownerId;
        if (!caller) return Promise.reject({ code: 'auth_unauthorized', status: 401 });
        if (submission) return submissionOwner === JSON.stringify(context) ? submission : Promise.reject({ status: 401 });
        submissionOwner = JSON.stringify(context);
        // Latch interruption: coming back to foreground never resumes a mutation.
        let interrupted = AppState.currentState !== 'active';
        const lifecycle = AppState.addEventListener('change', state => { if (state !== 'active') interrupted = true; });
        const assertActive = () => {
          assertReporterContext(context);
          if (interrupted || options.isCurrent?.() === false) throw { code: 'submission_paused' };
        };
        const timing = { putBytes: 0, putMs: 0, uploadMs: 0, verificationObservedMs: 0, submitMs: 0, readbackMs: 0 };
        const progress = (phase: ReporterSubmissionProgress['phase'], index: number, total: number, elapsedMs = 0) => {
          assertActive(); options.onProgress?.({ phase, index, total, elapsedMs });
        };
        submission = (async () => {
          assertActive();
          const auth = useAuthStore.getState();
          if (!isReporterSession(auth)) throw { code: 'auth_unauthorized', status: 401 };
          let draft = await get().bindPendingDraft();
          assertActive();
          if (!draft || (!draft.request && draft.photos.length === 0)) throw { code: 'validation_error', status: 400 };
          if (options.draftId && options.draftId !== draft.id) throw { code: 'draft_locked' };
          const r4Supplement = Boolean(draft.supplementRequestId);
          const requiresPrimaryPin = !draft.targetReportId || r4Supplement;
          if (draft.resultReportId && !draft.request?.evidence?.length)
            throw { code: 'source_not_ready', stage: 'readback' };
          if (draft.capturePolicy === REPORTER_CAPTURE_POLICY && !draft.request && !draft.photos.some(p => p.itemId)) {
            const message = reporterCaptureError(draft.photos, true, { requirePrimaryGps: requiresPrimaryPin });
            if (message) throw { code: 'reporter_capture_invalid', status: 400, message };
          }
          if (requiresPrimaryPin && !draft.request && !draft.photos[0].itemId) {
            const primaryErr = validatePrimaryCaptureEvidence(draft.photos[0]);
            if (primaryErr) throw { code: 'reporter_capture_invalid', status: 400, message: primaryErr };
          }
          if (!draft.request && reportDescriptionError(draft.description)) throw { code: 'validation_error', status: 400 };
          if (!draft.resultReportId && draft.rejection?.code === 'reference_scope_conflict') throw draft.rejection;
          if (!draft.resultReportId && draft.commandOutcome === 'REJECTED') throw { status: 412, code: 'concurrency_conflict' };
          if (draft.targetReportId && r4Supplement && draft.request && !draft.resultReportId &&
              draft.commandOutcome !== 'PREPARED') {
            // A missing W09 can be the effect of this very command. Revalidate
            // ownership and lineage before asking BE for its guarded receipt.
            const found = await getOwnReportReal(draft.targetReportId);
            assertActive();
            if (found.report.id !== draft.targetReportId || !found.etag) throw { code: 'draft_locked' };
            const status = await getReporterProgressReal(draft.targetReportId);
            assertActive();
            const currentRequestId = status.supplementRequest?.requestId;
            if (status.reportId !== draft.targetReportId || (currentRequestId && currentRequestId !== draft.supplementRequestId) ||
                (!currentRequestId && strongUploadETag(found.etag) === strongUploadETag(draft.ifMatch ?? '')))
              throw { code: 'draft_locked' };
          }
          const assertOwner = () => assertReporterContext(context);
          assertOwner();
          const putDraft = async (next: ReporterDraft) => {
            assertOwner(); await persistDraft(next, context); assertOwner(); draft = next;
            set({ pendingDraft: next, pendingDraftId: next.id });
          };
          const queue = useUploadsStore.getState();
          if (!draft.request) await queue.hydrate(context.partition);
          assertOwner();
          if (requiresPrimaryPin && !draft.request && draft.photos[0].itemId) {
            const linkedPrimary = useUploadsStore.getState().items.find(p => p.id === draft!.photos[0].itemId);
            const primaryErr = validatePrimaryCaptureEvidence(
              linkedPrimary
                ? {
                    locationSource: linkedPrimary.locationSource,
                    location: {
                      latitude: linkedPrimary.latitude,
                      longitude: linkedPrimary.longitude,
                      accuracyMeters: linkedPrimary.accuracyMeters,
                    },
                  }
                : draft.photos[0],
            );
            if (primaryErr) throw { code: 'reporter_capture_invalid', status: 400, message: primaryErr };
          }
          for (let index = 0; index < draft.photos.length && !draft.request; index++) {
            assertActive();
            assertOwner();
            const photo = draft.photos[index];
            let id = photo.itemId;
            if (!id) {
              const existing = useUploadsStore.getState().items.find(item => item.id === photo.uploadReservationId);
              // A previous version did not reserve an ID. Never guess the origin
              // of a ledger row based only on a path that can be reused.
              if (!photo.uploadReservationId && useUploadsStore.getState().items.some(item =>
                item.partitionId === context.partition && item.uriLocal === photo.uri))
                throw { code: 'reporter_upload_binding_unknown' };
              id = existing?.id;
              if (!id) {
                let { sizeBytes, checksumSha256 } = photo;
                if (photo.storagePolicy !== REPORTER_PRIVATE_PLAINTEXT && !photo.vault) {
                  // Legacy plaintext may have no admission proof. Establish it before creating the ledger row.
                  let bytes: Uint8Array;
                  try {
                    bytes = await readReporterPhotoBytes(photo,()=>{try{assertOwner();return true;}catch{return false;}});
                  } catch (error) {
                    assertOwner();
                    if ((error as { stage?: string })?.stage === 'local_read') throw error;
                    throw { code: 'local_photo_read_failed', stage: 'local_read' };
                  }
                  assertOwner();
                  sizeBytes = bytes.length;
                  checksumSha256 = await sha256HexOfBytes(bytes);
                  assertOwner();
                  if ((photo.checksumSha256 && photo.checksumSha256 !== checksumSha256) ||
                      (photo.sizeBytes !== undefined && photo.sizeBytes !== sizeBytes)) throw { code: 'upload_bytes_changed', stage: 'local_read' };
                }
                if (sizeBytes === undefined || !Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_PHOTO_BYTES ||
                    !checksumSha256 || !/^[a-f0-9]{64}$/.test(checksumSha256)) throw { code: 'validation_error', status: 400 };
                // Explicit null on new photos must never inherit another photo's fix.
                const fix = photo.photoLocation === undefined ? draft.coords : photo.photoLocation;
                const location = buildReportEvidenceLocation(fix?.latitude, fix?.longitude, fix?.accuracyMeters);
                const reservedId = photo.uploadReservationId ?? uuidv4();
                if (!photo.uploadReservationId) {
                  await putDraft({ ...draft, photos: draft.photos.map((p, i) => i === index ? { ...p, uploadReservationId: reservedId } : p) });
                }
                assertActive();
                id = await queue.enqueuePhoto({ id: reservedId, partitionId: context.partition, uriLocal: photo.uri, fileName: photo.fileName, mediaType: photo.mediaType,
                  sizeBytes, checksumSha256, capturedAt: photo.capturedAt, vault: photo.vault, storagePolicy: photo.storagePolicy,
                  locationSource: location ? photo.locationSource ?? sourceFor(true) : 'UNKNOWN', ...location });
              }
            }
            const linked = useUploadsStore.getState().items.find(p => p.id === id);
            if (!linked || linked.partitionId !== context.partition || linked.uriLocal !== photo.uri ||
                linked.fileName !== photo.fileName || linked.mediaType !== photo.mediaType ||
                (photo.sizeBytes !== undefined && linked.sizeBytes !== photo.sizeBytes) ||
                (photo.checksumSha256 !== undefined && linked.checksumSha256 !== photo.checksumSha256) ||
                linked.storagePolicy !== photo.storagePolicy ||
                (linked.vault?.assetId !== photo.vault?.assetId)) throw { code: 'access_forbidden', status: 403 };
            if (!photo.itemId) await putDraft({ ...draft, photos: draft.photos.map((p, i) => i === index ? { ...p, itemId: id } : p) });
          }
          // Persist every photo binding serially before starting independent transfers.
          // Settle both workers before rejecting; no orphan worker may keep dispatching.
          const transferred = new Map<string, number>();
          const photoItems = draft.photos.map(photo => useUploadsStore.getState().items.find(item => item.id === photo.itemId));
          const totalBytes = photoItems.reduce((sum, item) => sum + (item?.sizeBytes ?? 0), 0);
          for (const item of photoItems) if (item) transferred.set(item.id, uploadedRatio(item) * item.sizeBytes);
          const uploadProgress = (index: number) => {
            assertActive();
            const loaded = [...transferred.values()].reduce((sum, value) => sum + value, 0);
            options.onProgress?.({ phase: 'uploading', index, total: draft!.photos.length, elapsedMs: 0,
              ...(totalBytes > 0 ? { uploadPercent: Math.floor(Math.min(1, loaded / totalBytes) * 100) } : {}),
              photoPercentages: Object.fromEntries(photoItems.filter(item => item && item.sizeBytes > 0).map(item =>
                [item!.id, Math.floor(Math.min(1, (transferred.get(item!.id) ?? 0) / item!.sizeBytes) * 100)])),
            });
          };
          for (let start = 0; start < draft.photos.length && !draft.request; start += 2) {
            const uploadStarted = Date.now();
            const batch = draft.photos.slice(start, start + 2);
            const results = await Promise.allSettled(batch.map(async (photo, offset) => {
              assertActive();
              uploadProgress(start + offset + 1);
              const id = photo.itemId!;
              await queue.advanceItem(id, 'explicit', assertActive, loaded => {
                transferred.set(id, loaded); uploadProgress(start + offset + 1);
              }, sample => {
                timing.putBytes += sample.putBytes;
                timing.putMs += sample.putMs;
              });
              assertActive();
              const item = useUploadsStore.getState().items.find(p => p.id === id);
              if (item?.lastErrorCode && !(item.lastErrorStage === 'upload_verify' &&
                  isTemporaryVerificationFailure(item.lastErrorCode, item.lastErrorStatus)))
                throw { code: item.lastErrorCode, stage: item.lastErrorStage, status: item.lastErrorStatus };
              if (!item?.fileId || !['VERIFIED', 'VERIFYING', 'COMPLETE_REQUESTED'].includes(item.mediaState)) throw { code: 'source_not_ready' };
            }));
            timing.uploadMs += Date.now() - uploadStarted;
            const failed = results.find(result => result.status === 'rejected');
            if (failed?.status === 'rejected') throw failed.reason;
          }
          // Upload all selected bytes before waiting; the server may verify them
          // independently. Every observation below is GET-only, with no replay.
          const verificationStarted = Date.now();
          try { for (let index = 0; index < draft.photos.length && !draft.request; index++) {
            const id = draft.photos[index].itemId!;
            const ready = () => {
              assertActive();
              const item = useUploadsStore.getState().items.find(p => p.id === id);
              if (!item || item.partitionId !== context.partition) throw { status: 403, code: 'access_forbidden' };
              if (item.lastErrorCode) {
                if (item.lastErrorStage === 'upload_verify' && item.mediaState !== 'FAILED' &&
                    isTemporaryVerificationFailure(item.lastErrorCode, item.lastErrorStatus)) return false;
                throw { code: item.lastErrorCode, stage: item.lastErrorStage, status: item.lastErrorStatus };
              }
              if (item.mediaState === 'FAILED') throw { code: 'upload_validation_failed', stage: 'upload_verify' };
              return item.mediaState === 'VERIFIED' && Boolean(item.fileId && item.verifiedVersion);
            };
            if (!ready()) await waitForReporterVerification({
              assertActive,
              onWaiting: elapsed => progress('verifying', index + 1, draft!.photos.length, elapsed),
              observe: async () => { await queue.advanceItem(id, 'observe', assertActive); return ready(); },
            });
          } } finally { timing.verificationObservedMs = Date.now() - verificationStarted; }
          progress('verified', draft.photos.length, draft.photos.length);
          if (!draft.request) {
            const evidence = draft.photos.map(photo => {
              const item = useUploadsStore.getState().items.find(p => p.id === photo.itemId)!;
              const location = buildReportEvidenceLocation(item.latitude, item.longitude, item.accuracyMeters);
              return { fileId: item.fileId!, fileVersion: item.verifiedVersion!, capturedAt: item.capturedAt,
                locationSource: location ? item.locationSource : 'UNKNOWN' as const, ...(location ? { location } : {}) };
            });
            if (requiresPrimaryPin) {
              const evErr = validatePrimaryEvidenceList(evidence);
              if (evErr) throw { code: 'reporter_capture_invalid', status: 400, message: evErr };
            }
            await putDraft({ ...draft, request: { description: draft.description, evidence },
              commandOutcome: 'PREPARED' });
          }
          assertOwner();
          if (!draft.resultReportId) {
            const firstDispatch = draft.commandOutcome === 'PREPARED';
            if (draft.commandOutcome !== 'UNKNOWN_OUTCOME') await putDraft({ ...draft, commandOutcome: 'UNKNOWN_OUTCOME' });
            let result;
            assertActive();
            progress('submitting', draft.photos.length, draft.photos.length);
            const submitStarted = Date.now();
            try {
              result = draft.targetReportId
                ? await submitReportSupplementReal(draft.targetReportId, draft.request!, draft.commandKey,
                  strongUploadETag(draft.ifMatch ?? ''))
                : await submitReportReal(draft.request!, draft.commandKey, { frozen: true });
            } catch (error) {
              assertOwner();
              const e = error as { status?: number; code?: string; response?: { status?: number; data?: { code?: string } } };
              const status = e.response?.status ?? e.status;
              const code = e.response?.data?.code ?? e.code;
              // An observed first rejection establishes the outcome. Rejections
              // during receipt replay cannot settle an earlier unknown attempt.
              if (draft.targetReportId && firstDispatch && status === 412 && code === 'concurrency_conflict')
                await putDraft({ ...draft, commandOutcome: 'REJECTED', rejection: { status: 412, code: 'concurrency_conflict' } });
              if (draft.targetReportId && status === 409 && code === 'reference_scope_conflict')
                await putDraft({ ...draft, commandOutcome: firstDispatch ? 'REJECTED' : 'UNKNOWN_OUTCOME',
                  rejection: { status: 409, code: 'reference_scope_conflict' } });
              throw { ...(error as object), stage: draft.targetReportId ? 'submitSupplement' : 'submitReport' };
            } finally { timing.submitMs = Date.now() - submitStarted; }
            if (draft.targetReportId && result.report.id !== draft.targetReportId) {
              // A response for another report cannot acknowledge this supplement.
              // Retain the original request/key as unknown for exact reconciliation.
              throw { code: 'source_not_ready', stage: 'submitSupplement' };
            }
            await putDraft({ ...draft, resultReportId: result.report.id });
          }
          assertOwner();
          let found;
          assertActive();
          progress('readback', draft.photos.length, draft.photos.length);
          const readbackStarted = Date.now();
          try { found = await getOwnReportReal(draft.resultReportId!); }
          catch (error) { assertOwner(); throw { ...(error as object), stage: 'readback' }; }
          finally { timing.readbackMs = Date.now() - readbackStarted; }
          assertOwner();
          if ((draft.targetReportId && draft.resultReportId !== draft.targetReportId) ||
            found.report.id !== draft.resultReportId || !draft.request?.evidence?.length || !draft.request.evidence.every(expected =>
            found.report.evidence.some(actual => actual.fileId === expected.fileId && actual.fileVersion === expected.fileVersion))) {
            throw { code: 'source_not_ready', stage: 'readback' };
          }
          const reportId = found.report.id;
          const db = await draftDb();
          assertOwner();
          // Keep the receipt, command, evidence and original key for reconciliation.
          // Archive before retiring the active pointer; a failed write remains retryable.
          const retired = { ...draft, retired: true };
          await saveDraft(db, `reporter-history-v1:${context.partition}:${draft.id}`, 'reporter_pending_v1', retired as unknown as Record<string, unknown>);
          assertOwner();
          await persistDraft(retired, context);
          assertOwner();
          set({ pendingDraft: null, pendingDraftId: null, pendingReport: null });
          return reportId;
        })().finally(() => {
          lifecycle.remove();
          // Durations only: no actor, file, payload, GPS, credentials or URL.
          console.info('[Reporter timing]', JSON.stringify(timing));
          submission = null; submissionOwner = null;
        });
        return submission;
      },
      setEmail: (email) => set({ email }),
      markVerified: (email) => set({ email, verifiedEmail: email }),
      setPendingReport: (report, draftId) =>
        set({ pendingReport: report, pendingDraftId: report ? draftId ?? null : null }),
      clearPendingReport: () => set({ pendingReport: null, pendingDraftId: null }),
      clearSession: () =>
        set({ email: null, verifiedEmail: null, pendingReport: null, pendingDraftId: null, pendingDraft: null }),
    }),
    {
      name: 'reporter-session',
      storage: appStorage,
      partialize: (state) => ({
        email: state.email,
        verifiedEmail: state.verifiedEmail,
      }),
    },
  ),
);

useAuthStore.subscribe?.((state, previous) => {
  if (state.user?.id !== previous.user?.id || state.token !== previous.token || !isReporterSession(state)) {
    useReporterStore.setState({ pendingDraft: null, pendingDraftId: null, pendingReport: null });
  }
});
