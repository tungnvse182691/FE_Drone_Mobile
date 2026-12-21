import { apiClient } from './client';
import * as crew from './crewApi';
import { crewReadGuard } from './crewSafetyWorkflow';
import { decodeFieldDraft, newFieldDraft, openFieldRuntime, type FieldDraft, type FieldRuntime, uploadFieldCapture } from './crewFieldDraft';
import { initDatabase, openDatabase, saveDraft } from '../offline/database';
import { currentQueueIdentity, type QueueIdentity } from '../offline/upload-queue';
import type { RepairIdentity } from './crewRepairDraft';
import { uuidv4 } from '../utils/uuid';
import { DEFECT_TYPE_OPTIONS } from '../constants/defect-types';
import { parseMeasurementText } from '../utils/measurementInput';

export const discoveryStates = {
  DRAFT: 'Nháp ghi nhận', PENDING_PM: 'Chờ quản lý xem xét', SUPPLEMENT_REQUIRED: 'Cần bổ sung',
  KEEP_NEW: 'Đã ghi nhận hư hỏng mới', LINK_EXISTING: 'Đã liên kết hư hỏng', REJECT: 'Đã từ chối',
  FAST_TRACK_READY: 'Đã có nhiệm vụ sửa nhanh',
};

type State = keyof typeof discoveryStates;
export interface DiscoveryScope { projectId: string; taskId: string; assignmentId: string }
interface RepairScope {
  physicalRoadId: string; routeVersionId: string; segmentSetId: string | null; layoutRevisionId: string | null; slabId: string | null;
  fromMeters: number; toMeters: number; offsetFromMeters: number; offsetToMeters: number;
}
export interface DiscoveryGrant {
  id: string; parentAssignmentId: string; crewId: string; version: string; defectTypeCode: string; segmentId: string;
  scope: RepairScope; repairPlan: string; startsAt: string; endsAt: string; revokedAt: string | null;
  checklistVersion: string; measurements: { code: string; unit: string; minimum: number | null; maximum: number | null }[];
  stopConditions: string[];
}
interface DiscoverySummary { id: string; parentTaskId: string; crewId: string; state: State; defectId: string | null; createdAt: string; version: string }
export interface Discovery extends DiscoverySummary {
  projectId: string; parentAssignmentId: string; reasonCodes: string[];
  repair: { packageId: string; itemId: string; taskId: string; assignmentId: string; version: string } | null;
  history: { kind: string; payload: Record<string, unknown>; id: string }[];
}
export interface DiscoveryMeasurement { state: 'KNOWN' | 'UNKNOWN'; value: string; unknownReason: string; dimension: string; instrument: string; method: string }
export interface DiscoveryForm {
  description: string; defectTypeCode: string; severity: number; observedAt: string;
  grantId: string | null; grantVersion: string | null; scope: Record<'fromMeters' | 'toMeters' | 'offsetFromMeters' | 'offsetToMeters', string>;
  chainage: string; segmentConfirmed: boolean; measurements: Record<string, DiscoveryMeasurement>; stopConditions: Record<string, boolean | null>;
}

export function newDiscoveryForm(): DiscoveryForm {
  return { description: '', defectTypeCode: '', severity: 0, observedAt: new Date().toISOString(), grantId: null, grantVersion: null,
    scope: { fromMeters: '', toMeters: '', offsetFromMeters: '', offsetToMeters: '' }, chainage: '', segmentConfirmed: false,
    measurements: {}, stopConditions: {} };
}
export const emptyDiscoveryMeasurement: DiscoveryMeasurement = { state: 'UNKNOWN', value: '', unknownReason: '', dimension: '', instrument: '', method: '' };
export const discoveryMeasurementTypes = ['DepressionDepth', 'SlabFaultingHeight', 'ShoulderErosionExtent', 'Area', 'DepressionLength', 'DepressionWidth'] as const;
export function discoveryMeasurementDimension(code: string) {
  return code === 'Area' ? 'AREA' : discoveryMeasurementTypes.some(type => type === code) ? 'LENGTH' : null;
}
export function discoveryMeasurementDimensionLabel(code: string) {
  return code === 'Area' ? 'Diện tích' : discoveryMeasurementDimension(code) === 'LENGTH' ? 'Chiều dài' : 'Loại số đo chưa hợp lệ';
}
const discoveryTextLimits = { instrument: 260, method: 260, unknownReason: 500 } as const;
class DiscoveryValidationError extends Error {
  constructor(readonly code: string, readonly detail: string) { super(code); }
}

/** Device-clock preflight only. Server receive time remains authoritative. */
function discoveryTimestamp(value: unknown): number {
  if (typeof value !== 'string') return NaN;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,7})?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return NaN;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day &&
    hour < 24 && minute < 60 && second < 60 ? Date.parse(value) : NaN;
}
function discoveryCoordinatesValid(longitude: unknown, latitude: unknown) {
  return longitude === null && latitude === null || typeof longitude === 'number' && Number.isFinite(longitude) &&
    longitude >= -180 && longitude <= 180 && typeof latitude === 'number' && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90;
}
function discoveryCaptureMessage(photo: { capturedAt: string | null; longitude: number | null; latitude: number | null }, now: number): string | null {
  if (photo.capturedAt !== null) {
    const captured = discoveryTimestamp(photo.capturedAt);
    if (!Number.isFinite(captured)) return 'Thời gian chụp ảnh chưa hợp lệ. Ảnh và nháp vẫn được giữ để kiểm tra.';
    if (captured > now) return 'Thời gian chụp ảnh đang ở tương lai. Kiểm tra đồng hồ thiết bị và ảnh; ảnh và nháp vẫn được giữ.';
  }
  return discoveryCoordinatesValid(photo.longitude, photo.latitude) ? null : 'Tọa độ ảnh chưa hợp lệ. Cần đủ kinh độ và vĩ độ trong phạm vi hợp lệ; ảnh vẫn được giữ.';
}
export function discoveryEvidenceMessage(evidence: readonly DiscoveryPhoto[], now = Date.now()): string | null {
  if (evidence.length > 20) return 'Mỗi ghi nhận tối đa 20 ảnh. Chọn lại ảnh cần gửi; nháp vẫn được giữ.';
  for (const photo of evidence) {
    if (!photo || !crew.isCrewResourceId(photo.fileId) || !/^[a-f0-9]{64}$/.test(photo.checksumSha256)) return 'Mã tệp hoặc mã kiểm tra ảnh chưa hợp lệ. Ảnh và nháp vẫn được giữ.';
    const message = discoveryCaptureMessage(photo, now);
    if (message) return message;
  }
  if (new Set(evidence.map(photo => photo.fileId.toLowerCase())).size !== evidence.length) return 'Danh sách ảnh bị trùng mã tệp. Kiểm tra lại ảnh đã chọn.';
  return null;
}
export const discoveryEditable = (state: State) => state === 'DRAFT' || state === 'SUPPLEMENT_REQUIRED';
export const discoveryParentOpen = (status: string | null | undefined) => status === 'InProgress' || status === 'SupplementRequired';
export function activeDiscoveryGrant(grant: DiscoveryGrant, now = Date.now()) {
  return !grant.revokedAt && Date.parse(grant.startsAt) <= now && now < Date.parse(grant.endsAt);
}

