const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
const {screen,harness,deferred}=require('./helpers/roadfe-screen.cjs');
const {ready}=require('./helpers/crew-native-capability.cjs');
const texts=s=>s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join('\n');
const identity={actor:'crew',scope:'current',environment:'api',role:'REPAIR_CREW'};
const registration={id:'34000000-0000-4000-8000-000000000000',deviceId:'35000000-0000-4000-8000-000000000000',
 projectId:'32000000-0000-4000-8000-000000000000',actorId:identity.actor,role:'RepairCrew',revokedAt:null,signingPublicKey:'fixture-signing',encryptionPublicKey:'fixture-agreement'};
const pendingField = {
 schema:1,id:'36ca6f59-0000-4000-8000-000000000000',phase:'PREPARED',
 identity:{...identity,scope:'previous'},projectId:'32000000-0000-4000-8000-000000000000',
 path:'/projects/32000000-0000-4000-8000-000000000000/offline/sync',key:'immutable-key',
 body:JSON.stringify({operations:[{kind:'FIELD_SUBMISSION',taskId:'33000000-0000-4000-8000-000000000000'}]}),
 proof:{kind:'signed-field-batch',registrationId:'34000000-0000-4000-8000-000000000000',deviceId:'35000000-0000-4000-8000-000000000000'},
};
function panel(section,records=[],current=()=>true,options={}){
 const partition=(a,b)=>a.actor===b.actor&&a.role===b.role&&a.environment===b.environment&&a.partition===b.partition;
 const workflow={...harness({modules:{'../../modules/roadguard-offline-crypto':{offlineQaNativeFor:()=>options.qa?{}:null,offlineQaWrappedSoftwareAllowed:()=>false}}}).load('src/api/crewOfflineWorkflow.ts'),readOfflineResource:options.readDevice??(async()=>registration)};
 const h=harness({modules:{
  './crewOfflineJournal':{sameOfflinePartition:partition},
  './crewSafetyWorkflow':{crewReadGuard:()=>{if(!current())throw Error('crew_session_changed');}},
  './crewOfflinePreparation':options.modules?.['../../api/crewOfflinePreparation']??{},
  './crewOfflineWorkflow':workflow,
 }});
 return screen('src/components/crew/CrewOfflinePanel.tsx',{harness:h,exportName:'CrewOfflinePanel',props:options.props??{identity,section},timers:options.timers,modules:{
 '../Card':{Card:'Card'},'../Button':{Button:'Button'},'../../api/crewOfflineDevice':{inspectOfflineDevice:async()=>({capability:{apiLevel:34,...options.capability}})},
 '../../api/crewOfflineWorkflow':workflow,
 '../../api/crewOfflineJournal':{openOfflineJournal:async()=>({list:async()=>records}),sameOfflinePartition:partition,
  subscribeOfflineJournal:(_,listener)=>options.subscribe?.(listener)??(()=>{})},
 '../../api/crewFieldTaskRecovery':harness().load('src/api/crewFieldTaskRecovery.ts'),
 '../../offline/upload-queue':{sameQueueIdentity:(a,b)=>b?a.scope===b.scope:current()},'../../../modules/roadguard-offline-crypto':{offlineQaWrappedSoftwareAllowed:()=>false},
 ...options.modules}});}

test('G05B hydrates the previous-session FIELD packet while checking rights, then enables only manual send',async()=>{
 const gate=deferred(), calls=[], sent=[], rows=[pendingField];
 const s=panel('queue',rows,()=>true,{modules:{
  '../../api/crewOfflinePreparation':{reconcileDeviceSessionForProject:async (...args)=>{
   calls.push(args);
   await gate.promise;
   rows.push({projectId:pendingField.projectId,identity,phase:'RECONCILED',proof:{kind:'session-confirm',
    registrationId:pendingField.proof.registrationId,confirmedScope:identity.scope,snapshotIds:[]}});
   return registration;
  }},
  '../../offline/crewSignedSync':{sendSignedFieldIntent:async (record,owner)=>{sent.push([record,owner]);return record;}},
 }});
 s.render();await s.flush();
 assert.match(texts(s),/Đang kiểm tra quyền đồng bộ/);
 assert.ok(s.nodes().some(n=>n.props.title==='Gửi gói đã ký'&&n.props.disabled));
 assert.equal(s.nodes().filter(n=>n.type==='ActivityIndicator').length,1);
 assert.equal(calls.length,1);
 assert.equal(sent.length,0);
 gate.resolve();await s.flush();
 assert.match(texts(s),/Đang chờ đồng bộ/);
 assert.ok(s.nodes().some(n=>n.props.title==='Gửi gói đã ký'&&!n.props.disabled));
 assert.equal(sent.length,0);
 s.press('Gửi gói đã ký');s.press('Gửi gói đã ký');await s.flush();
 assert.deepEqual(sent,[[pendingField,identity]]);
 s.unmount();
});

test('G05B bounds device checks, retries when network returns and ignores a superseded session',async()=>{
 const timers = new Map();
 let seq=0, now=0, current=true, network=false;
 const delays={setTimeout(fn,ms){timers.set(++seq,{fn,ms});return seq;},clearTimeout(id){timers.delete(id);}};
 const tick=ms=>{const scheduled=[...timers].find(([,timer])=>timer.ms===ms);
  assert.ok(scheduled,`expected ${ms} ms timer`);timers.delete(scheduled[0]);now+=ms;scheduled[1].fn();};
 const finalCheck=deferred(),attempts=[];
 const s=panel('queue',[{...pendingField,identity}],()=>current,{timers:delays,readDevice:async(...args)=>{
  attempts.push([now,args[4]]);
  if(attempts.length===1)return new Promise(()=>{});
  if(!network)throw Object.assign(Error('network'),{code:'ERR_NETWORK'});
  return finalCheck.promise;
 }});
 s.render();await s.flush();assert.match(texts(s),/Đang kiểm tra quyền đồng bộ/);
 tick(8000);await s.flush();assert.equal(attempts[0][1].aborted,true);assert.match(texts(s),/quá thời gian/);
 tick(5000);await s.flush();assert.match(texts(s),/Kết nối mạng để gửi hồ sơ/);
 network=true;tick(10000);await s.flush();assert.match(texts(s),/Đang kiểm tra quyền đồng bộ/);
 const send=s.nodes().find(n=>n.props.title==='Gửi gói đã ký');assert.equal(send.props.disabled,true);
 current=false;finalCheck.resolve(registration);await s.flush();s.render();send.props.onPress();
 assert.equal(s.nodes().length,0);assert.deepEqual(attempts.map(([time])=>time),[0,13000,23000]);
 s.unmount();assert.equal(timers.size,0);
});

