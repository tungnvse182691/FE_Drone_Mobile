const { withTestFixture } = require('./helpers/test-fixture.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),{randomUUID}=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
function load(deps, file = 'crewOfflineJournal'){const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(`src/api/${file}.ts`,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:m,exports:m.exports,require:n=>deps[n],Date,URL});return m.exports;}
const protocol = load({}, 'crewOfflineProtocol');
const repairDraft = load({'./crewOfflineProtocol':protocol,'./crewApi':{
 isCrewResourceId: value => typeof value === 'string' && /^[\da-f-]{36}$/i.test(value),
 isRepairItemVersion: value => typeof value === 'string' && /^[A-Za-z0-9+/]{11}=$/.test(value),
}}, 'crewRepairDraft');
function fixture(filename=':memory:', openDatabase = file => new DatabaseSync(file)){let raw=openDatabase(filename);raw.exec('CREATE TABLE IF NOT EXISTS local_draft(id TEXT PRIMARY KEY,kind TEXT,payload TEXT,created_at TEXT,updated_at TEXT)');
 const db={getAllAsync:async(s,...p)=>raw.prepare(s).all(...p),getFirstAsync:async(s,...p)=>raw.prepare(s).get(...p),runAsync:async(s,...p)=>raw.prepare(s).run(...p),withExclusiveTransactionAsync:async f=>{raw.exec('BEGIN IMMEDIATE');try{await f(db);raw.exec('COMMIT');}catch(e){raw.exec('ROLLBACK');throw e;}}};
 const i={actor:randomUUID(),role:'REPAIR_CREW',environment:'http://fixture/api/v1',scope:'session-A',partition:'unused'};let current=i;
 const m=load({'./crewRepairDraft':repairDraft,'./crewOfflineProtocol':protocol,'../offline/database':{openDatabase:()=>db,initDatabase:async()=>{},saveDraft:async(tx,id,kind,payload)=>tx.runAsync('INSERT OR REPLACE INTO local_draft(id,kind,payload) VALUES (?,?,?)',id,kind,JSON.stringify(payload))},'../offline/upload-queue':{currentQueueIdentity:()=>current,sameQueueIdentity:(a,b=current)=>JSON.stringify(a)===JSON.stringify(b)}});
 const intent=()=>({id:randomUUID(),identity:i,projectId:randomUUID(),path:'/devices',key:randomUUID(),body:'{"deviceId":"synthetic"}',proof:{kind:'device'}});
 return {m,db,get raw(){return raw;},i,intent,restart:()=>{raw.close();raw=openDatabase(filename);},current:()=>current,setCurrent:v=>current=v,switch:()=>current={...i,scope:'session-B'}};}

async function transportWriters(){
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),reg=randomUUID(),task=randomUUID();
 const draft={actor:h.i.actor,scope:h.i.scope,environment:h.i.environment,projectId:base.projectId,taskId:task,measurements:[],captures:[{id:randomUUID(),createKey:'create',completeKey:'complete',parts:[]}]};
 await h.m.writeProtectedFieldDraft(h.db,'transport','T05B_FIELD',draft,draft);
 await j.prepare({...base,proof:{kind:'signed-field-batch',registrationId:reg},body:JSON.stringify({operations:[{kind:'FIELD_SUBMISSION',taskId:task,fieldSubmission:{evidence:[]}}]})});
 h.switch();const current=h.current(),next=await h.m.openOfflineJournal(current,h.db);
 await next.confirmSession({id:randomUUID(),identity:current,projectId:base.projectId,path:`/projects/${base.projectId}/offline/devices/${reg}`,key:randomUUID(),body:JSON.stringify({registrationId:reg,confirmedScope:current.scope,snapshotIds:[],revokedSnapshotIds:[]}),proof:{kind:'session-confirm',registrationId:reg,confirmedScope:current.scope,snapshotIds:[],revokedSnapshotIds:[]}},{id:reg});
 return h;
}

test('new signed intent rolls back if authority changes between preflight and journal persistence',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),intent=h.intent();let revision=1;
 const transaction=h.db.withExclusiveTransactionAsync;
 h.db.withExclusiveTransactionAsync=async fn=>{revision++;return transaction(fn);};
 const guard=async()=>{if(revision!==1)throw Error('offline_fasttrack_authority_source_required');return()=>{if(revision!==1)throw Error('offline_fasttrack_authority_source_required');};};
 await assert.rejects(j.prepare(intent,guard),/fasttrack/);
 assert.equal((await j.list()).length,0);
 h.db.withExclusiveTransactionAsync=transaction;revision=1;
 const run=h.db.runAsync;h.db.runAsync=async(...args)=>{const result=await run(...args);revision++;return result;};
 await assert.rejects(j.prepare(intent,guard),/fasttrack/);
 assert.equal((await j.list()).length,0);h.raw.close();
});

for(const competing of ['draft','assessment'])test('server-assessment start atomically excludes a competing '+competing,async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),task=randomUUID(),item=randomUUID();
 const start={...base,proof:{kind:'signed-field-batch',serverAssessmentOnly:true},body:JSON.stringify({operations:[{kind:'REPAIR_EXECUTION_START',taskId:task,repair:{resourceId:item}}]})};
 const transaction=h.db.withExclusiveTransactionAsync;
 h.db.withExclusiveTransactionAsync=async fn=>{
  h.db.withExclusiveTransactionAsync=transaction;
  if(competing==='draft')h.raw.prepare('INSERT INTO local_draft(id,kind,payload) VALUES (?,?,?)').run('concurrent-draft','T05B_FIELD',JSON.stringify({actor:h.i.actor,environment:h.i.environment,scope:'other-session',projectId:base.projectId,taskId:task}));
  else await j.prepare({...base,id:randomUUID(),key:randomUUID(),proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{kind:'REPAIR_ASSESSMENT',taskId:task,repair:{resourceId:item}}]})});
  return transaction(fn);
 };
 await assert.rejects(j.prepare(start),/repair_assessment_source_changed/);
 assert.equal((await j.list()).some(r=>r.id===start.id),false);h.raw.close();
});

test('takeover real SQLite rejects a stale caller even when writers save sequentially',async()=>{
 const h=await transportWriters();
 const original=h.raw.prepare('SELECT payload FROM local_draft WHERE id=?').get('transport').payload;
 const writerA=JSON.parse(original),writerB=JSON.parse(original);
 writerA.captures[0].parts.push({partNumber:1,etag:'confirmed-etag'});
 await h.m.writeProtectedFieldDraft(h.db,'transport','T05B_FIELD',writerA,writerA,original);
 const next=JSON.stringify(writerA);
 await assert.rejects(h.m.writeProtectedFieldDraft(h.db,'transport','T05B_FIELD',writerB,writerB,original),/cas/);
 assert.equal(h.raw.prepare('SELECT payload FROM local_draft WHERE id=?').get('transport').payload,next);h.raw.close();
});

