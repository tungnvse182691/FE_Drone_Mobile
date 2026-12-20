const {test}=require('node:test'),assert=require('node:assert/strict');
const {drone,id}=require('./package45-drone.test.cjs');
const {deferred,harness,screen}=require('./helpers/roadfe-screen.cjs');
const selection=s=>s.nodes().filter(n=>n.props?.testID==='selected-video'||n.type==='VideoPreparationStatus'&&n.props.state.stage==='READY');
const saved={key:id(8),kind:'VIDEO',name:'retained.mp4',size:4,uri:'file:///private/retained.mp4',availability:'LOCAL_READY',checksumSha256:'a'.repeat(64)};

function datasetFixture(t){
 const db=new (require('node:sqlite').DatabaseSync)(':memory:');
 t.after(()=>db.close());
 db.exec('CREATE TABLE local_draft(id TEXT PRIMARY KEY,kind TEXT,payload TEXT,created_at TEXT,updated_at TEXT)');
 const storage={getAllAsync:async(sql,...args)=>db.prepare(sql).all(...args),runAsync:async(sql,...args)=>db.prepare(sql).run(...args)};
 const h=harness({modules:{'react-native':{Platform:{OS:'android'}},'../offline/database':{openDatabase:()=>storage,initDatabase:async()=>{}}}});
 const base=h.client.defaults.baseURL='https://fixture.invalid';
 const scope={actorId:id(1),projectId:id(3),taskId:id(2),signal:new AbortController().signal,isCurrent:()=>true,
  scopeKey:JSON.stringify([base,JSON.stringify([id(1),'session']),'survey-v2:'+id(3)+':'+id(2)])};
 const kind='DRONE_SURVEY_DATASET_V1',prefix=kind+':'+JSON.stringify([base,id(1),id(3),id(2)])+':';
 const seed=(slot,command)=>db.prepare('INSERT INTO local_draft(id,kind,payload) VALUES(?,?,?)').run(prefix+slot,kind,JSON.stringify({session:'session',command}));
 const posts=[];
 h.client.get=async url=>{
  assert.equal(url,'/survey-tasks/'+id(2));
  return {data:{id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',version:'AAAAAAAAAAE='},headers:{etag:'"AAAAAAAAAAE="'}};
 };
 const receipt={id:id(9),surveyTaskId:id(2),dataVersionId:id(11),version:'AAAAAAAAAAI='};
 h.client.post=async(url,body,config)=>{posts.push({url,body,headers:config.headers});return {status:201,data:receipt,headers:{etag:'"AAAAAAAAAAI="'}};};
 return {client:h.client,api:h.load('src/api/droneSurveyDataset.ts'),scope,storage,posts,seed,db,receipt};
}
function surveyPanel(t,api,scope,{writable=true,resources={},submitted=()=>{},native={}}={}){
 const s=screen('src/components/drone/SurveyDatasetPanel.tsx',{exportName:'SurveyDatasetPanel',
  props:{authorize:()=>scope,writable,etag:'"AAAAAAAAAAE="',onSubmitted:submitted},
  modules:{'../Card':{Card:'Card'},'../Button':{Button:'Button'},'./RecordingDateTimeField':{RecordingDateTimeField:'RecordingDateTimeField',formatRecordingLocalTime:d=>d.getFullYear()+'-'+[d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-')+' '+[d.getHours(),d.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':')},
   '../../api/droneSurveyDataset':api,'../../api/droneSurveyResources':resources,...native}});
 t.after(()=>s.unmount());s.render();return s;
}
const videoRef={purpose:'SURVEY_VIDEO',checksumSha256:saved.checksumSha256};
const retained={name:saved.name,ref:videoRef,canCheck:true};
const checkbox=s=>s.nodes().find(n=>n.props.accessibilityRole==='checkbox');
test('Verification wait checks the same file without uploading twice or submitting early',async t=>{
 let verified=false;const polls=[],submits=[],scope={taskId:id(2),isCurrent:()=>true};
 const s=surveyPanel(t,{surveyDatasetAvailable:true,readSurveyDatasetDraft:async()=>({files:[retained]}),
  readSurveyUploadedFile:async(owner,ref)=>{polls.push([owner,ref]);return verified?id(8):null;},
  uploadSurveyFile:()=>assert.fail('unexpected upload'),submitSurveyDataset:async(owner,body)=>submits.push([owner,body]),
 },scope,{resources:{readEligibleSurveyDrones:async()=>({items:[{id:id(7),serialNo:'QA'}],nextCursor:null})}});
 await s.flush();assert.match(JSON.stringify(s.nodes()),/Chờ xác minh/);assert.equal(checkbox(s).props.disabled,true);
 s.press('Kiểm tra trạng thái tệp');await s.flush();
 assert.equal(submits.length,0);assert.ok(!s.nodes().some(n=>n.props.accessibilityRole==='alert'||n.type==='UploadTransferRate'));
 verified=true;s.press('Kiểm tra trạng thái tệp');await s.flush();
 assert.deepEqual(polls,Array(3).fill([scope,videoRef]));assert.equal(checkbox(s).props.disabled,false);
 checkbox(s).props.onPress();await s.flush();s.press('Tải danh sách thiết bị');await s.flush();
 s.nodes().find(n=>n.props.accessibilityRole==='radio').props.onPress();await s.flush();
 s.nodes().find(n=>n.type==='RecordingDateTimeField').props.onChangeText('2026-11-14 08:30');await s.flush();
 s.press('Nộp dữ liệu');await s.flush();assert.equal(submits.length,1);assert.equal(submits[0][0],scope);
 assert.deepEqual(structuredClone(submits[0][1].files),[videoRef]);assert.equal(submits[0][1].deviceId,id(7));
});

function seedUpload(f){
 const body={purpose:videoRef.purpose,checksumSha256:videoRef.checksumSha256,projectId:id(3),targetId:id(2),
   fileName:saved.name,sizeBytes:saved.size,mediaType:'video/mp4'};
 f.seed(videoRef.purpose+':'+videoRef.checksumSha256,{body,key:id(10),parts:[],receipt:{uploadId:id(4),fileId:id(8),partSizeBytes:4}});
 const calls=[];
 f.client.get=async url=>{
   calls.push(url);
   if(url==='/uploads/'+id(4))return {data:{id:id(4),fileId:id(8),status:'VERIFIED',partSizeBytes:4}};
   assert.equal(url,'/files/'+id(8));
   return {data:{id:id(8),status:'VERIFIED',checksumSha256:body.checksumSha256,sizeBytes:4,mediaType:'video/mp4'}};
 };
 return calls;
}
test('Operator recovers interrupted upload without assuming a previous selection',async t=>{
 const f=datasetFixture(t),reads=seedUpload(f),s=surveyPanel(t,f.api,f.scope);
 await s.flush();assert.deepEqual(reads,['/uploads/'+id(4),'/files/'+id(8)]);
 assert.match(JSON.stringify(checkbox(s)),/retained.mp4/);assert.equal(checkbox(s).props.accessibilityState.checked,false);
 assert.equal(s.nodes().find(n=>n.type==='RecordingDateTimeField').props.value,'');
 assert.deepEqual(f.posts,[]);
});

for(const reason of ['checksum-mismatch','ambiguous','cancel-pending'])test('Operator does not guess a recovery source: '+reason,async()=>{
 const file={...saved,taskId:id(2),projectId:id(3)};
 const intent={taskId:id(2),projectId:id(3),localFileId:file.key,sizeBytes:file.size,
  checksumSha256:reason==='checksum-mismatch'?'b'.repeat(64):file.checksumSha256,
  purpose:'SURVEY_VIDEO',status:'VERIFY_PENDING',...(reason==='cancel-pending'?{cancelRequest:{phase:'UNKNOWN'}}:{})};
 const s=drone('upload',{}, {params:{taskId:id(2)},modules:{
  '../../src/api/operatorUploadDraft':{openOperatorUploadDraft:async()=>({read:async()=>null,close(){}})},
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async kind=>kind==='upload'?(reason==='ambiguous'?[intent,{...intent}]:[intent]):[],close(){}})},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],close(){}})},
 }});
 s.render();await s.flush();assert.equal(selection(s).length,0);s.unmount();
});