test('G05C sync feedback follows real callbacks, blocks double taps and retries the identical packet',async()=>{
 const record={...pendingField,identity},original=JSON.stringify(record),attempts=[];
 let stage,gate=deferred();
 const s=panel('queue',[record],()=>true,{modules:{'../../offline/crewSignedSync':{
  sendSignedFieldIntent:async(r,owner,onStage)=>{attempts.push([r,owner]);stage=onStage;await gate.promise;return r;},
 }}});
 s.render();await s.flush();
 const send=s.nodes().find(n=>n.props.title==='Gửi gói đã ký').props.onPress;
 send();send();await s.flush();assert.equal(attempts.length,1);
 for(const [value,label] of [
  ['upload_urls','Đang chuẩn bị tải ảnh'],
  ['upload_put','Đang tải ảnh bằng chứng'],
  ['upload_complete','Đang xác nhận ảnh đã tải'],
  ['upload_verify','Đang chờ máy chủ xác minh ảnh'],
  ['batch_receipt','Đang gửi gói đã ký'],
  ['reconcile','Đang đối soát biên nhận'],
 ]){
  stage(value);s.render();assert.ok(texts(s).includes(label));
  assert.ok(s.nodes().some(n=>n.type==='ActivityIndicator'&&n.props.accessibilityLabel==='Đang xử lý hồ sơ'));
  assert.equal(s.nodes().filter(n=>n.type==='ActivityIndicator'||n.props.loading).length,1);
  assert.ok(s.nodes().some(n=>n.props.title==='Gửi gói đã ký'&&n.props.disabled));
  assert.doesNotMatch(texts(s),/\d+\s*%|Đã xác nhận đầy đủ/);
 }
 gate.reject(Error('field_verification_pending'));await s.flush();
 assert.match(texts(s),/Chưa hoàn tất gửi hồ sơ/);
 assert.ok(!s.nodes().some(n=>n.props.accessibilityLabel==='Đang xử lý hồ sơ'));
 gate=deferred();s.press('Gửi gói đã ký');await s.flush();gate.resolve();await s.flush();
 assert.deepEqual(attempts,[[record,identity],[record,identity]]);assert.equal(JSON.stringify(record),original);
 s.unmount();
});

test('G05C NORMAL closeout has its own real loading state and does not claim a final review',async()=>{
 const taskId='33000000-0000-4000-8000-000000000000',gate=deferred();let callback;
 const record={...pendingField,identity,phase:'RECONCILED',body:JSON.stringify({operations:['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'].map(kind=>({kind,taskId}))})};
 const s=panel('queue',[record],()=>true,{modules:{'../../api/crewNormalOffline':{
  normalOfflineCloseoutConfirmed:async()=>false,
  syncNormalOfflineDossier:async(owner,project,task,selected,onStage)=>{callback=onStage;await gate.promise;return {record,submitted:false};},
 }}});
 s.render();await s.flush();s.press('Tiếp tục gửi hồ sơ');await s.flush();callback('closeout');s.render();
 assert.match(texts(s),/Đang hoàn tất hồ sơ sửa chữa/);
 assert.ok(s.nodes().some(n=>n.props.title==='Tiếp tục gửi hồ sơ'&&n.props.disabled));
 assert.equal(s.nodes().filter(n=>n.type==='ActivityIndicator'||n.props.loading).length,1);
 assert.doesNotMatch(texts(s),/Đã nghiệm thu|Máy chủ đã nhận hồ sơ sửa chữa/);
 gate.resolve();await s.flush();assert.match(texts(s),/Hồ sơ còn chờ gửi/);s.unmount();
});

test('pending evidence shows one active status and identifies native failure without hiding retry',async()=>{
 const record={...pendingField,identity,phase:'RECEIVED',receipt:{items:[{state:'PENDING_DEPENDENCY',code:'evidence_upload_required',durableAcknowledgment:false}]}};
 const gate=deferred(),attempts=[];
 const s=panel('queue',[record],()=>true,{modules:{'../../offline/crewSignedSync':{
  sendSignedFieldIntent:async(r,owner,stage)=>{attempts.push([r,owner]);stage('reconcile');await gate.promise;return r;},
 }}});
 s.render();await s.flush();assert.match(texts(s),/Máy chủ còn chờ ảnh/);
 s.press('Tiếp tục tải ảnh và đồng bộ');await s.flush();
 assert.equal(s.nodes().filter(n=>n.type==='ActivityIndicator'||n.props.loading).length,1);
 assert.doesNotMatch(texts(s),/Máy chủ còn chờ ảnh/);
 assert.ok(s.nodes().some(n=>n.props.title==='Đối soát kết quả'&&n.props.disabled));
 gate.reject(Object.assign(Error('BLOCKED_NATIVE'),{nativeBlock:'MODULE_UNAVAILABLE'}));await s.flush();
 assert.match(texts(s),/Bản ứng dụng này chưa có chức năng ký ngoại tuyến/);
 assert.doesNotMatch(texts(s),/BLOCKED_NATIVE|Máy chủ còn chờ ảnh/);
 assert.ok(s.nodes().some(n=>n.props.title==='Tiếp tục tải ảnh và đồng bộ'&&!n.props.disabled));
 assert.deepEqual(attempts,[[record,identity]]);
 s.unmount();
});

