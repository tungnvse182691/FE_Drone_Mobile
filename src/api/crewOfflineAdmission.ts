import type { OfflineJournalRecord } from './crewOfflineJournal';
import { openOfflineJournal, sameOfflinePartition } from './crewOfflineJournal';
import { crewReadGuard } from './crewSafetyWorkflow';
import { currentQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import { dispatchOfflineIntent, readOfflineResource, type OfflineCaptureReadback, type OfflineItemReceipt } from './crewOfflineWorkflow';
import { openFieldRuntime, uploadFieldCapture, assertFieldContext, type FieldDraft, type FieldCapture, type FieldRuntime } from './crewFieldDraft';
import type { OfflineRecord } from './crewOfflineProtocol';
import type { CrewUploadSessionDto } from './crewApi';
import * as crew from './crewApi';
import { uuidv4 } from '../utils/uuid';

const guid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v)&&!/^0+-0+-0+-0+-0+$/.test(v);
const fail=():never=>{throw Error('offline_admission_source_mismatch');};
const evidenceOf=(o:OfflineRecord):OfflineRecord[]=>((o.fieldSubmission??(o.repair as OfflineRecord)?.assessment) as OfflineRecord)?.evidence as OfflineRecord[];

/** Direct-sync only. Authenticated readback must match the immutable source in full.
 * Admission/mapping never supplies an effect ID, signature, or new signed payload. */
export function validateAdmissionSource(record:OfflineJournalRecord,item:OfflineItemReceipt) {
  return validateAdmissionRecord(record, item, false);
}

/** Imported handover admission: preserves originalActorId and requires exact non-null grantId. */
export function validateImportedAdmissionSource(record:OfflineJournalRecord,item:OfflineItemReceipt) {
  if(record.proof.kind!=='handover-import')return fail();
  return validateAdmissionRecord(record, item, true);
}

function validateAdmissionRecord(record:OfflineJournalRecord,item:OfflineItemReceipt,imported:boolean) {
  const body=JSON.parse(record.body),operation=(body.operations as OfflineRecord[])?.find(o=>o.originId===item.originId);
  const a=item.admission;
  const expectedBatchId = imported ? body.batchId : (record.receipt as {batchId?:string})?.batchId;
  const expectedSourceBatchId = imported ? String(record.proof.sourceBatchId ?? '') : body.batchId;
  const expectedSourceRegId = imported ? String(record.proof.sourceDeviceRegistrationId ?? '') : body.sourceDeviceRegistrationId;
  const expectedGrantId = imported ? String(body.grantId ?? '') : null;
  if(!operation||!a||!guid(a.id)||item.kind!==operation.kind||a.projectId!==record.projectId||
    a.batchId!==expectedBatchId||a.sourceBatchId!==expectedSourceBatchId||
    a.sourceBatchId!==record.proof.sourceBatchId||a.sourceDeviceRegistrationId!==expectedSourceRegId||
    (!imported && a.sourceDeviceRegistrationId!==record.proof.registrationId)||a.originId!==operation.originId||
    a.taskId!==operation.taskId||a.assignmentId!==operation.assignmentId||a.snapshotId!==operation.snapshotId||
    a.originalActorId!==operation.originalActorId||a.originalActorId!==(imported?record.proof.sourceActorId:record.identity.actor)||
    (imported&&(body.grantId!==record.proof.grantId||body.batchId!==record.proof.importBatchId||
      body.packageId!==record.proof.packageId||body.recipientDeviceRegistrationId!==record.proof.registrationId))||
    a.currentImporterId!==record.identity.actor||(imported ? (!guid(a.grantId) || a.grantId!==expectedGrantId) : a.grantId!==null)||
    !['WAITING_UPLOAD','WAITING_VERIFICATION','WAITING_DEPENDENCY','READY','UPLOAD_FAILED','COMMITTED'].includes(a.status))return fail();
  const point = !imported && ['signed-point-v3-batch', 'signed-point-v4-policy-batch'].includes(String(record.proof.kind)) &&
    (operation.schemaVersion === 3 || operation.schemaVersion === 4);
  const evidence=point ? (operation.point as OfflineRecord)?.captures as OfflineRecord[] : evidenceOf(operation);
  if(!Array.isArray(evidence)||!Array.isArray(a.captures)||evidence.length!==a.captures.length||
    new Set(a.captures.map(c=>c.captureOriginId)).size!==a.captures.length)return fail();
  for(const e of evidence){
    const c=a.captures.find(c=>c.captureOriginId===e.captureOriginId);
    if(!c||!guid(c.captureOriginId)||c.purpose!==e.purpose||c.mediaType!==e.mediaType||c.checksumSha256!==e.checksumSha256||
      (c.declaredSizeBytes??null)!==(e.sizeBytes??null)||
      (c.fileId!==null&&!guid(c.fileId))||(c.uploadId!==null&&!guid(c.uploadId))||
      (e.fileId==null&&(c.fileId===null)!==(c.uploadId===null))||
      (e.fileId!=null&&c.fileId!==e.fileId)||
      (c.sizeBytes!=null&&e.sizeBytes!=null&&c.sizeBytes!==e.sizeBytes))return fail();
  }
  return {operation,admission:a,evidence};
}

