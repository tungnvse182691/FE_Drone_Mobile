const { withTestFixture } = require('./helpers/test-fixture.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {harness}=new Function('require',fs.readFileSync('tests/t06b.test.cjs','utf8').split("test('T06B journal")[0]+';return {harness}')(require);
for(const status of [409,412])test('Crew recovery keeps HTTP '+status+' unresolved and replays exact intent',async()=>{
 const h=harness(),j=await h.runtime.journal(),c=await j.prepare(h.command());h.fail({response:{status}});
 await assert.rejects(h.workflow.dispatchRepair(h.identity,c.key,h.runtime));
 assert.equal((await j.read(c.key)).phase,'PENDING');await assert.rejects(j.prepare(h.command()));
 h.fail(null);assert.equal((await h.workflow.dispatchRepair(h.identity,c.key,h.runtime)).phase,'CONFIRMED');assert.deepEqual(h.calls[0],h.calls[1]);
});
test('Crew NORMAL replay rejection cannot prove an earlier timed-out command had no effect',async()=>{
 const h=harness(),j=await h.runtime.journal(),c=await j.prepare(h.command());h.fail(Error('timeout'));
 await assert.rejects(h.workflow.dispatchRepair(h.identity,c.key,h.runtime));
 h.fail({response:{status:403}});await assert.rejects(h.workflow.dispatchRepair(h.identity,c.key,h.runtime));
 assert.equal((await j.read(c.key)).phase,'PENDING');await assert.rejects(j.prepare(h.command()));
});
test('Crew restore truthful labels and shared specialized NORMAL screens',()=>{
 const read=p=>fs.readFileSync(p,'utf8');assert.match(read('src/components/crew/CrewOfflinePanel.tsx'),/Lịch sử đã xác nhận/);
 for(const p of ['progress','complete']){const s=read('app/(crew)/'+p+'.tsx');assert.match(s,/NormalRepairPanel/);assert.match(s,/CrewTaskBoundary operational=\{false\}/);assert.doesNotMatch(s,/dispatchRepair|useEffect|LockedRepairScreen/);}
 const home=read('app/(crew)/home.tsx');assert.match(home,/crewTaskDisplayCode\(task, (?:inbox.tasks|list)\)/);assert.match(home,/DisplayCodeText value=\{task.wo_code \|\| task.id\}/);
 const tasks=read('app/(crew)/tasks.tsx');assert.match(tasks,/crewTaskDisplayCode\(task, (?:inbox.tasks|list)\)/);assert.match(tasks,/Clipboard.setString\(task.wo_code \|\| task.id\)/);assert.doesNotMatch(tasks,/Chưa có mã công việc/);
});
const vm=require('node:vm'),path=require('node:path');
test('Crew specialized routes and recovery modules have no runtime import cycle',()=>{
 const ts=require('typescript'),done=new Set(),stack=[];
 function visit(file){file=path.resolve(file);if(stack.includes(file))assert.fail(stack.concat(file).map(p=>path.relative(process.cwd(),p)).join(' -> '));if(done.has(file))return;
  stack.push(file);const ast=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
  for(const n of ast.statements){if(!(ts.isImportDeclaration(n)||ts.isExportDeclaration(n))||!n.moduleSpecifier||n.isTypeOnly||n.importClause?.isTypeOnly)continue;
   const spec=n.moduleSpecifier.text;if(!spec.startsWith('.'))continue;const base=path.resolve(path.dirname(file),spec),next=['.ts','.tsx','/index.ts','/index.tsx'].map(ext=>base+ext).find(p=>fs.existsSync(p));if(next)visit(next);
  }stack.pop();done.add(file);
 }
 for(const entry of ['app/(crew)/progress.tsx','app/(crew)/complete.tsx','src/api/crewFieldDraft.ts','src/api/crewRepairWorkflow.ts'])visit(entry);
});
const scope={require:n=>n==='node:test'?{test:()=>{}}:require(n),console,process,Buffer,__dirname:path.resolve('tests'),structuredClone,setTimeout,clearTimeout,URL,Uint8Array,AbortController};
vm.runInNewContext(fs.readFileSync('tests/hardening-field.test.cjs','utf8')+';globalThis.fieldFixtures={durableField,claimHarness};',scope);
const {durableField,claimHarness}=scope.fieldFixtures;
test('Crew FIELD starts a fresh session draft only after old resolved data and fresh task authorization',withTestFixture('crew-recovery', async temp => {
 const h=claimHarness(),old={...h.ctx,scope:JSON.stringify([h.ctx.actor,'old'])},now={...old,scope:JSON.stringify([h.ctx.actor,'new'])};
 let authorized=true,gets=0;
 const d=durableField(temp, old,{validateCrewTaskDetail:()=>{},fieldCapabilityBlock:()=>authorized?null:'field_not_in_progress',
  getFieldInspectionTaskDetailReal:async()=>{gets++;return {data:{id:now.taskId,projectId:now.projectId},etag:'"fresh"'};}});
 const source={...old,captures:[{id:'old-photo'}],measurements:[],locationProof:null};d.seed(source);
 const bytes=d.rows()[0].payload;d.reopen();d.set(now);
 await assert.rejects(d.m.loadFieldDraft(now,await d.m.openFieldRuntime(now)),/previous_session/);
 authorized=false;await assert.rejects(d.m.startNewFieldSessionDraft(now),/field_not_in_progress/);assert.equal(d.rows().length,1);
 authorized=true;const fresh=await d.m.startNewFieldSessionDraft(now);
 assert.equal(fresh.scope,now.scope);assert.equal(fresh.captures.length,0);assert.equal(d.rows()[0].payload,bytes);assert.equal(gets,2);
 await assert.rejects(d.m.startNewFieldSessionDraft(now),/field_current_draft_exists/);
 d.reopen();assert.equal((await d.m.loadFieldDraft(now,await d.m.openFieldRuntime(now))).captures.length,0);d.close();
}));
test('Crew FIELD cannot start a new draft while an old command is unresolved',withTestFixture('crew-recovery', async temp => {
 const h=claimHarness(),old={...h.ctx,scope:JSON.stringify([h.ctx.actor,'old'])},now={...old,scope:JSON.stringify([h.ctx.actor,'new'])};
 const source={...old,captures:[],measurements:[],locationProof:null,command:{key:'original',phase:'pending'}};
 const d=durableField(temp, old);d.seed(source);const bytes=d.rows()[0].payload;d.set(now);
 await assert.rejects(d.m.startNewFieldSessionDraft(now),/previous_session/);
 assert.equal(d.rows().length,1);assert.equal(d.rows()[0].payload,bytes);d.close();
}));
test('Crew FIELD old-session uncertain upload cancel survives SQLite reopen and blocks a new draft',withTestFixture('crew-recovery', async temp => {
 const h=claimHarness(),old={...h.ctx,scope:JSON.stringify([h.ctx.actor,'old-cancel'])},now={...old,scope:JSON.stringify([h.ctx.actor,'new-cancel'])};
 const source={...old,captures:[{id:'photo',uri:'file://kept',parts:[],upload:{id:'old-upload',status:'UPLOADING'},cancelState:'UNKNOWN'}],measurements:[],locationProof:null};
 const d=durableField(temp, old);d.seed(source);const bytes=d.rows()[0].payload;d.reopen();d.set(now);
 await assert.rejects(d.m.loadFieldDraft(now,await d.m.openFieldRuntime(now)),/previous_session/);
 await assert.rejects(d.m.startNewFieldSessionDraft(now),/previous_session/);
 assert.equal(d.rows()[0].payload,bytes);assert.equal(d.rows()[0].payload.includes('file://kept'),true);d.close();
}));
for(const status of [401,409,412])test('Crew FIELD old sid '+status+' exact replay is additive and survives reopen',withTestFixture('crew-recovery', async temp => {
 const h=claimHarness(),old={...h.ctx,scope:JSON.stringify([h.ctx.actor,'old'])},now={...old,scope:JSON.stringify([h.ctx.actor,'new'])};
 const submission=require('node:crypto').randomUUID(),body={originId:require('node:crypto').randomUUID(),startOriginId:require('node:crypto').randomUUID(),parentSubmissionId:null,evidence:[],measurements:[]};
 const source={...old,captures:[],measurements:[],locationProof:null,command:{key:'exact-key',body,assignmentId:require('node:crypto').randomUUID(),ifMatch:'"AAAAAAAAB9E="',phase:'rejected',rejectionStatus:status}};
 const task={id:old.taskId,projectId:old.projectId,assignedToUserId:old.actor,assignmentId:source.command.assignmentId,firstStartOriginId:body.startOriginId};let posts=0;
 const api={validateCrewTaskDetail:()=>{},getFieldInspectionTaskDetailReal:async()=>({data:task,etag:source.command.ifMatch}),
 submitFieldTaskReal:async(...args)=>{posts++;assert.equal(JSON.stringify(args),JSON.stringify([old.projectId,old.taskId,body,source.command.ifMatch,'exact-key']));return {data:{id:submission,taskId:old.taskId}};},
 getFieldSubmissionDetailReal:async()=>({data:{id:submission,taskId:old.taskId,contentHash:'real-readback',parentId:null}})};
 const d=durableField(temp, old,api);d.seed(source);const original=d.rows()[0].payload;d.reopen();d.set(now);
 await assert.rejects(d.m.reconcileFieldDraft(now),/unknown_outcome/);assert.equal(posts,0);
 const done=await d.m.reconcileFieldDraft(now,true);assert.equal(done.command.phase,'confirmed');assert.equal(d.rows()[0].payload,original);assert.equal(posts,1);
 d.reopen();assert.equal((await d.m.readFieldRecovery(now)).draft.command.phase,'confirmed');
 const next=await d.m.acknowledgeFieldResult(now);assert.equal(next.scope,now.scope);assert.equal(next.captures.length,0);assert.equal(d.rows()[0].payload,original);d.reopen();assert.equal((await d.m.loadFieldDraft(now,await d.m.openFieldRuntime(now))).command,undefined);d.close();
}));
test('Crew FIELD same-session confirmed intent is never overwritten by next revision',withTestFixture('crew-recovery', async temp => {
 const h=claimHarness(),c={...h.ctx,scope:JSON.stringify([h.ctx.actor,'same'])},source={...h.d,...c};
 source.command={key:'saved-key',body:{startOriginId:'first'},assignmentId:'assigned',ifMatch:'"AAAAAAAAB9E="',phase:'confirmed',responseId:require('node:crypto').randomUUID()};
 const d=durableField(temp, c,{validateCrewTaskDetail:()=>{},getFieldInspectionTaskDetailReal:async()=>({data:{assignmentId:'assigned',firstStartOriginId:'first'},etag:'"AAAAAAAAB9E="'})});
 delete source.repairClaim;d.seed(source);const bytes=d.rows()[0].payload;
 await d.m.acknowledgeFieldResult(c);assert.equal(d.rows()[0].payload,bytes);assert.equal(d.rows().filter(r=>r.kind==='T05B_FIELD').length,2);d.reopen();assert.equal((await d.m.loadFieldDraft(c,await d.m.openFieldRuntime(c))).command,undefined);d.close();
}));
test('Crew FIELD durable overlay preserves pending source and rejects rollback or changed command',withTestFixture('crew-recovery', async temp => {
 const h=claimHarness(),c={...h.ctx,scope:JSON.stringify([h.ctx.actor,'same'])};
 const source={...c,captures:[],measurements:[],locationProof:null,command:{key:'durable',body:{originId:require('node:crypto').randomUUID()},assignmentId:'assignment',ifMatch:'"AAAAAAAAB9E="',phase:'pending'}};
 const d=durableField(temp, c);d.seed(source);const original=d.rows()[0].payload;
 let r=await d.m.openFieldRuntime(c);const ack=structuredClone(source);ack.command.phase='acknowledged';ack.command.responseId=require('node:crypto').randomUUID();await r.write(ack);
 assert.equal(d.rows()[0].payload,original);d.reopen();r=await d.m.openFieldRuntime(c);assert.equal((await r.read()).command.phase,'acknowledged');
 await assert.rejects(r.write(source),/field_draft_invalid/);
 const changed=structuredClone(ack);changed.command.ifMatch='"AAAAAAAAB9I="';await assert.rejects(r.write(changed),/field_draft_invalid/);
 const confirmed=structuredClone(ack);confirmed.command.phase='confirmed';await r.write(confirmed);d.reopen();assert.equal((await (await d.m.openFieldRuntime(c)).read()).command.phase,'confirmed');assert.equal(d.rows()[0].payload,original);
 d.set({...c,actor:require('node:crypto').randomUUID()});await assert.rejects(r.read(),/field_session_changed/);d.close();
}));

test('Crew definitive rejection requires explicit verified resolution before a new assessment',async()=>{
 const h=harness(),j=await h.runtime.journal(),c=await j.prepare(h.command());h.fail({response:{status:422,data:{code:'repair_input_invalid'}}});
 await assert.rejects(h.workflow.dispatchRepair(h.identity,c.key,h.runtime));const bytes=h.raw.prepare('SELECT payload FROM local_draft WHERE kind=?').get('T06A_REPAIR_COMMAND').payload;
 await assert.rejects(h.workflow.prepareRepairAssessment(h.identity,h.draft(),h.runtime));
 await h.workflow.resolveRepairRejection(h.identity,c.key,h.runtime);
 const replacement=await h.workflow.prepareRepairAssessment(h.identity,h.draft(),h.runtime);
 assert.notEqual(replacement.key,c.key);assert.equal(h.raw.prepare('SELECT payload FROM local_draft WHERE kind=? ORDER BY rowid').all('T06A_REPAIR_COMMAND')[0].payload,bytes);
 assert.equal((await j.history())[0].phase,'REJECTED');assert.equal((await j.history())[0].rejectionResolved,true);
});
for(const change of ['unknown','legacy','version','binding','session'])test('Crew rejection resolution fails closed for '+change,async()=>{
 const h=harness(),j=await h.runtime.journal(),c=await j.prepare(h.command());h.fail(change==='unknown'?Error('timeout'):{response:{status:403}});
 await assert.rejects(h.workflow.dispatchRepair(h.identity,c.key,h.runtime));
 if(change==='legacy')h.raw.prepare('DELETE FROM local_draft WHERE kind=?').run('CREW_REPAIR_REJECTION_PROOF');
 if(change==='version')h.task.repairContext.itemVersion='AAAAAAAAAAM=';
 if(change==='binding')h.task.repairContext.bindingId=require('node:crypto').randomUUID();
 if(change==='session')h.switch();
 await assert.rejects(h.workflow.resolveRepairRejection(h.identity,c.key,h.runtime));await assert.rejects(j.prepare(h.command()));
});
vm.runInNewContext(';globalThis.repairFixtures=sandbox.fixtures;',scope);
const repairFixtures=scope.repairFixtures;
for(const op of ['start','finish','attempt'])test('Crew explicit definitive '+op+' recovery keeps original bytes and permits one corrected intent',async()=>{
 const h=op==='start'?harness():op==='finish'?await repairFixtures.started():await repairFixtures.finishedForIntake();
 if(op==='start'){const j=await h.runtime.journal(),a=await j.prepare(h.command());await h.workflow.dispatchRepair(h.identity,a.key,h.runtime);}
 const prepare=()=>h.workflow[op==='start'?'prepareRepairStart':op==='finish'?'prepareRepairFinish':'prepareRepairAttempt'](h.identity,h.runtime);
 const method=op==='start'?'startRepairExecutionReal':op==='finish'?'finishRepairExecutionReal':'submitRepairAttemptReal';
 const command=await prepare(),send=h.runtime.api[method];h.runtime.api[method]=async()=>{throw {response:{status:422}};};
 await assert.rejects(h.workflow.dispatchRepair(h.identity,command.key,h.runtime));
 const j=await h.runtime.journal(),before=(await j.historicalRead(command.key)),bytes=JSON.stringify(before);
 await assert.rejects(prepare());await h.workflow.resolveRepairRejection(h.identity,command.key,h.runtime);
 const replacement=await prepare();assert.notEqual(replacement.key,command.key);h.runtime.api[method]=send;
 assert.equal((await h.workflow.dispatchRepair(h.identity,replacement.key,h.runtime)).phase,'CONFIRMED');
 const after=await j.historicalRead(command.key);delete after.rejectionResolved;assert.equal(JSON.stringify(after),bytes);
 assert.equal((await h.workflow.readRepairHistory(h.identity,h.runtime)).filter(c=>c.operation===op).length,1);
});
test('Crew rejection proof/resolution survive SQLite close/reopen and require new session confirmation until consumed',withTestFixture('crew-recovery', async temp => {
 const file=path.join(temp.root,'journal.db');
 const h=harness({file, openDatabase:temp.openDatabase}),j=await h.runtime.journal(),c=await j.prepare(h.command());h.fail({response:{status:422}});
 await assert.rejects(h.workflow.dispatchRepair(h.identity,c.key,h.runtime));const original=h.raw.prepare('SELECT payload FROM local_draft WHERE kind=?').get('T06A_REPAIR_COMMAND').payload;
 h.reopen();await h.workflow.resolveRepairRejection(h.identity,c.key,h.runtime);h.reopen();assert.equal((await (await h.runtime.journal()).history())[0].rejectionResolved,true);
 const i=h.switch();h.runtime.journal=identity=>h.runtime.current()&&jFactory(identity);
 // Reuse the real journal module with the reopened SQLite port and current identity.
 const jFactory=identity=>repairFixtures.load('src/api/crewRepairDraft.ts',{'./crewApi':h.api,'../offline/database':{openDatabase:()=>h.port,initDatabase:async()=>{}},'./authApi':{},'./client':{}}).openRepairJournal(identity,h.runtime.current);
 assert.equal((await (await h.runtime.journal(i)).history())[0].rejectionResolved,undefined);
 await assert.rejects(h.workflow.prepareRepairAssessment(i,{...h.draft(),...i},h.runtime));
 await h.workflow.resolveRepairRejection(i,c.key,h.runtime);const replacement=await h.workflow.prepareRepairAssessment(i,{...h.draft(),...i},h.runtime);
 h.fail(null);await h.workflow.dispatchRepair(i,replacement.key,h.runtime);h.reopen();
 assert.equal(h.raw.prepare('SELECT payload FROM local_draft WHERE kind=? ORDER BY rowid').all('T06A_REPAIR_COMMAND')[0].payload,original);
 const third={...i,scope:JSON.stringify([i.actor,'C'])};h.runtime.current=()=>third;h.runtime.fieldDraft=async()=>({...h.draft(),...third});
 const next=await h.workflow.prepareRepairStart(third,h.runtime);assert.equal(next.operation,'start');h.raw.close();
}));
test('Crew timeout then late HTTP rejection never creates definitive proof or replacement key',async()=>{
 const h=harness(),j=await h.runtime.journal(),c=await j.prepare(h.command());let reject;
 const late=new Promise((_,r)=>reject=r);h.runtime.api.submitRepairAssessmentReal=()=>late;
 const pending=h.workflow.dispatchRepair(h.identity,c.key,h.runtime);await new Promise(r=>setImmediate(r));h.switch();reject({response:{status:422}});await assert.rejects(pending);
 assert.equal(h.raw.prepare('SELECT COUNT(*) AS n FROM local_draft WHERE kind=?').get('CREW_REPAIR_REJECTION_PROOF').n,0);
 assert.equal(JSON.parse(h.raw.prepare('SELECT payload FROM local_draft WHERE kind=?').get('T06A_REPAIR_COMMAND').payload).phase,'PENDING');
});
const {screen:mount,deferred}=require('./helpers/roadfe-screen.cjs');
const visitScope={require,setTimeout,clearTimeout,Uint8Array,AbortController,URL};
vm.runInNewContext(fs.readFileSync('tests/t05b.test.cjs','utf8').split("test('T05B FIELD")[0]+";globalThis.visit=load('src/api/crewFieldDraft.ts');",visitScope);
function normalScreen(stage,rows=[],extra={},mode,signedSource=async()=>{throw Error('no_signed_assessment');},detailOverrides={}){
 const h=harness(),assessment=h.command();
 let current=h.identity,history=rows.map(row=>row.operation==='assessment'
   ?{identity:assessment.identity,payload:assessment.payload,...row}:row),posts=0,resolutions=0;
 const journal={repairAssessmentMatchesDraft:h.assessmentMatchesDraft,currentRepairIdentity:()=>current,sameRepairIdentity:(a,b)=>!!a&&!!b&&['actor','scope','environment','taskId','projectId'].every(k=>a[k]===b[k])};
 const detail={...h.task,...(mode==='CONDITIONAL_FT'?{mode,repairContext:{...h.task.repairContext,mode:'FAST_TRACK'}}:{}),...detailOverrides};
 const s=mount('app/(crew)/wo-detail.tsx',{exportName:'NormalRepairBootstrap',props:{stage,task:{id:h.identity.taskId,projectId:h.identity.projectId,detail,etag:'"'+h.task.version+'"'}},modules:{
  'expo-crypto':{randomUUID:require('node:crypto').randomUUID},'../../src/offline/database':{},'./tasks':{useCrewIdentity:()=>({scope:current?.scope,user:current?{id:current.actor}:null})},
  '../../src/hooks/useRepairBootstrap':{useRepairBootstrap:()=>({status:'ready',repairContext:detail.repairContext,reload:async()=>{}})},
  '../../src/api/crewApi':h.api,'../../src/api/crewRepairDraft':journal,
  '../../src/api/crewSignedRepairClaim':{readCurrentSignedRepairClaim:async()=>{throw Error('no_signed_finish');},readCurrentSignedRepairAssessment:signedSource},
  '../../src/api/crewRepairWorkflow':{readRepairHistory:async()=>history,readRepairFieldDraft:async()=>h.draft(),repairErrorMessage:e=>e.message,
   resolveRepairRejection:async()=>{resolutions++;history=history.map(c=>({...c,rejectionResolved:true}));},dispatchRepair:async()=>{posts++;return {phase:'CONFIRMED'};},...extra},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Chip':{Chip:'Chip'},'../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:visitScope.visit.fieldVisitObservationAllowed,validateFieldVisitObservation:visitScope.visit.validateFieldVisitObservation,},'../../src/components/Card':{Card:'Card'},'../../src/components/crew/CrewTaskFacts':{CrewTaskFacts:'CrewTaskFacts'},
 }});return {s,posts:()=>posts,resolutions:()=>resolutions,switch:()=>current=null};
}
test('Crew Hybrid keeps replacement START after a resolved rejection is reloaded',async()=>{
 const f=normalScreen('progress',[{operation:'start',phase:'REJECTED',key:'old-start',rejectionResolved:true}],{},'CONDITIONAL_FT',async()=>({assessmentId:'signed-assessment'}));
 f.s.render();await f.s.flush();
 assert.ok(f.s.nodes().some(n=>n.props.title==='Bắt đầu thi công khi có mạng'&&!n.props.disabled));
 assert.equal(f.posts(),0);f.s.unmount();
});

