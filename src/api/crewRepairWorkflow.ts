import { measurementDraftIssues, fastTrackReason } from './crewFastTrackFeedback';
import { crewEvidenceGpsFields } from './crewEvidenceCoordinates';
import * as api from './crewApi';
import { sameRepairIdentity, repairAssessmentMatchesDraft, sameRepairAssessmentSource,
  type RepairIdentity, type RepairCommandIdentity, type RepairJournalRecord } from './crewRepairDraft';
import { openFieldRuntime, loadFieldDraft, readHistoricalFieldDraft, validateRepairClaimReadback, validateRepairSupplementReadback, type FieldDraft } from './crewFieldDraft';
import { repairRuntime, guard, guarded, timestamp, fresh, validateRepairReceipt, readRepairHistory, type RepairRuntime } from './crewRepairHistory';
export { repairRuntime, validateRepairReceipt, readRepairHistory, type RepairRuntime } from './crewRepairHistory';

async function firstStart(i: RepairIdentity,r: RepairRuntime,task: api.FieldTaskViewFact) {
  const first=await guarded(i,r,()=>r.api.getFieldTaskStartOriginReal(i.projectId,i.taskId));
  if(!api.isCrewResourceId(first.id) || first.id!==task.firstStartOriginId || first.taskId!==i.taskId ||
    first.assignmentId!==task.assignmentId)throw Error('repair_first_start_invalid');
  return first.id;
}
function commandIdentity(i: RepairIdentity,task: api.FieldTaskViewFact): RepairCommandIdentity {
  const ctx=task.repairContext!;
  return {...i,packageId:ctx.packageId,itemId:ctx.itemId,bindingId:ctx.bindingId,assignmentId:task.assignmentId!};
}
/** A validated API-146 denial is read evidence, never a rejected execution command. */
class FastTrackStartBlockedError extends Error {
  readonly missingReasons: readonly string[];
  constructor(reasons: string[]) {
    super('fasttrack_start_not_eligible');
    this.missingReasons=Object.freeze([...reasons]);
  }
}
/** API-146 is evaluated against this exact assessment and binding, never used as If-Match. */
async function requireFastTrackStart(i: RepairIdentity,r: RepairRuntime,task: api.FieldTaskViewFact,assessmentId: unknown) {
  if (task.mode !== 'CONDITIONAL_FT') return;
  const ctx=task.repairContext!;
  const read=await guarded(i,r,()=>r.api.getRepairEligibilityReal(i.projectId,ctx.packageId,ctx.itemId));
  const v=read.data;
  if(v&&v.itemId===ctx.itemId&&v.bindingId===ctx.bindingId&&v.assessmentId===assessmentId&&
    v.eligible===false&&v.activation==='INELIGIBLE'&&Array.isArray(v.missingReasons)&&v.missingReasons.length>0&&
    v.missingReasons.every(reason=>typeof reason==='string'&&!!reason.trim())&&
    /^h4-eligibility-v1-[a-f0-9]{64}$/.test(v.version)&&read.etag===`"${v.version}"`) {
    throw new FastTrackStartBlockedError(v.missingReasons);
  }
  if(!v||v.itemId!==ctx.itemId||v.bindingId!==ctx.bindingId||v.assessmentId!==assessmentId||
    v.eligible!==true||v.activation!=='ELIGIBLE'||!Array.isArray(v.missingReasons)||v.missingReasons.length!==0||
    v.policyState!=='CONFIGURED'||!api.isCrewResourceId(v.policyRevisionId)||
    typeof v.policyContentHash!=='string'||!/^[a-f0-9]{64}$/i.test(v.policyContentHash)||
    !timestamp(v.originalVerifiedStart)||!timestamp(v.executionExpiresAt)||
    Date.parse(v.originalVerifiedStart)>Date.parse(r.now())||Date.parse(v.executionExpiresAt)<=Date.parse(r.now())||
    Date.parse(v.executionExpiresAt)<=Date.parse(v.originalVerifiedStart)||
    !/^h4-eligibility-v1-[a-f0-9]{64}$/.test(v.version)||read.etag!==`"${v.version}"`)throw Error('fasttrack_start_not_eligible');
  const after=await fresh(i,r,commandIdentity(i,task));
  if(after.etag!==`"${task.version}"`||after.data.repairContext!.itemVersion!==ctx.itemVersion||
    r.api.repairExecutionBlock(after.data,after.etag,i.actor,'start'))throw Error('fasttrack_context_changed');
}
/** Separate entry point for signed admission; online callers still require file IDs. */
export function validateSignedRepairAssessment(body:Record<string,unknown>):void {
  validateRepairInputCore('assessment',body,true);
}
export function validateRepairInput(operation: 'assessment'|'start'|'finish'|'attempt'|'supplement',body: Record<string,unknown>): void {
  validateRepairInputCore(operation,body,false);
}
class RepairDraftInputError extends Error {}
export function repairDraftInputMessage(error: unknown): string | undefined {
  return error instanceof RepairDraftInputError ? error.message : undefined;
}

function validateRepairInputCore(operation: 'assessment'|'start'|'finish'|'attempt'|'supplement',body: Record<string,unknown>,signed:boolean):void {
  if(operation==='attempt' || operation==='supplement') {
    if(!api.isCrewResourceId(body.fieldSubmissionId)||
      (operation==='attempt'&&!api.isCrewResourceId(body.executionFinishId))||
      typeof body.expectedContentHash!=='string'||!/^[a-f0-9]{64}$/i.test(body.expectedContentHash))throw Error('repair_input_invalid');
    return;
  }
  if(!api.isCrewResourceId(body.originId)||(operation!=='finish'&&!api.isCrewResourceId(body.fieldFirstStartId))||
    (body.deviceId!=null&&!api.isCrewResourceId(body.deviceId)))throw Error('repair_input_invalid');
  if(operation==='start'||operation==='finish') {
    if(!api.isCrewResourceId(operation==='start'?body.assessmentId:body.executionStartId)||!timestamp(body.claimedAt)||
      (body.monotonicMilliseconds!=null&&(!Number.isSafeInteger(body.monotonicMilliseconds)||Number(body.monotonicMilliseconds)<0))||
      (body.bootId!=null&&(typeof body.bootId!=='string'||body.bootId.length>200)))throw Error('repair_input_invalid');
    return;
  }
  const measurements=body.measurements as api.FieldMeasurementInput[];
  const evidence=body.evidence as api.FieldEvidenceDeclaration[];
  if(Array.isArray(measurements)){const issues=measurementDraftIssues(measurements).filter(issue=>issue.invalid);if(issues.length)throw new RepairDraftInputError(issues.map(issue=>issue.message).join('\n')+'\nMở hồ sơ số đo để bổ sung.');}
  if(!Array.isArray(measurements)||!measurements.length||measurements.length>200 || measurements.some(m=>
    !api.isCrewResourceId(m.sampleId)||!m.type||!m.dimension||!m.unit||!m.instrument?.trim()||!m.method?.trim()||
    (m.value===null?m.state!=='UNKNOWN'||!m.unknownReason?.trim():m.state!=='KNOWN'||!Number.isFinite(m.value)||m.value<0)||
    ((m.latitude==null||m.longitude==null)?!m.locationReason?.trim():!Number.isFinite(m.latitude)||!Number.isFinite(m.longitude)||Math.abs(m.latitude)>90||Math.abs(m.longitude)>180)))throw Error('repair_measurements_required');
  if(!Array.isArray(evidence)||!evidence.length||evidence.length>100 || evidence.some(e=>
    !api.isCrewResourceId(e.captureOriginId)||!(api.isCrewResourceId(e.fileId)||(signed&&e.fileId===null))||!['BEFORE','MEASUREMENT'].includes(e.purpose)||
    !/^[a-f0-9]{64}$/i.test(e.checksumSha256)||!['image/jpeg','image/png'].includes(e.mediaType)||
    (e.capturedAt!=null&&!timestamp(e.capturedAt))))throw Error('repair_verified_evidence_required');
}
export async function prepareRepairAssessment(i: RepairIdentity,draft: FieldDraft|null,r=repairRuntime(i)) {
  guard(i,r);
  draft=draft && JSON.parse(JSON.stringify(draft));
  const response=await fresh(i,r),task=response.data;
  const block=r.api.repairExecutionBlock(task,response.etag,i.actor,'assessment');if(block)throw Error(block);
  const first=await firstStart(i,r,task);
  const source = task.fieldDiscoveryId ? await delegatedAssessment(i, r, task) : await localAssessment(i, r, draft);
  const payload={originId:r.uuid(),fieldFirstStartId:first,...source,deviceId:null};
  validateRepairInput('assessment',payload);
  const j=await guarded(i,r,()=>r.journal(i));
  return guarded(i,r,()=>j.prepare({identity:commandIdentity(i,task),operation:'assessment',key:r.uuid(),itemVersion:task.repairContext!.itemVersion,payload}));
}