test('Operator journals upload before transfer and isolates a new login for the same account',async t=>{
 const f=datasetFixture(t),calls=[];
 const input={fileName:saved.name,sizeBytes:4,purpose:'SURVEY_VIDEO',readRange:async()=>Uint8Array.of(1,2,3,4)};
 f.client.post=async(url,body,config)=>{
   const stored=JSON.parse(f.db.prepare('SELECT payload FROM local_draft').get().payload);
   assert.equal(stored.session,'session');assert.deepEqual(stored.command.body,body);
   assert.equal(stored.command.key,config.headers['Idempotency-Key']);calls.push([url,stored.command.key]);throw Error('offline');
 };
 await assert.rejects(f.api.uploadSurveyFile(f.scope,input),/offline/);
 assert.equal((await f.api.readSurveyDatasetDraft(f.scope)).files[0].name,saved.name);
 const other={...f.scope,scopeKey:f.scope.scopeKey.replace('session','session2')};
 assert.deepEqual((await f.api.readSurveyDatasetDraft(other)).files,[]);
 await assert.rejects(f.api.uploadSurveyFile(other,input),/survey_dataset_session/);
 assert.equal(calls.length,1);
 await assert.rejects(f.api.uploadSurveyFile(f.scope,input),/offline/);
 assert.equal(calls.length,2);assert.equal(calls[0][0],'/uploads');assert.deepEqual(calls[1],calls[0]);
});