test('Crew Hybrid exposes an explicit online start only after validated signed assessment and discards stale session results',async()=>{
 const f=normalScreen('progress',[],{},'CONDITIONAL_FT',async()=>({assessmentId:'signed-assessment'}));
 f.s.render();await f.s.flush();
 assert.ok(f.s.nodes().some(n=>n.props.title==='Bắt đầu thi công khi có mạng'&&!n.props.disabled));
 assert.ok(!f.s.nodes().some(n=>n.props.title==='Gửi đánh giá trước sửa'));
 assert.ok(JSON.stringify(f.s.nodes()).includes('Đánh giá đã đồng bộ'));
 assert.equal(f.posts(),0);f.s.unmount();
 const wait=deferred(),g=normalScreen('progress',[],{},'CONDITIONAL_FT',()=>wait.promise);
 g.s.render();await g.s.flush();g.switch();wait.resolve({assessmentId:'signed-assessment'});await g.s.flush();
 assert.ok(!g.s.nodes().some(n=>n.props.title==='Bắt đầu thi công khi có mạng'));g.s.unmount();
 const k=normalScreen('progress',[],{},'CONDITIONAL_FT');k.s.render();await k.s.flush();
 assert.ok(!k.s.nodes().some(n=>n.props.title==='Bắt đầu thi công khi có mạng'));k.s.unmount();
});
for(const stage of ['progress','closeout'])test('Crew mounted '+stage+' filters actual action groups without a second dispatcher',async()=>{
 const f=normalScreen(stage);f.s.render();await f.s.flush();const titles=f.s.nodes().filter(n=>n.type==='Button').map(n=>n.props.title);
 assert.equal(titles.includes('Gửi đánh giá trước sửa'),stage==='progress');
 for(const title of ['Bắt đầu thi công','Kết thúc thi công','Chụp ảnh sau sửa'])assert.equal(titles.includes(title),false,'future steps are guidance, not dead buttons');
 assert.equal(titles.includes('Gửi hồ sơ hoàn tất'),false);
 assert.equal(f.posts(),0);f.s.unmount();
});
test('Crew progress keeps the next action before optional plan and expands steps without sending commands',async()=>{
 const f=normalScreen('progress');f.s.render();await f.s.flush();
 let nodes=f.s.nodes();
 const action=nodes.findIndex(n=>n.props.title==='Gửi đánh giá trước sửa');
 const plan=nodes.findIndex(n=>n.type==='Text'&&n.props.children?.includes('Phương án xử lý'));
 assert.ok(action>=0&&plan===-1,'optional plan is collapsed behind the next action');
 f.s.nodes().find(n=>n.props.title==='Xem lịch sử và thông tin kỹ thuật').props.onPress();await f.s.flush();
 assert.ok(f.s.nodes().findIndex(n=>n.type==='Text'&&n.props.children?.includes('Phương án xử lý'))>action);
 assert.ok(!JSON.stringify(nodes).includes('Chụp ảnh sau sửa rồi nộp hồ sơ cho quản lý.'));
 f.s.nodes().find(n=>n.props.accessibilityLabel==='Xem các bước').props.onPress();await f.s.flush();
 assert.ok(JSON.stringify(f.s.nodes()).includes('Chụp ảnh sau sửa rồi nộp hồ sơ cho quản lý.'));
 assert.equal(f.posts(),0);
 f.s.nodes().find(n=>n.props.accessibilityLabel==='Thu gọn các bước').props.onPress();await f.s.flush();
 assert.ok(!JSON.stringify(f.s.nodes()).includes('Chụp ảnh sau sửa rồi nộp hồ sơ cho quản lý.'));
 f.s.unmount();
});
test('Crew step guidance exposes only the next repair milestone without dispatching on mount',async()=>{
 const receipt=operation=>({key:operation,operation,phase:'CONFIRMED',receipt:{data:{readiness:'READY'}}});
 for(const [rows,present,absent] of [
  [[receipt('assessment')],'Bắt đầu thi công',['Gửi đánh giá trước sửa','Kết thúc thi công']],
  [[receipt('assessment'),receipt('start')],'Kết thúc thi công',['Gửi đánh giá trước sửa','Bắt đầu thi công']],
  [[receipt('assessment'),receipt('start'),receipt('finish')],'Mở hồ sơ sau thi công',['Gửi đánh giá trước sửa','Bắt đầu thi công','Kết thúc thi công']],
 ]){
  const f=normalScreen('progress',rows);f.s.render();await f.s.flush();
  const titles=f.s.nodes().filter(n=>n.type==='Button').map(n=>n.props.title);
  assert.ok(titles.includes(present));for(const title of absent)assert.ok(!titles.includes(title));
  assert.equal(f.posts(),0);f.s.unmount();
 }
});
test('Crew assessment waits for every BEFORE photo; Fast Track offers targeted feedback without preparing a command',async()=>{
 const f=normalScreen('progress',[],{readRepairFieldDraft:async()=>({measurements:[{sampleId:'measure'}],captures:[{purpose:'BEFORE',verified:true,upload:{fileId:'file'}},{purpose:'BEFORE',verified:false}]})});
 f.s.render();await f.s.flush();
 assert.ok(!f.s.nodes().some(n=>n.props.title==='Gửi đánh giá trước sửa'));
 assert.ok(JSON.stringify(f.s.nodes()).includes('Lưu số đo và tải ảnh trước sửa để tiếp tục.'));
 assert.equal(f.posts(),0);f.s.unmount();
 let prepares=0;
 const g=normalScreen('progress',[],{
  readRepairFieldDraft:async()=>({measurements:[{sampleId:'measure',type:'DepressionDepth',dimension:'LENGTH',unit:'mm',value:23,state:'KNOWN',instrument:'Thước',method:'Đo trực tiếp',locationReason:'Chưa có GPS'}],captures:[{purpose:'BEFORE',verified:true,upload:{fileId:'file'}},{purpose:'BEFORE',verified:false}]}),
  prepareRepairAssessment:async()=>{prepares++;},
 },'CONDITIONAL_FT');
 g.s.render();await g.s.flush();
 assert.ok(!g.s.nodes().some(n=>n.props.title==='Mở ảnh bằng chứng'));
 g.s.press('Gửi đánh giá trước sửa');await g.s.flush();
 assert.ok(JSON.stringify(g.s.nodes()).includes('Tải ảnh trước sửa lên và chờ xác minh.'));
 g.s.press('Mở ảnh bằng chứng');
 assert.equal(g.s.nav.at(-1).pathname,'/(crew)/field-review');
 assert.equal(g.s.nav.at(-1).params.section,'evidence');
 assert.equal(prepares,0);assert.equal(g.posts(),0);g.s.unmount();
});
test('Crew incomplete assessment shows server reasons without technical disclosure or automatic commands',async()=>{
 const f=normalScreen('progress',[{key:'assessment',operation:'assessment',phase:'CONFIRMED',receipt:{data:{readiness:'INCOMPLETE',missingReasons:['LOCATION_UNKNOWN','REQUIRED_MEASUREMENT_MISSING','NEW_SERVER_REASON']}}}]);
 f.s.render();await f.s.flush();
 const text=JSON.stringify(f.s.nodes());
 assert.ok(text.includes('Bổ sung vị trí quan sát.'));
 assert.ok(text.includes('Bổ sung loại đo nhiệm vụ yêu cầu.'));
 assert.ok(text.includes('Liên hệ quản lý để kiểm tra điều kiện sửa nhanh.'));
 assert.ok(f.s.nodes().some(n=>n.props.title==='Mở hồ sơ để bổ sung'));
 assert.ok(!text.includes('Ảnh và số đo đã lưu được giữ nguyên. Sửa phần còn thiếu'));
 assert.ok(text.includes('Cần bổ sung đánh giá'));
 assert.ok(!text.includes('Số đo và ảnh đã sẵn sàng để gửi đánh giá.'));
 assert.ok(!f.s.nodes().some(n=>n.props.title==='Bắt đầu thi công'));
 assert.equal(f.posts(),0);
 f.switch();f.s.render();await f.s.flush();
 assert.ok(!JSON.stringify(f.s.nodes()).includes('Bổ sung loại đo nhiệm vụ yêu cầu.'));
 f.s.unmount();
});
test('Crew mounted definitive recovery requires explicit confirmation and cannot POST or survive actor switch',async()=>{
 const f=normalScreen('progress',[{key:'rejected',operation:'assessment',phase:'REJECTED'}]);f.s.render();await f.s.flush();
 f.s.press('Kiểm tra để chuẩn bị lại thao tác bị từ chối');f.s.render();assert.equal(f.resolutions(),0);
 const confirm=f.s.nodes().find(n=>n.props.title==='Xác nhận giải quyết lệnh bị từ chối').props.onPress;f.switch();await confirm();assert.equal(f.resolutions(),0);assert.equal(f.posts(),0);f.s.unmount();
 const g=normalScreen('progress',[{key:'rejected',operation:'assessment',phase:'REJECTED'}]);g.s.render();await g.s.flush();g.s.press('Kiểm tra để chuẩn bị lại thao tác bị từ chối');g.s.render();g.s.press('Xác nhận giải quyết lệnh bị từ chối');await g.s.flush();assert.equal(g.resolutions(),1);assert.equal(g.posts(),0);g.s.unmount();
});
function fieldScreen(phase,responseId){
 const h=harness(),c=h.identity;let reconciles=[];
 const draft={...c,captures:[],measurements:[],locationProof:null,command:{key:'immutable',phase,responseId}};
 const s=mount('app/(crew)/field-review.tsx',{expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',props:{task:{id:c.taskId,projectId:c.projectId,task_mode:'NORMAL',detail:h.task}},modules:{
  'expo-crypto':{randomUUID:require('node:crypto').randomUUID},'./tasks':{useCrewIdentity:()=>({scope:c.scope,user:{id:c.actor}}),TASK_MODE_CHIP:{NORMAL:{label:'Theo kế hoạch'}}},
  '../../src/api/crewApi':{fieldCapabilityBlock:()=>null,validateCrewTaskDetail:()=>{},getFieldInspectionTaskDetailReal:async()=>({data:h.task,etag:'"'+h.task.version+'"'})},
  '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:visitScope.visit.fieldVisitObservationAllowed,validateFieldVisitObservation:visitScope.visit.validateFieldVisitObservation,currentFieldContext:()=>c,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>draft,measurementTemplate:()=>null,fieldDraftPending:d=>['pending','acknowledged'].includes(d.command?.phase),reconcileFieldDraft:async(...args)=>{reconciles.push(args);return draft;}},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
 }});return {s,reconciles};
}
test('Crew FIELD groups reassignment into one notice and opens saved drafts read-only',async()=>{
 const h=harness(),c=h.identity;
 const reassigned={response:{status:403,data:{code:'field_assignment_reassigned'}}};
 const s=mount('app/(crew)/field-review.tsx',{expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',props:{task:{id:c.taskId,projectId:c.projectId,task_mode:'MEASURE_ONLY',status:'InProgress',title:'Nhiệm vụ đo kiểm'}},modules:{
  'expo-crypto':{randomUUID:require('node:crypto').randomUUID},
  './tasks':{useCrewIdentity:()=>({scope:c.scope,user:{id:c.actor}}),TASK_MODE_CHIP:{MEASURE_ONLY:{label:'Chỉ đo kiểm'}}},
  '../../src/api/crewApi':{getFieldInspectionTaskDetailReal:async()=>{throw reassigned;},crewLocalReadUnavailable:()=>false},
  '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:visitScope.visit.fieldVisitObservationAllowed,validateFieldVisitObservation:visitScope.visit.validateFieldVisitObservation,currentFieldContext:()=>c,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>{throw Error('field_assignment_reassigned');},fieldErrorMessage:e=>e.message,fieldDraftPending:()=>false},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
 }});
 s.render();await s.flush();
 const copy=s.nodes().filter(n=>n.type==='Text').flatMap(n=>n.props.children);
 assert.equal(copy.filter(value=>value==='Công việc đã được luân chuyển').length,1);
 assert.doesNotMatch(copy.join(' '),/Hồ sơ cần kiểm tra kết quả|Chưa đọc được hồ sơ cũ/);
 assert.equal(s.nodes().filter(n=>n.type==='Card').length,1);
 assert.equal(s.nodes().some(n=>n.type==='CrewTaskStatus'),false);
 assert.deepEqual(s.nodes().filter(n=>n.type==='Button').map(n=>n.props.title),['Xem nháp đã lưu']);
 s.press('Xem nháp đã lưu');
 assert.equal(s.nav.at(-1).pathname,'/(crew)/sync-details');
 assert.equal(s.nav.at(-1).params.section,'drafts');
 s.unmount();
});
test('Crew FIELD supplement saves local edits before camera and carries mode without remote mutation',async()=>{
 const h=harness(),c=h.identity,nav=[],events=[];let posts=0;
 const draft={...c,captures:[],measurements:[],locationProof:null};
 const s=mount('app/(crew)/field-review.tsx',{expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',props:{task:{id:c.taskId,projectId:c.projectId,task_mode:'NORMAL',detail:h.task}},
  moduleFactories:{'expo-router':({react})=>({useRouter:()=>({push:value=>{events.push('navigate');nav.push(value);}}),useLocalSearchParams:()=>({supplement:'1'}),useFocusEffect:fn=>react.useEffect(fn,[fn])})},
  modules:{'expo-crypto':{randomUUID:require('node:crypto').randomUUID},'./tasks':{useCrewIdentity:()=>({scope:c.scope,user:{id:c.actor}}),TASK_MODE_CHIP:{NORMAL:{label:'Theo kế hoạch'}}},
   '../../src/api/crewApi':{fieldCapabilityBlock:()=>null,validateCrewTaskDetail:()=>{},getFieldInspectionTaskDetailReal:async()=>({data:h.task,etag:'"fresh"'})},
   '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:visitScope.visit.fieldVisitObservationAllowed,validateFieldVisitObservation:visitScope.visit.validateFieldVisitObservation,currentFieldContext:()=>c,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>draft,saveFieldMeasurements:async()=>{events.push('save');return draft;},measurementTemplate:()=>null,fieldDraftPending:()=>false,submitFieldDraft:async()=>{posts++;}},
   '../../src/api/crewRepairDraft':{currentRepairIdentity:()=>null},'../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'}}});
 s.render();await s.flush();assert.deepEqual(events,[]);
 s.nodes().find(n=>n.props.accessibilityLabel==='Mở ảnh bằng chứng').props.onPress();s.render();
 assert.deepEqual(events,[]);s.press('Chụp / chọn ảnh');await s.flush();assert.deepEqual(events,['save','navigate']);assert.equal(nav[0].pathname,'/(crew)/viewfinder');assert.equal(nav[0].params.supplement,'1');assert.equal(posts,0);s.unmount();
});
for(const phase of ['pending','acknowledged'])test('Crew mounted FIELD '+phase+' exposes only the applicable recovery action',async()=>{
 const f=fieldScreen(phase,phase==='acknowledged'?'server-submission':undefined);f.s.render();await f.s.flush();
 const read=f.s.nodes().find(n=>n.props.title==='Kiểm tra kết quả');assert.equal(!!read,phase==='acknowledged');
 const replay=f.s.nodes().find(n=>n.props.title==='Kiểm tra lần gửi');assert.equal(!!replay,phase==='pending');
 if(phase==='acknowledged'){f.s.press('Kiểm tra kết quả');await f.s.flush();assert.equal(f.reconciles.length,1);assert.equal(f.reconciles[0][1],false);}
 else{f.s.press('Kiểm tra lần gửi');f.s.render();assert.equal(f.reconciles.length,0);assert.ok(!f.s.nodes().some(n=>n.props.title==='Kiểm tra lần gửi'),'confirmation replaces initial action');f.s.press('Hủy');f.s.render();assert.equal(f.reconciles.length,0);assert.ok(f.s.nodes().some(n=>n.props.title==='Kiểm tra lần gửi'));f.s.press('Kiểm tra lần gửi');f.s.render();f.s.press('Xác nhận gửi lại');await f.s.flush();assert.equal(f.reconciles[0][1],true);assert.equal(f.reconciles[0][2],'immutable');}
 f.s.unmount();
});
for(const phase of ['none','pending','acknowledged'])test('Crew mounted FIELD old-session '+phase+' offers only safe recovery and keeps GET read-only',async()=>{
 const h=harness(),c=h.identity,old={...c,scope:JSON.stringify([c.actor,'old'])};let posts=0,news=0,reads=0,created=false;
 const historical={...old,captures:[],measurements:[],locationProof:null,...(phase==='none'?{}:{command:{key:'original',phase,...(phase==='acknowledged'?{responseId:'response'}:{})}})};
 const s=mount('app/(crew)/field-review.tsx',{expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',props:{task:{id:c.taskId,projectId:c.projectId,task_mode:'NORMAL',detail:h.task}},modules:{
  'expo-crypto':{randomUUID:require('node:crypto').randomUUID},'./tasks':{useCrewIdentity:()=>({scope:c.scope,user:{id:c.actor}}),TASK_MODE_CHIP:{NORMAL:{label:'Theo kế hoạch'}}},
  '../../src/api/crewApi':{fieldCapabilityBlock:()=>null,validateCrewTaskDetail:()=>{},getFieldInspectionTaskDetailReal:async()=>({data:h.task,etag:'"fresh"'})},
  '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:visitScope.visit.fieldVisitObservationAllowed,validateFieldVisitObservation:visitScope.visit.validateFieldVisitObservation,currentFieldContext:()=>c,openFieldRuntime:async()=>({recoveryRead:async()=>historical}),loadFieldDraft:async()=>{if(created)return {...c,captures:[],measurements:[]};throw Error('field_previous_session_requires_reconciliation');},fieldErrorMessage:e=>e.message,measurementTemplate:()=>null,fieldDraftPending:d=>['pending','acknowledged'].includes(d.command?.phase),startNewFieldSessionDraft:async()=>{news++;created=true;},reconcileFieldDraft:async()=>{posts++;}},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
 }});s.render();await s.flush();
 const titles=s.nodes().filter(n=>n.type==='Button').map(n=>n.props.title);
 assert.equal(titles.includes('Tạo nháp trống cho phiên này'),phase==='none');
 const displayed=s.nodes().filter(n=>n.type==='Text').flatMap(n=>n.props.children).join(' ');
 assert.match(displayed,phase==='none'?/Có nháp từ lần đăng nhập trước/:/Hồ sơ cần kiểm tra kết quả/);
 assert.doesNotMatch(displayed,/Đã khóa gửi lại để tránh ghi trùng/);
 assert.equal(titles.includes('Đối soát lệnh gốc'),phase==='pending');
 assert.equal(titles.includes('Đọc lại kết quả đã lưu'),phase==='acknowledged');
 assert.equal(titles.includes('Chỉnh số đo'),false);assert.equal(posts,0);assert.equal(news,0);assert.equal(reads,0);
 assert.equal(s.nodes().filter(n=>typeof n.type==='function'&&n.type.name==='FieldErrorPanel').length,0,'recovery card already explains the old-session block');
 if(phase==='none') {
  s.press('Tạo nháp trống cho phiên này');s.render();
  assert.ok(!s.nodes().some(n=>n.props.title==='Tạo nháp trống cho phiên này'),'confirmation replaces the initial action instead of stacking it');
  assert.equal(news,0,'opening confirmation does not create a draft');
  s.press('Hủy');s.render();
  assert.equal(news,0,'cancel keeps the historical draft untouched');
  assert.ok(s.nodes().some(n=>n.props.title==='Tạo nháp trống cho phiên này'));
  assert.ok(!s.nodes().some(n=>n.props.title==='Xác nhận tạo nháp trống'));
  s.press('Tạo nháp trống cho phiên này');s.render();s.press('Xác nhận tạo nháp trống');await s.flush();
  assert.equal(news,1);assert.equal(posts,0);
  assert.ok(!JSON.stringify(s.nodes()).includes('field_previous_session_requires_reconciliation'),'successful new draft clears the stale recovery notice');
 }
 s.unmount();
});
for(const [status,phase,expectFresh,expectReconcile] of [
 ['Submitted','none',false,false],
 ['Completed','none',false,false],
 ['Submitted','pending',false,true],
 ['Submitted','acknowledged',false,true],
 ['SupplementRequired','none',true,false],
])test(`Crew FIELD old-session recovery respects taskReadOnly for ${status}/${phase}`,async()=>{
 const h=harness(),c=h.identity,old={...c,scope:JSON.stringify([c.actor,'old'])};let news=0;
 const taskState={...h.task,status};
 const historical={...old,captures:[],measurements:[],locationProof:null,...(phase==='none'?{}:{command:{key:'original',phase,...(phase==='acknowledged'?{responseId:'response'}:{})}})};
 const s=mount('app/(crew)/field-review.tsx',{expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',props:{task:{id:c.taskId,projectId:c.projectId,task_mode:'NORMAL',status,detail:taskState}},modules:{
  'expo-crypto':{randomUUID:require('node:crypto').randomUUID},'./tasks':{useCrewIdentity:()=>({scope:c.scope,user:{id:c.actor}}),TASK_MODE_CHIP:{NORMAL:{label:'Theo kế hoạch'}}},
  '../../src/api/crewApi':{fieldCapabilityBlock:()=>null,validateCrewTaskDetail:()=>{},getFieldInspectionTaskDetailReal:async()=>({data:taskState,etag:'"fresh"'})},
  '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:visitScope.visit.fieldVisitObservationAllowed,validateFieldVisitObservation:visitScope.visit.validateFieldVisitObservation,currentFieldContext:()=>c,openFieldRuntime:async()=>({recoveryRead:async()=>historical}),loadFieldDraft:async()=>{throw Error('field_previous_session_requires_reconciliation');},fieldErrorMessage:e=>e.message,measurementTemplate:()=>null,fieldDraftPending:d=>['pending','acknowledged'].includes(d.command?.phase),startNewFieldSessionDraft:async()=>{news++;},reconcileFieldDraft:async()=>historical},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
 }});s.render();await s.flush();
 const titles=s.nodes().filter(n=>n.type==='Button').map(n=>n.props.title);
 assert.equal(titles.includes('Tạo nháp trống cho phiên này'),expectFresh);
 assert.equal(titles.includes('Đối soát lệnh gốc'),expectReconcile&&phase==='pending');
 assert.equal(titles.includes('Đọc lại kết quả đã lưu'),expectReconcile&&phase==='acknowledged');
 assert.equal(news,0);
 s.unmount();
});
test('Crew explicit local editor autosaves to SQLite and reopens offline with existing evidence',withTestFixture('crew-measurement-autosave',async temp=>{
 const h=harness(),c=h.identity;let requests=0,saves=0;
 const draft=h.draft(),d=durableField(temp,c);
 draft.captures=draft.captures.map(photo=>({...photo,parts:[]}));
 d.seed(draft);
 const open=()=>mount('app/(crew)/field-review.tsx',{expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',params:{local:'1',section:'measurements'},props:{task:{id:c.taskId,projectId:c.projectId,task_mode:'NORMAL',detail:h.task,etag:'"'+h.task.version+'"'}},modules:{
  'expo-crypto':{randomUUID:require('node:crypto').randomUUID},'./tasks':{useCrewIdentity:()=>({scope:c.scope,user:{id:c.actor}}),TASK_MODE_CHIP:{NORMAL:{label:'Theo kế hoạch'}}},
  '../../src/api/crewApi':{fieldCapabilityBlock:()=>null,validateCrewTaskDetail:()=>{},getFieldInspectionTaskDetailReal:async()=>{requests++;throw Error('HTTP must not be awaited for local work');}},
  '../../src/api/crewFieldDraft':{...d.m,fieldErrorMessage:e=>e.message,saveFieldMeasurements:async(...args)=>{saves++;return d.m.saveFieldMeasurements(...args);}},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
 }});
 const edit=s=>{s.nodes().find(n=>n.props.accessibilityLabel==='Sửa Diện tích hư hại').props.onPress();s.render();};
 try {
  const s=open();s.render();await s.flush();
  assert.equal(requests,0);assert.ok(JSON.stringify(s.nodes()).includes('Đang dùng bản đã tải'));
  edit(s);s.input('Giá trị đo thực','3');s.press('Xong số đo này');await s.flush();
  assert.equal(saves,1);
  assert.match(s.nodes().find(n=>n.props.testID==='measurement-save-state').props.children.join(''),/Đã lưu nháp/);
  s.unmount();d.reopen();
  const reopened=open();reopened.render();await reopened.flush();edit(reopened);
  assert.equal(reopened.nodes().find(n=>n.props.label==='Giá trị đo thực').props.value,'3');
  const saved=await d.m.loadFieldDraft(c,await d.m.openFieldRuntime(c));
  assert.equal(saved.scope,c.scope);assert.deepEqual(structuredClone(saved.captures),draft.captures);
  assert.equal(saved.locationProof,draft.locationProof);assert.equal(saved.command,undefined);
  assert.equal(requests,0);assert.equal(saves,1);reopened.unmount();
 } finally { d.close(); }
}));

