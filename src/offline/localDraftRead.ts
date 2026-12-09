import { initDatabase, openDatabase } from './database';
import { decodeOfflineJournalRecord } from '../api/crewOfflineJournal';
import { signedFieldTaskSource } from '../api/crewFieldTaskRecovery';
import { readRetainedCrewTaskPresentation } from '../api/crewLocalDrafts';
import { validateCrewTaskDetail } from '../api/crewApi';
import { decodeFieldDraft } from '../api/crewFieldDraft';
import type { FieldDraft } from '../api/crewFieldDraft';
import type { CrewTask } from '../api/crewApi';

/** SecureStore continuity identifies local data only; it never authorizes network requests. */
export interface LocalDraftReadIdentity {
  environment: string;
  actor: string;
  scope: string;
  role: 'REPAIR_CREW' | 'REPORTER';
}
export interface LocalDraftSummary {
  key: string;
  reference: string;
  referenceLabel?: string;
  updatedAt: string;
  photoCount: number;
  measurementCount: number;
  description: string | null;
  hasCommand: boolean;
  editable?: boolean;
  recordKind?: 'dossier' | 'technical';
  taskCode?: string | null;
  taskKind?: string | null;
  statusLabel?: string;
}

/** This handle carries no authority to sign, upload, submit or open a role route. */
export interface LocalCrewMeasurementDraft {
  measurements: ReadonlyArray<{type: string; unit: string; value: number}>;
}
const localEdits = new WeakMap<LocalCrewMeasurementDraft, {
  identity: LocalDraftReadIdentity; key: string; payload: string; source: string;
}>();

