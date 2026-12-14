"use strict";

/* Local synthetic MapLibre GL JS renderer for Reporter's own GPS defect locations.
   Displays captured evidence[0] coordinates [lon, lat] and accuracy circle (0-60 m). */

let activeReporterMap = null;
let rptMapLibrePromise = null;

function loadReporterMapLibre() {
  if (typeof loadPreviewMapLibre === "function") return loadPreviewMapLibre();
  return (rptMapLibrePromise ??= import("./lib/maplibre-gl.mjs").then(gl => {
    gl.setWorkerUrl("./lib/maplibre-gl-worker.mjs");
    return gl;
  }));
}

function disposeReporterMap() {
  if (activeReporterMap) {
    try { activeReporterMap.remove(); } catch { /* ignore */ }
    activeReporterMap = null;
  }
}

function circleGeoJson(center, radiusM) {
  const [lon, lat] = center;
  const ring = Array.from({ length: 49 }, (_, i) => {
    const a = (2 * Math.PI * (i % 48)) / 48;
    return [lon + (radiusM * Math.cos(a)) / 109350, lat + (radiusM * Math.sin(a)) / 110610];
  });
  return { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }] };
}

async function mountReporterMap(containerId, reports, focusReportId = null, interactive = false, onSelect = null) {
  disposeReporterMap();
  const el = document.getElementById(containerId);
  if (!el) return;

  const valid = reports.filter(r => Array.isArray(r.location) && r.location.length === 2);
  if (!valid.length) {
    el.innerHTML = `<div class="map-fallback">${RG.icon("map")}<strong>Chưa có tọa độ GPS</strong></div>`;
    return;
  }

  try {
    const gl = await loadReporterMapLibre();
    const cs = getComputedStyle(document.documentElement);
    const canvas = cs.getPropertyValue("--surface-muted").trim() || "#e6e0d7";
    const roadBase = cs.getPropertyValue("--surface").trim() || "#ffffff";
    const accent = cs.getPropertyValue("--accent").trim() || "#f97316";
    const info = cs.getPropertyValue("--info").trim() || "#075985";

    const roadLine = [
      [106.5645, 10.7372], [106.5675, 10.7399], [106.5702, 10.7426],
      [106.5728, 10.7461], [106.5756, 10.7490]
    ];
    const focusRep = focusReportId ? valid.find(r => r.id === focusReportId) : null;
    const accuracyData = focusRep && focusRep.evidence[0]?.accuracyMeters
      ? circleGeoJson(focusRep.location, focusRep.evidence[0].accuracyMeters)
      : { type: "FeatureCollection", features: [] };

    const map = new gl.Map({
      container: el,
      interactive,
      attributionControl: false,
      style: {
        version: 8,
        sources: {
          road: { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: roadLine } } },
          accRing: { type: "geojson", data: accuracyData }
        },
        layers: [
          { id: "bg", type: "background", paint: { "background-color": canvas } },
          { id: "road-casing", type: "line", source: "road", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": roadBase, "line-width": 14, "line-opacity": 0.9 } },
          { id: "road-line", type: "line", source: "road", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": accent, "line-width": 4, "line-opacity": 0.55 } },
          { id: "acc-fill", type: "fill", source: "accRing", paint: { "fill-color": info, "fill-opacity": 0.16 } },
          { id: "acc-stroke", type: "line", source: "accRing", paint: { "line-color": info, "line-width": 1.8 } }
        ]
      }
    });

    activeReporterMap = map;
    map.on("load", () => {
      valid.forEach((r, idx) => {
        const pin = document.createElement("button");
        pin.type = "button";
        pin.className = "rpt-pin";
        pin.textContent = String(idx + 1);
        pin.setAttribute("aria-label", `${r.code} · ${r.title}`);
        pin.setAttribute("aria-pressed", String(focusReportId === r.id));
        if (interactive && typeof onSelect === "function") {
          pin.addEventListener("click", ev => { ev.stopPropagation(); onSelect(r.id); });
        }
        new gl.Marker({ element: pin }).setLngLat(r.location).addTo(map);
      });

      if (focusRep) {
        map.jumpTo({ center: focusRep.location, zoom: 16.2 });
      } else if (valid.length === 1) {
        map.jumpTo({ center: valid[0].location, zoom: 15.8 });
      } else {
        const lons = valid.map(r => r.location[0]);
        const lats = valid.map(r => r.location[1]);
        map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 52, duration: 0, maxZoom: 15.4 });
      }
    });
  } catch {
    el.innerHTML = `<div class="map-fallback">${RG.icon("map")}<strong>Chế độ chữ dự phòng khi WebGL không khả dụng</strong></div>`;
  }
}