function projectPath(scope: DiscoveryScope) {
  if (!Object.values(scope).every(crew.isCrewResourceId)) throw Error('discovery_assignment_changed');
  return `/projects/${scope.projectId}`;
}
function parentPath(scope: DiscoveryScope) { return `${projectPath(scope)}/field-inspection-tasks/${scope.taskId}`; }
function discoveryPath(scope: DiscoveryScope, id: string) {
  if (!crew.isCrewResourceId(id)) throw Error('discovery_readback_invalid');
  return `${projectPath(scope)}/field-observations/${id}`;
}

function validSummary(value: DiscoverySummary, actor: string) {
  return value && crew.isCrewResourceId(value.id) && crew.isCrewResourceId(value.parentTaskId) && value.crewId === actor &&
    Object.prototype.hasOwnProperty.call(discoveryStates, value.state) && crew.isRepairItemVersion(value.version);
}

function validateDiscovery(value: Discovery, etag: unknown, actor: string, scope: DiscoveryScope, id?: string) {
  if (!validSummary(value, actor) || etag !== `"${value.version}"` || value.projectId !== scope.projectId ||
      value.parentTaskId !== scope.taskId || value.parentAssignmentId !== scope.assignmentId || (id && value.id !== id) ||
      !Array.isArray(value.history) || !Array.isArray(value.reasonCodes)) throw Error('discovery_readback_invalid');
  if (value.history.some(entry => !entry || typeof entry.kind !== 'string' || !entry.payload || typeof entry.payload !== 'object'))
    throw Error('discovery_readback_invalid');
  discoverySubmissionPhotos(value);
  return value;
}

export async function readDiscovery(identity: QueueIdentity, scope: DiscoveryScope, id: string) {
  crewReadGuard(identity);
  const result = await apiClient.get<Discovery>(discoveryPath(scope, id));
  crewReadGuard(identity);
  return validateDiscovery(result.data, result.headers.etag, identity.actor, scope, id);
}

export async function listDiscoveries(identity: QueueIdentity, scope: DiscoveryScope, afterId?: string) {
  crewReadGuard(identity);
  if (afterId && !crew.isCrewResourceId(afterId)) throw Error('discovery_readback_invalid');
  const { data } = await apiClient.get<{ items: DiscoverySummary[]; nextAfterId: string | null }>(`${projectPath(scope)}/field-observations`, {
    params: { limit: 50, ...(afterId ? {afterId} : {}) },
  });
  crewReadGuard(identity);
  if (!Array.isArray(data?.items) || data.items.some(item => !validSummary(item, identity.actor)) ||
      (data.nextAfterId !== null && (!crew.isCrewResourceId(data.nextAfterId) || data.nextAfterId === afterId))) throw Error('discovery_readback_invalid');
  return { ...data, items: data.items.filter(item => item.parentTaskId === scope.taskId) };
}

export async function listDiscoveryGrants(identity: QueueIdentity, scope: DiscoveryScope) {
  crewReadGuard(identity);
  const { data } = await apiClient.get<DiscoveryGrant[]>(`${parentPath(scope)}/observation-grants`);
  crewReadGuard(identity);
  if (!Array.isArray(data) || data.some(grant => !crew.isCrewResourceId(grant?.id) || grant.parentAssignmentId !== scope.assignmentId ||
      grant.crewId !== identity.actor || !crew.isRepairItemVersion(grant.version) || !crew.isCrewResourceId(grant.segmentId) ||
      !crew.isCrewResourceId(grant.scope?.physicalRoadId) || !crew.isCrewResourceId(grant.scope?.routeVersionId) ||
      !grant.checklistVersion || !Array.isArray(grant.measurements) || !Array.isArray(grant.stopConditions))) throw Error('discovery_readback_invalid');
  return data;
}

async function assertParent(identity: QueueIdentity, scope: DiscoveryScope, editable: boolean) {
  crewReadGuard(identity);
  const { data, etag } = await crew.getFieldInspectionTaskDetailReal(scope.projectId, scope.taskId);
  crewReadGuard(identity);
  crew.validateCrewTaskDetail(data, etag, scope.projectId, scope.taskId, identity.actor);
  if (data.assignmentId !== scope.assignmentId) throw Error('discovery_assignment_changed');
  if (editable && !discoveryParentOpen(data.status)) throw Error('invalid_state_transition');
  return data;
}

export async function discoveryChild(identity: QueueIdentity, scope: DiscoveryScope, id: string) {
  const current = await readDiscovery(identity, scope, id);
  const repair = current.repair;
  if (current.state !== 'FAST_TRACK_READY' || !repair || ![repair.taskId, repair.assignmentId, repair.itemId, repair.packageId].every(crew.isCrewResourceId))
    throw Error('discovery_binding_changed');
  const child = await assertParent(identity, { ...scope, taskId: repair.taskId, assignmentId: repair.assignmentId }, false);
  const binding = child.repairContext;
  if (child.fieldDiscoveryId !== current.id || binding?.itemId !== repair.itemId || binding.packageId !== repair.packageId ||
      !crew.isCrewResourceId(binding.bindingId)) throw Error('discovery_binding_changed');
  return { id: child.id, projectId: child.projectId };
}