for(const stop of ['disk-failure','logout-during-save'])test('Operator never starts transfer after '+stop,async t=>{
 const {api,scope,storage,posts}=datasetFixture(t),started=deferred(),release=deferred();let current=true,saves=0;
 scope.isCurrent=()=>current;
 storage.runAsync=async(sql,...args)=>{
  saves++;started.resolve(JSON.parse(args[2]));if(stop==='disk-failure')throw Error('disk');await release.promise;return {changes:1};
 };
 const attempt=api.uploadSurveyFile(scope,{fileName:saved.name,sizeBytes:4,purpose:'SURVEY_VIDEO',readRange:async()=>Uint8Array.of(1,2,3,4)});
 const rejected=assert.rejects(attempt,stop==='disk-failure'?/disk/:/survey_dataset_session/);
 const row=await Promise.race([started.promise,attempt]);assert.equal(row.command.body.targetId,scope.taskId);
 assert.match(row.command.body.checksumSha256,/^[a-f0-9]{64}$/);assert.equal(saves,1);
 if(stop==='logout-during-save'){current=false;release.resolve();}
 await rejected;assert.deepEqual(posts,[]);
});

function transferPanel(t,upload,options={}){
 const controller=new AbortController(),scope={taskId:id(2),scopeKey:'current',signal:controller.signal,isCurrent:()=>!controller.signal.aborted};
 const files=options.files??[],events=[];
 const s=surveyPanel(t,{surveyDatasetAvailable:true,readSurveyDatasetDraft:options.read??(async()=>({files})),
  readSurveyUploadedFile:async()=>id(8),uploadSurveyFile:upload,submitSurveyDataset:async(...args)=>events.push(args),
 },scope,{resources:{readEligibleSurveyDrones:async()=>({items:[{id:id(7),serialNo:'QA'}],nextCursor:null})},
 submitted:()=>events.push('readback'),native:{
  'expo-document-picker':{getDocumentAsync:async()=>({canceled:false,assets:[{name:'new.mp4',uri:'file:///source.mp4',size:4}]})},
  'expo-file-system':{File:class {size=4;open(){return {readBytes:()=>Uint8Array.of(1,2,3,4),close(){}};}}},
 }});
 return {s,scope,events,controller,files,pick:()=>s.nodes().find(n=>n.props.title==='Chọn video MP4')};
}
test('Operator verification polls retain completed byte progress without restarting upload UI',async t=>{
 const pending=deferred();let polls=0;
 const {s,pick}=transferPanel(t,async(_,input)=>{polls++;input.onProgress(4,4,true);return pending.promise;});
 await s.flush();pick().props.onPress();await s.flush();
 const progress=()=>s.nodes().find(n=>n.props.accessibilityRole==='progressbar');
 assert.equal(progress()?.props.accessibilityValue.now,100);assert.match(JSON.stringify(s.nodes()),/Đã tải video/);
 assert.ok(!s.nodes().some(n=>n.type==='UploadTransferRate'));assert.equal(polls,1);
 assert.doesNotMatch(JSON.stringify(s.nodes()),/Đang tải video/);assert.match(JSON.stringify(s.nodes()),/Đang chờ máy chủ xác minh/);
 pending.resolve({ref:videoRef,fileId:null});await s.flush();
});