test('takeover real SQLite preserves confirmed multipart ETags and completion body against stale saves',async()=>{
 const h=await transportWriters();
 const base=JSON.parse(h.raw.prepare('SELECT payload FROM local_draft WHERE id=?').get('transport').payload);
 base.captures=[{id:randomUUID(),createKey:'create',completeKey:'complete',parts:[{partNumber:1,etag:'confirmed-etag'}],complete:{version:'original-version',parts:[{partNumber:1,etag:'confirmed-etag'}]}}];
 h.raw.prepare('UPDATE local_draft SET payload=? WHERE id=?').run(JSON.stringify(base),'transport');
 for(const change of [d=>d.captures[0].parts=[],d=>d.captures[0].parts[0].etag='changed',d=>delete d.captures[0].complete]){
  const stale=structuredClone(base);change(stale);
  await assert.rejects(h.m.writeProtectedFieldDraft(h.db,'transport','T05B_FIELD',stale,stale),/locked/);
 }
 assert.equal(h.raw.prepare('SELECT payload FROM local_draft WHERE id=?').get('transport').payload,JSON.stringify(base));h.raw.close();
});

test('FIELD submission serializes online draft and signed intent in both directions across sessions',async()=>{
 for(const onlineFirst of [true,false]){
  const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),task=randomUUID();
  const draft={actor:h.i.actor,scope:h.i.scope,environment:h.i.environment,projectId:base.projectId,taskId:task,captures:[],measurements:[],command:{key:randomUUID(),phase:'pending'}};
  const signed={...base,proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{kind:'FIELD_SUBMISSION',taskId:task}]})};
  assert.equal(typeof h.m.writeOnlineFieldSubmissionDraft,'function');
  if(onlineFirst){await h.m.writeOnlineFieldSubmissionDraft(h.db,'field-fixture',draft);await assert.rejects(j.prepare(signed),/field_submission_pending/);}
  else {await j.prepare(signed);await assert.rejects(h.m.writeOnlineFieldSubmissionDraft(h.db,'field-fixture',draft),/field_submission_pending/);}
  h.switch();const newer=await h.m.openOfflineJournal(h.current(),h.db);
  await assert.rejects(newer.prepare({...signed,id:randomUUID(),key:randomUUID(),identity:h.current()}),/field_submission_pending/);
  assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n,1);h.raw.close();
 }
});
test('C10BC immutable journal uses SQLite INSERT/CAS, rejects key reuse and altered bytes',async()=>{const h=fixture();assert.equal(typeof h.m.openOfflineJournal,'function');const j=await h.m.openOfflineJournal(h.i,h.db),i=h.intent();const a=await j.prepare(i);assert.equal(a.phase,'PREPARED');assert.equal((await j.prepare(i)).body,i.body);await assert.rejects(j.prepare({...i,body:'{}'}),/immutable/);const pending=await j.transition(a,'IN_FLIGHT');assert.equal((await j.list())[0].phase,'IN_FLIGHT');await assert.rejects(j.transition(a,'IN_FLIGHT'),/cas/);const unknown=await j.transition(pending,'UNKNOWN_OUTCOME');assert.equal(unknown.body,i.body);assert.equal(unknown.key,i.key);assert.equal((await (await h.m.openOfflineJournal(h.i,h.db)).list())[0].phase,'UNKNOWN_OUTCOME');});
test('C10BC journal preserves pending old session and denies old-session writes',async()=>{const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),a=await j.prepare(h.intent());h.switch();await assert.rejects(j.transition(a,'IN_FLIGHT'),/session/);assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n,1);});
test('C10BC journal rejects credentials and never acknowledges without reconciliation',async()=>{const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db);await assert.rejects(j.prepare({...h.intent(),body:'{"password":"synthetic"}'}),/secret/);const a=await j.prepare(h.intent());await assert.rejects(j.transition(a,'COMMITTED_VERIFIED'),/transition/);});

test('retired 42A intent creation is refused while existing journal rows stay readable', async () => {
 const h = fixture(), journal = await h.m.openOfflineJournal(h.i, h.db);
 const prefix = 'c10bc:' + JSON.stringify([h.i.environment, h.i.actor, h.i.role]) + ':';
 const insert = h.raw.prepare('INSERT INTO local_draft (id, kind, payload) VALUES (?, ?, ?)');
 for (const kind of ['handover-import', 'handover-export', 'handover-artifact']) {
  const intent = { ...h.intent(), proof: { kind } };
  const record = { ...intent, schema: 1, phase: 'UNKNOWN_OUTCOME' };
  await assert.rejects(journal.prepare(intent), /offline_write_not_admitted/);
  insert.run(prefix + record.id, kind === 'handover-artifact' ? 'C10BC_HANDOVER_ARTIFACT_V1' : 'C10BC_IMMUTABLE_COMMAND_V1', JSON.stringify(record));
  const stored = kind === 'handover-artifact' ? await journal.readArtifact(record.id) : (await journal.list()).find(row => row.id === record.id);
  assert.equal(JSON.stringify(stored), JSON.stringify(record));
 }
 assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n, 3);
 h.raw.close();
});

test('C10BC SQLite close/reopen preserves IN_FLIGHT bytes/key and isolates actor/environment',withTestFixture('c10bc-journal', async temp => {
 const filename=require('node:path').join(temp.root,'journal.sqlite');
 const h=fixture(filename, temp.openDatabase),j=await h.m.openOfflineJournal(h.i,h.db),intent=h.intent();
 const prepared=await j.prepare(intent);await j.transition(prepared,'IN_FLIGHT');h.restart();
 const reopened=await h.m.openOfflineJournal(h.i,h.db),r=(await reopened.list())[0];assert.equal(r.phase,'IN_FLIGHT');assert.equal(r.body,intent.body);assert.equal(r.key,intent.key);
 for(const changed of [{...h.i,actor:randomUUID()},{...h.i,environment:'https://other.test/api/v1'}]){h.setCurrent(changed);assert.equal((await (await h.m.openOfflineJournal(changed,h.db)).list()).length,0);}
 h.setCurrent({...h.i,scope:'new-session'});const newer=await h.m.openOfflineJournal(h.current(),h.db);assert.equal((await newer.list())[0].phase,'IN_FLIGHT');await assert.rejects(newer.transition(r,'UNKNOWN_OUTCOME'),/session/);
 h.raw.close();
}));

test('Safety journal blocks a second pending command for the same measure across sessions',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),measureId=randomUUID();
 const first={...h.intent(),proof:{kind:'safety',resource:{measureId}}};await j.prepare(first);
 await assert.rejects(j.prepare({...first,id:randomUUID(),key:randomUUID()}),/safety_pending_command/);
 h.switch();const newer=await h.m.openOfflineJournal(h.current(),h.db);
 await assert.rejects(newer.prepare({...first,identity:h.current(),id:randomUUID(),key:randomUUID()}),/safety_pending_command/);
 assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n,1);h.raw.close();
});
test('C10BC journal rejects cyclic proof and rolled back write preserves row count',async()=>{const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),proof={};proof.self=proof;await assert.rejects(j.prepare({...h.intent(),proof}),/invalid/);assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n,0);});

test('Review journal serializes pending requests per item across sessions and allows another item',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),itemId=randomUUID();
 const first={...h.intent(),proof:{kind:'review-request',resource:{itemId}}};await j.prepare(first);
 await assert.rejects(j.prepare({...first,id:randomUUID(),key:randomUUID()}),/review_pending_command/);
 h.switch();const newer=await h.m.openOfflineJournal(h.current(),h.db);
 await assert.rejects(newer.prepare({...first,identity:h.current(),id:randomUUID(),key:randomUUID()}),/review_pending_command/);
 await newer.prepare({...first,identity:h.current(),id:randomUUID(),key:randomUUID(),proof:{kind:'review-request',resource:{itemId:randomUUID()}}});
 assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n,2);h.raw.close();
});