const restartRequired = 'multipart_restart_required';
const isRestartable = (c:OfflineCaptureReadback) => c.uploadStatus==='FAILED'&&c.uploadFailureCode===restartRequired&&
  ['BEFORE','AFTER'].includes(c.purpose)&&guid(c.uploadId)&&guid(c.fileId);
const uploadProblem = (error:unknown) =>
  (error as {response?:{status?:number;data?:{code?:string;reason?:string}}}|null)?.response;

function assertUploadCanContinue(admission:ReturnType<typeof validateAdmissionSource>['admission'], evidence:OfflineRecord[]) {
  const failed=admission.captures.filter(c=>c.uploadStatus==='FAILED');
  // A NOT_CREATED sibling can mask a failed session in the admission's aggregate status.
  if((admission.status==='UPLOAD_FAILED'&&!failed.length)||failed.some(c=>!isRestartable(c)||
    !evidence.some(e=>e.captureOriginId===c.captureOriginId&&e.fileId===null)))
    throw Object.assign(Error('offline_evidence_upload_failed'),{uploadIds:failed.map(c=>c.uploadId).filter(guid)});
}

const waitsForEvidence = (item: OfflineItemReceipt) => !item.durableAcknowledgment && item.state === 'PENDING_DEPENDENCY' &&
  ['evidence_upload_required','evidence_verification_pending'].includes(item.code ?? '');
function p1EvidencePredecessor(record: OfflineJournalRecord, item: OfflineItemReceipt) {
  return record.proof.fastTrackP1 === true && !record.terminalItems?.length &&
    ['REPAIR_ASSESSMENT', 'FIELD_SUBMISSION'].includes(item.kind) && item.code === 'dependency_not_committed' &&
    ((record.receipt as {items?:OfflineItemReceipt[]})?.items ?? []).some(waitsForEvidence);
}
const pendingEvidenceItem=(record:OfflineJournalRecord,item:OfflineItemReceipt)=>!record.terminalItems?.some(t=>t.originId===item.originId)&&
  !record.verifiedItems?.some(v=>v.originId===item.originId)&&!item.durableAcknowledgment&&item.state==='PENDING_DEPENDENCY'&&
  (record.proof.fastTrackP1!==true||['REPAIR_ASSESSMENT','FIELD_SUBMISSION'].includes(item.kind))&&
  (waitsForEvidence(item)||p1EvidencePredecessor(record,item));

/** Read-only check after explicit reconciliation; never creates a replacement upload. */
export async function checkSignedEvidenceUploads(record:OfflineJournalRecord,authority:QueueIdentity) {
  if(record.phase!=='RECEIVED'||record.proof.kind!=='signed-field-batch'||!sameOfflinePartition(record.identity,authority))return fail();
  crewReadGuard(authority);
  for(const item of (record.receipt as {items:OfflineItemReceipt[]}).items){
    if(!pendingEvidenceItem(record,item))continue;
    const fresh=await readOfflineResource<OfflineItemReceipt>(authority,record.projectId,'origins',item.originId);crewReadGuard(authority);
    if(fresh.durableAcknowledgment)continue;
    const {admission,evidence}=validateAdmissionSource(record,fresh);
    assertUploadCanContinue(admission,evidence);
  }
}

