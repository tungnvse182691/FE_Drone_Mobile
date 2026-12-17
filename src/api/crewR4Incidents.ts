import { offlineGuid } from './crewOfflineProtocol';
import type { CrewR4WorkSubmission } from './crewR4SubmissionJournal';
import {
  crewGpsDistanceMeters,
  isCrewR4GpsAccurate,
  type CrewR4Incident,
  type M05CrewTaskBundleResponse,
  type M07IncidentReportRequest,
  type M07IncidentVerificationRequest,
  type M07ResultEntry,
  type M08ProgressResponse,
} from './crewTaskR4Api';

export function isCrewR4IncidentOpen(incident: CrewR4Incident): boolean {
  return incident.state !== 'CONCLUDED' && incident.state !== 'RECOVERED';
}

export function canCrewR4SubmitIncidentVerification(incident: CrewR4Incident): boolean {
  const point = incident.point;
  return incident.state === 'VERIFY_REQUIRED' && !!incident.verificationAttemptId &&
    Array.isArray(incident.actions) && incident.actions.includes('SUBMIT_VERIFICATION') &&
    Number.isFinite(Date.parse(incident.requestedAt ?? '')) && !!point &&
    isCrewR4GpsAccurate({ ...point, accuracyMeters: 0 });
}

function subMillisecondTicks(timestamp: string | null | undefined): number {
  const fraction = timestamp?.match(/\.(\d{1,7})(?:Z|[+-]\d{2}:\d{2})$/)?.[1];
  return Number(fraction?.padEnd(7, '0').slice(3) ?? 0);
}

export function crewR4CurrentConditionError(
  incident: CrewR4Incident,
  capture: { latitude: number; longitude: number; accuracyMeters: number | null; capturedAt: string } | null | undefined,
  nowMs = Date.now(),
): string | null {
  if (!canCrewR4SubmitIncidentVerification(incident) || !incident.point) return 'incident_state_conflict';
  const at = Date.parse(capture?.capturedAt ?? '');
  const requestedAt = Date.parse(incident.requestedAt ?? '');
  const subMillisecond = subMillisecondTicks(capture?.capturedAt);
  if (!Number.isFinite(at) || at < requestedAt || at > nowMs ||
    (at === requestedAt && subMillisecond < subMillisecondTicks(incident.requestedAt)) || (at === nowMs && subMillisecond > 0)) {
    return 'crew_capture_time_invalid';
  }
  if (!isCrewR4GpsAccurate(capture) ||
    crewGpsDistanceMeters(capture, { ...incident.point, accuracyMeters: 0 }) - 60 > 0.000_000_1) return 'gps_invalid';
  return null;
}

function matchesCrewR4Progress(bundle: M05CrewTaskBundleResponse, progress: M08ProgressResponse) {
  return progress.taskId === bundle.task.taskId && progress.assignmentId === bundle.task.assignmentId &&
    progress.round === bundle.round && Array.isArray(progress.incidents);
}

function sameUniqueIds(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && new Set(a).size === a.length && new Set(b).size === b.length &&
    a.every(id => b.includes(id));
}

export function hasCrewR4AcceptedResult(progress: M08ProgressResponse, clientResultId: string): boolean {
  return progress.batches.some(batch => batch.receipts.some(receipt =>
    receipt.clientResultId === clientResultId && receipt.status === 'ACCEPTED'));
}

function sameResultSource(incident: CrewR4Incident, entry: M07ResultEntry) {
  const sameDefect = (incident.defectId ?? null) === (entry.defectId ?? null);
  // PM can assign a server defect to an originally local defect when concluding the incident.
  const resolvedLocalDefect = incident.state === 'CONCLUDED' && entry.defectId == null &&
    !!entry.localDefectId && !!incident.defectId;
  return incident.clientResultId === entry.clientResultId && (sameDefect || resolvedLocalDefect) &&
    (incident.localDefectId ?? null) === (entry.localDefectId ?? null) &&
    (incident.verificationTargetId ?? null) === (entry.verificationTargetId ?? null) && incident.code === entry.code;
}

