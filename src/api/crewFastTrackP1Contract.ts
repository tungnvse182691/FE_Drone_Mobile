import type { FieldMeasurementInput, FieldPositionProofInput } from './crewApi';
import type { OfflineRecord } from './crewOfflineProtocol';
import type { SourceSnapshot } from './crewOfflineWorkflow';

const hour = 3_600_000;
const id = (v: unknown): v is string => typeof v === 'string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v) && v !== '00000000-0000-0000-0000-000000000000';
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/i.test(v);
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const time = (v: unknown) => typeof v === 'string' ? Date.parse(v) : NaN;
const invalid = (): never => { throw Error('fast_track_offline_authority_invalid'); };

export interface FastTrackP1Authority {
  authorityId: string;
  issuedAt: string;
  executionExpiresAt: string;
  syncDueAt: string;
  policyRevisionId: string;
  policyContentHash: string;
  checklistVersion: string;
  locationVersion: string;
  coverageMappingId: string;
  coverageSourceHash: string;
}

export function hasFastTrackP1Snapshot(snapshot: SourceSnapshot) {
  return (snapshot.snapshot as OfflineRecord | null)?.fastTrackOfflineAuthority != null;
}

/** Only an authenticated snapshot read goes here. Instructions and API146 confer no P1 authority. */
export function fastTrackP1Authority(snapshot: SourceSnapshot, projectId: string, actor: string): FastTrackP1Authority {
  const f = snapshot.snapshot as OfflineRecord;
  const r = f?.repair as OfflineRecord | null, a = f?.fastTrackOfflineAuthority as OfflineRecord | null;
  const coverage = r?.coverageMapping as OfflineRecord | null, policy = r?.policy as OfflineRecord | null;
  if (!a || !r || !policy || !coverage || f.taskMode !== 'CONDITIONAL_FT' || f.sourceKind === 'FIELD_OBSERVATION' ||
    f.fieldDiscoveryId != null || f.projectId !== projectId || f.id !== snapshot.taskId || f.assignmentId !== snapshot.assignmentId ||
    f.originalActorId !== actor || snapshot.originalActorId !== actor || r.mode !== 'FastTrack' || r.state !== 'Assigned' ||
    r.taskId !== snapshot.taskId || r.assignmentId !== snapshot.assignmentId || r.crewId !== actor ||
    r.currentAssessmentId != null || r.currentExecutionStartId != null || r.currentExecutionFinishId != null ||
    !['NewAssigned', 'Accepted', 'InProgress'].includes(String(f.status)) ||
    (f.status === 'InProgress' && (!id(r.originalCrewFirstStartId) ||
      (f.firstStartOriginId != null && f.firstStartOriginId !== r.originalCrewFirstStartId))) ||
    !id(a.authorityId) || !id(a.policyRevisionId) || !id(a.coverageMappingId) || !id(r.itemId) || !id(r.bindingId) ||
    !hash(a.policyContentHash) || !hash(a.coverageSourceHash) || !text(a.checklistVersion) || !text(a.locationVersion) ||
    a.authorityId !== r.authorizationId || a.projectId !== projectId || a.snapshotId !== snapshot.id || a.taskId !== snapshot.taskId ||
    a.assignmentId !== snapshot.assignmentId || a.crewId !== actor || a.deviceRegistrationId !== snapshot.deviceRegistrationId ||
    a.itemId !== r.itemId || a.bindingId !== r.bindingId || a.policyRevisionId !== r.policyRevisionId ||
    a.policyContentHash !== r.policyContentHash || a.checklistVersion !== r.checklistVersion ||
    a.locationVersion !== r.locationVersion || a.coverageMappingId !== coverage.id || a.locationVersion !== coverage.locationVersion ||
    a.coverageSourceHash !== r.coverageSourceHash || policy.id !== a.policyRevisionId ||
    policy.checklistVersion !== a.checklistVersion || policy.isRevoked !== false) return invalid();
  const issued = time(a.issuedAt), expires = time(a.executionExpiresAt), due = time(a.syncDueAt);
  if (!Number.isFinite(issued) || issued !== time(snapshot.downloadedAt) || !(expires > issued) ||
    expires > issued + 24 * hour || due !== expires + 72 * hour ||
    !Number.isFinite(time(policy.publishedAt)) || time(policy.publishedAt) > issued ||
    !Number.isFinite(time(f.dueAt)) || expires > time(f.dueAt) ||
    !Number.isFinite(time(coverage.applicableToUtc)) || expires > time(coverage.applicableToUtc)) return invalid();
  p1Policy(r);
  return a as unknown as FastTrackP1Authority;
}

