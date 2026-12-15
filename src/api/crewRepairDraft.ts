import type { SQLiteDatabase } from 'expo-sqlite';
import { openDatabase, initDatabase } from '../offline/database';
import { useAuthStore } from '../store/auth';
import { passwordSessionIdentity } from './authApi';
import { apiClient } from './client';
import { isCrewResourceId, isRepairItemVersion } from './crewApi';
import { signedRepairSnapshotMatches, type OfflineRecord } from './crewOfflineProtocol';
import type { FieldDraft } from './crewFieldDraft';
import { crewEvidenceGpsFields } from './crewEvidenceCoordinates';

export interface RepairIdentity {
  actor: string; scope: string; environment: string; projectId: string; taskId: string;
}
export interface RepairCommandIdentity extends RepairIdentity {
  packageId: string; itemId: string; bindingId: string; assignmentId: string;
}
export type RepairOperation = 'assessment' | 'start' | 'finish' | 'attempt' | 'supplement';
export interface RepairIntent {
  identity: RepairCommandIdentity; operation: RepairOperation; key: string;
  itemVersion: string; payload: Record<string, unknown>;
  /** Original PM deadline observed in API-096 when recovering an online FIELD submission. */
  fieldReviewDueAt?: string;
}
export interface RepairJournalRecord extends RepairIntent {
  schema: 1; phase: 'PREPARED' | 'PENDING' | 'ACKNOWLEDGED' | 'CONFIRMED' | 'REJECTED'; ifMatch: string;
  receipt?: { data: Record<string, unknown>; itemVersion: string };
  rejection?: { status: number; code: string | null };
  /** Effective view only; never serialized into the original command. */
  rejectionResolved?: boolean;
}
const KIND = 'T06A_REPAIR_COMMAND';
const RECOVERY_KIND = 'HARDEN02_REPAIR_RECOVERY';
const REJECTION_PROOF = 'CREW_REPAIR_REJECTION_PROOF';
const REJECTION_RESOLUTION = 'CREW_REPAIR_REJECTION_RESOLUTION';
function sameBinding(a: RepairCommandIdentity,b: RepairCommandIdentity): boolean {
  return sameTask(a,b) && (['packageId','itemId','bindingId','assignmentId'] as const).every(k=>a[k]===b[k]);
}

/** Match the durable online predecessor to the next signed FastTrack snapshot. */
export function confirmedOnlineFastTrackStart(rows: RepairJournalRecord[], binding: RepairCommandIdentity,
  repair: Record<string, unknown>): RepairJournalRecord | undefined {
  if (repair.mode !== 'FastTrack' || !rows.length || rows.some(row => row.phase !== 'CONFIRMED' ||
    !sameRepairIdentity(binding, row.identity) || !sameBinding(binding, row.identity) ||
    !['assessment', 'start'].includes(row.operation))) return;
  const starts = rows.filter(row => row.operation === 'start');
  if (starts.length !== 1) return;
  const [start] = starts, receipt = start.receipt;
  if (!receipt || !isCrewResourceId(receipt.data.id) ||
    receipt.data.id !== repair.currentExecutionStartId || receipt.data.itemId !== binding.itemId ||
    receipt.data.taskId !== binding.taskId || receipt.data.firstStartId !== repair.originalCrewFirstStartId ||
    start.payload.fieldFirstStartId !== repair.originalCrewFirstStartId ||
    receipt.data.assessmentId !== repair.currentAssessmentId || start.payload.assessmentId !== repair.currentAssessmentId ||
    receipt.data.timeProvenance !== 'SERVER_ONLINE') return;
  return start;
}

