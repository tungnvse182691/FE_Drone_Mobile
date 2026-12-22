import { readNormalOfflineSource as source, normalOfflinePin as pin, assertNormalOfflineSource as matches, normalOfflineLocalClaim as localClaim, readFastTrackDossierSource } from './crewNormalOfflineSource';
export { verifyNormalOfflineCapture } from './crewNormalOfflineSource';
import type { QueueIdentity } from '../offline/upload-queue';
import { crewReadGuard } from './crewSafetyWorkflow';
import { currentFieldContext, openFieldRuntime, loadFieldDraft, signedCaptureReady, prepareFieldRepairClaim, uploadAndSubmitFieldDraft, submitFieldDraft, readHistoricalFieldDraft } from './crewFieldDraft';
import { assertNormalOfflineBatch, openOfflineJournal, publishQueueChange, sameOfflineOperations, sameOfflinePartition, type OfflineJournalRecord } from './crewOfflineJournal';
import { validateRepairInput, validateSignedRepairAssessment, prepareRepairAttempt, dispatchRepair, repairRuntime } from './crewRepairWorkflow';
import { crewEvidenceGpsFields } from './crewEvidenceCoordinates';
import { repairCoreHash, parseOfflineAttachedPreservingDecimals, type OfflineRecord } from './crewOfflineProtocol';
import { generateChecksum } from '../offline/checksum';
import { uuidv4 } from '../utils/uuid';
import { prepareSignedRepairBatch, sendSignedFieldIntent, type SignedSyncStage } from '../offline/crewSignedSync';
import { reconcileDeviceSessionForProject } from './crewOfflinePreparation';
import { currentRepairIdentity, openRepairJournal, type RepairJournalRecord } from './crewRepairDraft';
import { readNormalOfflineFinishClaim } from './crewNormalOfflineReadback';
import { offlineRepairDossierTaskId, normalOfflineFinish, validateNormalOfflineProgress } from './crewNormalOfflineState';
import { matchesFastTrackP1Attempt, readFastTrackP1AttemptSource } from './crewFastTrackP1Closeout';

