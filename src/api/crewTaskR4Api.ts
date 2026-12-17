/**
 * crewTaskR4Api.ts — RoadGuard Mobile R4 CrewTask API & Domain Layer
 *
 * Operations (docs/roadguard/r4/MOBILE/openapi.yaml):
 *   M01 GET  /me/crew-tasks
 *   M02 GET  /projects/{projectId}/crew-tasks/{taskId}
 *   M03 POST /projects/{projectId}/crew-tasks/{taskId}/accept   (online-only, deviceId, If-Match, Idempotency-Key)
 *   M04 POST /projects/{projectId}/crew-tasks/{taskId}/decline  (A-only before accept, If-Match, Idempotency-Key)
 *   M05 GET  /projects/{projectId}/crew-tasks/{taskId}/bundle?assignmentId=...
 *   M06 GET  /projects/{projectId}/crew-tasks/{taskId}/evidence/{fileId}
 *   M07 POST /projects/{projectId}/crew-tasks/{taskId}/result-batches
 *   PM11 POST /projects/{projectId}/crew-tasks/{taskId}/incidents[/{incidentId}/submit-verification]
 *   M08 GET  /projects/{projectId}/crew-tasks/{taskId}/progress
 *   M09 POST /projects/{projectId}/crew-tasks/{taskId}/complete
 *   M10 POST /projects/{projectId}/crew-tasks/{taskId}/submit-normal
 *   M31 POST /projects/{projectId}/crew-tasks/{taskId}/capture-admissions
 */
import type { AxiosError } from 'axios';
import { apiClient, API_BASE_URL } from './client';
import { parseProblemDetails, type ProblemDetailsIssue } from './problemDetails';
import { uuidv4 } from '../utils/uuid';

export type CrewR4TaskKind = 'SURVEY' | 'MEASURE' | 'FIELD' | 'NORMAL';
export type CrewR4TaskAction = 'ACCEPT' | 'DECLINE' | 'DOWNLOAD' | 'WORK';
export type CrewR4EntryKind = 'FAST_TRACK' | 'OBSERVATION' | 'VERIFICATION' | 'NORMAL';
export type CrewR4ReceiptStatus = 'ACCEPTED' | 'RETRY' | 'REJECTED';
export type CrewR4IncidentState = 'OPEN' | 'VERIFY_REQUIRED' | 'REVIEW_REQUIRED' | 'CONCLUDED' | 'RECOVERED';
export type CrewR4IncidentReason = 'BEFORE_FILE_CORRUPTED' | 'BEFORE_FILE_LOST' | 'BEFORE_PROOF_UNUSABLE';

export interface CrewR4BeforeLockProof {
  lockedAt: string;
  signature: string;
}

export interface CrewR4Incident {
  incidentId: string;
  clientResultId: string;
  defectId?: string | null;
  localDefectId?: string | null;
  verificationTargetId?: string | null;
  code: string;
  state: CrewR4IncidentState;
  reason: CrewR4IncidentReason;
  rejectionCode: string;
  decision?: string | null;
  beforeLockProven: boolean;
  verificationAttemptId?: string | null;
  requestedAt?: string | null;
  point?: { latitude: number; longitude: number; accuracyMeters?: number | null } | null;
  conditionEvidence: Array<{ fileId: string; originId?: string | null }>;
  actions: string[];
  version: string;
}

export interface M07IncidentReportRequest {
  assignmentId: string;
  deviceId: string;
  round: number;
  batchId: string;
  clientResultId: string;
  reason: CrewR4IncidentReason;
  beforeCaptureOriginIds: string[];
  beforeLock?: CrewR4BeforeLockProof;
}

export interface M07IncidentVerificationRequest {
  assignmentId: string;
  deviceId: string;
  verificationAttemptId: string;
  photos: CrewR4PhotoEvidence[];
}

export interface CrewR4EtagResult<T> {
  data: T;
  etag: string | null;
}

export interface CrewR4GpsPoint {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt?: string;
}

export interface CrewR4PhotoCapture {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt: string;
}

export interface CrewR4PhotoEvidence {
  /** Verified M29 metadata revision for local reconciliation. Excluded from M07. */
  fileVersion?: string;
  fileId: string;
  captureOriginId: string;
  capture?: CrewR4PhotoCapture;
  capturedAt?: string;
  checksumSha256?: string;
}

export interface CrewR4TaskSummary {
  taskId: string;
  taskCode?: string | null;
  projectId: string;
  routeId: string;
  kind: CrewR4TaskKind | string;
  state: string;
  assignmentId: string;
  crewId: string;
  revisionId: string;
  assignedAt: string;
  endsAt: string;
  transferCount: number;
  round?: number | null;
  defectCount?: number | null;
  verificationTargetCount?: number | null;
  version: string;
  actions: Array<CrewR4TaskAction | string>;
  packageId?: string | null;
  packageCode?: string | null;
}

export interface CrewR4DefectSummary {
  defectId: string;
  defectCode?: string | null;
  code: string;
  point: CrewR4GpsPoint;
  photoFileIds: string[];
  severity?: string | null;
}

export interface CrewR4TaskDetail extends CrewR4TaskSummary {
  defects: CrewR4DefectSummary[];
  packageId: string | null;
}

export interface M01CrewTaskListResponse {
  items: CrewR4TaskSummary[];
  nextCursor: string | null;
}

export interface M03AcceptRequest {
  assignmentId: string;
  deviceId: string;
  preparationToken: string;
  preparedFiles: Array<{ fileId: string; sha256: string; receipt: string }>;
}

export type M03AcceptResponse = CrewR4TaskSummary & { activationKey?: string };

export interface M04DeclineRequest {
  assignmentId: string;
  reason: string;
  /** Optional current M02 actions list used for client-side A-only guard before POST. */
  actions?: readonly string[];
}

export interface M04DeclineResponse {
  taskId: string;
  state: string;
  version: string;
}

export interface CrewR4RouteSection {
  sectionId: string;
  fromM: number;
  toM: number;
  widthM: number;
  warrantyEndsAt?: string | null;
}

export interface CrewR4RouteGeometry {
  routeId: string;
  geometryVersion: string;
  centerline: Array<[number, number]>;
  sections: CrewR4RouteSection[];
  warrantyEndsAt?: string | null;
}

type CrewRouteVector = readonly [number, number, number];
const CREW_EARTH_RADIUS_M = 6_371_008.8;
const ROUTE_VECTOR_EPSILON = 1e-14;
const ROUTE_DISTANCE_EPSILON_M = 1e-7;
const CREW_ROUTE_DISTANCE_LIMIT_M = 60;

