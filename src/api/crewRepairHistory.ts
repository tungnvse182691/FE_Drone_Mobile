import { randomUUID } from 'expo-crypto';
import * as api from './crewApi';
import { currentRepairIdentity, sameRepairIdentity, openRepairJournal,
  type RepairIdentity, type RepairCommandIdentity, type RepairJournalRecord } from './crewRepairDraft';
import type { FieldDraft } from './crewFieldDraft';

export interface RepairRuntime {
  current: () => RepairIdentity | null;
  uuid: () => string;
  now: () => string;
  api: typeof api;
  journal: (identity: RepairIdentity) => ReturnType<typeof openRepairJournal>;
  normalOfflineDraftScope?: string;
  signedP1Attempt?: (task: api.FieldTaskViewFact) => Promise<api.RepairAttemptSubmitInput>;
  fieldDraft?: () => Promise<FieldDraft>;
  signedRepairClaim?: (task:api.FieldTaskViewFact) => Promise<NonNullable<FieldDraft['repairClaim']>>;
  signedAssessment?: (task:api.FieldTaskViewFact) => Promise<SignedAssessmentSource>;
}
export interface SignedAssessmentSource {
  identity: RepairCommandIdentity;
  assessmentId: string;
  firstStartId: string;
  itemVersion: string;
}
export function repairRuntime(identity: RepairIdentity): RepairRuntime {
  return { current: () => currentRepairIdentity(identity.projectId,identity.taskId), uuid: randomUUID,
    now: () => new Date().toISOString(), api, journal: i => openRepairJournal(i) };
}
export function guard(identity: RepairIdentity,r: RepairRuntime) {
  if (!sameRepairIdentity(identity,r.current())) throw Error('repair_session_changed');
}
export async function guarded<T>(i: RepairIdentity,r: RepairRuntime,f:()=>Promise<T>): Promise<T> {
  guard(i,r); const value=await f(); guard(i,r); return value;
}
function version(etag: string): string {
  if (!/^"[A-Za-z0-9+/]+=\"$/.test(etag) || !api.isRepairItemVersion(etag.slice(1,-1))) throw Error('repair_item_version_invalid');
  return etag.slice(1,-1);
}
export function timestamp(value: unknown): value is string {
  return typeof value==='string' && /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
}
export async function fresh(i: RepairIdentity,r: RepairRuntime,expected?: RepairCommandIdentity,
  trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
  const response=await guarded(i,r,()=>{
    const end=trace?.begin('API-080');
    return r.api.getFieldInspectionTaskDetailReal(i.projectId,i.taskId).finally(() => end?.());
  });
  return validateRepairRead(i, r, response, expected);
}
function validateRepairRead(i: RepairIdentity, r: RepairRuntime, response: Awaited<ReturnType<typeof api.getFieldInspectionTaskDetailReal>>,
  expected?: RepairCommandIdentity) {
  r.api.validateCrewTaskDetail(response.data,response.etag,i.projectId,i.taskId,i.actor);
  const block=r.api.repairExecutionBlock(response.data,response.etag,i.actor,'bootstrap');
  if(block)throw Error(block);
  if (expected) assertRepairBinding(response.data, expected);
  return response;
}
function assertRepairBinding(task: api.FieldTaskViewFact, expected: RepairCommandIdentity) {
  const ctx = task.repairContext!;
  if (expected.assignmentId !== task.assignmentId || expected.packageId !== ctx.packageId ||
      expected.itemId !== ctx.itemId || expected.bindingId !== ctx.bindingId) throw Error('repair_binding_changed');
}
export function validateRepairReceipt(c: RepairJournalRecord,data: Record<string,unknown>,etag: string) {
  const itemVersion=version(etag);
  if(c.operation==='attempt' || c.operation==='supplement') {
    if(![data.attemptId,data.linkId,data.reviewClockId].every(api.isCrewResourceId)||data.itemId!==c.identity.itemId||
      data.submissionId!==c.payload.fieldSubmissionId||!timestamp(data.originalReviewDueAt)||
      (c.fieldReviewDueAt!==undefined&&Date.parse(data.originalReviewDueAt)!==Date.parse(c.fieldReviewDueAt))||
      !['READY','INCOMPLETE'].includes(String(data.intakeReadiness)))throw Error('repair_receipt_invalid');
    return {data,itemVersion};
  }
  if(!api.isCrewResourceId(data.id)||data.itemId!==c.identity.itemId||data.taskId!==c.identity.taskId||
    (c.operation!=='finish'&&data.firstStartId!==c.payload.fieldFirstStartId))throw Error('repair_receipt_invalid');
  if(c.operation==='assessment') {
    if(!api.isCrewResourceId(data.sessionId)||data.stage!=='PRE_EXECUTION'||!['READY','INCOMPLETE'].includes(String(data.readiness))||
      !Array.isArray(data.missingReasons)||data.missingReasons.some(v=>typeof v!=='string')||
      (data.readiness==='READY'&&data.missingReasons.length!==0)||!['UNKNOWN','VERIFIED_CHECKLIST'].includes(String(data.locationState))||
      typeof data.contentHash!=='string'||!/^[a-f0-9]{64}$/i.test(data.contentHash))throw Error('repair_receipt_invalid');
  } else if(c.operation==='start'||c.operation==='finish') {
    if((c.operation==='start'?data.assessmentId!==c.payload.assessmentId:data.executionStartId!==c.payload.executionStartId)||!timestamp(data.claimedAt)||!timestamp(c.payload.claimedAt)||
      Date.parse(data.claimedAt)!==Date.parse(c.payload.claimedAt)||!timestamp(data.serverReceivedAt)||
      (data.verifiedOriginalAt!=null&&!timestamp(data.verifiedOriginalAt))||typeof data.timeProvenance!=='string'||!data.timeProvenance)throw Error('repair_receipt_invalid');
    if(c.operation==='finish'&&(!api.isCrewResourceId(data.syncClockId)||!timestamp(data.originalSyncDueAt)))throw Error('repair_receipt_invalid');
  } else throw Error('repair_operation_disabled');
  return {data,itemVersion};
}
/** Restore receipts only after current actor/binding checks; no POST or invented readback. */
function verifyHistoryRow(row: RepairJournalRecord, task: api.FieldTaskViewFact) {
    assertRepairBinding(task, row.identity);
    if(row.receipt)validateRepairReceipt(row,row.receipt.data,`"${row.receipt.itemVersion}"`);
    // CONFIRMED receipts are immutable history, not current item concurrency tokens.
    // Keep current actor/assignment/binding checks above. New commands and unresolved
    // outcomes still use fresh versions and exact receipt reconciliation in dispatch.
    if(row.phase==='CONFIRMED') {
      const states=row.operation==='assessment'?['Assigned','InProgress','Submitted','Reviewed','Confirmed','CorrectionRequired']:
        ['attempt','supplement'].includes(row.operation)?['Submitted','Reviewed','Confirmed','CorrectionRequired']:
        ['InProgress','Submitted','Reviewed','Confirmed','CorrectionRequired'];
      if(!row.receipt||!states.includes(task.repairContext!.status))throw Error('repair_reconciliation_pending');
    }
}

export async function readRepairHistory(i: RepairIdentity,r=repairRuntime(i),includeResolved=false) {
  await fresh(i,r);
  const j=await guarded(i,r,()=>r.journal(i)),rows=await guarded(i,r,()=>j.history());
  for(const row of rows) {
    const read=await fresh(i,r,row.identity);
    verifyHistoryRow(row, read.data);
  }
  return includeResolved?rows:rows.filter(row=>!row.rejectionResolved);
}

/** Overview only. Commands and recovery keep their own fresh reads and receipt reconciliation. */
export async function readRepairHistoryOverview(i: RepairIdentity, r=repairRuntime(i),
  trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace, presentation?: api.CrewRepairPresentationSource) {
  const pin = (read: Awaited<ReturnType<typeof fresh>>) => {
    const ctx = read.data.repairContext!;
    return JSON.stringify([read.etag, read.data.assignmentId, ctx.packageId, ctx.itemId, ctx.bindingId, ctx.itemVersion, ctx.status]);
  };
  guard(i, r);
  const before = presentation ? validateRepairRead(i, r, r.api.crewRepairPresentationRead(presentation, i))
    : await fresh(i, r, undefined, trace);
  const expected = pin(before);
  const j = await guarded(i, r, () => r.journal(i));
  const endJournal = trace?.begin('repair-history-journal');
  const rows = await guarded(i, r, () => j.history()).finally(() => endJournal?.());
  if (!rows.length) return rows;
  for (const row of rows) verifyHistoryRow(row, before.data);
  if (expected !== pin(await fresh(i, r, undefined, trace))) throw Error('repair_binding_changed');
  return rows;
}