/** M08 for the current assignment and round is the authority for a concluded Fast Track row. */
export function crewR4IncidentResolvesEntry(progress: M08ProgressResponse, entry: M07ResultEntry, kind: string): boolean {
  if (entry.kind !== 'FAST_TRACK' || !entry.code) return false;
  const matches = progress.incidents?.filter(incident => sameResultSource(incident, entry));
  if (matches?.length !== 1) return false;
  const [incident] = matches;
  return !!incident.incidentId && incident.state === 'CONCLUDED' && incident.rejectionCode === 'photo_set_incomplete' &&
    (kind === 'NORMAL' || (['SURVEY', 'MEASURE', 'FIELD'].includes(kind) && progress.receivedIds.includes(incident.incidentId)));
}

/** The server permits the original Fast Track row to recover while this incident is open. */
export function crewR4IncidentAllowsOriginal(progress: M08ProgressResponse, entry: M07ResultEntry): boolean {
  if (entry.kind !== 'FAST_TRACK') return false;
  const matches = progress.incidents?.filter(incident => sameResultSource(incident, entry));
  return matches?.length === 1 && isCrewR4IncidentOpen(matches[0]) &&
    matches[0].rejectionCode === 'photo_set_incomplete';
}

/** Finds the server-rejected original Fast Track row. The caller must establish irrecoverable file loss. */
export function findCrewR4IncidentCandidate({ bundle, progress, submission, lockedBeforeCaptureIds, repairCompletedAt }: {
  bundle: M05CrewTaskBundleResponse;
  progress: M08ProgressResponse;
  submission: CrewR4WorkSubmission;
  lockedBeforeCaptureIds: readonly string[];
  repairCompletedAt: string | null | undefined;
}): { batchId: string; entry: M07ResultEntry } | null {
  if (!matchesCrewR4Progress(bundle, progress) || progress.submitted || !Number.isFinite(Date.parse(repairCompletedAt ?? '')) ||
    lockedBeforeCaptureIds.length < 3 || lockedBeforeCaptureIds.length > 5) return null;
  const { assignmentId, revisionId } = bundle.task;
  const { snapshotId, timeAnchorId, deviceId } = bundle;
  for (const { request } of [...(submission.attempts ?? [])].reverse()) {
    if (request.assignmentId !== assignmentId || request.snapshotId !== snapshotId || request.deviceId !== deviceId ||
      request.revisionId !== revisionId || request.timeAnchorId !== timeAnchorId) continue;
    const batches = progress.batches.filter(batch => batch.batchId === request.batchId);
    if (batches.length !== 1) continue;
    const candidates = request.entries.filter(entry => entry.kind === 'FAST_TRACK' && !!entry.code && entry.code !== 'REPAIR_PATCH' &&
      sameUniqueIds((entry.before ?? []).map(photo => photo.captureOriginId), lockedBeforeCaptureIds) &&
      !progress.incidents?.some(incident => incident.clientResultId === entry.clientResultId ||
        (incident.state !== 'RECOVERED' && ((!!entry.defectId && incident.defectId === entry.defectId) ||
          (!!entry.localDefectId && incident.localDefectId === entry.localDefectId) ||
          (!!entry.verificationTargetId && incident.verificationTargetId === entry.verificationTargetId)))) &&
      !hasCrewR4AcceptedResult(progress, entry.clientResultId) &&
      !submission.receipts?.some(receipt => receipt.clientResultId === entry.clientResultId && receipt.status === 'ACCEPTED'));
    if (candidates.length !== 1) continue;
    const [entry] = candidates;
    const receipts = batches[0].receipts.filter(receipt => receipt.clientResultId === entry.clientResultId);
    if (receipts.length === 1 && receipts[0].status === 'REJECTED' && receipts[0].code === 'photo_set_incomplete' &&
      receipts[0].recoveryAction === 'CHECK_BEFORE_SOURCE') return { batchId: request.batchId, entry };
  }
  return null;
}