async function load(identity:QueueIdentity,projectId:string,taskId:string,allowSubmitted=false) {
  crewReadGuard(identity);
  const context=currentFieldContext(projectId,taskId);
  if(!context||context.scope!==identity.scope||context.actor!==identity.actor||context.environment!==identity.environment)throw Error('field_session_changed');
  const runtime=await openFieldRuntime(context),draft=await loadFieldDraft(context,runtime);crewReadGuard(identity);
  if((!allowSubmitted&&(draft.command||draft.result))||draft.supplement||draft.offlineStart||draft.visitObservation)throw Error('normal_offline_not_available');
  return {runtime,draft};
}
async function noPacket(identity:QueueIdentity,projectId:string,taskId:string) {
  const rows=await (await openOfflineJournal(identity)).list();crewReadGuard(identity);
  if(rows.some(r=>r.projectId===projectId&&r.proof.kind==='signed-field-batch'&&sameOfflinePartition(r.identity,identity)&&
    (JSON.parse(r.body).operations as OfflineRecord[]).some(op=>op.taskId===taskId&&String(op.kind).startsWith('REPAIR_'))))
    throw Error('offline_repair_pending_reconciliation');
}
/** Each tap is persisted by the existing session-scoped draft CAS. No network call or signature here. */
export async function recordNormalOfflineStep(identity:QueueIdentity,projectId:string,taskId:string,step:'assessment'|'start'|'finish') {
  const claimedAt=new Date().toISOString();
  const s=await source(identity,projectId,taskId);await noPacket(identity,projectId,taskId);
  const {runtime,draft}=await load(identity,projectId,taskId);crewReadGuard(identity);
  const p=draft.offlineRepair;
  if(p?.fastTrack||p?.fastTrackP1)throw Error('normal_offline_not_available');
  if(p){validateNormalOfflineProgress(p,draft);matches(p,s);}
  const index=step==='assessment'?0:step==='start'?1:2;
  if((p?.operations.length??0)!==index||index===0&&draft.repairClaim)throw Error('normal_offline_step_invalid');
  const originId=uuidv4();
  let input:OfflineRecord;
  if(step==='assessment') {
    const captures=draft.captures;
    if(!captures.some(c=>c.purpose==='BEFORE')||captures.some(c=>c.purpose==='AFTER'||!signedCaptureReady(c)))throw Error('repair_verified_evidence_required');
    input={originId,fieldFirstStartId:s.repair.originalCrewFirstStartId,deviceId:s.deviceId,measurements:draft.measurements,
      evidence:captures.map(c=>({captureOriginId:c.id,fileId:c.upload?.fileId??null,purpose:c.purpose,sizeBytes:c.size,
        checksumSha256:c.checksum,mediaType:c.mediaType,capturedAt:c.capturedAt,...crewEvidenceGpsFields(c.coordinates)})),locationProof:draft.locationProof};
    validateSignedRepairAssessment(input);
    input.measurements=draft.measurements.map(m=>({...m,value:m.value===null?null:{decimal:String(m.value)}}));
  } else {
    input=step==='start'?{originId,fieldFirstStartId:s.repair.originalCrewFirstStartId,assessmentId:p!.operations[0].originId,claimedAt,deviceId:s.deviceId,monotonicMilliseconds:null,bootId:null}
      :{originId,executionStartId:p!.operations[1].originId,claimedAt,deviceId:s.deviceId,monotonicMilliseconds:null,bootId:null};
    validateRepairInput(step,input);
  }
  const kind=['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'][index];
  const op:OfflineRecord={schemaVersion:1,originId,effectId:originId,kind,originalActorId:identity.actor,sourceDeviceId:s.deviceId,
    snapshotId:s.snapshot.id,taskId,assignmentId:s.snapshot.assignmentId,taskVersion:s.snapshot.taskVersion,
    dependencies:index?[p!.operations[index-1].originId]:[],claimedFinishedAt:step==='finish'?claimedAt:null,
    fieldAction:null,fieldStart:null,fieldSubmission:null,
    repair:{resourceId:s.repair.itemId,action:step==='assessment'?'assessment':`execution-${step}`,assessment:null,start:null,finish:null,[step]:input}};
  op.corePayloadHash=await repairCoreHash(op,generateChecksum);crewReadGuard(identity);
  if(!p)draft.offlineRepair={schema:1,...pin(s),assessmentDraft:JSON.stringify({measurements:draft.measurements,locationProof:draft.locationProof,captures:draft.captures}),operations:[op]};
  else p.operations.push(op);
  validateNormalOfflineProgress(draft.offlineRepair!,draft);
  if(step==='finish')draft.repairClaim=localClaim(draft);
  await runtime.write(draft);crewReadGuard(identity);
  return draft;
}
/** Seal exactly once after all physical events. Persistence guard shares the journal INSERT transaction. */
export async function sealNormalOfflineRepair(identity:QueueIdentity,projectId:string,taskId:string) {
  const {draft}=await load(identity,projectId,taskId,true),p=draft.offlineRepair;
  if(!p||p.fastTrackP1||!normalOfflineFinish(draft))throw Error('normal_offline_after_required');
  const rows=await (await openOfflineJournal(identity)).list();crewReadGuard(identity);
  const existing=rows.find(row=>row.projectId===projectId&&row.proof.kind==='signed-field-batch'&&row.identity.scope===draft.scope&&sameOfflinePartition(row.identity,identity)&&
    sameOfflineOperations(parseOfflineAttachedPreservingDecimals(row.body).operations as OfflineRecord[],p.operations));
  if(existing)return existing;
  if(!draft.captures.some(c=>c.purpose==='AFTER')||draft.captures.some(c=>!signedCaptureReady(c)))throw Error('normal_offline_after_required');
  const s=p.fastTrack?await readFastTrackDossierSource(identity,projectId,taskId,p):await source(identity,projectId,taskId);matches(p,s);
  const expected=JSON.stringify(draft);
  return prepareSignedRepairBatch(identity,projectId,p.registrationId,p.operations,generateChecksum,undefined,false,async tx=>{
    const current=await tx.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind=?','T05B_FIELD');crewReadGuard(identity);
    if(!current.some(row=>row.payload===expected))throw Error('offline_journal_cas_failed');
    return ()=>crewReadGuard(identity);
  },!!p.fastTrack);
}
function matchingAttempt(row: RepairJournalRecord, draft: Awaited<ReturnType<typeof loadFieldDraft>>): boolean {
  const claim = draft.repairClaim, cmd = draft.command;
  return !!claim && cmd?.phase === 'confirmed' && !!draft.result &&
    row.operation === 'attempt' && row.identity.actor === draft.actor && row.identity.environment === draft.environment &&
    row.identity.projectId === draft.projectId && row.identity.taskId === draft.taskId &&
    row.identity.packageId === claim.packageId && row.identity.itemId === claim.itemId &&
    row.identity.bindingId === claim.bindingId && row.identity.assignmentId === claim.assignmentId &&
    row.payload.executionFinishId === claim.finishId && row.payload.fieldSubmissionId === cmd.responseId &&
    row.payload.fieldSubmissionId === draft.result.id && row.payload.expectedContentHash === draft.result.contentHash;
}