export function currentRepairIdentity(projectId: string, taskId: string): RepairIdentity | null {
  const state = useAuthStore.getState(), scope = passwordSessionIdentity(state.token);
  if (!scope || !state.user || state.user.role_code !== 'REPAIR_CREW' || state.user.must_change_password ||
      !['AUTHENTICATED','REFRESHING'].includes(state.status) || JSON.parse(scope)[0] !== state.user.id ||
      !isCrewResourceId(projectId) || !isCrewResourceId(taskId)) return null;
  return { actor: state.user.id, scope, environment: apiClient.defaults.baseURL ?? '', projectId, taskId };
}
export function sameRepairIdentity(a: RepairIdentity, b: RepairIdentity | null): boolean {
  return !!b && (['actor','scope','environment','projectId','taskId'] as const).every(k => a[k] === b[k]);
}
function validateIdentity(identity: RepairIdentity): void {
  let claims: unknown;
  try { claims = JSON.parse(identity.scope); } catch { throw new Error('repair_identity_invalid'); }
  if (![identity.actor,identity.projectId,identity.taskId].every(isCrewResourceId) ||
      !Array.isArray(claims) || claims.length !== 2 || claims[0] !== identity.actor || typeof claims[1] !== 'string' || !claims[1] ||
      !/^https?:\/\/[^@?#\s]+$/.test(identity.environment)) throw new Error('repair_identity_invalid');
}
/** Canonical JSON snapshot; rejects lossy/non-JSON data and credentials before storage. */
function canonical(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && Object.prototype.toString.call(value) === '[object Object]') {
    return '{' + Object.keys(value).sort().map(key => {
      if (/password|token|authorization|presigned|signedurl/i.test(key)) throw new Error('repair_secret_not_allowed');
      return JSON.stringify(key) + ':' + canonical((value as Record<string, unknown>)[key]);
    }).join(',') + '}';
  }
  throw new Error('repair_payload_invalid');
}
const MEASUREMENT_OPTIONAL=['unknownReason','longitude','latitude','locationReason','notes'] as const;
const POSITION_OPTIONAL=['checklist','longitude','latitude','observedSlabId','observedSegmentId','observedRouteVersionId','observedChainageMeters'] as const;
function normalizeOptionalFields(input: unknown, optionalKeys: readonly string[]): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input ?? null;
  const out: Record<string, unknown> = { ...(input as Record<string, unknown>) };
  for (const key of optionalKeys) if (out[key] === undefined) out[key] = null;
  return out;
}
function normalizeAssessmentTimestamp(v: unknown): unknown {
  if (v == null) return null;
  const match = typeof v === 'string' && /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,7}))?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(v);
  if (!match || match[1].startsWith('0000') || /^[+-]14:(?!00)/.test(match[3])) throw Error('repair_payload_invalid');
  const local = new Date(`${match[1]}Z`);
  if (!Number.isFinite(local.getTime()) || local.toISOString().slice(0,19) !== match[1]) throw Error('repair_payload_invalid');
  const utc = new Date(`${match[1]}${match[3]}`).toISOString();
  if (utc.startsWith('0000') || utc.length !== 24) throw Error('repair_payload_invalid');
  return `${utc.slice(0,19)}.${(match[2]??'').padEnd(7,'0')}Z`;
}
function normalizeAssessmentDecimal(value: unknown): string | null {
  if (value == null) return null;
  const decimal = typeof value === 'number' && Number.isFinite(value) ? String(value) :
    value && typeof value === 'object' && Object.keys(value).length === 1 ? (value as {decimal?:unknown}).decimal : null;
  if (typeof decimal !== 'string' || !/^-?(?:0|[1-9]\d*)(?:\.\d{1,28})?$/.test(decimal) ||
      decimal.replace(/[-.]/g,'').length > 28) throw Error('repair_payload_invalid');
  const normalized = decimal.includes('.') ? decimal.replace(/0+$/,'').replace(/\.$/,'') : decimal;
  return normalized === '-0' ? '0' : normalized;
}
function normalizeAssessmentMeasurements(items: unknown): unknown {
  if (!Array.isArray(items)) throw Error('repair_payload_invalid');
  return items.map(item => {
    const normalized = normalizeOptionalFields(item, MEASUREMENT_OPTIONAL);
    if (!normalized || typeof normalized !== 'object' || Array.isArray(normalized)) throw Error('repair_payload_invalid');
    const m = normalized as Record<string, unknown>;
    m.value = normalizeAssessmentDecimal(m.value);
    return m;
  });
}
function normalizeAssessmentEvidence(items: unknown): unknown {
  if (!Array.isArray(items)) throw Error('repair_payload_invalid');
  return items.map(item => {
    const normalized = normalizeOptionalFields(item, ['attemptChecklist']);
    if (!normalized || typeof normalized !== 'object' || Array.isArray(normalized)) throw Error('repair_payload_invalid');
    const e = normalized as Record<string, unknown>;
    e.capturedAt = normalizeAssessmentTimestamp(e.capturedAt);
    if (e.coordinates == null) delete e.coordinates;
    else {
      const coordinates = normalizeOptionalFields(e.coordinates, ['accuracyMeters', 'source', 'acquiredAt']);
      if (!coordinates || typeof coordinates !== 'object' || Array.isArray(coordinates)) throw Error('repair_payload_invalid');
      const gps = coordinates as Record<string, unknown>;
      gps.acquiredAt = normalizeAssessmentTimestamp(gps.acquiredAt);
      e.coordinates = gps;
    }
    return e;
  });
}
/** Compare submitted content, excluding transport origin/key/device metadata. */
export function sameRepairAssessmentSource(a: Record<string,unknown>,b: Record<string,unknown>): boolean {
  const source=(p:Record<string,unknown>)=>({
    fieldFirstStartId:p.fieldFirstStartId??null,
    measurements:normalizeAssessmentMeasurements(p.measurements??[]),
    evidence:normalizeAssessmentEvidence(p.evidence??[]),
    locationProof:normalizeOptionalFields(p.locationProof??null, POSITION_OPTIONAL),
    stopConditions:p.stopConditions??null,
  });
  try { return canonical(source(a))===canonical(source(b)); }
  catch { return false; }
}
/** Local edits never grant authority: they invalidate the previous assessment for a new start. */
export function repairAssessmentMatchesDraft(payload: Record<string,unknown>,draft: FieldDraft): boolean {
  const captures=draft.captures.filter(c=>c.purpose!=='AFTER');
  if(captures.some(c=>!c.verified||!c.upload?.fileId||c.cancelState==='REQUESTED'||c.cancelState==='UNKNOWN'||c.cancelState==='BLOCKED'))return false;
  // An older assessment may have been signed before locally saved GPS was sent.
  const declared = Array.isArray(payload.evidence) ? payload.evidence : [];
  const gpsOrigins = new Set(declared.filter(e => e?.coordinates != null).map(e => e.captureOriginId));
  return sameRepairAssessmentSource(payload,{
    fieldFirstStartId:payload.fieldFirstStartId,measurements:draft.measurements,locationProof:draft.locationProof,
    evidence:captures.map(c=>({captureOriginId:c.id,fileId:c.upload!.fileId,purpose:c.purpose,
      checksumSha256:c.checksum,mediaType:c.mediaType,capturedAt:c.capturedAt,
      ...(gpsOrigins.has(c.id) ? crewEvidenceGpsFields(c.coordinates) : {})})),
  });
}
function snapshot(intent: RepairIntent): RepairJournalRecord {
  validateIdentity(intent.identity);
  if (![intent.identity.packageId,intent.identity.itemId,intent.identity.bindingId,intent.identity.assignmentId].every(isCrewResourceId) ||
      !isRepairItemVersion(intent.itemVersion) || !/^[A-Za-z0-9._:-]{1,128}$/.test(intent.key) ||
      !['assessment','start','finish','attempt','supplement'].includes(intent.operation) ||
      !intent.payload || Array.isArray(intent.payload) || typeof intent.payload !== 'object' ||
      (intent.fieldReviewDueAt !== undefined && (intent.operation !== 'attempt' ||
        typeof intent.fieldReviewDueAt !== 'string' || !Number.isFinite(Date.parse(intent.fieldReviewDueAt))))) throw new Error('repair_intent_invalid');
  // Select fields explicitly; callers cannot persist arbitrary auth state alongside an intent.
  const { actor,scope,environment,projectId,taskId,packageId,itemId,bindingId,assignmentId } = intent.identity;
  return JSON.parse(canonical({ schema: 1, phase: 'PREPARED', identity: { actor,scope,environment,projectId,taskId,packageId,itemId,bindingId,assignmentId },
    operation: intent.operation, key: intent.key, itemVersion: intent.itemVersion, ifMatch: `"${intent.itemVersion}"`, payload: intent.payload,
    ...(intent.fieldReviewDueAt !== undefined ? { fieldReviewDueAt: intent.fieldReviewDueAt } : {}) }));
}
function decode(payload: string): RepairJournalRecord {
  try {
    const row = JSON.parse(payload) as RepairJournalRecord;
    const base = snapshot(row);
    if (row.schema !== 1 || !['PREPARED','PENDING','ACKNOWLEDGED','CONFIRMED','REJECTED'].includes(row.phase)) throw new Error();
    if (row.receipt && (!isRepairItemVersion(row.receipt.itemVersion) || row.receipt.data.itemId !== row.identity.itemId ||
        (row.operation === 'attempt' || row.operation === 'supplement' ? ![row.receipt.data.attemptId,row.receipt.data.linkId,row.receipt.data.submissionId,row.receipt.data.reviewClockId].every(isCrewResourceId) :
          !isCrewResourceId(row.receipt.data.id) || row.receipt.data.taskId !== row.identity.taskId))) throw new Error();
    if (['ACKNOWLEDGED','CONFIRMED'].includes(row.phase) && !row.receipt) throw new Error();
    if (row.phase === 'REJECTED' && (!row.rejection || ![400,401,403,404,409,412,422,428].includes(row.rejection.status))) throw new Error();
    if (canonical({ ...base, phase: row.phase, ...(row.receipt ? {receipt:row.receipt} : {}),
      ...(row.rejection ? {rejection:row.rejection} : {}) }) !== canonical(row)) throw new Error();
    return row;
  } catch { throw new Error('repair_journal_invalid'); }
}
function journalKey(record: RepairIntent): string {
  const i = record.identity;
  return taskPartition(i) + JSON.stringify([i.scope,i.itemId,record.key]);
}
function taskPartition(i: RepairIdentity): string {
  return `t06a:${JSON.stringify([i.environment,i.actor,i.projectId,i.taskId])}:`;
}
function sameTask(a: RepairIdentity, b: RepairIdentity): boolean {
  return (['actor','environment','projectId','taskId'] as const).every(k => a[k] === b[k]);
}
async function readOriginalRepairRows(connection: SQLiteDatabase, context: RepairIdentity): Promise<RepairJournalRecord[]> {
  // Scope before decoding: corruption in another account/task/environment stays isolated.
  // Sessions share this partition so relogin cannot overwrite unresolved work.
  const prefix = taskPartition(context);
  const result = await connection.getAllAsync<{id:string;payload:string}>(
    'SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ? ORDER BY rowid', KIND, prefix.length, prefix);
  return result.map(row => {
    const record = decode(row.payload);
    if (!sameTask(context, record.identity) || row.id!==journalKey(record)) throw new Error('repair_journal_invalid');
    return record;
  });
}
// Recovery evidence is separate from the command row. Its source fingerprint includes
// the original phase/receipt, so a replaced/corrupt source never acquires an overlay.
export async function readRepairJournalRows(connection: SQLiteDatabase, context: RepairIdentity,
  guard: () => void): Promise<RepairJournalRecord[]> {
  const source = await readOriginalRepairRows(connection, context); guard();
  const prefix=taskPartition(context);
  const overlays=await connection.getAllAsync<{id:string;payload:string}>(
    'SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ?', RECOVERY_KIND,prefix.length,prefix);
  guard();
  const seen=new Set<string>();
  const result=source.map(original=>{
    if(seen.has(original.key))throw Error('repair_journal_invalid');seen.add(original.key);
    const overlay=overlays.find(o=>o.id===journalKey(original)+':recovery');
    if(overlay){
      try {
        const evidence=JSON.parse(overlay.payload), recovered=decode(canonical(evidence.record));
        if(evidence.source!==canonical(original)||canonical(snapshot(original))!==canonical(snapshot(recovered))||
          !['PENDING','ACKNOWLEDGED','CONFIRMED','REJECTED'].includes(recovered.phase))throw Error();
        return recovered;
      }catch{throw Error('repair_journal_invalid');}
    }
    // Historical authentication/concurrency errors do not prove that the intent was never committed.
    if(original.phase==='REJECTED'&&[401,409,412].includes(original.rejection?.status??0)){
      const {rejection: _rejection,...rest}=original;return {...rest,phase:'PENDING' as const};
    }
    return original;
  });
  if(overlays.some(o=>!source.some(row=>journalKey(row)+':recovery'===o.id)))throw Error('repair_journal_invalid');
  const resolutions=await connection.getAllAsync<{id:string;payload:string}>(
    'SELECT id, payload FROM local_draft WHERE kind = ? AND substr(id, 1, ?) = ?', REJECTION_RESOLUTION,prefix.length,prefix);
  guard();
  return result.map(row=>{
    const candidates=resolutions.filter(o=>o.id.startsWith(journalKey(row)+':resolved:'));
    const resolution=candidates.map(o=>JSON.parse(o.payload)).find(value=>sameRepairIdentity(value.current,context)||
      value.successor&&source.some(next=>canonical(snapshot(next))===canonical(value.successor)));
    if(!resolution)return row;
    if(row.phase!=='REJECTED'||resolution.source!==canonical(row)||!sameTask(resolution.current,context))throw Error('repair_journal_invalid');
    if(resolution.successor&&(!sameBinding(row.identity,resolution.successor.identity)||row.itemVersion!==resolution.successor.itemVersion||row.operation!==resolution.successor.operation))throw Error('repair_journal_invalid');
    return {...row,rejectionResolved:true};
  });
}

