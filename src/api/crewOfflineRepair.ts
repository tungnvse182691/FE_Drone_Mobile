import type { QueueIdentity } from '../offline/upload-queue';
import { crewEvidenceGpsFields } from './crewEvidenceCoordinates';
import { signedCaptureReady, currentFieldContext, readHistoricalFieldDraft, openFieldRuntime, loadFieldDraft, type FieldDraft } from './crewFieldDraft';
import { discoveryRequiresOnlineStart, readOfflineCrewTask } from './crewOfflineField';
import { validateRepairSnapshot, type SourceSnapshot } from './crewOfflineWorkflow';
import { readSignedRepairPredecessor as previous } from './crewSignedRepairClaim';
import { crewReadGuard } from './crewSafetyWorkflow';
import { isCrewResourceId } from './crewApi';
import { validateRepairInput, validateSignedRepairAssessment } from './crewRepairWorkflow';
import { confirmedOnlineFastTrackStart, openRepairJournal, repairAssessmentMatchesDraft } from './crewRepairDraft';
import { openOfflineJournal, sameOfflinePartition, type OfflinePrepareGuard } from './crewOfflineJournal';
import { repairCoreHash, type OfflineRecord } from './crewOfflineProtocol';
import { prepareSignedRepairBatch } from '../offline/crewSignedSync';
import { generateChecksum } from '../offline/checksum';
import { uuidv4 } from '../utils/uuid';
import { readCrewTimeObservation } from './crewOfflineTimeAnchor';
import { readOfflineFastTrackEligibility, offlineFastTrackPersistenceGuard } from './crewOfflinePreparation';
import { normalOfflinePin, normalOfflineLocalClaim, readFastTrackDossierSource } from './crewNormalOfflineSource';
import { normalOfflineFinish, validateNormalOfflineProgress } from './crewNormalOfflineState';
import { initDatabase, openDatabase } from '../offline/database';

/** Physical events are explicit, independent actions. Never convert local online commands
 * or infer canonical effects from locally ACKed transport. Snapshot refresh is
 * required between these bounded operations; pending packets remain immutable. */
