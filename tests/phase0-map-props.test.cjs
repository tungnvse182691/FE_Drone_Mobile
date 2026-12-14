const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadMapHtmlBuilder() {
  const modules = new Map();
  function load(rel) {
    if (modules.has(rel)) return modules.get(rel).exports;
    const mod = { exports: {} };
    modules.set(rel, mod);
    const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    vm.runInNewContext(js, {
      module: mod,
      exports: mod.exports,
      require: (name) => {
        if (name === './mapWebViewSafety') return load('src/components/map/mapWebViewSafety.ts');
        if (name === '../../design-tokens') {
          return {
            colors: { primary: '#C9A227', error: '#B41538', border: '#E4D8CC', info: '#075985' },
            warmColors: { primary: '#f97316', primaryDark: '#b53808', danger: '#b41538', info: '#075985' },
          };
        }
        throw new Error(`Unexpected import: ${name}`);
      },
    }, { filename: rel });
    return mod.exports;
  }
  return load('src/components/map/mapDocumentHtml.ts');
}

test('Phase 0 RED/GREEN: buildRoadGuardMapHtml preserves strict mt1.google.com CSP and google-streets/satellite layers', () => {
  const { buildRoadGuardMapHtml } = loadMapHtmlBuilder();
  const html = buildRoadGuardMapHtml({
    center: [106.57, 10.74],
    zoom: 15,
    markers: [],
    routeCoordinates: [],
    appearance: 'default',
    interactive: true,
    hasMarkerPress: false,
    fitTo: 'all',
    initialPadding: { top: 60, bottom: 60, left: 60, right: 60 },
  });
  assert.match(html, /img-src https:\/\/mt1\.google\.com data: blob:;/);
  assert.match(html, /connect-src https:\/\/mt1\.google\.com;/);
  assert.ok(!html.includes('tile.openstreetmap.org'), 'Phase 0 must NOT switch tile host');
  assert.ok(!html.includes('arcgisonline.com'), 'Phase 0 must NOT switch tile host');
  assert.match(html, /google-streets-layer/);
  assert.match(html, /google-satellite-layer/);
});

test('Phase 0 RED/GREEN: operator appearance renders open two-edge LineStrings, highlightLines, and gapLines without polygon fill', () => {
  const { buildRoadGuardMapHtml } = loadMapHtmlBuilder();
  const left = [[106.570, 10.740], [106.571, 10.741]];
  const right = [[106.5702, 10.740], [106.5712, 10.741]];
  const html = buildRoadGuardMapHtml({
    center: [106.57, 10.74],
    zoom: 16,
    markers: [],
    edgeLines: [left, right],
    highlightLines: [left, right],
    gapLines: [left],
    appearance: 'operator',
    interactive: true,
    hasMarkerPress: false,
    fitTo: 'route',
    initialPadding: { top: 60, bottom: 60, left: 60, right: 60 },
  });
  assert.match(html, /edge-lines-layer/);
  assert.match(html, /highlight-lines-layer/);
  assert.match(html, /gap-lines-layer/);
  assert.match(html, /'line-cap': 'butt'/);
  assert.ok(html.includes('106.5702'), 'right edge coordinates embedded');
});

test('Phase 0 RED/GREEN: reporter appearance structurally strips routeCoordinates and edgeLines while keeping circles', () => {
  const { buildRoadGuardMapHtml } = loadMapHtmlBuilder();
  const html = buildRoadGuardMapHtml({
    center: [106.57, 10.74],
    zoom: 16,
    markers: [{ id: 'u1', title: 'Vị trí hiện tại', coordinate: [106.57, 10.74], type: 'vehicle' }],
    routeCoordinates: [[106.57, 10.74], [106.58, 10.75]],
    edgeLines: [[[106.57, 10.74], [106.58, 10.75]]],
    circles: [{ id: 'acc', center: [106.57, 10.74], radiusMeters: 18 }],
    appearance: 'reporter',
    interactive: true,
    hasMarkerPress: false,
    fitTo: 'all',
    initialPadding: { top: 60, bottom: 60, left: 60, right: 60 },
  });
  assert.match(html, /var route = \[\];/);
  assert.match(html, /var edgeLines = \[\];/);
  assert.match(html, /circles-fill-layer/);
  assert.match(html, /"radiusMeters":18/);
});

