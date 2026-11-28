const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function setup() {
  const identity = { role: 'REPAIR_CREW', actor: 'crew-a', environment: 'sandbox', scope: 'session-a' };
  const rows = new Set();
  let current = identity;
  const db = {
    getFirstAsync: async (_sql, key) => rows.has(key) ? { id: key } : null,
    withExclusiveTransactionAsync: async run => run({ runAsync: async (_sql, key) => rows.add(key) }),
  };
  const dependencies = {
    '../offline/upload-queue': { sameQueueIdentity: value => value === current },
    '../offline/database': { openDatabase: () => db, initDatabase: async () => {} },
  };
  function load() {
    const module = { exports: {} };
    const source = fs.readFileSync('src/api/crewAssignmentAuthority.ts', 'utf8');
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
    vm.runInNewContext(outputText, { module, exports: module.exports, require: name => dependencies[name] });
    return module.exports;
  }
  return { load, identity, rows, setCurrent: value => { current = value; } };
}

test('only the explicit detail denial identifies crew reassignment', () => {
  const { load } = setup();
  const { isCrewAssignmentEnded } = load();
  assert.equal(isCrewAssignmentEnded({ response: { status: 403, data: { code: 'field_assignment_reassigned' } } }), true);
  assert.equal(isCrewAssignmentEnded({ response: { status: 403, data: { code: 'access_forbidden' } } }), false);
  assert.equal(isCrewAssignmentEnded({ code: 'ERR_NETWORK' }), false);
});

test('observed denial persists across restart and session renewal, scoped to actor, environment and task', async () => {
  const { load, identity, setCurrent } = setup();
  const authority = load();
  await authority.recordCrewAssignmentEnded(identity, 'project', 'task');
  assert.equal(authority.crewAssignmentEndRevision(identity, 'project', 'task'), 1);
  const restored = load();
  const relogin = { ...identity, scope: 'session-b' };
  setCurrent(relogin);
  assert.equal(await restored.hasCrewAssignmentEnded(relogin, 'project', 'task'), true);
  assert.equal(await restored.hasCrewAssignmentEnded(relogin, 'project', 'other'), false);
  for (const other of [{ ...relogin, actor: 'crew-b' }, { ...relogin, environment: 'other' }]) {
    setCurrent(other);
    assert.equal(await restored.hasCrewAssignmentEnded(other, 'project', 'task'), false);
  }
});

test('late responses cannot record a reassignment for a departed session', async () => {
  const { load, identity, rows, setCurrent } = setup();
  setCurrent({ ...identity, scope: 'session-c' });
  await assert.rejects(load().recordCrewAssignmentEnded(identity, 'project', 'task'), /crew_session_changed/);
  assert.equal(rows.size, 0);
});