test('Operator hashes once under concurrent actions before persisting bytes identity',async t=>{
 const f=datasetFixture(t),d=deferred();let hashes=0;
 const input={fileName:saved.name,sizeBytes:4,purpose:'SURVEY_VIDEO',readRange:async()=>{hashes++;return d.promise;}};
 const attempt=f.api.uploadSurveyFile(f.scope,input);
 await assert.rejects(f.api.uploadSurveyFile(f.scope,input),/survey_dataset_busy/);
 assert.equal(hashes,1);assert.deepEqual(f.posts,[]);d.resolve(Uint8Array.of(1,2,3,4));
 await assert.rejects(attempt,/survey_upload_receipt/);
 assert.equal(f.posts.length,1);assert.equal(f.posts[0].body.checksumSha256,require('node:crypto').createHash('sha256').update(Buffer.from([1,2,3,4])).digest('hex'));
});
test('Operator never publishes an interrupted checksum into a different session',async t=>{
 const f=datasetFixture(t),d=deferred();let current=true;f.scope.isCurrent=()=>current;
 const attempt=f.api.uploadSurveyFile(f.scope,{fileName:saved.name,sizeBytes:4,purpose:'SURVEY_VIDEO',readRange:()=>d.promise});
 current=false;d.resolve(Uint8Array.of(1,2,3,4));await assert.rejects(attempt,/survey_dataset_session/);
 assert.deepEqual(f.posts,[]);assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM local_draft').get().n,0);
});
test('Legacy upload route redirects Operator to Survey V2 requests without legacy picker or B6 upload',async()=>{
 const s=drone('upload',{},{params:{taskId:id(2),projectId:id(3)}});
 s.render();await s.flush();
 assert.equal(selection(s).length,0);
 assert.ok(!s.nodes().some(n=>n.type==='VideoPreparationStatus'||n.type==='RecordingDateTimeField'));
 const empty=s.nodes().find(n=>n.type==='EmptyState');
 assert.ok(empty,'upload route must render Survey V2 redirect empty state');
 assert.equal(empty.props.actionLabel,'Mở danh sách');
 empty.props.onAction();
 assert.deepEqual(s.nav,['/(drone)/requests']);
 s.unmount();
});
test('Survey panel presents retained progress without a fake online/offline switch',async t=>{
 const f=datasetFixture(t);seedUpload(f);const s=surveyPanel(t,f.api,f.scope);await s.flush();
 assert.ok(!s.nodes().some(n=>n.props.accessibilityRole==='radio'));
 assert.doesNotMatch(JSON.stringify(s.nodes()),/CHẾ ĐỘ ĐỒNG BỘ NGOẠI TUYẾN|Trực tuyến \(Wi-Fi\/4G\)|Đã tải lên thành công/);
 assert.match(JSON.stringify(checkbox(s)),/retained.mp4/);assert.match(JSON.stringify(checkbox(s)),/Đã xác minh/);
});
test('Drone sync reports read errors without success and can reopen storage after init failure',async()=>{
 let opens=0,reads=0,failInit=true,failRead=true;
 const identity={actor:id(1),environment:'fixture',session:'fixture',role:'DRONE_OPERATOR'};
 const s=drone('sync',{}, {exportName:'DroneSyncContent',expose:'DroneSyncContent',props:{identity},modules:{'expo-sqlite':{},
 '../../src/offline/database':{openDatabase:()=>{opens++;return{};},initDatabase:async()=>{if(failInit)throw Error('disk');}},
 '../../src/offline/upload-queue':{currentQueueIdentity:()=>identity,sameQueueIdentity:()=>true,createQueueReader:()=>({cancel(){},read:async()=>{reads++;if(failRead)throw Error('read');return[];}}),queueChecksumLabel:()=>''}}});
 s.render();await s.flush();failInit=false;
 const button=()=>s.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityLabel==='Đọc lại hàng đợi');assert.equal(button().props.disabled,false);
 await button().props.onPress();await s.flush();assert.ok(opens>=2);assert.ok(reads>0);assert.match(JSON.stringify(s.nodes()),/Chưa đọc đủ dữ liệu trên máy/);assert.doesNotMatch(JSON.stringify(s.nodes()),/Đã làm mới danh sách/);
 failRead=false;await button().props.onPress();await s.flush();assert.match(JSON.stringify(s.nodes()),/Đã làm mới danh sách/);s.unmount();
});

