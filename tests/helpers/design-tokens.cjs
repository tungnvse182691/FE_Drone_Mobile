// Load production tokens into lightweight UI harnesses, including opt-in palettes.
// This keeps business tests independent of React Native without stale token mocks.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const target = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../src/design-tokens.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { module: target, exports: target.exports });
module.exports = target.exports;
