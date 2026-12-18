/**
 * droneB6Geometry.ts — Hình học hai mép đường mở (open two-edge LineStrings) cho Drone Operator B6.
 *
 * Quy tắc SHARED-RULES §5 & MOBILE.md:
 * - Đầu vào WGS84 [kinh độ, vĩ độ], chuyển sang mặt phẳng cục bộ theo mét, dựng pháp tuyến
 *   dịch trái/phải mỗi bên `widthM / 2`, rồi chuyển lại về WGS84 [kinh độ, vĩ độ].
 * - Luôn tạo đúng 2 LineString mở (không fill, không đóng vòng, không bịt đầu).
 * - Nội suy mượt vùng chuyển tiếp bề rộng chỉ để render; giữ nguyên `fromM`, `toM`, `stripId`, `geometryVersion`.
 * - Dẫn đường ngoài tới điểm nội suy trên tim tuyến tại `fromM` của chặng (chỉ UI, không có `accessPoint`).
 */

export type Wgs84Coord = [number, number]; // [lon, lat]

export interface DroneRouteSectionGeometry {
  sectionId?: string;
  fromM: number;
  toM: number;
  widthM: number;
}

export interface DroneRouteGeometryInput {
  routeId?: string;
  geometryVersion?: string;
  centerline: Wgs84Coord[];
  sections: DroneRouteSectionGeometry[];
}

export interface DroneLegRange {
  legId: string;
  fromM: number;
  toM: number;
  stripId: string;
  parentLegId?: string | null;
}

const MISSION_POSITIONS = ['LEFT_EDGE', 'LEFT_LANE', 'CENTER', 'RIGHT_LANE', 'RIGHT_EDGE'];

export function droneB6PositionLabel(stripId: string): string {
  switch (stripId) {
    case 'LEFT_EDGE': return 'Mép trái';
    case 'LEFT_LANE': return 'Làn trái';
    case 'CENTER': return 'Giữa đường';
    case 'RIGHT_LANE': return 'Làn phải';
    case 'RIGHT_EDGE': return 'Mép phải';
    default: return 'Vị trí chưa xác định';
  }
}

export function groupDroneB6Legs(legs: readonly DroneLegRange[], planMode?: string | null): DroneLegRange[][] {
  if (planMode !== 'MISSION_POSITIONS') return legs.map(leg => [leg]);

  const rank = (leg: DroneLegRange) => {
    const index = MISSION_POSITIONS.indexOf(leg.stripId);
    return index < 0 ? MISSION_POSITIONS.length : index;
  };
  const ordered = [...legs].sort((a, b) => a.fromM - b.fromM || a.toM - b.toM || rank(a) - rank(b));
  const children = new Map<string, DroneLegRange[]>();
  const groups = new Map<string, DroneLegRange[]>();
  const placed = new Set<DroneLegRange>();
  for (const leg of ordered) {
    if (!leg.parentLegId) continue;
    const siblings = children.get(leg.parentLegId) ?? [];
    siblings.push(leg);
    children.set(leg.parentLegId, siblings);
  }
  const append = (leg: DroneLegRange, group: DroneLegRange[]) => {
    if (placed.has(leg)) return;
    placed.add(leg);
    group.push(leg);
    for (const child of children.get(leg.legId) ?? []) append(child, group);
  };
  for (const leg of ordered) {
    if (leg.parentLegId) continue;
    const key = `${leg.fromM}:${leg.toM}`;
    const group = groups.get(key) ?? [];
    append(leg, group);
    groups.set(key, group);
  }
  return [...groups.values(), ...legs.filter(leg => !placed.has(leg)).map(leg => [leg])];
}

export interface DroneMissingInterval {
  stripId: string;
  fromM: number;
  toM: number;
}

export interface DroneTwoEdgeGeometryResult {
  edgeLines: [Wgs84Coord[], Wgs84Coord[]] | [];
  highlightLines: [Wgs84Coord[], Wgs84Coord[]] | [];
  gapLines: Wgs84Coord[][];
  center: Wgs84Coord | null;
  totalLengthM: number;
}