function mountRecoverySync(){
 const identity={actorId:id(1),role:'DRONE_OPERATOR'};
 const items=[{projectId:id(2),taskId:id(3),state:'UPLOAD'},
  {projectId:id(2),taskId:id(5),state:'UNKNOWN_OUTCOME'},
  {projectId:id(6),taskId:id(3),state:'REJECTED'}];
 const reads=[],network=[];
 let current=true;
 const sync=drone('sync',{}, {exportName:'DroneSyncContent',expose:'DroneSyncContent',props:{identity},modules:{
  'expo-sqlite':{},
  '../../src/offline/database':{openDatabase:()=>({}),initDatabase:async()=>{}},
  '../../src/offline/upload-queue':{sameQueueIdentity:()=>current,createQueueReader:()=>({cancel(){},read:async()=>[]})},
  '../../src/api/droneSurveyDataset':{listSurveyRecovery:async(key,isCurrent)=>{
    reads.push([key,isCurrent]);return items;
  }},
 }});
 sync.h.client.get=sync.h.client.post=url=>{network.push(url);throw Error('offline');};
 const buttons=()=>sync.nodes().filter(n=>n.type==='Pressable'&&items.some(item=>n.props.key===item.projectId+':'+item.taskId));
 return {sync,buttons,reads,network,endSession:()=>{current=false;}};
}

test('CP10 Sync uses scoped local recovery and routes unknown ACK to exact project and task',async t=>{
 const {sync,buttons,reads,network,endSession}=mountRecoverySync();t.after(()=>sync.unmount());
 sync.render();await sync.flush();assert.equal(reads.length,1);assert.ok(reads[0][0]);assert.ok(reads[0][1]());
 assert.equal(buttons().length,3);
 for(const [i,label] of [/Có tiến trình tải đã lưu/,/Cần đối soát lần nộp dữ liệu/,/Cần kiểm tra lại dữ liệu đã nộp/].entries()){
  assert.match(JSON.stringify(buttons()[i]),label);
 }
 assert.doesNotMatch(JSON.stringify(buttons()),/K7M3P|B6-0000|46HZQ/);
 const open=buttons()[1].props.onPress;open();
 assert.deepEqual(structuredClone(sync.nav[0]),{pathname:'/(drone)/request-detail',params:{projectId:id(2),surveyTaskId:id(5)}});
 endSession();open();assert.equal(sync.nav.length,1);assert.deepEqual(network,[]);
});
for(const scenario of ['offline','session ended'])test('CP10 local recovery while '+scenario,async t=>{
 const {sync,buttons,reads,network,endSession}=mountRecoverySync();t.after(()=>sync.unmount());
 sync.render();await sync.flush();assert.equal(reads.length,1);assert.equal(buttons().length,3);
 assert.ok(buttons().every(row=>JSON.stringify(row).includes('Chuyến bay đã lưu')));
 if(scenario==='session ended')endSession();
 buttons()[0].props.onPress();assert.equal(sync.nav.length,scenario==='offline'?1:0);assert.deepEqual(network,[]);
});
test('Drone Sync rejects an actor bounce during local read without fetching task data',async t=>{
 const {sync,buttons,network}=mountRecoverySync();t.after(()=>sync.unmount());
 const current=sync.h.getAuth();sync.render();sync.h.login('DRONE_OPERATOR',id(9));sync.h.changeAuth(current);
 await sync.flush();assert.deepEqual(network,[]);assert.equal(buttons().length,0);
});

test('Operator restores only a verified hashed file without mislabelling it missing',async t=>{
 const f=datasetFixture(t);seedUpload(f);const s=surveyPanel(t,f.api,f.scope);await s.flush();
 assert.equal(checkbox(s).props.disabled,false);checkbox(s).props.onPress();await s.flush();
 assert.equal(checkbox(s).props.accessibilityState.checked,true);assert.match(JSON.stringify(checkbox(s)),/retained.mp4/);
 assert.doesNotMatch(JSON.stringify(s.nodes()),/Không tìm thấy tệp/);assert.deepEqual(f.posts,[]);
});

test('Operator pause aborts the active attempt and waits for explicit resume after journal readback',async t=>{
 const drain=deferred(),readback=deferred(),attempts=[];let hold=false;
 const {s,pick,events,scope}=transferPanel(t,async(owner,input)=>{
  attempts.push(owner.signal);input.onProgress(0,4,false);
  if(attempts.length===1)await drain.promise;
  return {ref:videoRef,fileId:id(8)};
 },{read:async()=>{if(hold)await readback.promise;return {files:[]};}});
 await s.flush();const stale=pick().props.onPress;stale();await s.flush();assert.equal(attempts.length,1);
 s.press('Dừng tải lên');await s.flush();assert.ok(attempts[0].aborted);assert.equal(scope.signal.aborted,false);
 assert.ok(s.nodes().some(n=>n.props.title==='Đang dừng…'&&n.props.disabled));
 hold=true;drain.resolve();await s.flush();stale();await s.flush();assert.equal(attempts.length,1);
 hold=false;readback.resolve();await s.flush();assert.equal(attempts.length,1);assert.deepEqual(events,[]);
 pick().props.onPress();await s.flush();assert.equal(attempts.length,2);assert.equal(attempts[1].aborted,false);
});

