"use strict";

/* MapLibre GL JS renderer for Drone missions and legs (R4 B6 compliant).
   Renders EXACTLY TWO open LineString road edges (left & right offset by widthM / 2 from centerline)
   with smooth render-only width transitions (e.g., 3 m / 4 m / 5 m at 2.600 m & 3.400 m).
   No fill, no closed polygon, no end caps, no approach points. */

let activeDroneMap = null;
let mapLibrePromise = null;
let droneMapMode = "standard"; // "standard" | "satellite"

function attachDroneMapToggle(containerEl, map) {
  const host = containerEl.parentElement;
  if (!host) return;
  host.querySelectorAll(".map-layer-toggle").forEach(n => n.remove());
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "map-layer-toggle";
  const syncBtn = () => {
    const isSat = droneMapMode === "satellite";
    btn.setAttribute("aria-pressed", String(isSat));
    btn.setAttribute("aria-label", isSat ? "Chuyển sang chế độ bản đồ đường phố" : "Chuyển sang chế độ bản đồ vệ tinh");
    btn.innerHTML = `${typeof icon === "function" ? icon("map") : ""}<span>${isSat ? "Bản đồ" : "Vệ tinh"}</span>`;
  };
  syncBtn();
  btn.addEventListener("click", ev => {
    ev.preventDefault();
    ev.stopPropagation();
    droneMapMode = droneMapMode === "satellite" ? "standard" : "satellite";
    const isSat = droneMapMode === "satellite";
    if (map.getLayer("basemap")) map.setLayoutProperty("basemap", "visibility", isSat ? "none" : "visible");
    if (map.getLayer("satellite")) map.setLayoutProperty("satellite", "visibility", isSat ? "visible" : "none");
    syncBtn();
  });
  host.appendChild(btn);
}

function loadMapLibre() {
  if (typeof loadPreviewMapLibre === "function") return loadPreviewMapLibre();
  return (mapLibrePromise ??= import("./lib/maplibre-gl.mjs").then(gl => {
    gl.setWorkerUrl("./lib/maplibre-gl-worker.mjs");
    return gl;
  }));
}

function disposeDroneMap() {
  if (activeDroneMap) {
    try { activeDroneMap.remove(); } catch { /* ignore */ }
    activeDroneMap = null;
  }
}

function routePolylineForMission(mission) {
  /* Synthetic route centerline in WGS84 [lon, lat] around pilot ĐH.05 (Bình Chánh) */
  const base = [
    [-260, -320], [-195, -230], [-120, -170], [-55, -105],
    [-10, -25], [35, 55], [105, 115], [175, 180], [235, 255], [290, 320]
  ];
  const seed = mission.code.charCodeAt(mission.code.length - 1) % 3;
  const shiftLon = seed * 0.0022;
  const shiftLat = seed * 0.0014;
  const scale = (mission.lengthKm || 5) / 5;
  return base.map(([x, y]) => [
    106.568 + shiftLon + (x * scale) / 109350,
    10.742 + shiftLat + (y * scale) / 110610
  ]);
}

function missionSections(mission, totalM) {
  if (Array.isArray(mission.sections) && mission.sections.length) return mission.sections;
  return [{ fromM: 0, toM: totalM, widthM: 4 }];
}

function widthAtChainage(sections, chainageM) {
  /* Smooth render-only width interpolation over +/- 60 m around section transitions (e.g. 2600 m, 3400 m) */
  const halfBlend = 60;
  for (let i = 0; i < sections.length; i++) {
    const cur = sections[i];
    const next = sections[i + 1];
    if (next && Math.abs(chainageM - cur.toM) <= halfBlend) {
      const t = (chainageM - (cur.toM - halfBlend)) / (2 * halfBlend);
      const smooth = t * t * (3 - 2 * t);
      return cur.widthM + (next.widthM - cur.widthM) * smooth;
    }
    if (chainageM >= cur.fromM && chainageM <= cur.toM) return cur.widthM;
  }
  return sections[sections.length - 1]?.widthM || 4;
}

