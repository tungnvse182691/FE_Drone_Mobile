import type { FieldPositionProofInput, FieldTaskViewFact } from '../api/crewApi';
import type { SourceSnapshot } from '../api/crewOfflineWorkflow';

const measureHeader = '[Vị trí PM đề xuất v1]';
const repairHeader = '[Phạm vi sửa chữa PM giao v1]';
const decimal = /^-?[0-9]+(?:\.[0-9]+)?$/;
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: unknown): v is string => typeof v === 'string' && idPattern.test(v) && v !== '00000000-0000-0000-0000-000000000000';
const sameId = (a: unknown, b: unknown) => id(a) && id(b) && a.toLowerCase() === b.toLowerCase();
const number = (v: string) => decimal.test(v) && Number.isFinite(Number(v)) ? Number(v) : NaN;

type Range = [number, number];
type Frame = 'STATION' | 'OFFSET' | 'UNKNOWN';
type Reference =
  | { kind: 'measure'; station: number; offset: number; segment: number | null }
  | { kind: 'repair'; frame: Frame; original: Range; offset: Range | null; lateral: Range };
type Source = {
  mode?: string | null;
  projectId: unknown; taskId: unknown; assignmentId: unknown; actorId: unknown; taskVersion: unknown;
  routeVersionId: unknown; segmentSetId: unknown; itemId: unknown; bindingId: unknown;
};
export type CrewChainageView = { instructions: string; reference: Reference | null; pin: string | null; route: string | null };
export type CrewChainageComparison = { kind: 'inside' } | { kind: 'different' | 'outside'; meters: number };

export const observedOffsetLabel = 'Khoảng cách quan sát thực tế từ đầu tuyến (m)';

export function crewChainagePin(s: Source) {
  return JSON.stringify([s.projectId, s.taskId, s.assignmentId, s.actorId, s.taskVersion,
    s.routeVersionId, s.segmentSetId, s.itemId, s.bindingId]);
}

function fields(lines: string[], names: string[]) {
  if (lines[names.length + 1] !== '---') return null;
  const values = names.map((name, i) => {
    const prefix = `${name}: `;
    return lines[i + 1]?.startsWith(prefix) ? lines[i + 1].slice(prefix.length) : '';
  });
  const tail = lines.slice(names.length + 2);
  return values.every(Boolean) && !tail.some(line => line === measureHeader || line === repairHeader)
    ? { values, instructions: tail.join('\n') } : null;
}

/** Presentation only. A batch note cannot establish authority or position proof. */
export function measurementNote(raw?: string | null) {
  const lines = raw?.split(/\r?\n/);
  if (!lines || lines[0] !== measureHeader) return null;
  const parsed = fields(lines, ['Lý trình (m)', 'Khoảng cách từ đầu tuyến (m)', 'Phân đoạn tham khảo']);
  if (!parsed) return null;
  const [station, offset] = parsed.values.map(number);
  const seq = parsed.values[2], segment = seq === '-' ? null : Number(seq);
  if (!Number.isFinite(station) || !Number.isFinite(offset) || offset < 0 ||
    (segment !== null && (!/^[1-9][0-9]*$/.test(seq) || !Number.isSafeInteger(segment)))) return null;
  return { station, offset, segment, instructions: parsed.instructions };
}

/** Instructions are descriptive only. Callers supply an already validated task or snapshot. */
export function crewChainage(raw: string | null | undefined, s: Source | null): CrewChainageView {
  const fallback = { instructions: raw ?? '', reference: null, pin: null, route: null };
  if (!raw || !s || !id(s.projectId) || !id(s.taskId) || !id(s.assignmentId) || !id(s.actorId) ||
    typeof s.taskVersion !== 'string' || !s.taskVersion || !id(s.routeVersionId) ||
    (s.segmentSetId != null && !id(s.segmentSetId))) return fallback;
  const lines = raw.split(/\r?\n/), pin = crewChainagePin(s), route = s.routeVersionId;
  if (s.mode === 'MEASURE_ONLY' && s.itemId == null && s.bindingId == null && lines[0] === measureHeader) {
    const point = measurementNote(raw);
    if (!point) return fallback;
    const { station, offset, segment } = point;
    return { reference: { kind: 'measure', station, offset, segment }, instructions: point.instructions, pin, route };
  }
  if ((s.mode !== 'NORMAL' && s.mode !== 'CONDITIONAL_FT') || lines[0] !== repairHeader || !id(s.bindingId)) return fallback;
  const parsed = fields(lines, ['Hạng mục', 'Phiên bản tuyến', 'Bộ phân đoạn', 'Hệ tham chiếu dọc',
    'Phạm vi dọc từ (m)', 'Phạm vi dọc đến (m)', 'Khoảng cách dọc từ đầu tuyến từ (m)',
    'Khoảng cách dọc từ đầu tuyến đến (m)', 'Độ lệch ngang từ (m)', 'Độ lệch ngang đến (m)']);
  if (!parsed) return fallback;
  const [item, routeId, set, frame, from, to, offsetFrom, offsetTo, left, right] = parsed.values;
  if (!sameId(item, s.itemId) || !sameId(routeId, route) || (set === '-' ? s.segmentSetId != null : !sameId(set, s.segmentSetId)) ||
    (frame !== 'STATION' && frame !== 'OFFSET' && frame !== 'UNKNOWN')) return fallback;
  const original: Range = [number(from), number(to)], lateral: Range = [number(left), number(right)];
  const offset: Range | null = offsetFrom === '-' && offsetTo === '-' ? null : [number(offsetFrom), number(offsetTo)];
  const increasing = ([a, b]: Range) => Number.isFinite(a) && Number.isFinite(b) && a < b;
  if (!increasing(original) || !increasing(lateral) || (offset && (!increasing(offset) || offset[0] < 0)) ||
    (frame === 'UNKNOWN' && offset) ||
    (frame === 'OFFSET' && (!offset || original[0] !== offset[0] || original[1] !== offset[1]))) return fallback;
  return { reference: { kind: 'repair', frame, original, offset, lateral }, instructions: parsed.instructions, pin, route };
}

