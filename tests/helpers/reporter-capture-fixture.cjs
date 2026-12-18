// Explicit synthetic camera metadata for store/protocol tests; no native claim.
const DEFAULT_CAPTURE_GPS = { latitude: 10.77, longitude: 106.7, accuracyMeters: 12 };

exports.DEFAULT_CAPTURE_GPS = DEFAULT_CAPTURE_GPS;

// Opt-in fixture for an unassigned Report with a successful, empty W09 read.
exports.voluntarySupplementReads = (reportId, { report, etag = '"v1"' } = {}) => ({
  getOwnReportReal: async () => ({ report: { id: reportId, evidence: [], routingStatus: 'UNASSIGNED', ...report }, etag }),
  getReporterProgressReal: async () => ({ reportId, supplementRequest: null, items: [], completed: 0, total: 0, complete: false }),
});

exports.validCaptureGpsMock = (fix = { latitude: 10.77, longitude: 106.7, accuracy: 12 }) => ({
  Accuracy: { High: 4, Balanced: 3 },
  getForegroundPermissionsAsync: async () => ({ status: 'granted' }),
  requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
  watchPositionAsync: async (_, fn) => {
    fn({ timestamp: Date.now(), coords: fix });
    return { remove() {} };
  },
});

exports.cameraDraftFixture = (input) => {
  const effectiveCoords = input.preserveNullCoords ? (input.coords ?? null) : (input.coords ?? DEFAULT_CAPTURE_GPS);
  return {
    ...input,
    coords: effectiveCoords,
    capturePolicy: 'CAMERA_FIRST_GPS_V1',
    photos: input.photos.map((p, index) => ({
      ...p,
      captureRole: p.captureRole ?? (index === 0 ? 'PRIMARY' : 'SECONDARY'),
      photoLocation:
        p.photoLocation === undefined
          ? (index === 0 ? effectiveCoords : null)
          : p.photoLocation,
      locationSource:
        p.locationSource ?? (index === 0 && effectiveCoords ? 'CAPTURE' : 'UNKNOWN'),
    })),
  };
};