export async function readDelegatedDiscovery(identity: QueueIdentity, task: crew.FieldTaskViewFact) {
  const { projectId, fieldDiscoveryId } = task;
  if (!crew.isCrewResourceId(projectId) || !crew.isCrewResourceId(fieldDiscoveryId)) throw Error('discovery_binding_changed');
  crewReadGuard(identity);
  const result = await apiClient.get<Discovery>(`/projects/${projectId}/field-observations/${fieldDiscoveryId}`);
  crewReadGuard(identity);
  const source = result.data;
  const scope = { projectId, taskId: source?.parentTaskId, assignmentId: source?.parentAssignmentId };
  projectPath(scope);
  validateDiscovery(source, result.headers.etag, identity.actor, scope, fieldDiscoveryId);
  const repair = source.repair;
  const binding = task.repairContext;
  if (source.state !== 'FAST_TRACK_READY' || !repair || !binding || binding.mode !== 'FAST_TRACK' ||
      !crew.isCrewResourceId(binding.bindingId) || source.defectId !== task.defectId ||
      repair.taskId !== task.id || repair.assignmentId !== task.assignmentId ||
      repair.itemId !== binding.itemId || repair.packageId !== binding.packageId) throw Error('discovery_binding_changed');
  return source;
}

export async function readDiscoveryAssessmentSource(identity: RepairIdentity, task: crew.FieldTaskViewFact,
  declared: readonly crew.FieldEvidenceDeclaration[] = []) {
  const owner = currentQueueIdentity();
  if (!owner || owner.actor !== identity.actor || owner.scope !== identity.scope || owner.environment !== identity.environment ||
      task.projectId !== identity.projectId || task.id !== identity.taskId) throw Error('repair_session_changed');
  const observation = await readDelegatedDiscovery(owner, task);
  const submission = previousSubmission(observation);
  const photos = discoverySubmissionPhotos(observation);
  if (!submission || !photos.length || !Array.isArray(submission.measurements) ||
      !submission.locationProof || !submission.stopConditions) throw Error('discovery_readback_invalid');
  const evidence: crew.FieldEvidenceDeclaration[] = [];
  for (const photo of photos) {
    const file = await crew.getCrewFileMetadata(photo.fileId);
    crewReadGuard(owner);
    if (file.id !== photo.fileId || file.status !== 'VERIFIED' || file.checksumSha256 !== photo.checksumSha256 ||
        !['image/jpeg', 'image/png'].includes(file.mediaType)) throw Error('repair_verified_evidence_required');
    evidence.push({ captureOriginId: declared.find(item => item.fileId === file.id)?.captureOriginId ?? uuidv4(),
      fileId: file.id, purpose: 'BEFORE', checksumSha256: file.checksumSha256, mediaType: file.mediaType,
      capturedAt: photo.capturedAt });
  }
  return { measurements: submission.measurements, evidence, locationProof: submission.locationProof,
    stopConditions: submission.stopConditions };
}

const formKind = 'CREW_DISCOVERY_FORM';
const photoKind = 'CREW_DISCOVERY_PHOTOS';
const commandKind = 'CREW_DISCOVERY_COMMAND';
type SubmitBody = ReturnType<typeof buildDiscoveryBody> & { originId: string; evidence: DiscoveryPhoto[] };
type Command = { key: string; type: 'create'; body: { clientObservationId: string } } |
  { key: string; type: 'submit'; id: string; version: string; body: SubmitBody };
interface LocalForm { clientId: string; serverId?: string; revision?: string; form: DiscoveryForm }
interface DiscoveryPhoto { fileId: string; checksumSha256: string; capturedAt: string | null; longitude: number | null; latitude: number | null }

function previousSubmission(remote: Discovery) {
  return remote.history.filter(entry => entry.kind === 'SUBMISSION').at(-1)?.payload;
}

export function discoverySubmissionPhotos(remote: Discovery) {
  const evidence = previousSubmission(remote)?.evidence;
  if (!Array.isArray(evidence)) return [];
  const photos = evidence as DiscoveryPhoto[];
  if (discoveryEvidenceMessage(photos, Infinity))
    throw Error('discovery_readback_invalid');
  return photos;
}

function supplementForm(remote: Discovery, prior: DiscoveryForm, grants: DiscoveryGrant[]): DiscoveryForm {
  const payload = previousSubmission(remote);
  if (!payload || typeof payload.description !== 'string' || typeof payload.defectTypeCode !== 'string' ||
      typeof payload.observedAt !== 'string' || typeof payload.severity !== 'number') throw Error('discovery_readback_invalid');
  const form = { ...prior, description: payload.description, defectTypeCode: payload.defectTypeCode,
    observedAt: payload.observedAt, severity: payload.severity };
  const grant = grants.find(item => item.id === payload.grantId && item.checklistVersion === payload.checklistVersion &&
    item.defectTypeCode === payload.defectTypeCode && activeDiscoveryGrant(item));
  if (!grant || grant.scope.slabId) return form;

  const scope = payload.scope as Partial<RepairScope> | undefined;
  const proof = payload.locationProof as { observedChainageMeters?: number } | undefined;
  const measurements = Array.isArray(payload.measurements) ? payload.measurements : [];
  const stops = payload.stopConditions as Record<string, unknown> | undefined;
  const asInput = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
  const measurementInputs: DiscoveryForm['measurements'] = {};
  for (const rule of grant.measurements) {
    const item = measurements.find(value => value?.type === rule.code && value.unit === rule.unit);
    if (!item || (item.state !== 'KNOWN' && item.state !== 'UNKNOWN') ||
        typeof item.dimension !== 'string' || typeof item.instrument !== 'string' || typeof item.method !== 'string') continue;
    measurementInputs[rule.code] = { state: item.state, value: asInput(item.value), dimension: item.dimension,
      instrument: item.instrument, method: item.method, unknownReason: typeof item.unknownReason === 'string' ? item.unknownReason : '' };
  }
  return { ...form, grantId: grant.id, grantVersion: grant.version,
    scope: { fromMeters: asInput(scope?.fromMeters), toMeters: asInput(scope?.toMeters),
      offsetFromMeters: asInput(scope?.offsetFromMeters), offsetToMeters: asInput(scope?.offsetToMeters) },
    chainage: asInput(proof?.observedChainageMeters), segmentConfirmed: false, measurements: measurementInputs,
    stopConditions: Object.fromEntries(grant.stopConditions.map(code => [code, typeof stops?.[code] === 'boolean' ? stops[code] : null])),
  };
}

