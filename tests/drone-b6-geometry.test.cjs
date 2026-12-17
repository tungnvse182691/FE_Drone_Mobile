'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./helpers/roadfe-screen.cjs');

// Approximate haversine distance in meters between two [lon, lat] WGS84 coordinates.
function haversineMeters(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Straight eastbound centerline of length L meters starting at [106.7, 10.77].
function eastCenterline(lengthM) {
  const lat = 10.77;
  const lon0 = 106.7;
  const metersPerDegLon = 111320 * Math.cos((lat * Math.PI) / 180);
  const lon1 = lon0 + lengthM / metersPerDegLon;
  return [
    [lon0, lat],
    [lon1, lat],
  ];
}

// Minimum perpendicular distance from a point [lon, lat] to a constant-lat centerline at lat0.
function offsetFromEastCenterlineMeters(pt, lat0 = 10.77) {
  return Math.abs(pt[1] - lat0) * 111132;
}

// B6 22m live fixture: 4 sections (lengths 3 / 4 / 5 / 10 m, widths 5 / 7 / 6 / 8 m).
const B6_22M_ROUTE = {
  routeId: 'e44db559-4149-5258-9b2b-467c0c284e3a',
  geometryVersion: 'g-b6-22m',
  centerline: eastCenterline(22),
  sections: [
    { sectionId: 'sec-1', fromM: 0, toM: 3, widthM: 5 },
    { sectionId: 'sec-2', fromM: 3, toM: 7, widthM: 7 },
    { sectionId: 'sec-3', fromM: 7, toM: 12, widthM: 6 },
    { sectionId: 'sec-4', fromM: 12, toM: 22, widthM: 8 },
  ],
};

// H-M05 9km route: 3 sections (0-2600 / 2600-3400 / 3400-9000 m, widths 3 / 4 / 5 m).
const HM05_9KM_ROUTE = {
  routeId: '70000000-0000-4000-8000-000000000002',
  geometryVersion: 'g1',
  centerline: eastCenterline(9000),
  sections: [
    { sectionId: 'hm05-1', fromM: 0, toM: 2600, widthM: 3 },
    { sectionId: 'hm05-2', fromM: 2600, toM: 3400, widthM: 4 },
    { sectionId: 'hm05-3', fromM: 3400, toM: 9000, widthM: 5 },
  ],
};

test('D-03a / H-M05: 22m B6 fixture renders exactly 2 open LineStrings with 2.5/3.5/3/4 m half-width offsets (no fill, no closed polygon, no end caps)', () => {
  const geo = harness().load('src/api/droneB6Geometry.ts');
  const result = geo.buildDroneTwoEdgeGeometry(B6_22M_ROUTE, {
    selectedLeg: { legId: 'L1', fromM: 0, toM: 10, stripId: 'A' },
    missingIntervals: [{ stripId: 'A', fromM: 16, toM: 17 }],
  });

  // Exactly 2 open edge LineStrings (left & right), never closed, never a polygon.
  assert.equal(result.edgeLines.length, 2);
  for (const line of result.edgeLines) {
    assert.ok(line.length >= 4, 'edge line must have sampled points');
    const first = line[0];
    const last = line[line.length - 1];
    assert.ok(haversineMeters(first, last) > 15, 'edge line must remain open (not closed loop)');
    assert.notDeepEqual(first, last, 'first and last coordinates must not close a ring');
  }
  // Left and right edges stay on opposite sides of the centerline (no end caps connecting them).
  const leftAvgLat = result.edgeLines[0].reduce((s, p) => s + p[1], 0) / result.edgeLines[0].length;
  const rightAvgLat = result.edgeLines[1].reduce((s, p) => s + p[1], 0) / result.edgeLines[1].length;
  assert.ok(leftAvgLat > 10.77, 'left edge should be north of eastbound centerline');
  assert.ok(rightAvgLat < 10.77, 'right edge should be south of eastbound centerline');

  // Verify half-width offsets in the stable middle of each 22m section: 2.5 / 3.5 / 3 / 4 m.
  const expectedOffsets = [
    { chainageM: 1.5, halfWidthM: 2.5 },
    { chainageM: 5.0, halfWidthM: 3.5 },
    { chainageM: 9.5, halfWidthM: 3.0 },
    { chainageM: 17.0, halfWidthM: 4.0 },
  ];
  for (const { chainageM, halfWidthM } of expectedOffsets) {
    const pair = geo.sampleEdgePairAtChainage(B6_22M_ROUTE, chainageM);
    const leftDist = offsetFromEastCenterlineMeters(pair.left);
    const rightDist = offsetFromEastCenterlineMeters(pair.right);
    assert.ok(Math.abs(leftDist - halfWidthM) < 0.15, `left offset at ${chainageM}m expected ${halfWidthM}m, got ${leftDist.toFixed(3)}m`);
    assert.ok(Math.abs(rightDist - halfWidthM) < 0.15, `right offset at ${chainageM}m expected ${halfWidthM}m, got ${rightDist.toFixed(3)}m`);
  }

  // Highlight for L1 [0, 10] spans 2 open lines covering ~10m (crossing 3 sections: 0-3, 3-7, 7-10).
  assert.equal(result.highlightLines.length, 2);
  for (const hl of result.highlightLines) {
    const spanM = haversineMeters(hl[0], hl[hl.length - 1]);
    assert.ok(spanM >= 9.5 && spanM <= 11.5, `L1 highlight span should be ~10m, got ${spanM.toFixed(2)}m`);
  }

  // Missing interval [16, 17] produces gapLines (2 open edge gap segments).
  assert.equal(result.gapLines.length, 2);
  for (const gl of result.gapLines) {
    const spanM = haversineMeters(gl[0], gl[gl.length - 1]);
    assert.ok(spanM >= 0.8 && spanM <= 1.5, `16-17m gap span should be ~1m, got ${spanM.toFixed(2)}m`);
  }
});

test('D-03b / H-M05: 9km H-M05 route renders 2 open LineStrings with 1.5/2/2.5 m half-width offsets and leg 2 highlight [3000, 6000]', () => {
  const geo = harness().load('src/api/droneB6Geometry.ts');
  const leg2 = { legId: 'leg-2', fromM: 3000, toM: 6000, stripId: 'A' };
  const result = geo.buildDroneTwoEdgeGeometry(HM05_9KM_ROUTE, { selectedLeg: leg2 });

  assert.equal(result.edgeLines.length, 2);
  assert.equal(result.highlightLines.length, 2);
  assert.equal(result.gapLines.length, 0);

  // Verify stable section half-widths: 1.5 m (0-2600), 2.0 m (2600-3400), 2.5 m (3400-9000).
  for (const { chainageM, halfWidthM } of [
    { chainageM: 1000, halfWidthM: 1.5 },
    { chainageM: 3000, halfWidthM: 2.0 },
    { chainageM: 6000, halfWidthM: 2.5 },
  ]) {
    const pair = geo.sampleEdgePairAtChainage(HM05_9KM_ROUTE, chainageM);
    const leftDist = offsetFromEastCenterlineMeters(pair.left);
    const rightDist = offsetFromEastCenterlineMeters(pair.right);
    assert.ok(Math.abs(leftDist - halfWidthM) < 0.15, `9km left offset at ${chainageM}m expected ${halfWidthM}m, got ${leftDist.toFixed(3)}m`);
    assert.ok(Math.abs(rightDist - halfWidthM) < 0.15, `9km right offset at ${chainageM}m expected ${halfWidthM}m, got ${rightDist.toFixed(3)}m`);
  }

  // Leg 2 [3000, 6000] highlight spans ~3000m and crosses the 3400m width transition (2m -> 2.5m).
  for (const hl of result.highlightLines) {
    const spanM = haversineMeters(hl[0], hl[hl.length - 1]);
    assert.ok(spanM >= 2980 && spanM <= 3020, `Leg 2 highlight should span ~3000m, got ${spanM.toFixed(1)}m`);
  }
});

test('D-03c / H-M05: navigation helper interpolates centerline at leg fromM (UI-only, zero accessPoint)', () => {
  const geo = harness().load('src/api/droneB6Geometry.ts');
  const nav = geo.buildLegNavigationTarget(HM05_9KM_ROUTE.centerline, { legId: 'leg-2', fromM: 3000, toM: 6000, stripId: 'A' });
  assert.ok(nav);
  assert.equal(nav.fromM, 3000);
  const distFromStart = haversineMeters(HM05_9KM_ROUTE.centerline[0], nav.coordinate);
  assert.ok(Math.abs(distFromStart - 3000) < 20, `Expected ~3000m from start, got ${distFromStart.toFixed(1)}m`);
  assert.match(nav.googleMapsUrl, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/);
  assert.equal('accessPoint' in nav, false);
});

test('D-08: fallbackSummary remains readable with chainage, legs, and missing intervals when WebGL/tiles fail', () => {
  const geo = harness().load('src/api/droneB6Geometry.ts');
  const summary = geo.buildDroneMapFallbackSummary({
    legs: [
      { legId: 'L1', fromM: 0, toM: 10, stripId: 'LEFT_LANE' },
      { legId: 'L2', fromM: 10, toM: 15, stripId: 'A' },
    ],
    selectedLegId: 'L1',
    missingIntervals: [{ stripId: 'RIGHT_EDGE', fromM: 16, toM: 17 }],
  });
  assert.match(summary, /0–10 m|0-10 m/);
  assert.match(summary, /16–17 m|16-17 m/);
  assert.match(summary, /Dải làn trái/);
  assert.match(summary, /Dải mép phải/);
  assert.doesNotMatch(summary, /LEFT_LANE|RIGHT_EDGE/);
});
