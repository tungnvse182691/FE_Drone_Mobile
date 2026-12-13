const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(readFileSync('src/utils/crewTaskOpenTrace.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

function fixture(development) {
  const exports = {};
  const events = [];
  let now = 100;
  runInNewContext(source, {
    exports, __DEV__: development, performance: { now: () => now },
    console: { info: (_tag, event) => events.push(event) },
  });
  return { ...exports, events, tick: elapsed => { now += elapsed; } };
}

test('detail timing is development-only and the route carries no task or session data', () => {
  const release = fixture(false);
  assert.equal(Object.keys(release.crewTaskOpenParam('home')).length, 0);
  assert.equal(release.createCrewTaskOpenTrace('home.100'), undefined);
  assert.equal(release.events.length, 0);

  const dev = fixture(true);
  const { openTrace } = dev.crewTaskOpenParam('home');
  dev.tick(17);
  const trace = dev.createCrewTaskOpenTrace(openTrace);
  trace.mark('boundary-API-080-dispatch');
  const end = trace.begin('API-080');
  dev.tick(8);
  end();
  trace.expectPanels(['safety', 'offline-preparation']);
  trace.ready('safety');
  assert.equal(dev.events.some(event => event.stage === 'full-panels-ready'), false);
  trace.ready('offline-preparation');
  assert.equal(dev.events.find(event => event.stage === 'boundary-API-080-dispatch').elapsedMs, 17);
  assert.equal(dev.events.find(event => event.stage === 'API-080' && event.phase === 'end').durationMs, 8);
  assert.equal(dev.events.filter(event => event.stage === 'full-panels-ready').length, 1);
  assert.equal(new Set(dev.events.map(event => event.trace)).size, 1);

  dev.createCrewTaskOpenTrace('private-data-containing-actor-token');
  assert.equal(dev.events.at(-1).entry, 'direct');
  assert.doesNotMatch(JSON.stringify(dev.events), /private-data/);
});