test('failed signed evidence hides resend, keeps read-only reconciliation and shows the upload reference only in details',async()=>{
 const record={...pendingField,identity,phase:'RECEIVED',receipt:{items:[{state:'PENDING_DEPENDENCY',code:'evidence_verification_pending',durableAcknowledgment:false}]}};
 const uploadId='39000000-0000-4000-8000-000000000000';
 const failed=Object.assign(Error('offline_evidence_upload_failed'),{uploadIds:[uploadId]});
 let sends=0,reads=0,blocked=true;
 const s=panel('queue',[record],()=>true,{modules:{
  '../../offline/crewSignedSync':{sendSignedFieldIntent:async()=>{sends++;throw failed;},reconcileSignedBatch:async()=>record},
  '../../api/crewOfflineAdmission':{checkSignedEvidenceUploads:async()=>{reads++;if(blocked)throw failed;}},
 }});
 s.render();await s.flush();s.press('Tiếp tục tải ảnh và đồng bộ');await s.flush();
 assert.match(texts(s),/Phiên tải ảnh đã thất bại/);
 assert.doesNotMatch(texts(s),new RegExp(uploadId));
 assert.ok(!s.nodes().some(n=>n.props.title==='Tiếp tục tải ảnh và đồng bộ'));
 s.nodes().find(n=>n.props.accessibilityLabel==='Chi tiết hồ sơ').props.onPress();s.render();
 assert.doesNotMatch(texts(s),new RegExp(uploadId));
 s.press('Đối soát kết quả');await s.flush();
 assert.equal(sends,1);assert.equal(reads,1);assert.match(texts(s),/Phiên tải ảnh đã thất bại/);
 blocked=false;s.press('Đối soát kết quả');await s.flush();
 assert.equal(sends,1);assert.equal(reads,2);
 assert.doesNotMatch(texts(s),/Phiên tải ảnh đã thất bại/);
 assert.ok(s.nodes().some(n=>n.props.title==='Tiếp tục tải ảnh và đồng bộ'&&!n.props.disabled));
 s.unmount();
});

test('G05B FIELD refreshes only the scoped inbox and task after durable readback',async()=>{
 const originId='36000000-0000-4000-8000-000000000000';
 const snapshotId='37000000-0000-4000-8000-000000000000';
 const op={kind:'FIELD_SUBMISSION',originId,effectId:originId,taskId:'33000000-0000-4000-8000-000000000000',
  snapshotId,assignmentId:'38000000-0000-4000-8000-000000000000',taskVersion:'AAAAAAAAAAE=',
  originalActorId:identity.actor,sourceDeviceId:registration.deviceId};
 const record={...pendingField,identity,body:JSON.stringify({operations:[op]})};
 const other={...record,id:'aaaaaaaa-0000-4000-8000-000000000000',phase:'RECONCILED'};
 const snapshot={...record,id:'aaaaaaaa-0000-4000-8000-000000000001',phase:'RECONCILED',proof:{kind:'snapshot'},
  receipt:{id:snapshotId,taskId:op.taskId,snapshot:{id:op.taskId}}};
 const rows=[record,other,snapshot],invalidations=[];
 const s=panel('queue',rows,()=>true,{props:{identity,section:'queue',recordId:record.id},modules:{
  '@tanstack/react-query':{useQueryClient:()=>({invalidateQueries:request=>invalidations.push(request)})},
  '../../offline/crewSignedSync':{sendSignedFieldIntent:async submitted=>{
   assert.equal(submitted,record);
   rows[0]={...submitted,phase:'RECONCILED',verifiedItems:[{...op,state:'COMMITTED',canonicalOriginId:originId,serverReceivedAt:'2026-12-10T02:00:00Z'}]};
   return rows[0];
  }},
 }});
 s.render();await s.flush();assert.doesNotMatch(texts(s),/Mã thao tác: 36CA6F59/);
 s.nodes().find(n=>n.props.accessibilityLabel==='Chi tiết hồ sơ').props.onPress();s.render();assert.match(texts(s),/Mã thao tác: 36CA6F59/);
 assert.doesNotMatch(texts(s),/FIELD-33000000/);
 s.press('Mở chi tiết nhiệm vụ');
 assert.equal(s.nav[0].pathname,'/(crew)/wo-detail');
 assert.equal(s.nav[0].params.id,op.taskId);
 assert.equal(s.nav[0].params.projectId,record.projectId);
 assert.equal(invalidations.length,0);s.press('Gửi gói đã ký');await s.flush();
 assert.equal(invalidations.length,2);
 assert.equal(invalidations[0].queryKey.join('/'),`crew-task/current/api/${record.projectId}/${op.taskId}`);
 assert.equal(invalidations[1].predicate({queryKey:['crew-inbox','current',{},'api']}),true);
 assert.equal(invalidations[1].predicate({queryKey:['crew-inbox','past',{},'api']}),false);
 assert.equal(invalidations[1].predicate({queryKey:['crew-inbox','current',{},'other-api']}),false);
 assert.equal(rows[0].body,record.body);assert.equal(rows[0].key,record.key);s.unmount();
});