function delegatedAssessment(i: RepairIdentity, r: RepairRuntime, task: api.FieldTaskViewFact, recorded?: Record<string, unknown>) {
  return guarded(i,r,()=>import('./crewFieldDiscovery').then(module=>module.readDiscoveryAssessmentSource(i, task,
    Array.isArray(recorded?.evidence) ? recorded.evidence : [])));
}

async function localAssessment(i: RepairIdentity, r: RepairRuntime, draft: FieldDraft|null) {
  if(!draft||!sameRepairIdentity(i,draft))throw Error('repair_field_source_invalid');
  const captures=draft.captures.filter(c=>c.purpose!=='AFTER');
  const evidence: api.FieldEvidenceDeclaration[]=[];
  for(const c of captures){
    if(!c.verified||!c.upload||!api.isCrewResourceId(c.upload.id))throw Error('repair_verified_evidence_required');
    const upload=await guarded(i,r,()=>r.api.getCrewUploadSession(c.upload!.id));
    const file=await guarded(i,r,()=>r.api.getCrewFileMetadata(c.upload!.fileId));
    if(upload.id!==c.upload.id||upload.fileId!==c.upload.fileId||upload.status!=='VERIFIED'||
      file.id!==c.upload.fileId||file.status!=='VERIFIED'||file.checksumSha256!==c.checksum||file.mediaType!==c.mediaType||file.sizeBytes!==c.size)throw Error('repair_verified_evidence_required');
    evidence.push({captureOriginId:c.id,fileId:file.id,purpose:c.purpose,checksumSha256:c.checksum,mediaType:c.mediaType,
      capturedAt:c.capturedAt,...crewEvidenceGpsFields(c.coordinates)});
  }
  return {measurements:draft.measurements,evidence,locationProof:draft.locationProof};
}
export async function prepareRepairStart(i: RepairIdentity,r=repairRuntime(i)) {
  const j=await guarded(i,r,()=>r.journal(i)),history=await guarded(i,r,()=>j.history()).then(rows=>rows.filter(row=>!row.rejectionResolved));
  if(history.some(c=>!['CONFIRMED','REJECTED'].includes(c.phase)))throw Error('repair_unresolved_command');
  const assessment=history.filter(c=>c.operation==='assessment').at(-1);
  if(!assessment) {
    const response=await fresh(i,r),task=response.data;
    const block=r.api.repairExecutionBlock(task,response.etag,i.actor,'start');if(block)throw Error(block);
    const source=await requireSignedAssessmentSource(i,r,task);
    await requireFastTrackStart(i,r,task,source.assessmentId);
    const latest=await requireSignedAssessmentSource(i,r,task);
    if(latest.assessmentId!==source.assessmentId)throw Error('repair_assessment_source_changed');
    const payload={originId:r.uuid(),fieldFirstStartId:source.firstStartId,assessmentId:source.assessmentId,claimedAt:r.now(),deviceId:null};
    validateRepairInput('start',payload);
    return guarded(i,r,()=>j.prepare({identity:commandIdentity(i,task),operation:'start',key:r.uuid(),itemVersion:source.itemVersion,payload}));
  }
  if(assessment?.phase!=='CONFIRMED'||assessment.receipt?.data.readiness!=='READY')throw Error('repair_assessment_required');
  if(!assessment?.receipt)throw Error('repair_assessment_required');
  validateRepairReceipt(assessment,assessment.receipt.data,`"${assessment.receipt.itemVersion}"`);
  const response=await fresh(i,r,assessment.identity),task=response.data;
  const block=r.api.repairExecutionBlock(task,response.etag,i.actor,'start');if(block)throw Error(block);
  if(task.repairContext!.itemVersion!==assessment.receipt.itemVersion)throw Error('repair_stale_assessment');
  const first=await firstStart(i,r,task);
  if(first!==assessment.payload.fieldFirstStartId)throw Error('repair_first_start_invalid');
  await requireCurrentAssessmentSource(i,r,task,assessment);
  await requireFastTrackStart(i,r,task,assessment.receipt.data.id);
  await requireCurrentAssessmentSource(i,r,task,assessment);
  const payload={originId:r.uuid(),fieldFirstStartId:first,assessmentId:assessment.receipt.data.id,claimedAt:r.now(),deviceId:null};
  validateRepairInput('start',payload);
  return guarded(i,r,()=>j.prepare({identity:commandIdentity(i,task),operation:'start',key:r.uuid(),itemVersion:task.repairContext!.itemVersion,payload}));
}
async function requireSignedAssessmentSource(i:RepairIdentity,r:RepairRuntime,task:api.FieldTaskViewFact,command?:RepairJournalRecord) {
  if(task.mode!=='CONDITIONAL_FT'||task.repairContext?.mode!=='FAST_TRACK')throw Error('repair_assessment_required');
  const source=await guarded(i,r,()=>r.signedAssessment?r.signedAssessment(task):
    import('./crewSignedRepairClaim').then(m=>m.readCurrentSignedRepairAssessment(i,task)));
  const expected=commandIdentity(i,task);
  if(!source||Object.entries(expected).some(([k,v])=>source.identity?.[k as keyof typeof expected]!==v)||
    !api.isCrewResourceId(source.assessmentId)||source.firstStartId!==task.firstStartOriginId||
    source.itemVersion!==task.repairContext.itemVersion||
    (command&&(source.assessmentId!==command.payload.assessmentId||source.itemVersion!==command.itemVersion||source.firstStartId!==command.payload.fieldFirstStartId)))throw Error('repair_assessment_source_changed');
  if(await firstStart(i,r,task)!==source.firstStartId)throw Error('repair_first_start_invalid');
  return source;
}
async function requireCurrentAssessmentSource(i: RepairIdentity,r: RepairRuntime,task: api.FieldTaskViewFact,assessment: RepairJournalRecord) {
  if(task.fieldDiscoveryId){
    const source=await delegatedAssessment(i,r,task,assessment.payload);
    if(!sameRepairAssessmentSource(assessment.payload,{...source,fieldFirstStartId:assessment.payload.fieldFirstStartId}))
      throw Error('repair_assessment_source_changed');
    return;
  }
  const draft=await guarded(i,r,()=>r.fieldDraft?r.fieldDraft():readRepairFieldDraft(i));
  if(!sameRepairIdentity(i,draft)||!repairAssessmentMatchesDraft(assessment.payload,draft))throw Error('repair_assessment_source_changed');
}
async function signedStartSource(i: RepairIdentity,r: RepairRuntime,task: api.FieldTaskViewFact,requireVersion: boolean) {
  return guarded(i,r,()=>import('./crewSignedRepairClaim').then(m=>m.readCurrentSignedFastTrackStart(i,task,requireVersion)));
}

