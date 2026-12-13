import type { QueueIdentity } from '../offline/upload-queue';
import { readHistoricalFieldDraft, type FieldContext } from './crewFieldDraft';
import { confirmedOnlineFastTrackStart, openRepairJournal, repairAssessmentMatchesDraft, type RepairIdentity } from './crewRepairDraft';
import type { SignedAssessmentSource } from './crewRepairHistory';
import { readOfflineCrewTask } from './crewOfflineField';
import { readOfflineResource, validateRepairSnapshot, type OfflineItemReceipt } from './crewOfflineWorkflow';
import { crewReadGuard, currentQueueIdentity } from './crewSafetyWorkflow';
import { isCrewResourceId, type FieldTaskViewFact } from './crewApi';
import { openOfflineJournal, sameOfflinePartition } from './crewOfflineJournal';
import { signedRepairSnapshotMatches, type OfflineRecord } from './crewOfflineProtocol';

function failPredecessor(stage:string):never {
  const err=Error('offline_repair_predecessor_required');
  Object.assign(err,{repairDiagStage:stage});
  throw err;
}
export async function readSignedRepairPredecessor(identity:QueueIdentity,projectId:string,s:Awaited<ReturnType<typeof readOfflineCrewTask>>&{repair:ReturnType<typeof validateRepairSnapshot>},kind:string,effectId:unknown,
  trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
  if(!isCrewResourceId(effectId))failPredecessor('invalid_effect_id');
  const rows=await (await openOfflineJournal(identity)).list(trace);crewReadGuard(identity);
  if(rows.some(row=>row.projectId===projectId&&row.proof.kind==='revocation'&&row.proof.registrationId===s.registrationId))throw Error('offline_device_revocation_requires_online_check');
  const confirmed=rows.some(row=>row.projectId===projectId&&row.phase==='RECONCILED'&&row.proof.kind==='session-confirm'&&
    sameOfflinePartition(row.identity,identity)&&row.identity.scope===identity.scope&&row.proof.confirmedScope===identity.scope&&row.proof.registrationId===s.registrationId);
  const matches=[];
  const binding={actor:identity.actor,taskId:s.snapshot.taskId,assignmentId:s.snapshot.assignmentId,
    packageId:s.repair.packageId,itemId:s.repair.itemId,bindingId:s.repair.bindingId};
  let reason='no_reconciled_batch';
  for(const row of rows){
    if(row.projectId!==projectId||row.phase!=='RECONCILED'||row.proof.kind!=='signed-field-batch')continue;
    if(row.proof.registrationId!==s.registrationId||row.proof.deviceId!==s.deviceId||!sameOfflinePartition(row.identity,identity)){if(reason==='no_reconciled_batch')reason='reg_or_device_mismatch';continue;}
    if(row.identity.scope!==identity.scope&&!confirmed){reason='scope_unconfirmed';continue;}
    const ops=JSON.parse(row.body).operations as OfflineRecord[];
    for(const op of ops){
      if(op.kind!==kind||op.effectId!==effectId||op.taskId!==s.snapshot.taskId||op.assignmentId!==s.snapshot.assignmentId||op.originalActorId!==identity.actor||op.sourceDeviceId!==s.deviceId||(op.repair as OfflineRecord)?.resourceId!==s.repair.itemId){
        if(op.kind===kind&&op.taskId===s.snapshot.taskId)reason='op_mismatch';
        continue;
      }
      const historical=rows.find(r=>r.projectId===projectId&&r.phase==='RECONCILED'&&r.proof.kind==='snapshot'&&
        sameOfflinePartition(r.identity,identity)&&(r.receipt as OfflineRecord)?.id===op.snapshotId);
      if(!signedRepairSnapshotMatches((historical?.receipt??s.snapshot) as OfflineRecord,op,s.registrationId,binding)){
        reason='snapshot_binding_mismatch';continue;
      }
      const verified=row.verifiedItems?.find(v=>v.originId===op.originId&&v.effectId===effectId&&v.canonicalOriginId===op.originId&&v.kind===kind&&['COMMITTED','REPLAYED'].includes(v.state));
      if(!verified){reason='verified_missing';continue;}
      const receipt=(row.receipt as {items?:OfflineRecord[]})?.items?.find(v=>v.originId===op.originId&&v.effectId===effectId&&v.canonicalOriginId===op.originId&&v.kind===kind&&['COMMITTED','REPLAYED'].includes(String(v.state))&&v.durableAcknowledgment===true);
      if(!receipt){reason='receipt_missing';continue;}
      const outcome=receipt.outcome as OfflineRecord|undefined;
      if(outcome?.id===effectId&&outcome.itemId===s.repair.itemId&&outcome.taskId===s.snapshot.taskId)matches.push({op,outcome,scope:row.identity.scope,operations:ops});
      else reason='outcome_mismatch';
    }
  }
  if(matches.length!==1)failPredecessor(matches.length>1?'multiple_matches':reason);
  return matches[0];
}
function currentSignedRepairIdentity(context: RepairIdentity) {
  const identity = currentQueueIdentity();
  if (!identity || identity.actor !== context.actor || identity.scope !== context.scope ||
    identity.environment !== context.environment) throw Error('repair_session_changed');
  return identity;
}