async function source(identity:QueueIdentity,projectId:string,taskId:string) {
  const s=await readOfflineCrewTask(identity,projectId,taskId);crewReadGuard(identity);
  if(hasFastTrackP1Snapshot(s.snapshot))throw Error('fast_track_offline_batch_invalid');
  const repair=validateRepairSnapshot(s.snapshot,identity);
  if(s.facts.status!=='InProgress'||repair.currentExecutionFinishId!=null)throw Error('offline_repair_not_available');
  return {...s,repair};
}
async function stopSourceForTask(identity:QueueIdentity,projectId:string,taskId:string) {
  const s=await readOfflineCrewTask(identity,projectId,taskId);crewReadGuard(identity);
  if(hasFastTrackP1Snapshot(s.snapshot)){
    fastTrackP1Authority(s.snapshot,projectId,identity.actor);
    return {...s,repair:validateRepairSnapshot(s.snapshot,identity)};
  }
  const repair=validateRepairSnapshot(s.snapshot,identity);
  if(s.facts.status!=='InProgress'||repair.currentExecutionFinishId!=null)throw Error('offline_repair_not_available');
  return {...s,repair};
}
type Source=Awaited<ReturnType<typeof source>>;
const stopConditionsKind='CREW_OFFLINE_REPAIR_STOP_CONDITIONS';
function freezeStopConditions(values:unknown):Record<string,boolean|null>|undefined {
  if(values===undefined)return undefined;
  if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length>100||
    Object.entries(values).some(([code,value])=>!code.trim()||code.length>200||(value!==null&&typeof value!=='boolean')))
    throw Error('offline_fasttrack_assessment_source_required');
  return Object.fromEntries(Object.entries(values)) as Record<string,boolean|null>;
}
function validateStopConditions(repair:Source['repair'],values:Record<string,boolean|null>|undefined) {
  const codes=(repair.policy as {stopConditions?:unknown}|null)?.stopConditions;
  if(repair.mode!=='FastTrack'||!Array.isArray(codes)||codes.length>100||
    codes.some(code=>typeof code!=='string'||!code.trim()||code.length>200)||new Set(codes).size!==codes.length||
    codes.some(code=>!values||!Object.prototype.hasOwnProperty.call(values,code))||
    Object.keys(values??{}).some(code=>!codes.includes(code)))throw Error('offline_fasttrack_assessment_source_required');
}
function stopConditionsSource(identity:QueueIdentity,projectId:string,taskId:string,s:Pick<Source,'repair'|'snapshot'>) {
  const r=s.repair,v=s.snapshot;
  if(r.mode!=='FastTrack'||v.taskId!==taskId||v.originalActorId!==identity.actor||
    !['authorizationId','policyRevisionId'].every(k=>isCrewResourceId(r[k]))||
    typeof r.policyContentHash!=='string'||!/^[a-f0-9]{64}$/i.test(r.policyContentHash))throw Error('offline_fasttrack_assessment_source_required');
  const identityKey=[identity.environment,identity.role,identity.actor,identity.partition,identity.scope,projectId,taskId];
  const binding=JSON.stringify([...identityKey,
    v.id,v.contentHash,v.taskVersion,v.assignmentId,v.deviceRegistrationId,
    r.packageId,r.itemId,r.bindingId,r.itemVersion,r.authorizationId,r.policyRevisionId,r.policyContentHash,
    r.originalCrewFirstStartId,r.currentAssessmentId,(r.policy as {stopConditions?:unknown}|null)?.stopConditions]);
  return {id:stopConditionsKind+':'+binding,binding};
}
/** Capture the displayed source before any async work. Never rebind user observations to a refreshed policy. */
export function offlineRepairStopConditionsBinding(identity:QueueIdentity,projectId:string,taskId:string,snapshot:SourceSnapshot):string {
  crewReadGuard(identity);
  return stopConditionsSource(identity,projectId,taskId,{snapshot,repair:validateRepairSnapshot(snapshot,identity)}).binding;
}
function requireExpectedBinding(actual:string,expected:string|undefined) {
  if(expected!==undefined&&actual!==expected)throw Error('offline_fasttrack_assessment_source_required');
}
/** Saved observations are draft data, never execution authority or a signed receipt. */
export async function readOfflineRepairStopConditions(identity:QueueIdentity,projectId:string,taskId:string,expectedBinding?:string):Promise<Record<string,boolean|null>|null> {
  const s=await stopSourceForTask(identity,projectId,taskId);crewReadGuard(identity);
  const expected=stopConditionsSource(identity,projectId,taskId,s);
  requireExpectedBinding(expected.binding,expectedBinding);
  const db=openDatabase();await initDatabase(db);crewReadGuard(identity);
  const row=await db.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',expected.id,stopConditionsKind);crewReadGuard(identity);
  const current=await stopSourceForTask(identity,projectId,taskId);crewReadGuard(identity);
  if(stopConditionsSource(identity,projectId,taskId,current).binding!==expected.binding)throw Error('offline_fasttrack_assessment_source_required');
  if(!row)return null;
  let saved:{binding?:string;values?:unknown};
  try {saved=JSON.parse(row.payload);}catch {throw Error('offline_fasttrack_assessment_source_required');}
  if(saved?.binding!==expected.binding)throw Error('offline_fasttrack_assessment_source_required');
  const values=freezeStopConditions(saved.values);
  if(!values)throw Error('offline_fasttrack_assessment_source_required');
  validateStopConditions(current.repair,values);
  return values;
}
export async function saveOfflineRepairStopConditions(identity:QueueIdentity,projectId:string,taskId:string,values:Record<string,boolean|null>,expectedBinding?:string):Promise<void> {
  const observations=freezeStopConditions(values);
  if(!observations)throw Error('offline_fasttrack_assessment_source_required');
  const s=await stopSourceForTask(identity,projectId,taskId);crewReadGuard(identity);
  validateStopConditions(s.repair,observations);
  const expected=stopConditionsSource(identity,projectId,taskId,s);
  requireExpectedBinding(expected.binding,expectedBinding);
  const db=openDatabase();await initDatabase(db);crewReadGuard(identity);
  await db.withExclusiveTransactionAsync(async tx=>{
    crewReadGuard(identity);
    const current=await stopSourceForTask(identity,projectId,taskId);crewReadGuard(identity);
    if(stopConditionsSource(identity,projectId,taskId,current).binding!==expected.binding)throw Error('offline_fasttrack_assessment_source_required');
    validateStopConditions(current.repair,observations);
    const now=new Date().toISOString();
    await tx.runAsync('INSERT OR REPLACE INTO local_draft (id,kind,payload,created_at,updated_at) VALUES (?,?,?,?,?)',
      expected.id,stopConditionsKind,JSON.stringify({binding:expected.binding,values:observations}),now,now);
    crewReadGuard(identity);
  });
  crewReadGuard(identity);
}
function freezeDraft(identity:QueueIdentity,projectId:string,taskId:string,input:FieldDraft,historical=false):FieldDraft {
  const draft=JSON.parse(JSON.stringify(input,(_k,v)=>{if(typeof v==='number'&&!Number.isFinite(v))throw Error('repair_measurements_required');return v;})) as FieldDraft;
  if(draft.actor!==identity.actor||(!historical&&draft.scope!==identity.scope)||draft.environment!==identity.environment||draft.projectId!==projectId||draft.taskId!==taskId||draft.command||draft.result||draft.supplement||draft.repairClaim)throw Error('repair_field_source_invalid');
  return draft;
}
async function prepare(identity:QueueIdentity,projectId:string,s:Source,kind:string,action:string,key:string,input:OfflineRecord,expectedBinding?:string,sourceGuard?:()=>Promise<void>) {
  const rows=await (await openOfflineJournal(identity)).list();crewReadGuard(identity);
  if(rows.some(row=>row.projectId===projectId&&row.phase==='RECONCILED'&&row.proof.kind==='signed-field-batch'&&
    sameOfflinePartition(row.identity,identity)&&
    (JSON.parse(row.body).operations as OfflineRecord[]).some(op=>op.kind===kind&&op.snapshotId===s.snapshot.id&&
      op.taskId===s.snapshot.taskId&&op.assignmentId===s.snapshot.assignmentId&&
      (op.repair as OfflineRecord|null)?.resourceId===s.repair.itemId)))throw Error('offline_repair_snapshot_refresh_required');
  if(rows.some(row=>row.projectId===projectId&&row.proof.kind==='signed-field-batch'&&row.phase!=='RECONCILED'&&
    sameOfflinePartition(row.identity,identity)&&
    (JSON.parse(row.body).operations as OfflineRecord[]).some(op=>String(op.kind).startsWith('REPAIR_')&&
      op.taskId===s.snapshot.taskId&&op.assignmentId===s.snapshot.assignmentId&&
      (op.repair as OfflineRecord|null)?.resourceId===s.repair.itemId)))throw Error('offline_repair_pending_reconciliation');
  const timeObservation = s.repair.mode === 'Normal' &&
    (kind === 'REPAIR_EXECUTION_START' || kind === 'REPAIR_EXECUTION_FINISH')
    ? await readCrewTimeObservation(identity, projectId, s.registrationId, s.deviceId).catch(() => null)
    : null;
  crewReadGuard(identity);
  const op:OfflineRecord={schemaVersion:timeObservation ? 2 : 1,originId:input.originId,effectId:input.originId,kind,originalActorId:identity.actor,sourceDeviceId:s.deviceId,
    snapshotId:s.snapshot.id,taskId:s.snapshot.taskId,assignmentId:s.snapshot.assignmentId,taskVersion:s.snapshot.taskVersion,
    dependencies:[],claimedFinishedAt:null,fieldAction:null,fieldStart:null,fieldSubmission:null,
    repair:{resourceId:s.repair.itemId,action,start:null,finish:null,assessment:null,[key]:input},
    ...(timeObservation ? {timeObservation} : {})};
  op.corePayloadHash=await repairCoreHash(op,generateChecksum);crewReadGuard(identity);
  if(expectedBinding!==undefined){
    const current=await source(identity,projectId,s.snapshot.taskId);crewReadGuard(identity);
    requireExpectedBinding(stopConditionsSource(identity,projectId,s.snapshot.taskId,current).binding,expectedBinding);
  }
  const beforePersist=expectedBinding!==undefined||s.repair.mode==='FastTrack'&&kind==='REPAIR_EXECUTION_START'?async()=>{
    if(sourceGuard)await sourceGuard();
    crewReadGuard(identity);
    const current=await source(identity,projectId,s.snapshot.taskId);crewReadGuard(identity);
    requireExpectedBinding(stopConditionsSource(identity,projectId,s.snapshot.taskId,current).binding,
      expectedBinding??stopConditionsSource(identity,projectId,s.snapshot.taskId,s).binding);
    if(kind==='REPAIR_EXECUTION_START')await readOfflineFastTrackEligibility(identity,projectId,current.snapshot);
    crewReadGuard(identity);
  }:undefined;
  const persistenceGuard=s.repair.mode==='FastTrack'&&kind==='REPAIR_EXECUTION_START'
    ?await offlineFastTrackPersistenceGuard(identity,projectId,s.snapshot):undefined;
  crewReadGuard(identity);
  return prepareSignedRepairBatch(identity,projectId,s.registrationId,[op],generateChecksum,beforePersist,sourceGuard!==undefined,persistenceGuard);
}
export async function prepareOfflineRepairAssessment(identity:QueueIdentity,projectId:string,taskId:string,input:FieldDraft,stopConditions?:Record<string,boolean|null>,expectedBinding?:string) {
  // Freeze explicit observations before awaiting source/media. Missing is never false.
  const observations=freezeStopConditions(stopConditions);
  const draft=freezeDraft(identity,projectId,taskId,input),s=await source(identity,projectId,taskId);crewReadGuard(identity);
  if(discoveryRequiresOnlineStart(s.facts))throw Error('field_observation_online_start_required');
  if(s.repair.state!=='Assigned'||s.repair.currentAssessmentId!=null||s.repair.currentExecutionStartId!=null)throw Error('offline_repair_not_available');
  if(s.repair.mode==='FastTrack') {
    validateStopConditions(s.repair,observations);
    requireExpectedBinding(stopConditionsSource(identity,projectId,taskId,s).binding,expectedBinding);
  } else if(observations!==undefined)throw Error('offline_fasttrack_assessment_source_required');
  if(!isCrewResourceId(s.repair.originalCrewFirstStartId))throw Error('offline_repair_first_start_required');
  const captures=draft.captures.filter(c=>c.purpose!=='AFTER');
  if(captures.some(c=>!signedCaptureReady(c)))throw Error('repair_verified_evidence_required');
  const payload:OfflineRecord={originId:uuidv4(),fieldFirstStartId:s.repair.originalCrewFirstStartId,measurements:draft.measurements,
    evidence:captures.map(c=>({captureOriginId:c.id,fileId:c.upload?.fileId??null,purpose:c.purpose,...(c.size!=null?{sizeBytes:c.size}:{}),
      checksumSha256:c.checksum,mediaType:c.mediaType,capturedAt:c.capturedAt,...crewEvidenceGpsFields(c.coordinates)})),
    locationProof:draft.locationProof,deviceId:s.deviceId,...(observations===undefined?{}:{stopConditions:observations})};
  validateSignedRepairAssessment(payload);
  payload.measurements=draft.measurements.map(m=>({...m,value:m.value===null?null:{decimal:String(m.value)}}));
  return prepare(identity,projectId,s,'REPAIR_ASSESSMENT','assessment','assessment',payload,
    s.repair.mode==='FastTrack'?stopConditionsSource(identity,projectId,taskId,s).binding:undefined);
}
export function prepareOfflineRepairStart(identity:QueueIdentity,projectId:string,taskId:string,input?:FieldDraft) {
  return prepareRepairStart(identity,projectId,taskId,input);
}