test('FINAL real SQLite checkpoints persist partial origins across reopen without modifying command or phase',withTestFixture('c10bc-journal', async temp => {
 const filename=require('node:path').join(temp.root,'journal.sqlite');
 const h=fixture(filename, temp.openDatabase),j=await h.m.openOfflineJournal(h.i,h.db),intent=h.intent();
 const pending=await j.transition(await j.prepare(intent),'IN_FLIGHT');const unknown=await j.transition(pending,'UNKNOWN_OUTCOME');
 const fact={originId:randomUUID(),effectId:randomUUID(),canonicalOriginId:randomUUID(),kind:'FIELD_START',serverBatchId:null,state:'COMMITTED',serverReceivedAt:'2026-10-28T00:00:00Z'};
 const observed=await j.checkpoint(unknown,[fact]);assert.equal(observed.phase,'UNKNOWN_OUTCOME');assert.equal(observed.body,intent.body);assert.equal(observed.key,intent.key);
 await assert.rejects(j.checkpoint(unknown,[fact]),/cas/);await assert.rejects(j.checkpoint(observed,[{...fact,canonicalOriginId:randomUUID()}]),/conflict/);
 h.restart();const reopened=await h.m.openOfflineJournal(h.i,h.db),actual=(await reopened.list())[0];assert.equal(JSON.stringify(actual.verifiedItems),JSON.stringify([fact]));
 const withBatch=await reopened.checkpoint(actual,[{...fact,serverBatchId:randomUUID()}]);await assert.rejects(reopened.checkpoint(withBatch,[fact]),/conflict/);
 h.switch();await assert.rejects(reopened.checkpoint(withBatch,[fact]),/session/);assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n,1);
 h.raw.close();
}));
test('FINAL corrupt row identity cannot adopt another pending journal record',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),r=await j.prepare(h.intent());
 h.raw.prepare('UPDATE local_draft SET payload=?').run(JSON.stringify({...r,id:randomUUID()}));await assert.rejects(j.list(),/owner_invalid/);assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n,1);h.raw.close();
});
test('FINAL duplicate command key with different identity/body rejects and retains original bytes',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),intent=h.intent();await j.prepare(intent);
 await assert.rejects(j.prepare({...intent,id:randomUUID(),body:'{"deviceId":"other"}'}),/immutable/);assert.equal((await j.list())[0].body,intent.body);h.raw.close();
});

test('Enrollment and snapshot creation serialize durable resource identities across sessions',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent();
 const enrollment={...base,proof:{kind:'enrollment'}};await j.prepare(enrollment);
 await assert.rejects(j.prepare({...enrollment,id:randomUUID(),key:randomUUID()}),/offline_existing_intent/);
 const snapshot={...base,id:randomUUID(),key:randomUUID(),proof:{kind:'snapshot'},body:JSON.stringify({taskId:randomUUID(),deviceRegistrationId:randomUUID()})};await j.prepare(snapshot);
 await assert.rejects(j.prepare({...snapshot,id:randomUUID(),key:randomUUID()}),/offline_existing_intent/);
 h.switch();const newer=await h.m.openOfflineJournal(h.current(),h.db);
 await assert.rejects(newer.prepare({...snapshot,identity:h.current(),id:randomUUID(),key:randomUUID()}),/offline_existing_intent/);
 await newer.prepare({...snapshot,identity:h.current(),id:randomUUID(),key:randomUUID(),body:JSON.stringify({...JSON.parse(snapshot.body),taskId:randomUUID()})});
 assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n,3);h.raw.close();
});

test('FIELD start producer cannot duplicate a task or bypass an uncertain online command',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),task=randomUUID();
 const intent={...base,proof:{kind:'signed-field-batch',fieldStartTaskId:task}};
 const onlineId=`t05a-field:${h.i.actor}:${base.projectId}:${task}`;
 h.raw.prepare('INSERT INTO local_draft(id,kind,payload) VALUES (?,?,?)').run(onlineId,'T05A_FIELD_COMMAND',JSON.stringify({phase:'pending'}));
 await assert.rejects(j.prepare(intent),/reconciliation/);
 h.raw.prepare('UPDATE local_draft SET payload=? WHERE id=?').run(JSON.stringify({phase:'confirmed',readbackStatus:200}),onlineId);
 await j.prepare(intent);
 await assert.rejects(j.prepare({...intent,id:randomUUID(),key:randomUUID()}),/reconciliation/);
 h.raw.close();
});

test('online FIELD journal cannot bypass an offline intent in the shared SQLite transaction',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),task=randomUUID();
 await j.prepare({...base,proof:{kind:'signed-field-batch',fieldStartTaskId:task}});
 const command={actorId:h.i.actor,scope:h.i.scope,projectId:base.projectId,taskId:task,phase:'pending'};
 await assert.rejects(h.m.writeOnlineFieldJournal(h.db,command),/field_command_pending/);
 assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft WHERE kind=?').get('T05A_FIELD_COMMAND').n,0);
 await h.m.writeOnlineFieldJournal(h.db,{...command,taskId:randomUUID()});
 await assert.rejects(h.m.writeOnlineFieldJournal(h.db,{...command,scope:'foreign'}),/session_changed/);
 h.raw.close();
});

test('terminal signed observation survives reload, preserves positives and enforces CAS/session/source',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),origin=randomUUID(),other=randomUUID(),batch=randomUUID();
 let r=await j.prepare({...base,proof:{kind:'signed-field-batch',descriptors:[{originId:origin,kind:'FIELD_ACCEPT'},{originId:other,kind:'FIELD_START'}]},body:JSON.stringify({operations:[]})});
 r=await j.transition(r,'IN_FLIGHT');r=await j.transition(r,'RECEIVED',{batchId:batch});
 r=await j.checkpoint(r,[{originId:origin,kind:'FIELD_ACCEPT',state:'COMMITTED',effectId:randomUUID(),canonicalOriginId:randomUUID(),serverBatchId:batch,serverReceivedAt:new Date().toISOString()}]);
 const old=r,item={originId:other,kind:'FIELD_START',serverBatchId:batch,state:'REJECTED',code:'concurrency_conflict',serverReceivedAt:new Date().toISOString()};
 r=await j.checkpointTerminal(r,item);
 const reloaded=(await (await h.m.openOfflineJournal(h.i,h.db)).list())[0];assert.equal(JSON.stringify(reloaded),JSON.stringify(r));
 assert.equal(r.phase,'RECEIVED');assert.equal(r.verifiedItems.length,1);assert.equal(r.body,old.body);assert.equal(r.key,old.key);
 await assert.rejects(j.transition(r,'IN_FLIGHT'),/terminal/);
 await assert.rejects(j.transition(r,'RECONCILED'),/terminal/);
 await assert.rejects(j.checkpointTerminal(old,item),/cas/);
 await assert.rejects(j.checkpointTerminal(r,{...item,originId:origin}),/terminal/);
 await assert.rejects(j.checkpointTerminal(r,{...item,serverBatchId:randomUUID()}),/terminal/);
 await assert.rejects(j.checkpointTerminal(r,{...item,state:'CONFLICT'}),/conflict/);
 await assert.rejects(j.checkpointTerminal({...r,proof:{kind:'snapshot'}},item),/phase/);
 h.switch();await assert.rejects(j.checkpointTerminal(r,item),/session/);h.raw.close();
});