export async function openDiscovery(identity: QueueIdentity, scope: DiscoveryScope, selectedId?: string) {
  projectPath(scope);
  crewReadGuard(identity);
  if (selectedId && !crew.isCrewResourceId(selectedId)) throw Error('discovery_readback_invalid');
  const db = openDatabase();
  await initDatabase(db);
  crewReadGuard(identity);
  const key = JSON.stringify([identity.partition, identity.scope, scope.projectId, scope.taskId, scope.assignmentId]);
  const storageKey = (kind: string, suffix?: string, slot = selectedId ?? 'new') =>
    JSON.stringify([key, kind === photoKind ? 'media' : slot, kind, suffix ?? '']);
  const active = selectedId ? await db.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM local_draft WHERE id=? AND kind=?', storageKey(formKind, undefined, 'new'), formKind) : null;
  crewReadGuard(identity);
  const slot = active && (JSON.parse(active.payload) as LocalForm).serverId === selectedId ? 'new' : selectedId ?? 'new';
  const recordKey = (kind: string, suffix?: string) => storageKey(kind, suffix, slot);
  async function read<T>(kind: string, suffix?: string): Promise<T | null> {
    crewReadGuard(identity);
    const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM local_draft WHERE id=? AND kind=?', recordKey(kind, suffix), kind);
    crewReadGuard(identity);
    return row ? JSON.parse(row.payload) as T : null;
  }
  async function write(kind: string, value: object, suffix?: string) {
    crewReadGuard(identity);
    await saveDraft(db, recordKey(kind, suffix), kind, { ...value });
    crewReadGuard(identity);
  }
  const pending = () => read<Command>(commandKind);
  async function assertLocalEditable() {
    if (await pending()) throw Error('discovery_command_pending');
    crewReadGuard(identity);
  }
  async function load() {
    const existing = await read<LocalForm>(formKind);
    return existing ?? { clientId: uuidv4(), serverId: selectedId, form: newDiscoveryForm() };
  }
  async function saveUnlocked(local: LocalForm) {
    await assertLocalEditable();
    const stored = await read<LocalForm>(formKind);
    if (stored && (stored.clientId !== local.clientId || stored.serverId !== local.serverId || stored.revision !== local.revision))
      throw Error('concurrency_conflict');
    await write(formKind, local);
  }
  const save = (local: LocalForm) => exclusiveDiscovery(key, () => saveUnlocked(local));

  function refresh(local: LocalForm, remote: Discovery, grants: DiscoveryGrant[]) {
    return exclusiveDiscovery(key, async () => {
      await assertLocalEditable();
      const stored = await read<LocalForm>(formKind);
      if (local.serverId !== remote.id || stored && (stored.clientId !== local.clientId || stored.revision !== local.revision))
        throw Error('concurrency_conflict');
      const next = { ...local, revision: remote.version,
        form: remote.state === 'SUPPLEMENT_REQUIRED' && !stored ? supplementForm(remote, local.form, grants) : (stored?.form ?? local.form) };
      await write(formKind, next);
      return next;
    });
  }
  function startAnother(local: LocalForm, remote: Discovery) {
    return exclusiveDiscovery(key, async () => {
      await assertLocalEditable();
      const stored = await read<LocalForm>(formKind);
      if (selectedId || !stored || stored.clientId !== local.clientId || stored.serverId !== remote.id || discoveryEditable(remote.state))
        throw Error('concurrency_conflict');
      const next: LocalForm = { clientId: uuidv4(), form: newDiscoveryForm() };
      await saveDraft(db, storageKey(formKind, undefined, remote.id), formKind, { ...stored });
      await write(formKind, next);
      return next;
    });
  }
  async function photos(local: LocalForm, remote?: Discovery): Promise<FieldRuntime> {
    const context = { actor: identity.actor, scope: identity.scope, environment: identity.environment, projectId: scope.projectId, taskId: scope.taskId };
    const base = await openFieldRuntime(context, identity);
    return { ...base,
      observationBefore: { observationId: remote?.id, assertLocalEditable,
        assertUploadEditable: async () => {
          await assertLocalEditable();
          await assertParent(identity, scope, true);
          if (!remote) throw Error('discovery_readback_invalid');
          const current = await readDiscovery(identity, scope, remote.id);
          if (!discoveryEditable(current.state) || current.version !== remote.version) throw Error('concurrency_conflict');
        } },
      async read() {
        const stored = await read<FieldDraft>(photoKind, local.clientId);
        if (!stored) return newFieldDraft(context);
        const decoded = decodeFieldDraft(JSON.stringify(stored));
        if (Object.entries(context).some(([field, value]) => decoded[field as keyof typeof context] !== value)) throw Error('discovery_assignment_changed');
        return decoded;
      },
      write: draft => write(photoKind, draft, local.clientId),
    };
  }
  async function acknowledge(command: Command, local: LocalForm, head: Discovery) {
    const next = { ...local, serverId: head.id, revision: head.version };
    await write(formKind, next);
    await settle(command);
    return { local: next, remote: head };
  }
  async function dispatch(command: Command, local: LocalForm) {
    const request = command.type === 'create' ? `${parentPath(scope)}/observations` : `${discoveryPath(scope, command.id)}/submissions`;
    await assertParent(identity, scope, false);
    crewReadGuard(identity);
    let response;
    try {
      response = await apiClient.post<Discovery>(request, JSON.stringify(command.body), { headers: {
        'Content-Type': 'application/json', 'Idempotency-Key': command.key,
        ...(command.type === 'submit' ? { 'If-Match': `"${command.version}"` } : {}),
      } });
    } catch (error) {
      const code = discoveryErrorCode(error);
      // Only explicit command-level rejection releases the immutable intent. An
      // authority check may have hidden a previously committed server receipt.
      if (['concurrency_conflict', 'validation_error', 'field_observed_at_invalid', 'evidence_scope_mismatch', 'defect_type_invalid', 'invalid_state_transition', 'origin_content_conflict', 'idempotency_key_reused'].includes(code))
        await settle(command);
      throw error;
    }
    crewReadGuard(identity);
    if (response.status !== 201) throw Error('discovery_readback_invalid');
    const receipt = validateDiscovery(response.data, response.headers.etag, identity.actor, scope, command.type === 'submit' ? command.id : undefined);
    const head = await readDiscovery(identity, scope, receipt.id);
    if (command.type === 'submit') {
      const origin = command.body.originId;
      if (![receipt, head].every(value => value.history.some(entry => entry.kind === 'SUBMISSION' && entry.payload?.originId === origin)))
        throw Error('discovery_readback_invalid');
    }
    return acknowledge(command, local, head);
  }
  async function settle(command: Command) {
    crewReadGuard(identity);
    await db.runAsync('DELETE FROM local_draft WHERE id=? AND kind=? AND payload=?', recordKey(commandKind), commandKind, JSON.stringify(command));
    crewReadGuard(identity);
  }
  async function persistCommand(command: Command) {
    crewReadGuard(identity);
    const now = new Date().toISOString();
    const result = await db.runAsync('INSERT OR IGNORE INTO local_draft(id,kind,payload,created_at,updated_at) VALUES(?,?,?,?,?)',
      recordKey(commandKind), commandKind, JSON.stringify(command), now, now);
    crewReadGuard(identity);
    if (result.changes !== 1) throw Error('discovery_command_pending');
  }
  async function submit(local: LocalForm, grant: DiscoveryGrant | undefined) {
    return exclusiveDiscovery(key, async () => {
      await assertLocalEditable();
      await assertParent(identity, scope, true);
      const body = buildDiscoveryBody(local.form, grant);
      const history = await crew.getFieldTaskHistoryReal(scope.projectId, scope.taskId);
      crewReadGuard(identity);
      const assignment = history.assignments.find(item => item.id === scope.assignmentId && item.assignedToUserId === identity.actor);
      if (!assignment) throw Error('discovery_assignment_changed');
      if (Date.parse(body.observedAt) < Date.parse(assignment.assignedAt)) throw Error('field_observed_at_invalid');
      const localPhotos = (await (await photos(local)).read())!;
      if (localPhotos.captures.length > 20 || new Set(localPhotos.captures.map(photo => photo.id)).size !== localPhotos.captures.length)
        throw new DiscoveryValidationError('field_observation_evidence_invalid', 'Mỗi ghi nhận tối đa 20 ảnh và không được trùng mã ảnh. Nháp vẫn được giữ.');
      for (const capture of localPhotos.captures) {
        const message = discoveryCaptureMessage({ capturedAt: capture.capturedAt, longitude: capture.coordinates?.longitude ?? null,
          latitude: capture.coordinates?.latitude ?? null }, Date.now());
        if (message) throw new DiscoveryValidationError('field_observation_evidence_invalid', message);
      }
      if (grant) {
        const latest = (await listDiscoveryGrants(identity, scope)).find(item => item.id === grant.id);
        if (!latest || !activeDiscoveryGrant(latest) || latest.version !== grant.version) throw Error('field_observation_grant_not_active');
      }
      await saveUnlocked(local);
      let head: Discovery;
      if (local.serverId) {
        head = await readDiscovery(identity, scope, local.serverId);
        if (head.version !== local.revision || !discoveryEditable(head.state)) throw Error('concurrency_conflict');
      } else {
        const create: Command = { type: 'create', key: uuidv4(), body: { clientObservationId: local.clientId } };
        await persistCommand(create);
        const created = await dispatch(create, local);
        local = created.local;
        head = created.remote;
        if (!discoveryEditable(head.state)) throw Error('concurrency_conflict');
      }
      const runtime = await photos(local, head);
      let draft = (await runtime.read())!;
      for (let index = 0; index < draft.captures.length; index++) {
        if (!draft.captures[index].verified) draft = await uploadFieldCapture(draft, index, runtime);
      }
      const previous = head.state === 'SUPPLEMENT_REQUIRED' ? discoverySubmissionPhotos(head) : [];
      const localFileIds = draft.captures.map(capture => capture.upload?.fileId);
      if (new Set(localFileIds).size !== localFileIds.length) throw Error('field_observation_evidence_invalid');
      const evidenceById = new Map(previous.map(photo => [photo.fileId, photo]));
      for (const capture of draft.captures) {
        if (!capture.verified || capture.upload?.status !== 'VERIFIED') throw Error('field_observation_evidence_invalid');
        if (!capture.checksum || !/^[a-f0-9]{64}$/.test(capture.checksum)) throw Error('field_observation_evidence_invalid');
        evidenceById.set(capture.upload.fileId, { fileId: capture.upload.fileId, checksumSha256: capture.checksum,
          capturedAt: capture.capturedAt, longitude: capture.coordinates?.longitude ?? null, latitude: capture.coordinates?.latitude ?? null });
      }
      const evidence = [...evidenceById.values()];
      const evidenceMessage = discoveryEvidenceMessage(evidence);
      if (evidenceMessage) throw new DiscoveryValidationError('field_observation_evidence_invalid', evidenceMessage);
      for (const photo of evidence) {
        const file = await crew.getCrewFileMetadata(photo.fileId);
        crewReadGuard(identity);
        if (file.id !== photo.fileId || file.status !== 'VERIFIED' || file.checksumSha256 !== photo.checksumSha256)
          throw Error('field_observation_evidence_invalid');
      }
      await assertParent(identity, scope, true);
      if (grant) {
        const latest = (await listDiscoveryGrants(identity, scope)).find(item => item.id === grant.id);
        if (!latest || !activeDiscoveryGrant(latest) || latest.version !== grant.version) throw Error('field_observation_grant_not_active');
      }
      const command: Command = { type: 'submit', key: uuidv4(), id: head.id, version: head.version,
        body: { ...body, evidence, originId: uuidv4() } };
      await persistCommand(command);
      return dispatch(command, local);
    });
  }
  return { load, save, photos, submit, pending, refresh, startAnother,
    retry: () => exclusiveDiscovery(key, async () => {
      const command = await pending();
      if (!command) throw Error('discovery_readback_invalid');
      const local = await load();
      if (command.type === 'submit') {
        const head = await readDiscovery(identity, scope, command.id);
        if (head.history.some(entry => entry.kind === 'SUBMISSION' && entry.payload?.originId === command.body.originId))
          return acknowledge(command, local, head);
      } else if (local.serverId && local.revision) {
        return acknowledge(command, local, await readDiscovery(identity, scope, local.serverId));
      }
      return dispatch(command, local);
    }) };
}

