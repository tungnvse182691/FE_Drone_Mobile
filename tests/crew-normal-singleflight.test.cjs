const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const vm = require('node:vm');
const fs = require('node:fs');

const code = ts.transpileModule(fs.readFileSync('src/api/crewNormalOffline.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function fixture() {
  const owner = { actor: 'crew', scope: 'session', environment: 'test', partition: 'team', role: 'REPAIR_CREW' };
  const row = { identity: owner, projectId: 'project', id: 'row', body: 'signed', key: 'key', phase: 'PREPARED',
    proof: { kind: 'signed-field-batch' } };
  let current = owner, sends = 0, fail = false;
  const { promise: wait, resolve: release } = Promise.withResolvers();
  const { promise: started, resolve: notify } = Promise.withResolvers();
  const deps = {
    './crewSafetyWorkflow': { crewReadGuard(i) { if (i.scope !== current.scope) throw Error('crew_session_changed'); } },
    './crewFieldDraft': { currentFieldContext: () => current, readHistoricalFieldDraft: async () => ({}) },
    './crewOfflineJournal': { openOfflineJournal: async () => ({ list: async () => [row] }),
      sameOfflinePartition: (a,b) => a.partition === b.partition && a.actor === b.actor, assertNormalOfflineBatch: () => ({}) },
    './crewNormalOfflineState': { offlineRepairDossierTaskId: () => 'task' },
    '../offline/crewSignedSync': { async sendSignedFieldIntent(record, identity, stage) {
      sends++; stage?.('batch_receipt'); notify(); await wait;
      if (fail) throw Error('offline_batch_readback_mismatch');
      stage?.('reconcile');
      return { ...record, phase: 'RECEIVED' };
    } },
  };
  const m = { exports: {} };
  vm.runInNewContext(code, { module: m, exports: m.exports, require: name => deps[name] ?? {} });
  return { row, started, release, get sends() { return sends; }, set fail(v) { fail = v; },
    relogin() { current = { ...owner, scope: 'next' }; },
    run(selected, onStage, expiry) {
      return m.exports.syncNormalOfflineDossier(current, 'project', 'task', selected, onStage, expiry);
    } };
}

for (const queueFirst of [true,false]) test('NORMAL shares one in-flight send across task and queue, queueFirst=' + queueFirst, async () => {
  const h = fixture(), stages = [];
  const first = h.run(queueFirst ? h.row : undefined);
  await h.started;
  const second = h.run(queueFirst ? undefined : h.row, s => stages.push(s));
  h.release();
  const [a,b] = await Promise.all([first,second]);
  assert.equal(h.sends,1);
  assert.equal(a,b);
  assert.equal(b.submitted,false);
  assert.deepEqual(stages,['batch_receipt','reconcile']);
});

test('NORMAL rejects a different signed record, P1, expiry and a new session while busy', async () => {
  const h = fixture(), first = h.run();
  await h.started;
  for (const field of ['id','key','body']) await assert.rejects(h.run({ ...h.row, [field]: 'different' }), /offline_batch_source_changed/);
  await assert.rejects(h.run(h.row,undefined,true), /repair_busy/);
  h.row.proof.fastTrackP1 = true;
  await assert.rejects(h.run(h.row), /repair_busy/);
  h.relogin();
  await assert.rejects(h.run(h.row), /repair_busy/);
  h.release();
  await assert.rejects(first,/crew_session_changed/);
  assert.equal(h.sends,1);
});

test('NORMAL shares failure with concurrent callers and releases lock for exact retry', async () => {
  const h = fixture();
  h.fail = true;
  const first = h.run(h.row), second = h.run();
  h.release();
  await Promise.all([first,second].map(p => assert.rejects(p,/offline_batch_readback_mismatch/)));
  assert.equal(h.sends,1);
  h.fail = false;
  await h.run(h.row);
  assert.equal(h.sends,2);
});