type RecordLocalStart = (s:Source,payload:OfflineRecord,proof:Awaited<ReturnType<typeof readOfflineFastTrackEligibility>>,guard:OfflinePrepareGuard)=>Promise<FieldDraft>;
function prepareRepairStart(identity:QueueIdentity,projectId:string,taskId:string,input?:FieldDraft):ReturnType<typeof prepare>;
function prepareRepairStart(identity:QueueIdentity,projectId:string,taskId:string,input:FieldDraft,recordLocally:RecordLocalStart):Promise<FieldDraft>;
async function prepareRepairStart(identity:QueueIdentity,projectId:string,taskId:string,input?:FieldDraft,recordLocally?:RecordLocalStart) {
  const supplied=input?freezeDraft(identity,projectId,taskId,input,true):null,s=await source(identity,projectId,taskId);crewReadGuard(identity);
  if(discoveryRequiresOnlineStart(s.facts))throw Error('field_observation_online_start_required');
  if(s.repair.state!=='Assigned'||s.repair.currentExecutionStartId!=null)throw Error('offline_repair_not_available');
  if(s.repair.mode==='Normal'&&(!isCrewResourceId(s.repair.approvedBy)||
    typeof s.repair.approvedPlanHash!=='string'||s.repair.approvedPlanHash!==s.repair.proposalPlanHash))throw Error('offline_repair_not_available');
  if(s.repair.mode==='FastTrack')await readOfflineFastTrackEligibility(identity,projectId,s.snapshot);
  crewReadGuard(identity);
  const rows=await (await openOfflineJournal(identity)).list();crewReadGuard(identity);
  if(rows.some(row=>row.projectId===projectId&&row.proof.kind==='revocation'&&row.proof.registrationId===s.registrationId))throw Error('offline_device_revocation_requires_online_check');
  const hasSignedAssessment=rows.some(row=>row.projectId===projectId&&row.proof.kind==='signed-field-batch'&&
    sameOfflinePartition(row.identity,identity)&&(JSON.parse(row.body).operations as OfflineRecord[]).some(op=>op.kind==='REPAIR_ASSESSMENT'&&op.taskId===taskId));
  // A current server assessment may predate this installation. The downloaded
  // snapshot and exact API-146 proof pin it; do not fabricate a signed predecessor.
  // Existing local lineage, including rejected/uncertain history, still requires
  // the complete receipt and draft checks below.
  if(s.repair.mode==='FastTrack'&&!hasSignedAssessment){
    if(recordLocally)throw Error('offline_repair_predecessor_required');
    if(supplied)throw Error('repair_assessment_source_changed');
    const sourceGuard=async()=>{
      const currentRows=await (await openOfflineJournal(identity)).list();crewReadGuard(identity);
      if(currentRows.some(row=>row.projectId===projectId&&row.proof.kind==='signed-field-batch'&&sameOfflinePartition(row.identity,identity)&&
        (JSON.parse(row.body).operations as OfflineRecord[]).some(op=>op.kind==='REPAIR_ASSESSMENT'&&op.taskId===taskId)))throw Error('repair_assessment_source_changed');
      const db=openDatabase();await initDatabase(db);crewReadGuard(identity);
      const drafts=await db.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind=?','T05B_FIELD');crewReadGuard(identity);
      if(drafts.some(row=>{const d=JSON.parse(row.payload) as FieldDraft;return d.actor===identity.actor&&d.environment===identity.environment&&d.projectId===projectId&&d.taskId===taskId;}))throw Error('repair_assessment_source_changed');
    };
    await sourceGuard();crewReadGuard(identity);
    const payload={originId:uuidv4(),fieldFirstStartId:s.repair.originalCrewFirstStartId,assessmentId:s.repair.currentAssessmentId,claimedAt:new Date().toISOString(),deviceId:s.deviceId,monotonicMilliseconds:null,bootId:null};
    await readOfflineFastTrackEligibility(identity,projectId,s.snapshot);crewReadGuard(identity);
    validateRepairInput('start',payload);
    return prepare(identity,projectId,s,'REPAIR_EXECUTION_START','execution-start','start',payload,undefined,sourceGuard);
  }
  const a=await previous(identity,projectId,s,'REPAIR_ASSESSMENT',s.repair.currentAssessmentId);crewReadGuard(identity);
  const context=supplied?null:currentFieldContext(projectId,taskId);
  if(!supplied&&!context)throw Error('field_session_changed');
  const draft=supplied??freezeDraft(identity,projectId,taskId,await readHistoricalFieldDraft(context!,a.scope),true);crewReadGuard(identity);
  if(draft.scope!==identity.scope&&draft.scope!==a.scope)throw Error('repair_field_source_invalid');
  const assessment=(a.op.repair as OfflineRecord).assessment as OfflineRecord;
  // Typed decimals are wire wrappers; comparison uses the original finite draft domain.
  const failSource=(stage:string)=>Object.assign(Error('repair_assessment_source_changed'),{repairDiagStage:stage});
  const evidence=(assessment.evidence as OfflineRecord[]).map(e=>{
    const c=draft.captures.find(c=>c.id===e.captureOriginId);
    if(e.fileId===null){
      if(!c)throw failSource('evidence_missing');
      if(!c.verified||c.upload?.status!=='VERIFIED'||!c.upload.fileId)throw failSource('evidence_unverified');
      if(c.offlineUpload?.originId!==a.op.originId)throw failSource('evidence_origin_mismatch');
      if(e.sizeBytes!=null&&e.sizeBytes!==c.size)throw failSource('evidence_size_mismatch');
    }
    const {sizeBytes,...original}=e;
    return {...original,fileId:e.fileId===null?c!.upload!.fileId:e.fileId};
  });
  const comparable={...assessment,evidence,measurements:(assessment.measurements as OfflineRecord[]).map(m=>({...m,value:m.value===null?null:Number((m.value as {decimal?:string})?.decimal??m.value)}))};
  if(a.outcome.readiness!=='READY'||a.outcome.stage!=='PRE_EXECUTION')throw failSource('readiness_mismatch');
  if(a.outcome.firstStartId!==s.repair.originalCrewFirstStartId||assessment.fieldFirstStartId!==s.repair.originalCrewFirstStartId)throw failSource('first_start_mismatch');
  if(s.repair.mode==='FastTrack'){
    const observations=freezeStopConditions(assessment.stopConditions);
    validateStopConditions(s.repair,observations);
    if(Object.values(observations??{}).some(value=>value!==false))throw failSource('stop_condition_unresolved');
  }
  // Stop observations belong to the committed predecessor, not the refreshed draft snapshot.
  // Validate their pinned policy above; compare editable measurements/evidence independently.
  if(!repairAssessmentMatchesDraft(s.repair.mode==='FastTrack'?{...comparable,stopConditions:undefined}:comparable,draft))throw failSource('draft_source_mismatch');
  const payload={originId:uuidv4(),fieldFirstStartId:s.repair.originalCrewFirstStartId,assessmentId:s.repair.currentAssessmentId,claimedAt:new Date().toISOString(),deviceId:s.deviceId,monotonicMilliseconds:null,bootId:null};
  // Re-read at the event boundary after draft/media awaits. Admission still checks current server time.
  const proof=s.repair.mode==='FastTrack'?await readOfflineFastTrackEligibility(identity,projectId,s.snapshot):null;
  crewReadGuard(identity);
  validateRepairInput('start',payload);
  if(recordLocally){
    if(!proof)throw Error('offline_fasttrack_authority_source_required');
    const guard=await offlineFastTrackPersistenceGuard(identity,projectId,s.snapshot,proof);
    crewReadGuard(identity);
    return recordLocally(s,payload,proof,guard);
  }
  return prepare(identity,projectId,s,'REPAIR_EXECUTION_START','execution-start','start',payload);
}
async function fastTrackExecutionOperation(identity:QueueIdentity,s:Source,step:'start'|'finish',input:OfflineRecord,start?:OfflineRecord) {
  const op:OfflineRecord={schemaVersion:1,originId:input.originId,effectId:input.originId,
    kind:step==='start'?'REPAIR_EXECUTION_START':'REPAIR_EXECUTION_FINISH',originalActorId:identity.actor,sourceDeviceId:s.deviceId,
    snapshotId:s.snapshot.id,taskId:s.snapshot.taskId,assignmentId:s.snapshot.assignmentId,taskVersion:s.snapshot.taskVersion,
    dependencies:start?[start.originId]:[],claimedFinishedAt:step==='finish'?input.claimedAt:null,
    fieldAction:null,fieldStart:null,fieldSubmission:null,
    repair:{resourceId:s.repair.itemId,action:'execution-'+step,assessment:null,start:null,finish:null,[step]:input}};
  op.corePayloadHash=await repairCoreHash(op,generateChecksum);crewReadGuard(identity);
  return op;
}