function resampleCenterlineWithMeters(pts, totalM, sampleCount = 96) {
  const refLon = pts[0][0], refLat = pts[0][1];
  const cosLat = Math.cos((refLat * Math.PI) / 180);
  const mPerLon = 111320 * cosLat;
  const mPerLat = 110540;
  const xy = pts.map(([lon, lat]) => [(lon - refLon) * mPerLon, (lat - refLat) * mPerLat]);
  const cum = [0];
  for (let i = 1; i < xy.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
  }
  const geomLen = cum[cum.length - 1] || 1;
  const samples = [];
  for (let s = 0; s <= sampleCount; s++) {
    const ratio = s / sampleCount;
    const dist = ratio * geomLen;
    let i = 0;
    while (i < cum.length - 2 && cum[i + 1] < dist) i++;
    const segLen = Math.max(1e-6, cum[i + 1] - cum[i]);
    const t = (dist - cum[i]) / segLen;
    const x = xy[i][0] + (xy[i + 1][0] - xy[i][0]) * t;
    const y = xy[i][1] + (xy[i + 1][1] - xy[i][1]) * t;
    const dx = xy[i + 1][0] - xy[i][0];
    const dy = xy[i + 1][1] - xy[i][1];
    const len = Math.hypot(dx, dy) || 1;
    /* Unit normal (-ty, tx) pointing left of travel */
    const nx = -dy / len;
    const ny = dx / len;
    samples.push({
      m: ratio * totalM,
      x, y, nx, ny,
      lon: refLon + x / mPerLon,
      lat: refLat + y / mPerLat
    });
  }
  return { samples, refLon, refLat, mPerLon, mPerLat };
}

function buildTwoEdgeLines(mission, minM, maxM, visualExaggeration = 4.5) {
  /* R4 B6 rule: EXACTLY 2 open LineStrings (left & right), offset by widthM / 2 per side.
     Note: At city-scale zoom (9 km), 1.5-2.5 m is ~1 px; visualExaggeration keeps both open edges
     clearly legible on 390 px screen while preserving exact 1.5 : 2.0 : 2.5 proportional ratio! */
  const pts = routePolylineForMission(mission);
  const totalM = Math.max(1, maxM - minM);
  const sections = missionSections(mission, maxM);
  const { samples, refLon, refLat, mPerLon, mPerLat } = resampleCenterlineWithMeters(pts, totalM, 120);

  const left = [];
  const right = [];
  for (const s of samples) {
    const chainageM = minM + s.m;
    const halfW = (widthAtChainage(sections, chainageM) / 2) * visualExaggeration;
    left.push({
      m: chainageM,
      coord: [refLon + (s.x + s.nx * halfW) / mPerLon, refLat + (s.y + s.ny * halfW) / mPerLat]
    });
    right.push({
      m: chainageM,
      coord: [refLon + (s.x - s.nx * halfW) / mPerLon, refLat + (s.y - s.ny * halfW) / mPerLat]
    });
  }
  return { pts, samples, left, right };
}

function sliceEdgeByRange(edgeSamples, fromM, toM) {
  const out = edgeSamples.filter(s => s.m >= fromM && s.m <= toM).map(s => s.coord);
  if (out.length >= 2) return out;
  return edgeSamples.slice(0, 2).map(s => s.coord);
}

function centerlinePointAtM(mission, targetM = 0) {
  const minM = Math.min(...mission.legs.map(l => l.fromM));
  const maxM = Math.max(...mission.legs.map(l => l.toM));
  const totalM = Math.max(1, maxM - minM);
  const pts = routePolylineForMission(mission);
  const { samples } = resampleCenterlineWithMeters(pts, totalM, 120);
  const clamped = Math.max(minM, Math.min(maxM, targetM));
  let best = samples[0];
  let bestDiff = Infinity;
  for (const s of samples) {
    const diff = Math.abs(minM + s.m - clamped);
    if (diff < bestDiff) { bestDiff = diff; best = s; }
  }
  return [best.lon, best.lat];
}