/** Called by the existing multipart uploader on every resume, before touching bytes.
 * A cached admission alone never permits upload continuation. */
export async function admissionCaptureTransport(draft:FieldDraft,capture:FieldCapture,runtime:FieldRuntime) {
  assertFieldContext(draft,runtime);
  const identity=runtime.authority??currentQueueIdentity(),mapping=capture.offlineUpload;
  if(!identity||!mapping||identity.actor!==draft.actor||identity.environment!==draft.environment) return fail();
  crewReadGuard(identity);
  const journal=await openOfflineJournal(identity),rows=await journal.list();crewReadGuard(identity);
  const batch=rows.find(r=>r.id===mapping.batchIntentId);
  if(!batch||batch.projectId!==draft.projectId||!['signed-field-batch','handover-import'].includes(String(batch.proof.kind))||batch.phase!=='RECEIVED')return fail();
  const direct=batch.proof.kind==='signed-field-batch';
  const validate=batch.proof.kind==='handover-import'?validateImportedAdmissionSource:validateAdmissionSource;
  const revoked=rows.some(r=>r.projectId===batch.projectId&&r.proof.kind==='revocation'&&r.proof.registrationId===batch.proof.registrationId);
  if(direct&&revoked)return fail();
  if(identity.scope!==draft.scope){
    if(!sameOfflinePartition(batch.identity,identity))return fail();
    const regId=String(batch.proof.registrationId??'');
    const confirmed=rows.some(r=>r.projectId===batch.projectId&&r.phase==='RECONCILED'&&r.proof.kind==='session-confirm'&&
      r.identity.scope===identity.scope&&r.proof.registrationId===regId);
    if(!confirmed||revoked)return fail();
  }
  const readOrigin=async()=>{
    const item=await readOfflineResource<OfflineItemReceipt>(identity,batch.projectId,'origins',mapping.originId);
    crewReadGuard(identity);assertFieldContext(draft,runtime);return item;
  };
  const fresh=await readOrigin();
  const {operation,admission,evidence}=validate(batch,fresh);
  if(batch.proof.kind==='handover-import'&&admission.status==='UPLOAD_FAILED')throw Error('field_upload_failed');
  const declaration=evidence.find(e=>e.captureOriginId===capture.id),remote=admission.captures.find(c=>c.captureOriginId===capture.id);
  if(!declaration||!remote||declaration.fileId!==null||admission.id!==mapping.admissionId||operation.taskId!==draft.taskId||
    capture.cancelState||capture.purpose!==declaration.purpose||capture.checksum!==declaration.checksumSha256||
    capture.mediaType!==declaration.mediaType||!Number.isSafeInteger(capture.size)||capture.size<=0||
    (declaration.sizeBytes!=null&&declaration.sizeBytes!==capture.size)||
    !['WAITING_UPLOAD','WAITING_VERIFICATION','WAITING_DEPENDENCY','READY','UPLOAD_FAILED'].includes(admission.status)||
    fresh.durableAcknowledgment||fresh.state!=='PENDING_DEPENDENCY'||
    !(waitsForEvidence(fresh)||p1EvidencePredecessor(batch,fresh)))return fail();
  const storedRestart=direct&&capture.upload ? rows.find(r=>r.projectId===batch.projectId&&r.path==='/offline/uploads'&&
    r.proof.kind==='admission-upload'&&r.proof.batchIntentId===batch.id&&r.proof.originId===mapping.originId&&
    r.proof.admissionId===admission.id&&r.proof.captureOriginId===capture.id&&r.proof.restartUploadId===capture.upload!.id) : undefined;
  if(capture.upload&&(capture.upload.fileId!==remote.fileId||(capture.upload.id!==remote.uploadId&&!storedRestart)))return fail();
  if(direct)assertUploadCanContinue(admission,evidence);
  const checkAssignment=direct ? async()=>{
    crewReadGuard(identity);
    const task=await runtime.api.getFieldInspectionTaskDetailReal(draft.projectId,draft.taskId);
    crewReadGuard(identity);assertFieldContext(draft,runtime);
    runtime.api.validateCrewTaskDetail(task.data,task.etag,draft.projectId,draft.taskId,identity.actor);
    if(task.data.assignmentId!==operation.assignmentId)throw Error('field_assignment_changed');
  } : undefined;
  if(checkAssignment)await checkAssignment();
  const uploadInput={purpose:capture.purpose,projectId:draft.projectId,targetId:draft.taskId,
    fileName:`${capture.id}.${capture.mediaType==='image/png'?'png':'jpg'}`,mediaType:capture.mediaType,sizeBytes:capture.size,checksumSha256:capture.checksum};
  const source={admissionId:admission.id,captureOriginId:capture.id};
  const body=JSON.stringify({...source,upload:uploadInput});
  const recoveryPending=direct&&(!!storedRestart||isRestartable(remote));
  const recover=async(trigger:unknown,checkCancel:()=>void,onRecover:()=>void,verifyLocalBytes:()=>Promise<Uint8Array>):Promise<CrewUploadSessionDto|null>=>{
    const problem=uploadProblem(trigger);
    if(direct&&problem?.status===409&&problem.data?.code==='idempotency_key_reused'){
      // This is a part-URL key conflict, not permission to create a session.
      validate(batch,await readOrigin());checkCancel();
      return null;
    }
    const partConflict=problem?.status===409&&problem.data?.reason===restartRequired;
    if(!direct||!['BEFORE','AFTER'].includes(capture.purpose)||
      (trigger===undefined?!recoveryPending:!partConflict&&(trigger as Error)?.message!=='field_upload_failed'))return null;
    const old=capture.upload;
    if(!old||capture.verified||old.status==='VERIFIED'||!guid(old.id)||!guid(old.fileId))return fail();
    const expected=Date.parse(old.expiresAt);
    if(!Number.isFinite(expected)||expected<=Date.now())throw Error('offline_evidence_restart_expired');
    const readCurrent=async()=>{
      const current=await readOrigin(), validated=validate(batch,current);
      if(current.durableAcknowledgment||!pendingEvidenceItem(batch,current)||validated.admission.id!==admission.id)return fail();
      const next=validated.admission.captures.find(c=>c.captureOriginId===capture.id);
      if(!next||next.fileId!==old.fileId)return fail();
      return next;
    };
    const current=trigger===undefined?remote:await readCurrent();checkCancel();
    if(!storedRestart){
      if(current.uploadId!==old.id||(!isRestartable(current)&&!partConflict))return null;
      // Only admission or the authenticated part-URL response can authorize
      // trying restart. A generic FAILED status alone is not sufficient.
      const terminal=await runtime.api.getCrewUploadSession(old.id);
      crewReadGuard(identity);assertFieldContext(draft,runtime);checkCancel();
      if(terminal.id!==old.id||terminal.fileId!==old.fileId||terminal.status!=='FAILED'||Date.parse(terminal.expiresAt)!==expected)return fail();
    }
    onRecover();
    const restartBody=JSON.stringify({...source,restartUploadId:old.id,upload:uploadInput});
    const proof={kind:'admission-upload',batchIntentId:batch.id,originId:mapping.originId,admissionId:admission.id,
      captureOriginId:capture.id,restartUploadId:old.id,restartFileId:old.fileId,restartExpiresAt:old.expiresAt};
    if(storedRestart&&(storedRestart.body!==restartBody||storedRestart.proof.restartFileId!==old.fileId||
      storedRestart.proof.restartExpiresAt!==old.expiresAt))return fail();
    let intent=await journal.prepare({id:storedRestart?.id??uuidv4(),identity,projectId:draft.projectId,path:'/offline/uploads',
      key:storedRestart?.key??uuidv4(),body:restartBody,proof});
    const guard=async()=>{await checkAssignment!();checkCancel();
      if(expected<=Date.now())throw Error('offline_evidence_restart_expired');};
    const confirmedSession=async(next:OfflineCaptureReadback)=>{
      if(!guid(next.uploadId)||next.uploadId===old.id||next.uploadStatus==='FAILED')return null;
      const session=await runtime.api.getCrewUploadSession(next.uploadId);
      crewReadGuard(identity);assertFieldContext(draft,runtime);checkCancel();
      if(session.id!==next.uploadId||session.fileId!==old.fileId||Date.parse(session.expiresAt)!==expected||
        !['PENDING','UPLOADING','VERIFYING','VERIFIED'].includes(session.status))return fail();
      return session;
    };
    if(intent.phase==='CONFLICT')throw Error('offline_evidence_restart_unavailable');
    if(intent.phase==='IN_FLIGHT')intent=await journal.transition(intent,'UNKNOWN_OUTCOME');
    if(intent.phase!=='RECEIVED'){
      await verifyLocalBytes();
      try{intent=await dispatchOfflineIntent(intent,identity,guard);}
      catch(error){
        const response=uploadProblem(error);
        const missing=response?.status===404&&response.data?.code==='upload_session_not_found';
        const duplicate=response?.status===409&&response.data?.code==='duplicate_request';
        if(!missing&&!duplicate)throw error;
        const latest=(await journal.list()).find(row=>row.id===intent.id);
        crewReadGuard(identity);checkCancel();
        if(latest?.phase!=='UNKNOWN_OUTCOME')throw error;
        let replacement:CrewUploadSessionDto|null=null;
        try{
          const read=await readCurrent();
          if(missing)replacement=await confirmedSession(read);
        }catch(readError){
          const status=uploadProblem(readError)?.status;
          if(status!==404&&status!==403)throw readError;
        }
        if(!replacement){
          await journal.transition(latest,'CONFLICT',{status:response.status,code:response.data?.code});
          throw Error(duplicate?'offline_evidence_restart_conflict':'offline_evidence_restart_unavailable');
        }
        intent=await journal.transition(latest,'RECEIVED',replacement);
      }
    }
    const receipt=intent.receipt as CrewUploadSessionDto|undefined;
    if(!receipt||!guid(receipt.id)||receipt.id===old.id||receipt.fileId!==old.fileId||Date.parse(receipt.expiresAt)!==expected)return fail();
    const confirmed=await readCurrent();
    if(confirmed.uploadId!==receipt.id)return fail();
    await guard();
    // Use a fresh session read for multipart version/status; the create receipt
    // is kept separately as durable proof of the transport binding.
    const replacement=await confirmedSession(confirmed);
    if(!replacement)return fail();
    return replacement;
  };
  const intent=await journal.prepare({id:mapping.createIntentId,identity,projectId:draft.projectId,path:'/offline/uploads',key:capture.createKey,body,
    proof:{kind:'admission-upload',batchIntentId:batch.id,originId:operation.originId,captureOriginId:capture.id,admissionId:admission.id}});crewReadGuard(identity);
  // Recover a lost create response through the fresh mapping, without creating another session.
  if(!capture.upload&&remote.uploadId&&remote.fileId){
    const upload=await runtime.api.getCrewUploadSession(remote.uploadId);crewReadGuard(identity);assertFieldContext(draft,runtime);
    if(upload.id!==remote.uploadId||upload.fileId!==remote.fileId)return fail();
    capture.upload=upload;capture.localOnly=false;await runtime.write(draft);crewReadGuard(identity);
  }
  return {checkAssignment,recover,create:async():Promise<CrewUploadSessionDto>=>{
    crewReadGuard(identity);assertFieldContext(draft,runtime);
    if(capture.upload)return capture.upload;
    // RECEIVED contains the original create receipt; uncertain dispatch reuses its exact body/key.
    const replay=intent.phase==='IN_FLIGHT'?await journal.transition(intent,'UNKNOWN_OUTCOME'):intent;
    const received=replay.phase==='RECEIVED'?replay:await dispatchOfflineIntent(replay,identity,checkAssignment);crewReadGuard(identity);
    const upload=received.receipt as CrewUploadSessionDto;
    if(!upload||!guid(upload.id)||!guid(upload.fileId))return fail();
    const after=await readOfflineResource<OfflineItemReceipt>(identity,batch.projectId,'origins',mapping.originId);crewReadGuard(identity);
    const confirmed=validate(batch,after).admission.captures.find(c=>c.captureOriginId===capture.id);
    if(confirmed?.uploadId!==upload.id||confirmed.fileId!==upload.fileId)return fail();
    return upload;
  }};
}