export interface LegNavigationTarget {
  legId: string;
  fromM: number;
  coordinate: Wgs84Coord;
  googleMapsUrl: string;
}

interface MetricPoint {
  x: number;
  y: number;
}

const METERS_PER_DEG_LAT = 111132;
const METERS_PER_DEG_LON_AT_EQUATOR = 111320;

function isValidCoord(c: unknown): c is Wgs84Coord {
  return (
    Array.isArray(c) &&
    c.length === 2 &&
    typeof c[0] === 'number' &&
    typeof c[1] === 'number' &&
    Number.isFinite(c[0]) &&
    Number.isFinite(c[1]) &&
    Math.abs(c[0]) <= 180 &&
    Math.abs(c[1]) <= 90
  );
}

function createProjection(centerline: Wgs84Coord[]) {
  const valid = centerline.filter(isValidCoord);
  const refLon = valid.reduce((sum, p) => sum + p[0], 0) / valid.length;
  const refLat = valid.reduce((sum, p) => sum + p[1], 0) / valid.length;
  const metersPerDegLon = METERS_PER_DEG_LON_AT_EQUATOR * Math.cos((refLat * Math.PI) / 180);

  return {
    toMetric(coord: Wgs84Coord): MetricPoint {
      return {
        x: (coord[0] - refLon) * metersPerDegLon,
        y: (coord[1] - refLat) * METERS_PER_DEG_LAT,
      };
    },
    toWgs84(pt: MetricPoint): Wgs84Coord {
      return [
        refLon + pt.x / metersPerDegLon,
        refLat + pt.y / METERS_PER_DEG_LAT,
      ];
    },
  };
}

function buildCumulativeDistances(points: MetricPoint[]): number[] {
  const dists = [0];
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    dists.push(dists[i - 1] + Math.hypot(dx, dy));
  }
  return dists;
}

function interpolateMetricOnPolyline(
  points: MetricPoint[],
  cumDists: number[],
  distanceM: number,
): { point: MetricPoint; tangent: MetricPoint } {
  const totalDist = cumDists[cumDists.length - 1] || 0;
  const clamped = Math.max(0, Math.min(totalDist, distanceM));

  let segIdx = 0;
  for (let i = 0; i < cumDists.length - 1; i++) {
    if (clamped <= cumDists[i + 1] || i === cumDists.length - 2) {
      segIdx = i;
      break;
    }
  }

  const p0 = points[segIdx];
  const p1 = points[segIdx + 1];
  const d0 = cumDists[segIdx];
  const d1 = cumDists[segIdx + 1];
  const segLen = d1 - d0;

  if (segLen <= 1e-9) {
    return { point: { ...p0 }, tangent: { x: 1, y: 0 } };
  }

  const ratio = (clamped - d0) / segLen;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy) || 1;

  return {
    point: {
      x: p0.x + dx * ratio,
      y: p0.y + dy * ratio,
    },
    tangent: {
      x: dx / len,
      y: dy / len,
    },
  };
}

function sortSections(sections: DroneRouteSectionGeometry[]): DroneRouteSectionGeometry[] {
  return [...sections]
    .filter(
      (s) =>
        s &&
        Number.isFinite(s.fromM) &&
        Number.isFinite(s.toM) &&
        s.toM > s.fromM &&
        Number.isFinite(s.widthM) &&
        s.widthM > 0,
    )
    .sort((a, b) => a.fromM - b.fromM);
}

function transitionHalfWindow(sections: DroneRouteSectionGeometry[]): number {
  if (sections.length <= 1) return 0;
  let minLen = Infinity;
  for (const s of sections) {
    minLen = Math.min(minLen, s.toM - s.fromM);
  }
  if (!Number.isFinite(minLen) || minLen <= 0) return 0;
  // Render-only smooth width transition window: strictly small enough so section interiors stay exact.
  return Math.min(15, minLen * 0.08);
}