const routeDot = (a: CrewRouteVector, b: CrewRouteVector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const routeCross = (a: CrewRouteVector, b: CrewRouteVector): CrewRouteVector =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const routeNorm = (v: CrewRouteVector) => Math.sqrt(routeDot(v, v));
function routeUnit(latitude: number, longitude: number): CrewRouteVector {
  const lat = latitude * Math.PI / 180;
  const lon = longitude * Math.PI / 180;
  return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
}

function validCrewCoordinates(latitude: number, longitude: number) {
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

export function isCrewR4GpsAccurate(point: { latitude: number; longitude: number; accuracyMeters: number | null } | null | undefined): point is CrewR4GpsPoint {
  return !!point && validCrewCoordinates(point.latitude, point.longitude) &&
    point.accuracyMeters !== null && Number.isFinite(point.accuracyMeters) &&
    point.accuracyMeters >= 0 && point.accuracyMeters <= GPS_ACCURACY_MAX_M;
}

/** Matches the BE's spherical distance and perpendicular cuts on the pinned M05 centerline. */
export function assessCrewR4RoutePosition(
  { latitude, longitude }: Pick<CrewR4GpsPoint, 'latitude' | 'longitude'>,
  centerline: CrewR4RouteGeometry['centerline'] | undefined,
) {
  if (!validCrewCoordinates(latitude, longitude) || !Array.isArray(centerline) || centerline.length < 2 ||
    centerline.some(vertex => !Array.isArray(vertex) || !validCrewCoordinates(vertex[1], vertex[0]))) return null;
  const point = routeUnit(latitude, longitude);
  let start = routeUnit(centerline[0][1], centerline[0][0]);
  let insideFirstCut = false;
  let insideFinalCut = false;
  let distanceMeters = Infinity;
  for (let index = 1; index < centerline.length; index++) {
    const [lon, lat] = centerline[index];
    const end = routeUnit(lat, lon);
    const cross = routeCross(start, end);
    const magnitude = routeNorm(cross);
    if (magnitude < ROUTE_VECTOR_EPSILON) {
      if (routeDot(start, end) < 0) return null;
      continue;
    }
    const normal: CrewRouteVector = [cross[0] / magnitude, cross[1] / magnitude, cross[2] / magnitude];
    const insideStartCut = routeDot(point, routeCross(normal, start)) >= -ROUTE_VECTOR_EPSILON;
    if (!Number.isFinite(distanceMeters)) insideFirstCut = insideStartCut;
    insideFinalCut = routeDot(point, routeCross(end, normal)) >= -ROUTE_VECTOR_EPSILON;
    const angle = insideStartCut && insideFinalCut
      ? Math.asin(Math.min(1, Math.abs(routeDot(point, normal))))
      : Math.min(Math.atan2(routeNorm(routeCross(point, start)), routeDot(point, start)),
        Math.atan2(routeNorm(routeCross(point, end)), routeDot(point, end)));
    distanceMeters = Math.min(distanceMeters, angle * CREW_EARTH_RADIUS_M);
    start = end;
  }
  return Number.isFinite(distanceMeters) ? {
    distanceMeters,
    insideEnds: insideFirstCut && insideFinalCut,
    withinCorridor: distanceMeters - CREW_ROUTE_DISTANCE_LIMIT_M <= ROUTE_DISTANCE_EPSILON_M,
  } : null;
}

export function crewR4DiscoveryLocationError(point: CrewR4GpsPoint, route: CrewR4RouteGeometry) {
  const scope = assessCrewR4RoutePosition(point, route?.centerline);
  if (!scope) return 'crew_gps_route_missing';
  if (!scope.insideEnds) return 'crew_gps_outside_route_ends';
  return scope.withinCorridor ? null : 'crew_gps_outside_route_corridor';
}

export function crewR4LocationErrorMessage(code: string) {
  switch (code) {
    case 'crew_gps_route_missing': return 'Chưa đọc được tim tuyến đã giao. Kiểm tra lại gói dữ liệu ngoại tuyến.';
    case 'crew_gps_outside_route_ends': return 'Vị trí ghi nhận nằm ngoài hai đầu tuyến được giao. Về đúng đoạn tuyến rồi chụp lại.';
    case 'crew_gps_outside_route_corridor': return 'Vị trí ghi nhận cách tim tuyến hơn 60 m. Di chuyển tới tuyến được giao rồi chụp lại.';
    default: return null;
  }
}

export function crewFastTrackSectionAtPoint(
  bundle: M05CrewTaskBundleResponse,
  anchor: Pick<CrewR4GpsPoint, 'latitude' | 'longitude'> | undefined,
  requireInsideEnds = false,
): CrewR4RouteSection | undefined {
  if (!anchor) return undefined;
  const latitudeScale = Math.PI * 6_371_008.8 / 180;
  const longitudeScale = latitudeScale * Math.cos(anchor.latitude * Math.PI / 180);
  let routeLength = 0;
  let closestDistanceSquared = Infinity;
  let chainage = 0;
  let insideStart = false;
  let insideEnd = false;
  for (let index = 1; index < bundle.route.centerline.length; index++) {
    const a = bundle.route.centerline[index - 1];
    const b = bundle.route.centerline[index];
    const ax = (a[0] - anchor.longitude) * longitudeScale;
    const ay = (a[1] - anchor.latitude) * latitudeScale;
    const dx = (b[0] - a[0]) * longitudeScale;
    const dy = (b[1] - a[1]) * latitudeScale;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    const projection = -(ax * dx + ay * dy) / (length * length);
    if (!routeLength) insideStart = projection >= 0;
    insideEnd = projection <= 1;
    const fraction = Math.min(1, Math.max(0, projection));
    const distanceSquared = (ax + fraction * dx) ** 2 + (ay + fraction * dy) ** 2;
    if (distanceSquared < closestDistanceSquared) {
      closestDistanceSquared = distanceSquared;
      chainage = routeLength + fraction * length;
    }
    routeLength += length;
  }
  if ((requireInsideEnds && (!insideStart || !insideEnd)) || closestDistanceSquared > 60 ** 2) return undefined;
  const sections = bundle.route.sections.filter((section) =>
    section.fromM <= chainage && chainage <= section.toM && Number.isFinite(Date.parse(section.warrantyEndsAt ?? '')));
  return sections.sort((a, b) => Date.parse(a.warrantyEndsAt ?? '') - Date.parse(b.warrantyEndsAt ?? ''))[0];
}

export function crewGpsDistanceMeters(a: CrewR4GpsPoint, b: CrewR4GpsPoint): number {
  const radians = Math.PI / 180;
  const latitude = Math.sin((b.latitude - a.latitude) * radians / 2);
  const longitude = Math.sin((b.longitude - a.longitude) * radians / 2);
  const chord = latitude ** 2 + Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * longitude ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, chord))));
}

export interface CrewR4PolicyRule {
  code: string;
  mode: 'NORMAL_ONLY' | 'CONDITIONAL' | 'OBSERVE' | string;
  maxOpeningMmExclusive?: string | null;
  maxLengthMm?: number | null;
  maxWidthMm?: number | null;
  maxDepthMm?: number | null;
  maxVolumeM3?: string | null;
  checkIds?: string[];
  methodRef?: string | null;
}

export interface CrewR4PolicyMethod {
  ref: string;
  text: string;
}

export interface CrewR4PolicyRevision {
  revisionId: string;
  revisionNo: number;
  effectiveAt: string;
  rules: CrewR4PolicyRule[];
  methods: CrewR4PolicyMethod[];
  validUntil?: string | null;
}

export interface CrewR4VerificationTarget {
  pointId: string;
  defectId?: string | null;
  latitude?: number;
  longitude?: number;
  note?: string | null;
  [key: string]: unknown;
}

export interface CrewR4ApprovedItem {
  defectId: string;
  method: string;
  checkIds: string[];
  [key: string]: unknown;
}

export interface CrewR4EvidenceRef {
  fileId: string;
  sourceId?: string | null;
}

export interface CrewR4PhotoRules {
  observationMin: number;
  measurementMin: number;
  repairBeforeMin: number;
  repairAfterMin: number;
  observationMax?: number;
  measurementMax?: number;
  repairBeforeMax?: number;
  repairAfterMax?: number;
  sameVisitBeforeReuse: boolean;
  allowPostSealAdditions: boolean;
}

export interface CrewR4FastTrackWindow {
  sectionId: string;
  startBefore: string;
}

export interface CrewR4MeasurementRule {
  code: string;
  requiredFields: string[];
  ruleVersion: number;
}

export interface M05CrewTaskBundleResponse {
  task: CrewR4TaskSummary;
  route: CrewR4RouteGeometry;
  policy: CrewR4PolicyRevision;
  defects: CrewR4DefectSummary[];
  verificationTargets: CrewR4VerificationTarget[];
  approvedItems: CrewR4ApprovedItem[];
  photoRules: CrewR4PhotoRules;
  fastTrackWindows: CrewR4FastTrackWindow[];
  measurementRules?: CrewR4MeasurementRule[] | null;
  evidenceRefs: CrewR4EvidenceRef[];
  round?: number;
  roundDueAt: string | null;
  normalContinuation: boolean;
  snapshotId: string;
  timeAnchorId: string;
  deviceId: string;
  serverTime: string;
  validUntil?: string | null;
}

export interface M06EvidenceDownloadResponse {
  contentUrl: string;
  expiresAt: string;
  mediaType: string;
  checksumSha256: string;
}

export interface M05CrewTaskPreparationResponse {
  task: CrewR4TaskSummary;
  evidenceRefs: CrewR4EvidenceRef[];
  preparationToken: string;
}

export interface CrewR4Measurements {
  lengthMm?: number;
  widthMm?: number;
  depthMm?: number;
  volumeM3?: string;
  lengthM?: string;
  maxOpeningMm?: string;
  areaM2?: string;
  checklist?: Record<string, boolean>;
}

const CREW_MEASUREMENT_FIELD_TYPES = {
  lengthMm: 'integer', widthMm: 'integer', depthMm: 'integer',
  lengthM: 'decimal', maxOpeningMm: 'decimal', areaM2: 'decimal',
} as const;

export type CrewR4MeasurementField = keyof typeof CREW_MEASUREMENT_FIELD_TYPES;
type CrewR4IntegerMeasurement = 'lengthMm' | 'widthMm' | 'depthMm';
type CrewR4MeasurementIssue = 'required' | 'integer' | 'decimal' | 'less_than_width';

export function isCrewR4MeasurementField(field: string): field is CrewR4MeasurementField {
  return Object.hasOwn(CREW_MEASUREMENT_FIELD_TYPES, field);
}

export function isCrewR4IntegerMeasurement(field: CrewR4MeasurementField): field is CrewR4IntegerMeasurement {
  return CREW_MEASUREMENT_FIELD_TYPES[field] === 'integer';
}

export function readCrewR4Measurements(
  rules: M05CrewTaskBundleResponse['measurementRules'],
  code: string,
  input: Partial<Record<CrewR4MeasurementField, string>>,
) {
  const rule = Array.isArray(rules) ? rules.find((item) => item?.code === code) : undefined;
  if (rule?.ruleVersion !== 1 || !Array.isArray(rule.requiredFields) || !rule.requiredFields.every(isCrewR4MeasurementField)) {
    return null;
  }
  const issues: Partial<Record<CrewR4MeasurementField, CrewR4MeasurementIssue>> = {};
  const measurements: CrewR4Measurements = {};
  for (const field of rule.requiredFields) {
    const value = (input[field] ?? '').trim().replace(',', '.');
    if (!value) {
      issues[field] = 'required';
    } else if (isCrewR4IntegerMeasurement(field)) {
      if (!/^\d+$/.test(value) || Number(value) <= 0 || Number(value) > 2_147_483_647) issues[field] = 'integer';
      else measurements[field] = Number(value);
    } else if (!/^\d+(?:\.\d{1,28})?$/.test(value) || !/[1-9]/.test(value) ||
      value.replace(/^0+/, '').replace('.', '').length > 28) {
      issues[field] = 'decimal';
    } else {
      measurements[field] = value;
    }
  }
  const { lengthMm, widthMm, depthMm } = measurements;
  if (code === 'POTHOLE' && lengthMm != null && widthMm != null && depthMm != null) {
    if (lengthMm < widthMm) issues.lengthMm = 'less_than_width';
    else measurements.volumeM3 = calculatePotholeVolumeM3(lengthMm, widthMm, depthMm);
  }
  return { fields: rule.requiredFields, issues, measurements: rule.requiredFields.length > 0 ? measurements : undefined };
}