const discoveryLocks = new Set<string>();
async function exclusiveDiscovery<T>(key: string, action: () => Promise<T>) {
  if (discoveryLocks.has(key)) throw Error('discovery_command_pending');
  discoveryLocks.add(key);
  try { return await action(); } finally { discoveryLocks.delete(key); }
}

function decimal(value: string) {
  const text = value.trim().replace(',', '.');
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : NaN;
}

export type DiscoveryMeasurementFieldErrors = {
  value?: string; unknownReason?: string; dimension?: string; instrument?: string; method?: string;
};
export type DiscoveryFieldErrors = {
  description?: string;
  defectTypeCode?: string;
  severity?: string;
  observedAt?: string;
  grant?: string;
  measurementList?: string;
  scope: Partial<Record<'fromMeters' | 'toMeters' | 'offsetFromMeters' | 'offsetToMeters', string>>;
  chainage?: string;
  segmentConfirmed?: string;
  measurements: Record<string, DiscoveryMeasurementFieldErrors>;
};

export function hasDiscoveryFieldErrors(errors: DiscoveryFieldErrors): boolean {
  return !!(errors.description || errors.defectTypeCode || errors.severity || errors.observedAt || errors.grant || errors.measurementList || errors.chainage || errors.segmentConfirmed ||
    Object.values(errors.scope).some(Boolean) ||
    Object.values(errors.measurements).some(item => Object.values(item).some(Boolean)));
}