test('Operator corrects a retained warranty rejection with video only and preserves legacy file references',async t=>{
 const f=datasetFixture(t),detail=f.client.get;seedUpload(f);
 const upload=f.client.get,post=f.client.post,version='AAAAAAAAAAE=';
 const band={routeVersionId:id(5),segmentSetId:id(6),segmentIds:[id(10)],targetBand:'SURFACE'};
 const legacy=JSON.stringify({videoKey:id(8),telemetryKey:id(6),timeOffset:'legacy-offset'});
 f.db.prepare("INSERT INTO local_draft(id,kind,payload) VALUES('legacy','legacy',?)").run(legacy);
 f.client.get=async url=>{
  if(url==='/survey-tasks/'+id(2))return detail(url);
  if(url==='/survey-tasks/'+id(2)+'/work-package')return {data:{schemaVersion:'anh01.survey-work.v1',
    task:{...(await detail('/survey-tasks/'+id(2))).data,scope:[band]},scopeVersion:version,geometryRefs:[band]}};
  return upload(url);
 };
 const error={response:{status:422,data:{code:'survey_outside_warranty',field:'recordedAt',warrantyStartDate:'2026-11-07',
  warrantyEndDate:'2026-11-27',detail:'private diagnostics'}}};
 f.client.post=async()=>{throw error;};
 const input={etag:'"AAAAAAAAAAE="',deviceId:id(7),files:[videoRef],recordedAt:new Date('2026-11-06T08:30').toISOString()};
 await assert.rejects(f.api.submitSurveyDataset(f.scope,input),e=>e===error);
 f.client.post=post;
 const s=surveyPanel(t,f.api,f.scope);await s.flush();
 const date=()=>s.nodes().find(n=>n.type==='RecordingDateTimeField');
 const send=()=>s.nodes().find(n=>n.props.title==='Nộp dữ liệu');
 assert.equal(date().props.value,'2026-11-06 08:30');assert.equal(date().props.disabled,false);
 assert.match(date().props.error,/07.11.2026.*27.11.2026/);assert.equal(send().props.disabled,true);
 assert.equal(checkbox(s).props.accessibilityState.checked,true);assert.match(JSON.stringify(checkbox(s)),/retained.mp4/);
 assert.doesNotMatch(JSON.stringify(f.db.prepare('SELECT payload FROM local_draft').all()),/private diagnostics/);
 date().props.onChangeText('2026-11-10 08:30');await s.flush();assert.equal(send().props.disabled,false);
 send().props.onPress();await s.flush();assert.equal(f.posts.length,1);
 const sent=structuredClone(f.posts[0].body);
 assert.deepEqual(sent.telemetryFileIds,[]);assert.deepEqual(sent.videoFileIds,[id(8)]);
 assert.equal(Object.hasOwn(JSON.parse(JSON.stringify(sent)),'pairs'),false);
 assert.equal(sent.recordedAt,new Date('2026-11-10T08:30').toISOString());assert.equal(sent.deviceId,id(7));
 assert.equal(f.db.prepare("SELECT payload FROM local_draft WHERE id='legacy'").get().payload,legacy);
});

