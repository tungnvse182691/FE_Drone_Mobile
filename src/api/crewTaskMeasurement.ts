import type { FieldTaskViewFact } from './crewApi';
import { assertMeasurementBinding } from './crewFieldPointParent';
import { checkFieldPointSession } from './crewFieldPointOnline';
import { readAssignedCrewInspectionTask } from './crewInspectionTaskRead';
import { loadFieldDraft, newFieldDraft, openFieldRuntime, type FieldDraft, type FieldRuntime } from './crewFieldDraft';
import type { QueueIdentity } from '../offline/upload-queue';

// Local provenance only. Never include it in a submission or change a legacy draft.
type BoundDraft = FieldDraft & { measurementBinding?: string; measurementParent?: string | null };

export function canReviseMeasurement(task: FieldTaskViewFact, draft: FieldDraft) {
  return task.status === 'SupplementRequired' && !!task.latestSubmissionId &&
    draft.command?.phase === 'confirmed' && draft.command.responseId === task.latestSubmissionId &&
    draft.result?.id === task.latestSubmissionId && draft.result.taskId === task.id && !!draft.result.contentHash;
}

export async function openTaskMeasurement(owner: QueueIdentity, task: FieldTaskViewFact) {
  checkFieldPointSession(owner);
  const context = { actor: owner.actor, scope: owner.scope, environment: owner.environment,
    projectId: task.projectId, taskId: task.id };
  const base = await openFieldRuntime(context);
  checkFieldPointSession(owner);
  const binding = JSON.stringify([task.assignmentId, task.firstStartOriginId, task.sourceKind,
    task.fieldDiscoveryId, task.surveyId, task.purpose, task.requiredMeasurementType]);
  const validate = (draft: BoundDraft) => {
    if (draft.measurementBinding !== binding || (!draft.command &&
        (draft.measurementParent ?? null) !== (task.latestSubmissionId ?? null)) ||
        draft.offlineStart || draft.offlineRepair || draft.repairClaim ||
        draft.visitObservation || draft.supplement || draft.captures.some(c => c.purpose !== 'MEASUREMENT') ||
        draft.measurements.length > 1 || (draft.command && (draft.command.assignmentId !== task.assignmentId ||
        draft.command.body.startOriginId !== task.firstStartOriginId || draft.command.body.captureType !== 'MEASUREMENT')))
      throw Error('field_assignment_changed');
  };
  const fresh = async () => {
    const result = await readAssignedCrewInspectionTask(owner, task.projectId, task.id);
    assertMeasurementBinding(task, result.data);
    return result;
  };
  const runtime: FieldRuntime = {
    ...base,
    read: async () => {
      const row = await base.read();
      if (row) validate(row);
      return row;
    },
    write: async (row: BoundDraft, guard) => {
      checkFieldPointSession(owner);
      row.measurementBinding ??= binding;
      if (!row.command && row.measurementParent === undefined) row.measurementParent = task.latestSubmissionId ?? null;
      validate(row);
      if (row.command?.phase === 'confirmed') {
        const latest = await fresh();
        if (latest.data.latestSubmissionId !== row.command.responseId ||
            !['Submitted', 'Completed', 'SupplementRequired'].includes(latest.data.status ?? ''))
          throw Error('field_readback_mismatch');
      }
      await base.write(row, guard);
    },
    api: { ...base.api,
      getFieldInspectionTaskDetailReal: async (...args) => {
        const result = await base.api.getFieldInspectionTaskDetailReal(...args);
        assertMeasurementBinding(task, result.data);
        if (!draft.command && (result.data.latestSubmissionId ?? null) !== (task.latestSubmissionId ?? null))
          throw Error('field_lineage_invalid');
        return result;
      },
      getFieldTaskStartOriginReal: async (...args) => {
        const origin = await base.api.getFieldTaskStartOriginReal(...args);
        if (origin.assignmentId !== task.assignmentId || origin.taskId !== task.id || origin.id !== task.firstStartOriginId)
          throw Error('field_assignment_changed');
        return origin;
      },
    },
  };
  assertMeasurementBinding(task, task);
  const draft = await loadFieldDraft(context, runtime);
  async function beginRevision() {
    const latest = await fresh();
    const stored = await loadFieldDraft(context, runtime);
    if (!canReviseMeasurement(task, draft) || !canReviseMeasurement(latest.data, stored) ||
        stored.command?.key !== draft.command?.key || latest.data.version !== task.version)
      throw Error('field_lineage_invalid');
    // FieldRuntime appends a generation after a terminal command. Retain the
    // original row, recovery overlay and media for the previous submission.
    await runtime.write(newFieldDraft(context));
  }
  return { context, runtime, draft, fresh, beginRevision };
}