/** Serial continuation of only the pending evidence members. Uses the original
 * encrypted draft/vault, immutable journal and existing multipart uploader. */
export async function resumeSignedEvidence(record:OfflineJournalRecord,authority:QueueIdentity=record.identity,onStage?:(stage:import('./crewFieldDraft').FieldUploadStage)=>void):Promise<void> {
  if(!sameOfflinePartition(record.identity,authority))return fail();
  crewReadGuard(authority);
  const imported=record.proof.kind==='handover-import';
  if(record.phase!=='RECEIVED'||(!imported&&record.proof.kind!=='signed-field-batch'))return fail();
  if(imported&&record.identity.scope!==authority.scope){
    const rows=await (await openOfflineJournal(authority)).list();crewReadGuard(authority);
    if(rows.some(r=>r.projectId===record.projectId&&r.proof.kind==='revocation'&&r.proof.registrationId===record.proof.registrationId)||
      !rows.some(r=>r.projectId===record.projectId&&r.phase==='RECONCILED'&&r.proof.kind==='session-confirm'&&
        r.identity.scope===authority.scope&&r.proof.registrationId===record.proof.registrationId))return fail();
  }
  const receipt=record.receipt as {items:OfflineItemReceipt[]};
  for(const item of receipt.items){
    if(!pendingEvidenceItem(record,item))continue;
    const fresh=await readOfflineResource<OfflineItemReceipt>(authority,record.projectId,'origins',item.originId);crewReadGuard(authority);
    if(fresh.durableAcknowledgment)continue;
    const {operation,admission,evidence}=(imported?validateImportedAdmissionSource:validateAdmissionSource)(record,fresh);
    if(!imported)assertUploadCanContinue(admission,evidence);
    const context={actor:record.identity.actor,scope:record.identity.scope,environment:record.identity.environment,projectId:record.projectId,taskId:String(operation.taskId)};
    if(imported){
      for(const declaration of evidence){
        if(declaration.fileId===null)await uploadImportedCapture(record,authority,context,item.originId,admission.id,declaration,onStage);
      }
      continue;
    }
    const current=await crew.getFieldInspectionTaskDetailReal(context.projectId,context.taskId);
    crewReadGuard(authority);
    crew.validateCrewTaskDetail(current.data,current.etag,context.projectId,context.taskId,authority.actor);
    if(current.data.assignmentId!==operation.assignmentId)throw Error('field_assignment_changed');
    const runtime=await openFieldRuntime(context,authority),draft=await runtime.read();crewReadGuard(authority);
    if(!draft)return fail();assertFieldContext(draft,runtime);
    for(const e of evidence){
      if(e.fileId!==null)continue;
      const index=draft.captures.findIndex(c=>c.id===e.captureOriginId),c=draft.captures[index];
      if(!c||c.cancelState||c.checksum!==e.checksumSha256||c.mediaType!==e.mediaType||c.purpose!==e.purpose||
        (e.sizeBytes!=null&&c.size!==e.sizeBytes))return fail();
      if(!c.offlineUpload){
        if(c.upload||c.uploadAttempt||c.localOnly!==true)return fail();
        c.offlineUpload={batchIntentId:record.id,originId:item.originId,admissionId:admission.id,createIntentId:uuidv4()};
        await runtime.write(draft);crewReadGuard(authority);
      }
      if(c.offlineUpload.batchIntentId!==record.id||c.offlineUpload.originId!==item.originId||c.offlineUpload.admissionId!==admission.id)return fail();
      await uploadFieldCapture(draft,index,runtime,undefined,onStage);crewReadGuard(authority);
    }
  }
}