/** One preflight for UI and NEW submission construction, including restored drafts. Never used to rewrite a pending command. */
export function validateDiscoveryForm(form: DiscoveryForm, grant?: DiscoveryGrant, now = Date.now()): DiscoveryFieldErrors {
  const errors: DiscoveryFieldErrors = { scope: {}, measurements: {} };
  const description = form.description.trim();
  if (!description) errors.description = 'Nhập mô tả hư hỏng quan sát được.';
  else if (description.length > 2000) errors.description = `Mô tả tối đa 2000 ký tự (đang ${description.length}).`;

  if (!DEFECT_TYPE_OPTIONS.some(item => item.code === form.defectTypeCode)) errors.defectTypeCode = form.defectTypeCode
    ? 'Loại hư hỏng này không còn khả dụng. Vui lòng kiểm tra và chọn lại.' : 'Chọn loại hư hỏng hợp lệ.';
  if (![1, 2, 3, 4].includes(form.severity)) errors.severity = 'Chọn mức độ nghiêm trọng từ 1 đến 4.';
  const observedMs = discoveryTimestamp(form.observedAt);
  if (!Number.isFinite(observedMs)) errors.observedAt = 'Chọn thời điểm quan sát hợp lệ.';
  else if (observedMs > now) errors.observedAt = 'Thời điểm quan sát không được lớn hơn thời điểm hiện tại.';

  if (!form.grantId) {
    if (Object.keys(form.measurements).length) errors.measurementList = 'Nháp còn số đo thuộc quyền sửa nhanh trước. Chọn lại cách xử lý để kiểm tra số đo.';
    return errors;
  }
  if (!grant || grant.id !== form.grantId || grant.version !== form.grantVersion || grant.defectTypeCode !== form.defectTypeCode || !activeDiscoveryGrant(grant, now)) {
    errors.grant = discoveryReason('field_observation_grant_not_active');
    return errors;
  }
  if (grant.scope.slabId) {
    errors.grant = discoveryReason('discovery_scope_invalid');
    return errors;
  }

  const fromMeters = decimal(form.scope.fromMeters);
  const toMeters = decimal(form.scope.toMeters);
  const offsetFromMeters = decimal(form.scope.offsetFromMeters);
  const offsetToMeters = decimal(form.scope.offsetToMeters);
  const chainage = decimal(form.chainage);
  const numMsg = 'Nhập số hợp lệ (có thể dùng dấu phẩy hoặc dấu chấm).';

  if (!Number.isFinite(fromMeters)) errors.scope.fromMeters = numMsg;
  else if (fromMeters < grant.scope.fromMeters || fromMeters > grant.scope.toMeters)
    errors.scope.fromMeters = `Lý trình đầu phải trong quyền được cấp (${grant.scope.fromMeters}–${grant.scope.toMeters} m).`;

  if (!Number.isFinite(toMeters)) errors.scope.toMeters = numMsg;
  else if (toMeters < grant.scope.fromMeters || toMeters > grant.scope.toMeters)
    errors.scope.toMeters = `Lý trình cuối phải trong quyền được cấp (${grant.scope.fromMeters}–${grant.scope.toMeters} m).`;

  if (Number.isFinite(fromMeters) && Number.isFinite(toMeters) && fromMeters >= toMeters) {
    errors.scope.fromMeters ??= 'Lý trình đầu phải nhỏ hơn lý trình cuối.';
    errors.scope.toMeters ??= 'Lý trình cuối phải lớn hơn lý trình đầu.';
  }

  if (!Number.isFinite(offsetFromMeters)) errors.scope.offsetFromMeters = numMsg;
  else if (offsetFromMeters < grant.scope.offsetFromMeters || offsetFromMeters > grant.scope.offsetToMeters)
    errors.scope.offsetFromMeters = `Độ lệch đầu phải trong quyền được cấp (${grant.scope.offsetFromMeters}–${grant.scope.offsetToMeters} m).`;

  if (!Number.isFinite(offsetToMeters)) errors.scope.offsetToMeters = numMsg;
  else if (offsetToMeters < grant.scope.offsetFromMeters || offsetToMeters > grant.scope.offsetToMeters)
    errors.scope.offsetToMeters = `Độ lệch cuối phải trong quyền được cấp (${grant.scope.offsetFromMeters}–${grant.scope.offsetToMeters} m).`;

  if (Number.isFinite(offsetFromMeters) && Number.isFinite(offsetToMeters) && offsetFromMeters >= offsetToMeters) {
    errors.scope.offsetFromMeters ??= 'Độ lệch đầu phải nhỏ hơn độ lệch cuối.';
    errors.scope.offsetToMeters ??= 'Độ lệch cuối phải lớn hơn độ lệch đầu.';
  }

  if (!Number.isFinite(chainage) || chainage < 0) errors.chainage = 'Nhập lý trình quan sát hợp lệ từ 0 trở lên.';
  else if (Number.isFinite(fromMeters) && Number.isFinite(toMeters) && fromMeters < toMeters && (chainage < fromMeters || chainage > toMeters))
    errors.chainage = `Lý trình quan sát phải nằm trong khoảng ${fromMeters}–${toMeters} m đã nhập.`;
  else if (chainage < grant.scope.fromMeters || chainage > grant.scope.toMeters)
    errors.chainage = `Lý trình quan sát phải trong quyền được cấp (${grant.scope.fromMeters}–${grant.scope.toMeters} m).`;

  if (!form.segmentConfirmed) errors.segmentConfirmed = 'Xác nhận đã đối chiếu mốc đoạn tuyến tại hiện trường.';

  if (grant.measurements.length > 100 || Object.keys(form.measurements).length > 100 ||
      new Set(grant.measurements.map(rule => rule.code)).size !== grant.measurements.length ||
      Object.keys(form.measurements).some(code => !grant.measurements.some(rule => rule.code === code)))
    errors.measurementList = 'Danh sách số đo không hợp lệ: tối đa 100 số đo, không trùng loại và phải đúng bảng kiểm được cấp.';
  if (grant.stopConditions.length > 100 || grant.stopConditions.some(code => !code.trim() || code.trim().length > 200) ||
      Object.values(form.stopConditions).some(value => value !== null && typeof value !== 'boolean') ||
      !grant.checklistVersion.trim() || grant.checklistVersion.trim().length > 200)
    errors.grant = 'Bảng kiểm được cấp chưa hợp lệ. Tải lại quyền hoặc liên hệ người phụ trách.';
  for (const rule of grant.measurements) {
    const dimension = discoveryMeasurementDimension(rule.code);
    const unitValid = dimension === 'AREA' ? rule.unit === 'm²' : dimension === 'LENGTH' && ['mm', 'cm', 'm'].includes(rule.unit);
    if (!dimension || !unitValid) errors.measurementList = 'Loại số đo hoặc đơn vị trong quyền được cấp chưa hợp lệ. Tải lại quyền hoặc liên hệ người phụ trách; ứng dụng không tự đổi đơn vị.';
    const item = form.measurements[rule.code];
    if (!item) continue;
    const itemErrors: DiscoveryMeasurementFieldErrors = {};
    if (item.state === 'KNOWN') {
      const parsed = parseMeasurementText(item.value);
      if (parsed.kind !== 'ok') itemErrors.value = parsed.kind === 'error' ? parsed.message : 'Nhập số đo từ 0 trở lên.';
      if (item.unknownReason.trim()) itemErrors.unknownReason = 'Có số đo thì không gửi kèm lý do chưa đo. Chọn lại trạng thái số đo.';
    } else if (item.state === 'UNKNOWN') {
      if (item.value.trim()) itemErrors.value = 'Chưa đo thì giá trị phải để trống. Chọn lại trạng thái số đo.';
      if (!item.unknownReason.trim()) itemErrors.unknownReason = 'Nhập lý do chưa đo.';
    } else {
      itemErrors.value = 'Chọn trạng thái có số đo hoặc chưa đo.';
    }
    if (!dimension || item.dimension !== dimension) itemErrors.dimension = 'Chiều đo chưa khớp loại số đo. Chọn lại trạng thái số đo để xác định chiều đo.';
    if (!item.instrument.trim()) itemErrors.instrument = 'Nhập dụng cụ đo.';
    if (!item.method.trim()) itemErrors.method = 'Nhập phương pháp đo.';
    for (const field of ['instrument', 'method', 'unknownReason'] as const) {
      const length = item[field].trim().length;
      const label = { instrument: 'Dụng cụ đo', method: 'Phương pháp đo', unknownReason: 'Lý do chưa đo' }[field];
      if (length > discoveryTextLimits[field]) itemErrors[field] = `${label} tối đa ${discoveryTextLimits[field]} ký tự (đang ${length}).`;
    }
    if (Object.values(itemErrors).some(Boolean)) errors.measurements[rule.code] = itemErrors;
  }
  return errors;
}