function widthAtChainage(sections: DroneRouteSectionGeometry[], chainageM: number, halfWin: number): number {
  if (sections.length === 0) return 4;
  if (sections.length === 1) return sections[0].widthM;

  // Check boundary transitions between adjacent sections first.
  if (halfWin > 0) {
    for (let i = 0; i < sections.length - 1; i++) {
      const leftSec = sections[i];
      const rightSec = sections[i + 1];
      const boundary = leftSec.toM;
      if (Math.abs(boundary - rightSec.fromM) <= 1e-6) {
        const start = boundary - halfWin;
        const end = boundary + halfWin;
        if (chainageM >= start && chainageM <= end) {
          const t = (chainageM - start) / (end - start);
          return leftSec.widthM + (rightSec.widthM - leftSec.widthM) * t;
        }
      }
    }
  }

  for (const sec of sections) {
    if (chainageM >= sec.fromM && chainageM <= sec.toM) {
      return sec.widthM;
    }
  }
  return chainageM < sections[0].fromM ? sections[0].widthM : sections[sections.length - 1].widthM;
}

function collectSampleChainages(
  fromM: number,
  toM: number,
  totalLengthM: number,
  vertexChainages: number[],
  sections: DroneRouteSectionGeometry[],
  halfWin: number,
): number[] {
  const clampedFrom = Math.max(0, Math.min(totalLengthM, fromM));
  const clampedTo = Math.max(0, Math.min(totalLengthM, toM));
  if (clampedTo <= clampedFrom) return [];

  const raw: number[] = [clampedFrom, clampedTo];

  for (const vc of vertexChainages) {
    if (vc > clampedFrom && vc < clampedTo) raw.push(vc);
  }

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const candidates = [sec.fromM, sec.toM];
    if (halfWin > 0 && i < sections.length - 1) {
      const b = sec.toM;
      candidates.push(b - halfWin, b - halfWin * 0.5, b, b + halfWin * 0.5, b + halfWin);
    }
    for (const c of candidates) {
      if (c > clampedFrom && c < clampedTo) raw.push(c);
    }
  }

  // Ensure at least 4 sample points across any range so curves/edges remain smooth and open.
  const span = clampedTo - clampedFrom;
  const minSteps = Math.max(4, Math.min(40, Math.ceil(span / Math.max(1, totalLengthM / 24))));
  for (let i = 1; i < minSteps; i++) {
    raw.push(clampedFrom + (span * i) / minSteps);
  }

  raw.sort((a, b) => a - b);
  const deduped: number[] = [];
  for (const m of raw) {
    if (deduped.length === 0 || m - deduped[deduped.length - 1] > 1e-6) {
      deduped.push(m);
    }
  }
  return deduped;
}

function sampleRangeEdges(
  metricPoints: MetricPoint[],
  cumDists: number[],
  proj: ReturnType<typeof createProjection>,
  sections: DroneRouteSectionGeometry[],
  halfWin: number,
  totalChainageM: number,
  fromM: number,
  toM: number,
): [Wgs84Coord[], Wgs84Coord[]] | null {
  const polylineLen = cumDists[cumDists.length - 1] || 0;
  if (polylineLen <= 1e-6 || totalChainageM <= 1e-6) return null;

  const vertexChainages = cumDists.map((d) => (d / polylineLen) * totalChainageM);
  const samples = collectSampleChainages(fromM, toM, totalChainageM, vertexChainages, sections, halfWin);
  if (samples.length < 2) return null;

  const left: Wgs84Coord[] = [];
  const right: Wgs84Coord[] = [];

  for (const chainageM of samples) {
    const distM = (chainageM / totalChainageM) * polylineLen;
    const { point, tangent } = interpolateMetricOnPolyline(metricPoints, cumDists, distM);
    const halfW = widthAtChainage(sections, chainageM, halfWin) / 2;

    // Left normal = (-ty, tx); Right normal = (ty, -tx).
    const leftMetric: MetricPoint = {
      x: point.x - tangent.y * halfW,
      y: point.y + tangent.x * halfW,
    };
    const rightMetric: MetricPoint = {
      x: point.x + tangent.y * halfW,
      y: point.y - tangent.x * halfW,
    };

    left.push(proj.toWgs84(leftMetric));
    right.push(proj.toWgs84(rightMetric));
  }

  return [left, right];
}