function cancelFixture(t){
 const f=datasetFixture(t),detail=f.client.get;seedUpload(f);
 const state={id:id(4),fileId:id(8),status:'UPLOADING',partSizeBytes:4};
 f.client.get=async url=>url==='/uploads/'+id(4)?{data:{...state}}:detail(url);
 const command=()=>JSON.parse(f.db.prepare('SELECT payload FROM local_draft LIMIT 1').get().payload).command;
 return {...f,state,command};
}
test('Operator shows the current upload instead of a cancelled session for the same clip',async t=>{
 const f=cancelFixture(t);
 f.client.post=async(url,body)=>{
  assert.equal(url,'/uploads/'+id(4)+'/cancel');assert.equal(body,null);assert.equal(f.command().cancel,'UNKNOWN_OUTCOME');
  return {status:200,data:{id:id(4),status:'FAILED',failureCode:'upload_cancelled'}};
 };
 await f.api.cancelSurveyUpload(f.scope,videoRef);assert.equal(f.command().cancel,'CONFIRMED');
 assert.deepEqual(Array.from((await f.api.readSurveyDatasetDraft(f.scope)).files),[]);
 const checksumSha256='b'.repeat(64),command=f.command();
 f.seed('SURVEY_VIDEO:'+checksumSha256,{body:{...command.body,checksumSha256},key:id(12),parts:[],
  receipt:{uploadId:id(11),fileId:id(13),partSizeBytes:4},storageRejected:true});
 const s=surveyPanel(t,f.api,f.scope);await s.flush();
 assert.equal(s.nodes().filter(n=>n.props.accessibilityRole==='checkbox').length,1);
 const nodes=JSON.stringify(s.nodes());assert.doesNotMatch(nodes,/Đã hủy phiên tải lên|Phiên tải lên đã lưu|AccessDenied/);
});
test('Survey cancel reconciles lost ACK by upload identity, never cancels a task or retries transfer',async t=>{
 const f=cancelFixture(t);let count=0;
 f.client.post=async()=>{count++;throw Error('lost ACK');};
 await assert.rejects(f.api.cancelSurveyUpload(f.scope,videoRef),/lost ACK/);
 assert.equal(f.command().cancel,'UNKNOWN_OUTCOME');
 await assert.rejects(f.api.readSurveyUploadedFile(f.scope,videoRef));
 Object.assign(f.state,{status:'FAILED',failureCode:'upload_cancelled'});
 await f.api.cancelSurveyUpload(f.scope,videoRef);assert.equal(count,1);assert.equal(f.command().cancel,'CONFIRMED');
});
for(const invalid of ['VERIFIED','wrong-file','stale-session','wrong-actor','wrong-project','wrong-task','wrong-environment','not-assigned'])
 test('Survey cancel fails closed for '+invalid,async t=>{
 const f=cancelFixture(t);
 if(invalid==='VERIFIED')f.state.status='VERIFIED';
 if(invalid==='wrong-file')f.state.fileId=id(13);
 if(invalid==='stale-session')f.scope.isCurrent=()=>false;
 if(invalid==='wrong-actor')f.scope.actorId=id(13);
 if(invalid==='wrong-project')f.scope.projectId=id(13);
 if(invalid==='wrong-task')f.scope.taskId=id(13);
 if(invalid==='wrong-environment')f.client.defaults.baseURL='https://other.invalid';
 if(invalid==='not-assigned')f.client.get=async()=>{throw Error('403');};
 await assert.rejects(f.api.cancelSurveyUpload(f.scope,videoRef));assert.deepEqual(f.posts,[]);assert.equal(f.command().cancel,undefined);
});

for(const [label,failure,expected] of [
 ['connection lost',new TypeError('Network request failed'),/Kết nối bị gián đoạn.*Kiểm tra mạng/],
 ['storage denied',Object.assign(Error('drone_storage_part_rejected'),{response:{status:403},storageCode:'AccessDenied'}),/Dịch vụ lưu tệp từ chối/],
 ['API denied',Object.assign(Error('private backend diagnostics'),{response:{status:403}}),/không còn quyền nộp dữ liệu/],
])test(`Operator explains ${label} without exposing diagnostics or submitting an unverified video`,async t=>{
 await checkSurveyTransferFailure(t,failure,expected);
});

test('Operator preserves a confirmed dataset receipt when readback is unavailable',async t=>{
 const {api,scope,seed,receipt,posts,db}=datasetFixture(t);
 seed('submission',{phase:'RECEIPT',receipt});
 const original=db.prepare('SELECT payload FROM local_draft').get().payload;let reads=0;
 const s=surveyPanel(t,api,scope,{writable:false,resources:{readSurveyDatasetPage:async()=>{reads++;throw Error('GET unavailable');}}});
 await s.flush();s.press('Xem dữ liệu đã nộp');await s.flush();assert.equal(reads,1);
 assert.match(JSON.stringify(s.nodes()),/Không tải được dữ liệu đã nộp/);
 assert.ok(s.nodes().some(n=>n.props.title==='Xem dữ liệu đã nộp'));
 assert.ok(!s.nodes().some(n=>['Nộp dữ liệu','Đối soát lần nộp'].includes(n.props.title)));
 assert.deepEqual(await api.submitSurveyDataset(scope),receipt);
 await assert.rejects(api.submitSurveyDataset(scope,{}),/already_submitted/);
 assert.equal(db.prepare('SELECT payload FROM local_draft').get().payload,original);assert.deepEqual(posts,[]);
});

