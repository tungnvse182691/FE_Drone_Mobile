import { repairExecutionBlock, type FieldTaskViewFact } from './crewApi';
import { currentRepairIdentity, sameRepairIdentity } from './crewRepairDraft';
import { repairRuntime, readRepairHistory, dispatchRepair, prepareRepairAssessment,
  prepareRepairStart, prepareRepairFinish, prepareRepairAttempt, prepareRepairSupplement } from './crewRepairWorkflow';
import { loadFieldDraft, openFieldRuntime, type FieldDraft, type FieldRuntime } from './crewFieldDraft';
import { sameQueueIdentity, type QueueIdentity } from '../offline/upload-queue';

export function repairAnchor(task: FieldTaskViewFact, actor: string) {
  const c = task.repairContext;
  if (!c || !['NORMAL', 'CONDITIONAL_FT'].includes(task.mode ?? '') || c.status === 'Cancelled' ||
      repairExecutionBlock(task, '"' + task.version + '"', actor, 'bootstrap')) return null;
  return JSON.stringify([actor, task.projectId, task.id, task.assignmentId, task.mode, c.packageId, c.itemId, c.bindingId]);
}

type Local = FieldDraft & { repairAnchor?: string };
export async function openBoundRepair(owner: QueueIdentity, task: FieldTaskViewFact, active: () => boolean) {
  const anchor = repairAnchor(task, owner.actor);
  const i = { actor: owner.actor, scope: owner.scope, environment: owner.environment, projectId: task.projectId, taskId: task.id };
  const current = () => active() && sameQueueIdentity(owner) && sameRepairIdentity(i, currentRepairIdentity(i.projectId, i.taskId));
  const check = () => {
    if (!anchor || !current() || owner.role !== 'REPAIR_CREW') throw Error('repair_session_changed');
  };
  check();
  const r = repairRuntime(i);
  const api = r.api;
  r.current = () => current() ? i : null;
  let reconcile = false;
  r.api = { ...api, getFieldInspectionTaskDetailReal: async (...args) => {
    check();
    const result = await api.getFieldInspectionTaskDetailReal(...args);
    check();
    const t = result.data;
    if (repairAnchor(t, i.actor) !== anchor || (!reconcile && (t.version !== task.version ||
        t.repairContext?.itemVersion !== task.repairContext?.itemVersion || t.status !== task.status ||
        t.firstStartOriginId !== task.firstStartOriginId || t.latestSubmissionId !== task.latestSubmissionId)))
      throw Error('repair_binding_changed');
    return result;
  } };
  const history = await readRepairHistory(i, r);
  check();
  const last = history.at(-1);
  const pending = history.find(row => row.phase !== 'CONFIRMED');
  const field = async () => {
    check();
    const base = await openFieldRuntime(i);
    check();
    const validate = (d: Local) => {
      if (d.repairAnchor !== anchor || d.offlineStart || d.offlineRepair || d.visitObservation ||
          (d.command && d.command.assignmentId !== task.assignmentId) ||
          (d.repairClaim && (d.repairClaim.bindingId !== task.repairContext?.bindingId ||
            d.repairClaim.assignmentId !== task.assignmentId))) throw Error('repair_binding_changed');
    };
    const runtime: FieldRuntime = { ...base, api: { ...r.api,
      submitFieldTaskReal: async (...args) => {
        check();
        const response = await api.submitFieldTaskReal(...args);
        check();
        reconcile = true;
        return response;
      },
    },
      read: async () => { check(); const d = await base.read(); check(); if (d) validate(d); return d; },
      write: async (d: Local, guard) => {
        check();
        d.repairAnchor ??= anchor!;
        validate(d);
        await base.write(d, guard);
        check();
      },
    };
    const draft = await loadFieldDraft(i, runtime);
    check();
    return { runtime, draft };
  };
  r.fieldDraft = async () => (await field()).draft;
  const send = async (op: 'assessment' | 'start' | 'finish' | 'attempt' | 'supplement' | 'recover', key?: string) => {
    check();
    if (pending) {
      if (op !== 'recover' || key !== pending.key || pending.phase === 'REJECTED') throw Error('repair_reconciliation_pending');
      reconcile = true;
      return dispatchRepair(i, pending.key, r);
    }
    if (op === 'recover') throw Error('repair_reconciliation_pending');
    const row = await (op === 'assessment' ? prepareRepairAssessment(i, task.fieldDiscoveryId ? null : await r.fieldDraft!(), r)
      : op === 'start' ? prepareRepairStart(i, r) : op === 'finish' ? prepareRepairFinish(i, r)
      : op === 'attempt' ? prepareRepairAttempt(i, r) : prepareRepairSupplement(i, await r.fieldDraft!(), r));
    check();
    reconcile = true;
    return dispatchRepair(i, row.key, r);
  };
  return { i, field, last, pending, send, check };
}
