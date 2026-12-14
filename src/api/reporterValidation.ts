/** BE uses trimmed UTF-16 string length for both Reporter operations. */
export function reportDescriptionError(value: string): string | null {
  const length = value.trim().length;
  return length >= 1 && length <= 1000 ? null : 'Mô tả phải từ 1 đến 1.000 ký tự sau khi bỏ khoảng trắng đầu và cuối.';
}

export const REPORTER_CAPTURE_POLICY = 'CAMERA_FIRST_GPS_V1' as const;
export const REPORTER_MAX_PHOTOS = 2;
export const REPORTER_GPS_ACCURACY_MIN_METERS = 0;
export const REPORTER_GPS_ACCURACY_MAX_METERS = 60;

const ZERO_COORD_EPSILON = 1e-6;

export interface PrimaryLocationLike {
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
}

export interface PrimaryEvidenceLike {
  fileId?: string | null;
  captureRole?: 'PRIMARY' | 'SECONDARY';
  locationSource?: string | null;
  location?: PrimaryLocationLike | null;
  photoLocation?: PrimaryLocationLike | null;
}

export function isValidPrimaryCaptureAccuracy(accuracyMeters: unknown): accuracyMeters is number {
  return (
    typeof accuracyMeters === 'number' &&
    Number.isFinite(accuracyMeters) &&
    accuracyMeters >= REPORTER_GPS_ACCURACY_MIN_METERS &&
    accuracyMeters <= REPORTER_GPS_ACCURACY_MAX_METERS
  );
}

function hasValidPrimaryCoordinates(loc: PrimaryLocationLike | null | undefined): boolean {
  if (!loc) return false;
  const { latitude, longitude } = loc;
  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return false;
  }
  // Reject Null Island (0, 0) GPS garbage
  if (Math.abs(latitude) < ZERO_COORD_EPSILON && Math.abs(longitude) < ZERO_COORD_EPSILON) {
    return false;
  }
  return true;
}

/**
 * Shared single-source-of-truth validator for Reporter primary photo (evidence[0]).
 * Mirrors BE `EvidenceCaptureMetadata.IsReporterPin` & `ReporterReportService.cs:20-29`:
 * - locationSource === 'CAPTURE' (rejects UNKNOWN, EXIF, MANUAL, missing)
 * - valid finite coordinates (rejects missing, NaN, out-of-range, Null Island)
 * - finite accuracyMeters in [0, 60] (rejects 60.0001, 150, negative, NaN, null, undefined)
 */
export function validatePrimaryCaptureEvidence(
  primary: PrimaryEvidenceLike | null | undefined,
): string | null {
  if (!primary) {
    return 'Cần chụp ảnh chính tại hiện trường (GPS từ 0 đến 60 m).';
  }
  if (primary.locationSource !== 'CAPTURE') {
    return 'Ảnh đầu tiên bắt buộc chụp trực tiếp tại hiện trường (CAPTURE) có GPS từ 0 đến 60 m. Vui lòng chụp lại ảnh chính.';
  }
  const loc = primary.location ?? primary.photoLocation;
  if (!hasValidPrimaryCoordinates(loc)) {
    return 'Ảnh đầu tiên thiếu tọa độ GPS hợp lệ. Vui lòng chụp lại ảnh chính tại hiện trường.';
  }
  if (!isValidPrimaryCaptureAccuracy(loc?.accuracyMeters)) {
    return 'Sai số GPS của ảnh đầu tiên phải nằm trong khoảng 0 đến 60 m. Vui lòng chụp lại ảnh chính.';
  }
  return null;
}

/**
 * Shared validator for wire `evidence[]` right before POST /api/v1/reports (M11)
 * or W09 supplement (M14). Never enforces Crew's 3-5 photo rule.
 */
export function validatePrimaryEvidenceList(
  evidence: readonly PrimaryEvidenceLike[] | null | undefined,
): string | null {
  if (!Array.isArray(evidence) || evidence.length === 0) {
    return 'Cần ít nhất một ảnh hiện trường cho phản ánh.';
  }
  const primary = evidence[0];
  if (!primary?.fileId) {
    return 'Ảnh đầu tiên thiếu mã tệp đã xác minh.';
  }
  return validatePrimaryCaptureEvidence(primary);
}

/** Local admission for new capture rounds; enforces primary CAPTURE 0–60m GPS on submit by default. */
export function reporterCaptureError(
  photos: readonly PrimaryEvidenceLike[],
  submitting = false,
  options?: { requirePrimaryGps?: boolean },
): string | null {
  const requirePrimaryGps = options?.requirePrimaryGps ?? true;
  if (photos.length > REPORTER_MAX_PHOTOS) return 'Mỗi lượt chỉ chụp tối đa 2 ảnh.';
  if (submitting && (!photos.length || !photos.some(p => p.captureRole === 'PRIMARY'))) {
    return 'Chụp ảnh chính để gửi; GPS chỉ được lấy cùng ảnh chính.';
  }
  if (photos.some(p => p.captureRole !== 'PRIMARY' && p.captureRole !== 'SECONDARY') || new Set(photos.map(p => p.captureRole)).size !== photos.length) {
    return 'Chỉ dùng ảnh chụp camera trong lượt này.';
  }
  if (photos.some(p => p.captureRole === 'PRIMARY' && ((p.locationSource !== 'CAPTURE' && p.locationSource !== 'UNKNOWN') || p.photoLocation === undefined || (p.locationSource === 'UNKNOWN') !== (p.photoLocation === null)))) {
    return 'Giữ đúng vị trí gốc của ảnh chính.';
  }
  if (photos.some(p => p.captureRole === 'SECONDARY' && (p.photoLocation !== null || p.locationSource !== 'UNKNOWN'))) {
    return 'Ảnh phụ không được dùng vị trí của ảnh khác.';
  }
  if (submitting && requirePrimaryGps) {
    const primary = photos[0];
    if (primary?.captureRole !== 'PRIMARY') {
      return 'Ảnh đầu tiên phải là ảnh chính có GPS hợp lệ (0 đến 60 m). Vui lòng chụp lại ảnh chính.';
    }
    const primaryErr = validatePrimaryCaptureEvidence(primary);
    if (primaryErr) return primaryErr;
  }
  return null;
}