for(const status of ['PREPARED','DATASET_UNKNOWN'])test('Survey retains exact dataset body after '+status,async t=>{
 const {api,scope,seed,posts,db}=datasetFixture(t);
 const body={videoFileIds:[id(8)],telemetryFileIds:[id(6)],recordedAt:'2026-11-10T01:30:00.000Z',deviceId:id(7),
  scope:[{routeVersionId:id(5),segmentSetId:id(12),segmentIds:[id(13)],targetBand:'SURFACE'}],
  pairs:[{videoFileId:id(8),telemetryFileId:id(6),timeOffsetMilliseconds:250}]};
 // Both crash windows share the same durable phase before and after POST.
 const original=JSON.stringify(body),etag='"AAAAAAAAAAE="',key=id(10);
 seed('submission',{phase:'UNKNOWN_OUTCOME',key,etag,body});
 let submitted=0;
 const s=surveyPanel(t,api,scope,{writable:status==='PREPARED',submitted:()=>submitted++});
 await s.flush();assert.deepEqual(posts,[]);assert.ok(!s.nodes().some(n=>n.props.title==='Nộp dữ liệu'));
 s.press('Đối soát lần nộp');s.press('Đối soát lần nộp');await s.flush();
 assert.equal(posts.length,1);assert.equal(posts[0].url,'/survey-tasks/'+id(2)+'/datasets');
 assert.equal(JSON.stringify(posts[0].body),original);assert.deepEqual(posts[0].headers,{'If-Match':etag,'Idempotency-Key':key});
 const command=JSON.parse(db.prepare('SELECT payload FROM local_draft').get().payload).command;
 assert.equal(command.phase,'RECEIPT');assert.equal(JSON.stringify(command.body),original);assert.equal(submitted,1);
});

// The legacy copy and byte-progress cases above remain separate PM decisions.
// Survey V2 streams the selected document and relies on the upload journal.
for(const [label,failure] of [
 ['connection lost',Object.assign(Error('drone_storage_part_unreachable'),{code:'ETIMEDOUT'})],
 ['storage denied',Object.assign(Error('storage denied'),{storageCode:'AccessDenied'})],
 ['API denied',Object.assign(Error('private backend diagnostics'),{response:{status:401}})],
])test('Survey transfer blocks unverified video and redacts '+label,async t=>{
 await checkSurveyTransferFailure(t,failure,label==='API denied'?/đăng nhập/:label==='connection lost'?/Kiểm tra mạng/:/Chưa xác nhận được lần tải này/);
});
async function checkSurveyTransferFailure(t,failure,expected){
 const events=[],scope={taskId:id(2),isCurrent:()=>true};
 const s=surveyPanel(t,{
  surveyDatasetAvailable:true,readSurveyDatasetDraft:async()=>({files:[]}),
  uploadSurveyFile:async(owner,input)=>{
    assert.equal(owner.taskId,scope.taskId);assert.ok(owner.isCurrent());assert.equal(owner.signal.aborted,false);
    events.push(['upload',scope,input.purpose,input.fileName,Array.from(await input.readRange(0,4))]);throw failure;
  },
  submitSurveyDataset:async()=>events.push('submit'),
 },scope,{native:{
  'expo-document-picker':{getDocumentAsync:async options=>{
    events.push(['pick',options.type,options.multiple]);return {canceled:false,assets:[{name:'clip.mp4',uri:'file:///fixture.mp4'}]};
  }},
  'expo-file-system':{File:class { size=4;open(){return {readBytes:()=>Uint8Array.of(1,2,3,4),close:()=>events.push('closed')};} }},
 }});
 await s.flush();assert.deepEqual(events,[]);
 s.press('Chọn video MP4');s.press('Chọn video MP4');await s.flush();
 assert.deepEqual(events,[['pick','video/mp4',false],['upload',scope,'SURVEY_VIDEO','clip.mp4',[1,2,3,4]],'closed']);
 const alerts=s.nodes().filter(n=>n.props.accessibilityRole==='alert');assert.equal(alerts.length,1);
 assert.match(JSON.stringify(alerts),expected);
 assert.doesNotMatch(JSON.stringify(s.nodes()),/403|AccessDenied|Network request failed|private backend diagnostics|storage denied|fixture.mp4/);
 const submit=s.nodes().find(n=>n.props.title==='Nộp dữ liệu');assert.equal(submit.props.disabled,true);
 submit.props.onPress();await s.flush();assert.equal(events.length,3);
}