test('explicit FastTrack expiry recheck requires pinned binding and retains exact signed bytes and history',withTestFixture('fast-track-recheck',async temp=>{
 const h=fixture(temp.directory()+'/journal.db',file=>temp.openDatabase(file));
 const j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),snapshotId=randomUUID(),device=randomUUID(),reg=randomUUID();
 const binding=Object.fromEntries(['taskId','assignmentId','packageId','itemId','bindingId'].map(key=>[key,randomUUID()]));
 const originId=randomUUID(),batchId=randomUUID(),assessmentId=randomUUID(),taskVersion='task-v1';
 const start={...binding,taskVersion,snapshotId,sourceDeviceId:device,kind:'REPAIR_EXECUTION_START',originId,effectId:originId,
  repair:{resourceId:binding.itemId}};
 const assessment={kind:'REPAIR_ASSESSMENT',originId:assessmentId};
 let snapshot=await j.prepare({...base,proof:{kind:'snapshot'},body:JSON.stringify({taskId:binding.taskId})});
 snapshot=await j.transition(snapshot,'IN_FLIGHT');
 snapshot=await j.transition(snapshot,'RECEIVED',{...binding,id:snapshotId,taskVersion,originalActorId:h.i.actor,deviceRegistrationId:reg,
  snapshot:{repair:{...binding,mode:'FastTrack',crewId:h.i.actor,schemaVersion:1,executeAuthority:'REVALIDATE_CURRENT_SOURCE_AT_ADMISSION'}}});
 await j.transition(snapshot,'RECONCILED');
 let row=await j.prepare({...base,id:randomUUID(),key:randomUUID(),path:`/projects/${base.projectId}/offline/sync`,
  body:JSON.stringify({signature:'test-signature',operations:[assessment,start]}),
  proof:{kind:'signed-field-batch',deviceId:device,registrationId:reg,descriptors:[assessment,start]}});
 row=await j.transition(row,'IN_FLIGHT');row=await j.transition(row,'RECEIVED',{batchId});
 row=await j.checkpoint(row,[{...assessment,state:'COMMITTED',effectId:assessmentId,canonicalOriginId:assessmentId,
  serverBatchId:batchId,serverReceivedAt:new Date().toISOString()}]);
 const refusal={originId,kind:start.kind,serverBatchId:batchId,state:'CONFLICT',
  code:'fast_track_offline_authority_not_activated',serverReceivedAt:new Date().toISOString()};
 row=await j.checkpointTerminal(row,refusal);
 await assert.rejects(j.transition(row,'IN_FLIGHT'),/terminal/);
 await assert.rejects(j.beginFastTrackExpiryReplay(row,originId,{...binding,bindingId:randomUUID()}),/source_changed/);
 let pending=await j.beginFastTrackExpiryReplay(row,originId,binding);
 await assert.rejects(j.beginFastTrackExpiryReplay(row,originId,binding),/cas/);
 pending=await j.transition(pending,'UNKNOWN_OUTCOME');
 h.restart();
 const reloaded=(await (await h.m.openOfflineJournal(h.i,h.db)).list()).find(r=>r.id===row.id);
 assert.equal(reloaded.phase,'UNKNOWN_OUTCOME');
 assert.equal(reloaded.body,row.body);
 assert.equal(reloaded.key,row.key);
 assert.equal(JSON.stringify(reloaded.verifiedItems),JSON.stringify(row.verifiedItems));
 assert.equal(JSON.stringify(reloaded.fastTrackExpiryHistory),JSON.stringify([refusal]));
 assert.equal(reloaded.terminalItems,undefined);
}));

test('snapshot refresh appends a verified version lineage without rewriting historical bytes',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),task=randomUUID();
 let old=await j.prepare({...base,body:JSON.stringify({taskId:task,deviceRegistrationId:randomUUID()}),proof:{kind:'snapshot',taskVersion:'v1'}});
 old=await j.transition(old,'IN_FLIGHT');old=await j.transition(old,'RECEIVED',{id:randomUUID()});old=await j.transition(old,'RECONCILED');
 const before=JSON.stringify(old),next={...base,id:randomUUID(),key:randomUUID(),body:old.body,proof:{kind:'snapshot',taskVersion:'v2',previousSnapshotIntentId:old.id}};
 const refreshed=await j.prepare(next);assert.equal(refreshed.phase,'PREPARED');assert.equal(JSON.stringify((await j.list())[0]),before);
 await assert.rejects(j.prepare({...next,id:randomUUID(),key:randomUUID()}),/reconciliation/);
 h.raw.close();
});

test('explicit snapshot refresh with unchanged task version retains history and rejects a concurrent successor',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent();
 let old=await j.prepare({...base,body:JSON.stringify({taskId:randomUUID(),deviceRegistrationId:randomUUID()}),proof:{kind:'snapshot',taskVersion:'v1'}});
 old=await j.transition(old,'IN_FLIGHT');old=await j.transition(old,'RECEIVED',{id:randomUUID()});old=await j.transition(old,'RECONCILED');
 const bytes=JSON.stringify(old),intent={...base,id:randomUUID(),key:randomUUID(),body:old.body,proof:{kind:'snapshot',taskVersion:'v1',previousSnapshotIntentId:old.id}};
 const fresh=await j.prepare(intent);assert.notEqual(fresh.id,old.id);assert.equal(fresh.phase,'PREPARED');
 assert.equal(JSON.stringify((await j.list())[0]),bytes);
 assert.equal((await j.prepare(intent)).key,fresh.key);
 await assert.rejects(j.prepare({...intent,id:randomUUID(),key:randomUUID()}),/reconciliation/);h.raw.close();
});

for(const mode of ['pending-snapshot','missing-version','wrong-parent','pending-batch','other-session'])test('snapshot refresh refuses '+mode,async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),task=randomUUID();
 let old=await j.prepare({...base,body:JSON.stringify({taskId:task,deviceRegistrationId:randomUUID()}),proof:{kind:'snapshot',taskVersion:'v1'}});
 if(mode!=='pending-snapshot'){old=await j.transition(old,'IN_FLIGHT');old=await j.transition(old,'RECEIVED',{id:randomUUID()});old=await j.transition(old,'RECONCILED');}
 if(mode==='pending-batch')await j.prepare({...base,id:randomUUID(),key:randomUUID(),body:JSON.stringify({operations:[{taskId:task,snapshotId:old.receipt.id}]}),proof:{kind:'signed-field-batch'}});
 if(mode==='other-session')h.switch();
 const current=await h.m.openOfflineJournal(h.current(),h.db);
 await assert.rejects(current.prepare({...base,identity:h.current(),id:randomUUID(),key:randomUUID(),body:old.body,proof:{kind:'snapshot',taskVersion:mode==='missing-version'?'':'v2',previousSnapshotIntentId:mode==='wrong-parent'?randomUUID():old.id}}));
 assert.equal(JSON.stringify((await current.list())[0]),JSON.stringify(old));h.raw.close();
});

