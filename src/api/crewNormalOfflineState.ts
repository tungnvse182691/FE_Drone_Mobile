import type { OfflineJournalRecord } from './crewOfflineJournal';
import type { FieldDraft, FieldCapture } from './crewFieldDraft';
import type { OfflineRecord } from './crewOfflineProtocol';

/** Unsigned physical events, not server state, execution permission, or receipts. */
export interface NormalOfflineProgress {
  schema: 1; snapshotId: string; snapshotHash: string; registrationId: string; deviceId: string;
  packageId: string; itemId: string; bindingId: string; itemVersion: string; firstStartId: string;
  assessmentDraft: string; operations: OfflineRecord[];
}
const kinds = ['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'];
/** A legacy signed assessment, FIELD batch or FastTrack hybrid is not a full NORMAL dossier. */
export function normalOfflineBatchTaskId(record: OfflineJournalRecord): string | null {
  if (record.proof.kind !== 'signed-field-batch') return null;
  const operations = JSON.parse(record.body).operations as OfflineRecord[];
  const first = operations?.[0];
  if (typeof first?.taskId !== 'string' || operations.length !== 3 ||
      !kinds.every((kind,index) =>
        operations[index]?.kind === kind && operations[index].taskId === first.taskId)) return null;
  return first.taskId;
}

const keys = ['assessment','start','finish'];
const same = (a:unknown,b:unknown) => JSON.stringify(a) === JSON.stringify(b);
function fail():never { throw Error('normal_offline_source_changed'); }
function captureSource(c:FieldCapture) {
  return [c.id,c.uri,c.purpose,c.mediaType,c.checksum,c.size,c.capturedAt,c.coordinates,c.vault,c.createKey,c.completeKey,c.postRepairCapture];
}
export function validateNormalOfflineProgress(p:NormalOfflineProgress,d:FieldDraft):void {
  if(p.schema!==1||!p.snapshotId||!p.snapshotHash||!p.registrationId||!p.deviceId||!p.itemId||!p.packageId||!p.bindingId||!p.itemVersion||!p.firstStartId||
    !Array.isArray(p.operations)||p.operations.length<1||p.operations.length>3)fail();
  const frozen=JSON.parse(p.assessmentDraft) as Pick<FieldDraft,'measurements'|'locationProof'|'captures'>;
  if(!same(frozen.measurements,d.measurements)||!same(frozen.locationProof,d.locationProof)||
    !same(frozen.captures.map(captureSource),d.captures.filter(c=>c.purpose!=='AFTER').map(captureSource)))fail();
  const first=p.operations[0];
  const ids=new Set<unknown>();
  p.operations.forEach((op,index)=>{
    const repair=op.repair as OfflineRecord,input=repair?.[keys[index]] as OfflineRecord;
    if(op.schemaVersion!==1||op.kind!==kinds[index]||!op.originId||ids.has(op.originId)||op.effectId!==op.originId||input?.originId!==op.originId||
      input.deviceId!==p.deviceId||op.sourceDeviceId!==p.deviceId||op.originalActorId!==d.actor||op.taskId!==d.taskId||
      op.snapshotId!==p.snapshotId||op.assignmentId!==first.assignmentId||op.taskVersion!==first.taskVersion||
      repair.resourceId!==p.itemId||repair.action!==(index===0?'assessment':index===1?'execution-start':'execution-finish')||
      typeof op.corePayloadHash!=='string'||!/^[a-f0-9]{64}$/i.test(op.corePayloadHash)||
      !same(op.dependencies,index?[p.operations[index-1].originId]:[]))fail();
    ids.add(op.originId);
    if(index<2&&input.fieldFirstStartId!==p.firstStartId)fail();
    if(index===1&&input.assessmentId!==first.originId)fail();
    if(index===2&&input.executionStartId!==p.operations[1].originId)fail();
    if(index>0&&(!Number.isFinite(Date.parse(String(input.claimedAt)))||Date.parse(String(input.claimedAt))>Date.now()))fail();
  });
  if(p.operations.length===3&&Date.parse(String(((p.operations[2].repair as OfflineRecord).finish as OfflineRecord).claimedAt))<
    Date.parse(String(((p.operations[1].repair as OfflineRecord).start as OfflineRecord).claimedAt)))fail();
}
export function normalOfflineFinish(d:FieldDraft) {
  if(!d.offlineRepair)return null;
  validateNormalOfflineProgress(d.offlineRepair,d);
  if(d.offlineRepair.operations.length!==3)return null;
  return (d.offlineRepair.operations[2].repair as OfflineRecord).finish as OfflineRecord;
}
/** Called under the draft SQLite transaction; no deletion/rewrite of an event is allowed. */
export function assertNormalOfflineTransition(previous:FieldDraft|null,next:FieldDraft):void {
  const p=previous?.offlineRepair,n=next.offlineRepair;
  if(!p&&!n)return;
  if(!n)fail();
  validateNormalOfflineProgress(n,next);
  if(!p){if(n.operations.length!==1||next.command||next.result||next.supplement||next.repairClaim||next.captures.some(c=>c.purpose==='AFTER'))fail();return;}
  validateNormalOfflineProgress(p,previous!);
  const {operations:oldOps,...oldPin}=p,{operations:newOps,...newPin}=n;
  if(!same(oldPin,newPin)||newOps.length<oldOps.length||newOps.length>oldOps.length+1||
    oldOps.some((op,i)=>!same(op,newOps[i])))fail();
  if(previous!.captures.some(c=>!next.captures.some(v=>same(captureSource(c),captureSource(v)))))fail();
  if(next.captures.some(c=>!previous!.captures.some(v=>v.id===c.id))&&oldOps.length!==3)fail();
  const finish=normalOfflineFinish(next);
  if(next.captures.some(c=>c.purpose==='AFTER'&&(!finish||!c.capturedAt||!Number.isFinite(Date.parse(c.capturedAt))||Date.parse(c.capturedAt)<Date.parse(String(finish.claimedAt))||!c.postRepairCapture)))fail();
}
