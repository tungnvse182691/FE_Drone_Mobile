import type { FieldSubmissionViewFact, FieldTaskHistory, FieldTaskViewFact } from '../api/crewApi';

/** Display only: task state remains the authority for all actions. */
export function currentFieldSupplementReason(task: FieldTaskViewFact, submission: FieldSubmissionViewFact | null, history: FieldTaskHistory): string | null {
  if (task.status !== 'SupplementRequired' || task.repairContext || !task.assignmentId || !submission ||
      submission.taskId !== task.id || submission.id !== task.latestSubmissionId) return null;
  const received = Date.parse(submission.serverReceivedAt);
  if (!Number.isFinite(received)) return null;
  // History has no submissionId. Bind by assignment and the latest lifecycle
  // event after this immutable submission; never reuse an older review reason.
  const events = history.events.filter(event => event.assignmentId === task.assignmentId &&
    ['SUBMITTED', 'SUPPLEMENT', 'REVIEWED', 'REASSIGNED', 'RELEASED', 'CANCELLED'].includes(event.kind) &&
    Date.parse(event.occurredAt) > received).sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
  const latest = events[0];
  if (!latest || latest.kind !== 'SUPPLEMENT' ||
      (events[1] && Date.parse(events[1].occurredAt) === Date.parse(latest.occurredAt))) return null;
  return typeof latest.reason === 'string' ? latest.reason.trim() || null : null;
}