/** Durable storage only. Dispatch is explicit and online in crewRepairWorkflow. */
export async function openRepairJournal(identity: RepairIdentity,
  current: () => RepairIdentity | null = () => currentRepairIdentity(identity.projectId, identity.taskId)) {
  const context = { ...identity };
  validateIdentity(context);
  const guard = () => { if (!sameRepairIdentity(context, current())) throw new Error('repair_session_changed'); };
  guard();
  const db = openDatabase(); await initDatabase(db); guard();
  const originals = (connection: SQLiteDatabase) => readOriginalRepairRows(connection, context);
  const rows = (connection: SQLiteDatabase) => readRepairJournalRows(connection, context, guard);
  return {
    /** Workflow must validate current assignment/binding before exposing these rows. Never dispatches. */
    async history(): Promise<RepairJournalRecord[]> {guard();const result=await rows(db);guard();return result;},
    async historicalRead(key:string): Promise<RepairJournalRecord|null> {guard();const result=await rows(db);guard();return result.find(r=>r.key===key)??null;},
    async list(): Promise<RepairJournalRecord[]> {
      guard(); const result = await rows(db); guard();
      if (result.some(r => !sameRepairIdentity(context,r.identity) && !['CONFIRMED','REJECTED'].includes(r.phase))) throw new Error('repair_previous_session_unresolved');
      return result.filter(r => sameRepairIdentity(context,r.identity));
    },
    async read(key: string): Promise<RepairJournalRecord | null> {
      guard(); const result = await rows(db); guard();
      const row = result.find(r => sameRepairIdentity(context,r.identity) && r.key === key);
      return row ?? null;
    },
    async prepare(intent: RepairIntent): Promise<RepairJournalRecord> {
      guard(); const record = snapshot(intent);
      if (!sameRepairIdentity(context, record.identity)) throw new Error('repair_session_changed');
      await db.withExclusiveTransactionAsync(async transaction => {
        guard(); const all = await rows(transaction); guard();
        const stored=all.filter(r=>!r.rejectionResolved);
        // A resolution authorizes only this binding and the freshly checked item version.
        const resolved=all.at(-1)?.rejectionResolved?all.at(-1):undefined;
        if(resolved&&(!sameBinding(resolved.identity,record.identity)||resolved.itemVersion!==record.itemVersion||resolved.operation!==record.operation))throw Error('repair_history_requires_reconciliation');
        const identical = all.find(r => r.key === record.key);
        if (identical) {
          if (canonical(snapshot(identical)) !== canonical(record)) throw new Error('repair_unresolved_command');
          return;
        }
        if(['assessment','start','finish'].includes(record.operation)){
          const drafts=await transaction.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind=?','T05B_FIELD');guard();
          if(drafts.some(row=>{const d=JSON.parse(row.payload);return d.actor===context.actor&&d.environment===context.environment&&
            d.projectId===context.projectId&&d.taskId===context.taskId&&d.offlineRepair;}))throw Error('repair_signed_command_pending');
        }
        // Same exclusive transaction as command INSERT: do not mix online and signed repair roots.
        const signedPrefix='c10bc:'+JSON.stringify([context.environment,context.actor,'REPAIR_CREW'])+':';
        const signed=await transaction.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE kind=? AND substr(id,1,?)=?',
          'C10BC_IMMUTABLE_COMMAND_V1',signedPrefix.length,signedPrefix);guard();
        const offlineRows=signed.map(row=>JSON.parse(row.payload)).filter(r=>r.projectId===record.identity.projectId);
        const signedRepair=offlineRows.filter(r=>r.proof?.kind==='signed-field-batch'&&
          (JSON.parse(r.body).operations??[]).some((op:{kind?:string;taskId?:string;repair?:{resourceId?:string}})=>
            ['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'].includes(String(op.kind))&&op.taskId===record.identity.taskId&&op.repair?.resourceId===record.identity.itemId));
        const onlineFollowup=record.operation==='attempt'||record.operation==='supplement';
        const hybridAssessmentId=record.operation==='start'?record.payload.assessmentId:
          stored.find(r=>r.operation==='start'&&r.phase==='CONFIRMED')?.payload.assessmentId;
        const hybridAssessment=(record.operation==='start'||record.operation==='finish')&&signedRepair.length>0&&signedRepair.every(r=>{
          const owned=(row:typeof r)=>row.identity?.actor===context.actor&&row.identity?.environment===context.environment&&row.identity?.role==='REPAIR_CREW';
          const {registrationId,deviceId}=r.proof,exact=JSON.parse(r.body);
          if(r.phase!=='RECONCILED'||!owned(r)||!isCrewResourceId(registrationId)||!isCrewResourceId(deviceId)||
            !isCrewResourceId(exact.batchId)||exact.batchId!==r.proof.sourceBatchId||exact.sourceDeviceRegistrationId!==registrationId||
            offlineRows.some(row=>row.proof?.kind==='revocation'&&owned(row)&&row.proof.registrationId===registrationId)||
            !offlineRows.some(row=>row.phase==='RECONCILED'&&row.proof?.kind==='enrollment'&&owned(row)&&row.receipt?.id===registrationId&&
              row.receipt?.deviceId===deviceId&&row.receipt?.actorId===context.actor&&row.receipt?.revokedAt===null))return false;
          if(r.identity.scope!==context.scope&&!offlineRows.some(row=>row.phase==='RECONCILED'&&row.proof?.kind==='session-confirm'&&owned(row)&&
            row.identity.scope===context.scope&&row.proof.confirmedScope===context.scope&&row.proof.registrationId===registrationId))return false;
          const ops=(exact.operations??[]).filter((op:OfflineRecord)=>op.taskId===context.taskId&&(op.repair as OfflineRecord)?.resourceId===record.identity.itemId);
          return ops.length>0&&ops.every((op:OfflineRecord)=>op.kind==='REPAIR_ASSESSMENT'&&op.effectId===hybridAssessmentId&&
            op.originalActorId===context.actor&&op.sourceDeviceId===deviceId&&op.assignmentId===record.identity.assignmentId&&
            offlineRows.some(row=>row.phase==='RECONCILED'&&row.proof?.kind==='snapshot'&&owned(row)&&
              signedRepairSnapshotMatches(row.receipt,op,registrationId,record.identity)&&row.receipt?.snapshot?.repair?.mode==='FastTrack')&&
            (r.verifiedItems??[]).some((v:OfflineRecord)=>v.originId===op.originId&&v.effectId===op.effectId&&v.canonicalOriginId===op.originId&&
              v.serverBatchId===r.receipt?.batchId&&isCrewResourceId(v.serverBatchId)&&v.kind===op.kind&&['COMMITTED','REPLAYED'].includes(String(v.state)))&&
            (r.receipt?.items??[]).some((v:OfflineRecord)=>v.originId===op.originId&&v.effectId===op.effectId&&v.canonicalOriginId===op.originId&&
              v.kind===op.kind&&['COMMITTED','REPLAYED'].includes(String(v.state))&&v.durableAcknowledgment===true&&
              (v.outcome as OfflineRecord)?.id===hybridAssessmentId&&(v.outcome as OfflineRecord)?.itemId===record.identity.itemId&&
              (v.outcome as OfflineRecord)?.taskId===context.taskId&&(v.outcome as OfflineRecord)?.readiness==='READY'&&
              (v.outcome as OfflineRecord)?.stage==='PRE_EXECUTION'&&(v.outcome as OfflineRecord)?.firstStartId===
                (record.operation==='start'?record.payload.fieldFirstStartId:stored.find(r=>r.operation==='start')?.payload.fieldFirstStartId)));
        });
        if (signedRepair.some(r => r.phase !== 'RECONCILED') || (record.fieldReviewDueAt && signedRepair.length)) throw Error('repair_signed_command_pending');
        if (!onlineFollowup && !hybridAssessment && signedRepair.length && record.operation !== 'finish')
          throw Error('repair_signed_command_pending');
        const existing = stored.find(r => !['CONFIRMED','REJECTED'].includes(r.phase));
        // Includes old sessions and replaced items: unknown work cannot be overwritten by relogin/reassignment.
        if (existing) {
          throw new Error('repair_unresolved_command');
        }
        if (record.operation === 'finish' || record.operation === 'attempt') {
          const previous = stored.at(-1);
          const required = record.operation === 'finish' ? 'start' : 'finish';
          const receiptId = record.operation === 'finish' ? record.payload.executionStartId : record.payload.executionFinishId;
          const mixedFinish = record.operation === 'finish' && stored.length === 0;
          const signedAttempt = record.operation === 'attempt' && (stored.length === 0 || previous?.operation === 'start');
          const currentSnapshot = mixedFinish ? offlineRows.filter(row => row.proof?.kind === 'snapshot' &&
            JSON.parse(row.body).taskId === context.taskId).at(-1) : undefined;
          const currentRepair = currentSnapshot?.receipt?.snapshot?.repair;
          const snapshotConfirmsStart = currentSnapshot?.phase === 'RECONCILED' &&
            currentRepair?.mode === 'FastTrack' && currentRepair.state === 'InProgress' &&
            currentRepair.currentExecutionStartId === receiptId && currentRepair.currentExecutionFinishId == null &&
            currentRepair.itemVersion === record.itemVersion && currentRepair.crewId === context.actor &&
            currentRepair.assignmentId === record.identity.assignmentId && currentRepair.taskId === context.taskId &&
            currentRepair.packageId === record.identity.packageId && currentRepair.itemId === record.identity.itemId &&
            currentRepair.bindingId === record.identity.bindingId;
          const signedPredecessor = (mixedFinish && snapshotConfirmsStart || signedAttempt) && signedRepair.some(r => {
            const owned=(row:typeof r)=>row.identity?.actor===context.actor&&row.identity?.environment===context.environment&&row.identity?.role==='REPAIR_CREW';
            const {registrationId,deviceId}=r.proof;
            const exact=JSON.parse(r.body);
            if(r.phase!=='RECONCILED'||!owned(r)||!isCrewResourceId(registrationId)||!isCrewResourceId(deviceId)||!isCrewResourceId(exact.batchId)||
              exact.sourceDeviceRegistrationId!==registrationId||exact.batchId!==r.proof.sourceBatchId||
              offlineRows.some(row=>row.proof?.kind==='revocation'&&owned(row)&&row.proof.registrationId===registrationId)||
              !offlineRows.some(row=>row.phase==='RECONCILED'&&row.proof?.kind==='enrollment'&&owned(row)&&
                row.receipt?.id===registrationId&&row.receipt?.deviceId===deviceId&&row.receipt?.actorId===context.actor&&row.receipt?.revokedAt===null))return false;
            if(r.identity.scope!==context.scope&&!offlineRows.some(row=>row.phase==='RECONCILED'&&row.proof?.kind==='session-confirm'&&owned(row)&&
              row.identity.scope===context.scope&&row.proof.confirmedScope===context.scope&&row.proof.registrationId===registrationId))return false;
            const ops = (exact.operations ?? []) as OfflineRecord[];
            const verified = (r.verifiedItems ?? []) as Record<string, unknown>[];
            const receipts = ((r.receipt as { items?: Record<string, unknown>[] } | undefined)?.items ?? []);
            const kind = mixedFinish ? 'REPAIR_EXECUTION_START' : 'REPAIR_EXECUTION_FINISH';
            return ops.some(op => op.kind === kind && op.effectId === receiptId && op.originId === receiptId &&
              op.originalActorId===context.actor&&op.sourceDeviceId===deviceId&&op.assignmentId===record.identity.assignmentId&&
              op.taskId === record.identity.taskId && (op.repair as { resourceId?: string } | undefined)?.resourceId === record.identity.itemId &&
              offlineRows.some(row=>row.phase==='RECONCILED'&&row.proof?.kind==='snapshot'&&owned(row)&&
                signedRepairSnapshotMatches(row.receipt,op,registrationId,record.identity) &&
                (!(mixedFinish || stored.length) || row.receipt?.snapshot?.repair?.mode === 'FastTrack') &&
                (!stored.length || !!confirmedOnlineFastTrackStart(stored, record.identity, row.receipt.snapshot.repair))) &&
              verified.some(v => v.originId === op.originId && v.effectId === receiptId && v.canonicalOriginId === op.originId &&
                v.serverBatchId===r.receipt?.batchId&&isCrewResourceId(v.serverBatchId)&&
                v.kind === kind && ['COMMITTED','REPLAYED'].includes(String(v.state))) &&
              receipts.some(item => item.originId === op.originId && item.effectId === receiptId && item.canonicalOriginId === op.originId &&
                item.kind === kind && ['COMMITTED','REPLAYED'].includes(String(item.state)) && item.durableAcknowledgment === true &&
                (!stored.length || (item.outcome as OfflineRecord)?.executionStartId === previous?.receipt?.data.id) &&
                (item.outcome as Record<string, unknown> | undefined)?.id === receiptId &&
                (item.outcome as Record<string, unknown> | undefined)?.itemId === record.identity.itemId &&
                (item.outcome as Record<string, unknown> | undefined)?.taskId === record.identity.taskId));
          });
          if (record.operation === 'finish' && signedRepair.length && !hybridAssessment && !signedPredecessor)
            throw Error('repair_signed_command_pending');
          if (mixedFinish && signedRepair.some(row => (JSON.parse(row.body).operations as OfflineRecord[]).some(op =>
            op.kind === 'REPAIR_EXECUTION_FINISH' && op.taskId === context.taskId &&
            (op.repair as OfflineRecord)?.resourceId === record.identity.itemId))) throw Error('repair_signed_command_pending');
          if (!signedPredecessor && (!previous || previous.operation !== required || previous.phase !== 'CONFIRMED' ||
              !sameBinding(previous.identity,record.identity) || previous.receipt?.data.id !== receiptId ||
              previous.receipt?.itemVersion !== record.itemVersion || stored.some(r => r.operation === record.operation || r.phase === 'REJECTED')))
            throw new Error('repair_history_requires_reconciliation');
        } else if (record.operation === 'start') {
          const assessment = stored.filter(r=>r.operation==='assessment').at(-1);
          if (stored.some(r=>r.operation==='start')||(!hybridAssessment&&(!assessment || assessment.phase!=='CONFIRMED' || assessment.receipt?.data.id!==record.payload.assessmentId || assessment.receipt?.data.readiness !== 'READY' ||
            assessment.receipt.data.stage !== 'PRE_EXECUTION' ||
            !sameBinding(assessment.identity,record.identity) ||
            assessment.payload.fieldFirstStartId !== record.payload.fieldFirstStartId ||
            assessment.receipt.itemVersion !== record.itemVersion))) throw new Error('repair_assessment_required');
        } else if (record.operation === 'supplement' && stored.length) {
          const previous = stored.at(-1);
          const previousSubmission = previous?.payload.fieldSubmissionId;
          if (!previous || !['attempt','supplement'].includes(previous.operation) || previous.phase !== 'CONFIRMED' ||
              !sameBinding(previous.identity,record.identity) ||
              !isCrewResourceId(record.payload.fieldSubmissionId) || record.payload.fieldSubmissionId === previousSubmission ||
              previous.receipt?.data.submissionId !== previousSubmission ||
              !previous.receipt?.itemVersion)
            throw new Error('repair_history_requires_reconciliation');
        } else if (stored.length) {
          const previous=stored[stored.length-1];
          if (record.operation!=='assessment' || stored.some(r=>r.operation!=='assessment'||r.phase!=='CONFIRMED') ||
              !sameBinding(previous.identity,record.identity) ||
              !['INCOMPLETE','READY'].includes(String(previous.receipt?.data.readiness)) || previous.receipt?.data.stage!=='PRE_EXECUTION' ||
              previous.payload.fieldFirstStartId!==record.payload.fieldFirstStartId || previous.receipt?.itemVersion!==record.itemVersion ||
              (previous.receipt.data.readiness==='READY'&&sameRepairAssessmentSource(previous.payload,record.payload)) ||
              canonical(previous.payload)===canonical(record.payload)) throw new Error('repair_history_requires_reconciliation');
        }
        const now = new Date().toISOString();
        await transaction.runAsync('INSERT INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          journalKey(record), KIND, canonical(record), now, now);
        if(resolved){
          const id=journalKey(resolved)+':resolved:'+context.scope;
          const value=(await transaction.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id = ? AND kind = ?',id,REJECTION_RESOLUTION))[0];
          if(!value)throw Error('repair_rejection_resolution_blocked');
          await transaction.runAsync('UPDATE local_draft SET payload = ?, updated_at = ? WHERE id = ? AND kind = ?',
            canonical({...JSON.parse(value.payload),successor:record}),now,id,REJECTION_RESOLUTION);
        }
        guard(); // Throw rolls back if the account changes while SQLite is writing.
      });
      guard();
      return record;
    },
    /** Separate explicit resolution; original rejected command, receipt and media remain untouched. */
    async resolveRejection(key: string, expected: RepairCommandIdentity, itemVersion: string) {
      guard();
      await db.withExclusiveTransactionAsync(async transaction=>{
        const all=await rows(transaction);guard();const row=all.find(c=>c.key===key);
        if(!row||row.phase!=='REJECTED'||!sameBinding(row.identity,expected)||row.itemVersion!==itemVersion||
          all.some(c=>!['CONFIRMED','REJECTED'].includes(c.phase))||all.at(-1)?.key!==key)throw Error('repair_rejection_resolution_blocked');
        const {rejectionResolved:_resolved,...original}=row;
        const proof=(await transaction.getAllAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id = ? AND kind = ?',journalKey(row)+':proof',REJECTION_PROOF))[0];guard();
        if(!proof||JSON.parse(proof.payload).source!==canonical(original)||JSON.parse(proof.payload).basis!=='FIRST_DISPATCH_DEFINITIVE_RESPONSE')throw Error('repair_rejection_proof_missing');
        const now=new Date().toISOString();
        await transaction.runAsync('INSERT INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at',
          journalKey(row)+':resolved:'+context.scope,REJECTION_RESOLUTION,canonical({source:canonical(original),current:context}),now,now);
        guard();
      });guard();
    },
    async transition(key: string, phase: RepairJournalRecord['phase'],
      evidence?: Pick<RepairJournalRecord,'receipt'|'rejection'>, firstDispatchRejection = false): Promise<RepairJournalRecord> {
      guard(); let updated: RepairJournalRecord | undefined;
      await db.withExclusiveTransactionAsync(async transaction => {
        guard(); const stored = await rows(transaction); guard();
        const row = stored.find(r => r.key === key);
        if (!row) throw new Error('repair_command_missing');
        const allowed: Record<RepairJournalRecord['phase'],string[]> = {PREPARED:['PENDING'],PENDING:['PENDING','ACKNOWLEDGED','REJECTED'],ACKNOWLEDGED:['CONFIRMED'],CONFIRMED:[],REJECTED:[]};
        if (!allowed[row.phase].includes(phase)) throw new Error('repair_phase_invalid');
        if (row.receipt && evidence?.receipt && canonical(row.receipt) !== canonical(evidence.receipt)) throw new Error('repair_receipt_immutable');
        updated = decode(canonical({...row,...evidence,phase}));
        const source=(await originals(transaction)).find(r=>r.key===key);guard();
        if(!source)throw Error('repair_command_missing');
        if(!sameRepairIdentity(context,source.identity) || source.phase==='REJECTED'&&[401,409,412].includes(source.rejection?.status??0)){
          // Exclusive transaction serializes overlay transitions; historical command bytes stay intact.
          const now=new Date().toISOString();
          await transaction.runAsync('INSERT INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at',
            journalKey(source)+':recovery',RECOVERY_KIND,canonical({source:canonical(source),record:updated}),now,now);
        }else{
          await transaction.runAsync('UPDATE local_draft SET payload = ?, updated_at = ? WHERE id = ? AND kind = ?',
            canonical(updated),new Date().toISOString(),journalKey(row),KIND);
        }
        if(firstDispatchRejection){
          if(phase!=='REJECTED'||row.phase!=='PENDING'||!updated.rejection||![400,403,404,422,428].includes(updated.rejection.status))throw Error('repair_rejection_proof_invalid');
          const now=new Date().toISOString();
          await transaction.runAsync('INSERT INTO local_draft (id, kind, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
            journalKey(updated)+':proof',REJECTION_PROOF,canonical({source:canonical(updated),basis:'FIRST_DISPATCH_DEFINITIVE_RESPONSE'}),now,now);
        }
        guard();
      });
      guard(); return updated!;
    },
  };
}