for(const kind of ['FIELD_SUBMISSION','REPAIR_ASSESSMENT'])for(const refreshed of [false,true])test('signed command cannot persist an old snapshot after concurrent refresh '+kind+' '+refreshed,async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),task=randomUUID(),registration=randomUUID();
 try {
  let old=await j.prepare({...base,body:JSON.stringify({taskId:task,deviceRegistrationId:registration}),proof:{kind:'snapshot',taskVersion:'v1'}});
  old=await j.transition(old,'IN_FLIGHT');old=await j.transition(old,'RECEIVED',{id:randomUUID()});old=await j.transition(old,'RECONCILED');
  const oldBytes=JSON.stringify(old);
  const op={kind,taskId:task,snapshotId:old.receipt.id,...(kind==='REPAIR_ASSESSMENT'?{repair:{resourceId:randomUUID()}}:{fieldSubmission:{evidence:[]}})};
  const signed={...base,id:randomUUID(),key:randomUUID(),proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[op]})};
  // A new snapshot intent wins the transaction while hashing/signing the old source is in flight.
  let next=await j.prepare({...base,id:randomUUID(),key:randomUUID(),body:old.body,proof:{kind:'snapshot',taskVersion:'v2',previousSnapshotIntentId:old.id}});
  if(refreshed){next=await j.transition(next,'IN_FLIGHT');next=await j.transition(next,'RECEIVED',{id:randomUUID()});next=await j.transition(next,'RECONCILED');}
  await assert.rejects(j.prepare(signed),/offline_current_snapshot_required/);
  const rows=await j.list();assert.equal(rows.length,2);assert.equal(JSON.stringify(rows.find(r=>r.id===old.id)),oldBytes);
  assert.equal(rows.some(r=>r.id===signed.id),false);
  if(refreshed){
   const current=await j.prepare({...signed,body:JSON.stringify({operations:[{...op,snapshotId:next.receipt.id}]})});
   assert.equal(current.phase,'PREPARED');assert.equal(JSON.parse(current.body).operations[0].snapshotId,next.receipt.id);
  }
 } finally {h.raw.close();}
});

function putOnlineCommand(h, identity, command) {
 const prefix = `t06a:${JSON.stringify([identity.environment,identity.actor,identity.projectId,identity.taskId])}:`;
 const id = prefix + JSON.stringify([identity.scope,identity.itemId,command.key]);
 const itemVersion = 'AAAAAAAAAAA=';
 const row = {schema:1, identity, itemVersion, ifMatch:`"${itemVersion}"`, ...command};
 h.raw.prepare('INSERT INTO local_draft(id,kind,payload) VALUES (?,?,?)').run(id,'T06A_REPAIR_COMMAND',JSON.stringify(row));
 return {id,row};
}

for (const online of [false,true]) test(`signed REPAIR excludes duplicate or competing online command: ${online}`, async () => {
 const h=fixture(), task=randomUUID(), item=randomUUID(), base=h.intent();
 const owner={...h.i,scope:JSON.stringify([h.i.actor,'session-A'])};
 h.setCurrent(owner);
 const j=await h.m.openOfflineJournal(owner,h.db);
 const intent={...base,identity:owner,proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{kind:'REPAIR_ASSESSMENT',taskId:task,repair:{resourceId:item}}]})};
 if (online) {
  const {actor,environment,scope}=owner;
  putOnlineCommand(h,{actor,environment,scope,projectId:base.projectId,taskId:task,itemId:item,
   packageId:randomUUID(),bindingId:randomUUID(),assignmentId:randomUUID()},
  {key:randomUUID(),operation:'assessment',phase:'PENDING',payload:{}});
 } else await j.prepare(intent);
 await assert.rejects(j.prepare({...intent,id:randomUUID(),key:randomUUID()}),/repair.*(pending|reconciliation)/);
 h.switch();const next=await h.m.openOfflineJournal(h.current(),h.db);
 await assert.rejects(next.prepare({...intent,identity:h.current(),id:randomUUID(),key:randomUUID()}),/repair.*(pending|reconciliation)/);
 assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n,1);h.raw.close();
});

for (const fault of [null,'stale snapshot','different session','wrong receipt','pending finish']) {
 test(`signed FastTrack FINISH requires a confirmed online START: ${fault ?? 'matched'}`, async t => {
  const h=fixture();t.after(()=>h.raw.close());
  const base=h.intent(), registrationId=randomUUID(), snapshotId=randomUUID(), taskId=randomUUID();
  const {actor,environment}=h.i, scope=JSON.stringify([actor,'session-A']);
  const owner={...h.i,scope};h.setCurrent(owner);
  const identity={actor,environment,scope,projectId:base.projectId,taskId,itemId:randomUUID(),
   packageId:randomUUID(),bindingId:randomUUID(),assignmentId:randomUUID()};
  const {itemId,packageId,bindingId,assignmentId}=identity;
  const startId=randomUUID(), assessmentId=randomUUID(), firstStartId=randomUUID();
  const version='AAAAAAAAB9E=';
  putOnlineCommand(h,{...identity,scope:fault==='different session'?JSON.stringify([actor,'session-B']):scope},
   {key:randomUUID(),operation:'start',phase:'CONFIRMED',payload:{assessmentId,fieldFirstStartId:firstStartId},
    receipt:{itemVersion:version,data:{id:startId,assessmentId,firstStartId,itemId,taskId,
     timeProvenance:fault==='wrong receipt'?'UNKNOWN':'SERVER_ONLINE'}}});
  if (fault==='pending finish') {
   putOnlineCommand(h,identity,{key:randomUUID(),operation:'finish',phase:'PENDING',payload:{executionStartId:startId}});
  }
  const snapshot = {...base,schema:1,identity:owner,proof:{kind:'snapshot'},body:JSON.stringify({taskId}),phase:'RECONCILED',
   receipt:{id:snapshotId,taskVersion:version,deviceRegistrationId:registrationId,originalActorId:actor,taskId,assignmentId,
    snapshot:{repair:{schemaVersion:1,executeAuthority:'REVALIDATE_CURRENT_SOURCE_AT_ADMISSION',mode:'FastTrack',state:'InProgress',
     itemVersion:fault==='stale snapshot'?'AAAAAAAAAAA=':version,crewId:actor,taskId,assignmentId,packageId,itemId,bindingId,
     currentExecutionStartId:startId,currentAssessmentId:assessmentId,originalCrewFirstStartId:firstStartId}}}};
  h.raw.prepare('INSERT INTO local_draft(id,kind,payload) VALUES (?,?,?)').run(
   `c10bc:${JSON.stringify([environment,actor,owner.role])}:${snapshot.id}`,'C10BC_IMMUTABLE_COMMAND_V1',JSON.stringify(snapshot));
  const j=await h.m.openOfflineJournal(owner,h.db);
  const intent={...base,id:randomUUID(),key:randomUUID(),identity:owner,proof:{kind:'signed-field-batch',registrationId},
   body:JSON.stringify({operations:[{kind:'REPAIR_EXECUTION_FINISH',taskId,snapshotId,taskVersion:version,
    repair:{resourceId:itemId,finish:{executionStartId:startId}}}]})};
  if (fault) {
   await assert.rejects(j.prepare(intent),/repair_online_history_reconciliation_required/);
   assert.equal((await j.list()).length,1);
   return;
  }
  const prepared=await j.prepare(intent);
  assert.equal(prepared.body,intent.body);
  assert.equal(prepared.key,intent.key);
  await assert.rejects(j.prepare({...intent,id:randomUUID(),key:randomUUID()}),/repair_signed_command_pending/);
 });
}

