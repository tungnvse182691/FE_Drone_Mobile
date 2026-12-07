import type { CrewTask, FieldTaskLocationReferences } from '../api/crewApi';
import type { MapMarker } from '../components/map/RoadGuardMapLibre';
import { crewDefectCoordinates } from './crew-map-geometry';

const sourceNames = {
  REPORT: 'Ảnh Reporter',
  AI_DETECTION: 'Nguồn Drone',
  FIELD_OBSERVATION: 'Quan sát hiện trường',
};

export function crewLocationReferenceVersion(references?: FieldTaskLocationReferences | null): string | null {
  return typeof references?.version === 'string' && /^[0-9a-f]{64}$/i.test(references.version) ? references.version : null;
}

/** API-080 data is additive and may contain individual unusable points. */
export function crewLocationReferences(references?: FieldTaskLocationReferences | null) {
  const version = crewLocationReferenceVersion(references);
  const items = version && Array.isArray(references?.items) ? references.items.slice(0, 64).flatMap((item, index) => {
    const point = crewDefectCoordinates(item);
    if (!point || !item || !Object.prototype.hasOwnProperty.call(sourceNames, item.sourceKind) ||
        typeof item.sourceId !== 'string' || !item.sourceId.trim() ||
        !['PHOTO_CAPTURE_REFERENCE', 'DRONE_REFERENCE_NOT_GROUND_LOCATION'].includes(item.positionMeaning)) return [];
    const { sourceKind, positionMeaning, accuracyMeters } = item;
    return [{ ...point, id: `reference-${index}`, label: sourceNames[sourceKind], sourceKind, positionMeaning,
      accuracyMeters: typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters) && accuracyMeters >= 0 ? accuracyMeters : null }];
  }) : [];
  const unavailable = references?.unavailableReason;
  return {
    version,
    items,
    hasMore: references?.hasMore === true,
    notice: unavailable === 'source_not_ready' ? 'GPS nguồn chưa sẵn sàng.'
      : typeof unavailable === 'string' && unavailable ? 'Một số GPS nguồn chưa đọc được.' : null,
  };
}

export function crewTaskLocationMarkers(official: unknown, references?: FieldTaskLocationReferences | null): MapMarker[] {
  const point = crewDefectCoordinates(official);
  const markers: MapMarker[] = point ? [{
    id: 'defect-target', title: 'Vị trí hư hỏng', coordinate: [point.longitude, point.latitude], type: 'defect',
  }] : [];
  const { items } = crewLocationReferences(references);
  const totals = new Map<string, number>();
  const ordinals = new Map<string, number>();
  for (const item of items) totals.set(item.sourceKind, (totals.get(item.sourceKind) ?? 0) + 1);
  for (const item of items) {
    const ordinal = (ordinals.get(item.sourceKind) ?? 0) + 1;
    ordinals.set(item.sourceKind, ordinal);
    const title = (totals.get(item.sourceKind) ?? 0) > 1 ? `${item.label} ${ordinal}` : item.label;
    const accuracyValue = item.accuracyMeters !== null
      ? (item.accuracyMeters >= 10 ? Math.round(item.accuracyMeters) : Math.round(item.accuracyMeters * 10) / 10)
      : null;
    const accuracy = accuracyValue !== null
      ? ` · Sai số ±${accuracyValue} m` : '';
    const meaning = item.positionMeaning === 'DRONE_REFERENCE_NOT_GROUND_LOCATION' || item.sourceKind === 'AI_DETECTION'
      ? 'Tham chiếu Drone, chưa xác minh điểm hư hỏng' : 'GPS ghi nhận từ ảnh';
    markers.push({ id: item.id, title, type: 'survey',
      coordinate: [item.longitude, item.latitude], subtitle: `${meaning}${accuracy}` });
  }
  return markers;
}

/** Presentation only. API-037 omits location; absence there is not a missing GPS fact. */
export function crewTaskLocationLabel(task: CrewTask): string {
  const route = [task.route_code, task.section_name, task.chainage].filter(Boolean).join(' · ');
  const references = crewLocationReferences(task.detail?.locationReferences).items.length;
  if (references && !crewDefectCoordinates(task.coordinates)) return [route, `${references} điểm GPS tham khảo`].filter(Boolean).join(' · ');
  if (route) return route;
  const point = crewDefectCoordinates(task.coordinates);
  if (point) return `${Math.abs(point.latitude).toFixed(6)}° ${point.latitude < 0 ? 'N' : 'B'} · ${Math.abs(point.longitude).toFixed(6)}° ${point.longitude < 0 ? 'T' : 'Đ'}`;
  return task.detail ? 'Chưa có tọa độ dẫn đường' : 'Mở nhiệm vụ để xem vị trí';
}

/** Caller supplies only the cache for its current session/environment. No authority fields are copied. */
export function crewTaskWithCachedLocation(task: CrewTask, cached: CrewTask | null | undefined, actorId: string): CrewTask {
  if (!cached || task.isHistory || cached.isHistory || task.assignmentStatus !== 'ACTIVE' ||
      !task.assignmentId || !task.version || !cached.detail || task.crewId !== actorId || cached.crewId !== actorId ||
      cached.detail.assignedToUserId !== actorId || cached.detail.assignmentId !== task.assignmentId ||
      cached.id !== task.id || cached.projectId !== task.projectId ||
      cached.assignmentId !== task.assignmentId || cached.version !== task.version) return task;
  const coordinates = crewDefectCoordinates(cached.coordinates);
  return coordinates ? { ...task, coordinates } : task;
}