test('NORMAL batch with durable ACK stays actionable until closeout is confirmed', async () => {
 const taskId = '33000000-0000-4000-8000-000000000000';
 const body = JSON.stringify({ operations: ['REPAIR_ASSESSMENT', 'REPAIR_EXECUTION_START', 'REPAIR_EXECUTION_FINISH']
  .map(kind => ({ kind, taskId })) });
 const record = { ...pendingField, id: 'acknowledged', identity, phase: 'RECONCILED', body };
 let closed = false;
 const attempts = [], invalidations = [];
 const s = panel('queue', [record], () => true, { modules: {
  '@tanstack/react-query': { useQueryClient: () => ({ invalidateQueries: request => invalidations.push(request.queryKey) }) },
  '../../api/crewNormalOffline': {
   normalOfflineCloseoutConfirmed: async () => closed,
   syncNormalOfflineDossier: async (owner, project, task, selected) => {
    attempts.push([owner, project, task, selected]);
    if (attempts.length === 1) throw Error('field_verification_pending');
    closed = true;
    return { record, submitted: true };
   },
  },
 } });
 s.render(); await s.flush();
 assert.match(texts(s), /Máy chủ đã xác nhận các bước thi công/);
 s.press('Tiếp tục gửi hồ sơ'); await s.flush();
 assert.match(texts(s), /Chưa hoàn tất gửi hồ sơ/);
 assert.doesNotMatch(texts(s), /Máy chủ đã nhận hồ sơ sửa chữa/);
 s.press('Tiếp tục gửi hồ sơ'); await s.flush();
 assert.deepEqual(attempts, Array(2).fill([identity, record.projectId, taskId, record]));
 assert.equal(invalidations.length, 2);
 assert.equal(invalidations[1].join('/'), `crew-task/current/api/${record.projectId}/${taskId}`);
 assert.match(texts(s), /Máy chủ đã nhận hồ sơ sửa chữa/);
 assert.ok(!s.nodes().some(n => n.props.title === 'Tiếp tục gửi hồ sơ'));
 s.unmount();
});

test('NORMAL queue reads retained task identity locally and opens the exact task without editing the signed packet',async()=>{
 const source={taskId:'33000000-0000-4000-8000-000000000000',snapshotId:'37000000-0000-4000-8000-000000000000',
  assignmentId:'38000000-0000-4000-8000-000000000000',originalActorId:identity.actor,sourceDeviceId:registration.deviceId};
 const record={...pendingField,body:JSON.stringify({operations:['REPAIR_ASSESSMENT','REPAIR_EXECUTION_START','REPAIR_EXECUTION_FINISH'].map(kind=>({...source,kind}))})};
 const before=JSON.stringify(record),reads=[];
 const s=panel('queue',[record],()=>true,{modules:{'../../api/crewLocalDrafts':{readRetainedCrewTaskPresentation:async(i,target,current)=>{
  reads.push([i,target,current()]);return {taskCode:'K7M3P',taskKind:'Sửa chữa theo kế hoạch'};
 }}}});
 s.render();await s.flush();assert.match(texts(s),/K7M3P/);assert.match(texts(s),/Sửa chữa theo kế hoạch/);
 assert.equal(reads[0][0].scope,record.identity.scope);assert.equal(reads[0][1].taskId,source.taskId);assert.equal(reads[0][2],true);
 s.press('Mở chi tiết nhiệm vụ');assert.deepEqual(JSON.parse(JSON.stringify(s.nav[0])),{pathname:'/(crew)/wo-detail',params:{id:source.taskId,projectId:record.projectId}});
 assert.equal(JSON.stringify(record),before);assert.doesNotMatch(texts(s),/Chỉnh số đo nháp/);s.unmount();
});

test('G07 expiry recovery checks the device before replay and routes to the exact Late Claim task', async () => {
 const taskId='33000000-0000-4000-8000-000000000000', batchId='server-batch';
 const gate=deferred(), attempts=[];
 const source={taskId,snapshotId:'37000000-0000-4000-8000-000000000000',
  assignmentId:'38000000-0000-4000-8000-000000000000',originalActorId:identity.actor,sourceDeviceId:registration.deviceId};
 const record={...pendingField,identity,phase:'RECEIVED',proof:{...pendingField.proof,fastTrackDossier:true},
  body:JSON.stringify({operations:[{...source,kind:'REPAIR_EXECUTION_START',originId:'start'},
   {...source,kind:'REPAIR_EXECUTION_FINISH',originId:'finish',dependencies:['start']}]}),
  receipt:{batchId},terminalItems:[{originId:'start',kind:'REPAIR_EXECUTION_START',state:'CONFLICT',serverBatchId:batchId,
   code:'fast_track_offline_authority_not_activated'}]};
 const original=JSON.stringify(record);
 const s=panel('queue',[record],()=>true,{readDevice:()=>gate.promise,modules:{
  '../../api/crewNormalOffline':{syncNormalOfflineDossier:async (owner,project,task,packet,_,recheck)=>{
   attempts.push([owner,project,task,packet,recheck]);return {record,submitted:false};
  }},
 }});
 const recheck=()=>s.nodes().find(n=>n.props.title==='Kiểm tra lại gói đã ký');
 s.render();await s.flush();
 assert.equal(recheck().props.disabled,true);
 s.press('Kiểm tra lại gói đã ký');assert.equal(attempts.length,0);
 gate.resolve(registration);await s.flush();
 assert.equal(recheck().props.disabled,false);
 assert.ok(!s.nodes().some(n=>n.props.title==='Gửi gói đã ký'));
 s.press('Kiểm tra lại gói đã ký');s.press('Kiểm tra lại gói đã ký');await s.flush();
 assert.deepEqual(attempts,[[identity,record.projectId,taskId,record,true]]);
 assert.equal(JSON.stringify(record),original);
 s.press('Mở khai báo muộn');
 assert.deepEqual(JSON.parse(JSON.stringify(s.nav.at(-1))),
  {pathname:'/(crew)/wo-detail',params:{id:taskId,projectId:record.projectId,lateClaim:'1'}});
 s.unmount();
});