async function readEditableLocalDraft(db: ReturnType<typeof openDatabase>, identity: LocalDraftReadIdentity,
  key: string, current: () => boolean) {
  const check = () => { if (!current()) throw Error('local_session_changed'); };
  check();
  let scope: unknown;
  try { scope = JSON.parse(identity.scope); } catch { throw Error('local_identity_invalid'); }
  if (identity.role !== 'REPAIR_CREW' || !identity.actor || !identity.environment || !Array.isArray(scope) ||
    scope.length !== 2 || scope[0] !== identity.actor || typeof scope[1] !== 'string' || !scope[1]) throw Error('local_identity_invalid');
  const row = await db.getFirstAsync<{payload: string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?', key, 'T05B_FIELD'); check();
  if (!row) throw Error('local_draft_unavailable');
  const draft = decodeFieldDraft(row.payload);
  const base = 't05b:' + JSON.stringify([identity.environment, identity.actor, draft.projectId, draft.taskId]);
  const scoped = base + ':' + JSON.stringify(identity.scope);
  if (draft.actor !== identity.actor || draft.environment !== identity.environment || draft.scope !== identity.scope ||
    !draft.projectId || !draft.taskId || (key !== scoped && !key.startsWith(scoped + ':')) ||
    draft.command || draft.result || draft.supplement || draft.repairClaim || draft.offlineStart || draft.visitObservation || draft.offlineRepair ||
    !draft.measurements.length || draft.measurements.some(m => m.state !== 'KNOWN' || typeof m.value !== 'number' ||
      !Number.isFinite(m.value) || m.value < 0 || !m.sampleId || !m.type || !m.unit)) throw Error('local_draft_read_only');
  const latest = await db.getFirstAsync<{id: string}>(
    'SELECT id FROM local_draft WHERE kind=? AND (id=? OR substr(id,1,?)=?) ORDER BY rowid DESC LIMIT 1',
    'T05B_FIELD', base, base.length + 1, base + ':'); check();
  if (latest?.id !== key) throw Error('local_draft_changed');
  const deny = await db.getFirstAsync<{id: string}>('SELECT id FROM local_draft WHERE id=? AND kind=?',
    'crew-assignment-ended:' + JSON.stringify([identity.environment, identity.actor, draft.projectId.toLowerCase(), draft.taskId.toLowerCase()]),
    'CREW_ASSIGNMENT_ENDED_V1'); check();
  if (deny) throw Error('local_draft_read_only');
  const source = await db.getFirstAsync<{payload: string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',
    'crew-editor:' + JSON.stringify([identity.environment, identity.actor, identity.scope, draft.projectId, draft.taskId]), 'CREW_FIELD_EDITOR_SOURCE_V1'); check();
  if (!source) throw Error('local_draft_read_only');
  const saved = JSON.parse(source.payload) as {identity: LocalDraftReadIdentity & {partition: string}; task: CrewTask};
  const i = saved.identity, task = saved.task;
  if (!i || i.actor !== identity.actor || i.environment !== identity.environment || i.scope !== identity.scope || i.role !== identity.role ||
    i.partition !== 'h01:' + JSON.stringify([i.environment, i.actor, i.role]) || !task || task.isHistory || task.assignmentStatus === 'REJECTED' ||
    task.id !== draft.taskId || task.projectId !== draft.projectId || !task.detail || !task.etag ||
    task.detail.mode !== 'MEASURE_ONLY' || task.detail.status !== 'InProgress' || !task.detail.assignmentId || task.detail.repairContext) throw Error('local_draft_read_only');
  validateCrewTaskDetail(task.detail, task.etag, draft.projectId, draft.taskId, identity.actor);
  // Never rewrite measurements already referred to by a durable command, including another session.
  const commands = await db.getAllAsync<{payload: string; kind: string}>(
    'SELECT payload,kind FROM local_draft WHERE kind IN (?,?,?,?)',
    'C10BC_IMMUTABLE_COMMAND_V1', 'T05A_FIELD_COMMAND', 'T06A_REPAIR_COMMAND', 'CREW_FIELD_RECOVERY'); check();
  for (const command of commands) {
    const d = JSON.parse(command.payload), owner = d.identity ?? d.draft ?? d;
    // Legacy online start/accept records have no environment. Only confirmed
    // non-measurement actions are harmless; unresolved records fail closed.
    if (command.kind === 'T05A_FIELD_COMMAND' && d.actorId === identity.actor &&
      d.projectId === draft.projectId && d.taskId === draft.taskId &&
      (d.phase !== 'confirmed' || !['accept', 'start'].includes(d.action))) throw Error('local_draft_read_only');
    if ((owner.actor ?? owner.actorId) !== identity.actor || owner.environment !== identity.environment) continue;
    if (d.projectId === draft.projectId && typeof d.body === 'string' &&
      (JSON.parse(d.body).operations ?? []).some((op: {taskId?: string}) => op.taskId === draft.taskId) ||
      owner.projectId === draft.projectId && owner.taskId === draft.taskId) throw Error('local_draft_read_only');
  }
  check(); return {payload: row.payload, source: source.payload, draft};
}

export async function openLocalCrewMeasurementDraft(identity: LocalDraftReadIdentity, key: string, current: () => boolean): Promise<LocalCrewMeasurementDraft> {
  if (!current()) throw Error('local_session_changed');
  const db = openDatabase(); await initDatabase(db);
  const source = await readEditableLocalDraft(db, identity, key, current);
  const handle: LocalCrewMeasurementDraft = {measurements: source.draft.measurements.map(m => ({type: m.type, unit: m.unit, value: m.value!}))};
  localEdits.set(handle, {identity: {...identity}, key, payload: source.payload, source: source.source});
  return handle;
}

/** Read-only exact generation. No media URI, signed body or authority escapes. */
export async function openLocalCrewSavedDraft(identity: LocalDraftReadIdentity, key: string, current: () => boolean) {
  const check = () => { if (!current()) throw Error('local_session_changed'); };
  check();
  const claims = JSON.parse(identity.scope);
  if (identity.role !== 'REPAIR_CREW' || !identity.actor || !identity.environment || !Array.isArray(claims) ||
      claims.length !== 2 || claims[0] !== identity.actor || typeof claims[1] !== 'string' || !claims[1]) throw Error('local_identity_invalid');
  const db = openDatabase(); await initDatabase(db); check();
  const row = await db.getFirstAsync<{payload:string}>('SELECT payload FROM local_draft WHERE id=? AND kind=?',key,'T05B_FIELD'); check();
  if (!row) throw Error('local_draft_unavailable');
  const draft = decodeFieldDraft(row.payload);
  const base = 't05b:' + JSON.stringify([identity.environment,identity.actor,draft.projectId,draft.taskId]);
  const scoped = base + ':' + JSON.stringify(identity.scope);
  if (draft.actor !== identity.actor || draft.environment !== identity.environment || draft.scope !== identity.scope ||
      !draft.projectId || !draft.taskId || (key !== base && key !== scoped && !key.startsWith(scoped + ':'))) throw Error('local_draft_unavailable');
  const presentation = await readRetainedCrewTaskPresentation(identity,draft,current,db); check();
  return {...presentation,measurements:draft.measurements.map(m=>({type:m.type,unit:m.unit,value:m.value})),photoCount:draft.captures.length};
}

/** Exact-row CAS and exclusions run under the same lock used by signed journal insertion. */
export async function saveLocalCrewMeasurementDraft(handle: LocalCrewMeasurementDraft, values: readonly string[], current: () => boolean): Promise<void> {
  const edit = localEdits.get(handle);
  if (!edit || !current()) throw Error('local_session_changed');
  const numbers = values.map(value => /^\d+(?:[.,]\d+)?$/.test(value.trim()) ? Number(value.trim().replace(',', '.')) : NaN);
  if (numbers.length !== handle.measurements.length || numbers.some(value => !Number.isFinite(value) || value < 0)) throw Error('local_measurement_invalid');
  const db = openDatabase(); await initDatabase(db);
  await db.withExclusiveTransactionAsync(async tx => {
    const original = await readEditableLocalDraft(tx, edit.identity, edit.key, current);
    if (original.payload !== edit.payload || original.source !== edit.source) throw Error('local_draft_changed');
    const next: FieldDraft = {...original.draft, measurements: original.draft.measurements.map((m, index) => ({...m, value: numbers[index]}))};
    const result = await tx.runAsync('UPDATE local_draft SET payload=?,updated_at=? WHERE id=? AND kind=? AND payload=?',
      JSON.stringify(next), new Date().toISOString(), edit.key, 'T05B_FIELD', edit.payload);
    if (!current()) throw Error('local_session_changed');
    if (result.changes !== 1) throw Error('local_draft_changed');
  });
  localEdits.delete(handle);
}

/** No task authority, URI, command body/key, version, token or write API escapes. */
export async function loadLocalDraftSummaries(identity: LocalDraftReadIdentity, current: () => boolean): Promise<LocalDraftSummary[]> {
  let claims: unknown;
  try { claims = JSON.parse(identity.scope); } catch { throw Error('local_identity_invalid'); }
  if (!identity.environment || !identity.actor || !Array.isArray(claims) || claims.length !== 2 ||
      claims[0] !== identity.actor || typeof claims[1] !== 'string' || !claims[1] ||
      !['REPAIR_CREW', 'REPORTER'].includes(identity.role)) throw Error('local_identity_invalid');
  const check = () => { if (!current()) throw Error('local_session_changed'); };
  check();
  const db = openDatabase(); await initDatabase(db); check();
  const kinds = identity.role === 'REPAIR_CREW'
    ? ['T05B_FIELD', 'T06A_REPAIR_COMMAND', 'H01_RECEIVING_ACK', 'C10BC_IMMUTABLE_COMMAND_V1'] : ['reporter_pending_v1'];
  const rows = await db.getAllAsync<{id: string; kind: string; payload: string; updated_at: string}>(
    `SELECT id, kind, payload, updated_at FROM local_draft WHERE kind IN (${kinds.map(() => '?').join(',')}) ORDER BY updated_at DESC, id`,
    ...kinds);
  check();
  const result: LocalDraftSummary[] = [];
  for (const row of rows) {
    try {
      const d = JSON.parse(row.payload);
      if (!d || !Number.isFinite(Date.parse(row.updated_at))) continue;
      if (identity.role === 'REPAIR_CREW') {
        if (row.kind === 'C10BC_IMMUTABLE_COMMAND_V1') {
          const command = decodeOfflineJournalRecord(row.payload);
          if (command.proof.kind === 'session-confirm') continue;
          const i = command.identity;
          if (i.actor !== identity.actor || i.environment !== identity.environment || i.scope !== identity.scope ||
              i.role !== identity.role || i.partition !== 'h01:' + JSON.stringify([i.environment,i.actor,i.role]) ||
              row.id !== 'c10bc:' + JSON.stringify([i.environment,i.actor,i.role]) + ':' + command.id) continue;
          const field = ['PREPARED', 'IN_FLIGHT', 'UNKNOWN_OUTCOME', 'RECEIVED'].includes(command.phase) &&
            !command.terminalItems?.length && signedFieldTaskSource(command, i);
          const operations = JSON.parse(command.body).operations;
          const taskIds: string[] = Array.isArray(operations) ? [...new Set<string>(operations.filter((op: {taskId?:unknown;originalActorId?:unknown}) =>
            typeof op?.taskId === 'string' && op.originalActorId === identity.actor).map((op:{taskId:string})=>op.taskId))] : [];
          const presentation = taskIds.length === 1 ? await readRetainedCrewTaskPresentation(identity,{projectId:command.projectId,taskId:taskIds[0]},current,db) : {};
          check();
          result.push({...presentation,key:row.id, reference:command.id, referenceLabel:'Lệnh đồng bộ', recordKind:'technical', updatedAt:row.updated_at,
            photoCount:0, measurementCount:0, description:field && field.acceptedLocally
              ? 'Đã nhận và bắt đầu trên thiết bị. Chờ đồng bộ với máy chủ.' : 'Nhật ký đồng bộ đã lưu', hasCommand:true});
          continue;
        }
        if (row.kind !== 'T05B_FIELD') {
          // Inventory only. Never treat a local phase/overlay as a durable server receipt.
          const i = d.identity;
          if (!i || i.actor !== identity.actor || i.environment !== identity.environment || i.scope !== identity.scope ||
              typeof i.projectId !== 'string' || !i.projectId) continue;
          if (row.kind === 'T06A_REPAIR_COMMAND') {
            if (d.schema !== 1 || typeof i.taskId !== 'string' || !i.taskId || typeof i.itemId !== 'string' || !i.itemId ||
                typeof d.key !== 'string' || !d.key || !['PREPARED','PENDING','ACKNOWLEDGED','CONFIRMED','REJECTED'].includes(d.phase) ||
                !['assessment','start','finish','attempt','supplement'].includes(d.operation) ||
                !d.payload || typeof d.payload !== 'object' || Array.isArray(d.payload)) continue;
            const key = 't06a:' + JSON.stringify([i.environment,i.actor,i.projectId,i.taskId]) + ':' + JSON.stringify([i.scope,i.itemId,d.key]);
            if (row.id !== key) continue;
            result.push({...await readRetainedCrewTaskPresentation(identity,i,current,db),key:row.id, reference:i.taskId, recordKind:'technical', updatedAt:row.updated_at,
              photoCount:Array.isArray(d.payload.evidence) ? d.payload.evidence.length : 0,
              measurementCount:Array.isArray(d.payload.measurements) ? d.payload.measurements.length : 0,
              description:'Hồ sơ sửa chữa đã lưu', hasCommand:true});
          } else if (row.kind === 'H01_RECEIVING_ACK') {
            if (typeof d.requestId !== 'string' || !d.requestId || !['PENDING','CONFIRMED'].includes(d.phase) ||
                !d.body || d.body.claimedDeviceAt !== null || Object.keys(d.body).length !== 1) continue;
            if (row.id !== 'h01ack:' + JSON.stringify([i.environment,i.actor,i.projectId,d.requestId])) continue;
            result.push({key:row.id, reference:d.requestId, referenceLabel:'Yêu cầu tiếp nhận', recordKind:'technical', updatedAt:row.updated_at,
              photoCount:0, measurementCount:0, description:'Lệnh tiếp nhận đã lưu', hasCommand:true});
          }
          continue;
        }
        if (d.actor !== identity.actor || d.environment !== identity.environment || d.scope !== identity.scope ||
            typeof d.projectId !== 'string' || !d.projectId || typeof d.taskId !== 'string' || !d.taskId ||
            !Array.isArray(d.captures) || !Array.isArray(d.measurements)) continue;
        const base = 't05b:' + JSON.stringify([d.environment, d.actor, d.projectId, d.taskId]);
        const scoped = base + ':' + JSON.stringify(d.scope);
        if (row.id !== base && row.id !== scoped && !row.id.startsWith(scoped + ':')) continue;
        let editable = false;
        try { await readEditableLocalDraft(db,identity,row.id,current); editable = true; } catch { check(); }
        const presentation = await readRetainedCrewTaskPresentation(identity,d,current,db); check();
        const repairOperations = Array.isArray(d.offlineRepair?.operations) ? d.offlineRepair.operations : [];
        const hasRepairOperation = (kind: string) => repairOperations.some((op: {kind?: unknown} | null) => op?.kind === kind);
        const repairStatus = hasRepairOperation('REPAIR_EXECUTION_FINISH') ? 'Đã lưu kết thúc thi công trên thiết bị · Chưa gửi'
          : hasRepairOperation('REPAIR_EXECUTION_START') ? 'Đã bắt đầu trên thiết bị · Chưa gửi'
          : hasRepairOperation('REPAIR_ASSESSMENT') ? 'Đã lưu đánh giá trên thiết bị · Chưa gửi' : null;
        result.push({...presentation,editable,recordKind:'dossier',key: row.id, reference: d.taskId, updatedAt: row.updated_at,
          photoCount: d.captures.length, measurementCount: d.measurements.length, description: null,
          hasCommand: !!d.command, statusLabel:d.command ? 'Có lệnh đã lưu · Cần đối soát khi kết nối lại' : d.result ? 'Có kết quả đã lưu · Xem hồ sơ để kiểm tra' : repairStatus ?? (d.offlineStart ? 'Đã bắt đầu trên thiết bị · Chưa gửi' : d.supplement ? 'Nháp bổ sung · Chưa gửi' : 'Bản nháp trên thiết bị · Chưa gửi')});
      } else {
        if (d.ownerId !== identity.actor || d.provenance?.environment !== identity.environment ||
            d.provenance?.session !== identity.scope || d.retired || typeof d.id !== 'string' || !d.id ||
            typeof d.description !== 'string' || !Array.isArray(d.photos)) continue;
        const partition = 'reporter-v2:' + JSON.stringify([identity.environment, identity.actor, identity.scope]);
        if (row.id !== 'reporter-pending-v3:' + partition && row.id !== 'reporter-pending-v2:' + partition &&
            !row.id.startsWith('reporter-command-v1:' + partition + ':')) continue;
        result.push({key: row.id, reference: d.id, updatedAt: row.updated_at, photoCount: d.photos.length,
          measurementCount: 0, description: d.description.slice(0, 2000),
          hasCommand: !!(d.submitRequested || d.request || d.resultReportId || d.commandOutcome || d.photos.some((p: {itemId?: string} | null) => p?.itemId))});
      }
    } catch { /* Unrecognized/corrupt rows stay intact, with no ownership adoption. */ }
  }
  check();
  return result;
}