export interface M07ResultEntry {
  clientResultId: string;
  kind: CrewR4EntryKind;
  defectId?: string | null;
  localDefectId?: string | null;
  code?: string;
  point?: CrewR4GpsPoint;
  measurements?: CrewR4Measurements;
  before?: CrewR4PhotoEvidence[];
  after?: CrewR4PhotoEvidence[];
  performedAt?: string;
  finishedAt?: string;
  verificationTargetId?: string | null;
  /** FIELD verification ONLY (e.g. 'CONFIRMED' | 'NO_DEFECT' | 'INSUFFICIENT'). NEVER combine with `round`. */
  outcome?: string;
  /** NORMAL repair or NORMAL re-verification ONLY (>= 1). NEVER combine with `outcome` on VERIFICATION. */
  round?: number;
  note?: string | null;
}

export interface M07ResultBatchRequest {
  assignmentId: string;
  deviceId: string;
  snapshotId: string;
  revisionId: string;
  timeAnchorId: string;
  batchId: string;
  entries: M07ResultEntry[];
}

export interface CrewR4Timing {
  dueAt: string;
  finishedAt: string | null;
  receivedAt: string | null;
  workLate: boolean | null;
  syncLate: boolean;
  lateReason: string | null;
}

export interface M07Receipt {
  clientResultId: string;
  resultId: string | null;
  defectId: string | null;
  status: CrewR4ReceiptStatus;
  code: string | null;
  localDefectId: string | null;
  timing: CrewR4Timing | null;
  issues?: Array<{ section: string; field: string; reason: string }> | null;
  recoveryAction?: string | null;
}

export interface M07ResultBatchResponse {
  batchId: string;
  receipts: M07Receipt[];
  normalReviewReady: boolean;
  routeReleased: boolean;
}

export interface M08ProgressResponse {
  taskId: string;
  assignmentId: string;
  round: number;
  receivedIds: string[];
  pendingDefectIds: string[];
  pendingVerificationTargetIds: string[];
  reworkDefectIds: string[];
  requiredResultIds: string[];
  submitted: boolean;
  version: string;
  nextRound: number | null;
  nextEndsAt: string | null;
  routeReleased: boolean;
  roundDueAt: string | null;
  batches: Array<{ batchId: string; receipts: M07Receipt[] }>;
  incidents?: CrewR4Incident[];
  history: Array<{ resultId: string; timing: CrewR4Timing }>;
  timing: CrewR4Timing | null;
}

export interface M09CompleteRequest {
  assignmentId: string;
  resultIds: string[];
  zeroFindings: boolean;
  lateReason: string | null;
  finishedAt: string;
}

export interface M09CompleteResponse {
  taskId: string;
  state: string;
  version: string;
  routeReleased: boolean;
  timing: CrewR4Timing;
}

export interface M10SubmitNormalRequest {
  assignmentId: string;
  round: number;
  resultIds: string[];
  lateReason: string | null;
  finishedAt: string;
}

export interface M10SubmitNormalResponse {
  taskId: string;
  state: string;
  normalReviewReady: boolean;
  version: string;
  routeReleased: boolean;
  timing: CrewR4Timing;
}

export interface M31CaptureAdmissionRequest {
  assignmentId: string;
  deviceId: string;
  snapshotId: string;
  revisionId: string;
  timeAnchorId: string;
  originId: string;
  captureOriginId: string;
  clientResultId: string;
  purpose: 'BEFORE' | 'AFTER' | 'MEASUREMENT' | 'OBSERVATION' | 'VERIFICATION' | 'CURRENT_CONDITION';
  capturedAt: string;
  checksumSha256: string;
}

export interface M31CaptureAdmissionResponse {
  admissionId: string;
  captureOriginId: string;
  uploadTargetId: string;
}

export interface CrewR4ClassifiedError {
  status?: number;
  code: string;
  correlationId: string | null;
  message: string;
  retryable: boolean;
  issues?: ProblemDetailsIssue[];
  fieldErrors?: Record<string, string[]>;
  heldByTaskId?: string | null;
  heldByTaskCode?: string | null;
}

const CREW_PHOTO_MIN = 3;
const CREW_PHOTO_MAX = 5;
const GPS_ACCURACY_MAX_M = 60;
const NORMAL_GPS_OK_MAX_M = 60;
const NORMAL_GPS_WARN_MAX_M = 120;
// Match the inclusive NORMAL boundaries in CrewResultRules despite floating-point rounding.
const NORMAL_GPS_DISTANCE_EPSILON_M = 0.000_000_1;
const VOLUME_SCALE = BigInt(1_000_000_000);

function formatStrongEtag(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  return trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed : `"${trimmed}"`;
}

function readEtagHeader(headers: unknown, fallbackVersion?: string | null): string | null {
  if (headers && typeof headers === 'object') {
    const h = headers as Record<string, unknown> & { get?: (name: string) => unknown };
    const raw = typeof h.get === 'function' ? h.get('etag') : (h.etag ?? h.ETag);
    if (typeof raw === 'string' && raw.trim()) return formatStrongEtag(raw);
  }
  return formatStrongEtag(fallbackVersion);
}

function requireStrongEtag(ifMatch: string | null | undefined): string {
  const strong = formatStrongEtag(ifMatch);
  if (!strong) {
    throw Object.assign(new Error('precondition_required'), {
      code: 'precondition_required',
      response: { status: 428, data: { status: 428, code: 'precondition_required' } },
    });
  }
  return strong;
}

/**
 * Exact BigInt pothole volume calculation:
 * `volumeM3 = lengthMm * widthMm * depthMm / 1_000_000_000`
 * Formatted strictly to 9 decimal places as string (e.g. 500*300*40 -> "0.006000000").
 */
export function calculatePotholeVolumeM3(lengthMm: number, widthMm: number, depthMm: number): string {
  for (const dim of [lengthMm, widthMm, depthMm]) {
    if (typeof dim !== 'number' || !Number.isSafeInteger(dim) || dim <= 0) {
      throw new Error('invalid_pothole_dimensions');
    }
  }
  const mm3 = BigInt(lengthMm) * BigInt(widthMm) * BigInt(depthMm);
  const whole = mm3 / VOLUME_SCALE;
  const frac = mm3 % VOLUME_SCALE;
  return `${whole.toString()}.${frac.toString().padStart(9, '0')}`;
}

function parseScaledDecimal(raw: string, decimals: number): bigint | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const [intPart, fracPart = ''] = trimmed.split('.');
  if (fracPart.length > decimals) return null;
  const padded = fracPart.padEnd(decimals, '0');
  return BigInt(intPart + padded);
}

export interface PhotoSetValidationOptions {
  min?: number;
  max?: number;
  sealed?: boolean;
  requireGps?: boolean;
  forbidGps?: boolean;
}

export interface PhotoSetValidationResult {
  ok: boolean;
  code: string | null;
  reason?: string;
}

/**
 * Validates a Crew photo set (3–5 distinct photos per set).
 * Rejects < 3 or > 5 or duplicate fileId/captureOriginId/checksumSha256 with `photo_set_incomplete`.
 */
export function validateCrewPhotoSet(
  photos: readonly CrewR4PhotoEvidence[],
  options: PhotoSetValidationOptions = {},
): PhotoSetValidationResult {
  const min = options.min ?? CREW_PHOTO_MIN;
  const max = options.max ?? CREW_PHOTO_MAX;
  if (!Array.isArray(photos) || photos.length < min || photos.length > max) {
    return { ok: false, code: 'photo_set_incomplete', reason: `Cần từ ${min} đến ${max} ảnh hợp lệ.` };
  }

  const fileIds = new Set<string>();
  const originIds = new Set<string>();
  const checksums = new Set<string>();

  for (const photo of photos) {
    if (!photo || !photo.fileId?.trim() || !photo.captureOriginId?.trim()) {
      return { ok: false, code: 'photo_set_incomplete', reason: 'Thiếu mã tệp hoặc mã nguồn chụp.' };
    }
    if (fileIds.has(photo.fileId) || originIds.has(photo.captureOriginId)) {
      return { ok: false, code: 'photo_set_incomplete', reason: 'Không được lặp lại cùng một ảnh trong bộ ảnh.' };
    }
    fileIds.add(photo.fileId);
    originIds.add(photo.captureOriginId);

    if (photo.checksumSha256) {
      const normHash = photo.checksumSha256.toLowerCase();
      if (checksums.has(normHash)) {
        return { ok: false, code: 'photo_set_incomplete', reason: 'Phát hiện ảnh trùng nội dung (SHA-256).' };
      }
      checksums.add(normHash);
    }

    if (options.requireGps) {
      const cap = photo.capture;
      if (!isCrewR4GpsAccurate(cap)) {
        return { ok: false, code: 'gps_invalid', reason: 'Ảnh bắt buộc có GPS hiện trường với sai số 0–60 m.' };
      }
    }

    if (options.forbidGps && photo.capture !== undefined) {
      return { ok: false, code: 'validation_error', reason: 'Ảnh sau sửa chữa nhanh không được gửi kèm GPS.' };
    }
  }

  return { ok: true, code: null };
}

export function addPhotoToCrewSet(
  current: readonly CrewR4PhotoEvidence[],
  nextPhoto: CrewR4PhotoEvidence,
  options: { sealed?: boolean; max?: number } = {},
): CrewR4PhotoEvidence[] {
  if (options.sealed) {
    throw new Error('photo_set_locked');
  }
  const max = options.max ?? CREW_PHOTO_MAX;
  if (current.length >= max) {
    throw new Error('photo_set_max_reached');
  }
  if (current.some((p) => p.fileId === nextPhoto.fileId || p.captureOriginId === nextPhoto.captureOriginId)) {
    throw new Error('photo_set_duplicate');
  }
  return [...current, nextPhoto];
}

