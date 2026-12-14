"use strict";

/* Local synthetic MapLibre GL JS renderer for Drone missions and legs.
   Shows assigned route, legs by status, and missing coverage intervals.
   No external tile requests, no approach points, graceful fallback when WebGL is disabled. */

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
  /* Synthetic route geometry in WGS84 [lon, lat] around pilot ĐH.05 (Bình Chánh) */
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

function slicePolyline(points, ratioStart, ratioEnd) {
  const n = points.length - 1;
  const interp = r => {
    const clamped = Math.max(0, Math.min(1, r));
    const idx = clamped * n;
    const i = Math.min(n - 1, Math.floor(idx));
    const t = idx - i;
    return [
      points[i][0] + (points[i + 1][0] - points[i][0]) * t,
      points[i][1] + (points[i + 1][1] - points[i][1]) * t
    ];
  };
  const out = [interp(ratioStart)];
  for (let i = 1; i < n; i++) {
    const r = i / n;
    if (r > ratioStart && r < ratioEnd) out.push(points[i]);
  }
  out.push(interp(ratioEnd));
  return out;
}

function buildDroneGeoJson(mission, focusLegId = null) {
  const pts = routePolylineForMission(mission);
  const minM = Math.min(...mission.legs.map(l => l.fromM));
  const maxM = Math.max(...mission.legs.map(l => l.toM));
  const span = Math.max(1, maxM - minM);

  const legFeatures = mission.legs.map(leg => {
    const r0 = (leg.fromM - minM) / span;
    const r1 = (leg.toM - minM) / span;
    const isFocused = !focusLegId || focusLegId === leg.legId;
    return {
      type: "Feature",
      properties: {
        legId: leg.legId,
        order: leg.order,
        state: leg.state,
        focused: isFocused ? 1 : 0
      },
      geometry: { type: "LineString", coordinates: slicePolyline(pts, r0, r1) }
    };
  });

  const gapFeatures = (mission.missingIntervals || [])
    .filter(iv => !focusLegId || iv.legId === focusLegId)
    .map(iv => {
      const r0 = (iv.fromM - minM) / span;
      const r1 = (iv.toM - minM) / span;
      return {
        type: "Feature",
        properties: { stripId: iv.stripId, fromM: iv.fromM, toM: iv.toM },
        geometry: { type: "LineString", coordinates: slicePolyline(pts, r0, r1) }
      };
    });

  const focusCoords = focusLegId
    ? (legFeatures.find(f => f.properties.legId === focusLegId)?.geometry.coordinates || pts)
    : pts;

  return { pts, legFeatures, gapFeatures, focusCoords };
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
  const focusLeg = focusLegId ? mission.legs.find(l => l.legId === focusLegId) : null;

  if (window.droneState?.simulateWebGLError) {
    renderMapFallback(el, mission, focusLeg);
    return;
  }

  try {
    const gl = await loadMapLibre();
    const cs = getComputedStyle(document.documentElement);
    const canvas = cs.getPropertyValue("--surface-muted").trim() || "#e6e0d7";
    const roadBase = cs.getPropertyValue("--surface").trim() || "#ffffff";
    const signal = cs.getPropertyValue("--signal").trim() || "#146c35";
    const danger = cs.getPropertyValue("--danger").trim() || "#b41538";
    const warning = cs.getPropertyValue("--warning").trim() || "#9a4106";
    const accent = cs.getPropertyValue("--accent").trim() || "#f97316";
    const info = cs.getPropertyValue("--info").trim() || "#075985";

    const { pts, legFeatures, gapFeatures, focusCoords } = buildDroneGeoJson(mission, focusLegId);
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
          baseRoute: {
            type: "geojson",
            data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts } }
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
            id: "route-casing",
            type: "line",
            source: "baseRoute",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": roadBase, "line-width": 14, "line-opacity": 0.9 }
          },
          {
            id: "legs-line",
            type: "line",
            source: "legs",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-width": ["case", ["==", ["get", "focused"], 1], 7, 4],
              "line-opacity": ["case", ["==", ["get", "focused"], 1], 1, 0.35],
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
              "line-width": 9,
              "line-dasharray": [1.6, 1.2]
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