/** Recipient transport uses a separate durable ledger. Native plaintext stays in memory for the verified upload. */
async function uploadImportedCapture(record:OfflineJournalRecord,authority:QueueIdentity,context:import('./crewFieldDraft').FieldContext,
  originId:string,admissionId:string,declaration:OfflineRecord,onStage?:(stage:import('./crewFieldDraft').FieldUploadStage)=>void){
  const captureId=declaration.captureOriginId;
  if(!guid(captureId))return fail();
  const {readHandoverCapture}=await import('./crewOfflineHandover');
  const {openDatabase,initDatabase}=await import('../offline/database');
  const base=await openFieldRuntime(context,authority);crewReadGuard(authority);
  const db=openDatabase();await initDatabase(db);crewReadGuard(authority);
  const key='handover-upload:'+JSON.stringify([context.environment,context.actor,context.projectId,record.id,originId,captureId]);
  const kind='C10BC_HANDOVER_UPLOAD_V1';
  const row=await db.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',key,kind);crewReadGuard(authority);
  let previous=row?.payload;
  let plaintext:Uint8Array|undefined;
  const runtime:FieldRuntime={...base,read:async()=>previous?JSON.parse(previous) as FieldDraft:null,
    bytes:async()=>{
      crewReadGuard(authority);
      plaintext??=(await readHandoverCapture(record,authority,context.taskId,declaration)).bytes;
      crewReadGuard(authority);return plaintext;
    },
    write:async draft=>{
      crewReadGuard(authority);assertFieldContext(draft,base);
      const payload=JSON.stringify(draft),now=new Date().toISOString();
      await db.withExclusiveTransactionAsync(async tx=>{
        crewReadGuard(authority);
        const result=previous===undefined
          ?await tx.runAsync('INSERT INTO local_draft (id,kind,payload,created_at,updated_at) VALUES (?,?,?,?,?)',key,kind,payload,now,now)
          :await tx.runAsync('UPDATE local_draft SET payload=?,updated_at=? WHERE id=? AND kind=? AND payload=?',payload,now,key,kind,previous);
        crewReadGuard(authority);if(result.changes!==1)throw Error('offline_journal_cas_failed');
      });
      crewReadGuard(authority);previous=payload;
    },
  };
  try{
    let draft=await runtime.read();crewReadGuard(authority);
    if(!draft){
      const opened=await readHandoverCapture(record,authority,context.taskId,declaration);
      plaintext=opened.bytes;crewReadGuard(authority);
      const m=opened.manifest;
      const capture:FieldCapture={id:captureId,uri:'',purpose:m.purpose,mediaType:m.mediaType,checksum:m.fileChecksum,size:m.fileSize,
        capturedAt:null,coordinates:null,createKey:uuidv4(),completeKey:uuidv4(),parts:[],localOnly:true,
        offlineUpload:{batchIntentId:record.id,originId,admissionId,createIntentId:uuidv4()}};
      draft={...context,captures:[capture],measurements:[],locationProof:null};
      await runtime.write(draft);
    }
    assertFieldContext(draft,runtime);
    const c=draft.captures[0],link=c?.offlineUpload;
    if(draft.captures.length!==1||!c||c.vault!==undefined||c.uri!==''||c.id!==captureId||c.checksum!==declaration.checksumSha256||
      c.mediaType!==declaration.mediaType||c.purpose!==declaration.purpose||(declaration.sizeBytes!=null&&c.size!==declaration.sizeBytes)||
      !link||link.batchIntentId!==record.id||link.originId!==originId||link.admissionId!==admissionId)return fail();
    await uploadFieldCapture(draft,0,runtime,undefined,onStage);crewReadGuard(authority);
  }finally{plaintext?.fill(0);}
}