/** A durable assessment and its retained API-146 proof are required before recording START. */
export async function recordFastTrackOfflineStep(identity:QueueIdentity,projectId:string,taskId:string,step:'start'|'finish') {
  crewReadGuard(identity);
  const context=currentFieldContext(projectId,taskId);
  if(!context||context.scope!==identity.scope||context.actor!==identity.actor||context.environment!==identity.environment)
    throw Error('field_session_changed');
  const runtime=await openFieldRuntime(context),draft=await loadFieldDraft(context,runtime);crewReadGuard(identity);
  if(draft.command||draft.result||draft.supplement||draft.offlineStart||draft.visitObservation)throw Error('offline_repair_not_available');
  if(step==='start'){
    if(draft.offlineRepair||draft.repairClaim||!draft.captures.some(c=>c.purpose==='BEFORE')||
      draft.captures.some(c=>c.purpose==='AFTER'||!signedCaptureReady(c)))throw Error('repair_field_source_invalid');
    return prepareRepairStart(identity,projectId,taskId,draft,async(s,payload,{eligibility},guard)=>{
      const op=await fastTrackExecutionOperation(identity,s,'start',payload);
      draft.offlineRepair={schema:1,...normalOfflinePin(s),fastTrack:{
        assessmentId:String(s.repair.currentAssessmentId),authorizationId:String(s.repair.authorizationId),
        policyRevisionId:String(s.repair.policyRevisionId),policyContentHash:String(s.repair.policyContentHash),
        eligibilityVersion:eligibility.version,windowStart:eligibility.originalVerifiedStart!,windowEnd:eligibility.executionExpiresAt!,
      },assessmentDraft:JSON.stringify({measurements:draft.measurements,locationProof:draft.locationProof,captures:draft.captures}),operations:[op]};
      await runtime.write(draft,guard);crewReadGuard(identity);
      return draft;
    });
  }
  const progress=draft.offlineRepair;
  if(!progress?.fastTrack||normalOfflineFinish(draft)||draft.repairClaim)throw Error('offline_repair_not_available');
  const s=await readFastTrackDossierSource(identity,projectId,taskId,progress);
  const payload={originId:uuidv4(),executionStartId:progress.operations[0].effectId,claimedAt:new Date().toISOString(),
    deviceId:progress.deviceId,monotonicMilliseconds:null,bootId:null};
  validateRepairInput('finish',payload);
  progress.operations.push(await fastTrackExecutionOperation(identity,s,'finish',payload,progress.operations[0]));
  validateNormalOfflineProgress(progress,draft);
  draft.repairClaim=normalOfflineLocalClaim(draft);
  await runtime.write(draft);crewReadGuard(identity);
  return draft;
}