for(const kind of ['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'])test('signed REPAIR rejects duplicate operation within one batch '+kind,async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),op={kind,taskId:randomUUID(),repair:{resourceId:randomUUID()}};
 await assert.rejects(j.prepare({...base,proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[op,{...op}]})}),/repair_signed_command_pending/);
 assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n,0);h.raw.close();
});

test('mixed REPAIR batch excludes online FIELD start using immutable body without metadata',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),task=randomUUID(),otherTask=randomUUID();
 const body=JSON.stringify({operations:[{kind:'FIELD_START',taskId:task},{kind:'FIELD_START',taskId:otherTask},{kind:'REPAIR_ASSESSMENT',taskId:task,repair:{resourceId:randomUUID()}}]});
 const intent={...base,proof:{kind:'signed-field-batch'},body};await j.prepare(intent);
 for(const taskId of [task,otherTask])await assert.rejects(h.m.writeOnlineFieldJournal(h.db,{actorId:h.i.actor,scope:h.i.scope,projectId:base.projectId,taskId,phase:'pending'}),/field_command_pending/);
 await assert.rejects(j.prepare({...base,id:randomUUID(),key:randomUUID(),proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{kind:'FIELD_START',taskId:otherTask}]})}),/reconciliation/);
 h.raw.close();
});

test('signed local media cannot be removed, replaced, cancelled or routed through normal create',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),task=randomUUID(),capture=randomUUID();
 const e={captureOriginId:capture,fileId:null,purpose:'BEFORE',mediaType:'image/png',checksumSha256:'a'.repeat(64),sizeBytes:68};
 const draft={actor:h.i.actor,scope:h.i.scope,environment:h.i.environment,projectId:base.projectId,taskId:task,captures:[{id:capture,uri:'sealed',vault:{id:'vault'},purpose:e.purpose,mediaType:e.mediaType,checksum:e.checksumSha256,size:68,localOnly:true}]};
 await h.m.writeProtectedFieldDraft(h.db,'media-fixture','T05B_FIELD',draft,draft);
 await j.prepare({...base,proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{kind:'FIELD_SUBMISSION',taskId:task,fieldSubmission:{evidence:[e]}}]})});
 await h.m.assertSignedFieldMediaPreserved(h.db,draft);
 for(const mutate of [d=>d.captures=[],d=>d.captures[0].checksum='b'.repeat(64),d=>d.captures[0].size++,d=>d.captures[0].cancelState='REQUESTED',d=>d.captures[0].uploadAttempt={key:'normal'}]){
  const changed=structuredClone(draft);mutate(changed);await assert.rejects(h.m.writeProtectedFieldDraft(h.db,'media-fixture','T05B_FIELD',changed,changed),/locked/);
  assert.equal(JSON.parse(h.raw.prepare("SELECT payload FROM local_draft WHERE id='media-fixture'").get().payload).captures[0].checksum,e.checksumSha256);
 }
 const progress=structuredClone(draft);progress.captures[0].offlineUpload={batchIntentId:base.id};progress.captures[0].uploadAttempt={key:'admission'};
 await h.m.assertSignedFieldMediaPreserved(h.db,progress);h.raw.close();
});

test('new-session draft write for AFTER repair claim is allowed while earlier-session signed local media row stays preserved',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),task=randomUUID(),capture=randomUUID(),item=randomUUID();
 const e={captureOriginId:capture,fileId:null,purpose:'BEFORE',mediaType:'image/jpeg',checksumSha256:'a'.repeat(64),sizeBytes:68};
 const oldDraft={actor:h.i.actor,scope:h.i.scope,environment:h.i.environment,projectId:base.projectId,taskId:task,captures:[{id:capture,uri:'sealed',vault:{id:'vault'},purpose:e.purpose,mediaType:e.mediaType,checksum:e.checksumSha256,size:68,localOnly:true}],measurements:[]};
 await h.m.writeProtectedFieldDraft(h.db,'old-session-draft','T05B_FIELD',oldDraft,oldDraft);
 await j.prepare({...base,proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{kind:'REPAIR_ASSESSMENT',taskId:task,repair:{resourceId:item,assessment:{evidence:[e]}}}]})});
 const oldBefore=h.raw.prepare("SELECT payload FROM local_draft WHERE id='old-session-draft'").get().payload;
 h.switch();
 const newDraft={actor:h.current().actor,scope:h.current().scope,environment:h.current().environment,projectId:base.projectId,taskId:task,captures:[],measurements:[],repairClaim:{finishId:randomUUID()}};
 await h.m.writeProtectedFieldDraft(h.db,'new-session-draft','T05B_FIELD',newDraft,newDraft);
 assert.equal(h.raw.prepare("SELECT payload FROM local_draft WHERE id='old-session-draft'").get().payload,oldBefore);
 assert.equal(JSON.parse(h.raw.prepare("SELECT payload FROM local_draft WHERE id='new-session-draft'").get().payload).scope,h.current().scope);
 h.raw.close();
});

test('signing cannot race a previously removed local capture into the journal',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),task=randomUUID();
 await assert.rejects(j.prepare({...base,proof:{kind:'signed-field-batch'},body:JSON.stringify({operations:[{kind:'FIELD_SUBMISSION',taskId:task,fieldSubmission:{evidence:[{captureOriginId:randomUUID(),fileId:null}]}}]})}),/signed_capture_locked/);
 assert.equal(h.raw.prepare('SELECT count(*) n FROM local_draft').get().n,0);h.raw.close();
});

test('cross-session signed-field-batch requires session-confirm for same registration and preserves old identity',async()=>{
 const h=fixture(),j1=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),regId=randomUUID(),task=randomUUID();
 const batch=await j1.prepare({...base,proof:{kind:'signed-field-batch',registrationId:regId},body:JSON.stringify({operations:[{kind:'FIELD_ACCEPT',taskId:task}]})});
 const received=await j1.transition(await j1.transition(batch,'IN_FLIGHT'),'RECEIVED',{batchId:randomUUID(),items:[],localQueueInstruction:'KEEP_UNACKNOWLEDGED_OR_CONFLICTED_ITEMS'});
 const nextIdentity={...h.i,scope:JSON.stringify([h.i.actor,'sid-2'])};
 const j2=await h.m.openOfflineJournal(nextIdentity,h.db,()=>nextIdentity);
 await assert.rejects(j2.transition(received,'IN_FLIGHT'),/offline_session_changed/);
 await j2.confirmSession({id:randomUUID(),identity:nextIdentity,projectId:base.projectId,path:`/projects/${base.projectId}/offline/devices/${regId}`,key:randomUUID(),
  body:JSON.stringify({registrationId:regId,confirmedScope:nextIdentity.scope,snapshotIds:[],revokedSnapshotIds:[]}),
  proof:{kind:'session-confirm',registrationId:regId,confirmedScope:nextIdentity.scope,snapshotIds:[],revokedSnapshotIds:[]}},{id:regId});
 const replayed=await j2.transition(received,'IN_FLIGHT');
 assert.equal(replayed.identity.scope,h.i.scope);
 const received2=await j2.transition(replayed,'RECEIVED',received.receipt);
 const reconciled=await j2.transition(received2,'RECONCILED',received.receipt);
 assert.equal(reconciled.identity.scope,h.i.scope);
 h.raw.close();
});

