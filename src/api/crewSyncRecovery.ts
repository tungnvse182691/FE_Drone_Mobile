import type { QueueIdentity } from '../offline/upload-queue';
import { isCrewResourceId } from './crewApi';
import { sameOfflinePartition, type OfflineJournalRecord } from './crewOfflineJournal';
import { reconcileDeviceSessionForProject } from './crewOfflinePreparation';
import { readOfflineResource, validateDevice, type DeviceRegistration } from './crewOfflineWorkflow';
import { crewReadGuard } from './crewSafetyWorkflow';

export type SignedRecoveryTarget = {
  projectId: string;
  registrationId: string;
  deviceId: string;
  taskId: string;
};

export function signedRecoveryTarget(record: OfflineJournalRecord, owner: QueueIdentity): SignedRecoveryTarget | null {
  const {projectId, proof} = record;
  if (proof.kind !== 'signed-field-batch' || !sameOfflinePartition(record.identity, owner) ||
      !isCrewResourceId(projectId) || !isCrewResourceId(proof.registrationId) || !isCrewResourceId(proof.deviceId) ||
      record.path !== `/projects/${projectId}/offline/sync`) return null;
  try {
    const taskId: unknown = JSON.parse(record.body).operations?.[0]?.taskId;
    if (!isCrewResourceId(taskId)) return null;
    return {projectId, registrationId:proof.registrationId, deviceId:proof.deviceId, taskId};
  } catch {
    return null;
  }
}

export const recoveryRegistrationKey = (project: string, registration: unknown) => JSON.stringify([project,registration]);

/** Preflight only. API-130 and its admission checks remain on the explicit send path. */
export async function checkSignedQueueRecovery(owner: QueueIdentity, target: SignedRecoveryTarget, confirmSession: boolean, signal: AbortSignal) {
  const {projectId, registrationId, deviceId, taskId} = target;
  crewReadGuard(owner);
  const registration = confirmSession
    ? await reconcileDeviceSessionForProject(owner, projectId, taskId, registrationId, signal, deviceId)
    : await readOfflineResource<DeviceRegistration>(owner, projectId, 'devices', registrationId, signal);
  crewReadGuard(owner);
  if (signal.aborted) throw Error('offline_recovery_cancelled');
  validateDevice(registration, owner, registrationId, deviceId);
  if (registration.projectId !== projectId) throw Error('offline_device_source_mismatch');
}

export type RecoveryFailure = 'offline' | 'timeout' | 'unavailable' | 'session' | 'forbidden' | 'device' | 'failed';

export function signedRecoveryFailure(error: unknown): RecoveryFailure {
  const {code, message, response} = (error ?? {}) as {code?:string; message?:string; response?:{status?:number}};
  const status = response?.status;
  if (code === 'ERR_NETWORK' && !status) return 'offline';
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || status === 408) return 'timeout';
  if (status === 429 || (status !== undefined && status >= 500)) return 'unavailable';
  if (status === 401 || message === 'crew_session_changed' || code === 'auth_session_changed') return 'session';
  if (status === 403 || status === 404) return 'forbidden';
  if (message === 'BLOCKED_NATIVE' || message === 'KEY_LOSS_RECOVERY_REQUIRED' || message?.startsWith('offline_device_') ||
      message === 'offline_registration_reconciliation_required') return 'device';
  return 'failed';
}

export function retrySignedRecovery(failure: RecoveryFailure): boolean {
  return ['offline','timeout','unavailable'].includes(failure);
}

// Map only known local errors. Server messages, signed URLs and native
// exception details are never passed to the UI or written to the console.
export function signedEvidenceUploadFailure(error: unknown): {uploadIds:string[]} | null {
  const {message,uploadIds} = (error??{}) as {message?:string;uploadIds?:unknown};
  if(message!=='offline_evidence_upload_failed'||!Array.isArray(uploadIds))return null;
  return {uploadIds:uploadIds.filter(isCrewResourceId)};
}