export async function readCurrentSignedFastTrackStart(context: RepairIdentity, task: FieldTaskViewFact, requireVersion: boolean,
  trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
  const identity = currentSignedRepairIdentity(context);
  const source = await readOfflineCrewTask(identity, context.projectId, context.taskId, undefined, trace);
  const repair = validateRepairSnapshot(source.snapshot, identity);
  const ctx = task.repairContext;
  if (task.id !== context.taskId || task.projectId !== context.projectId || task.assignedToUserId !== identity.actor ||
    task.assignmentId !== source.snapshot.assignmentId || task.firstStartOriginId !== repair.originalCrewFirstStartId ||
    task.purpose !== 'PostRepair' || task.mode !== 'CONDITIONAL_FT' || ctx?.mode !== 'FAST_TRACK' || repair.mode !== 'FastTrack' ||
    ctx.packageId !== repair.packageId || ctx.itemId !== repair.itemId || ctx.bindingId !== repair.bindingId ||
    (requireVersion && (ctx.status !== 'InProgress' || ctx.itemVersion !== repair.itemVersion || repair.currentExecutionFinishId != null)))
    throw Error('repair_start_required');
  const start = await readSignedRepairPredecessor(identity, context.projectId, {...source, repair},
    'REPAIR_EXECUTION_START', repair.currentExecutionStartId, trace);
  const input = (start.op.repair as OfflineRecord).start as OfflineRecord | undefined;
  if (input?.fieldFirstStartId !== task.firstStartOriginId || start.outcome.firstStartId !== task.firstStartOriginId ||
    input?.assessmentId !== repair.currentAssessmentId || start.outcome.assessmentId !== repair.currentAssessmentId)
    throw Error('repair_first_start_invalid');
  return { executionStartId: String(start.op.effectId), firstStartId: task.firstStartOriginId! };
}

/** Signed custody stays in its own journal. Legacy packets use SERVER_RECEIVED;
 * a complete NORMAL chain retains its signed, unverified claimed finish time. */