export async function normalOfflineCloseoutConfirmed(identity: QueueIdentity, record: OfflineJournalRecord) {
  const taskId = offlineRepairDossierTaskId(record);
  if (!taskId || record.phase !== 'RECONCILED') return false;
  const context = currentFieldContext(record.projectId, taskId), repair = currentRepairIdentity(record.projectId, taskId);
  if (!context || !repair) return false;
  const draft = await readHistoricalFieldDraft(context, record.identity.scope);crewReadGuard(identity);
  const progress = assertNormalOfflineBatch(record, draft, identity);
  if (progress.fastTrackP1) {
    const rows = await (await openRepairJournal(repair)).history();crewReadGuard(identity);
    return rows.some(row => row.phase === 'CONFIRMED' && matchesFastTrackP1Attempt(row,record,progress));
  }
  if (draft.command?.phase !== 'confirmed') return false;
  const rows = await (await openRepairJournal(repair)).history();crewReadGuard(identity);
  return rows.some(row => row.phase === 'CONFIRMED' && matchingAttempt(row, draft));
}

export type NormalDossierSyncStage = SignedSyncStage | 'closeout';
type ProgressListener = (stage: NormalDossierSyncStage) => void;
type CloseoutFlight = {
  owner: QueueIdentity;
  recheckExpiry: boolean;
  source: ReturnType<typeof resolveCloseoutSource>;
  result: ReturnType<typeof runCloseout>;
  listeners: Set<ProgressListener>;
  stage?: NormalDossierSyncStage;
};
const closeoutLocks = new Map<string,CloseoutFlight>();

function assertSelected(record: OfflineJournalRecord | undefined, selected?: OfflineJournalRecord) {
  if (selected && (!record || record.id !== selected.id || record.key !== selected.key || record.body !== selected.body ||
      record.projectId !== selected.projectId || record.identity.scope !== selected.identity.scope ||
      !sameOfflinePartition(record.identity,selected.identity))) throw Error('offline_batch_source_changed');
}

async function resolveCloseoutSource(identity: QueueIdentity, projectId: string, taskId: string, selected?: OfflineJournalRecord) {
  const journal = await openOfflineJournal(identity);crewReadGuard(identity);
  const rows = await journal.list();crewReadGuard(identity);
  const candidates = rows.filter(row => row.projectId === projectId && sameOfflinePartition(row.identity,identity) &&
    offlineRepairDossierTaskId(row) === taskId);
  if (candidates.length > 1) throw Error('normal_offline_source_changed');
  assertSelected(candidates[0],selected);
  const record = candidates[0] ?? await sealNormalOfflineRepair(identity,projectId,taskId);
  crewReadGuard(identity);
  return {record,rows};
}

/** Both manual entry points resume the same batch and immutable closeout commands. */
export async function syncNormalOfflineDossier(identity: QueueIdentity, projectId: string, taskId: string,
  selected?: OfflineJournalRecord, onStage?: (stage: NormalDossierSyncStage) => void, recheckExpiry = false) {
  crewReadGuard(identity);
  const context = currentFieldContext(projectId, taskId);
  if (!context || context.scope !== identity.scope || context.actor !== identity.actor || context.environment !== identity.environment)
    throw Error('field_session_changed');
  const lock = JSON.stringify([identity.environment,identity.actor,projectId,taskId]);
  const active = closeoutLocks.get(lock);
  if (active) {
    if (recheckExpiry || active.recheckExpiry || active.owner.scope !== identity.scope ||
        !sameOfflinePartition(active.owner,identity)) throw Error('repair_busy');
    const {record} = await active.source;crewReadGuard(identity);
    if (record.proof.fastTrackP1 || record.proof.fastTrackDossier) throw Error('repair_busy');
    assertSelected(record,selected);
    if (onStage) {
      active.listeners.add(onStage);
      if (active.stage) onStage(active.stage);
    }
    const result = await active.result;crewReadGuard(identity);
    return result;
  }
  const source = resolveCloseoutSource(identity,projectId,taskId,selected);
  const listeners = new Set<ProgressListener>(onStage ? [onStage] : []);
  const flight: CloseoutFlight = {owner:identity,recheckExpiry,source,listeners,
    result:source.then(({record,rows}) => runCloseout(identity,projectId,taskId,context,record,rows,stage => {
      flight.stage = stage;
      for (const listener of listeners) listener(stage);
    },recheckExpiry))};
  closeoutLocks.set(lock,flight);
  try { return await flight.result; } finally { closeoutLocks.delete(lock); }
}