test('P1-A: 3-session A->B->C admission-upload prepare and transition require session-confirm and deny revoked device',async()=>{
 const h=fixture(),j1=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),regId=randomUUID(),task=randomUUID();
 const batch=await j1.prepare({...base,proof:{kind:'signed-field-batch',registrationId:regId},body:JSON.stringify({operations:[{kind:'FIELD_ACCEPT',taskId:task}]})});
 const sB={...h.i,scope:'session-B'},sC={...h.i,scope:'session-C'};
 h.setCurrent(sB);
 const jB=await h.m.openOfflineJournal(sB,h.db);
 const createId=randomUUID(),createKey=randomUUID(),createBody=JSON.stringify({admissionId:randomUUID(),captureOriginId:randomUUID()});
 const admProof={kind:'admission-upload',batchIntentId:batch.id,originId:randomUUID(),captureOriginId:randomUUID(),admissionId:randomUUID()};
 const admB=await jB.prepare({id:createId,identity:sB,projectId:base.projectId,path:'/offline/uploads',key:createKey,body:createBody,proof:admProof});
 h.setCurrent(sC);
 const jC=await h.m.openOfflineJournal(sC,h.db);
 await assert.rejects(jC.prepare({id:createId,identity:sC,projectId:base.projectId,path:'/offline/uploads',key:createKey,body:createBody,proof:admProof}),/immutable/);
 await assert.rejects(jC.transition(admB,'IN_FLIGHT'),/offline_session_changed/);
 await jC.confirmSession({id:randomUUID(),identity:sC,projectId:base.projectId,path:`/projects/${base.projectId}/offline/devices/${regId}`,key:randomUUID(),
  body:JSON.stringify({registrationId:regId,confirmedScope:sC.scope,snapshotIds:[],revokedSnapshotIds:[]}),
  proof:{kind:'session-confirm',registrationId:regId,confirmedScope:sC.scope,snapshotIds:[],revokedSnapshotIds:[]}},{id:regId});
 const reused=await jC.prepare({id:createId,identity:sC,projectId:base.projectId,path:'/offline/uploads',key:createKey,body:createBody,proof:admProof});
 assert.equal(reused.identity.scope,sB.scope);
 await assert.rejects(jC.prepare({id:createId,identity:sC,projectId:base.projectId,path:'/offline/uploads',key:createKey,body:'{"tampered":true}',proof:admProof}),/immutable/);
 const sent=await jC.transition(reused,'IN_FLIGHT');
 assert.equal(sent.identity.scope,sB.scope);
 await jC.prepare({id:randomUUID(),identity:sC,projectId:base.projectId,path:`/projects/${base.projectId}/offline/devices/${regId}/revoke`,key:randomUUID(),body:'{}',proof:{kind:'revocation',registrationId:regId}});
 await assert.rejects(jC.transition(sent,'UNKNOWN_OUTCOME'),/offline_session_changed/);
 h.raw.close();
});

test('P1-B: cross-session writeProtectedFieldDraft preserves keys/coords/binding/verified-upload and enforces CAS',async()=>{
 const h=fixture(),j1=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),regId=randomUUID(),task=randomUUID();
 const e={captureOriginId:randomUUID(),purpose:'BEFORE',mediaType:'image/jpeg',checksumSha256:'a'.repeat(64),sizeBytes:1024,fileId:null};
 const draft={actor:h.i.actor,scope:h.i.scope,environment:h.i.environment,projectId:base.projectId,taskId:task,measurements:[{code:'DEPTH',value:2.5}],
  captures:[{id:e.captureOriginId,uri:'file:///vault.rgc',vault:{id:randomUUID()},localOnly:true,createKey:'ck-1',completeKey:'cm-1',coordinates:{latitude:10.7,longitude:106.6},purpose:e.purpose,mediaType:e.mediaType,checksum:e.checksumSha256,size:e.sizeBytes,capturedAt:'2026-11-26T00:00:00Z'}]};
 await h.m.writeProtectedFieldDraft(h.db,'p1b-draft','T05B_FIELD',draft,draft);
 await j1.prepare({...base,proof:{kind:'signed-field-batch',registrationId:regId},body:JSON.stringify({operations:[{kind:'FIELD_SUBMISSION',taskId:task,fieldSubmission:{evidence:[e]}}]})});
 h.switch();
 const j2=await h.m.openOfflineJournal(h.current(),h.db);
 const progress=structuredClone(draft);progress.captures[0].offlineUpload={batchIntentId:base.id,originId:randomUUID(),admissionId:randomUUID(),createIntentId:randomUUID()};
 await assert.rejects(h.m.writeProtectedFieldDraft(h.db,'p1b-draft','T05B_FIELD',progress,progress),/offline_session_changed/);
 await j2.confirmSession({id:randomUUID(),identity:h.current(),projectId:base.projectId,path:`/projects/${base.projectId}/offline/devices/${regId}`,key:randomUUID(),
  body:JSON.stringify({registrationId:regId,confirmedScope:h.current().scope,snapshotIds:[],revokedSnapshotIds:[]}),
  proof:{kind:'session-confirm',registrationId:regId,confirmedScope:h.current().scope,snapshotIds:[],revokedSnapshotIds:[]}},{id:regId});
 await h.m.writeProtectedFieldDraft(h.db,'p1b-draft','T05B_FIELD',progress,progress);
 for(const tamper of [
  d=>{d.measurements[0].value=9.9;},
  d=>{d.captures[0].createKey='ck-2';},
  d=>{d.captures[0].completeKey='cm-2';},
  d=>{d.captures[0].coordinates={latitude:0,longitude:0};},
  d=>{d.captures[0].offlineUpload.admissionId=randomUUID();},
 ]){
  const bad=structuredClone(progress);tamper(bad);
  await assert.rejects(h.m.writeProtectedFieldDraft(h.db,'p1b-draft','T05B_FIELD',bad,bad),/locked/);
 }
 const verified=structuredClone(progress);verified.captures[0].completed=true;verified.captures[0].verified=true;
 verified.captures[0].upload={id:randomUUID(),fileId:randomUUID(),status:'VERIFIED',partSizeBytes:100,version:'v1'};
 await h.m.writeProtectedFieldDraft(h.db,'p1b-draft','T05B_FIELD',verified,verified);
 const overwrite=structuredClone(verified);overwrite.captures[0].verified=false;overwrite.captures[0].upload={...verified.captures[0].upload,status:'PENDING'};
 await assert.rejects(h.m.writeProtectedFieldDraft(h.db,'p1b-draft','T05B_FIELD',overwrite,overwrite),/locked/);
 h.raw.close();
});