function buildDroneGeoJson(mission, focusLegId = null) {
  const minM = Math.min(...mission.legs.map(l => l.fromM));
  const maxM = Math.max(...mission.legs.map(l => l.toM));
  const { pts, left, right } = buildTwoEdgeLines(mission, minM, maxM);

  /* Exactly 2 open LineStrings for the full route edges (no fill, no closed ring, no end caps) */
  const edgeFeatures = [
    { type: "Feature", properties: { side: "left" }, geometry: { type: "LineString", coordinates: left.map(s => s.coord) } },
    { type: "Feature", properties: { side: "right" }, geometry: { type: "LineString", coordinates: right.map(s => s.coord) } }
  ];

  /* Highlighted leg segments on BOTH open edges (left + right) */
  const legFeatures = [];
  let focusCoords = pts;
  mission.legs.forEach(leg => {
    const isFocused = !focusLegId || focusLegId === leg.legId;
    const lCoords = sliceEdgeByRange(left, leg.fromM, leg.toM);
    const rCoords = sliceEdgeByRange(right, leg.fromM, leg.toM);
    if (focusLegId && focusLegId === leg.legId) focusCoords = [...lCoords, ...rCoords];
    legFeatures.push(
      { type: "Feature", properties: { legId: leg.legId, side: "left", state: leg.state, focused: isFocused ? 1 : 0 }, geometry: { type: "LineString", coordinates: lCoords } },
      { type: "Feature", properties: { legId: leg.legId, side: "right", state: leg.state, focused: isFocused ? 1 : 0 }, geometry: { type: "LineString", coordinates: rCoords } }
    );
  });

  /* Missing intervals highlighted on both edges */
  const gapFeatures = [];
  (mission.missingIntervals || [])
    .filter(iv => !focusLegId || iv.legId === focusLegId)
    .forEach(iv => {
      gapFeatures.push(
        { type: "Feature", properties: { stripId: iv.stripId, side: "left" }, geometry: { type: "LineString", coordinates: sliceEdgeByRange(left, iv.fromM, iv.toM) } },
        { type: "Feature", properties: { stripId: iv.stripId, side: "right" }, geometry: { type: "LineString", coordinates: sliceEdgeByRange(right, iv.fromM, iv.toM) } }
      );
    });

  return { pts, edgeFeatures, legFeatures, gapFeatures, focusCoords };
}

function renderMapFallback(container, mission, focusLeg) {
  const gapText = (mission.missingIntervals || [])
    .filter(iv => !focusLeg || iv.legId === focusLeg.legId)
    .map(iv => `Thiếu ${fmtKm(iv.fromM)} – ${fmtKm(iv.toM)} (${iv.stripId})`)
    .join(" · ");
  container.innerHTML = `<div class="map-fallback">
    ${icon("map")}
    <strong>${focusLeg ? `${fmtKm(focusLeg.fromM)} → ${fmtKm(focusLeg.toM)} · Dải ${focusLeg.stripId}` : mission.routeLabel}</strong>
    <span>${gapText || "Chế độ chữ dự phòng khi WebGL không khả dụng."}</span>
  </div>`;
}