async function runCloseout(identity: QueueIdentity, projectId: string, taskId: string,
    context: NonNullable<ReturnType<typeof currentFieldContext>>, record: OfflineJournalRecord,
    rows: OfflineJournalRecord[], onStage: ProgressListener, recheckExpiry: boolean) {
    crewReadGuard(identity);
    const original = await readHistoricalFieldDraft(context,record.identity.scope);crewReadGuard(identity);
    const progress = assertNormalOfflineBatch(record,original,identity);
    if (record.identity.scope !== identity.scope && !rows.some(row => row.projectId === projectId && row.phase === 'RECONCILED' &&
      row.proof.kind === 'session-confirm' && sameOfflinePartition(row.identity,identity) && row.identity.scope === identity.scope &&
      row.proof.confirmedScope === identity.scope && row.proof.registrationId === progress.registrationId)) {
      await reconcileDeviceSessionForProject(identity,projectId,taskId,progress.registrationId);crewReadGuard(identity);
    }
    const synced = record.phase === 'RECONCILED' ? record : await sendSignedFieldIntent(record,identity,onStage,recheckExpiry);
    crewReadGuard(identity);
    if (synced.phase !== 'RECONCILED') return {record:synced,submitted:false};
    onStage?.('closeout');
    if (progress.fastTrackP1) {
      const repair = currentRepairIdentity(projectId,taskId);
      if (!repair) throw Error('repair_session_changed');
      const repairOps = {...repairRuntime(repair),signedP1Attempt:
        (task:Parameters<typeof readFastTrackP1AttemptSource>[3])=>readFastTrackP1AttemptSource(identity,synced,progress,task)};
      const history = await (await repairOps.journal(repair)).history();crewReadGuard(identity);
      const prior = history.filter(row=>row.operation==='attempt').at(-1);
      if (prior && !matchesFastTrackP1Attempt(prior,synced,progress)) throw Error('repair_claim_source_changed');
      const attempt = prior ?? await prepareRepairAttempt(repair,repairOps);crewReadGuard(identity);
      const result = await dispatchRepair(repair,attempt.key,repairOps);crewReadGuard(identity);
      const submitted=result.phase==='CONFIRMED'&&matchesFastTrackP1Attempt(result,synced,progress);
      if(submitted)publishQueueChange(synced);
      return {record:synced,submitted,closeoutPhase:result.phase};
    }
    const originalContext = {...context,scope:record.identity.scope};
    const runtime = await openFieldRuntime(originalContext,identity,synced);crewReadGuard(identity);
    let draft = await loadFieldDraft(originalContext,runtime);crewReadGuard(identity);
    assertNormalOfflineBatch(synced,draft,identity);
    const signedRepairClaim = (task: Parameters<typeof readNormalOfflineFinishClaim>[3]) => readNormalOfflineFinishClaim(identity,synced,draft,task);
    runtime.signedRepairClaim = signedRepairClaim;
    if (!draft.command) {
      draft = await prepareFieldRepairClaim(originalContext,runtime);crewReadGuard(identity);
      draft = await uploadAndSubmitFieldDraft(draft,runtime,undefined,onStage,()=>onStage?.('closeout'));crewReadGuard(identity);
    } else if (draft.command.phase !== 'confirmed') {
      onStage?.('closeout');
      draft = await submitFieldDraft(draft,runtime,true);crewReadGuard(identity);
    }
    if (draft.command?.phase !== 'confirmed') return {record:synced,submitted:false};
    onStage?.('closeout');
    const repair = currentRepairIdentity(projectId,taskId);
    if (!repair) throw Error('repair_session_changed');
    const repairOps = {...repairRuntime(repair),fieldDraft:async()=>draft,signedRepairClaim,normalOfflineDraftScope:draft.scope};
    const history = await (await repairOps.journal(repair)).history();crewReadGuard(identity);
    const prior = history.filter(row => row.operation === 'attempt').at(-1);
    if (prior && !matchingAttempt(prior,draft)) throw Error('repair_claim_source_changed');
    const attempt = prior ?? await prepareRepairAttempt(repair,repairOps);crewReadGuard(identity);
    const result = await dispatchRepair(repair,attempt.key,repairOps);crewReadGuard(identity);
    return {record:synced,submitted:result.phase === 'CONFIRMED' && matchingAttempt(result,draft)};
}
