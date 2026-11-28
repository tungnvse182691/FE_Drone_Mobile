export interface CrewEvidenceCoordinates {
  longitude: number;
  latitude: number;
  accuracyMeters: number | null;
  source: string | null;
  acquiredAt: string | null;
}

type CaptureCoordinates = Pick<CrewEvidenceCoordinates, 'longitude' | 'latitude'> &
  Partial<Omit<CrewEvidenceCoordinates, 'longitude' | 'latitude'>>;

/** Only map metadata stored for this capture. Older drafts can lack provenance. */
export function toCrewEvidenceCoordinates(
  coordinates: CaptureCoordinates | null | undefined,
): CrewEvidenceCoordinates | undefined {
  if (!coordinates) return undefined;
  const { longitude, latitude, accuracyMeters, source, acquiredAt } = coordinates;
  if (!Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
      !Number.isFinite(latitude) || Math.abs(latitude) > 90) return undefined;
  const acquisition = typeof acquiredAt === 'string' ? Date.parse(acquiredAt) : NaN;
  return {
    longitude: longitude === 0 ? 0 : longitude,
    latitude: latitude === 0 ? 0 : latitude,
    accuracyMeters: typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters) && accuracyMeters >= 0
      ? accuracyMeters === 0 ? 0 : accuracyMeters : null,
    source: typeof source === 'string' && source.length > 0 && source.length <= 120 ? source : null,
    acquiredAt: Number.isFinite(acquisition) ? new Date(acquisition).toISOString() : null,
  };
}

export function crewEvidenceGpsFields(coordinates: CaptureCoordinates | null | undefined) {
  const gps = toCrewEvidenceCoordinates(coordinates);
  return gps ? { coordinates: gps } : {};
}

export function sameCrewEvidenceCoordinates(
  expected: CrewEvidenceCoordinates | null | undefined,
  actual: CrewEvidenceCoordinates | null | undefined,
): boolean {
  if (!expected || !actual) return expected == null && actual == null;
  return expected.longitude === actual.longitude && expected.latitude === actual.latitude &&
    (expected.accuracyMeters ?? null) === (actual.accuracyMeters ?? null) &&
    (expected.source ?? null) === (actual.source ?? null) &&
    (expected.acquiredAt == null ? actual.acquiredAt == null :
      actual.acquiredAt != null && Date.parse(expected.acquiredAt) === Date.parse(actual.acquiredAt));
}