export async function readSignedRepairClaim(identity:QueueIdentity,projectId:string,taskId:string,task:FieldTaskViewFact,
  trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
  const s=await readOfflineCrewTask(identity,projectId,taskId,undefined,trace);crewReadGuard(identity);
  const repair=validateRepairSnapshot(s.snapshot,identity),ctx=task.repairContext;
  if(!ctx||task.id!==taskId||task.projectId!==projectId||task.assignedToUserId!==identity.actor||
    task.assignmentId!==s.snapshot.assignmentId||task.firstStartOriginId!==repair.originalCrewFirstStartId||task.purpose!=='PostRepair'||
    ctx.packageId!==repair.packageId||ctx.itemId!==repair.itemId||ctx.bindingId!==repair.bindingId||
    ctx.mode!==(repair.mode==='Normal'?'NORMAL':'FAST_TRACK')||!['InProgress','Submitted','Reviewed','CorrectionRequired'].includes(ctx.status))throw Error('repair_finish_required');
  const source={...s,repair};
  const finish=await readSignedRepairPredecessor(identity,projectId,source,'REPAIR_EXECUTION_FINISH',repair.currentExecutionFinishId,trace);crewReadGuard(identity);
  const input=(finish.op.repair as OfflineRecord).finish as OfflineRecord;
  const binding={actor:identity.actor,environment:identity.environment,scope:identity.scope,projectId,taskId,
    packageId:ctx.packageId,itemId:ctx.itemId,bindingId:ctx.bindingId,assignmentId:task.assignmentId!};
  const onlineHistory=repair.mode==='FastTrack' ? (await (await openRepairJournal(binding)).history())
    .filter(row=>!row.rejectionResolved&&['assessment','start','finish'].includes(row.operation)) : [];
  crewReadGuard(identity);
  if (onlineHistory.length) {
    if (!confirmedOnlineFastTrackStart(onlineHistory,binding,repair)) throw Error('repair_finish_required');
  } else {
    const start=await readSignedRepairPredecessor(identity,projectId,source,'REPAIR_EXECUTION_START',repair.currentExecutionStartId,trace);
    const startInput=(start.op.repair as OfflineRecord).start as OfflineRecord | undefined;
    if(start.outcome.firstStartId!==task.firstStartOriginId||startInput?.fieldFirstStartId!==task.firstStartOriginId)
      throw Error('repair_first_start_invalid');
  }
  const endOrigin=trace?.begin('signed-origin');
  const actual=await readOfflineResource<OfflineItemReceipt>(identity,projectId,'origins',String(finish.op.originId)).finally(() => endOrigin?.());crewReadGuard(identity);
  const outcome=actual.outcome as OfflineRecord;
  if(!actual.durableAcknowledgment||!['COMMITTED','REPLAYED'].includes(actual.state)||actual.kind!=='REPAIR_EXECUTION_FINISH'||
    actual.originId!==finish.op.originId||actual.effectId!==finish.op.effectId||actual.canonicalOriginId!==finish.op.originId||
    input.executionStartId!==repair.currentExecutionStartId||
    outcome?.id!==finish.op.effectId||outcome.itemId!==ctx.itemId||outcome.taskId!==taskId||outcome.executionStartId!==repair.currentExecutionStartId||
    outcome.serverReceivedAt!==finish.outcome.serverReceivedAt||outcome.verifiedOriginalAt!==null||outcome.timeProvenance!=='UNKNOWN'||
    typeof outcome.serverReceivedAt!=='string'||!Number.isFinite(Date.parse(outcome.serverReceivedAt)))throw Error('repair_finish_required');
  let finishAt=outcome.serverReceivedAt,timeBasis:'SERVER_RECEIVED'|'SIGNED_CLAIMED'='SERVER_RECEIVED';
  const ops=finish.operations;
  // Only the new, complete NORMAL chain uses its immutable claimed finish as
  // AFTER chronology. This is still uncertain time, never verified original UTC.
  if(repair.mode==='Normal'&&ops?.length===3&&ops[0].kind==='REPAIR_ASSESSMENT'&&ops[1].kind==='REPAIR_EXECUTION_START'&&
    ops[2].originId===finish.op.originId&&JSON.stringify(ops[1].dependencies)===JSON.stringify([ops[0].originId])&&
    JSON.stringify(ops[2].dependencies)===JSON.stringify([ops[1].originId])) {
    const assessment=await readSignedRepairPredecessor(identity,projectId,source,'REPAIR_ASSESSMENT',ops[0].effectId,trace);
    const start=await readSignedRepairPredecessor(identity,projectId,source,'REPAIR_EXECUTION_START',repair.currentExecutionStartId,trace);crewReadGuard(identity);
    const startInput=(start.op.repair as OfflineRecord).start as OfflineRecord;
    if(assessment.op.originId!==ops[0].originId||start.op.originId!==ops[1].originId||
      ops.some(op=>op.snapshotId!==finish.op.snapshotId)||startInput.assessmentId!==assessment.op.effectId||
      typeof input.claimedAt!=='string'||!Number.isFinite(Date.parse(input.claimedAt))||
      typeof startInput.claimedAt!=='string'||!Number.isFinite(Date.parse(startInput.claimedAt))||
      Date.parse(input.claimedAt)<Date.parse(String(startInput.claimedAt))||Date.parse(input.claimedAt)>Date.parse(outcome.serverReceivedAt))throw Error('repair_finish_required');
    finishAt=input.claimedAt;timeBasis='SIGNED_CLAIMED';
  }
  return {finishId:String(finish.op.effectId),executionStartId:String(repair.currentExecutionStartId),firstStartId:task.firstStartOriginId!,
    finishAt,packageId:ctx.packageId,itemId:ctx.itemId,bindingId:ctx.bindingId,assignmentId:task.assignmentId!,
    itemVersion:String(repair.itemVersion),signedFinishOriginId:String(finish.op.originId),timeBasis};
}

export async function readCurrentSignedRepairClaim(context:FieldContext,task:FieldTaskViewFact,trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
  return readSignedRepairClaim(currentSignedRepairIdentity(context),context.projectId,context.taskId,task,trace);
}

function sameReadback(a:unknown,b:unknown):boolean {
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const left=Object.keys(a),right=Object.keys(b);
  return left.length===right.length&&left.every(k=>Object.hasOwn(b,k)&&sameReadback((a as OfflineRecord)[k],(b as OfflineRecord)[k]));
}

