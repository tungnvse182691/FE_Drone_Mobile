const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { harness } = require('./helpers/roadfe-screen.cjs');

test('photo draft decodes each editable generation once per read and once on the fresh write check', async t => {
  const actor = randomUUID(), rows = new Map();
  const db = {
    getFirstAsync: async (_, id) => rows.get(id) ?? null,
    getAllAsync: async (_, kind) => kind === 'T05B_FIELD'
      ? Array.from(rows, ([id, row]) => ({ id, ...row })) : [],
    async withExclusiveTransactionAsync(run) { await run(this); },
  };
  const h = harness({ db, rows });
  h.client.defaults.baseURL = 'http://localhost:18181/api/v1';
  h.login('REPAIR_CREW', actor);
  const context = { actor, environment: h.client.defaults.baseURL, scope: JSON.stringify([actor, 'fixture-session']),
    projectId: randomUUID(), taskId: randomUUID() };
  const field = h.load('src/api/crewFieldDraft.ts');
  const runtime = await field.openFieldRuntime(context);
  const initial = field.newFieldDraft(context);
  initial.captures.push({ id: randomUUID(), purpose: 'BEFORE', localOnly: true, parts: [] });
  await runtime.write(initial);
  const [key] = rows.keys();
  const payload = rows.get(key).payload;
  const parse = JSON.parse;
  let parses = 0;
  t.mock.method(JSON, 'parse', (value, ...args) => {
    if (value === payload) parses++;
    return parse(value, ...args);
  });
  const draft = await field.loadFieldDraft(context, runtime);
  assert.equal(parses, 1);
  draft.captures.push({ id: randomUUID(), purpose: 'AFTER', localOnly: true, parts: [] });
  assert.equal(rows.get(key).payload, payload);
  await runtime.write(draft);
  // One recheck of the selected row and one protected read inside the transaction.
  assert.equal(parses, 3);
  assert.deepEqual(parse(rows.get(key).payload).captures, draft.captures);
  await assert.rejects(runtime.write(initial), /offline_journal_cas_failed/);
});