test('G03 reconciliation progress ends after failure and a fresh read cannot resurrect it',async()=>{
 const gate=deferred(),record={...pendingField,id:'pending',identity,phase:'RECEIVED'};
 let calls=0;
 const props={identity,section:'queue',refreshSignal:0};
 const s=panel('queue',[record],()=>true,{props,modules:{'../../offline/crewSignedSync':{reconcileSignedBatch:()=>{calls++;return gate.promise;}}}});
// Operational rows are on the queue; refresh is supplied by the parent signal.
 s.render();await s.flush();
 const reconcile=s.nodes().find(n=>n.props.title==='Đối soát kết quả').props.onPress;
 reconcile();s.render();
 assert.match(texts(s),/Đang đối soát biên nhận/);
 assert.match(texts(s),/biên nhận|từng thao tác/);
 reconcile();assert.equal(calls,1);
 gate.reject(Error('network unavailable'));await s.flush();
 assert.doesNotMatch(texts(s),/Đang đối soát biên nhận|Đang đối soát…/);
 props.refreshSignal=1;s.render();await s.flush();
 assert.doesNotMatch(texts(s),/Đang đối soát biên nhận|Đang đối soát…/);
 assert.match(texts(s),/Cần đối soát/);assert.equal(record.phase,'RECEIVED');s.unmount();
});
test('G03 queue distinguishes unresolved receipts and confirmed history with accessible real short identifiers',async()=>{
 const records=['PREPARED','IN_FLIGHT','UNKNOWN_OUTCOME','RECEIVED','RECONCILED'].map((phase,i)=>({id:`12345678-000${i}-4000-8000-000000000000`,identity,projectId:'project',proof:{kind:'signed-field-batch'},phase,body:'{}'}));
 const s=panel('queue',records);s.render();await s.flush();
 const before=texts(s);assert.match(before,/Đang chờ đồng bộ/);assert.equal((before.match(/Chưa xác định kết quả/g)||[]).length,2);assert.match(before,/Cần đối soát/);
 assert.equal((before.match(/^Đã xác nhận$/gm)||[]).length,1); // Only the aggregate label until history is expanded.
 s.nodes().find(n=>n.props.accessibilityLabel==='Lịch sử đã xác nhận').props.onPress();s.render();assert.equal((texts(s).match(/^Đã xác nhận$/gm)||[]).length,2);
 assert.equal(s.nodes().filter(n=>n.props.accessibilityHint==='Nhấn giữ để xem và sao chép mã đầy đủ').length,0);
 for(const toggle of s.nodes().filter(n=>n.props.accessibilityLabel==='Chi tiết hồ sơ'))toggle.props.onPress();s.render();
 const ids=s.nodes().filter(n=>n.props.accessibilityHint==='Nhấn giữ để xem và sao chép mã đầy đủ');
 assert.equal(ids.length,5);assert.equal(new Set(ids.map(n=>n.props.accessibilityLabel)).size,5);
 assert.ok(ids.every(n=>typeof n.props.onLongPress==='function'));assert.ok(!texts(s).includes(records[0].id));
 assert.deepEqual(records.map(r=>r.phase),['PREPARED','IN_FLIGHT','UNKNOWN_OUTCOME','RECEIVED','RECONCILED']);s.unmount();
});
test('QA acceptance notes are absent from mobile while unavailable-device warnings remain',async()=>{
 const s=panel('device',[],()=>true,{qa:true,capability:{...ready,securityProfile:'WRAPPED_SOFTWARE'}});s.render();await s.flush();
 assert.doesNotMatch(texts(s),/Có thể ký thử nghiệm|Chưa nghiệm thu cho thiết bị thật/);
 assert.ok(!s.nodes().some(n=>n.props.accessibilityLabel==='Chi tiết kỹ thuật'));
 assert.doesNotMatch(texts(s),/Chưa xác nhận được khả năng ký ngoại tuyến/);s.unmount();
 const physical=panel('device',[],()=>true,{capability:ready});physical.render();await physical.flush();
 assert.doesNotMatch(texts(physical),/Ký ngoại tuyến chưa khả dụng|Chế độ kiểm thử/);physical.unmount();
 for(const options of [{qa:false,capability:{signingUsable:true,agreementUsable:true}},{qa:true},{qa:true,capability:{signingUsable:true,agreementUsable:false}}]){
  const blocked=panel('device',[],()=>true,options);blocked.render();await blocked.flush();assert.doesNotMatch(texts(blocked),/Có thể ký thử nghiệm/);assert.match(texts(blocked),/Chưa xác nhận được khả năng ký ngoại tuyến/);blocked.unmount();
 }
});
test('mixed evidence rejection explains the server requirement without claiming confirmed submission or asking for fake evidence',async()=>{
 const s=panel('queue',[{id:'mixed',identity,projectId:'project',proof:{kind:'signed-field-batch'},phase:'RECEIVED',body:'{}',terminalItems:[{originId:'submission',state:'CONFLICT',code:'evidence_declaration_required'}]}]);s.render();await s.flush();
 assert.match(texts(s),/Hồ sơ này bị từ chối vì thiếu ảnh/);assert.match(texts(s),/Gói đã ký và nháp vẫn được giữ/);
 assert.doesNotMatch(texts(s),/Đã gửi hồ sơ|Đã nộp/);s.unmount();
});
test('device journal keeps distinct registrations and displays real registration times without key material',async()=>{
 const records=[0,1].map(i=>({id:'enrollment-'+i,identity,projectId:'project-'+i,proof:{kind:'enrollment'},phase:'RECONCILED',body:'{}',receipt:{registeredAt:`2026-12-0${i+1}T10:00:00Z`,deviceId:'device-'+i,signingPublicKey:'PRIVATE-TECHNICAL-KEY'}}));
 const s=panel('device',records);s.render();await s.flush();const text=texts(s);
 assert.equal((text.match(/Đăng ký thiết bị/g)||[]).length,2);assert.equal((text.match(/Đăng ký lúc/g)||[]).length,2);
 for(const r of records)assert.ok(text.includes(new Date(r.receipt.registeredAt).toLocaleString('vi-VN')));
 assert.doesNotMatch(text,/PRIVATE-TECHNICAL-KEY/);assert.equal(records.length,2);s.unmount();
});
test('observation rejection asks for reconciliation, never invented photos or retry of rejected packet',async()=>{
 const s=panel('queue',[{id:'old',identity,projectId:'project',proof:{kind:'signed-field-batch'},phase:'RECEIVED',body:JSON.stringify({operations:[{originId:'old-origin',kind:'FIELD_SUBMISSION',fieldSubmission:{visitObservation:{outcome:'SITE_INACCESSIBLE'}}}]}),terminalItems:[{originId:'old-origin',state:'CONFLICT',code:'evidence_declaration_required'}]}]);s.render();await s.flush();
 assert.match(texts(s),/Ghi nhận quan sát chưa được máy chủ chấp nhận/);assert.match(texts(s),/đối soát/);assert.doesNotMatch(texts(s),/chụp thêm|thiếu ảnh/);
 assert.ok(!s.nodes().some(n=>/Gửi gói đã ký|gửi lại đúng gói/.test(n.props.title??'')));s.unmount();
});

