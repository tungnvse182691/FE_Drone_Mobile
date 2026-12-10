import type { OfflineJournalRecord } from './crewOfflineJournal';
import type { FieldDraft, FieldCapture } from './crewFieldDraft';
import type { OfflineRecord } from './crewOfflineProtocol';
import { p1BatchParts, sameP1Clock, withinP1Execution, type FastTrackP1Authority, type P1TimeObservation } from './crewFastTrackP1Contract';

/** Unsigned physical events, not server state, execution permission, or receipts. */
export interface NormalOfflineProgress {
  schema: 1; snapshotId: string; snapshotHash: string; registrationId: string; deviceId: string;
  packageId: string; itemId: string; bindingId: string; itemVersion: string; firstStartId: string;
  fastTrack?: {
    assessmentId: string; authorizationId: string; policyRevisionId: string; policyContentHash: string;
    eligibilityVersion: string; windowStart: string; windowEnd: string;
  };
  fastTrackP1?: FastTrackP1Authority;
  assessmentDraft: string; operations: OfflineRecord[];
}
const kinds = ['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'];
/** A legacy signed assessment, FIELD batch or FastTrack hybrid is not a full NORMAL dossier. */
export function normalOfflineBatchTaskId(record: OfflineJournalRecord): string | null {
  if (record.proof.kind !== 'signed-field-batch' || record.proof.fastTrackDossier === true) return null;
  const operations = JSON.parse(record.body).operations as OfflineRecord[];
  const first = operations?.[0];
  if (typeof first?.taskId !== 'string' || operations.length !== 3 ||
      !kinds.every((kind,index) =>
        operations[index]?.kind === kind && operations[index].taskId === first.taskId)) return null;
  return first.taskId;
}

export function offlineRepairDossierTaskId(record: OfflineJournalRecord): string | null {
  if (record.proof.kind === 'signed-field-batch' && record.proof.fastTrackP1 === true) {
    const parts = p1BatchParts(JSON.parse(record.body).operations ?? []);
    return typeof parts?.report.taskId === 'string' ? parts.report.taskId : null;
  }
  if (record.proof.fastTrackDossier !== true) return normalOfflineBatchTaskId(record);
  if (record.proof.kind !== 'signed-field-batch') return null;
  const operations = JSON.parse(record.body).operations as OfflineRecord[];
  const [start, finish] = operations;
  return operations.length === 2 && typeof start?.taskId === 'string' && start.kind === kinds[1] &&
    finish?.kind === kinds[2] && finish.taskId === start.taskId ? start.taskId : null;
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
  const fastTrack=p.fastTrack;
  const p1=p.fastTrackP1;
  if(p1&&fastTrack)fail();
  if(p1&&d.offlineStart&&(d.offlineStart.p1AuthorityId!==p1.authorityId||
    d.offlineStart.operations.at(-1)?.effectId!==p.firstStartId))fail();
  const offset=fastTrack?1:0;
  if (fastTrack && (!fastTrack.assessmentId||!fastTrack.authorizationId||!fastTrack.policyRevisionId||
    !/^[a-f0-9]{64}$/i.test(fastTrack.policyContentHash)||!/^h4-eligibility-v1-[a-f0-9]{64}$/.test(fastTrack.eligibilityVersion)||
    !(Date.parse(fastTrack.windowEnd)>Date.parse(fastTrack.windowStart))||p.operations.length>2))fail();
  const first=p.operations[0];
  const ids=new Set<unknown>();
  p.operations.forEach((op,position)=>{
    const index=position+offset;
    const repair=op.repair as OfflineRecord,input=repair?.[keys[index]] as OfflineRecord;
    if(op.schemaVersion!==(p1&&index>0?2:1)||op.kind!==kinds[index]||!op.originId||ids.has(op.originId)||op.effectId!==op.originId||input?.originId!==op.originId||
      input.deviceId!==p.deviceId||op.sourceDeviceId!==p.deviceId||op.originalActorId!==d.actor||op.taskId!==d.taskId||
      op.snapshotId!==p.snapshotId||op.assignmentId!==first.assignmentId||op.taskVersion!==first.taskVersion||
      repair.resourceId!==p.itemId||repair.action!==(index===0?'assessment':index===1?'execution-start':'execution-finish')||
      typeof op.corePayloadHash!=='string'||!/^[a-f0-9]{64}$/i.test(op.corePayloadHash)||
      !same(op.dependencies,position?[p.operations[position-1].originId]:p1&&d.offlineStart?[d.offlineStart.operations.at(-1)?.originId]:[]))fail();
    ids.add(op.originId);
    if(index<2&&input.fieldFirstStartId!==p.firstStartId)fail();
    if(index===1&&input.assessmentId!==(fastTrack?.assessmentId??first.originId))fail();
    if(index===2&&input.executionStartId!==p.operations[position-1].effectId)fail();
    if(index>0&&(p1?!op.timeObservation||!withinP1Execution(Date.parse(String(input.claimedAt)),p1):
      !Number.isFinite(Date.parse(String(input.claimedAt)))||Date.parse(String(input.claimedAt))>Date.now()))fail();
  });
  const start=(p.operations[1-offset]?.repair as OfflineRecord|undefined)?.start as OfflineRecord|undefined;
  const finish=(p.operations[2-offset]?.repair as OfflineRecord|undefined)?.finish as OfflineRecord|undefined;
  const startedAt=Date.parse(String(start?.claimedAt));
  if(fastTrack&&(startedAt<Date.parse(fastTrack.windowStart)||startedAt>=Date.parse(fastTrack.windowEnd)))fail();
  if(finish&&Date.parse(String(finish.claimedAt))<startedAt)fail();
  if(p1&&finish&&!sameP1Clock(p.operations[1].timeObservation as P1TimeObservation,p.operations[2].timeObservation as P1TimeObservation))fail();
}
export function normalOfflineFinish(d:FieldDraft) {
  if(!d.offlineRepair)return null;
  validateNormalOfflineProgress(d.offlineRepair,d);
  return (d.offlineRepair.operations.at(-1)!.repair as OfflineRecord).finish as OfflineRecord|null;
}
/** Called under the draft SQLite transaction; no deletion/rewrite of an event is allowed. */
export function assertNormalOfflineTransition(previous:FieldDraft|null,next:FieldDraft):void {
  const p=previous?.offlineRepair,n=next.offlineRepair;
  if(!p&&!n)return;
  if(!n)fail();
  validateNormalOfflineProgress(n,next);
  if(!p){if(n.operations.length!==1||next.command||next.result||next.supplement||next.repairClaim||next.captures.some(c=>c.purpose==='AFTER'))fail();return;}
  validateNormalOfflineProgress(p,previous!);
  if(p.fastTrackP1&&!same(previous!.offlineStart,next.offlineStart))fail();
  const {operations:oldOps,...oldPin}=p,{operations:newOps,...newPin}=n;
  if(!same(oldPin,newPin)||newOps.length<oldOps.length||newOps.length>oldOps.length+1||
    oldOps.some((op,i)=>!same(op,newOps[i])))fail();
  if(previous!.captures.some(c=>!next.captures.some(v=>same(captureSource(c),captureSource(v)))))fail();
  if(next.captures.some(c=>!previous!.captures.some(v=>v.id===c.id))&&!normalOfflineFinish(previous!))fail();
  const finish=normalOfflineFinish(next);
  if(next.captures.some(c=>c.purpose==='AFTER'&&(!finish||!c.capturedAt||!Number.isFinite(Date.parse(c.capturedAt))||Date.parse(c.capturedAt)<Date.parse(String(finish.claimedAt))||!c.postRepairCapture)))fail();
}