test('Crew FIELD refresh preserves local editor until GET fails, then fails closed without false empty state',async()=>{
 const h=harness(),c=h.identity;let requests=0,post=0,fail=false;
 const draft={...c,captures:[],measurements:[],locationProof:null};
 const s=mount('app/(crew)/field-review.tsx',{expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',props:{task:{id:c.taskId,projectId:c.projectId,task_mode:'NORMAL',detail:h.task}},modules:{
  'expo-crypto':{randomUUID:require('node:crypto').randomUUID},'./tasks':{useCrewIdentity:()=>({scope:c.scope,user:{id:c.actor}}),TASK_MODE_CHIP:{NORMAL:{label:'Theo kế hoạch'}}},
  '../../src/api/crewApi':{crewLocalReadUnavailable:e=>e?.isAxiosError&&!e.response&&e.code==='ERR_NETWORK',fieldCapabilityBlock:()=>null,validateCrewTaskDetail:()=>{},getFieldInspectionTaskDetailReal:async()=>{requests++;if(fail)throw Error('GET failed');return {data:h.task,etag:'"fresh"'};}},
  '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:visitScope.visit.fieldVisitObservationAllowed,validateFieldVisitObservation:visitScope.visit.validateFieldVisitObservation,currentFieldContext:()=>c,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>draft,fieldErrorMessage:e=>e.message,measurementTemplate:()=>null,fieldDraftPending:()=>false,submitFieldDraft:async()=>{post++;}},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
 }});s.render();await s.flush();assert.equal(requests,1);
 assert.ok(s.nodes().some(n=>n.props.testID==='measurement-save-state'));
 fail=true;const refresh=s.nodes().find(n=>n.props.accessibilityLabel==='Tải lại hồ sơ hiện trường');await refresh.props.onPress();await s.flush();
 assert.equal(requests,2);assert.equal(post,0);assert.ok(!s.nodes().some(n=>n.props.testID==='measurement-save-state'));
 assert.ok(!JSON.stringify(s.nodes()).includes('Chưa có lượt gửi từ máy chủ.'));s.unmount();
});
test('Crew FIELD cancel is per-photo, requires confirmation and never POSTs on mount',async()=>{
 const h=harness(),c=h.identity;let posts=0,selected=null;
 const first={id:'first',uri:'file://first',purpose:'BEFORE',coordinates:null,parts:[],size:3,upload:{id:'session-first',fileId:'file-first',status:'UPLOADING'}};
 const second={id:'second',uri:'file://second',purpose:'BEFORE',coordinates:null,parts:[],size:3,upload:{id:'session-second',fileId:'file-second',status:'VERIFIED'},verified:true};
 let draft={...c,captures:[first,second],measurements:[],locationProof:null};
 const s=mount('app/(crew)/field-review.tsx',{expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',props:{task:{id:c.taskId,projectId:c.projectId,task_mode:'NORMAL',detail:h.task}},modules:{
  'expo-crypto':{randomUUID:require('node:crypto').randomUUID},'./tasks':{useCrewIdentity:()=>({scope:c.scope,user:{id:c.actor}}),TASK_MODE_CHIP:{NORMAL:{label:'Theo kế hoạch'}}},
  '../../src/api/crewApi':{fieldCapabilityBlock:()=>null,validateCrewTaskDetail:()=>{},getFieldInspectionTaskDetailReal:async()=>({data:h.task,etag:'"fresh"'})},
  '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:visitScope.visit.fieldVisitObservationAllowed,validateFieldVisitObservation:visitScope.visit.validateFieldVisitObservation,currentFieldContext:()=>c,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>draft,measurementTemplate:()=>null,fieldDraftPending:()=>false,
   cancelFieldUpload:async(_saved,index)=>{posts++;selected=index;draft={...draft,captures:draft.captures.map((photo,i)=>i===index?{...photo,cancelState:'CONFIRMED',upload:{...photo.upload,status:'FAILED',failureCode:'upload_cancelled'}}:photo)};return draft;}},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
 }});
 s.render();await s.flush();assert.equal(posts,0);
 s.nodes().find(n=>n.props.accessibilityLabel==='Mở ảnh bằng chứng').props.onPress();s.render();assert.equal(posts,0);
 assert.equal(s.nodes().filter(n=>n.props.title==='Hủy tải lên').length,1);
 s.press('Hủy tải lên');s.render();assert.equal(posts,0);
 s.press('Xác nhận');await s.flush();
 assert.equal(posts,1);assert.equal(selected,0);assert.equal(draft.captures[1].upload.status,'VERIFIED');
 assert.ok(JSON.stringify(s.nodes()).includes('Đã hủy phiên tải'));s.unmount();
});
test('Crew correction displays only reconciled local receipts and hides late history after session switch',async()=>{
 const h=harness(),read=deferred();let current=h.identity,reads=0;
 const s=mount('app/(crew)/repair-correction.tsx',{exportName:'CrewRepairReceiptHistory',props:{task:{id:h.identity.taskId,projectId:h.identity.projectId}},modules:{
  './tasks':{useCrewIdentity:()=>({scope:current?.scope,user:current?{id:current.actor}:null})},
  '../../src/api/crewRepairDraft':{currentRepairIdentity:()=>current,sameRepairIdentity:(a,b)=>!!b&&a.scope===b.scope},
  '../../src/api/crewRepairWorkflow':{readRepairHistory:async()=>{reads++;return read.promise;},repairErrorMessage:e=>e.message},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},
 }});s.render();await s.flush();assert.equal(reads,1);current=null;s.render();read.resolve([{key:'receipt',operation:'attempt',phase:'CONFIRMED',receipt:{data:{intakeReadiness:'READY'}}}]);await s.flush();assert.ok(!JSON.stringify(s.nodes()).includes('Hồ sơ đủ thông tin tiếp nhận'));s.unmount();
});