export function buildDiscoveryBody(form: DiscoveryForm, grant?: DiscoveryGrant) {
  const errors = validateDiscoveryForm(form, grant);
  if (errors.description || errors.defectTypeCode || errors.severity || errors.observedAt) throw Error('discovery_form_invalid');
  if (errors.grant) throw Error('field_observation_grant_not_active');
  if (errors.measurementList || Object.keys(errors.measurements).length) throw Error('discovery_measurement_invalid');
  if (hasDiscoveryFieldErrors(errors)) throw Error('discovery_scope_invalid');
  const description = form.description.trim();
  const base = { description, defectTypeCode: form.defectTypeCode, severity: form.severity,
    observedAt: new Date(form.observedAt).toISOString() };
  if (!form.grantId) return base;
  // Validator has checked the selected grant and all editable values above.
  if (!grant) throw Error('field_observation_grant_not_active');
  const { fromMeters, toMeters, offsetFromMeters, offsetToMeters } = form.scope;
  const scope = { ...grant.scope, fromMeters: decimal(fromMeters), toMeters: decimal(toMeters),
    offsetFromMeters: decimal(offsetFromMeters), offsetToMeters: decimal(offsetToMeters) };
  const chainage = decimal(form.chainage);
  const measurements = grant.measurements.flatMap(rule => {
    const item = form.measurements[rule.code];
    if (!item) return [];
    const parsed = parseMeasurementText(item.value);
    const value = item.state === 'KNOWN' && parsed.kind === 'ok' ? parsed.value : null;
    return [{ sampleId: uuidv4(), type: rule.code, dimension: item.dimension.trim(), unit: rule.unit,
      instrument: item.instrument.trim(), method: item.method.trim(), state: item.state, value,
      locationReason: 'Đối chiếu mốc đoạn tuyến', unknownReason: value === null ? item.unknownReason.trim() : null }];
  });
  if (new Set(measurements.map(item => item.sampleId)).size !== measurements.length) throw Error('discovery_measurement_invalid');
  return { ...base, grantId: grant.id, checklistVersion: grant.checklistVersion, scope, measurements,
    locationProof: { kind: 'POSITION_CHECKLIST', checklist: 'SEGMENT_MARKINGS_CONFIRMED', observedSegmentId: grant.segmentId,
      observedRouteVersionId: grant.scope.routeVersionId, observedChainageMeters: chainage, longitude: null, latitude: null, observedSlabId: null },
    stopConditions: Object.fromEntries(grant.stopConditions.map(code => [code, form.stopConditions[code] ?? null])),
  };
}