export function crewTaskChainage(task: FieldTaskViewFact | null | undefined, verified = true) {
  const repair = task?.repairContext;
  return crewChainage(task?.instructions, verified && task && !task.fieldDiscoveryId ? {
    mode: task.mode, projectId: task.projectId, taskId: task.id, taskVersion: task.version,
    assignmentId: task.assignmentId, actorId: task.assignedToUserId, routeVersionId: task.routeVersionId,
    segmentSetId: task.segmentSetId, itemId: repair?.itemId ?? null, bindingId: repair?.bindingId ?? null,
  } : null);
}

export function crewSnapshotChainage(snapshot: SourceSnapshot, facts: Record<string, unknown>, projectId: string, taskId: string) {
  const r = facts.repair as Record<string, unknown> | null | undefined;
  const scoped = facts.projectId === projectId && facts.id === taskId && snapshot.taskId === taskId &&
    facts.assignmentId === snapshot.assignmentId && facts.originalActorId === snapshot.originalActorId &&
    (r ? r.taskId === taskId && r.assignmentId === snapshot.assignmentId && r.crewId === snapshot.originalActorId &&
      !['FIELD_OBSERVATION', 'FIELD_DISCOVERY'].includes(String(facts.sourceKind)) : facts.repairItemId == null);
  return crewChainage(typeof facts.instructions === 'string' ? facts.instructions : null, scoped ? {
    mode: typeof facts.taskMode === 'string' ? facts.taskMode : null,
    projectId, taskId, assignmentId: snapshot.assignmentId, actorId: snapshot.originalActorId, taskVersion: snapshot.taskVersion,
    routeVersionId: facts.roadSectionVersionId, segmentSetId: facts.segmentSetId ?? null,
    itemId: r?.itemId ?? null, bindingId: r?.bindingId ?? null,
  } : null);
}

/** Local comparison uses the frozen assessment, not the working draft or a prior assignment. */
export function crewSnapshotAssessmentPosition(snapshot: SourceSnapshot, itemId: unknown, op: Record<string, unknown> | null | undefined) {
  const repair = op?.repair as { resourceId?: unknown; assessment?: { locationProof?: FieldPositionProofInput } } | undefined;
  return op?.kind === 'REPAIR_ASSESSMENT' && op.snapshotId === snapshot.id && op.taskId === snapshot.taskId &&
    op.assignmentId === snapshot.assignmentId && op.taskVersion === snapshot.taskVersion &&
    op.originalActorId === snapshot.originalActorId && sameId(repair?.resourceId, itemId)
    ? repair?.assessment?.locationProof ?? null : null;
}

export function crewSnapshotSegmentIds(facts: Record<string, unknown>) {
  const g = facts.location as { taskId?: unknown; projectId?: unknown; routeVersionId?: unknown; segmentSetId?: unknown;
    segments?: { id?: unknown }[] } | null;
  return g && g.taskId === facts.id && g.projectId === facts.projectId && g.routeVersionId === facts.roadSectionVersionId &&
    g.segmentSetId === facts.segmentSetId && Array.isArray(g.segments) ? g.segments.map(s=>s?.id).filter(id) : [];
}

export function compareCrewChainage(view: CrewChainageView, proof: FieldPositionProofInput | null | undefined,
  observationPin: string | null, pinnedSegments: readonly string[] = []): CrewChainageComparison | null {
  const ref = view.reference, offset = proof?.observedChainageMeters;
  if (!ref || !view.pin || view.pin !== observationPin || proof?.kind !== 'POSITION_CHECKLIST' ||
    typeof offset !== 'number' || !Number.isFinite(offset) || offset < 0) return null;
  const routeMatch = proof.checklist === 'ROUTE_CHAINAGE_MARKINGS_CONFIRMED' && sameId(proof.observedRouteVersionId, view.route);
  const segmentMatch = proof.checklist === 'SEGMENT_MARKINGS_CONFIRMED' && pinnedSegments.some(s => sameId(s, proof.observedSegmentId));
  if (!routeMatch && !segmentMatch) return null;
  if (ref.kind === 'measure') return offset === ref.offset ? null : { kind: 'different', meters: Math.abs(offset - ref.offset) };
  if (!ref.offset) return null;
  const [from, to] = ref.offset;
  return offset < from ? { kind: 'outside', meters: from - offset } :
    offset > to ? { kind: 'outside', meters: offset - to } : { kind: 'inside' };
}