test('mixed batch resolves missing evidence by rejected origin, not by an unrelated observation',async()=>{
 const s=panel('queue',[{id:'mixed-origin',identity,projectId:'project',proof:{kind:'signed-field-batch'},phase:'REJECTED',body:JSON.stringify({operations:[
  {originId:'visit',kind:'FIELD_SUBMISSION',fieldSubmission:{visitObservation:{outcome:'SITE_INACCESSIBLE'}}},
  {originId:'ordinary',kind:'FIELD_SUBMISSION',fieldSubmission:{}}
 ]}),terminalItems:[{originId:'ordinary',state:'CONFLICT',code:'evidence_declaration_required'}]}]);s.render();await s.flush();
 assert.match(texts(s),/Hồ sơ này bị từ chối vì thiếu ảnh/);assert.doesNotMatch(texts(s),/Ghi nhận quan sát chưa/);s.unmount();
});

test('unknown terminal rejection does not promise an unavailable reconciliation button',async()=>{
 const s=panel('queue',[{id:'rejected',identity,projectId:'project',proof:{kind:'signed-field-batch'},phase:'REJECTED',body:'{}',terminalItems:[{originId:'x',state:'REJECTED',code:'unknown_reason'}]}]);s.render();await s.flush();
 assert.doesNotMatch(texts(s),/Chọn Đối soát kết quả/);assert.match(texts(s),/người phụ trách/);s.unmount();
});
test('overview routes to long sections without embedding diagnostics or histories',async()=>{
 let current=true;const s=panel('overview',[],()=>current);s.render();await s.flush();
 assert.match(texts(s),/Không có hồ sơ đang chờ/);assert.doesNotMatch(texts(s),/Chưa đủ xác thực|ký thử nghiệm/);
 assert.ok(!s.nodes().some(n=>n.props.accessibilityLabel==='Chi tiết kỹ thuật'));
 for(const label of ['Xem hàng đợi','Bản tải & khôi phục','Thiết bị & nhật ký'])s.nodes().find(n=>n.props.accessibilityLabel===label).props.onPress();
 assert.deepEqual(s.nav.map(n=>n.params.section),['queue','downloads','device']);
 const action=s.nodes().find(n=>n.props.accessibilityLabel==='Xem hàng đợi').props.onPress;current=false;action();assert.equal(s.nav.length,3);s.unmount();
 const qa=panel('overview',[],()=>true,{qa:true,capability:{...ready,securityProfile:'WRAPPED_SOFTWARE'}});qa.render();await qa.flush();
 assert.doesNotMatch(texts(qa),/Chưa đủ xác thực|ký thử nghiệm|Chưa nghiệm thu/);qa.unmount();
});
test('download grouping retains every timestamp and distinct recovery instructions, sharing only identical notice',async()=>{
 const records=[0,1,2].map(i=>({id:'snapshot-'+i,identity:{...identity,scope:'old'},projectId:'project',proof:{kind:'snapshot'},phase:'RECONCILED',body:JSON.stringify({taskId:'task'}),receipt:{taskId:'task',taskCode:'SAU-03',downloadedAt:`2026-11-${20+i}T10:00:00Z`}}));
 records.push({id:'pending',identity:{...identity,scope:'old'},projectId:'project',proof:{kind:'snapshot'},phase:'RECEIVED',body:JSON.stringify({taskId:'task'}),receipt:{taskId:'task'},terminalItems:[{state:'STALE_SNAPSHOT'}]});
 const s=panel('downloads',records);s.render();await s.flush();
 const toggle=s.nodes().find(n=>n.props.accessibilityLabel?.includes('4 bản tải'));assert.ok(toggle);toggle.props.onPress();s.render();
 const text=texts(s);assert.doesNotMatch(text,/Tất cả bản tải được giữ nguyên|Trạng thái xác nhận được hiển thị riêng/);assert.equal((text.match(/xác nhận lại phiên hoặc cập nhật dữ liệu/g)||[]).length,1);
 assert.equal((text.match(/Tải lúc /g)||[]).length,3);assert.match(text,/Dữ liệu nguồn đã thay đổi/);
 assert.equal((text.match(/^Cần xác nhận lại$/gm)||[]).length,3);assert.ok(!s.nodes().some(n=>n.props.title==='Mở dữ liệu nhiệm vụ'));s.unmount();
});
test('device details omit Android API metadata and report unavailable native capability',async()=>{
 const s=panel('device');s.render();await s.flush();assert.doesNotMatch(texts(s),/Phiên bản Android|API 34/);assert.match(texts(s),/Chưa xác nhận được khả năng ký ngoại tuyến/);
 assert.ok(s.nodes().some(n=>n.props.title==='Đọc lại nhật ký'));s.press('Đọc lại nhật ký');await s.flush();assert.match(texts(s),/Chưa có bản ghi/);s.unmount();
});