const notices: Record<string, string> = {
  discovery_form_invalid: 'Điền mô tả, loại hư hỏng, mức độ và thời gian quan sát hợp lệ.',
  discovery_scope_invalid: 'Xác nhận mốc đoạn tuyến và nhập lý trình, phạm vi thực tế trong quyền được cấp.',
  discovery_measurement_invalid: 'Kiểm tra số đo hoặc lý do chưa đo, cùng kích thước, dụng cụ và phương pháp.',
  discovery_assignment_changed: 'Phân công đã thay đổi. Mở chi tiết nhiệm vụ để kiểm tra lại.',
  discovery_binding_changed: 'Liên kết nhiệm vụ sửa nhanh đã thay đổi. Tải lại ghi nhận để kiểm tra.',
  discovery_command_pending: 'Kết quả lần gửi trước chưa rõ. Kiểm tra lại lần gửi để tiếp tục.',
  discovery_readback_invalid: 'Chưa đối chiếu được kết quả ghi nhận từ máy chủ.',
  field_observation_evidence_invalid: 'Có ảnh chưa hợp lệ. Kiểm tra lại trước khi gửi.',
  field_observed_at_invalid: 'Thời điểm quan sát phải từ lúc được giao nhiệm vụ đến lúc máy chủ nhận. Kiểm tra thời gian và gửi lại; nháp vẫn được giữ.',
  defect_type_invalid: 'Loại hư hỏng này không còn khả dụng. Vui lòng kiểm tra và chọn lại.',
  validation_error: 'Máy chủ từ chối dữ liệu ghi nhận. Kiểm tra số đo, thời gian, mô tả và ảnh; nháp vẫn được giữ để sửa rồi gửi lại.',
  field_observation_grant_not_active: 'Quyền sửa nhanh đã thay đổi, hết hạn hoặc bị thu hồi. Tải lại quyền hoặc chuyển quản lý xem xét.',
  field_observation_parent_assignment_changed: 'Phân công nhiệm vụ nguồn đã thay đổi. Liên hệ người phụ trách.',
  field_observation_location_changed: 'Vị trí thi công đã thay đổi. Kiểm tra lại với người phụ trách.',
  field_observation_online_start_required: 'Kết nối mạng để bắt đầu nhiệm vụ sửa nhanh này.',
  FIELD_CURRENT_AUTHORITY_REQUIRED: 'Phân công hiện tại chưa đủ điều kiện sửa nhanh.',
  FIELD_COVERAGE_UNVERIFIED: 'Máy chủ chưa xác nhận phạm vi được phép thi công.',
  FIELD_LOCATION_UNVERIFIED: 'Vị trí quan sát chưa được xác minh theo mốc đoạn tuyến.',
  FIELD_BEFORE_EVIDENCE_REQUIRED: 'Thiếu ảnh trước sửa đã được xác minh.',
  FIELD_SCOPE_CONFLICT: 'Phạm vi ghi nhận trùng với phạm vi thi công khác.',
  FIELD_GRANT_REQUIRED: 'Chưa có quyền sửa nhanh phù hợp.',
  FIELD_GRANT_NOT_ACTIVE: 'Quyền sửa nhanh đã hết hạn hoặc bị thu hồi.',
  FIELD_GRANT_SCOPE_MISMATCH: 'Phạm vi ghi nhận không khớp quyền được cấp.',
  FIELD_CHECKLIST_VERSION_MISMATCH: 'Bảng kiểm đã thay đổi. Tải lại trước khi bổ sung.',
  concurrency_conflict: 'Hồ sơ đã thay đổi trên máy chủ. Tải lại trước khi gửi.',
  origin_content_conflict: 'Lần gửi này trùng mã với nội dung khác. Kiểm tra lại hồ sơ trên máy chủ.',
  idempotency_key_reused: 'Máy chủ phát hiện lần gửi trùng nội dung khác. Tải lại hồ sơ để kiểm tra.',
  evidence_scope_mismatch: 'Ảnh đã chọn không thuộc ghi nhận này hoặc không còn khớp dữ liệu xác minh.',
  invalid_state_transition: 'Trạng thái nhiệm vụ hoặc hồ sơ hiện tại chưa cho phép gửi.',
  access_forbidden: 'Tài khoản hiện tại không còn quyền thao tác với ghi nhận này.',
  field_verification_pending: 'Ảnh đang chờ máy chủ xác minh. Thử gửi lại sau để tiếp tục.',
  field_upload_failed: 'Máy chủ không xác minh được ảnh. Chọn ảnh khác hoặc liên hệ người phụ trách.',
};
export function discoveryReason(code: string) { return notices[code] ?? 'Máy chủ yêu cầu kiểm tra thêm điều kiện của ghi nhận.'; }
function discoveryErrorCode(error: unknown) {
  const failure = error as { message?: string; response?: { data?: { code?: string } } } | null;
  return failure?.response?.data?.code ?? failure?.message ?? '';
}
export function discoveryPhotoError(error: unknown) {
  const code = discoveryErrorCode(error);
  return ['field_observation_evidence_invalid', 'field_verification_pending', 'field_upload_failed'].includes(code)
    ? discoveryError(error) : undefined;
}
export function discoveryError(error: unknown) {
  if (error instanceof DiscoveryValidationError) return error.detail;
  return notices[discoveryErrorCode(error)] ?? 'Chưa kết nối hoặc chưa đọc được ghi nhận. Thử lại khi có mạng.';
}
export function discoveryServerFieldErrors(error: unknown): Pick<DiscoveryFieldErrors, 'defectTypeCode'> {
  return discoveryErrorCode(error) === 'defect_type_invalid' ? { defectTypeCode: notices.defect_type_invalid } : {};
}