/**
 * Sample exact left/right edge WGS84 points and centerline point at a given chainage (meters).
 */
export function sampleEdgePairAtChainage(
  route: DroneRouteGeometryInput,
  chainageM: number,
): { center: Wgs84Coord; left: Wgs84Coord; right: Wgs84Coord; halfWidthM: number } {
  const valid = route.centerline.filter(isValidCoord);
  if (valid.length < 2) {
    throw new Error('drone_centerline_invalid');
  }
  const proj = createProjection(valid);
  const metricPoints = valid.map((c) => proj.toMetric(c));
  const cumDists = buildCumulativeDistances(metricPoints);
  const polylineLen = cumDists[cumDists.length - 1] || 0;
  const sections = sortSections(route.sections);
  const totalChainageM = sections.length > 0 ? sections[sections.length - 1].toM : polylineLen;
  const halfWin = transitionHalfWindow(sections);

  const clamped = Math.max(0, Math.min(totalChainageM, chainageM));
  const distM = totalChainageM > 0 ? (clamped / totalChainageM) * polylineLen : 0;
  const { point, tangent } = interpolateMetricOnPolyline(metricPoints, cumDists, distM);
  const halfWidthM = widthAtChainage(sections, clamped, halfWin) / 2;

  return {
    center: proj.toWgs84(point),
    left: proj.toWgs84({ x: point.x - tangent.y * halfWidthM, y: point.y + tangent.x * halfWidthM }),
    right: proj.toWgs84({ x: point.x + tangent.y * halfWidthM, y: point.y - tangent.x * halfWidthM }),
    halfWidthM,
  };
}

/**
 * Build exactly 2 open LineStrings for the full corridor edges, optional selected-leg highlight
 * (2 open LineStrings), and optional missing-interval gap lines (2 open LineStrings per gap).
 */
export function buildDroneTwoEdgeGeometry(
  route: DroneRouteGeometryInput,
  options: {
    selectedLeg?: DroneLegRange | null;
    missingIntervals?: DroneMissingInterval[];
  } = {},
): DroneTwoEdgeGeometryResult {
  const valid = route.centerline.filter(isValidCoord);
  if (valid.length < 2) {
    return { edgeLines: [], highlightLines: [], gapLines: [], center: null, totalLengthM: 0 };
  }

  const proj = createProjection(valid);
  const metricPoints = valid.map((c) => proj.toMetric(c));
  const cumDists = buildCumulativeDistances(metricPoints);
  const polylineLen = cumDists[cumDists.length - 1] || 0;
  const sections = sortSections(route.sections);
  const totalLengthM = sections.length > 0 ? sections[sections.length - 1].toM : polylineLen;
  const halfWin = transitionHalfWindow(sections);

  const edgeLines =
    sampleRangeEdges(metricPoints, cumDists, proj, sections, halfWin, totalLengthM, 0, totalLengthM) ?? [];

  let highlightLines: [Wgs84Coord[], Wgs84Coord[]] | [] = [];
  if (options.selectedLeg && options.selectedLeg.toM > options.selectedLeg.fromM) {
    highlightLines =
      sampleRangeEdges(
        metricPoints,
        cumDists,
        proj,
        sections,
        halfWin,
        totalLengthM,
        options.selectedLeg.fromM,
        options.selectedLeg.toM,
      ) ?? [];
  }

  const gapLines: Wgs84Coord[][] = [];
  for (const interval of options.missingIntervals ?? []) {
    if (interval && Number.isFinite(interval.fromM) && Number.isFinite(interval.toM) && interval.toM > interval.fromM) {
      const pair = sampleRangeEdges(
        metricPoints,
        cumDists,
        proj,
        sections,
        halfWin,
        totalLengthM,
        interval.fromM,
        interval.toM,
      );
      if (pair) {
        gapLines.push(pair[0], pair[1]);
      }
    }
  }

  const centerTargetM = options.selectedLeg
    ? (options.selectedLeg.fromM + options.selectedLeg.toM) / 2
    : totalLengthM / 2;
  const centerDistM = totalLengthM > 0 ? (centerTargetM / totalLengthM) * polylineLen : 0;
  const { point: centerMetric } = interpolateMetricOnPolyline(metricPoints, cumDists, centerDistM);

  return {
    edgeLines,
    highlightLines,
    gapLines,
    center: proj.toWgs84(centerMetric),
    totalLengthM,
  };
}