export function replacePhotoInCrewSet(
  current: readonly CrewR4PhotoEvidence[],
  index: number,
  replacement: CrewR4PhotoEvidence,
  options: { sealed?: boolean } = {},
): CrewR4PhotoEvidence[] {
  if (options.sealed) {
    throw new Error('photo_set_locked');
  }
  if (index < 0 || index >= current.length) {
    throw new Error('photo_set_index_out_of_range');
  }
  const others = current.filter((_, i) => i !== index);
  if (others.some((p) => p.fileId === replacement.fileId || p.captureOriginId === replacement.captureOriginId)) {
    throw new Error('photo_set_duplicate');
  }
  const next = [...current];
  next[index] = replacement;
  return next;
}

export function computeSignedMaxCapturedAt(photos: readonly CrewR4PhotoEvidence[]): string | null {
  let maxMs = -Infinity;
  let maxIso: string | null = null;
  for (const photo of photos) {
    const raw = photo.capture?.capturedAt ?? photo.capturedAt;
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && ms > maxMs) {
      maxMs = ms;
      maxIso = raw;
    }
  }
  return maxIso;
}

export type NormalPhotoDistanceClass = 'OK' | 'WARNING' | 'BLOCKED_OUTSIDE';

/**
 * Classifies NORMAL after-repair photo distance from target defect point:
 * <= 60 m -> OK, > 60–120 m -> WARNING, > 120 m -> BLOCKED_OUTSIDE (keep draft, lock submit).
 */
export function classifyNormalPhotoDistance(distanceMeters: number): NormalPhotoDistanceClass {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return 'BLOCKED_OUTSIDE';
  if (distanceMeters <= NORMAL_GPS_OK_MAX_M + NORMAL_GPS_DISTANCE_EPSILON_M) return 'OK';
  if (distanceMeters <= NORMAL_GPS_WARN_MAX_M + NORMAL_GPS_DISTANCE_EPSILON_M) return 'WARNING';
  return 'BLOCKED_OUTSIDE';
}

export interface FastTrackEvaluationInput {
  policy: CrewR4PolicyRevision;
  code: string;
  measurements: CrewR4Measurements;
  windowStartBefore?: string | null;
  fastTrackWindows?: readonly CrewR4FastTrackWindow[];
  sectionId?: string | null;
  warrantyEndsAt?: string | null;
  expectedRevisionId?: string | null;
  performedAt?: string | null;
  /** Signed BEFORE photos (3–5 with GPS); when supplied, `performedAt` is derived as max(capturedAt). */
  beforePhotos?: readonly CrewR4PhotoEvidence[];
}

export interface FastTrackEvaluationResult {
  eligible: boolean;
  reason: string | null;
  volumeM3?: string;
  methodRef?: string | null;
  performedAt?: string | null;
  canStart?: boolean;
}

function parseStrictTimestampMs(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Require ISO-8601 date-time with explicit timezone (Z or +/-HH:MM) to avoid locale drift
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    return null;
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Evaluates Fast Track eligibility against the task's pinned policy revision (R4 — no 24h cap).
 * Matches BE CrewResultRules.cs:118 & FieldInspectionWorkflowRepository.CrewSync.cs:179-180:
 *   - Fail closed if policy.effectiveAt, windowStartBefore, or performedAt is missing/invalid
 *   - effectiveAt <= performedAt < startBefore
 *   - policy.validUntil == null || performedAt < policy.validUntil
 *   - warrantyEndsAt == null || performedAt < warrantyEndsAt
 */
export function evaluateFastTrackEligibilityR4(input: FastTrackEvaluationInput): FastTrackEvaluationResult {
  if (!input.policy || !Array.isArray(input.policy.rules)) {
    return { eligible: false, reason: 'policy_rule_missing', canStart: false };
  }
  if (input.expectedRevisionId && input.policy.revisionId !== input.expectedRevisionId) {
    return { eligible: false, reason: 'policy_mismatch', canStart: false };
  }

  const rule = input.policy.rules.find((r) => r.code === input.code);
  if (!rule) {
    return { eligible: false, reason: 'policy_rule_missing', canStart: false };
  }
  if (rule.mode !== 'CONDITIONAL') {
    return { eligible: false, reason: `mode_${rule.mode.toLowerCase()}`, canStart: false };
  }

  // Resolve performedAt from signed BEFORE photos when provided (max capturedAt, never upload time)
  let resolvedPerformedAt: string | null = input.performedAt ?? null;
  if (input.beforePhotos !== undefined) {
    const photoCheck = validateCrewPhotoSet(input.beforePhotos, { requireGps: true });
    if (!photoCheck.ok) {
      return { eligible: false, reason: photoCheck.code ?? 'photo_set_incomplete', canStart: false };
    }
    for (const photo of input.beforePhotos) {
      const capTs = photo.capture?.capturedAt ?? photo.capturedAt;
      if (parseStrictTimestampMs(capTs) === null) {
        return { eligible: false, reason: 'performed_at_invalid', canStart: false };
      }
    }
    resolvedPerformedAt = computeSignedMaxCapturedAt(input.beforePhotos);
  }

  const effectiveMs = parseStrictTimestampMs(input.policy.effectiveAt);
  if (effectiveMs === null) {
    return { eligible: false, reason: 'policy_effective_at_invalid', canStart: false };
  }

  const performedMs = parseStrictTimestampMs(resolvedPerformedAt);
  if (performedMs === null) {
    return { eligible: false, reason: 'performed_at_invalid', canStart: false };
  }

  let resolvedWindowStartBefore = input.windowStartBefore ?? null;
  if (resolvedWindowStartBefore == null && input.fastTrackWindows && input.sectionId) {
    resolvedWindowStartBefore =
      input.fastTrackWindows.find((w) => w.sectionId === input.sectionId)?.startBefore ?? null;
  }
  const startLimitMs = parseStrictTimestampMs(resolvedWindowStartBefore);
  if (startLimitMs === null) {
    return { eligible: false, reason: 'fast_track_window_invalid', canStart: false };
  }

  // effectiveAt <= performedAt
  if (performedMs < effectiveMs) {
    return { eligible: false, reason: 'policy_not_yet_effective', performedAt: resolvedPerformedAt, canStart: false };
  }

  // performedAt < startBefore
  if (performedMs >= startLimitMs) {
    return { eligible: false, reason: 'fast_track_window_expired', performedAt: resolvedPerformedAt, canStart: false };
  }

  // Optional policy.validUntil: if non-null, performedAt < policy.validUntil
  if (input.policy.validUntil !== null && input.policy.validUntil !== undefined) {
    const validUntilMs = parseStrictTimestampMs(input.policy.validUntil);
    if (validUntilMs === null) {
      return { eligible: false, reason: 'policy_valid_until_invalid', performedAt: resolvedPerformedAt, canStart: false };
    }
    if (performedMs >= validUntilMs) {
      return { eligible: false, reason: 'policy_expired', performedAt: resolvedPerformedAt, canStart: false };
    }
  }

  // Optional warrantyEndsAt: supports full ISO timestamp or B08/B09 DateOnly YYYY-MM-DD (valid through 23:59:59+07:00)
  if (input.warrantyEndsAt !== null && input.warrantyEndsAt !== undefined) {
    const rawWarranty = input.warrantyEndsAt.trim();
    const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawWarranty);
    let warrantyMs: number | null;
    if (ymdMatch) {
      const y = Number(ymdMatch[1]);
      const m = Number(ymdMatch[2]);
      const d = Number(ymdMatch[3]);
      const probe = new Date(Date.UTC(y, m - 1, d));
      const validDate = probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
      // End of day YYYY-MM-DD in UTC+07:00 is next day 00:00:00+07:00 = YYYY-MM-DDT17:00:00Z
      warrantyMs = validDate ? Date.UTC(y, m - 1, d, 17, 0, 0) : null;
    } else {
      warrantyMs = parseStrictTimestampMs(rawWarranty);
    }
    if (warrantyMs === null) {
      return { eligible: false, reason: 'warranty_invalid', performedAt: resolvedPerformedAt, canStart: false };
    }
    if (performedMs >= warrantyMs) {
      return { eligible: false, reason: 'warranty_expired', performedAt: resolvedPerformedAt, canStart: false };
    }
  }

  const checklist = input.measurements.checklist ?? {};
  for (const checkId of rule.checkIds ?? []) {
    if (checklist[checkId] !== true) {
      return { eligible: false, reason: `checklist_failed:${checkId}`, performedAt: resolvedPerformedAt, canStart: false };
    }
  }

  if (input.code === 'POTHOLE') {
    const { lengthMm, widthMm, depthMm } = input.measurements;
    if (
      typeof lengthMm !== 'number' ||
      typeof widthMm !== 'number' ||
      typeof depthMm !== 'number' ||
      ![lengthMm, widthMm, depthMm].every((value) => Number.isInteger(value) && value > 0 && value <= 2_147_483_647) ||
      lengthMm < widthMm
    ) {
      return { eligible: false, reason: 'pothole_dimensions_required', performedAt: resolvedPerformedAt, canStart: false };
    }
    const volumeM3 = calculatePotholeVolumeM3(lengthMm, widthMm, depthMm);
    if (rule.maxLengthMm != null && lengthMm > rule.maxLengthMm) {
      return { eligible: false, reason: 'max_length_exceeded', volumeM3, performedAt: resolvedPerformedAt, canStart: false };
    }
    if (rule.maxWidthMm != null && widthMm > rule.maxWidthMm) {
      return { eligible: false, reason: 'max_width_exceeded', volumeM3, performedAt: resolvedPerformedAt, canStart: false };
    }
    if (rule.maxDepthMm != null && depthMm > rule.maxDepthMm) {
      return { eligible: false, reason: 'max_depth_exceeded', volumeM3, performedAt: resolvedPerformedAt, canStart: false };
    }
    if (rule.maxVolumeM3 != null) {
      const actualVol = parseScaledDecimal(volumeM3, 9);
      const maxVol = parseScaledDecimal(rule.maxVolumeM3, 9);
      if (actualVol == null || maxVol == null || actualVol > maxVol) {
        return { eligible: false, reason: 'max_volume_exceeded', volumeM3, performedAt: resolvedPerformedAt, canStart: false };
      }
    }
    return {
      eligible: true,
      reason: null,
      volumeM3,
      methodRef: rule.methodRef ?? null,
      performedAt: resolvedPerformedAt,
      canStart: input.beforePhotos !== undefined,
    };
  }

  if (['LONGITUDINAL_CRACK', 'TRANSVERSE_CRACK'].includes(input.code)) {
    const length = parseScaledDecimal(input.measurements.lengthM ?? '', 28);
    if (length == null || length <= 0n) return { eligible: false, reason: 'crack_length_required', performedAt: resolvedPerformedAt, canStart: false };
  }

  if (rule.maxOpeningMmExclusive != null) {
    const rawOpening = input.measurements.maxOpeningMm;
    if (!rawOpening) {
      return { eligible: false, reason: 'opening_mm_required', performedAt: resolvedPerformedAt, canStart: false };
    }
    const actualOpening = parseScaledDecimal(rawOpening, 28);
    const maxExclusive = parseScaledDecimal(rule.maxOpeningMmExclusive, 28);
    if (actualOpening == null || actualOpening <= 0n || maxExclusive == null || actualOpening >= maxExclusive) {
      return { eligible: false, reason: 'max_opening_exceeded', performedAt: resolvedPerformedAt, canStart: false };
    }
  }

  return {
    eligible: true,
    reason: null,
    methodRef: rule.methodRef ?? null,
    performedAt: resolvedPerformedAt,
    canStart: input.beforePhotos !== undefined,
  };
}