export function readCrewR4ReportedIncident(
  progress: M08ProgressResponse,
  request: M07IncidentReportRequest,
  entry: M07ResultEntry,
): CrewR4Incident | null {
  if (progress.assignmentId !== request.assignmentId || progress.round !== request.round ||
    request.clientResultId !== entry.clientResultId) return null;
  const matches = progress.incidents?.filter(incident => sameResultSource(incident, entry) &&
    incident.reason === request.reason && incident.rejectionCode === 'photo_set_incomplete');
  return matches?.length === 1 ? matches[0] : null;
}

export function readCrewR4IncidentVerification(
  progress: M08ProgressResponse,
  incidentId: string,
  request: M07IncidentVerificationRequest,
): CrewR4Incident | null {
  if (progress.assignmentId !== request.assignmentId) return null;
  const matches = progress.incidents?.filter(incident => incident.incidentId === incidentId &&
    incident.verificationAttemptId === request.verificationAttemptId &&
    (incident.state === 'REVIEW_REQUIRED' || incident.state === 'CONCLUDED' || incident.state === 'RECOVERED') &&
    sameUniqueIds(incident.conditionEvidence.map(evidence => evidence.fileId), request.photos.map(photo => photo.fileId)));
  return matches?.length === 1 ? matches[0] : null;
}

export interface CrewR4BeforeLockScope {
  projectId: string;
  taskId: string;
  assignmentId: string;
  crewId: string;
  deviceRegistrationId: string;
  deviceId: string;
  snapshotId: string;
  revisionId: string;
  timeAnchorId: string;
  round: number;
  clientResultId: string;
  defectId?: string | null;
  localDefectId?: string | null;
  verificationTargetId?: string | null;
}

export interface CrewR4BeforeLockCapture {
  originId: string;
  captureOriginId: string;
  signedPayloadSha256: string;
}

export function canonicalCrewR4BeforeLock(
  scope: CrewR4BeforeLockScope,
  lockedAt: string,
  captures: readonly CrewR4BeforeLockCapture[],
): string {
  const fraction = lockedAt.match(/\.(\d{1,7})(?:Z|[+-]\d{2}:\d{2})$/)?.[1];
  const utc = new Date(lockedAt);
  if (!Number.isInteger(scope.round) || scope.round < 1 || !Number.isFinite(utc.getTime()) ||
    captures.length < 3 || captures.length > 5) throw Error('incident_lock_invalid');
  const canonicalCaptures = captures.map(capture => {
    if (!/^[a-f0-9]{64}$/.test(capture.signedPayloadSha256)) throw Error('incident_lock_invalid');
    return {
      originId: offlineGuid(capture.originId),
      captureOriginId: offlineGuid(capture.captureOriginId),
      signedPayloadSha256: capture.signedPayloadSha256,
    };
  }).sort((a, b) => a.captureOriginId < b.captureOriginId ? -1 : a.captureOriginId > b.captureOriginId ? 1 : 0);
  if (new Set(canonicalCaptures.map(capture => capture.originId)).size !== captures.length ||
    new Set(canonicalCaptures.map(capture => capture.captureOriginId)).size !== captures.length) throw Error('incident_lock_invalid');
  return JSON.stringify({
    purpose: 'roadguard.crew-task.before-lock.v1',
    scope: {
      projectId: offlineGuid(scope.projectId),
      taskId: offlineGuid(scope.taskId),
      assignmentId: offlineGuid(scope.assignmentId),
      crewId: offlineGuid(scope.crewId),
      deviceRegistrationId: offlineGuid(scope.deviceRegistrationId),
      deviceId: offlineGuid(scope.deviceId),
      snapshotId: offlineGuid(scope.snapshotId),
      revisionId: offlineGuid(scope.revisionId),
      timeAnchorId: offlineGuid(scope.timeAnchorId),
      round: scope.round,
      clientResultId: offlineGuid(scope.clientResultId),
      defectId: scope.defectId == null ? null : offlineGuid(scope.defectId),
      localDefectId: scope.localDefectId == null ? null : offlineGuid(scope.localDefectId),
      verificationTargetId: scope.verificationTargetId == null ? null : offlineGuid(scope.verificationTargetId),
    },
    lockedAt: utc.toISOString().slice(0, -1) + (fraction?.padEnd(7, '0').slice(3) ?? '0000') + 'Z',
    captures: canonicalCaptures,
  });
}