export type FastTrackP1MeasurementRule = { code: string; unit: string; minimum: number; maximum: number };
export type FastTrackP1MeasurementProblem = 'missing' | 'duplicate' | 'unknown' | 'unit' | 'range';

function p1Policy(repair: OfflineRecord) {
  const policy = repair.policy as OfflineRecord | null;
  const rules = policy?.measurements as FastTrackP1MeasurementRule[] | undefined;
  const codes = policy?.stopConditions as string[] | undefined;
  if (!Array.isArray(rules) || !rules.length || rules.some(r => !r || !text(r.code) || !text(r.unit) ||
    !Number.isFinite(r.minimum) || !Number.isFinite(r.maximum) || r.minimum < 0 || r.maximum < r.minimum) ||
    new Set(rules.map(r => r.code)).size !== rules.length || !Array.isArray(codes) || codes.some(c => !text(c)) ||
    new Set(codes).size !== codes.length) return invalid();
  return { rules, codes };
}

/** Use only after the local reader has authenticated the downloaded snapshot. */
export function fastTrackP1MeasurementRules(snapshot: SourceSnapshot, projectId: string, actor: string) {
  if (!hasFastTrackP1Snapshot(snapshot)) return null;
  fastTrackP1Authority(snapshot, projectId, actor);
  return p1Policy((snapshot.snapshot as OfflineRecord).repair as OfflineRecord).rules;
}

export function fastTrackP1MeasurementProblem(rule: FastTrackP1MeasurementRule, measurements: FieldMeasurementInput[]): FastTrackP1MeasurementProblem | null {
  const rows = measurements.filter(m => m.type === rule.code);
  if (!rows.length) return 'missing';
  if (rows.length > 1) return 'duplicate';
  const [{ value, state, unit }] = rows;
  if (state !== 'KNOWN' || typeof value !== 'number' || !Number.isFinite(value)) return 'unknown';
  if (unit !== rule.unit) return 'unit';
  return value < rule.minimum || value > rule.maximum ? 'range' : null;
}

export class FastTrackP1MeasurementError extends Error {
  constructor(readonly rule: FastTrackP1MeasurementRule, readonly problem: FastTrackP1MeasurementProblem) {
    super('fast_track_offline_measurement_policy');
  }
}

export function assertFastTrackP1Inputs(facts: OfflineRecord, repair: OfflineRecord, measurements: FieldMeasurementInput[],
  position: FieldPositionProofInput | null | undefined, stops: Record<string, boolean | null> | undefined) {
  const { rules, codes } = p1Policy(repair);
  if (Object.keys(stops ?? {}).length !== codes.length || codes.some(c => !Object.prototype.hasOwnProperty.call(stops, c) || stops?.[c] !== false))
    throw Error('fast_track_offline_stop_conditions');
  for (const r of rules) {
    const problem = fastTrackP1MeasurementProblem(r, measurements);
    if (problem) throw new FastTrackP1MeasurementError(r, problem);
  }
  const offset = position?.observedChainageMeters;
  const geometry = facts.location as OfflineRecord | null;
  const segments = geometry?.taskId === facts.id && geometry?.projectId === facts.projectId &&
    geometry?.routeVersionId === facts.roadSectionVersionId && geometry?.segmentSetId === facts.segmentSetId &&
    Array.isArray(geometry?.segments) ? geometry.segments as OfflineRecord[] : [];
  const slab = facts.slabId ?? geometry?.slabId;
  const validOffset = typeof offset === 'number' && Number.isFinite(offset) && offset >= 0;
  const valid = position?.kind === 'POSITION_CHECKLIST' && (
    (position.checklist === 'SLAB_MARKINGS_CONFIRMED' && text(slab) && position.observedSlabId === slab &&
      text(facts.slabLayoutRevisionId ?? facts.layoutRevisionId ?? geometry?.layoutRevisionId)) ||
    (slab == null && position.checklist === 'ROUTE_CHAINAGE_MARKINGS_CONFIRMED' && validOffset &&
      id(facts.roadSectionVersionId) && position.observedRouteVersionId === facts.roadSectionVersionId) ||
    (slab == null && position.checklist === 'SEGMENT_MARKINGS_CONFIRMED' && validOffset &&
      segments.some(s => id(s?.id) && s.id === position.observedSegmentId && typeof s.fromOffsetMeters === 'number' &&
        typeof s.toOffsetMeters === 'number' && offset >= s.fromOffsetMeters && offset <= s.toOffsetMeters)));
  if (!valid) throw Error('fast_track_offline_position_required');
}

