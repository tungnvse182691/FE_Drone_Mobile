import {
  getDroneB6LegClip,
  type DroneMissionCoverageM19,
  type DroneMissionDetailM16,
  type DroneSupplementAction,
} from './droneB6Api';

const WRITABLE_MISSIONS = new Set([
  'IN_PROGRESS', 'ACCEPTED', 'NEEDS_SUPPLEMENT', 'SUPPLEMENT_REQUIRED', 'COVERAGE_GAP',
]);
const REPLACEABLE_CLIPS = new Set(['SUPPLEMENT_REQUIRED', 'NEEDS_SUPPLEMENT', 'NEEDS_REPLACEMENT', 'GPS_GAP', 'REJECTED', 'FAILED']);

export function normalizeDroneSupplementAction(action: DroneSupplementAction | 'REPLACE_TELEMETRY'): DroneSupplementAction;
export function normalizeDroneSupplementAction(action: string): string;
export function normalizeDroneSupplementAction(action: string): string {
  return action === 'REPLACE_TELEMETRY' ? 'REPLACE_VIDEO' : action;
}

export function getDroneB6LegUpload(
  mission: DroneMissionDetailM16,
  legId: string,
  coverage: DroneMissionCoverageM19 | null,
): {
  action: DroneSupplementAction | '';
  replacesClipId?: string;
} | null {
  const leg = mission.legs.find((item) => item.legId === legId);
  if (
    !leg || !WRITABLE_MISSIONS.has(mission.state.toUpperCase()) || coverage?.complete ||
    !mission.uploadTargetId || !mission.route.geometryVersion
  ) return null;

  const clip = getDroneB6LegClip(mission, legId);
  const checkedClip = coverage?.legs.find((item) => item.legId === legId);
  const supplement = mission.supplements.find((item) => item.legId === legId);
  const action = supplement ? normalizeDroneSupplementAction(supplement.action) : '';

  if (action === 'REPLACE_VIDEO') {
    if (
      !clip?.clipId || supplement?.replacesClipId !== clip.clipId ||
      (checkedClip && checkedClip.clipId !== clip.clipId) ||
      !REPLACEABLE_CLIPS.has((checkedClip?.state ?? clip.state).toUpperCase())
    ) return null;

    return { action, replacesClipId: clip.clipId };
  }

  // A refilm of a missing interval goes on its child leg and preserves the parent clip.
  if (clip || checkedClip || (action === 'PARTIAL_REFILM' && !leg.parentLegId)) return null;
  return { action };
}

const GPS_REASONS = new Set(['NO_SUBTITLE_STREAM', 'UNSUPPORTED_STREAM', 'INVALID_TELEMETRY', 'TELEMETRY_AMBIGUOUS', 'GPS_COVERAGE_GAP']);

export function describeDroneB6Clip(state?: string, reason?: string | null): { label: string; message?: string } {
  const status = state?.toUpperCase();
  switch (status) {
    case 'VERIFIED':
    case 'ACCEPTED':
    case 'PASSED':
      return { label: 'Clip đã qua kiểm tra' };
    case 'CHECKING':
    case 'PENDING':
    case 'VALIDATING':
      return { label: 'Đang kiểm tra GPS' };
    case 'SYSTEM_RETRY':
      return { label: 'Đang chờ hệ thống kiểm tra lại GPS', message: 'Video đã được giữ trên máy chủ.' };
    case 'SYSTEM_ERROR':
      return { label: 'Hệ thống chưa kiểm tra được GPS', message: 'Video đã được giữ trên máy chủ. Hãy kiểm tra lại kết quả sau.' };
    case 'GPS_GAP':
    case 'SUPPLEMENT_REQUIRED':
    case 'NEEDS_SUPPLEMENT':
    case 'NEEDS_REPLACEMENT':
    case 'REJECTED':
    case 'FAILED':
      return {
        label: 'Cần bổ sung',
        message: status === 'GPS_GAP' || (reason && GPS_REASONS.has(reason))
          ? 'Video thiếu GPS hợp lệ. Khi PM yêu cầu thay, hãy chọn một MP4 gốc có GPS hoặc quay lại chặng.'
          : undefined,
      };
    default:
      return { label: 'Chưa có clip' };
  }
}
