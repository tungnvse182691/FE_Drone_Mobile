import { mapCoordinate, mapMarkers, mapScriptJson } from './mapWebViewSafety';
import { colors, mapPaintColors } from '../../design-tokens';
import type { MapMarker } from './RoadGuardMapLibre';

export interface MapCircle {
  id: string;
  center: [number, number]; // [lng, lat]
  radiusMeters: number;
  color?: string;
  dashed?: boolean;
  fillOpacity?: number;
}

export type MapAppearance = 'default' | 'crew' | 'operator' | 'reporter';

export interface BuildMapHtmlInput {
  center?: [number, number];
  zoom?: number;
  markers?: MapMarker[];
  routeCoordinates?: [number, number][];
  circles?: MapCircle[];
  edgeLines?: [number, number][][];
  highlightLines?: [number, number][][];
  gapLines?: [number, number][][];
  fitTo?: 'all' | 'route';
  interactive?: boolean;
  hasMarkerPress?: boolean;
  appearance?: MapAppearance;
  initialPadding: { top: number; bottom: number; left: number; right: number };
}

function sanitizeLineList(lines?: [number, number][][]): [number, number][][] {
  if (!Array.isArray(lines)) return [];
  return lines
    .map(line => (Array.isArray(line) ? line.filter(mapCoordinate) : []))
    .filter(line => line.length >= 2);
}

function sanitizeCircles(circles?: MapCircle[]): MapCircle[] {
  if (!Array.isArray(circles)) return [];
  return circles
    .filter(c => c && typeof c.id === 'string' && c.id && mapCoordinate(c.center) && Number.isFinite(c.radiusMeters) && c.radiusMeters > 0)
    .map(c => ({
      id: c.id.slice(0, 128),
      center: [c.center[0], c.center[1]],
      radiusMeters: Math.min(5000, Math.max(1, c.radiusMeters)),
      color: typeof c.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c.color) ? c.color : '#075985',
      dashed: Boolean(c.dashed),
      fillOpacity: typeof c.fillOpacity === 'number' && Number.isFinite(c.fillOpacity) ? Math.max(0, Math.min(0.6, c.fillOpacity)) : 0.16,
    }));
}

