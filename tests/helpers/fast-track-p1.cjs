const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

function load(file, resolve = name => { throw Error(`unmocked ${name}`); }) {
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code, { module, exports: module.exports, require: resolve });
  return module.exports;
}

const contract = load('src/api/crewFastTrackP1Contract.ts');
const closeout = load('src/api/crewFastTrackP1Closeout.ts', name => {
  if (name === './crewFastTrackP1Contract') return contract;
  if (['./crewApi','./crewSafetyWorkflow','./crewOfflineAdmission','./crewOfflineWorkflow'].includes(name)) return {};
  throw Error(`unmocked ${name}`);
});

function p1Dependency(name) {
  if (name.endsWith('/crewFastTrackP1Contract')) return contract;
  if (name.endsWith('/crewFastTrackP1Closeout')) return closeout;
  if (name === './crewOfflineTimeAnchor') return {readFastTrackP1Time: async () => null};
}

module.exports = { load, contract, p1Dependency };