test('Crew closeout puts the current photo action before compact evidence and hides premature submission',async()=>{
 const f=normalScreen('closeout',[{key:'finish',operation:'finish',phase:'CONFIRMED'}]);
 f.s.render();await f.s.flush();
 const nodes=f.s.nodes(),photo=nodes.findIndex(n=>n.props.title==='Chụp ảnh sau sửa');
 const evidence=nodes.findIndex(n=>n.props.accessibilityLabel==='Chi tiết bản lưu số đo và ảnh');
 assert.ok(photo>=0&&evidence>photo,'photo action must precede supporting evidence');
 assert.equal(nodes.filter(n=>n.type==='Button'&&n.props.variant==='primary').length,1);
 assert.ok(!nodes.some(n=>n.props.title==='Gửi hồ sơ hoàn tất'));
 assert.ok(!nodes.some(n=>n.props.accessibilityLabel==='Xem các bước'));
 assert.equal(f.posts(),0);f.s.unmount();
});

test('Crew closeout evidence starts collapsed and expands without dispatch',async()=>{
 const f=normalScreen('closeout');f.s.render();await f.s.flush();
 const summary=()=>f.s.nodes().some(n=>typeof n.type==='function'&&n.type.name==='RepairFieldSummary');
 const toggle=()=>f.s.nodes().find(n=>n.props.accessibilityLabel==='Chi tiết bản lưu số đo và ảnh');
 assert.equal(summary(),false);assert.equal(toggle().props.accessibilityState.expanded,false);
 toggle().props.onPress();await f.s.flush();assert.equal(summary(),true);
 toggle().props.onPress();await f.s.flush();assert.equal(summary(),false);
 assert.equal(f.posts(),0);f.s.unmount();
});

