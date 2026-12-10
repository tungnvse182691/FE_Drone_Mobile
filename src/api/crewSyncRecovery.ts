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
    message?: string; nativeBlock?: unknown; code?: string; response?: {status?: number}; uploadStage?: string;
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
      (response?.status===409&&(response as {data?:{code?:string}}).data?.code==='idempotency_key_reused'))
    return {reason: 'evidence_restart_conflict', summary: 'Chưa đối chiếu được lượt tải ảnh. Ảnh gốc và hồ sơ đã ký vẫn được giữ để kiểm tra.'};
  if (signedEvidenceUploadFailure(error))
    return {reason: 'evidence_upload_closed', summary: 'Phiên tải ảnh đã thất bại và không thể gửi lại từ ứng dụng. Ảnh và gói đã ký vẫn được giữ để người phụ trách kiểm tra.'};
  if (message === 'field_upload_failed')
    return {reason: 'evidence_failed', summary: 'Máy chủ không xác minh được ảnh. Ảnh và phiên tải được giữ để kiểm tra.'};
  if (message === 'crew_session_changed' || message === 'offline_session_changed' || message === 'field_session_changed' || code === 'auth_session_changed')
    return {reason: 'session_changed', summary: 'Phiên đăng nhập đã thay đổi. Khôi phục đúng tài khoản để tiếp tục với hồ sơ đã lưu.'};
  if (!response?.status && ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(code ?? '') && uploadStage !== 'upload_put')
    return {reason: 'connection', summary: 'Chưa kết nối được máy chủ để đồng bộ. Kiểm tra kết nối rồi thử lại với hồ sơ đã lưu.'};
  return null;
}
