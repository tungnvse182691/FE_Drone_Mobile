const { test } = require('node:test');
const assert = require('node:assert/strict');
const { offeredScenario } = require('./fixtures/crew-r4-offered.cjs');

for (const kind of ['SURVEY','MEASURE','FIELD','NORMAL']) test('[MOCK ONLY] '+kind+' must prepare, accept online and persist activation before work',()=>{
  const s=offeredScenario(kind,3);
  s.prepare('A',2);
  assert.equal(s.canAccept('A'),false);
  assert.equal(s.canView('A'),false);
  assert.throws(()=>s.accept('A'), /incomplete/);
  s.prepare('A');
  assert.equal(s.downloads,3);
  s.removeFile('A',1);
  assert.throws(()=>s.accept('A'), /incomplete/);
  s.prepare('A');
  assert.equal(s.downloads,4);
  s.online=false;
  assert.throws(()=>s.accept('A'), /offline/);
  s.online=true;
  s.accept('A',{lost:true});
  assert.equal(s.canView('A'),false);
  s.reconcile('A');
  s.online=false;s.overdue=true;
  assert.equal(s.canView('A'),true);
  assert.deepEqual(s.calls,['M03','M02']);
});
test('[MOCK ONLY] no required file, overdue extension, two devices and a new NORMAL round',()=>{
 const s=offeredScenario('NORMAL',0);
 s.prepare('A');s.prepare('A',0,'second');
 s.overdue=true;assert.equal(s.canAccept('A'),false);s.overdue=false;
 s.accept('A');assert.throws(()=>s.accept('A',{device:'second'}),/taken/);
 s.nextRound();assert.equal(s.canView('A'),false);
 s.prepare('A');assert.equal(s.canView('A'),true);
 assert.deepEqual(s.calls,['M03']);
});
test('[MOCK ONLY] stale revision or transfer before M03 invalidates old bytes, B cannot decline',()=>{
 const s=offeredScenario('FIELD',2);
 s.prepare('A');s.revise();assert.throws(()=>s.accept('A'),/incomplete/);
 s.prepare('A',1);s.transfer();
 assert.throws(()=>s.prepare('A'),/revoked/);assert.equal(s.canView('A'),false);
 assert.equal(s.available('B'),0);assert.equal(s.canDecline('B'),false);
 assert.throws(()=>s.transfer(),/limit/);
 s.prepare('B');s.accept('B');assert.equal(s.canView('B'),true);
 assert.throws(()=>s.reconcile('A'),/revoked/);
});