/**
 * Interpolate a point on the route centerline at the leg's `fromM` for external Google Maps navigation.
 * UI-only helper — Drone B6 has NO `accessPoint` field.
 */
export function buildLegNavigationTarget(
  centerline: Wgs84Coord[],
  leg: DroneLegRange,
  totalRouteLengthM?: number,
): LegNavigationTarget | null {
  const valid = centerline.filter(isValidCoord);
  if (valid.length < 2 || !Number.isFinite(leg.fromM) || leg.fromM < 0) return null;

  const proj = createProjection(valid);
  const metricPoints = valid.map((c) => proj.toMetric(c));
  const cumDists = buildCumulativeDistances(metricPoints);
  const polylineLen = cumDists[cumDists.length - 1] || 0;
  if (polylineLen <= 1e-6) return null;

  const refTotal = totalRouteLengthM && totalRouteLengthM > 0 ? totalRouteLengthM : polylineLen;
  const distM = Math.max(0, Math.min(polylineLen, (leg.fromM / refTotal) * polylineLen));
  const { point } = interpolateMetricOnPolyline(metricPoints, cumDists, distM);
  const coordinate = proj.toWgs84(point);
  const [lon, lat] = coordinate;

  return {
    legId: leg.legId,
    fromM: leg.fromM,
    coordinate,
    googleMapsUrl: `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lon.toFixed(6)}`,
  };
}

/**
 * Readable text summary when WebGL or map tiles fail (D-08).
 */
export function droneB6StripLabel(stripId: string): string {
  switch (stripId) {
    case 'LEFT_EDGE': return 'Dải mép trái';
    case 'LEFT_LANE': return 'Dải làn trái';
    case 'CENTER': return 'Dải giữa';
    case 'RIGHT_LANE': return 'Dải làn phải';
    case 'RIGHT_EDGE': return 'Dải mép phải';
    default: return 'Dải chưa xác định';
  }
}

export function buildDroneMapFallbackSummary(input: {
  legs: DroneLegRange[];
  selectedLegId?: string | null;
  missingIntervals?: DroneMissingInterval[] | null;
}): string {
  const parts: string[] = [];
  const selected = input.legs.find((l) => l.legId === input.selectedLegId) ?? input.legs[0];
  if (selected) {
    parts.push(`Chặng đang chọn: ${droneB6StripLabel(selected.stripId)} (${selected.fromM}–${selected.toM} m)`);
  }
  if (input.legs.length > 0) {
    parts.push(`Tổng ${input.legs.length} chặng bay`);
  }
  if (input.missingIntervals == null) {
    parts.push('Chưa đọc được kết quả độ phủ');
  } else if (input.missingIntervals.length > 0) {
    const gapText = input.missingIntervals.map((g) => `${droneB6StripLabel(g.stripId)}: ${g.fromM}–${g.toM} m`).join(', ');
    parts.push(`Khoảng thiếu độ phủ: ${gapText}`);
  } else {
    parts.push('Chưa ghi nhận khoảng thiếu độ phủ');
  }
  return parts.join(' • ');
}