test('Phase 0 RED/GREEN: RoadGuardMapLibre.web.tsx exists and does NOT import react-native-webview', () => {
  const webPath = path.join(__dirname, '..', 'src/components/map/RoadGuardMapLibre.web.tsx');
  assert.equal(fs.existsSync(webPath), true);
  const src = fs.readFileSync(webPath, 'utf8');
  assert.ok(!src.includes('react-native-webview'), 'Web map must not import react-native-webview');
  assert.match(src, /export function RoadGuardMapLibre/);
  assert.match(src, /buildRoadGuardMapHtml/);
});

function runMapScript(html) {
  const match = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
  assert.ok(match, 'inline map script must exist');
  const scriptSrc = match[1];

  const fitBoundsCalls = [];
  const flyToCalls = [];
  const layoutProps = [];
  const sources = {};
  const layers = [];
  let loadCb = null;

  class FakeBounds {
    constructor() {
      this.points = [];
      this.minLng = Infinity;
      this.maxLng = -Infinity;
      this.minLat = Infinity;
      this.maxLat = -Infinity;
    }
    extend(coord) {
      this.points.push(coord);
      if (coord[0] < this.minLng) this.minLng = coord[0];
      if (coord[0] > this.maxLng) this.maxLng = coord[0];
      if (coord[1] < this.minLat) this.minLat = coord[1];
      if (coord[1] > this.maxLat) this.maxLat = coord[1];
      return this;
    }
  }

  class FakeMap {
    on(evt, cb) {
      if (evt === 'load') loadCb = cb;
    }
    isStyleLoaded() { return true; }
    addSource(id, src) { sources[id] = src; }
    addLayer(layer) { layers.push(layer); }
    setLayoutProperty(layerId, prop, val) { layoutProps.push({ layerId, prop, val }); }
    fitBounds(bounds, opts) { fitBoundsCalls.push({ bounds, opts }); }
    flyTo(opts) { flyToCalls.push(opts); }
    zoomIn() {}
    zoomOut() {}
    resetNorthPitch() {}
  }

  const win = {
    parent: { postMessage() {} },
    addEventListener() {},
  };
  const sandbox = {
    window: win,
    document: { createElement: () => ({ appendChild() {}, addEventListener() {}, style: {} }) },
    maplibregl: { Map: FakeMap, LngLatBounds: FakeBounds, Marker: class { setLngLat() { return this; } setPopup() { return this; } addTo() { return this; } }, Popup: class { setDOMContent() { return this; } } },
    Math,
    JSON,
    Number,
    Array,
    Object,
  };
  vm.runInNewContext(scriptSrc, sandbox, { filename: 'mapDocumentHtml.inline.js' });
  assert.ok(loadCb, 'map load listener must register');
  loadCb();
  return { win, fitBoundsCalls, flyToCalls, layoutProps, sources, layers };
}

test('Phase 0.1 RED/GREEN: standalone 60m GPS circle triggers fitBounds and recenter covering the full ring perimeter', () => {
  const { buildRoadGuardMapHtml } = loadMapHtmlBuilder();
  const html = buildRoadGuardMapHtml({
    center: [106.57, 10.74],
    zoom: 15,
    markers: [],
    routeCoordinates: [],
    circles: [{ id: 'gps-60m', center: [106.57, 10.74], radiusMeters: 60 }],
    appearance: 'reporter',
    interactive: true,
    hasMarkerPress: false,
    fitTo: 'all',
    initialPadding: { top: 40, bottom: 200, left: 40, right: 40 },
  });
  const env = runMapScript(html);
  assert.equal(env.fitBoundsCalls.length, 1, 'initial load must call fitBounds for standalone 60m circle');
  const b = env.fitBoundsCalls[0].bounds;
  assert.ok(b.maxLng - b.minLng > 0.0008, 'bounds must span 60m circle width, not collapse to single center point');
  assert.ok(b.maxLat - b.minLat > 0.0008, 'bounds must span 60m circle height');

  // recenter() and bottom-sheet setFitPadding() must also use fitBounds with circle perimeter
  env.win.setFitPadding(40, 320, 40, 40);
  assert.equal(env.fitBoundsCalls.length, 2, 'bottom-sheet padding update must recenter via fitBounds');
  assert.equal(env.fitBoundsCalls[1].opts.padding.bottom, 320);
  assert.equal(env.flyToCalls.length, 0);
});

