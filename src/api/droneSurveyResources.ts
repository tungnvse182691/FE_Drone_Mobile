import { rememberSurveyWork } from './operatorOfflineCache';
import { apiClient } from './client';
import type { listOperatorSurveyTasksReal } from './droneApi';

type ReadAuthority = Parameters<typeof listOperatorSurveyTasksReal>[0];
export type SurveyResource = ReadAuthority & { projectId: string; taskId: string; signal: AbortSignal };
type Point = [number, number];

type Page<T> = { items: T[]; nextCursor: string | null };
type DatasetEntry = { id: string; surveyTaskId: string; versionNo: number; submittedAt: string | null; integrityStatus: string };
type GeometryRef = { routeVersionId: string; segmentSetId: string; segmentIds: string[] };
export type BandScope = GeometryRef & { targetBand: 'SURFACE' | 'LEFT_EDGE' | 'RIGHT_EDGE' };
type WorkPackage = {
  schemaVersion: string;
  task: { id: string; projectId: string; operatorId: string; version: string; scope: BandScope[] };
  scopeVersion: string;
  geometryRefs: GeometryRef[];
  accessPoint?: { point?: { longitude: number; latitude: number } };
};
type GeometryPackage = {
  projectId: string;
  route: { routeVersionId: string; projectId: string };
  segmentSet: {
    id: string;
    routeVersionId: string;
    segments: { id: string; sequence: number; wgs84Geometry?: { type: string; coordinates: unknown[] } }[];
  };
};
type Dataset = {
  id: string; surveyTaskId: string; projectId: string; dataVersionId: string; version: string;
  submittedAt: string | null; scope: BandScope[];
};
type Coverage = {
  datasetId: string;
  assessmentId?: string | null;
  items: { scope: BandScope; overallCoverage: 'PASS' | 'FAIL' | 'UNKNOWN' }[];
};
type EligibleDrone = { id: string; serialNo: string };

const uuid = (value: unknown): value is string => typeof value === 'string' &&
  /^(?!00000000-0000-0000-0000-000000000000$)[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const sameId = (value: unknown, expected: string) => uuid(value) && value.toLowerCase() === expected.toLowerCase();
const geometryKey = (ref: GeometryRef) => `${ref.routeVersionId.toLowerCase()}:${ref.segmentSetId.toLowerCase()}`;
const validTimestamp = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));

function assertScope(scope: SurveyResource) {
  if (!scope.isCurrent() || scope.signal.aborted) throw new Error('survey_resource_superseded');
  if (!uuid(scope.actorId) || !uuid(scope.projectId) || !uuid(scope.taskId)) throw new Error('survey_resource_scope');
}

async function read<T>(scope: SurveyResource, url: string, params?: object): Promise<T> {
  assertScope(scope);
  const response = await apiClient.get<T>(url, { params, signal: scope.signal }).finally(() => assertScope(scope));
  return response.data;
}

function validRef(ref: GeometryRef) {
  return uuid(ref?.routeVersionId) && uuid(ref.segmentSetId) && Array.isArray(ref.segmentIds) &&
    ref.segmentIds.length > 0 && ref.segmentIds.every(uuid);
}

function validBand(band: BandScope) {
  return validRef(band) && ['SURFACE', 'LEFT_EDGE', 'RIGHT_EDGE'].includes(band.targetBand);
}

function scopedSegments(scopes: BandScope[]) {
  return new Set(scopes.flatMap(scope => segmentKeys(scope)));
}

function segmentKeys(scope: BandScope) {
  return scope.segmentIds.map(id => `${geometryKey(scope)}:${scope.targetBand}:${id.toLowerCase()}`);
}

async function readPage<T>(scope: SurveyResource, resource: 'datasets' | 'eligible-drones', cursor?: string | null) {
  const page = await read<Page<T>>(scope, `/survey-tasks/${scope.taskId}/${resource}`, { limit: 25, cursor: cursor ?? undefined });
  if (!Array.isArray(page?.items) || (page.nextCursor !== null && (typeof page.nextCursor !== 'string' || !page.nextCursor))) {
    throw new Error('survey_resource_page');
  }
  return page;
}

export async function readSurveyDatasetPage(scope: SurveyResource, cursor?: string | null) {
  const page = await readPage<DatasetEntry>(scope, 'datasets', cursor);
  if (page.items.some(item => !uuid(item?.id) || !sameId(item.surveyTaskId, scope.taskId) ||
      (item.submittedAt !== null && !validTimestamp(item.submittedAt)))) throw new Error('survey_dataset_scope');
  return page;
}

export async function readEligibleSurveyDrones(scope: SurveyResource, cursor?: string | null) {
  const page = await readPage<EligibleDrone>(scope, 'eligible-drones', cursor);
  if (page.items.some(item => !uuid(item?.id) || typeof item.serialNo !== 'string' || !item.serialNo.trim())) {
    throw new Error('survey_eligible_drones_invalid');
  }
  return page;
}