/** A signed assessment remains signed custody; it is never inserted into the online journal. */
export async function readSignedRepairAssessment(identity:QueueIdentity,projectId:string,taskId:string,task:FieldTaskViewFact,
  trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace):Promise<SignedAssessmentSource> {
  const s=await readOfflineCrewTask(identity,projectId,taskId,undefined,trace);crewReadGuard(identity);
  const repair=validateRepairSnapshot(s.snapshot,identity),ctx=task.repairContext;
  if(!ctx||task.mode!=='CONDITIONAL_FT'||ctx.mode!=='FAST_TRACK'||repair.mode!=='FastTrack'||
    task.id!==taskId||task.projectId!==projectId||task.assignedToUserId!==identity.actor||task.purpose!=='PostRepair'||
    task.assignmentId!==s.snapshot.assignmentId||task.firstStartOriginId!==repair.originalCrewFirstStartId||
    ctx.packageId!==repair.packageId||ctx.itemId!==repair.itemId||ctx.bindingId!==repair.bindingId||
    ctx.itemVersion!==repair.itemVersion||ctx.status!=='Assigned'||repair.currentExecutionStartId!=null||repair.currentExecutionFinishId!=null)throw Error('repair_assessment_source_changed');
  const a=await readSignedRepairPredecessor(identity,projectId,{...s,repair},'REPAIR_ASSESSMENT',repair.currentAssessmentId,trace);crewReadGuard(identity);
  const endOrigin=trace?.begin('signed-origin');
  const actual=await readOfflineResource<OfflineItemReceipt>(identity,projectId,'origins',String(a.op.originId)).finally(() => endOrigin?.());crewReadGuard(identity);
  if(!actual||!actual.durableAcknowledgment||!['COMMITTED','REPLAYED'].includes(actual.state)||actual.kind!=='REPAIR_ASSESSMENT'||
    actual.originId!==a.op.originId||actual.effectId!==a.op.effectId||actual.canonicalOriginId!==a.op.originId||
    !sameReadback(actual.outcome,a.outcome))throw Error('repair_assessment_source_changed');
  const draft=await readHistoricalFieldDraft({actor:identity.actor,scope:identity.scope,environment:identity.environment,projectId,taskId},a.scope);crewReadGuard(identity);
  if(draft.actor!==identity.actor||draft.environment!==identity.environment||draft.projectId!==projectId||draft.taskId!==taskId||
    (draft.scope!==identity.scope&&draft.scope!==a.scope))throw Error('repair_assessment_source_changed');
  const assessment=(a.op.repair as OfflineRecord).assessment as OfflineRecord;
  if(!assessment||!Array.isArray(assessment.evidence)||!Array.isArray(assessment.measurements)||
    a.outcome.readiness!=='READY'||a.outcome.stage!=='PRE_EXECUTION'||a.outcome.firstStartId!==task.firstStartOriginId||
    assessment.fieldFirstStartId!==task.firstStartOriginId)throw Error('repair_assessment_source_changed');
  const codes=(repair.policy as {stopConditions?:unknown}|null)?.stopConditions;
  const stops=assessment.stopConditions===undefined&&Array.isArray(codes)&&codes.length===0?{}:assessment.stopConditions;
  if(!Array.isArray(codes)||!stops||typeof stops!=='object'||Array.isArray(stops)||new Set(codes).size!==codes.length||
    codes.some(code=>typeof code!=='string'||!code.trim()||(stops as OfflineRecord)[code]!==false)||
    Object.keys(stops).some(code=>!codes.includes(code)))throw Error('repair_assessment_source_changed');
  const evidence=(assessment.evidence as OfflineRecord[]).map(e=>{
    const c=draft.captures.find(c=>c.id===e.captureOriginId);
    if(e.fileId===null&&(!c?.verified||c.upload?.status!=='VERIFIED'||!isCrewResourceId(c.upload.fileId)||
      c.offlineUpload?.originId!==a.op.originId||(e.sizeBytes!=null&&e.sizeBytes!==c.size)))throw Error('repair_assessment_source_changed');
    const {sizeBytes,...original}=e;
    return {...original,fileId:e.fileId===null?c!.upload!.fileId:e.fileId};
  });
  const comparable={...assessment,stopConditions:undefined,evidence,
    measurements:(assessment.measurements as OfflineRecord[]).map(m=>({...m,value:m.value===null?null:Number((m.value as {decimal?:string})?.decimal??m.value)}))};
  if(!repairAssessmentMatchesDraft(comparable,draft))throw Error('repair_assessment_source_changed');
  return {identity:{actor:identity.actor,scope:identity.scope,environment:identity.environment,projectId,taskId,
    packageId:ctx.packageId,itemId:ctx.itemId,bindingId:ctx.bindingId,assignmentId:task.assignmentId!},
    assessmentId:String(a.op.effectId),firstStartId:task.firstStartOriginId!,itemVersion:ctx.itemVersion};
}
export async function readCurrentSignedRepairAssessment(context:FieldContext,task:FieldTaskViewFact,trace?: import('../utils/crewTaskOpenTrace').CrewTaskOpenTrace) {
  const identity=currentQueueIdentity();
  if(!identity||identity.actor!==context.actor||identity.scope!==context.scope||identity.environment!==context.environment)throw Error('repair_session_changed');
  return readSignedRepairAssessment(identity,context.projectId,context.taskId,task,trace);
}