test('child route accepts only Crew presentation sections',()=>{
 for(const [value,expected] of [['downloads','downloads'],[['device','queue'],'device'],['arbitrary','queue'],[undefined,'queue']]){
  const s=screen('app/(crew)/sync-details.tsx',{params:{section:value},modules:{'./sync':{default:'CrewSyncScreen',__esModule:true}}});s.render();assert.equal(s.nodes()[0].props.section,expected);s.unmount();
 }
});
test('each retained draft opens its own exact read-only presentation without legacy field-review route',async()=>{
 const rows=[0,1].map(i=>({id:'row'+i,projectId:'project',taskId:'task',taskCode:i===0?'K7M3P':'FIELD-12345678123412341234123456789abc',taskKind:'Chỉ đo kiểm',measurements:i+1,photos:i,verifiedPhotos:0,currentSession:i===0,hasCommand:false}));
 let activeSession=true;
 const s=screen('src/components/crew/CrewLocalDraftPanel.tsx',{exportName:'CrewLocalDraftPanel',props:{identity},modules:{
  '../Card':{Card:'Card'},'../Button':{Button:'Button'},'./CrewDraftPreview':{CrewDraftPreview:'CrewDraftPreview'},'../../offline/upload-queue':{sameQueueIdentity:()=>activeSession},
  '../../api/crewLocalDrafts':{readCrewLocalDrafts:async()=>rows,readCrewLocalTaskCode:async()=>null,groupCrewLocalDrafts:()=>[{latest:rows[0],versions:2,hasCommand:false}]},
 }});s.render();await s.flush();assert.match(texts(s),/Chỉ đo kiểm/);assert.match(texts(s),/Mã nhiệm vụ: K7M3P/);
 assert.equal(s.nodes().find(n=>n.props.value===rows[0].taskCode).props.value,rows[0].taskCode);
 assert.ok(!s.nodes().some(n=>n.props.title==='Mở hồ sơ'));
 s.nodes().find(n=>n.props.accessibilityLabel==='Xem 2 bản lưu').props.onPress();s.render();
 for(let i=0;i<2;i++){s.press(`Xem bản lưu ${i+1}`);s.render();const preview=s.nodes().find(n=>n.type==='CrewDraftPreview');assert.equal(preview.props.row.id,rows[i].id);assert.equal(preview.props.identity,identity);preview.props.onClose();s.render();assert.ok(!s.nodes().some(n=>n.type==='CrewDraftPreview'));}
 assert.equal(s.nav.length,0);
 activeSession=false;s.press('Xem bản lưu 1');s.render();assert.equal(s.nodes().length,0);assert.equal(s.nav.length,0);s.unmount();

 let singleSession=true;
 const single=[rows[0]];
 const one=screen('src/components/crew/CrewLocalDraftPanel.tsx',{exportName:'CrewLocalDraftPanel',props:{identity},modules:{
  '../Card':{Card:'Card'},'../Button':{Button:'Button'},'./CrewDraftPreview':{CrewDraftPreview:'CrewDraftPreview'},'../../offline/upload-queue':{sameQueueIdentity:()=>singleSession},
  '../../api/crewLocalDrafts':{readCrewLocalDrafts:async()=>single,readCrewLocalTaskCode:async()=>null,groupCrewLocalDrafts:()=>[{latest:single[0],versions:1,hasCommand:false}]},
 }});one.render();await one.flush();
 assert.ok(!one.nodes().some(n=>n.props.title==='Mở hồ sơ'));
 one.press('Xem bản lưu gốc');one.render();
 const singlePreview=one.nodes().find(n=>n.type==='CrewDraftPreview');assert.equal(singlePreview.props.row.id,single[0].id);assert.equal(singlePreview.props.identity,identity);assert.equal(one.nav.length,0);
 singlePreview.props.onClose();one.render();assert.ok(!one.nodes().some(n=>n.type==='CrewDraftPreview'));
 singleSession=false;one.press('Xem bản lưu gốc');one.render();assert.equal(one.nodes().length,0);assert.equal(one.nav.length,0);one.unmount();
});
for (const storedCode of [undefined, 'AB123', '33000000-0000-4000-8000-000000000000']) test(`local drafts reject a missing or invalid PM13 code (${storedCode}) without exposing or copying it`,async()=>{
 const taskId='33000000-0000-4000-8000-000000000000';
 const row={id:'row-no-code',projectId:'project',taskId,taskCode:storedCode,taskKind:'Chỉ đo kiểm',measurements:1,photos:0,verifiedPhotos:0,currentSession:true,hasCommand:false};
 const s=screen('src/components/crew/CrewLocalDraftPanel.tsx',{exportName:'CrewLocalDraftPanel',props:{identity},modules:{
  '../Card':{Card:'Card'},'../Button':{Button:'Button'},'./CrewDraftPreview':{CrewDraftPreview:'CrewDraftPreview'},'../../offline/upload-queue':{sameQueueIdentity:()=>true},
  '../../api/crewLocalDrafts':{readCrewLocalDrafts:async()=>[row],groupCrewLocalDrafts:()=>[{latest:row,versions:1,hasCommand:false}]},
 }});s.render();await s.flush();
 assert.match(texts(s),/Chưa lưu mã nhiệm vụ/);assert.doesNotMatch(texts(s),/33000000|AB123/);
 assert.equal(s.nodes().some(n=>n.type==='DisplayCodeText'||n.props.accessibilityLabel==='Sao chép mã'),false);
 const previewSource=fs.readFileSync('src/components/crew/CrewDraftPreview.tsx','utf8');assert.doesNotMatch(previewSource,/Tham chiếu: \{row\.taskId\}/);
 s.unmount();
});
test('historical draft with submission history uses read-only wording without open-dossier copy',async()=>{
 const panelSource=fs.readFileSync('src/components/crew/CrewLocalDraftPanel.tsx','utf8');
 assert.doesNotMatch(panelSource,/mở hồ sơ/i);
 const historyRow={id:'row-hist',projectId:'project',taskId:'task',taskCode:'FIELD-46HZQ001',taskKind:'Đo kiểm hiện trường',measurements:2,photos:1,verifiedPhotos:1,currentSession:true,hasCommand:true};
 const s=screen('src/components/crew/CrewLocalDraftPanel.tsx',{exportName:'CrewLocalDraftPanel',props:{identity},modules:{
  '../Card':{Card:'Card'},'../Button':{Button:'Button'},'./CrewDraftPreview':{CrewDraftPreview:'CrewDraftPreview'},'../../offline/upload-queue':{sameQueueIdentity:()=>true},
  '../../api/crewLocalDrafts':{readCrewLocalDrafts:async()=>[historyRow],readCrewLocalTaskCode:async()=>null,groupCrewLocalDrafts:()=>[{latest:historyRow,versions:1,hasCommand:true}]},
 }});
 s.render();await s.flush();
 const rendered=texts(s);
 assert.match(rendered,/Có lịch sử gửi · xem bản lưu gốc để đối soát/);
 assert.doesNotMatch(rendered,/mở hồ sơ/i);
 assert.ok(!s.nodes().some(n=>n.props.title==='Mở hồ sơ'));
 s.press('Xem bản lưu gốc');s.render();
 const preview=s.nodes().find(n=>n.type==='CrewDraftPreview');
 assert.ok(preview);assert.equal(preview.props.row.id,'row-hist');assert.equal(preview.props.identity,identity);
 assert.equal(s.nav.length,0);
 s.unmount();
});
function reader(db,current=()=>true){
 const file='src/components/crew/CrewDraftPreview.tsx',source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const fn=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='readCrewDraftPresentation');
 const code=ts.transpileModule(fn.getText().replace(/^export /,''),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 return vm.runInNewContext(code+';readCrewDraftPresentation',{openDatabase:()=>db,sameQueueIdentity:current,decodeFieldDraft:JSON.parse});
}
const key='t05b:'+JSON.stringify(['api','crew','project','task']);
const row={id:key+':'+JSON.stringify('current')+':generation-1',projectId:'project',taskId:'task'};
const draft={actor:'crew',scope:'current',environment:'api',projectId:'project',taskId:'task',measurements:[{type:'Area',value:2,unit:'m²',notes:'private'}],captures:[{purpose:'BEFORE',verified:true,uri:'private-uri',checksum:'private-checksum',capturedAt:null}],command:{body:'private-command'}};
test('read-only preview validates code metadata and still reads the exact retained generation', async () => {
 const resourceId = '33000000-0000-4000-8000-000000000000';
 const reads = [];
 const props = { identity, row: { ...row, taskCode: resourceId }, onClose() {} };
 const s = screen('src/components/crew/CrewDraftPreview.tsx', { exportName: 'CrewDraftPreview', props, modules: {
  '../AppHeader': { AppHeader: 'AppHeader' },
  '../SafeAreaScreen': { SafeAreaScreen: 'SafeAreaScreen' },
  '../Button': { Button: 'Button' },
  '../../offline/upload-queue': { sameQueueIdentity: () => true },
  '../../offline/database': { openDatabase: () => ({ getFirstAsync: async (_, ...args) => {
   reads.push(args);
   return { payload: JSON.stringify(draft) };
  } }) },
  '../../api/crewFieldDraft': { decodeFieldDraft: JSON.parse },
 } });
 s.render(); await s.flush();
 assert.match(texts(s), /Bản lưu trên thiết bị/);
 assert.match(texts(s), /Số đo · 1/);
 assert.doesNotMatch(texts(s), /33000000|private-uri|private-command/);
 props.row = { ...row, taskCode: 'K7M3P' };
 s.render(); await s.flush();
 assert.match(texts(s), /K7M3P/);
 assert.deepEqual(reads, Array.from({ length: 2 }, () => [row.id, 'T05B_FIELD']));
 s.unmount();
});
test('exact draft presentation queries by ID and kind, returns no URI, command, scope or transport metadata',async()=>{
 const calls=[],read=reader({getFirstAsync:async(...args)=>{calls.push(args);return {payload:JSON.stringify(draft)};}});
 const result=await read(identity,row);assert.equal(calls.length,1);assert.deepEqual(calls[0].slice(1),[row.id,'T05B_FIELD']);
 assert.equal(result.measurements[0].value,2);assert.doesNotMatch(JSON.stringify(result),/private|scope|command|checksum/);
});
test('exact draft read fails closed on session change during await',async()=>{
 let current=true;const pending=deferred(),read=reader({getFirstAsync:()=>pending.promise},()=>current);
 const result=read(identity,row);current=false;pending.resolve({payload:JSON.stringify(draft)});await assert.rejects(result,/crew_session_changed/);
});
test('draft preview refuses wrong identity, resource, scope provenance, missing row and foreign row ID',async()=>{
 for(const patch of [{actor:'other'},{environment:'other'},{projectId:'other'},{taskId:'other'},{scope:'["other","old"]'}]){
  const read=reader({getFirstAsync:async()=>({payload:JSON.stringify({...draft,...patch})})});await assert.rejects(read(identity,row));
 }
 await assert.rejects(reader({getFirstAsync:async()=>null})(identity,row));
 await assert.rejects(reader({getFirstAsync:async()=>{throw Error('should not read');}})(identity,{...row,id:'foreign'}),/field_draft_invalid/);
 await assert.rejects(reader({})(identity.role==='REPAIR_CREW'?{...identity,role:'REPORTER'}:identity,row),/crew_session_changed/);
});
test('retained old-session generation remains readable without becoming current authority',async()=>{
 const old=JSON.stringify(['crew','old']),oldRow={...row,id:key+':'+JSON.stringify(old)+':generation-2'};
 const result=await reader({getFirstAsync:async()=>({payload:JSON.stringify({...draft,scope:old})})})(identity,oldRow);
 assert.equal(result.photos.length,1);assert.equal(result.scope,undefined);
});