/**
 * Preview-only Fast Track evaluation during measurement.
 * Never grants start permission (`canStart: false`); actual start requires signed BEFORE photos with GPS.
 */
export function previewFastTrackEligibilityR4(
  input: Omit<FastTrackEvaluationInput, 'beforePhotos' | 'performedAt'> & { previewAt?: string | null },
): FastTrackEvaluationResult {
  const res = evaluateFastTrackEligibilityR4({
    ...input,
    performedAt: input.previewAt ?? new Date().toISOString(),
  });
  return { ...res, canStart: false };
}

/**
 * Validates every M07 result entry before sending to server.
 */
export function validateM07ResultEntry(entry: M07ResultEntry): void {
  if (!entry.clientResultId?.trim()) {
    throw new Error('validation_error:clientResultId_required');
  }

  if (entry.kind === 'VERIFICATION') {
    const hasOutcome = typeof entry.outcome === 'string' && entry.outcome.trim().length > 0;
    const hasRound = typeof entry.round === 'number' && Number.isSafeInteger(entry.round) && entry.round >= 1;
    if (hasOutcome === hasRound) {
      throw new Error('verification_mode_conflict');
    }
    if (hasOutcome && !['CONFIRMED', 'NO_DEFECT', 'INSUFFICIENT'].includes(entry.outcome ?? '')) {
      throw new Error('validation_error:verification_outcome_invalid');
    }
    if (!entry.verificationTargetId?.trim()) {
      throw new Error('validation_error:verificationTargetId_required');
    }
    const beforeCheck = validateCrewPhotoSet(entry.before ?? [], { requireGps: true });
    if (!beforeCheck.ok) {
      throw new Error(beforeCheck.code ?? 'photo_set_incomplete');
    }
    return;
  }

  if (entry.kind === 'NORMAL') {
    if (typeof entry.round !== 'number' || !Number.isSafeInteger(entry.round) || entry.round < 1) {
      throw new Error('validation_error:normal_round_required');
    }
    if (!entry.defectId?.trim()) {
      throw new Error('validation_error:normal_defectId_required');
    }
    const beforeCheck = validateCrewPhotoSet(entry.before ?? [], { requireGps: true });
    if (!beforeCheck.ok) throw new Error(beforeCheck.code ?? 'photo_set_incomplete');
    const afterCheck = validateCrewPhotoSet(entry.after ?? [], { requireGps: true });
    if (!afterCheck.ok) throw new Error(afterCheck.code ?? 'photo_set_incomplete');
    return;
  }

  if (entry.kind === 'FAST_TRACK') {
    const beforeCheck = validateCrewPhotoSet(entry.before ?? [], { requireGps: true });
    if (!beforeCheck.ok) throw new Error(beforeCheck.code ?? 'photo_set_incomplete');
    const afterCheck = validateCrewPhotoSet(entry.after ?? [], { forbidGps: true });
    if (!afterCheck.ok) throw new Error(afterCheck.code ?? 'photo_set_incomplete');
    if (entry.code === 'POTHOLE' && entry.measurements) {
      const { lengthMm, widthMm, depthMm, volumeM3 } = entry.measurements;
      if (typeof lengthMm === 'number' && typeof widthMm === 'number' && typeof depthMm === 'number') {
        const expected = calculatePotholeVolumeM3(lengthMm, widthMm, depthMm);
        if (volumeM3 !== expected) {
          throw new Error('validation_error:volumeM3_mismatch');
        }
      }
    }
    return;
  }

  if (entry.kind === 'OBSERVATION') {
    const beforeCheck = validateCrewPhotoSet(entry.before ?? [], { requireGps: true });
    if (!beforeCheck.ok) throw new Error(beforeCheck.code ?? 'photo_set_incomplete');
  }
}

/**
 * Extracts exact `requiredResultIds` from M08 progress after verifying both pending arrays are empty.
 */
export function extractRequiredNormalResultIds(progress: M08ProgressResponse): string[] {
  if (progress.pendingDefectIds.length > 0 || progress.pendingVerificationTargetIds.length > 0) {
    throw new Error('package_incomplete');
  }
  return [...progress.requiredResultIds];
}

/**
 * Splits RETRY entries into a new batch with a fresh `batchId` while keeping each entry's `clientResultId`.
 */
export function buildRetryBatchFromReceipts(
  originalBatch: M07ResultBatchRequest,
  receipts: readonly M07Receipt[],
  newBatchId = uuidv4(),
): M07ResultBatchRequest {
  const retryIds = new Set(
    receipts.filter((r) => r.status === 'RETRY').map((r) => r.clientResultId),
  );
  return {
    ...originalBatch,
    batchId: newBatchId,
    entries: originalBatch.entries.filter((e) => retryIds.has(e.clientResultId)),
  };
}

function describeValidationIssues(issues: readonly ProblemDetailsIssue[] | undefined): string | null {
  if (!issues || issues.length === 0) return null;
  const reasons = new Set(
    issues.map((item) => (typeof item.reason === 'string' ? item.reason.trim() : '')).filter(Boolean),
  );
  if (reasons.has('deadline_elapsed')) {
    return 'Nhiệm vụ đã quá thời hạn quy định nên không thể thực hiện thao tác này. Vui lòng tải lại hoặc liên hệ quản lý dự án.';
  }
  if (reasons.has('crew_ineligible')) {
    return 'Tài khoản Đội sửa chữa hiện không đủ điều kiện nhận nhiệm vụ này.';
  }
  if (reasons.has('warranty_expired')) {
    return 'Tuyến đường đã hết thời hạn bảo hành theo quy định.';
  }
  if (reasons.has('geometry_changed')) {
    return 'Dữ liệu tuyến đường đã thay đổi trên máy chủ. Vui lòng tải lại nhiệm vụ.';
  }
  if (reasons.has('route_unavailable')) {
    return 'Tuyến đường của nhiệm vụ hiện không khả dụng.';
  }
  if (reasons.has('route_busy')) {
    return 'Tuyến đường đang được giữ bởi một nhiệm vụ khác.';
  }
  if (reasons.has('policy_incomplete')) {
    return 'Chính sách xử lý nhanh của dự án chưa đầy đủ nên chưa thể thực hiện thao tác này.';
  }
  if (reasons.has('stale_policy')) {
    return 'Phiên bản chính sách xử lý nhanh đã cũ. Vui lòng tải lại nhiệm vụ để cập nhật.';
  }
  if (reasons.has('snapshot_outdated')) {
    return 'Dữ liệu phạm vi nhiệm vụ đã cũ so với máy chủ. Vui lòng tải lại nhiệm vụ.';
  }
  if (reasons.has('out_of_scope')) {
    return 'Hư hỏng hoặc phạm vi được chọn không thuộc tuyến đường của nhiệm vụ.';
  }
  if (reasons.has('not_draft')) {
    return 'Trạng thái nhiệm vụ không còn phù hợp để thực hiện thao tác này. Vui lòng tải lại.';
  }
  return null;
}

