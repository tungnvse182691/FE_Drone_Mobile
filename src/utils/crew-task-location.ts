import type { CrewTask } from '../api/crewApi';
import { crewDefectCoordinates } from './crew-map-geometry';

/** Presentation only. API-037 omits location; absence there is not a missing GPS fact. */
export function crewTaskLocationLabel(task: CrewTask): string {
  const route = [task.route_code, task.section_name, task.chainage].filter(Boolean).join(' · ');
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