async function offlineRepairFinishSource(identity:QueueIdentity,projectId:string,taskId:string) {
  const s=await source(identity,projectId,taskId);crewReadGuard(identity);
  if(s.repair.state!=='InProgress')throw Error('offline_repair_not_available');
  const binding={actor:identity.actor,environment:identity.environment,scope:identity.scope,projectId,taskId,
    packageId:String(s.repair.packageId),itemId:String(s.repair.itemId),bindingId:String(s.repair.bindingId),assignmentId:s.snapshot.assignmentId};
  const online=s.repair.mode==='FastTrack' ? await (await openRepairJournal(binding)).history() : [];
  crewReadGuard(identity);
  if (online.length) {
    const start=confirmedOnlineFastTrackStart(online.filter(row => !row.rejectionResolved),binding,s.repair);
    if (!start || start.receipt?.itemVersion!==s.repair.itemVersion) throw Error('repair_online_history_reconciliation_required');
  } else {
    const start=await previous(identity,projectId,s,'REPAIR_EXECUTION_START',s.repair.currentExecutionStartId);crewReadGuard(identity);
    if(start.outcome.firstStartId!==s.repair.originalCrewFirstStartId)throw Error('offline_repair_first_start_required');
  }
  return s;
}

export async function canPrepareOfflineRepairFinish(identity:QueueIdentity,projectId:string,taskId:string) {
  const source=await offlineRepairFinishSource(identity,projectId,taskId);
  return source.repair.currentExecutionFinishId==null;
}

export async function prepareOfflineRepairFinish(identity:QueueIdentity,projectId:string,taskId:string) {
  const s=await offlineRepairFinishSource(identity,projectId,taskId);crewReadGuard(identity);
  if(s.repair.currentExecutionFinishId!=null)throw Error('offline_repair_not_available');
  const payload={originId:uuidv4(),executionStartId:s.repair.currentExecutionStartId,claimedAt:new Date().toISOString(),deviceId:s.deviceId,monotonicMilliseconds:null,bootId:null};
  validateRepairInput('finish',payload);return prepare(identity,projectId,s,'REPAIR_EXECUTION_FINISH','execution-finish','finish',payload);
}
import { fastTrackP1Authority, hasFastTrackP1Snapshot } from './crewFastTrackP1Contract';