function mayUseSignedFinish(history: RepairJournalRecord[], task: api.FieldTaskViewFact) {
  const execution = history.filter(row => row.operation !== 'attempt' && row.operation !== 'supplement');
  return execution.length === 0 || task.repairContext?.mode === 'FAST_TRACK' &&
    execution.at(-1)?.operation === 'start' &&
    execution.every(row => row.phase === 'CONFIRMED' && ['assessment','start'].includes(row.operation));
}

/** Finish is an explicit physical event following a confirmed execution-start receipt. */
export async function prepareRepairFinish(i: RepairIdentity,r=repairRuntime(i)) {
  const j=await guarded(i,r,()=>r.journal(i)),history=await readRepairHistory(i,r);
  const start=history.at(-1);
  if(start&&(start.operation!=='start'||start.phase!=='CONFIRMED'||!start.receipt))throw Error('repair_start_required');
  const response=await fresh(i,r,start?.identity),task=response.data;
  const block=r.api.repairExecutionBlock(task,response.etag,i.actor,'finish');if(block)throw Error(block);
  if(!start&&task.repairContext?.mode!=='FAST_TRACK')throw Error('repair_start_required');
  if(start&&task.repairContext!.itemVersion!==start.receipt!.itemVersion)throw Error('repair_reconciliation_pending');
  const signed=start?null:await signedStartSource(i,r,task,true);
  if(await firstStart(i,r,task)!==(start?.payload.fieldFirstStartId??signed?.firstStartId))throw Error('repair_first_start_invalid');
  const payload={originId:r.uuid(),executionStartId:start?.receipt?.data.id??signed?.executionStartId,claimedAt:r.now(),deviceId:null};
  validateRepairInput('finish',payload);
  return guarded(i,r,()=>j.prepare({identity:commandIdentity(i,task),operation:'finish',key:r.uuid(),itemVersion:task.repairContext!.itemVersion,payload}));
}
/** Fresh API-096 readback is mandatory, including on exact replay of an unknown intake. */
async function attemptSource(i: RepairIdentity,r: RepairRuntime,task: api.FieldTaskViewFact,finish: RepairJournalRecord|null,sourceIdentity:RepairIdentity=i) {
  if (r.signedP1Attempt) {
    if (finish) throw Error('repair_history_requires_reconciliation');
    return guarded(i,r,()=>r.signedP1Attempt!(task));
  }
  const draft=await guarded(i,r,()=>r.fieldDraft?r.fieldDraft():sameRepairIdentity(i,sourceIdentity)?readRepairFieldDraft(i):readHistoricalFieldDraft(i,sourceIdentity.scope));
  if (!draft) throw Error('repair_claim_required');
  const claim=draft.repairClaim,cmd=draft.command,ctx=task.repairContext!;
  const signed=!finish?await guarded(i,r,()=>r.signedRepairClaim?r.signedRepairClaim(task):
    import('./crewSignedRepairClaim').then(m=>m.readCurrentSignedRepairClaim(i,task))):null;
  // Snapshot itemVersion is current concurrency, not the historical finish's
  // identity. Intake replay still compares the frozen claim to its command.
  if(signed&&(!claim?.signedFinishOriginId||Object.entries(signed).some(([k,v])=>k!=='itemVersion'&&claim[k as keyof typeof claim]!==v)))throw Error('repair_claim_source_changed');
  const finishId=finish?.receipt?.data.id??signed?.finishId,executionStartId=finish?.payload.executionStartId??signed?.executionStartId;
  const itemVersion=finish?.receipt?.itemVersion??claim?.itemVersion;
  const afterBound=finish?.receipt?.data.verifiedOriginalAt??signed?.finishAt;
  const exactDossier = !finish && !!draft.offlineRepair && !!signed &&
    task.mode===(draft.offlineRepair.fastTrack?'CONDITIONAL_FT':'NORMAL') &&
    signed.timeBasis==='SIGNED_CLAIMED' && r.normalOfflineDraftScope===draft.scope &&
    sameRepairIdentity({...sourceIdentity,scope:draft.scope},draft);
  if((!sameRepairIdentity(sourceIdentity,draft)&&!exactDossier)||!claim||!cmd||cmd.phase!=='confirmed'||(!finish?.receipt&&!signed)||
    cmd.assignmentId!==task.assignmentId||claim.assignmentId!==task.assignmentId||claim.bindingId!==ctx.bindingId||
    claim.packageId!==ctx.packageId||claim.itemId!==ctx.itemId||claim.itemVersion!==itemVersion||
    claim.finishId!==finishId||claim.executionStartId!==executionStartId||
    claim.firstStartId!==task.firstStartOriginId||cmd.body.startOriginId!==task.firstStartOriginId||
    cmd.responseId!==task.latestSubmissionId||draft.result?.id!==cmd.responseId||!api.isCrewResourceId(cmd.responseId))throw Error('repair_claim_required');
  const read=await guarded(i,r,()=>r.api.getFieldSubmissionDetailReal(i.projectId,i.taskId,cmd.responseId!));
  validateRepairClaimReadback(read.data,cmd.body);
  if(read.data.id!==cmd.responseId||read.data.taskId!==i.taskId||read.data.contentHash!==draft.result.contentHash||
    (finish&&finish.receipt?.data.timeProvenance!=='SERVER_ONLINE')||!timestamp(afterBound)||
    Date.parse(read.data.serverReceivedAt)<Date.parse(afterBound))throw Error('repair_claim_readback_invalid');
  const after=(cmd.body.evidence??[]).filter(e=>e.purpose==='AFTER');
  if(!after.length||after.some(e=>e.attemptChecklist!=='POST_REPAIR_CAPTURE'||!e.capturedAt||
    !timestamp(afterBound)||Date.parse(e.capturedAt)<Date.parse(afterBound)))throw Error('repair_after_camera_required');
  for(const e of cmd.body.evidence??[]) {
    if(!api.isCrewResourceId(e.fileId))throw Error('repair_verified_evidence_required');
    const file=await guarded(i,r,()=>r.api.getFieldEvidenceReal(i.projectId,i.taskId,e.fileId!));
    if(file.fileId!==e.fileId||file.state!=='VERIFIED'||file.checksum!==e.checksumSha256||file.mediaType!==e.mediaType)throw Error('repair_verified_evidence_required');
  }
  return {fieldSubmissionId:read.data.id,expectedContentHash:read.data.contentHash,executionFinishId:claim.finishId};
}
export async function prepareRepairAttempt(i: RepairIdentity,r=repairRuntime(i)) {
  const j=await guarded(i,r,()=>r.journal(i)),history=await readRepairHistory(i,r),last=history.at(-1);
  const finish=last?.operation==='finish' ? last : null;
  if(finish&&(finish.phase!=='CONFIRMED'||!finish.receipt))throw Error('repair_finish_required');
  const response=await fresh(i,r,last?.identity),task=response.data;
  if(!finish&&!mayUseSignedFinish(history,task))throw Error('repair_finish_required');
  const block=r.api.repairExecutionBlock(task,response.etag,i.actor,'attempt');if(block)throw Error(block);
  if(finish&&ctxVersion(task)!==finish.receipt!.itemVersion)throw Error('repair_reconciliation_pending');
  await firstStart(i,r,task);
  const payload={...await attemptSource(i,r,task,finish)};
  if(!finish&&!r.normalOfflineDraftScope&&!r.signedP1Attempt){const draft=await guarded(i,r,()=>r.fieldDraft?r.fieldDraft():readRepairFieldDraft(i));if(draft.repairClaim?.itemVersion!==ctxVersion(task))throw Error('repair_reconciliation_pending');}
  validateRepairInput('attempt',payload);
  return guarded(i,r,()=>j.prepare({identity:commandIdentity(i,task),operation:'attempt',key:r.uuid(),itemVersion:ctxVersion(task),payload}));
}