test('Crew closeout labels verified photo counts and keeps the evidence action separate from submission',async()=>{
 const f=normalScreen('closeout',[],{readRepairFieldDraft:async()=>({measurements:[{type:'DepressionDepth',value:5,unit:'cm'}],captures:[
  {purpose:'BEFORE',verified:true,upload:{fileId:'before'}},
  {purpose:'BEFORE',verified:false,upload:{fileId:'waiting'}},
  {purpose:'AFTER',verified:true,upload:{fileId:'after'}},
  {purpose:'AFTER',verified:true,upload:{}},
  {purpose:'AFTER',verified:false,upload:{fileId:'unverified'}},
 ]})});
 f.s.render();await f.s.flush();
 const labels=f.s.nodes().map(n=>n.props.accessibilityLabel);
 for(const label of ['Số đo: 1 mục trong bản lưu','Ảnh trước sửa: 1 ảnh đã xác minh trong bản lưu','Ảnh sau sửa: 1 ảnh đã xác minh trong bản lưu'])assert.ok(labels.includes(label),label);
 const action=f.s.nodes().find(n=>n.props.title==='Xem số đo và ảnh');
 assert.equal(action.props.variant,'secondary');assert.equal(action.props.disabled,false);
 f.s.press('Xem số đo và ảnh');await f.s.flush();
 assert.equal(f.s.nav.at(-1).pathname,'/(crew)/field-review');
 assert.equal(f.posts(),0);f.s.unmount();
});

