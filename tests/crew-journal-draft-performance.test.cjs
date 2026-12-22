const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID: id } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const compiled = ts.transpileModule(fs.readFileSync('src/api/crewOfflineJournal.ts','utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function fixture(t, p1 = false) {
  const raw = new DatabaseSync(':memory:');
  t.after(() => raw.close());
  raw.exec('CREATE TABLE local_draft (id TEXT PRIMARY KEY, kind TEXT, payload TEXT)');
  const owner = { actor:id(), role:'REPAIR_CREW', scope:'active', partition:'crew', environment:'https://example.invalid' };
  const projectId=id(), taskId=id(), snapshotId=id(), registrationId=id();
  const draft = { ...owner, projectId, taskId, captures:[], measurements:[],
    offlineRepair:{ operations:[], snapshotId, registrationId, fastTrackP1:p1 } };
  const payload=JSON.stringify(draft);
  const put=raw.prepare('INSERT INTO local_draft VALUES (?,?,?)');
  put.run('draft','T05B_FIELD',payload);
  const counts={ reads:0, parses:0 };
  const batchBody=JSON.stringify({ operations:[{kind:'FIELD_SUBMISSION',taskId,fieldSubmission:{evidence:[]}}] });
  const add=(proof,body,receipt={})=>{
    const row={id:id(),identity:owner,projectId,path:'/offline/sync',schema:1,key:id(),phase:'RECONCILED',proof,body,receipt};
    put.run('c10bc:'+JSON.stringify([owner.environment,owner.actor,owner.role])+':'+row.id,
      'C10BC_IMMUTABLE_COMMAND_V1',JSON.stringify(row));
  };
  add({kind:'snapshot'},JSON.stringify({taskId}),{id:snapshotId});
  add({kind:'signed-field-batch',fastTrackP1:p1},batchBody);
  const tx={
    getAllAsync:async(sql,...args)=>{counts.reads++;return raw.prepare(sql).all(...args);},
    getFirstAsync:async(sql,...args)=>raw.prepare(sql).get(...args),
    runAsync:async(sql,...args)=>raw.prepare(sql).run(...args),
  };
  const db={withExclusiveTransactionAsync:async fn=>{
    raw.exec('BEGIN IMMEDIATE');
    try { await fn(tx);raw.exec('COMMIT'); } catch(e){raw.exec('ROLLBACK');throw e;}
  }};
  const deps={
    '../offline/database':{saveDraft:async(tx,key,kind,value)=>tx.runAsync(
      'UPDATE local_draft SET payload=? WHERE id=? AND kind=?',JSON.stringify(value),key,kind)},
    '../offline/upload-queue':{currentQueueIdentity:()=>owner,sameQueueIdentity:(a,b=owner)=>JSON.stringify(a)===JSON.stringify(b)},
    './crewRepairDraft':{readRepairJournalRows:async()=>[]},
    './crewNormalOfflineState':{assertNormalOfflineTransition:()=>{}},
  };
  const m={exports:{}};
  vm.runInNewContext(compiled,{module:m,exports:m.exports,require:name=>deps[name]??{},
    JSON:{stringify:JSON.stringify,parse(text){if(text===batchBody)counts.parses++;return JSON.parse(text);}}});
  const save=(expected=payload)=>m.exports.writeProtectedFieldDraft(db,'draft','T05B_FIELD',draft,draft,expected);
  return {counts, save, add, taskId, registrationId, draft, payload,
    stored:()=>raw.prepare('SELECT payload FROM local_draft WHERE id=?').get('draft').payload};
}

for (const p1 of [false,true]) test('one journal read and one batch decode per protected draft write, P1='+p1, async t=>{
  const h=fixture(t,p1);
  await h.save();
  assert.deepEqual(h.counts,{reads:1,parses:1});
  await h.save();
  assert.deepEqual(h.counts,{reads:2,parses:2});
  await assert.rejects(h.save('stale'),/offline_journal_cas_failed/);
  assert.equal(h.counts.reads,2);
});

test('a later signed capture is protected on the next write',async t=>{
  const h=fixture(t);
  await h.save();
  h.add({kind:'signed-field-batch'},JSON.stringify({operations:[{taskId:h.taskId,kind:'FIELD_SUBMISSION',
    fieldSubmission:{evidence:[{captureOriginId:id()}]}}]}));
  h.draft.measurements.push({value:2});
  await assert.rejects(h.save(),/field_signed_capture_locked/);
  assert.equal(h.stored(),h.payload);
  assert.equal(h.counts.reads,2);
});

test('P1 rechecks revocation after the prior transaction commits',async t=>{
  const h=fixture(t,true);
  await h.save();
  h.add({kind:'revocation',registrationId:h.registrationId},'{}');
  await assert.rejects(h.save(),/offline_current_snapshot_required/);
  assert.equal(h.stored(),h.payload);
});