test('Phase 0.1 RED/GREEN: standalone gapLines and standalone highlightLines trigger fitBounds and recenter', () => {
  const { buildRoadGuardMapHtml } = loadMapHtmlBuilder();

  const gapHtml = buildRoadGuardMapHtml({
    center: [106.57, 10.74],
    zoom: 15,
    markers: [],
    routeCoordinates: [],
    gapLines: [[[106.570, 10.740], [106.574, 10.743]]],
    appearance: 'operator',
    interactive: true,
    hasMarkerPress: false,
    fitTo: 'route',
    initialPadding: { top: 60, bottom: 180, left: 60, right: 60 },
  });
  const gapEnv = runMapScript(gapHtml);
  assert.equal(gapEnv.fitBoundsCalls.length, 1, 'standalone gapLines must call fitBounds on load');
  assert.equal(gapEnv.fitBoundsCalls[0].bounds.minLng, 106.57);
  assert.equal(gapEnv.fitBoundsCalls[0].bounds.maxLng, 106.574);
  gapEnv.win.recenter();
  assert.equal(gapEnv.fitBoundsCalls.length, 2, 'recenter must fit standalone gapLines');
  assert.equal(gapEnv.flyToCalls.length, 0);

  const hlHtml = buildRoadGuardMapHtml({
    center: [106.57, 10.74],
    zoom: 15,
    markers: [],
    routeCoordinates: [],
    highlightLines: [[[106.571, 10.741], [106.575, 10.744]]],
    appearance: 'operator',
    interactive: true,
    hasMarkerPress: false,
    fitTo: 'route',
    initialPadding: { top: 60, bottom: 180, left: 60, right: 60 },
  });
  const hlEnv = runMapScript(hlHtml);
  assert.equal(hlEnv.fitBoundsCalls.length, 1, 'standalone highlightLines must call fitBounds on load');
  assert.equal(hlEnv.fitBoundsCalls[0].bounds.maxLng, 106.575);
});

test('Phase 0.1 RED/GREEN: combined edgeLines + gapLines + circles extend bounds together and satellite toggle switches layers', () => {
  const { buildRoadGuardMapHtml } = loadMapHtmlBuilder();
  const html = buildRoadGuardMapHtml({
    center: [106.57, 10.74],
    zoom: 15,
    markers: [{ id: 'm1', title: 'Start', coordinate: [106.57, 10.74] }],
    edgeLines: [[[106.570, 10.740], [106.572, 10.741]]],
    highlightLines: [[[106.571, 10.7405], [106.573, 10.7415]]],
    gapLines: [[[106.575, 10.745], [106.578, 10.748]]],
    circles: [{ id: 'c1', center: [106.568, 10.738], radiusMeters: 60 }],
    appearance: 'operator',
    interactive: true,
    hasMarkerPress: false,
    fitTo: 'all',
    initialPadding: { top: 50, bottom: 200, left: 50, right: 50 },
  });
  const env = runMapScript(html);
  assert.equal(env.fitBoundsCalls.length, 1);
  const b = env.fitBoundsCalls[0].bounds;
  assert.ok(b.maxLng >= 106.578, 'gapLines maxLng must be included in combined bounds');
  assert.ok(b.minLng < 106.568, 'circle ring minLng must be included in combined bounds');

  env.win.setLayerType('satellite');
  assert.deepEqual(env.layoutProps.slice(-2), [
    { layerId: 'google-streets-layer', prop: 'visibility', val: 'none' },
    { layerId: 'google-satellite-layer', prop: 'visibility', val: 'visible' },
  ]);
  env.win.setLayerType('streets');
  assert.deepEqual(env.layoutProps.slice(-2), [
    { layerId: 'google-streets-layer', prop: 'visibility', val: 'visible' },
    { layerId: 'google-satellite-layer', prop: 'visibility', val: 'none' },
  ]);
});