export function buildRoadGuardMapHtml(input: BuildMapHtmlInput): string {
  const appearance: MapAppearance = input.appearance ?? 'default';
  const validMarkers = mapMarkers(input.markers);
  const isReporter = appearance === 'reporter';

  // Structural Reporter guard: Reporter NEVER displays project corridor or route polylines.
  const safeRoute = isReporter
    ? []
    : (Array.isArray(input.routeCoordinates) ? input.routeCoordinates.filter(mapCoordinate) : []);
  const safeEdges = isReporter ? [] : sanitizeLineList(input.edgeLines);
  const safeHighlights = isReporter ? [] : sanitizeLineList(input.highlightLines);
  const safeGaps = isReporter ? [] : sanitizeLineList(input.gapLines);
  const safeCircles = sanitizeCircles(input.circles);

  const centerLng = mapCoordinate(input.center) ? input.center[0] : 106.5722;
  const centerLat = mapCoordinate(input.center) ? input.center[1] : 10.7411;
  const safeZoom = Number.isFinite(input.zoom) ? Math.max(0, Math.min(22, input.zoom as number)) : 15;
  const interactive = input.interactive !== false;
  const fitTo = input.fitTo ?? 'all';

  const markersJson = mapScriptJson(validMarkers);
  const routeJson = mapScriptJson(safeRoute);
  const edgeLinesJson = mapScriptJson(safeEdges);
  const highlightLinesJson = mapScriptJson(safeHighlights);
  const gapLinesJson = mapScriptJson(safeGaps);
  const circlesJson = mapScriptJson(safeCircles);

  const routeCasingColor = appearance === 'operator' ? mapPaintColors.casing : '#8C6D1F';
  const routeLineColor = appearance === 'operator' ? mapPaintColors.route : '#C9A227';
  const gapLineColor = colors.error || '#B41538';

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://unpkg.com; style-src 'unsafe-inline' https://unpkg.com; img-src https://mt1.google.com data: blob:; connect-src https://mt1.google.com; worker-src blob:; font-src 'none'; base-uri 'none'; form-action 'none';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" />
  <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #F8F9FA; font-family: -apple-system, Roboto, sans-serif; }
    .custom-defect-container { cursor: pointer; display: flex; flex-direction: column; align-items: center; }
    .custom-defect-pin {
      width: 36px; height: 36px; background: #E5484D; border: 2.5px solid #FFFFFF;
      border-radius: 50% 50% 50% 0; transform: rotate(-45deg);
      box-shadow: 0 4px 10px rgba(0,0,0,0.35); display: flex; align-items: center; justify-content: center;
    }
    .custom-defect-icon { transform: rotate(45deg); font-size: 16px; line-height: 1; }
    .custom-defect-label {
      margin-top: 4px; background: rgba(26, 29, 32, 0.9); color: #FFFFFF;
      font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 6px;
      box-shadow: 0 2px 6px rgba(0,0,0,0.25); white-space: nowrap;
    }
    .custom-vehicle-container {
      cursor: pointer; display: flex; align-items: center; justify-content: center;
      position: relative; width: 40px; height: 40px;
    }
    .vehicle-puck {
      width: 22px; height: 22px; background: #1A73E8; border: 3px solid #FFFFFF;
      border-radius: 50%; box-shadow: 0 2px 8px rgba(0,0,0,0.4); z-index: 2;
    }
    .vehicle-pulse {
      position: absolute; width: ${appearance === 'crew' ? 48 : 38}px; height: ${appearance === 'crew' ? 48 : 38}px;
      border-radius: 50%; background: rgba(26, 115, 232, 0.35);
      animation: pulse 1.8s infinite ease-out; z-index: 1;
    }
    @keyframes pulse {
      0% { transform: scale(0.6); opacity: 1; }
      100% { transform: scale(1.4); opacity: 0; }
    }
    .maplibregl-popup-content { border-radius: 12px; padding: 10px; border: 1px solid #E2E5E9; box-shadow: 0 4px 12px rgba(0,0,0,0.15); }
    .popup-title { font-weight: 700; color: #1A1D20; font-size: 13px; margin-bottom: 2px; }
    .popup-sub { color: #555F71; font-size: 11px; }
    .popup-btn {
      display: inline-block; margin-top: 6px; padding: 5px 12px; background: #C9A227;
      color: #fff; border-radius: 6px; font-size: 11px; font-weight: 600; text-decoration: none; cursor: pointer;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    function postBridge(payload) {
      var raw = JSON.stringify(payload);
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(raw);
      } else if (window.parent && window.parent !== window && window.parent.postMessage) {
        window.parent.postMessage(raw, '*');
      }
    }
    function buildCircleRing(center, radiusM) {
      var lon = center[0], lat = center[1];
      var cosLat = Math.cos((lat * Math.PI) / 180) || 1;
      var ring = [];
      for (var i = 0; i <= 48; i++) {
        var a = (2 * Math.PI * (i % 48)) / 48;
        ring.push([lon + (radiusM * Math.cos(a)) / (111320 * cosLat), lat + (radiusM * Math.sin(a)) / 110540]);
      }
      return ring;
    }
    try {
      // Combined raster style preserving strict mt1.google.com host CSP.
      var combinedStyle = {
        version: 8,
        sources: {
          'google-streets': {
            type: 'raster',
            tiles: ['https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'],
            tileSize: 256,
            attribution: '&copy; Google Maps &mdash; Ho&agrave;ng Hải GIS'
          },
          'google-satellite': {
            type: 'raster',
            tiles: ['https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'],
            tileSize: 256,
            attribution: '&copy; Google Satellite &mdash; Ho&agrave;ng Hải GIS'
          }
        },
        layers: [
          { id: 'google-streets-layer', type: 'raster', source: 'google-streets', layout: { visibility: 'visible' }, minzoom: 0, maxzoom: 20 },
          { id: 'google-satellite-layer', type: 'raster', source: 'google-satellite', layout: { visibility: 'none' }, minzoom: 0, maxzoom: 20 }
        ]
      };

      var map = new maplibregl.Map({
        container: 'map',
        style: combinedStyle,
        center: [${centerLng}, ${centerLat}],
        zoom: ${safeZoom},
        interactive: ${interactive === true},
        attributionControl: false,
        pitch: ${appearance === 'operator' || appearance === 'reporter' ? 0 : 35}
      });

      var rasterSource = 'google-streets';
      var rasterFailed = false;
      var rasterLoaded = false;
      var failureReported = false;
      var currentPadding = ${mapScriptJson(input.initialPadding)};

      map.on('movestart', function() { rasterFailed = false; rasterLoaded = false; });
      map.on('error', function(event) { if (event.sourceId === rasterSource && event.tile) rasterFailed = true; });
      map.on('sourcedata', function(event) { if (event.sourceId === rasterSource && event.tile) rasterLoaded = true; });
      map.on('idle', function() {
        var failed = rasterFailed && !rasterLoaded;
        if ((!failed && !rasterLoaded) || failed === failureReported) return;
        failureReported = failed;
        postBridge({ type: failed ? 'BASEMAP_FAILED' : 'BASEMAP_RECOVERED' });
      });

      window.setLayerType = function(nextLayer) {
        var isSat = nextLayer === 'satellite';
        rasterSource = isSat ? 'google-satellite' : 'google-streets';
        rasterFailed = false;
        rasterLoaded = false;
        failureReported = false;
        if (window.mapInstance && window.mapInstance.isStyleLoaded && window.mapInstance.isStyleLoaded()) {
          window.mapInstance.setLayoutProperty('google-streets-layer', 'visibility', isSat ? 'none' : 'visible');
          window.mapInstance.setLayoutProperty('google-satellite-layer', 'visibility', isSat ? 'visible' : 'none');
        }
      };

      var markers = ${markersJson};
      var route = ${routeJson};
      var edgeLines = ${edgeLinesJson};
      var highlightLines = ${highlightLinesJson};
      var gapLines = ${gapLinesJson};
      var circles = ${circlesJson};
      var circleRings = circles.map(function(ci) { return buildCircleRing(ci.center, ci.radiusMeters); });
      var hasLineGeometry = route.length > 1 || edgeLines.length > 0 || highlightLines.length > 0 || gapLines.length > 0;
      var hasGeometry = hasLineGeometry || circleRings.length > 0;
      var frameMarkers = ${fitTo === 'route'} && hasLineGeometry ? [] : markers;

      function extendAllBounds(bounds) {
        frameMarkers.forEach(function(m) { bounds.extend(m.coordinate); });
        route.forEach(function(c) { bounds.extend(c); });
        edgeLines.forEach(function(line) { line.forEach(function(c) { bounds.extend(c); }); });
        highlightLines.forEach(function(line) { line.forEach(function(c) { bounds.extend(c); }); });
        gapLines.forEach(function(line) { line.forEach(function(c) { bounds.extend(c); }); });
        circleRings.forEach(function(ring) { ring.forEach(function(c) { bounds.extend(c); }); });
      }

      map.on('load', function() {
        if (circles.length > 0) {
          var circleFeatures = circles.map(function(ci, idx) {
            return {
              type: 'Feature',
              properties: { id: ci.id, color: ci.color, fillOpacity: ci.fillOpacity, dashed: ci.dashed ? 1 : 0 },
              geometry: { type: 'Polygon', coordinates: [circleRings[idx]] }
            };
          });
          map.addSource('circles-source', { type: 'geojson', data: { type: 'FeatureCollection', features: circleFeatures } });
          map.addLayer({
            id: 'circles-fill-layer',
            type: 'fill',
            source: 'circles-source',
            paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'fillOpacity'] }
          });
          map.addLayer({
            id: 'circles-stroke-layer',
            type: 'line',
            source: 'circles-source',
            paint: { 'line-color': ['get', 'color'], 'line-width': 2 }
          });
        }

        if (route && route.length > 1) {
          map.addSource('route-source', {
            type: 'geojson',
            data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route } }
          });
          map.addLayer({
            id: 'route-casing',
            type: 'line',
            source: 'route-source',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '${routeCasingColor}', 'line-width': 8, 'line-opacity': 0.6 }
          });
          map.addLayer({
            id: 'route-line',
            type: 'line',
            source: 'route-source',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '${routeLineColor}', 'line-width': 5, 'line-opacity': 1.0 }
          });
        }

        // B6 open two-edge LineStrings: strictly open (line-cap: butt, zero fill, zero closed polygon).
        if (edgeLines.length > 0) {
          map.addSource('edge-lines-source', {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: edgeLines.map(function(coords, idx) {
                return { type: 'Feature', properties: { side: idx }, geometry: { type: 'LineString', coordinates: coords } };
              })
            }
          });
          map.addLayer({
            id: 'edge-lines-casing',
            type: 'line',
            source: 'edge-lines-source',
            layout: { 'line-cap': 'butt', 'line-join': 'round' },
            paint: { 'line-color': '#FFFFFF', 'line-width': 5, 'line-opacity': 0.85 }
          });
          map.addLayer({
            id: 'edge-lines-layer',
            type: 'line',
            source: 'edge-lines-source',
            layout: { 'line-cap': 'butt', 'line-join': 'round' },
            paint: { 'line-color': '${routeLineColor}', 'line-width': 2.6, 'line-opacity': highlightLines.length > 0 ? 0.35 : 0.95 }
          });
        }

        if (highlightLines.length > 0) {
          map.addSource('highlight-lines-source', {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: highlightLines.map(function(coords, idx) {
                return { type: 'Feature', properties: { side: idx }, geometry: { type: 'LineString', coordinates: coords } };
              })
            }
          });
          map.addLayer({
            id: 'highlight-lines-layer',
            type: 'line',
            source: 'highlight-lines-source',
            layout: { 'line-cap': 'butt', 'line-join': 'round' },
            paint: { 'line-color': '${routeCasingColor}', 'line-width': 4, 'line-opacity': 1.0 }
          });
        }

        if (gapLines.length > 0) {
          map.addSource('gap-lines-source', {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: gapLines.map(function(coords, idx) {
                return { type: 'Feature', properties: { idx: idx }, geometry: { type: 'LineString', coordinates: coords } };
              })
            }
          });
          map.addLayer({
            id: 'gap-lines-layer',
            type: 'line',
            source: 'gap-lines-source',
            layout: { 'line-cap': 'butt', 'line-join': 'round' },
            paint: { 'line-color': '${gapLineColor}', 'line-width': 4.2, 'line-dasharray': [1.8, 1.2] }
          });
        }

        markers.forEach(function(m) {
          var container = document.createElement('div');
          function node(tag, cls, text) {
            var el = document.createElement(tag); el.className = cls;
            if (text != null) el.textContent = text; return el;
          }
          if (m.type === 'vehicle') {
            container.className = 'custom-vehicle-container';
            container.appendChild(node('div', 'vehicle-pulse'));
            container.appendChild(node('div', 'vehicle-puck'));
          } else {
            container.className = 'custom-defect-container';
            var pin = node('div', 'custom-defect-pin');
            if (m.type === 'survey') pin.style.background = '${routeLineColor}';
            pin.appendChild(node('div', 'custom-defect-icon', m.type === 'survey' ? '↗' : '!'));
            container.appendChild(pin);
            container.appendChild(node('div', 'custom-defect-label', m.label || m.title || 'Vị trí lỗi'));
          }
          var popupContent = node('div', 'popup');
          popupContent.appendChild(node('div', 'popup-title', m.title));
          if (m.subtitle) popupContent.appendChild(node('div', 'popup-sub', m.subtitle));
          var button = node('button', 'popup-btn', 'Xem chi tiết');
          button.type = 'button';
          button.addEventListener('click', function() { postBridge({ type: 'MARKER_CLICK', id: m.id }); });
          if (${input.hasMarkerPress === true}) popupContent.appendChild(button);
          var popup = new maplibregl.Popup({ offset: 25, closeButton: false }).setDOMContent(popupContent);
          new maplibregl.Marker({ element: container, anchor: m.type === 'vehicle' ? 'center' : 'bottom' })
            .setLngLat(m.coordinate)
            .setPopup(popup)
            .addTo(map);
        });

        if (frameMarkers.length > 0 || hasGeometry) {
          var bounds = new maplibregl.LngLatBounds();
          extendAllBounds(bounds);
          map.fitBounds(bounds, { padding: currentPadding, maxZoom: 16.5, duration: 800 });
        }
      });

      window.mapInstance = map;
      window.setFitPadding = function(top, bottom, left, right) {
        var changed = currentPadding.top !== top || currentPadding.bottom !== bottom || currentPadding.left !== left || currentPadding.right !== right;
        currentPadding = { top: top, bottom: bottom, left: left, right: right };
        if (changed && window.mapInstance && window.mapInstance.isStyleLoaded && window.mapInstance.isStyleLoaded()) {
          window.recenter();
        }
      };
      window.zoomIn = function() { if (window.mapInstance) window.mapInstance.zoomIn({ duration: 250 }); };
      window.zoomOut = function() { if (window.mapInstance) window.mapInstance.zoomOut({ duration: 250 }); };
      window.resetNorth = function() { if (window.mapInstance) window.mapInstance.resetNorthPitch({ duration: 350 }); };
      window.recenter = function() {
        if (!window.mapInstance) return;
        if (frameMarkers.length > 0 || hasGeometry) {
          var bounds = new maplibregl.LngLatBounds();
          extendAllBounds(bounds);
          window.mapInstance.fitBounds(bounds, { padding: currentPadding, maxZoom: 16.5, duration: 700 });
        } else {
          window.mapInstance.flyTo({ center: [${centerLng}, ${centerLat}], zoom: ${safeZoom}, pitch: ${appearance === 'operator' || appearance === 'reporter' ? 0 : 35}, duration: 700 });
        }
      };
    } catch (e) {
      postBridge({ type: 'ERROR' });
    }
  </script>
</body>
</html>
  `;
}
