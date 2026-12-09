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
  if (message === 'BLOCKED_NATIVE' || message?.startsWith('offline_device_') ||
      message === 'offline_registration_reconciliation_required') return 'device';
  return 'failed';
}

export function retrySignedRecovery(failure: RecoveryFailure): boolean {
  return ['offline','timeout','unavailable'].includes(failure);
}