test('Crew FastTrack unlinked FIELD dossier remains readable when local evidence is empty',async()=>{
 const detail={status:'Submitted',latestSubmissionId:'f0000000-1000-4000-8000-000000000001'};
 const extra={readRepairFieldDraft:async()=>({measurements:[],captures:[]})};
 const closeout=normalScreen('closeout',[],extra,'CONDITIONAL_FT',undefined,detail);
 closeout.s.render();await closeout.s.flush();
 const nodes=closeout.s.nodes();
 assert.ok(!nodes.some(n=>n.props.accessibilityLabel?.startsWith('Ảnh trước sửa:')));
 assert.ok(!nodes.some(n=>n.props.title==='Gửi hồ sơ hoàn tất'));
 closeout.s.press('Xem hồ sơ đã gửi');await closeout.s.flush();
 assert.equal(closeout.s.nav.at(-1).pathname,'/(crew)/field-review');
 assert.equal(closeout.s.nav.at(-1).params.submitted,'1');
 assert.equal(closeout.posts(),0);closeout.s.unmount();

 const progress=normalScreen('progress',[],extra,'CONDITIONAL_FT',undefined,detail);
 progress.s.render();await progress.s.flush();
 const copy=JSON.stringify(progress.s.nodes());
 assert.match(copy,/Ảnh đã gửi nằm trong hồ sơ hiện trường/);
 assert.doesNotMatch(copy,/0 ảnh đã xác minh/);
 progress.s.nodes().find(n=>n.props.accessibilityLabel==='Số đo / ảnh hiện trường').props.onPress();await progress.s.flush();
 assert.equal(progress.s.nav.at(-1).pathname,'/(crew)/field-review');
 assert.equal(progress.s.nav.at(-1).params.submitted,'1');
 assert.equal(progress.posts(),0);progress.s.unmount();
});
