import type { CrewTask } from '../../api/crewApi';
import type { CrewR4TaskKind, CrewR4TaskSummary } from '../../api/crewTaskR4Api';

export function crewTaskScopeLabel(task: Pick<CrewR4TaskSummary, 'round' | 'defectCount' | 'verificationTargetCount'>) {
  const isCount = (value: number | null | undefined, minimum = 0): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;
  return [
    isCount(task.round, 1) ? `Vòng ${task.round}` : null,
    isCount(task.defectCount) ? `${task.defectCount} lỗi` : null,
    isCount(task.verificationTargetCount) ? `${task.verificationTargetCount} điểm xác minh` : null,
  ].filter(Boolean).join(' · ');
}

/** M01 work kinds describe the assignment, while R4 actions and policy decide eligibility. */
export const CREW_R4_TASK_KINDS = {
  SURVEY: { label: 'Khảo sát tuyến', icon: 'map', background: '#E3EFFF', foreground: '#174EA6' },
  MEASURE: { label: 'Đo kiểm hiện trường', icon: 'straighten', background: '#E3EFFF', foreground: '#174EA6' },
  FIELD: { label: 'Xác minh hiện trường', icon: 'fact-check', background: '#DDF5EC', foreground: '#115E47' },
  NORMAL: { label: 'Sửa chữa theo kế hoạch', icon: 'event-note', background: '#E7EAF0', foreground: '#334155' },
} as const satisfies Record<CrewR4TaskKind, { label: string; icon: string; background: string; foreground: string }>;

export function crewTaskKindPresentation(task: Pick<CrewTask, 'rawMode' | 'title'>) {
  if (task.rawMode === 'MEASURE_ONLY') {
    const kind = CREW_R4_TASK_KINDS.MEASURE;
    return { ...kind, title: kind.label, label: 'Chỉ đo kiểm' };
  }
  if (task.rawMode === 'CONDITIONAL_FT') {
    const label = 'Sửa chữa nhanh có điều kiện';
    return { ...CREW_R4_TASK_KINDS.NORMAL, label, title: label };
  }
  // The M01 list adapter keeps the original kind in rawMode.
  if (Object.prototype.hasOwnProperty.call(CREW_R4_TASK_KINDS, task.rawMode)) {
    const kind = CREW_R4_TASK_KINDS[task.rawMode as CrewR4TaskKind];
    return { ...kind, title: kind.label };
  }
  return {
    title: task.title || 'Nhiệm vụ hiện trường',
    label: 'Chưa xác định loại công việc',
    icon: 'help-outline' as const,
    background: '#F1F3F5',
    foreground: '#424B57',
  };
}