export function signedSyncLocalFailure(error: unknown) {
  const {message, nativeBlock, code, response, uploadStage} = (error ?? {}) as {
    message?: string; nativeBlock?: unknown; code?: string; response?: {status?: number; data?: {code?: unknown}}; uploadStage?: string;
  };
  if (message === 'KEY_LOSS_RECOVERY_REQUIRED')
    return {reason: 'key_lost', summary: 'Không tìm thấy khóa đã dùng cho hồ sơ này. Giữ nguyên gói đã ký và liên hệ người phụ trách.'};
  if (message === 'BLOCKED_NATIVE') {
    if (nativeBlock === 'MODULE_UNAVAILABLE')
      return {reason: 'native_unavailable', summary: 'Bản ứng dụng này chưa có chức năng ký ngoại tuyến. Giữ nguyên hồ sơ và kiểm tra bản cài đặt.'};
    if (nativeBlock === 'ANDROID_UNSUPPORTED' || nativeBlock === 'NATIVE_ACCEPTANCE_PENDING')
      return {reason: 'native_unsupported', summary: 'Thiết bị chưa đáp ứng điều kiện ký ngoại tuyến. Hồ sơ vẫn được giữ trên máy.'};
    return {reason: 'native_not_ready', summary: 'Không dùng được khóa ngoại tuyến trên thiết bị. Hãy mở khóa điện thoại rồi thử lại trên máy đã ký hồ sơ.'};
  }
  if (message === 'offline_admission_source_mismatch' || message === 'field_signed_capture_locked' ||
      message === 'field_checksum_mismatch' || message === 'field_file_not_verified')
    return {reason: 'evidence_mismatch', summary: 'Chưa đối chiếu được ảnh đã lưu với hồ sơ đã ký. Giữ nguyên ảnh và gói để người phụ trách kiểm tra.'};
  if (message === 'field_verification_pending')
    return {reason: 'evidence_pending', summary: 'Máy chủ vẫn đang xác minh ảnh. Chờ một lúc rồi tiếp tục gửi hồ sơ.'};
  if (message === 'repair_claim_readback_invalid')
    return {reason: 'closeout_readback_mismatch', summary: 'Biên nhận hồ sơ và ảnh trên máy chủ chưa khớp. Hồ sơ đã ký vẫn được giữ để đối soát.'};
  if (message === 'offline_evidence_restart_expired')
    return {reason: 'evidence_restart_expired', summary: 'Đã hết thời hạn gửi lại ảnh. Ảnh gốc và hồ sơ đã ký vẫn được giữ trên thiết bị.'};
  if (message === 'offline_evidence_restart_unavailable')
    return {reason: 'evidence_restart_unavailable', summary: 'Máy chủ chưa cho phép phục hồi lượt tải ảnh này. Ảnh và hồ sơ vẫn được giữ để người phụ trách kiểm tra.'};
  if (message === 'offline_evidence_restart_conflict' || message === 'offline_evidence_restart_receipt_invalid' ||
      (response?.status===409&&response.data?.code==='idempotency_key_reused'))
    return {reason: 'evidence_restart_conflict', summary: 'Chưa đối chiếu được lượt tải ảnh. Ảnh gốc và hồ sơ đã ký vẫn được giữ để kiểm tra.'};
  if (signedEvidenceUploadFailure(error))
    return {reason: 'evidence_upload_closed', summary: 'Phiên tải ảnh đã thất bại và không thể gửi lại từ ứng dụng. Ảnh và gói đã ký vẫn được giữ để người phụ trách kiểm tra.'};
  if (message === 'field_upload_failed')
    return {reason: 'evidence_failed', summary: 'Máy chủ không xác minh được ảnh. Ảnh và phiên tải được giữ để kiểm tra.'};
  if (message === 'crew_session_changed' || message === 'offline_session_changed' || message === 'field_session_changed' || message === 'repair_session_changed' || code === 'auth_session_changed')
    return {reason: 'session_changed', summary: 'Phiên đăng nhập đã thay đổi. Khôi phục đúng tài khoản để tiếp tục với hồ sơ đã lưu.'};
  if (!response?.status && ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(code ?? '') && uploadStage !== 'upload_put')
    return {reason: 'connection', summary: 'Chưa kết nối được máy chủ để đồng bộ. Kiểm tra kết nối rồi thử lại với hồ sơ đã lưu.'};
  switch (message) {
    case 'repair_busy':
      return {reason: 'busy', summary: 'Hồ sơ đang được xử lý. Không cần bấm gửi lại.'};
    case 'offline_repair_pending_reconciliation':
    case 'repair_reconciliation_pending':
      return {reason: 'reconciliation_pending', summary: 'Hồ sơ đang chờ đối soát lần gửi trước. Vui lòng kiểm tra lại kết quả.'};
    case 'offline_batch_source_changed':
    case 'offline_batch_source_phase_invalid':
    case 'offline_origin_source_invalid':
      return {reason: 'batch_source_changed', summary: 'Gói đã lưu không khớp với lần gửi này. Tải lại hàng đợi để kiểm tra.'};
    case 'offline_batch_receipt_required':
    case 'offline_batch_receipt_invalid':
      return {reason: 'batch_receipt_invalid', summary: 'Chưa có biên nhận hợp lệ cho gói đã ký. Hãy đối soát lại.'};
    case 'offline_batch_readback_mismatch':
      return {reason: 'batch_readback_mismatch', summary: 'Kết quả đọc lại chưa khớp với gói đã gửi. Hãy đối soát lại.'};
    case 'offline_origin_readback_mismatch':
    case 'field_readback_mismatch':
      return {reason: 'origin_readback_mismatch', summary: 'Biên nhận của một thao tác chưa khớp với hồ sơ. Hãy đối soát lại.'};
    case 'offline_journal_cas_failed':
      return {reason:'journal_changed',summary:'Hồ sơ trên máy đã thay đổi trong lúc đồng bộ. Tải lại hàng đợi để xem kết quả mới nhất.'};
    case 'offline_checkpoint_conflict':
      return {reason:'checkpoint_conflict',summary:'Biên nhận mới không khớp với kết quả đã lưu. Giữ hồ sơ để đối soát.'};
    case 'offline_checkpoint_invalid':
    case 'offline_terminal_checkpoint_invalid':
      return {reason: 'checkpoint_invalid', summary: 'Không thể ghi nhận kết quả đối soát trên máy. Giữ hồ sơ để kiểm tra.'};
  }
  // Preserve fieldErrorMessage's upload and reassignment guidance.
  const status = response?.status;
  if (uploadStage || !status || response?.data?.code === 'field_assignment_reassigned' ||
      response?.data?.code === 'upload_session_not_uploadable') return null;
  if (status === 409 && response?.data?.code === 'offline_admission_proof_unavailable')
    return {reason: 'admission_proof_unavailable', summary: 'Máy chủ chưa cung cấp đủ dữ liệu đối soát từng thao tác. Giữ gói đã ký để kiểm tra.'};
  switch (status) {
    case 400: return {reason: 'invalid_request', summary: 'Máy chủ không chấp nhận dữ liệu yêu cầu. Giữ hồ sơ để kiểm tra.'};
    case 401: return {reason: 'session_expired', summary: 'Phiên đăng nhập đã hết hạn. Đăng nhập lại đúng tài khoản để tiếp tục.'};
    case 403: return {reason: 'forbidden', summary: 'Không đủ quyền truy cập hồ sơ. Kiểm tra lại phân công.'};
    case 404: return {reason: 'not_found', summary: 'Chưa tìm thấy dữ liệu trên máy chủ. Giữ hồ sơ và đối soát lại.'};
    case 408: return {reason: 'timeout', summary: 'Máy chủ phản hồi quá hạn. Hãy đối soát lại hồ sơ đã lưu.'};
    case 409: return {reason: 'conflict', summary: 'Dữ liệu đang có xung đột. Tải lại và đối soát hồ sơ đã lưu.'};
    case 412: return {reason: 'version_changed', summary: 'Phiên bản dữ liệu đã thay đổi. Tải lại và đối soát hồ sơ đã lưu.'};
    case 428: return {reason: 'precondition_required', summary: 'Yêu cầu thiếu điều kiện bắt buộc. Giữ hồ sơ để kiểm tra.'};
    case 429: return {reason: 'rate_limited', summary: 'Máy chủ đang giới hạn lượt yêu cầu. Chờ một lúc rồi đối soát lại.'};
  }
  if (status >= 500 && status < 600)
    return {reason: 'service_unavailable', summary: 'Dịch vụ đồng bộ tạm thời gặp lỗi. Chờ một lúc rồi đối soát lại.'};
  return null;
}