export function classifyCrewR4Error(error: unknown): CrewR4ClassifiedError {
  const axErr = error as (AxiosError & { code?: string }) | undefined;
  const status = axErr?.response?.status;
  const parsed = parseProblemDetails(axErr?.response?.data, axErr?.response?.headers);
  const rawMessage = typeof (error as Error | undefined)?.message === 'string' ? (error as Error).message : '';
  const axiosCode = typeof axErr?.code === 'string' ? axErr.code : '';
  const isTimeout =
    status === 408 ||
    axiosCode === 'ECONNABORTED' ||
    axiosCode === 'ETIMEDOUT' ||
    /timeout/i.test(rawMessage);
  const isNetworkError =
    status === undefined &&
    !parsed.code &&
    (axiosCode === 'ERR_NETWORK' ||
      (Boolean(axErr?.isAxiosError) && !axErr?.response) ||
      /network error|failed to fetch|network request failed/i.test(rawMessage));

  const code =
    parsed.code ??
    (status === 503
      ? 'service_unavailable'
      : status === 412
        ? 'concurrency_conflict'
        : status === 428
          ? 'precondition_required'
          : isTimeout
            ? 'request_timeout'
            : isNetworkError
              ? 'network_error'
              : rawMessage || 'crew_r4_request_failed');

  const meta: Pick<CrewR4ClassifiedError, 'issues' | 'fieldErrors' | 'heldByTaskId' | 'heldByTaskCode'> = {
    ...(parsed.issues ? { issues: parsed.issues } : {}),
    ...(parsed.fieldErrors ? { fieldErrors: parsed.fieldErrors } : {}),
    ...(parsed.heldByTaskId ? { heldByTaskId: parsed.heldByTaskId } : {}),
    ...(parsed.heldByTaskCode ? { heldByTaskCode: parsed.heldByTaskCode } : {}),
  };
  const reply = (
    message: string,
    retryable: boolean,
    override?: { status?: number; code?: string },
  ): CrewR4ClassifiedError => ({
    status: override && 'status' in override ? override.status : status,
    code: override?.code ?? code,
    correlationId: parsed.correlationId,
    message,
    retryable,
    ...meta,
  });

  if (['preparation_required', 'preparation_incomplete', 'preparation_invalid',
    'crew_r4_preparation_response_invalid', 'crew_r4_preparation_file_invalid'].includes(code)) {
    return reply('Gói chuẩn bị chưa đầy đủ hoặc không hợp lệ. Vui lòng thử nhận lại để kiểm tra gói.', true);
  }
  if (['crew_r4_response_invalid', 'crew_r4_evidence_url_invalid', 'crew_r4_evidence_empty', 'offline_r4_source_invalid'].includes(code)) {
    return reply('Phản hồi từ máy chủ không hợp lệ hoặc thiếu dữ liệu bắt buộc. Vui lòng tải lại để đối soát trước khi thử lại.', true);
  }
  if (code === 'crew_work_busy') {
    return reply('Thao tác nhiệm vụ đang được xử lý. Vui lòng chờ hoàn tất trước khi thử lại.', true);
  }
  if (code === 'crew_work_draft_changed') {
    return reply('Trạng thái nháp cục bộ vừa thay đổi. Vui lòng tải lại để đối soát trước khi tiếp tục.', true);
  }
  if (status === 503 || code === 'service_unavailable') {
    return reply(
      'Dịch vụ nhiệm vụ tạm thời không khả dụng. Dữ liệu cục bộ vẫn được giữ nguyên, vui lòng thử lại.',
      true,
      { status: status ?? 503, code: parsed.code ?? 'service_unavailable' },
    );
  }
  if (isTimeout) {
    return reply(
      'Yêu cầu vượt quá thời gian chờ. Trạng thái trên máy chủ chưa rõ, vui lòng tải lại để đối soát trước khi thử lại.',
      true,
      { code: parsed.code ?? 'request_timeout' },
    );
  }
  if (isNetworkError) {
    return reply(
      'Không thể kết nối máy chủ. Kiểm tra kết nối mạng rồi tải lại để đối soát trước khi thử lại.',
      true,
      { code: parsed.code ?? 'network_error' },
    );
  }
  if (code === 'assignment_revoked') {
    return reply('Phân công đã bị thu hồi hoặc chuyển sang người khác. Nháp cục bộ vẫn được giữ lại.', false, { status: status ?? 409 });
  }
  if (code === 'already_accepted') {
    return reply('Nhiệm vụ không còn ở trạng thái chờ nhận hoặc đã được tiếp nhận trước đó. Vui lòng tải lại để xem trạng thái mới nhất.', false, { status: status ?? 409 });
  }
  if (code === 'idempotency_conflict') {
    return reply('Yêu cầu bị trùng hoặc xung đột phiên gửi trước đó. Vui lòng tải lại để đối soát trạng thái trên máy chủ.', false, { status: status ?? 409 });
  }
  if (code === 'replacement_accept_only') {
    return reply('Người thay thế chỉ có quyền Nhận nhiệm vụ, không được Từ chối.', false, { status: status ?? 409 });
  }
  if (['crew_results_pending', 'results_missing'].includes(code)) {
    return reply('Còn hồ sơ chưa được đối soát. Mở từng mục để kiểm tra và gửi lại trước khi chốt.', true);
  }
  const incidentErrors: Record<string, [string, boolean]> = {
    crew_incident_open: ['Còn sự cố đang xử lý. Mở mục sự cố để xem bước tiếp theo trước khi chốt.', true],
    crew_incident_result_pending: ['Chưa xác nhận được kết quả sự cố. Làm mới tiến độ để đối soát lệnh đã lưu.', true],
    crew_incident_unavailable: ['Chưa đọc được tiến độ sự cố từ máy chủ. Hồ sơ gốc vẫn được giữ trên thiết bị.', true],
    crew_incident_scope_changed: ['Lần phân công hoặc yêu cầu xác minh đã thay đổi. Mở lại nhiệm vụ để kiểm tra.', false],
    incident_state_conflict: ['Trạng thái sự cố đã thay đổi. Làm mới để kiểm tra yêu cầu xác minh hiện hành.', true],
    incident_source_unavailable: ['Máy chủ chưa xác nhận căn cứ về bộ ảnh trước sửa. Kiểm tra lại nguồn ảnh và phiên tải.', true],
    incident_lock_invalid: ['Chữ ký khóa bộ ảnh trước sửa chưa được xác nhận. Giữ hồ sơ gốc để đối soát.', false],
    incident_location_unverified: ['Chưa xác nhận được điểm cần chụp hiện trạng. Kiểm tra lại thông tin sự cố.', true],
  };
  if (Object.hasOwn(incidentErrors, code)) return reply(...incidentErrors[code]);
  if (code === 'crew_r4_verification_pending') {
    return reply('Máy chủ đang xác minh ảnh. Chọn Tiếp tục kiểm tra để đối soát ảnh và gửi hồ sơ khi ảnh hợp lệ.', true);
  }
  if (code === 'crew_r4_upload_failed' || code === 'crew_r4_file_not_verified') {
    return reply(
      code === 'crew_r4_upload_failed'
        ? 'Máy chủ báo xác minh ảnh thất bại. Ảnh gốc đã ký vẫn được giữ trên máy.'
        : 'Thông tin ảnh xác minh không khớp với ảnh gốc. Hồ sơ được giữ trên máy để đối soát.',
      true,
    );
  }
  if (code === 'crew_r4_upload_completion_conflict' || code === 'crew_r4_upload_completion_pending') {
    return reply(
      'Chưa xác nhận hoàn tất lượt tải ảnh. Chọn Tiếp tục kiểm tra để đối soát các phần ảnh đã tải.',
      true,
      { status: status ?? (code === 'crew_r4_upload_completion_conflict' ? 412 : undefined) },
    );
  }
  if (['crew_capture_admission_mismatch', 'crew_r4_upload_mismatch', 'crew_r4_capture_changed',
    'crew_r4_part_etag_missing', 'crew_r4_part_expired', 'crew_r4_checksum_mismatch'].includes(code)) {
    const messages: Record<string, string> = {
      crew_capture_admission_mismatch: 'Xác nhận tải ảnh từ máy chủ không khớp với ảnh đã ký.',
      crew_r4_upload_mismatch: 'Phiên tải ảnh không khớp hồ sơ đã lưu.',
      crew_r4_capture_changed: 'Ảnh đang gửi không khớp với lệnh tải ảnh đã lưu.',
      crew_r4_part_etag_missing: 'Máy chủ lưu trữ chưa xác nhận một phần ảnh.',
      crew_r4_part_expired: 'Phiên tải phần ảnh đã hết thời hạn. Có thể tiếp tục đối soát.',
      crew_r4_checksum_mismatch: 'Mã kiểm tra ảnh không khớp với bản đã ký.',
    };
    return reply(`${messages[code]} Hồ sơ được giữ trên máy.`, true);
  }
  if (['crew_signed_photo_required', 'crew_signed_photo_receipt_required', 'offline_r4_source_required'].includes(code)) {
    return reply('Chưa xác minh được dữ liệu ngoại tuyến hoặc chữ ký của bộ ảnh. Kiểm tra gói nhiệm vụ và thử lại.', true);
  }
  if (code === 'crew_signed_photo_terminal' || code === 'crew_r4_legacy_batch_unresolved') {
    return reply(
      code === 'crew_signed_photo_terminal'
        ? 'Máy chủ đã từ chối bản ký của ảnh. Ảnh gốc được giữ để đối soát.'
        : 'Chưa tìm thấy biên nhận của đợt gửi cũ. Hồ sơ gốc được giữ để đối soát.',
      false,
    );
  }
  if (['crew_r4_retry_file_check_required', 'file_not_ready'].includes(code)) {
    return reply('Chờ kiểm tra tệp. Hiện chưa có xác nhận lỗi tệp đã được xử lý. Hồ sơ gốc vẫn được giữ để đối soát.', true);
  }
  if (code === 'crew_r4_finish_pending') {
    return reply('Đang chờ đối soát lệnh kết thúc nhiệm vụ. Mở lại bước kết thúc để kiểm tra trạng thái.', false);
  }
  if (code === 'crew_r4_locked_before_unreadable') {
    return reply('Không đọc được ảnh trước sửa đã khóa. Giữ hồ sơ đối soát và báo trưởng nhóm để xử lý.', false);
  }
  const locationMessage = crewR4LocationErrorMessage(code);
  if (locationMessage) return reply(locationMessage, false);
  if (code === 'gps_invalid') {
    return reply('Vị trí GPS của ảnh không hợp lệ hoặc sai số vượt quá 60 m.', false);
  }
  if (code === 'crew_result_rejected') {
    return reply('Máy chủ từ chối hồ sơ. Dữ liệu gốc đã được giữ để đối soát.', false);
  }
  if (code === 'photo_set_incomplete') {
    return reply('Bộ ảnh chưa đủ 3–5 ảnh hợp lệ khác nhau. Vui lòng chụp bổ sung trước khi chốt.', false, { status: status ?? 422 });
  }
  if (code === 'photo_set_locked') {
    return reply('Bộ ảnh đã chốt chỉ được đọc, không thể thêm hoặc thay đổi ảnh.', false, { status: status ?? 409 });
  }
  if (code === 'normal_photo_outside') {
    return reply('Ảnh sau sửa chữa vượt quá 120 m so với vị trí lỗi. Bản nháp được giữ lại nhưng khóa nộp.', false, { status: status ?? 422 });
  }
  if (code === 'policy_mismatch') {
    return reply('Phiên bản chính sách không khớp gói đã ghim. Vui lòng tải lại gói nhiệm vụ.', false, { status: status ?? 409 });
  }
  if (status === 412 || code === 'concurrency_conflict') {
    return reply('Dữ liệu nhiệm vụ đã thay đổi trên máy chủ. Vui lòng tải lại trước khi tiếp tục.', true, { status: status ?? 412, code: parsed.code ?? 'concurrency_conflict' });
  }
  if (code === 'crew_r4_accept_online_only') {
    return reply('Cần có kết nối mạng để nhận nhiệm vụ. Ứng dụng không xếp hàng lệnh nhận ngoại tuyến.', true);
  }
  if (
    code === 'offline_device_invalid_or_revoked' ||
    code === 'offline_device_revocation_requires_online_check'
  ) {
    return reply(
      'Thiết bị đã bị thu hồi hoặc không còn hiệu lực cho dự án này. Liên hệ quản lý để cấp lại đăng ký thiết bị trước khi nhận nhiệm vụ.',
      false,
      { status: status ?? 403 },
    );
  }
  if (
    code === 'BLOCKED_NATIVE' ||
    code === 'KEY_LOSS_RECOVERY_REQUIRED' ||
    code === 'offline_device_key_mismatch' ||
    code === 'offline_device_mismatch'
  ) {
    return reply(
      'Thiết bị chưa hoàn tất đăng ký khóa bảo mật hoặc không khớp danh tính đã đăng ký. Kiểm tra cài đặt thiết bị và thử lại.',
      false,
    );
  }
  if (
    code === 'offline_existing_intent_reconciliation_required' ||
    code === 'offline_registration_reconciliation_required' ||
    code === 'offline_session_recovery_required'
  ) {
    return reply('Cần kết nối mạng để đối soát bản đăng ký thiết bị trên máy chủ trước khi nhận nhiệm vụ.', true);
  }
  if (status === 401 || code === 'unauthenticated' || code === 'offline_session_changed' || code === 'crew_session_invalid') {
    return reply('Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại bằng tài khoản Đội sửa chữa.', false, { status: status ?? 401 });
  }
  if (status === 403 || code === 'access_forbidden') {
    return reply('Tài khoản không có quyền thực hiện thao tác này hoặc thiết bị không thuộc vai trò Đội sửa chữa.', false, { status: status ?? 403 });
  }
  if (status === 404 || code === 'not_found') {
    return reply('Không tìm thấy nhiệm vụ hoặc nhiệm vụ không còn thuộc phạm vi truy cập của bạn.', false, { status: status ?? 404 });
  }
  if (status === 428 || code === 'precondition_required') {
    return reply('Thiếu thông tin phiên bản nhiệm vụ để đồng bộ. Vui lòng tải lại nhiệm vụ.', false, { status: status ?? 428, code: parsed.code ?? 'precondition_required' });
  }
  if (code.startsWith('validation_error:') || (code === 'validation_error' && status === undefined)) {
    return reply('Thông tin nhập hoặc dữ liệu gửi đi chưa hợp lệ. Vui lòng kiểm tra lại trước khi thực hiện.', false);
  }
  if (code === 'validation_error') {
    const issueMessage = describeValidationIssues(parsed.issues);
    if (issueMessage) {
      return reply(issueMessage, false);
    }
    if (status === 400) {
      return reply('Yêu cầu gửi lên máy chủ không hợp lệ. Vui lòng tải lại nhiệm vụ và thử lại.', false);
    }
    return reply(
      'Dữ liệu hoặc điều kiện thực hiện thao tác nhiệm vụ chưa hợp lệ. Vui lòng kiểm tra lại thông tin và tải lại nhiệm vụ trước khi thử lại.',
      false,
    );
  }
  if (status === 422 || ['invalid_scope', 'reason_required', 'invalid_crew'].includes(code)) {
    const issueMessage = describeValidationIssues(parsed.issues);
    return reply(
      issueMessage ?? 'Dữ liệu hoặc điều kiện thực hiện nhiệm vụ chưa hợp lệ. Vui lòng tải lại để kiểm tra.',
      false,
      { status: status ?? 422 },
    );
  }
  if (code === 'route_busy') {
    return reply(describeValidationIssues(parsed.issues) ?? 'Tuyến đường đang được giữ bởi một nhiệm vụ khác.', false, { status: status ?? 409 });
  }
  if (code === 'policy_incomplete') {
    return reply(
      describeValidationIssues(parsed.issues) ?? 'Chính sách xử lý nhanh của dự án chưa đầy đủ nên chưa thể thực hiện thao tác này.',
      false,
      { status: status ?? 409 },
    );
  }
  if (code === 'stale_policy') {
    return reply(
      describeValidationIssues(parsed.issues) ?? 'Phiên bản chính sách xử lý nhanh đã cũ. Vui lòng tải lại nhiệm vụ để cập nhật.',
      false,
      { status: status ?? 409 },
    );
  }
  if (code === 'geometry_version_mismatch') {
    return reply(
      describeValidationIssues(parsed.issues) ?? 'Dữ liệu tuyến đường đã thay đổi trên máy chủ. Vui lòng tải lại nhiệm vụ.',
      false,
      { status: status ?? 409 },
    );
  }
  if (code === 'task_scope_changed') {
    return reply(
      describeValidationIssues(parsed.issues) ?? 'Dữ liệu phạm vi nhiệm vụ đã thay đổi trên máy chủ. Vui lòng tải lại nhiệm vụ.',
      false,
      { status: status ?? 409 },
    );
  }
  if (status === 409) {
    return reply(
      describeValidationIssues(parsed.issues) ?? 'Trạng thái nhiệm vụ trên máy chủ đang xung đột. Vui lòng tải lại để đối soát trước khi tiếp tục.',
      false,
    );
  }
  if (status === 429) {
    return reply('Hệ thống đang giới hạn tần suất yêu cầu. Vui lòng chờ giây lát rồi thử lại.', true);
  }
  if (status !== undefined && status >= 500) {
    return reply('Máy chủ gặp sự cố tạm thời. Dữ liệu cục bộ vẫn được giữ nguyên, vui lòng tải lại để đối soát trước khi thử lại.', true);
  }
  return reply(
    'Không thể hoàn tất thao tác nhiệm vụ. Vui lòng tải lại và thử lại.',
    status === undefined || status === 408 || status === 429 || status >= 500,
  );
}

