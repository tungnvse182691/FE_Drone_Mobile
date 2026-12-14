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
