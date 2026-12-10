const test=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./helpers/roadfe-screen.cjs');
const model=()=>harness().load('src/utils/crew-normal-offline-presentation.ts').normalOfflinePresentation;
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');

test('G05C NORMAL chooses one next action from durable local progress and actual evidence',()=>{
 const present=model(),base={step:0,beforeReady:false,afterReady:false,phase:null,operationsConfirmed:false,submitted:false};
 for(const [input,action] of [[{},'before'],[{beforeReady:true},'assessment'],[{step:1},'start'],[{step:2},'finish'],[{step:3},'after'],[{step:3,afterReady:true},'seal'],[{step:3,afterReady:true,phase:'PREPARED'},'sync']]){
  assert.equal(present({...base,...input}).action,action);
 }
});

function normalScreen({after=false,packet=null,submitted=false,syncSubmitted=true}={}) {
 const identity={scope:'current',actor:'crew',environment:'qa',partition:'partition'};
 const operations=['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'].map((kind,index)=>({kind,taskId:'task',originId:`origin-${index}`,effectId:`origin-${index}`}));
 const draft={measurements:[{}],captures:[{purpose:'BEFORE',verified:true,upload:{status:'VERIFIED',fileId:'before'}}],offlineRepair:{operations}};
 if(after)draft.captures.push({purpose:'AFTER',verified:true,upload:{status:'VERIFIED',fileId:'after'}});
 let seals=0,syncs=0,showStage;const wait=deferred(),record=packet??{id:'batch',identity,projectId:'project',phase:'PREPARED',proof:{kind:'signed-field-batch'},body:JSON.stringify({operations})};
 const s=screen('src/components/crew/CrewOfflineFieldTask.tsx',{exportName:'CrewOfflineFieldTaskSession',expose:'CrewOfflineFieldTaskSession',props:{identity,projectId:'project',taskId:'task'},modules:{
  '../AppHeader':{AppHeader:'AppHeader'},'../SafeAreaScreen':{SafeAreaScreen:'SafeAreaScreen'},'../Card':{Card:'Card'},'../Button':{Button:'Button'},
  '../../offline/upload-queue':{currentQueueIdentity:()=>identity,sameQueueIdentity:()=>true},
  '../../api/crewOfflineField':{discoveryRequiresOnlineStart:()=>false,readOfflineCrewTask:async()=>({snapshot:{assignmentId:'assignment',downloadedAt:'2026-12-10T00:00:00Z'},facts:{status:'InProgress',instructions:'Hướng dẫn hiện trường',repair:{mode:'Normal',state:'Assigned',approvedBy:'manager',approvedPlanHash:'plan',proposalPlanHash:'plan'}}})},
  '../../api/crewFieldDraft':{currentFieldContext:()=>identity,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>draft,signedCaptureReady:c=>c.verified&&c.upload?.status==='VERIFIED',fieldErrorMessage:()=> 'Chưa xử lý được. Dữ liệu vẫn giữ nguyên.'},
  '../../api/crewNormalOffline':{normalOfflineCloseoutConfirmed:async()=>submitted,sealNormalOfflineRepair:async()=>{seals++;return record;},syncNormalOfflineDossier:async(_identity,_project,_task,_selected,onStage)=>{syncs++;showStage=onStage;await wait.promise;return {record:{...record,phase:syncSubmitted?'RECONCILED':'UNKNOWN_OUTCOME'},submitted:syncSubmitted};}},
  '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>packet?[packet]:[]})},'../../api/crewOfflinePreparation':{},
 }});
 s.render();return {s,wait,record,stage:(value)=>showStage(value),seals:()=>seals,syncs:()=>syncs,text:()=>JSON.stringify(s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children)),primary:()=>s.nodes().filter(n=>n.type==='Button'&&n.props.variant==='primary')};
}

test('G05C NORMAL FINISH without AFTER leads to evidence, without offering signing or START',async()=>{
 const f=normalScreen();await f.s.flush();assert.match(f.text(),/Đã kết thúc trên thiết bị/);assert.equal(f.primary().length,1);assert.equal(f.primary()[0].props.title,'Mở ảnh sau sửa');
 assert.equal(f.s.nodes().some(n=>n.props.title==='Ký và lưu hồ sơ'||n.props.title==='Bắt đầu thi công'),false);
 await f.s.press('Mở ảnh sau sửa');assert.equal(f.s.nav.at(-1).pathname,'/(crew)/field-review');assert.equal(f.s.nav.at(-1).params.local,'1');assert.equal(f.seals(),0);f.s.unmount();
});