test('P1-B: concurrent stale write CAS race rejects stale writer without overwriting verified upload',async()=>{
 const h=fixture(),j1=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),regId=randomUUID(),task=randomUUID();
 const e={captureOriginId:randomUUID(),purpose:'BEFORE',mediaType:'image/jpeg',checksumSha256:'b'.repeat(64),sizeBytes:2048,fileId:null};
 const draft={actor:h.i.actor,scope:h.i.scope,environment:h.i.environment,projectId:base.projectId,taskId:task,measurements:[{code:'DEPTH',value:3.0}],
  captures:[{id:e.captureOriginId,uri:'file:///vault2.rgc',vault:{id:randomUUID()},localOnly:true,createKey:'ck-r1',completeKey:'cm-r1',coordinates:{latitude:10.7,longitude:106.6},purpose:e.purpose,mediaType:e.mediaType,checksum:e.checksumSha256,size:e.sizeBytes,capturedAt:'2026-11-26T00:00:00Z'}]};
 await h.m.writeProtectedFieldDraft(h.db,'p1b-race','T05B_FIELD',draft,draft);
 await j1.prepare({...base,proof:{kind:'signed-field-batch',registrationId:regId},body:JSON.stringify({operations:[{kind:'FIELD_SUBMISSION',taskId:task,fieldSubmission:{evidence:[e]}}]})});
 h.switch();
 const j2=await h.m.openOfflineJournal(h.current(),h.db);
 await j2.confirmSession({id:randomUUID(),identity:h.current(),projectId:base.projectId,path:`/projects/${base.projectId}/offline/devices/${regId}`,key:randomUUID(),
  body:JSON.stringify({registrationId:regId,confirmedScope:h.current().scope,snapshotIds:[],revokedSnapshotIds:[]}),
  proof:{kind:'session-confirm',registrationId:regId,confirmedScope:h.current().scope,snapshotIds:[],revokedSnapshotIds:[]}},{id:regId});
 const stale=structuredClone(draft);stale.captures[0].offlineUpload={batchIntentId:base.id,originId:randomUUID(),admissionId:randomUUID(),createIntentId:randomUUID()};
 const realRun=h.db.runAsync;let raced=false;
 h.db.runAsync=async(s,...p)=>{
  if(!raced&&String(s).startsWith('UPDATE local_draft')){raced=true;return {changes:0};}
  return realRun(s,...p);
 };
 await assert.rejects(h.m.writeProtectedFieldDraft(h.db,'p1b-race','T05B_FIELD',stale,stale),/cas/);
 const stored=JSON.parse(h.raw.prepare('SELECT payload FROM local_draft WHERE id=?').get('p1b-race').payload);
 assert.equal(stored.captures[0].offlineUpload,undefined);
 h.raw.close();
});


test('interrupted old enrollment recovery uses native binding and CAS without opening ordinary transition',async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),deviceId=randomUUID();
 const binding={deviceId,signingPublicKey:'sign-public',encryptionPublicKey:'enc-public'};
 let r=await j.prepare({...base,path:`/projects/${base.projectId}/offline/devices`,body:JSON.stringify(binding),proof:{kind:'enrollment'}});
 r=await j.transition(r,'IN_FLIGHT');h.switch();const next=await h.m.openOfflineJournal(h.current(),h.db);
 await assert.rejects(next.transition(r,'UNKNOWN_OUTCOME'),/session/);
 assert.equal(typeof next.transitionDeviceRecovery,'function');
 const bytes=JSON.stringify({body:r.body,key:r.key,identity:r.identity,proof:r.proof});
 for(const bad of [{...binding,deviceId:randomUUID()},{...binding,signingPublicKey:'other'},{...binding,encryptionPublicKey:'other'}])
  await assert.rejects(next.transitionDeviceRecovery(r,'UNKNOWN_OUTCOME',bad));
 const unknown=await next.transitionDeviceRecovery(r,'UNKNOWN_OUTCOME',binding);
 await assert.rejects(next.transitionDeviceRecovery(r,'UNKNOWN_OUTCOME',binding),/cas/);
 assert.equal(JSON.stringify({body:unknown.body,key:unknown.key,identity:unknown.identity,proof:unknown.proof}),bytes);
 assert.equal((await next.list()).length,1);h.raw.close();
});
for(const change of ['no-confirm','revoked','other-registration','other-actor','other-environment','other-partition','valid'])test('old snapshot recovery is bound to current confirmed registration: '+change,async()=>{
 const h=fixture(),j=await h.m.openOfflineJournal(h.i,h.db),base=h.intent(),reg=randomUUID(),task=randomUUID();
 const binding={deviceId:randomUUID(),signingPublicKey:'sign-public',encryptionPublicKey:'enc-public'};
 let enrollment=await j.prepare({...base,path:`/projects/${base.projectId}/offline/devices`,body:JSON.stringify(binding),proof:{kind:'enrollment'}});
 enrollment=await j.transition(enrollment,'IN_FLIGHT');enrollment=await j.transition(enrollment,'RECEIVED',{...binding,id:reg});await j.transition(enrollment,'RECONCILED');
 let r=await j.prepare({...base,id:randomUUID(),key:randomUUID(),path:`/projects/${base.projectId}/offline/snapshots`,body:JSON.stringify({deviceRegistrationId:reg,taskId:task}),proof:{kind:'snapshot'}});
 r=await j.transition(r,'IN_FLIGHT');h.switch();
 if(change==='other-actor')h.setCurrent({...h.current(),actor:randomUUID()});
 if(change==='other-environment')h.setCurrent({...h.current(),environment:'https://foreign/api/v1'});
 if(change==='other-partition')h.setCurrent({...h.current(),partition:'foreign'});
 const next=await h.m.openOfflineJournal(h.current(),h.db);
 if(!['no-confirm','other-actor','other-environment','other-partition'].includes(change))await next.confirmSession({id:randomUUID(),key:randomUUID(),identity:h.current(),projectId:base.projectId,path:`/projects/${base.projectId}/offline/devices/${reg}`,body:'{}',proof:{kind:'session-confirm',registrationId:reg,confirmedScope:h.current().scope,snapshotIds:[]}},{id:reg});
 if(change==='other-registration') { const records=await next.list(); const c=records.find(x=>x.proof.kind==='session-confirm'); const fake=randomUUID(); h.raw.prepare('UPDATE local_draft SET payload=? WHERE kind=? AND payload=?').run(JSON.stringify({...c,path:`/projects/${base.projectId}/offline/devices/${fake}`,proof:{...c.proof,registrationId:fake}}),'C10BC_IMMUTABLE_COMMAND_V1',JSON.stringify(c)); }
 if(change==='revoked')await next.prepare({...base,id:randomUUID(),identity:h.current(),key:randomUUID(),proof:{kind:'revocation',registrationId:reg}});
 assert.equal(typeof next.transitionDeviceRecovery,'function');
 if(change==='valid'){const n=await next.transitionDeviceRecovery(r,'UNKNOWN_OUTCOME',binding);assert.equal(n.body,r.body);assert.equal(n.identity.scope,'session-A');}
 else await assert.rejects(next.transitionDeviceRecovery(r,'UNKNOWN_OUTCOME',binding));
 h.raw.close();
});