/** An online closeout can use immutable server evidence without adopting a prior login's draft. */
async function recoveredAttemptSource(i: RepairIdentity, r: RepairRuntime, response: Awaited<ReturnType<typeof fresh>>,
  finish: RepairJournalRecord | undefined, firstStartId: string, replay = false) {
  const task = response.data, ctx = task.repairContext!, time = ctx.executionTime;
  const start = time?.start, end = time?.finish, submissionId = task.latestSubmissionId;
  const posted = replay ? ctx.attempt : null;
  if (task.mode !== 'NORMAL' || ctx.mode !== 'NORMAL' || r.normalOfflineDraftScope || r.signedP1Attempt ||
      !api.isCrewResourceId(submissionId) || task.status !== 'Submitted' || task.purpose !== 'PostRepair' ||
      ctx.finalDecision != null || (posted ? posted.effectiveSubmissionId !== submissionId :
        !!ctx.attempt || !!r.api.repairExecutionBlock(task,response.etag,i.actor,'attempt')))
    throw Error('repair_claim_readback_invalid');
  if (!finish?.receipt || finish.operation !== 'finish' || finish.phase !== 'CONFIRMED' ||
      time?.taskId !== i.taskId || time.assignmentId !== task.assignmentId || time.bindingId !== ctx.bindingId ||
      !Array.isArray(time.missingReasons) || time.missingReasons.length ||
      !start || !end || start.originalActorId !== i.actor || end.originalActorId !== i.actor ||
      start.timeProvenance !== 'VERIFIED_ONLINE' || end.timeProvenance !== 'VERIFIED_ONLINE' ||
      start.effectId !== finish.payload.executionStartId || end.effectId !== finish.receipt.data.id ||
      !timestamp(start.verifiedOriginalAt) || !timestamp(end.verifiedOriginalAt) || !timestamp(finish.receipt.data.verifiedOriginalAt) ||
      Date.parse(start.verifiedOriginalAt) > Date.parse(end.verifiedOriginalAt) ||
      Date.parse(end.verifiedOriginalAt) !== Date.parse(finish.receipt.data.verifiedOriginalAt))
    throw Error('repair_finish_required');
  const {data} = await guarded(i,r,()=>r.api.getFieldSubmissionDetailReal(i.projectId,i.taskId,submissionId));
  const binding = data.currentRepair, evidence = data.evidence, refs = data.evidenceReferences;
  if (data.id !== submissionId || data.taskId !== i.taskId || data.rootId !== data.id || data.parentId !== null || data.revision !== 1 ||
      data.captureType !== 'REPAIR_CLAIM' || data.repaired !== true || data.unrepairedReason != null ||
      typeof data.contentHash !== 'string' || !/^[a-f0-9]{64}$/i.test(data.contentHash) ||
      !timestamp(data.serverReceivedAt) || Date.parse(data.serverReceivedAt) < Date.parse(end.verifiedOriginalAt) ||
      !timestamp(data.originalReviewDueAt) || Date.parse(data.originalReviewDueAt) <= Date.parse(data.serverReceivedAt) ||
      !binding || binding.itemId !== ctx.itemId || binding.bindingId !== ctx.bindingId || binding.itemVersion !== ctx.itemVersion ||
      binding.attemptId !== (posted?.attemptId ?? null) || binding.effectiveSubmissionId !== (posted?.effectiveSubmissionId ?? null) ||
      binding.isEffectiveSubmission !== !!posted || !evidence?.some(e=>e.purpose === 'AFTER') ||
      !refs || refs.length !== evidence.length || new Set(evidence.map(e=>e.captureOriginId)).size !== evidence.length)
    throw Error('repair_claim_readback_invalid');

  // If this device has a FIELD receipt, preserve it and compare its immutable command.
  // An unresolved FIELD write must be reconciled in its own workflow first.
  const archived = await guarded(i,r,async()=>r.fieldDraft ? r.fieldDraft() : (await openFieldRuntime(i)).recoveryRead!());
  if (archived?.offlineRepair || archived?.repairClaim?.signedFinishOriginId) throw Error('repair_signed_command_pending');
  const local = archived?.command;
  if (local) {
    if (local.phase !== 'confirmed' || local.assignmentId !== task.assignmentId || local.body.startOriginId !== firstStartId ||
        local.responseId !== submissionId || archived?.result?.id !== submissionId || archived.result.contentHash !== data.contentHash)
      throw Error('repair_field_recovery_pending');
    validateRepairClaimReadback(data,local.body);
  }
  for (const e of evidence) {
    const links = refs.filter(ref=>ref.captureOriginId === e.captureOriginId);
    const ref = links[0];
    if (!api.isCrewResourceId(e.captureOriginId) || !api.isCrewResourceId(e.fileId) || !/^[a-f0-9]{64}$/i.test(e.checksumSha256) ||
        links.length !== 1 || !api.isCrewResourceId(ref.evidenceLinkId) || ref.fileId !== e.fileId ||
        ref.originalActorId !== i.actor || ref.checksumSha256 !== e.checksumSha256 || ref.offlineAdmissionId != null || ref.grantId != null)
      throw Error('repair_claim_readback_invalid');
    if (e.purpose === 'AFTER' && (e.attemptChecklist !== 'POST_REPAIR_CAPTURE' || !timestamp(e.capturedAt) ||
        Date.parse(e.capturedAt) < Date.parse(end.verifiedOriginalAt!) || Date.parse(e.capturedAt) > Date.parse(data.serverReceivedAt)))
      throw Error('repair_after_camera_required');
  }
  const files = await guarded(i,r,()=>Promise.all(evidence.map(e=>r.api.getFieldEvidenceReal(i.projectId,i.taskId,e.fileId!))));
  if (files.some((file,index)=>file.fileId !== evidence[index].fileId || file.state !== 'VERIFIED' ||
      file.checksum !== evidence[index].checksumSha256 || file.mediaType !== evidence[index].mediaType))
    throw Error('repair_verified_evidence_required');
  const payload = {fieldSubmissionId:data.id,expectedContentHash:data.contentHash,executionFinishId:end.effectId};
  validateRepairInput('attempt',payload);
  return {payload,fieldReviewDueAt:data.originalReviewDueAt};
}