export async function readSurveyDatasetCoverage(scope: SurveyResource, datasetId: string) {
  if (!uuid(datasetId)) throw new Error('survey_dataset_scope');
  const dataset = await read<Dataset>(scope, `/datasets/${datasetId}`);
  if (!sameId(dataset?.id, datasetId) || !sameId(dataset.surveyTaskId, scope.taskId) ||
      !sameId(dataset.projectId, scope.projectId) || !uuid(dataset.dataVersionId) ||
      !Array.isArray(dataset.scope) || !dataset.scope.length || !dataset.scope.every(validBand)) {
    throw new Error('survey_dataset_scope');
  }
  const assigned = scopedSegments(dataset.scope);
  const coverage = await read<Coverage>(scope, `/datasets/${datasetId}/coverage`);
  if (!sameId(coverage?.datasetId, datasetId) || !Array.isArray(coverage.items) ||
      (coverage.assessmentId != null && !uuid(coverage.assessmentId)) ||
      coverage.items.some(item => !item || !validBand(item.scope) || !['PASS', 'FAIL', 'UNKNOWN'].includes(item.overallCoverage) ||
        segmentKeys(item.scope).some(key => !assigned.has(key)))) {
    throw new Error('survey_coverage_scope');
  }
  return { dataset, coverage };
}

export async function readSurveyWorkPackage(scope: SurveyResource) {
  const current = () => scope.isCurrent() && !scope.signal.aborted;
  const work = await read<WorkPackage>(scope, `/survey-tasks/${scope.taskId}/work-package`).catch(async error => {
    if ([401, 403, 404].includes(error?.response?.status) && current()) {
      await rememberSurveyWork(scope.actorId, scope.projectId, scope.taskId, null, current).catch(() => {});
    }
    throw error;
  });
  if (work?.schemaVersion !== 'anh01.survey-work.v1' || !sameId(work.task?.id, scope.taskId) ||
      !sameId(work.task.projectId, scope.projectId) || !sameId(work.task.operatorId, scope.actorId) ||
      !work.scopeVersion || work.scopeVersion !== work.task.version ||
      !Array.isArray(work.task.scope) || !work.task.scope.every(validBand) ||
      !Array.isArray(work.geometryRefs) || !work.geometryRefs.every(validRef)) throw new Error('survey_work_scope');
  for (const ref of work.geometryRefs) {
    const assigned = new Set(work.task.scope.filter(band => geometryKey(band) === geometryKey(ref))
      .flatMap(band => band.segmentIds.map(id => id.toLowerCase())));
    if (ref.segmentIds.some(id => !assigned.has(id.toLowerCase()))) throw new Error('survey_geometry_scope');
  }
  await rememberSurveyWork(scope.actorId, scope.projectId, scope.taskId, projectSurveyWork(work), current).catch(() => {});
  assertScope(scope);
  return work;
}

function validPoint(point: unknown): point is Point {
  return Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
    Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90;
}

/** Display-only fields from an already authorized work package. */
export function projectSurveyWork(work: WorkPackage) {
  const point = work.accessPoint?.point;
  const coordinate = point ? [point.longitude, point.latitude] : null;
  return {
    projectId: work.task.projectId, taskId: work.task.id,
    bands: [...new Set(work.task.scope.map(band => band.targetBand))],
    segmentCount: work.geometryRefs.reduce((count, ref) => count + ref.segmentIds.length, 0),
    access: validPoint(coordinate) ? coordinate : null,
  };
}

export async function readSurveyMap(scope: SurveyResource) {
  const work = await readSurveyWorkPackage(scope);
  // Restrict drawings to the intersection of the work package refs and assigned scope.
  const segments = [];
  for (const ref of work.geometryRefs) {
    const geometry = await read<GeometryPackage>(scope, `/projects/${scope.projectId}/geometry-package`, {
      routeVersionId: ref.routeVersionId, segmentSetId: ref.segmentSetId,
    });
    if (!sameId(geometry?.projectId, scope.projectId) || !sameId(geometry.route?.projectId, scope.projectId) ||
        !sameId(geometry.route.routeVersionId, ref.routeVersionId) || !sameId(geometry.segmentSet?.id, ref.segmentSetId) ||
        !sameId(geometry.segmentSet?.routeVersionId, ref.routeVersionId) || !Array.isArray(geometry.segmentSet.segments)) {
      throw new Error('survey_geometry_scope');
    }
    for (const id of ref.segmentIds) {
      const segment = geometry.segmentSet.segments.find(item => sameId(item?.id, id));
      const shape = segment?.wgs84Geometry;
      if (segment && Number.isInteger(segment.sequence) && shape?.type === 'LineString' &&
          Array.isArray(shape.coordinates) && shape.coordinates.length > 1 && shape.coordinates.every(validPoint)) {
        segments.push({ key: `${geometryKey(ref)}:${id}`, sequence: segment.sequence, coordinates: shape.coordinates });
      }
    }
  }
  const display = projectSurveyWork(work);
  return {
    segments,
    accessPoint: display.access,
    missingGeometry: segments.length < display.segmentCount,
  };
}