export type P1TimeObservation = {
  anchorId: string; anchorVersion: string; unit: string; anchorReceivedMonotonicMilliseconds: number;
  eventMonotonicMilliseconds: number; continuityKind: string; continuityValue: string | null; originalExchangeObserved: boolean;
};

export function p1Estimate(serverObservedAt: string, serverIssuedAt: string, sent: number, received: number, event: number) {
  const observed = time(serverObservedAt), issued = time(serverIssuedAt);
  const processing = issued - observed;
  if (![sent, received, event].every(Number.isSafeInteger) || sent < 0 || received < sent || event < received ||
    !Number.isFinite(processing) || processing < 0 || received - sent < processing) return null;
  const ms = issued + event - received + (received - sent - processing) / 2;
  return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? ms : null;
}

export function withinP1Execution(at: number, authority: Pick<FastTrackP1Authority, 'issuedAt' | 'executionExpiresAt'>) {
  return at >= time(authority.issuedAt) && at < time(authority.executionExpiresAt);
}

export function sameP1Clock(start: P1TimeObservation, finish: P1TimeObservation) {
  return start.anchorId === finish.anchorId && start.anchorVersion === finish.anchorVersion &&
    start.anchorReceivedMonotonicMilliseconds === finish.anchorReceivedMonotonicMilliseconds &&
    start.continuityKind === finish.continuityKind && start.continuityValue === finish.continuityValue &&
    finish.eventMonotonicMilliseconds >= start.eventMonotonicMilliseconds;
}

export const p1RepairKinds = ['REPAIR_ASSESSMENT', 'REPAIR_EXECUTION_START', 'REPAIR_EXECUTION_FINISH'] as const;
export function p1BatchParts(ops: readonly OfflineRecord[]) {
  const kinds = ops.map(o => o?.kind);
  const prefix = ops.length - 4;
  if (prefix < 0 || prefix > 2 || (prefix === 1 && kinds[0] !== 'FIELD_START') ||
    (prefix === 2 && (kinds[0] !== 'FIELD_ACCEPT' || kinds[1] !== 'FIELD_START')) ||
    !p1RepairKinds.every((kind, i) => kinds[prefix + i] === kind) || kinds.at(-1) !== 'FIELD_SUBMISSION') return null;
  const [assessment, start, finish, report] = ops.slice(prefix);
  const m = (assessment.repair as OfflineRecord | null)?.assessment as OfflineRecord | null;
  const s = (start.repair as OfflineRecord | null)?.start as OfflineRecord | null;
  const f = (finish.repair as OfflineRecord | null)?.finish as OfflineRecord | null;
  const r = report.fieldSubmission as OfflineRecord | null;
  const startClock = start.timeObservation as P1TimeObservation | undefined, finishClock = finish.timeObservation as P1TimeObservation | undefined;
  if (!m || !s || !f || !r || !startClock || !finishClock || start.schemaVersion !== 2 || finish.schemaVersion !== 2 ||
    !sameP1Clock(startClock, finishClock) || m.fieldFirstStartId !== s.fieldFirstStartId || s.fieldFirstStartId !== r.startOriginId ||
    (prefix && ops[prefix - 1].effectId !== r.startOriginId) || s.assessmentId !== assessment.effectId ||
    f.executionStartId !== start.effectId || finish.claimedFinishedAt !== f.claimedAt ||
    r.captureType !== 'REPAIR_CLAIM' || r.repaired !== true || r.parentSubmissionId !== null ||
    new Set(ops.map(o => o.originId)).size !== ops.length || ops.some((o, i) =>
      !id(o.originId) || o.originId !== o.effectId || o.taskId !== assessment.taskId || o.assignmentId !== assessment.assignmentId ||
      o.snapshotId !== assessment.snapshotId || o.taskVersion !== assessment.taskVersion || o.originalActorId !== assessment.originalActorId ||
      o.sourceDeviceId !== assessment.sourceDeviceId || JSON.stringify(o.dependencies) !== JSON.stringify(i ? [ops[i - 1].originId] : []))) return null;
  return { assessment, start, finish, report, measurement: m, startInput: s, finishInput: f, submission: r };
}