export async function readRecoveredRepairAttempt(i: RepairIdentity, r = repairRuntime(i)) {
  const rows = await readRepairHistory(i,r), finish = rows.at(-1);
  if (rows.some(row=>row.phase !== 'CONFIRMED' || !['assessment','start','finish'].includes(row.operation)))
    throw Error('repair_history_requires_reconciliation');
  const response = await fresh(i,r,finish?.identity), task = response.data;
  if (finish?.receipt?.itemVersion !== ctxVersion(task)) throw Error('repair_reconciliation_pending');
  const first = await firstStart(i,r,task);
  if (!rows.some(row=>row.operation === 'start' && row.payload.fieldFirstStartId === first &&
      row.receipt?.data.id === finish?.payload.executionStartId)) throw Error('repair_first_start_invalid');
  const source = await recoveredAttemptSource(i,r,response,finish,first);
  return {...source,identity:commandIdentity(i,task),itemVersion:ctxVersion(task)};
}

export async function prepareRecoveredRepairAttempt(i: RepairIdentity, selectedSubmissionId: string, r = repairRuntime(i)) {
  const source = await readRecoveredRepairAttempt(i,r);
  if (source.payload.fieldSubmissionId !== selectedSubmissionId) throw Error('repair_claim_source_changed');
  const j = await guarded(i,r,()=>r.journal(i));
  return guarded(i,r,()=>j.prepare({...source,operation:'attempt',key:r.uuid()}));
}
function matchesSupplementMode(task:api.FieldTaskViewFact) {
  return (task.mode==='NORMAL' && task.repairContext?.mode==='NORMAL') ||
    (task.mode==='CONDITIONAL_FT' && task.repairContext?.mode==='FAST_TRACK');
}
/** Prepare API-159 only after a real API-095/096 revision and current SUPPLEMENT review proof. */
async function supplementSource(i:RepairIdentity,draft:FieldDraft,r:RepairRuntime,task:api.FieldTaskViewFact,alreadyBound=false,sourceIdentity=i) {
  const s=draft.supplement,claim=draft.repairClaim,cmd=draft.command,ctx=task.repairContext,attempt=ctx?.attempt;
  if(!sameRepairIdentity(sourceIdentity,draft)||!s||!claim||cmd?.phase!=='confirmed'||!draft.result||!attempt||
    !matchesSupplementMode(task)||!ctx||ctx.finalDecision!=null||
    claim.assignmentId!==task.assignmentId||cmd.assignmentId!==task.assignmentId||claim.firstStartId!==task.firstStartOriginId||
    cmd.body.startOriginId!==task.firstStartOriginId||claim.bindingId!==ctx.bindingId||claim.packageId!==ctx.packageId||claim.itemId!==ctx.itemId||
    s.attemptId!==attempt.attemptId||cmd.responseId!==draft.result.id||task.latestSubmissionId!==draft.result.id||
    (alreadyBound?attempt.effectiveSubmissionId!==draft.result.id:
      attempt.effectiveSubmissionId!==s.parentId||attempt.review?.decision!=='SUPPLEMENT'||attempt.review.reviewId!==s.reviewId))throw Error('repair_supplement_source_invalid');
  const read=await guarded(i,r,()=>r.api.getFieldSubmissionDetailReal(i.projectId,i.taskId,draft.result!.id));
  validateRepairSupplementReadback(read.data,cmd.body,s);
  if(read.data.id!==draft.result.id||read.data.taskId!==i.taskId||read.data.contentHash!==draft.result.contentHash)throw Error('repair_supplement_source_invalid');
  const parent=await guarded(i,r,()=>r.api.getFieldSubmissionDetailReal(i.projectId,i.taskId,s.parentId));
  if(parent.data.id!==s.parentId||parent.data.taskId!==i.taskId||parent.data.rootId!==s.rootId||parent.data.revision!==s.revision||
    parent.data.contentHash!==s.contentHash||parent.data.captureType!=='REPAIR_CLAIM'||parent.data.repaired!==true)throw Error('repair_supplement_source_invalid');
  const after=(cmd.body.evidence??[]).filter(e=>e.purpose==='AFTER');
  if(!timestamp(claim.finishAt)||!after.length||after.some(e=>e.attemptChecklist!=='POST_REPAIR_CAPTURE'||!timestamp(e.capturedAt)||Date.parse(e.capturedAt)<Date.parse(claim.finishAt)))throw Error('repair_after_camera_required');
  for(const e of cmd.body.evidence??[]) {
    if(!api.isCrewResourceId(e.fileId))throw Error('repair_verified_evidence_required');
    const file=await guarded(i,r,()=>r.api.getFieldEvidenceReal(i.projectId,i.taskId,e.fileId!));
    if(file.fileId!==e.fileId||file.state!=='VERIFIED'||file.checksum!==e.checksumSha256||file.mediaType!==e.mediaType)throw Error('repair_verified_evidence_required');
  }
}
export async function prepareRepairSupplement(i: RepairIdentity, draft: FieldDraft, r=repairRuntime(i)) {
  guard(i,r);
  if(!sameRepairIdentity(i,draft)||!draft.command||draft.command.phase!=='confirmed'||!draft.result?.contentHash||
    !api.isCrewResourceId(draft.result.id)||draft.result.taskId!==i.taskId) throw Error('repair_supplement_source_invalid');
  const response=await guarded(i,r,()=>r.api.getFieldInspectionTaskDetailReal(i.projectId,i.taskId));
  r.api.validateCrewTaskDetail(response.data,response.etag,i.projectId,i.taskId,i.actor);
  const task=response.data,ctx=task.repairContext,attempt=ctx?.attempt;
  if(!ctx||!matchesSupplementMode(task)||!api.isCrewResourceId(task.assignmentId)||!api.isCrewResourceId(ctx.packageId)||
    !api.isCrewResourceId(ctx.itemId)||!api.isCrewResourceId(ctx.bindingId)||!api.isRepairItemVersion(ctx.itemVersion)||
    !attempt||!api.isCrewResourceId(attempt.attemptId)||!api.isCrewResourceId(attempt.effectiveSubmissionId)||
    draft.command.body.parentSubmissionId!==attempt.effectiveSubmissionId||
    !attempt.review||attempt.review.decision!=='SUPPLEMENT') throw Error('repair_supplement_not_allowed');
  const block=r.api.repairSupplementBlock(task,response.etag,i.actor);if(block)throw Error(block);
  await supplementSource(i,draft,r,task);
  const latest=await fresh(i,r,commandIdentity(i,task));
  if(latest.data.repairContext!.itemVersion!==ctx.itemVersion||latest.data.repairContext!.attempt?.review?.reviewId!==attempt.review.reviewId||
    latest.data.repairContext!.attempt?.effectiveSubmissionId!==attempt.effectiveSubmissionId)throw Error('repair_supplement_not_allowed');
  const payload={fieldSubmissionId:draft.result.id,expectedContentHash:draft.result.contentHash};
  validateRepairInput('supplement',payload);
  const j=await guarded(i,r,()=>r.journal(i));
  return guarded(i,r,()=>j.prepare({identity:{...i,packageId:ctx.packageId,itemId:ctx.itemId,bindingId:ctx.bindingId,assignmentId:task.assignmentId!},
    operation:'supplement',key:r.uuid(),itemVersion:ctx.itemVersion,payload}));
}
function ctxVersion(task: api.FieldTaskViewFact) {return task.repairContext!.itemVersion;}
const locks=new Set<string>();
function dossierAttemptReadback(record: RepairJournalRecord, task: api.FieldTaskViewFact) {
  const ctx = task.repairContext, attempt = ctx?.attempt;
  if (!ctx || !((task.mode==='NORMAL' && ctx.mode==='NORMAL') ||
      (task.mode==='CONDITIONAL_FT' && ctx.mode==='FAST_TRACK')) ||
      !['Submitted','Reviewed','CorrectionRequired','Confirmed'].includes(ctx.status) ||
      !attempt || attempt.attemptId!==record.receipt?.data.attemptId ||
      attempt.effectiveSubmissionId!==record.payload.fieldSubmissionId)
    throw Error('repair_reconciliation_pending');
}
/** Only explicit UI calls enter this dispatcher. No background/online listener sends commands. */
export async function dispatchRepair(i: RepairIdentity,key: string,r=repairRuntime(i)) {
  const lock=JSON.stringify([i.environment,i.actor,i.projectId,i.taskId]);
  if(locks.has(lock))throw Error('repair_busy');locks.add(lock);
  try {
    const j=await guarded(i,r,()=>r.journal(i));let c=await guarded(i,r,()=>j.historicalRead(key));
    if(!c||!['assessment','start','finish','attempt','supplement'].includes(c.operation))throw Error('repair_operation_disabled');
    if(c.phase==='CONFIRMED') {
      await readRepairHistory(i,r);
      if(c.operation==='attempt'&&(c.fieldReviewDueAt||r.normalOfflineDraftScope||r.signedP1Attempt))dossierAttemptReadback(c,(await fresh(i,r,c.identity)).data);
      return c;
    }
    const response=await fresh(i,r,c.identity),task=response.data;
    if(c.phase==='REJECTED')return c;
    if(c.phase==='ACKNOWLEDGED'&&c.operation==='attempt'&&(c.fieldReviewDueAt||r.normalOfflineDraftScope||r.signedP1Attempt)){
      validateRepairReceipt(c,c.receipt!.data,`"${c.receipt!.itemVersion}"`);
      dossierAttemptReadback(c,task);
      return guarded(i,r,()=>j.transition(key,'CONFIRMED'));
    }
    const first=['supplement'].includes(c.operation)?null:await firstStart(i,r,task);
    if(['assessment','start'].includes(c.operation)&&first!==c.payload.fieldFirstStartId)throw Error('repair_first_start_invalid');
    validateRepairInput(c.operation as 'assessment'|'start'|'finish'|'attempt'|'supplement',c.payload);
    if(c.operation==='start') {
      const previous=(await guarded(i,r,()=>j.history())).filter(row=>!row.rejectionResolved&&row.operation==='assessment').at(-1);
      if(!previous) {
        if(task.mode!=='CONDITIONAL_FT'||task.repairContext?.mode!=='FAST_TRACK')throw Error('repair_assessment_required');
        // Only first dispatch consumes editable source. Unknown outcomes replay the frozen command.
        if(c.phase==='PREPARED')await requireSignedAssessmentSource(i,r,task,c);
      } else {
      if(!previous.receipt || previous.phase!=='CONFIRMED' || previous.receipt.data.readiness!=='READY' ||
          previous.receipt.data.id!==c.payload.assessmentId || previous.receipt.itemVersion!==c.itemVersion)throw Error('repair_assessment_required');
      validateRepairReceipt(previous,previous.receipt.data,`"${previous.receipt.itemVersion}"`);
      if(c.phase==='PREPARED')await requireCurrentAssessmentSource(i,r,task,previous);
      }
    }
    if(c.operation==='finish'||c.operation==='attempt') {
      const history=(await guarded(i,r,()=>j.history())).filter(row=>!row.rejectionResolved);
      const previous=history.find(row=>row.operation===(c!.operation==='finish'?'start':'finish'));
      const signedAttempt=c.operation==='attempt'&&!previous&&mayUseSignedFinish(history,task);
      const signedFinish=c.operation==='finish'&&!previous&&task.repairContext?.mode==='FAST_TRACK'&&
        history.every(row=>row.key===c!.key);
      const mixedStart=signedFinish?await signedStartSource(i,r,task,c.phase==='PREPARED'):null;
      if(mixedStart&&(mixedStart.executionStartId!==c.payload.executionStartId||mixedStart.firstStartId!==first))
        throw Error('repair_history_requires_reconciliation');
      if(!signedAttempt&&!signedFinish&&(previous?.phase!=='CONFIRMED'||!previous.receipt||previous.receipt.data.id!==
        (c.operation==='finish'?c.payload.executionStartId:c.payload.executionFinishId)||
        previous.receipt.itemVersion!==c.itemVersion))throw Error('repair_history_requires_reconciliation');
      if(previous)validateRepairReceipt(previous,previous.receipt!.data,`"${previous.receipt!.itemVersion}"`);
      const start=history.find(row=>row.operation==='start');
      const mixedAfter=c.operation==='attempt'&&!!previous&&!start&&task.repairContext?.mode==='FAST_TRACK';
      if(mixedAfter){
        const signed=await signedStartSource(i,r,task,false);
        if(signed.firstStartId!==first||signed.executionStartId!==previous.payload.executionStartId)throw Error('repair_first_start_invalid');
      }else if(!signedAttempt&&!signedFinish&&start?.payload.fieldFirstStartId!==first)throw Error('repair_first_start_invalid');
      if(c.operation==='attempt') {
        if(c.fieldReviewDueAt) {
          const source=await recoveredAttemptSource(i,r,response,previous,first!,c.phase==='PENDING');
          if(Date.parse(source.fieldReviewDueAt)!==Date.parse(c.fieldReviewDueAt)||
            Object.entries(source.payload).some(([k,v])=>c!.payload[k]!==v))throw Error('repair_claim_source_changed');
        } else {
          const source=await attemptSource(i,r,task,previous??null,c.identity);
          if(signedAttempt&&!r.normalOfflineDraftScope&&!r.signedP1Attempt){const draft=await guarded(i,r,()=>r.fieldDraft?r.fieldDraft():sameRepairIdentity(i,c!.identity)?readRepairFieldDraft(i):readHistoricalFieldDraft(i,c!.identity.scope));if(draft.repairClaim?.itemVersion!==c.itemVersion)throw Error('repair_claim_source_changed');}
          if(Object.entries(source).some(([k,v])=>c!.payload[k]!==v))throw Error('repair_claim_source_changed');
        }
      }
    } else if(c.operation==='supplement') {
      const ctx=task.repairContext,attempt=ctx?.attempt;
      if(!matchesSupplementMode(task)||!ctx||!attempt||
        (c.phase==='PREPARED' && c.payload.fieldSubmissionId===attempt.effectiveSubmissionId)||
        (c.phase==='PREPARED' && (!attempt.review||attempt.review.decision!=='SUPPLEMENT')) ||
        (c.phase!=='PREPARED' && !attempt.review && attempt.effectiveSubmissionId!==c.payload.fieldSubmissionId))
        throw Error('repair_supplement_not_allowed');
      const draft=await guarded(i,r,()=>r.fieldDraft?r.fieldDraft():sameRepairIdentity(i,c!.identity)?readRepairFieldDraft(i):readHistoricalFieldDraft(i,c!.identity.scope));
      const bound=attempt.effectiveSubmissionId===c.payload.fieldSubmissionId;
      await supplementSource(i,draft,r,task,bound,c.identity);
      if(draft.result?.id!==c.payload.fieldSubmissionId||draft.result?.contentHash!==c.payload.expectedContentHash)throw Error('repair_supplement_source_invalid');
    }
    const firstDispatch=c.phase==='PREPARED';
    if(c.phase==='PREPARED') {
      const block=c.operation==='supplement'?null:r.api.repairExecutionBlock(task,response.etag,i.actor,c.operation as 'assessment'|'start'|'finish'|'attempt');
      if(block)throw Error(block);
      if(task.repairContext!.itemVersion!==c.itemVersion)throw Error('repair_stale_assessment');
      if(c.operation==='assessment'&&task.fieldDiscoveryId)await requireCurrentAssessmentSource(i,r,task,c);
      if(c.operation==='start') {
        await requireFastTrackStart(i,r,task,c.payload.assessmentId);
        const assessment=(await guarded(i,r,()=>j.history())).filter(row=>!row.rejectionResolved&&row.operation==='assessment').at(-1);
        if(assessment)await requireCurrentAssessmentSource(i,r,task,assessment);
        else await requireSignedAssessmentSource(i,r,task,c);
      }
      c=await guarded(i,r,()=>j.transition(key,'PENDING'));
    }
    if(c.phase==='PENDING') {
      let response: {data: api.RepairAssessmentView|api.RepairExecutionStartView|api.RepairExecutionFinishView|api.RepairAttemptIntakeView;etag:string};
      const command=c;
      try {
        response=await guarded(i,r,async()=>command.operation==='supplement'?r.api.supplementRepairAttemptReal(i.projectId,command.identity.packageId,command.identity.itemId,i.taskId,
            command.payload as unknown as api.RepairAttemptSupplementInput,command.ifMatch,command.key):command.operation==='assessment'?
          r.api.submitRepairAssessmentReal(i.projectId,command.identity.packageId,command.identity.itemId,i.taskId,
            command.payload as unknown as api.RepairMeasurementAssessmentInput,command.ifMatch,command.key):
          command.operation==='start'?r.api.startRepairExecutionReal(i.projectId,command.identity.packageId,command.identity.itemId,i.taskId,
            command.payload as unknown as api.RepairExecutionStartInput,command.ifMatch,command.key):
          command.operation==='finish'?r.api.finishRepairExecutionReal(i.projectId,command.identity.packageId,command.identity.itemId,i.taskId,
            command.payload as unknown as api.RepairExecutionFinishInput,command.ifMatch,command.key):
          r.api.submitRepairAttemptReal(i.projectId,command.identity.packageId,command.identity.itemId,i.taskId,
            command.payload as unknown as api.RepairAttemptSubmitInput,command.ifMatch,command.key));
      } catch(e) {
        guard(i,r);
        const error=e as {response?:{status?:number;data?:{code?:unknown}}};
        const status=error.response?.status;
        // A replay rejection only describes this request, not an earlier unknown outcome.
        if(firstDispatch&&status&&[400,403,404,422,428].includes(status)) {
          const code=error.response?.data?.code;
          await guarded(i,r,()=>j.transition(key,'REJECTED',{rejection:{status,code:typeof code==='string'?code.slice(0,200):null}},true));
        }
        throw e;
      }
      const receipt=validateRepairReceipt(c,{...response.data},response.etag);
      c=await guarded(i,r,()=>j.transition(key,'ACKNOWLEDGED',{receipt}));
    }
    if(c.phase==='ACKNOWLEDGED') {
      validateRepairReceipt(c,c.receipt!.data,`"${c.receipt!.itemVersion}"`);
      const read=(await fresh(i,r,c.identity)).data;
      if(c.operation==='supplement') {
        const a=read.repairContext?.attempt;
        if(!a||a.attemptId!==c.receipt!.data.attemptId||a.effectiveSubmissionId!==c.payload.fieldSubmissionId||
          (a.review!==null&&a.review.decision!=='ACCEPT')) throw Error('repair_reconciliation_pending');
      } else if(c.operation==='attempt'&&(c.fieldReviewDueAt||r.normalOfflineDraftScope||r.signedP1Attempt))dossierAttemptReadback(c,read);
      else if(read.repairContext!.itemVersion!==c.receipt!.itemVersion || read.repairContext!.status!==(c.operation==='assessment'?'Assigned':c.operation==='attempt'?'Submitted':'InProgress'))throw Error('repair_reconciliation_pending');
      c=await guarded(i,r,()=>j.transition(key,'CONFIRMED'));
    }
    return c;
  } finally {locks.delete(lock);}
}
/** Explicit user confirmation resolves a proved first-dispatch rejection; never sends HTTP mutation. */
export async function resolveRepairRejection(i: RepairIdentity,key: string,r=repairRuntime(i)) {
  const history=await readRepairHistory(i,r,true),command=history.find(c=>c.key===key);
  if(!command||command.phase!=='REJECTED'||history.at(-1)?.key!==key||
    history.some(c=>!['CONFIRMED','REJECTED'].includes(c.phase)))throw Error('repair_rejection_resolution_blocked');
  const response=await fresh(i,r,command.identity),task=response.data;
  const block=r.api.repairExecutionBlock(task,response.etag,i.actor,command.operation as 'assessment'|'start'|'finish'|'attempt');
  if(block)throw Error(block);
  if(task.repairContext!.itemVersion!==command.itemVersion)throw Error('repair_reconciliation_pending');
  const first=await firstStart(i,r,task);
  if(['assessment','start'].includes(command.operation)&&first!==command.payload.fieldFirstStartId)throw Error('repair_first_start_invalid');
  const prior=history.filter(c=>c.key!==key&&!c.rejectionResolved);
  if(prior.some(c=>c.phase!=='CONFIRMED'))throw Error('repair_history_requires_reconciliation');
  if(command.operation!=='assessment'){
    const previous=prior.at(-1),required=command.operation==='start'?'assessment':command.operation==='finish'?'start':'finish';
    const id=command.operation==='start'?command.payload.assessmentId:command.operation==='finish'?command.payload.executionStartId:command.payload.executionFinishId;
    if(command.operation==='start'&&!previous)await requireSignedAssessmentSource(i,r,task,command);
    else if(command.operation==='finish'&&!previous&&task.repairContext?.mode==='FAST_TRACK'){
      const signed=await signedStartSource(i,r,task,true);
      if(signed.executionStartId!==id||signed.firstStartId!==first)throw Error('repair_history_requires_reconciliation');
    }else if(command.operation==='attempt'&&previous?.operation!=='finish'&&mayUseSignedFinish(prior,task)){
      const source=await attemptSource(i,r,task,null,command.identity);
      if(Object.entries(source).some(([k,v])=>command.payload[k]!==v))throw Error('repair_claim_source_changed');
    }else if(previous?.operation!==required||!previous.receipt||previous.receipt.data.id!==id||previous.receipt.itemVersion!==command.itemVersion)throw Error('repair_history_requires_reconciliation');
  }
  const j=await guarded(i,r,()=>r.journal(i));
  await guarded(i,r,()=>j.resolveRejection(key,commandIdentity(i,task),task.repairContext!.itemVersion));
}
export async function readRepairFieldDraft(i: RepairIdentity) {
  const runtime=await openFieldRuntime(i);return loadFieldDraft(i,runtime);
}
export function repairErrorMessage(e: unknown): string {
  const inputMessage=repairDraftInputMessage(e);
  if(inputMessage)return inputMessage;
  if(e instanceof FastTrackStartBlockedError) {
    const handover=e.missingReasons.some(reason=>['ROAD_HANDOVER_MAPPING_UNKNOWN','EXECUTION_ROADNOTHANDEDOVER'].includes(reason));
    const coverage=e.missingReasons.includes('COVERAGE_MAPPING_UNKNOWN');
    if(handover||coverage) {
      const missing=[handover?'bàn giao tuyến':null,coverage?'phạm vi bảo hành hoặc bảo trì':null].filter(Boolean).join(' và ');
      return `Chưa thể bắt đầu: máy chủ chưa xác nhận ${missing}. Cần Giám sát xác nhận nguồn và phạm vi áp dụng; ảnh và số đo đã gửi được giữ nguyên.`;
    }
    return 'Chưa thể bắt đầu: '+e.missingReasons.map(reason=>fastTrackReason(reason).message).join('\n');
  }
  const status=(e as {response?:{status?:number}})?.response?.status;
  if(status===401||status===403)return 'Phiên hoặc quyền đội sửa chữa không còn hợp lệ. Lệnh được giữ để đối soát.';
  if(status===409||status===412||status===428)return 'Chưa xác nhận kết quả do phiên bản hoặc điều kiện lệnh. Giữ nguyên lệnh và khóa gửi mới; đối soát lệnh gốc.';
  const code=e instanceof Error?e.message:'';
  const messages: Record<string,string>={
    field_observation_online_start_required:'Nhiệm vụ phát sinh cần có mạng để bắt đầu thi công.',
    field_observation_grant_not_active:'Quyền sửa nhanh đã hết hạn hoặc bị thu hồi. Liên hệ quản lý dự án.',
    field_observation_parent_assignment_changed:'Phân công nhiệm vụ gốc đã thay đổi. Tải lại nhiệm vụ.',
    field_observation_location_changed:'Vị trí ghi nhận đã thay đổi. Đối chiếu lại với quản lý dự án.',
    field_observation_scope_conflict:'Phạm vi ghi nhận trùng với phạm vi thi công khác.',
    repair_rejection_proof_missing:'Chưa có bằng chứng lệnh cũ bị từ chối ở lần gửi đầu. Cần nguồn đối soát máy chủ cho khóa lệnh này; tiếp tục giữ khóa tạo mới.',
    repair_rejection_resolution_blocked:'Chưa đủ bằng chứng giải quyết lệnh bị từ chối. Giữ nguyên lịch sử và khóa tạo lệnh mới.',
    repair_measurements_required:'Cần số đo hoặc lý do chưa đo, dụng cụ, phương pháp và lý do thiếu GPS quan sát.',
    repair_verified_evidence_required:'Cần ảnh trước sửa hoặc đo kiểm đúng nháp đội sửa chữa, đã được máy chủ xác minh và khớp mã kiểm tra toàn vẹn.',
    repair_first_start_invalid:'Mốc bắt đầu đầu tiên không khớp nhiệm vụ hoặc phân công hiện tại. Đã khóa lệnh.',
    repair_binding_changed:'Liên kết hoặc phân công đã thay đổi. Giữ lịch sử để đối soát.',
    repair_stale_assessment:'Phiên bản hạng mục đã thay đổi sau đánh giá trước sửa. Chưa được bắt đầu thi công.',
    repair_assessment_source_changed:'Số đo, ảnh hoặc vị trí đã thay đổi sau đánh giá. Gửi lại đánh giá trước sửa để máy chủ kiểm tra dữ liệu mới rồi mới bắt đầu thi công.',
    repair_previous_session_unresolved:'Có lệnh phiên cũ chưa rõ kết quả. Cần xác nhận trước khi gửi lại nguyên lệnh; có thể thực thi lần đầu.',
    repair_history_requires_reconciliation:'Lịch sử sửa chữa cần đối soát trước khi tạo lệnh mới.',
    repair_session_changed:'Phiên đội sửa chữa đã thay đổi. Đã dừng thao tác và giữ lệnh cũ.',
    repair_finish_required:'Cần biên nhận kết thúc thi công đã được đối soát trước khi lập và nộp hồ sơ.',
    repair_start_required:'Cần biên nhận bắt đầu thi công đã được đối soát trước khi kết thúc.',
    repair_claim_required:'Cần hồ sơ sửa chữa gốc, đã xác nhận bằng dữ liệu đọc lại từ máy chủ, khớp phiên thi công hiện tại.',
    repair_claim_source_changed:'Nguồn thi công hoặc phiên bản đã thay đổi. Giữ nháp và đối soát trước khi gửi.',
    repair_after_camera_required:'Cần ảnh sau sửa chụp trực tiếp sau thời điểm kết thúc được máy chủ xác nhận và xác nhận hiện trạng sau sửa.',
    repair_signed_command_pending:'Đang có gói lệnh sửa chữa ký ngoại tuyến chưa đối soát xong cho hạng mục này. Hãy đồng bộ và đối soát trước khi tiếp tục.',
    repair_claim_readback_invalid:'Hồ sơ đọc lại chưa khớp nguồn, nội dung hoặc thời điểm thi công. Đã khóa tiếp nhận.',
    repair_field_recovery_pending:'Cần đối soát hồ sơ hiện trường đã lưu trước khi gửi hồ sơ hoàn tất.',
    repair_reconciliation_pending:'Phiên bản hoặc trạng thái máy chủ chưa khớp biên nhận. Giữ lệnh và đối soát.',
    repair_supplement_not_allowed:'Chỉ bản nộp hiện hành có yêu cầu SUPPLEMENT từ máy chủ mới được gửi bổ sung.',
    repair_supplement_source_invalid:'Cần bản đo kiểm bổ sung đã được máy chủ xác minh trước khi liên kết với lượt sửa chữa.',
    repair_fasttrack_mutation_disabled:'Luồng sửa nhanh chưa mở thao tác thay đổi trên ứng dụng.',
    fasttrack_start_not_eligible:'Máy chủ chưa xác nhận đủ điều kiện sửa nhanh cho đánh giá này. Đọc lại điều kiện trước khi tiếp tục.',
    fasttrack_context_changed:'Phân công hoặc phiên bản đã thay đổi khi kiểm tra điều kiện sửa nhanh. Vui lòng tải lại.',
  };
  if(messages[code])return messages[code];
  return 'Chưa xác nhận được kết quả hoặc dữ liệu đầu vào. Lệnh đã lưu được giữ nguyên; tải lại và đối soát trước khi tiếp tục.';
}
