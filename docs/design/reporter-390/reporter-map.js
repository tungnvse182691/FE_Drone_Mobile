"use strict";

/* MapLibre GL JS renderer for Reporter GPS locations.
   Displays ONLY the user's current GPS position or Reporter's own evidence[0] pins + accuracy ring
   on OpenStreetMap (standard) or Esri World Imagery (satellite) — NEVER renders project route polylines. */

let activeReporterMap = null;
let rptMapLibrePromise = null;
let reporterMapMode = "standard"; // "standard" | "satellite"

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

function buildBasemapStyle(accuracyData, ringColor) {
  const cs = getComputedStyle(document.documentElement);
  const canvas = cs.getPropertyValue("--surface-muted").trim() || "#e6e0d7";
  const isDark = document.documentElement.dataset.theme === "dark";
  const isSat = reporterMapMode === "satellite";

  return {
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
      accRing: { type: "geojson", data: accuracyData }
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
          : { "raster-opacity": 0.96 }
      },
      {
        id: "satellite",
        type: "raster",
        source: "sat",
        layout: { visibility: isSat ? "visible" : "none" },
        paint: { "raster-opacity": 1 }
      },
      { id: "acc-fill", type: "fill", source: "accRing", paint: { "fill-color": ringColor, "fill-opacity": 0.22 } },
      { id: "acc-stroke", type: "line", source: "accRing", paint: { "line-color": ringColor, "line-width": 2 } }
    ]
  };
}

function attachReporterMapToggle(containerEl, map) {
  const host = containerEl.parentElement;
  if (!host) return;
  host.querySelectorAll(".map-layer-toggle").forEach(n => n.remove());
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "map-layer-toggle";
  const syncBtn = () => {
    const isSat = reporterMapMode === "satellite";
    btn.setAttribute("aria-pressed", String(isSat));
    btn.setAttribute("aria-label", isSat ? "Chuyển sang chế độ bản đồ đường phố" : "Chuyển sang chế độ bản đồ vệ tinh");
    btn.innerHTML = `${RG.icon("map")}<span>${isSat ? "Bản đồ" : "Vệ tinh"}</span>`;
  };
  syncBtn();
  btn.addEventListener("click", ev => {
    ev.preventDefault();
    ev.stopPropagation();
    reporterMapMode = reporterMapMode === "satellite" ? "standard" : "satellite";
    const isSat = reporterMapMode === "satellite";
    if (map.getLayer("basemap")) map.setLayoutProperty("basemap", "visibility", isSat ? "none" : "visible");
    if (map.getLayer("satellite")) map.setLayoutProperty("satellite", "visibility", isSat ? "visible" : "none");
    syncBtn();
  });
  host.appendChild(btn);
}

async function mountUserLocationMap(containerId, location, accuracyMeters = 18, interactive = true) {
  disposeReporterMap();
  const el = document.getElementById(containerId);
  if (!el) return;
  el.parentElement?.querySelectorAll(".map-layer-toggle").forEach(n => n.remove());

  if (!Array.isArray(location) || location.length !== 2) {
    el.innerHTML = `<div class="map-fallback">${RG.icon("pin")}<strong>Chưa có tín hiệu GPS</strong><span>Di chuyển ra khu vực thoáng để định vị trên bản đồ</span></div>`;
    return;
  }

  try {
    const gl = await loadReporterMapLibre();
    const cs = getComputedStyle(document.documentElement);
    const isBad = accuracyMeters == null || accuracyMeters > 60;
    const ringColor = isBad
      ? (cs.getPropertyValue("--danger").trim() || "#b42318")
      : (cs.getPropertyValue("--info").trim() || "#075985");

    const accuracyData = accuracyMeters != null
      ? circleGeoJson(location, accuracyMeters)
      : { type: "FeatureCollection", features: [] };

    const map = new gl.Map({
      container: el,
      interactive,
      attributionControl: false,
      center: location,
      zoom: 16.8,
      style: buildBasemapStyle(accuracyData, ringColor)
    });

    map.on("error", () => { /* ignore offline basemap tile errors */ });
    activeReporterMap = map;
    attachReporterMapToggle(el, map);

    map.on("load", () => {
      const dot = document.createElement("div");
      dot.className = `user-gps-dot${isBad ? " bad" : ""}`;
      dot.setAttribute("role", "img");
      dot.setAttribute("aria-label", `Vị trí hiện tại của bạn · Sai số ${accuracyMeters} mét`);
      new gl.Marker({ element: dot }).setLngLat(location).addTo(map);
    });
  } catch {
    el.innerHTML = `<div class="map-fallback">${RG.icon("map")}<strong>Chế độ chữ dự phòng khi WebGL không khả dụng</strong></div>`;
  }
}

async function mountReporterMap(containerId, reports, focusReportId = null, interactive = false, onSelect = null) {
  disposeReporterMap();
  const el = document.getElementById(containerId);
  if (!el) return;
  el.parentElement?.querySelectorAll(".map-layer-toggle").forEach(n => n.remove());

  const valid = reports.filter(r => Array.isArray(r.location) && r.location.length === 2);
  if (!valid.length) {
    el.innerHTML = `<div class="map-fallback">${RG.icon("map")}<strong>Chưa có tọa độ GPS</strong></div>`;
    return;
  }

  try {
    const gl = await loadReporterMapLibre();
    const cs = getComputedStyle(document.documentElement);
    const info = cs.getPropertyValue("--info").trim() || "#075985";

    const focusRep = focusReportId ? valid.find(r => r.id === focusReportId) : null;
    const accuracyData = focusRep && focusRep.evidence[0]?.accuracyMeters
      ? circleGeoJson(focusRep.location, focusRep.evidence[0].accuracyMeters)
      : { type: "FeatureCollection", features: [] };

    const map = new gl.Map({
      container: el,
      interactive,
      attributionControl: false,
      style: buildBasemapStyle(accuracyData, info)
    });

    map.on("error", () => { /* ignore offline basemap tile errors */ });
    activeReporterMap = map;
    attachReporterMapToggle(el, map);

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
        map.jumpTo({ center: focusRep.location, zoom: 16.4 });
      } else if (valid.length === 1) {
        map.jumpTo({ center: valid[0].location, zoom: 16.0 });
      } else {
        const lons = valid.map(r => r.location[0]);
        const lats = valid.map(r => r.location[1]);
        map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 52, duration: 0, maxZoom: 15.6 });
      }
    });
  } catch {
    el.innerHTML = `<div class="map-fallback">${RG.icon("map")}<strong>Chế độ chữ dự phòng khi WebGL không khả dụng</strong></div>`;
  }
}