// ===========================================================================
// HTTP OPERATIONS (M01..M10, M31)
// ===========================================================================

/** M01: GET /api/v1/me/crew-tasks — fails closed on 503 (never returns empty fallback). */
export async function listMyCrewTasksR4(params: { cursor?: string; limit?: number; search?: string } = {}): Promise<M01CrewTaskListResponse> {
  const query: Record<string, string | number> = {};
  if (params.cursor) query.cursor = params.cursor;
  if (params.limit != null) query.limit = params.limit;
  const search = typeof params.search === 'string' ? params.search.trim() : '';
  if (search) query.search = search;
  const response = await apiClient.get<M01CrewTaskListResponse>('/me/crew-tasks', { params: query });
  return response.data;
}

/** M02: GET /api/v1/projects/{projectId}/crew-tasks/{taskId} */
export async function getCrewTaskDetailR4(
  projectId: string,
  taskId: string,
): Promise<CrewR4EtagResult<CrewR4TaskDetail>> {
  const response = await apiClient.get<CrewR4TaskDetail>(`/projects/${projectId}/crew-tasks/${taskId}`);
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M03: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/accept (online-only) */
export async function acceptCrewTaskR4(
  projectId: string,
  taskId: string,
  request: M03AcceptRequest,
  ifMatch: string | null | undefined,
  idempotencyKey = uuidv4(),
  options: { isOnline?: boolean } = {},
): Promise<CrewR4EtagResult<M03AcceptResponse>> {
  if (options.isOnline === false) {
    throw new Error('crew_r4_accept_online_only');
  }
  if (!request.assignmentId?.trim() || !request.deviceId?.trim()) {
    throw new Error('validation_error:assignmentId_and_deviceId_required');
  }
  const strongEtag = requireStrongEtag(ifMatch);
  const config = { skipTransportRetry: true, headers: { 'If-Match': strongEtag, 'Idempotency-Key': idempotencyKey } };
  const response = await apiClient.post<M03AcceptResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/accept`,
    request,
    config,
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M04: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/decline (A-only before accept) */
export async function declineCrewTaskR4(
  projectId: string,
  taskId: string,
  request: M04DeclineRequest,
  ifMatch: string | null | undefined,
  idempotencyKey = uuidv4(),
): Promise<CrewR4EtagResult<M04DeclineResponse>> {
  if (Array.isArray(request.actions) && !request.actions.includes('DECLINE')) {
    throw new Error('replacement_accept_only');
  }
  if (!request.assignmentId?.trim() || !request.reason?.trim()) {
    throw new Error('validation_error:assignmentId_and_reason_required');
  }
  const strongEtag = requireStrongEtag(ifMatch);
  const response = await apiClient.post<M04DeclineResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/decline`,
    { assignmentId: request.assignmentId, reason: request.reason.trim() },
    { headers: { 'If-Match': strongEtag, 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M05: GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/bundle?assignmentId=... */
export async function getCrewTaskBundleR4(
  projectId: string,
  taskId: string,
  assignmentId: string,
  deviceId?: string,
): Promise<CrewR4EtagResult<M05CrewTaskBundleResponse>> {
  if (!assignmentId?.trim()) {
    throw new Error('validation_error:assignmentId_required');
  }
  const response = await apiClient.get<M05CrewTaskBundleResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/bundle`,
    { params: deviceId ? { assignmentId, deviceId } : { assignmentId } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.task?.version),
  };
}

export async function getCrewTaskPreparationR4(projectId: string, taskId: string, assignmentId: string, deviceId: string) {
  const response = await apiClient.get<M05CrewTaskPreparationResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/bundle`,
    { params: { assignmentId, deviceId } },
  );
  return { data: response.data, etag: readEtagHeader(response.headers, response.data?.task?.version) };
}

/** M06: GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/evidence/{fileId} */
export async function getCrewTaskEvidenceRefR4(
  projectId: string,
  taskId: string,
  fileId: string,
  preparationToken?: string,
): Promise<M06EvidenceDownloadResponse> {
  const response = await apiClient.get<M06EvidenceDownloadResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/evidence/${fileId}`,
    preparationToken ? { headers: { 'X-Crew-Preparation': preparationToken } } : undefined,
  );
  return response.data;
}

export function serializeCrewR4ResultBatch(request: M07ResultBatchRequest): M07ResultBatchRequest {
  if (!Array.isArray(request.entries) || request.entries.length === 0) {
    throw new Error('validation_error:entries_required');
  }
  for (const entry of request.entries) {
    validateM07ResultEntry(entry);
  }
  const entries = request.entries.map((entry) => ({
    ...entry, before: entry.before?.map(toWirePhoto), after: entry.after?.map(toWirePhoto),
  }));
  return { ...request, entries };
}

function toWirePhoto({ fileId, captureOriginId, capture, capturedAt }: CrewR4PhotoEvidence) {
  return { fileId, captureOriginId, capture, capturedAt };
}

/** M06 content is a second, authenticated API request. Never forward auth to an arbitrary URL. */
export async function downloadCrewR4EvidenceContent(
  contentUrl: string,
  context: { projectId: string; taskId: string; fileId: string },
): Promise<Uint8Array> {
  return (await fetchCrewR4EvidenceContent(contentUrl, context)).bytes;
}

export async function downloadCrewR4PreparedEvidence(
  contentUrl: string,
  context: { projectId: string; taskId: string; fileId: string },
  preparationToken: string,
): Promise<{ bytes: Uint8Array; receipt: string }> {
  const { bytes, headers } = await fetchCrewR4EvidenceContent(contentUrl, context, preparationToken);
  const receipt = Object.entries(headers).find(([name]) => name.toLowerCase() === 'x-crew-receipt')?.[1];
  if (typeof receipt !== 'string' || !receipt.trim() || bytes.byteLength <= 28) {
    throw Error('crew_r4_preparation_file_invalid');
  }
  return { bytes, receipt };
}

async function fetchCrewR4EvidenceContent(
  contentUrl: string,
  context: { projectId: string; taskId: string; fileId: string },
  preparationToken?: string,
) {
  const { projectId, taskId, fileId } = context;
  const path = `/projects/${projectId}/crew-tasks/${taskId}/evidence/${fileId}/content`;
  let query: string;
  try {
    const base = new URL(API_BASE_URL);
    const url = new URL(contentUrl, base.origin);
    if (url.origin !== base.origin || url.username || url.password || url.hash ||
        url.pathname.toLowerCase() !== (base.pathname.replace(/\/$/, '') + path).toLowerCase() ||
        !url.searchParams.get('proof') || url.searchParams.getAll('proof').length !== 1) throw Error();
    query = url.search;
  } catch {
    throw Error('crew_r4_evidence_url_invalid');
  }
  const response = await apiClient.get<ArrayBuffer>(path + query, {
    responseType: 'arraybuffer', maxRedirects: 0, headers: preparationToken
      ? { Accept: 'application/octet-stream', 'X-Crew-Preparation': preparationToken }
      : { Accept: 'image/*' },
  });
  if (!(response.data instanceof ArrayBuffer) || !response.data.byteLength) throw Error('crew_r4_evidence_empty');
  return { bytes: new Uint8Array(response.data), headers: response.headers };
}

/** M07: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/result-batches */
export async function submitCrewTaskResultBatchR4(
  projectId: string,
  taskId: string,
  request: M07ResultBatchRequest,
  idempotencyKey = uuidv4(),
): Promise<CrewR4EtagResult<M07ResultBatchResponse>> {
  const response = await apiClient.post<M07ResultBatchResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/result-batches`,
    serializeCrewR4ResultBatch(request),
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers),
  };
}

/** M07IncidentReport uses the current task ETag. The caller must persist the key and body before dispatch. */
export async function reportCrewR4Incident(
  projectId: string,
  taskId: string,
  request: M07IncidentReportRequest,
  ifMatch: string | null | undefined,
  idempotencyKey: string,
): Promise<CrewR4EtagResult<CrewR4Incident>> {
  return postCrewR4Incident(`/projects/${projectId}/crew-tasks/${taskId}/incidents`, request, ifMatch, idempotencyKey);
}

/** M07IncidentSubmitVerification uses the incident ETag and the exact photo set for the current attempt. */
export async function submitCrewR4IncidentVerification(
  projectId: string,
  taskId: string,
  incidentId: string,
  request: M07IncidentVerificationRequest,
  ifMatch: string | null | undefined,
  idempotencyKey: string,
): Promise<CrewR4EtagResult<CrewR4Incident>> {
  const validation = validateCrewPhotoSet(request.photos);
  if (!validation.ok) throw Error(validation.code ?? 'photo_set_incomplete');
  const { assignmentId, deviceId, verificationAttemptId, photos } = request;
  return postCrewR4Incident(`/projects/${projectId}/crew-tasks/${taskId}/incidents/${incidentId}/submit-verification`,
    { assignmentId, deviceId, verificationAttemptId, photos: photos.map(toWirePhoto) }, ifMatch, idempotencyKey);
}

async function postCrewR4Incident(
  path: string,
  request: M07IncidentReportRequest | M07IncidentVerificationRequest,
  ifMatch: string | null | undefined,
  idempotencyKey: string,
): Promise<CrewR4EtagResult<CrewR4Incident>> {
  if (!idempotencyKey.trim()) throw Error('precondition_required');
  const response = await apiClient.post<CrewR4Incident>(path, request, {
    headers: { 'If-Match': requireStrongEtag(ifMatch), 'Idempotency-Key': idempotencyKey },
  });
  return { data: response.data, etag: readEtagHeader(response.headers, response.data?.version) };
}

/** M08: GET /api/v1/projects/{projectId}/crew-tasks/{taskId}/progress */
export async function getCrewTaskProgressR4(
  projectId: string,
  taskId: string,
  params: { assignmentId?: string; round?: number; batchId?: string } = {},
): Promise<CrewR4EtagResult<M08ProgressResponse>> {
  const response = await apiClient.get<M08ProgressResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/progress`,
    { params },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M09: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/complete (SURVEY/MEASURE/FIELD only) */
export async function completeCrewTaskR4(
  projectId: string,
  taskId: string,
  request: M09CompleteRequest,
  ifMatch: string | null | undefined,
  idempotencyKey = uuidv4(),
): Promise<CrewR4EtagResult<M09CompleteResponse>> {
  if (request.zeroFindings && request.resultIds.length > 0) {
    throw new Error('validation_error:zero_findings_must_have_empty_resultIds');
  }
  const strongEtag = requireStrongEtag(ifMatch);
  const response = await apiClient.post<M09CompleteResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/complete`,
    request,
    { headers: { 'If-Match': strongEtag, 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M10: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/submit-normal */
export async function submitNormalCrewTaskR4(
  projectId: string,
  taskId: string,
  request: M10SubmitNormalRequest,
  ifMatch: string | null | undefined,
  idempotencyKey = uuidv4(),
  progressSnapshot?: M08ProgressResponse,
): Promise<CrewR4EtagResult<M10SubmitNormalResponse>> {
  if (progressSnapshot) {
    const required = extractRequiredNormalResultIds(progressSnapshot);
    const reqSet = new Set(required);
    const sentSet = new Set(request.resultIds);
    const exactMatch =
      reqSet.size === sentSet.size &&
      request.resultIds.length === required.length &&
      required.every((id) => sentSet.has(id));
    if (!exactMatch) {
      throw new Error('normal_required_results_mismatch');
    }
  }
  const strongEtag = requireStrongEtag(ifMatch);
  const response = await apiClient.post<M10SubmitNormalResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/submit-normal`,
    request,
    { headers: { 'If-Match': strongEtag, 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers, response.data?.version),
  };
}

/** M31: POST /api/v1/projects/{projectId}/crew-tasks/{taskId}/capture-admissions */
export async function createCrewCaptureAdmissionR4(
  projectId: string,
  taskId: string,
  request: M31CaptureAdmissionRequest,
  idempotencyKey = uuidv4(),
): Promise<CrewR4EtagResult<M31CaptureAdmissionResponse>> {
  const response = await apiClient.post<M31CaptureAdmissionResponse>(
    `/projects/${projectId}/crew-tasks/${taskId}/capture-admissions`,
    request,
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
  return {
    data: response.data,
    etag: readEtagHeader(response.headers),
  };
}