test('G05C NORMAL seals once then synchronizes once with busy feedback and no repeat submit after closeout',async()=>{
 const f=normalScreen({after:true});await f.s.flush();assert.equal(f.primary().length,1);assert.equal(f.primary()[0].props.title,'Ký và lưu hồ sơ');
 const seal=f.s.press('Ký và lưu hồ sơ');await seal;await f.s.flush();assert.equal(f.seals(),1);assert.equal(f.primary().length,1);assert.equal(f.primary()[0].props.title,'Đồng bộ hồ sơ khi có mạng');
 const send=f.s.press('Đồng bộ hồ sơ khi có mạng');f.s.press('Đồng bộ hồ sơ khi có mạng');await f.s.flush();assert.equal(f.syncs(),1);
 assert.equal(f.primary()[0].props.loading,true);assert.equal(f.primary()[0].props.disabled,true);
 assert.equal(f.s.nodes().some(n=>n.type==='ActivityIndicator'),false,'the shared loading button owns the only spinner');
 f.stage('upload_put');await f.s.flush();assert.match(f.text(),/Đang tải ảnh bằng chứng/);assert.doesNotMatch(f.text(),/Chờ đồng bộ|Khi có mạng/);
 f.stage('closeout');await f.s.flush();assert.match(f.text(),/Đang hoàn tất nộp hồ sơ/);assert.doesNotMatch(f.text(),/Đã nộp hồ sơ sửa chữa/);
 f.wait.resolve();await send;await f.s.flush();assert.equal(f.primary().length,0);assert.match(f.text(),/Đã nộp hồ sơ sửa chữa/);assert.ok(f.s.nodes().some(n=>n.props.title==='Xem hồ sơ đã gửi'));assert.doesNotMatch(f.text(),/Đã nghiệm thu/);f.s.unmount();
});

test('NORMAL incomplete sync opens the same signed record without presenting success',async()=>{
 const seed=normalScreen();seed.s.unmount();
 const f=normalScreen({after:true,packet:seed.record,syncSubmitted:false});await f.s.flush();
 const send=f.s.press('Đồng bộ hồ sơ khi có mạng');f.wait.resolve();await send;await f.s.flush();
 assert.match(f.text(),/Chưa đồng bộ xong/);assert.doesNotMatch(f.text(),/Đã nộp hồ sơ sửa chữa/);
 assert.equal(f.primary()[0].props.loading,false);
 await f.s.press('Xem biên nhận đồng bộ');assert.equal(f.s.nav.at(-1).params.recordId,'batch');
 assert.equal(f.syncs(),1);f.s.unmount();
});

test('G05C reopening reconciled NORMAL resumes closeout until its retained confirmation exists',async()=>{
 const seed=normalScreen({after:true}),record={...seed.record,phase:'RECONCILED'};seed.s.unmount();
 record.verifiedItems=JSON.parse(record.body).operations.map(op=>({...op,state:'COMMITTED'}));
 for(const submitted of [false,true]){
  const f=normalScreen({packet:record,after:true,submitted});await f.s.flush();
  assert.equal(f.primary().length,submitted?0:1);assert.match(f.text(),submitted?/Đã nộp hồ sơ sửa chữa/:/Cần nộp hồ sơ sửa chữa/);
  assert.equal(f.seals(),0);assert.equal(f.syncs(),0);
  assert.equal(f.s.nodes().some(n=>n.props.title==='Ký và lưu hồ sơ'||n.props.title==='Bắt đầu thi công'),false);f.s.unmount();
 }
});

test('G05C batch reconciliation does not complete closeout or imply acceptance',()=>{
 const present=model(),base={step:3,beforeReady:true,afterReady:true,phase:'RECONCILED',operationsConfirmed:false,submitted:false};
 const unresolved=present(base);assert.equal(unresolved.action,'sync');assert.doesNotMatch(unresolved.status,/hoàn tất|nghiệm thu/i);
 assert.equal(unresolved.steps[5].state,'Cần đối soát');
 const operations=present({...base,operationsConfirmed:true});assert.equal(operations.action,'sync');assert.match(operations.summary,/hồ sơ/);assert.equal(operations.steps[5].state,'Cần nộp hồ sơ');
 const submitted=present({...base,operationsConfirmed:true,submitted:true});assert.equal(submitted.action,null);assert.equal(submitted.steps[5].state,'Máy chủ đã xác nhận');assert.doesNotMatch(submitted.status,/nghiệm thu/i);
});

test('G05C signed or uncertain packets never invite editing, starting or signing again',()=>{
 const present=model();
 for(const phase of ['PREPARED','UNKNOWN_OUTCOME','IN_FLIGHT','REJECTED','RECONCILED']){
  const value=present({step:0,beforeReady:false,afterReady:false,phase,operationsConfirmed:false,submitted:false});
  assert.equal(value.action,'sync');assert.equal(value.steps[4].state,'Đã ký');
 }
});