async function mountDroneMap(containerId, mission, focusLegId = null, interactive = false) {
  disposeDroneMap();
  const el = document.getElementById(containerId);
  if (!el) return;
  el.parentElement?.querySelectorAll(".map-layer-toggle").forEach(n => n.remove());
  const focusLeg = focusLegId ? mission.legs.find(l => l.legId === focusLegId) : null;

  if (window.droneState?.simulateWebGLError) {
    renderMapFallback(el, mission, focusLeg);
    return;
  }

  try {
    const gl = await loadMapLibre();
    const cs = getComputedStyle(document.documentElement);
    const canvas = cs.getPropertyValue("--surface-muted").trim() || "#e6e0d7";
    const roadCasing = cs.getPropertyValue("--surface").trim() || "#ffffff";
    const signal = cs.getPropertyValue("--signal").trim() || "#146c35";
    const danger = cs.getPropertyValue("--danger").trim() || "#b41538";
    const warning = cs.getPropertyValue("--warning").trim() || "#9a4106";
    const accent = cs.getPropertyValue("--accent").trim() || "#f97316";
    const info = cs.getPropertyValue("--info").trim() || "#075985";

    const { edgeFeatures, legFeatures, gapFeatures, focusCoords } = buildDroneGeoJson(mission, focusLegId);
    const lons = focusCoords.map(c => c[0]);
    const lats = focusCoords.map(c => c[1]);
    const bounds = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
    const isDark = document.documentElement.dataset.theme === "dark";
    const isSat = droneMapMode === "satellite";

    const map = new gl.Map({
      container: el,
      interactive,
      attributionControl: false,
      style: {
        version: 8,
        sources: {
          osm: {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            attribution: "© OpenStreetMap contributors"
          },
          sat: {
            type: "raster",
            tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
            tileSize: 256,
            maxzoom: 19,
            attribution: "© Esri World Imagery"
          },
          edges: {
            type: "geojson",
            data: { type: "FeatureCollection", features: edgeFeatures }
          },
          legs: {
            type: "geojson",
            data: { type: "FeatureCollection", features: legFeatures }
          },
          gaps: {
            type: "geojson",
            data: { type: "FeatureCollection", features: gapFeatures }
          }
        },
        layers: [
          { id: "bg", type: "background", paint: { "background-color": canvas } },
          {
            id: "basemap",
            type: "raster",
            source: "osm",
            layout: { visibility: isSat ? "none" : "visible" },
            paint: isDark
              ? { "raster-opacity": 0.88, "raster-brightness-max": 0.72, "raster-saturation": -0.25 }
              : { "raster-opacity": 0.94 }
          },
          {
            id: "satellite",
            type: "raster",
            source: "sat",
            layout: { visibility: isSat ? "visible" : "none" },
            paint: { "raster-opacity": 1 }
          },
          {
            id: "edges-casing",
            type: "line",
            source: "edges",
            layout: { "line-cap": "butt", "line-join": "round" },
            paint: { "line-color": roadCasing, "line-width": 5, "line-opacity": 0.88 }
          },
          {
            id: "legs-line",
            type: "line",
            source: "legs",
            layout: { "line-cap": "butt", "line-join": "round" },
            paint: {
              "line-width": ["case", ["==", ["get", "focused"], 1], 3.4, 2],
              "line-opacity": ["case", ["==", ["get", "focused"], 1], 1, 0.3],
              "line-color": [
                "match", ["get", "state"],
                "VERIFIED", signal,
                "NEEDS_SUPPLEMENT", warning,
                "CHECKING", info,
                "LOCAL_DRAFT", warning,
                "UNKNOWN_OUTCOME", warning,
                accent
              ]
            }
          },
          {
            id: "gaps-line",
            type: "line",
            source: "gaps",
            layout: { "line-cap": "butt", "line-join": "round" },
            paint: {
              "line-color": danger,
              "line-width": 4.2,
              "line-dasharray": [1.8, 1.2]
            }
          }
        ]
      }
    });

    activeDroneMap = map;
    attachDroneMapToggle(el, map);
    map.on("load", () => {
      map.fitBounds(bounds, { padding: interactive ? 48 : 34, duration: 0, maxZoom: 15.2 });
    });
    map.on("error", e => {
      if (e?.sourceId === "osm" || e?.sourceId === "sat") return;
      if (activeDroneMap === map) {
        disposeDroneMap();
        renderMapFallback(el, mission, focusLeg);
      }
    });
  } catch {
    renderMapFallback(el, mission, focusLeg);
  }
}
