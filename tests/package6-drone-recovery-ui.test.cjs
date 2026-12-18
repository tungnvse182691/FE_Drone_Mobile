const {test}=require('node:test'),assert=require('node:assert/strict');
const {drone,id}=require('./package45-drone.test.cjs');
const {deferred}=require('./helpers/roadfe-screen.cjs');
const selection=s=>s.nodes().filter(n=>n.props?.testID==='selected-video'||n.type==='VideoPreparationStatus'&&n.props.state.stage==='READY');
async function showFiles(s){const toggle=s.nodes().find(n=>n.props.testID==='saved-files-toggle');if(toggle&&!toggle.props.accessibilityState.expanded){toggle.props.onPress();await s.flush();}}
async function useSaved(s){await showFiles(s);return s.nodes().find(n=>n.props.accessibilityLabel==='Dùng tệp đã lưu: retained.mp4').props.onPress();}
const saved={key:id(8),kind:'VIDEO',name:'retained.mp4',size:4,uri:'file:///private/retained.mp4',availability:'LOCAL_READY',checksumSha256:'a'.repeat(64)};

test('Verification wait ends as information and resumes the same upload before dataset submission',async()=>{
 const file={...saved,taskId:id(2),projectId:id(3)};
 const intent={key:id(20),taskId:id(2),projectId:id(3),localFileId:file.key,localUri:file.uri,sizeBytes:file.size,checksumSha256:file.checksumSha256,purpose:'SURVEY_VIDEO',uploadId:id(10),status:'VERIFY_PENDING',parts:[{}],body:{fileName:file.name}};
 let verified=false,polls=0,submits=0;
 const task={id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',scope:[],version:'version'};
 const s=drone('upload',{
  getOperatorSurveyTaskDetailReal:async()=>({data:task,etag:'"version"'}),
  listEligibleOperatorDronesReal:async()=>({items:[{id:id(7)}],nextCursor:null}),
 },{params:{taskId:id(2),projectId:id(3)},modules:{
  '../../src/api/operatorUploadDraft':{openOperatorUploadDraft:async()=>({read:async()=>({videoKey:file.key,recordedAt:'2026-11-14 08:30'}),save:async()=>{},close(){}})},
  '../../src/api/droneSelectionJournal':{openDroneSelectionJournal:async()=>({read:async()=>({droneId:id(7)}),close(){}})},
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async kind=>kind==='upload'?[intent]:[],close(){}})},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],close(){}})},
  '../../src/api/droneDatasetWorkflow':{
   orchestrateDroneUpload:async plan=>{
    polls++;assert.equal(plan.file.id,file.key);assert.equal(plan.resumeVerificationKey,intent.key);assert.equal(plan.openReader,undefined);
    if(!verified)throw Error('drone_upload_verify_pending');return {fileId:id(8)};
   },
   submitDroneDataset:async()=>{submits++;return {status:'DATASET_CONFIRMED',receipt:{datasetId:id(9)}};},
   operatorDatasetScope:()=> 'owner',readOperatorDatasetReadback:async()=>({dataset:{surveyTaskId:id(2)}}),
  },
 }});
 try{
  s.render();await s.flush();
  assert.match(JSON.stringify(s.nodes()),/Chờ máy chủ xác minh/);
  assert.ok(!s.nodes().some(n=>n.type==='VideoPreparationStatus'),'local READY must not claim the completed upload is still unsent');
  await s.press('Kiểm tra và tiếp tục nộp');await s.flush();
  assert.equal(polls,1);assert.equal(submits,0);
  assert.ok(!s.nodes().some(n=>n.props.accessibilityRole==='alert'));
  assert.ok(!s.nodes().some(n=>n.type==='UploadTransferRate'));
  assert.doesNotMatch(JSON.stringify(s.nodes()),/Cần tiếp tục gửi/);
  verified=true;await s.press('Kiểm tra và tiếp tục nộp');await s.flush();
  assert.equal(submits,1);assert.match(JSON.stringify(s.nodes()),/Đã gửi dữ liệu/);
 }finally{s.unmount();}
});

test('Operator recovers an older interrupted upload whose draft never saved the video selection',async()=>{
 const file={...saved,taskId:id(2),projectId:id(3)};
 const intent={kind:'DRONE_UPLOAD_INTENT',taskId:id(2),projectId:id(3),localFileId:file.key,sizeBytes:file.size,checksumSha256:file.checksumSha256,purpose:'SURVEY_VIDEO',status:'VERIFY_PENDING',parts:[{}],body:{fileName:file.name}};
 const s=drone('upload',{}, {params:{taskId:id(2)},modules:{
  '../../src/api/operatorUploadDraft':{openOperatorUploadDraft:async()=>({read:async()=>({videoKey:null,telemetryKey:null,recordedAt:'',timeOffset:''}),close(){}})},
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async kind=>kind==='upload'?[intent]:[],close(){}})},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],close(){}})},
 }});
 s.render();await s.flush();
 assert.match(JSON.stringify(selection(s)),/retained.mp4/);
 assert.doesNotMatch(JSON.stringify(s.nodes()),/Chọn video MP4 trước khi nộp/);
 assert.equal(s.nodes().find(n=>n.type==='RecordingDateTimeField').props.value,'');
 s.unmount();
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

test('Operator persists upload inputs before any transfer and restores them after same-account login',async()=>{
 const file={...saved,taskId:id(2),projectId:id(3)},calls=[];let draft=null;
 const task={id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',scope:[],version:'version'};
 const s=drone('upload',{
  getOperatorSurveyTaskDetailReal:async()=>({data:task,etag:'"version"'}),
  listEligibleOperatorDronesReal:async()=>({items:[{id:id(7)}],nextCursor:null}),
 },{params:{taskId:id(2),projectId:id(3)},modules:{
  '../../src/api/operatorUploadDraft':{openOperatorUploadDraft:async()=>({read:async()=>draft,save:async value=>{calls.push('save');draft=value;},close(){}})},
  '../../src/api/droneSelectionJournal':{openDroneSelectionJournal:async()=>({read:async()=>({droneId:id(7)}),close(){}})},
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async()=>[],close(){}})},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],close(){}})},
  '../../src/api/droneDatasetWorkflow':{orchestrateDroneUpload:async()=>{calls.push('transfer');throw Error('offline');}},
 }});
 s.render();await s.flush();await useSaved(s);await s.flush();
 s.nodes().find(n=>n.type==='RecordingDateTimeField').props.onChangeText('2026-11-14 08:30');await s.flush();
 s.press('Nộp bộ dữ liệu 4K RGB');await s.flush();
 assert.deepEqual(calls,['save','transfer']);assert.equal(draft.videoKey,file.key);
 s.h.logout();s.render();await s.flush();s.h.login('DRONE_OPERATOR',id(1));s.render();await s.flush();
 assert.match(JSON.stringify(selection(s)),/retained.mp4/);
 assert.equal(s.nodes().find(n=>n.type==='RecordingDateTimeField').props.value,'2026-11-14 08:30');
 s.unmount();
});

for(const stop of ['disk-failure','logout-during-save'])test('Operator never starts transfer after '+stop,async()=>{
 const file={...saved,taskId:id(2),projectId:id(3)},wait=deferred();let transfers=0,saves=0;
 const task={id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',scope:[],version:'version'};
 const s=drone('upload',{
  getOperatorSurveyTaskDetailReal:async()=>({data:task,etag:'"version"'}),
  listEligibleOperatorDronesReal:async()=>({items:[{id:id(7)}],nextCursor:null}),
 },{params:{taskId:id(2),projectId:id(3)},modules:{
  '../../src/api/operatorUploadDraft':{openOperatorUploadDraft:async()=>({read:async()=>null,save:async()=>{saves++;if(stop==='disk-failure')throw Error('disk');await wait.promise;},close(){}})},
  '../../src/api/droneSelectionJournal':{openDroneSelectionJournal:async()=>({read:async()=>({droneId:id(7)}),close(){}})},
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async()=>[],close(){}})},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],close(){}})},
  '../../src/api/droneDatasetWorkflow':{orchestrateDroneUpload:async()=>{transfers++;throw Error('must_not_send');}},
 }});
 s.render();await s.flush();await useSaved(s);await s.flush();
 s.nodes().find(n=>n.type==='RecordingDateTimeField').props.onChangeText('2026-11-14 08:30');await s.flush();
 s.press('Nộp bộ dữ liệu 4K RGB');await s.flush();assert.equal(saves,1);
 if(stop==='logout-during-save'){s.h.logout();s.render();await s.flush();wait.resolve();await s.flush();}
 assert.equal(transfers,0);s.unmount();
});

test('Operator verification polls retain completed byte progress without restarting upload UI',async()=>{
 const file={...saved,taskId:id(2),projectId:id(3)};
 const pending=deferred();let polls=0;
 const task={id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',scope:[],version:'version'};
 const s=drone('upload',{
  getOperatorSurveyTaskDetailReal:async()=>({data:task,etag:'"version"'}),
  listEligibleOperatorDronesReal:async()=>({items:[{id:id(7)}],nextCursor:null}),
 },{params:{taskId:id(2),projectId:id(3)},modules:{
  '../../src/api/droneSelectionJournal':{openDroneSelectionJournal:async()=>({read:async()=>({droneId:id(7)}),close(){}})},
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async()=>[],close(){}})},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],close(){}})},
  '../../src/api/droneDatasetWorkflow':{
   orchestrateDroneUpload:async plan=>{polls++;plan.onProgress(4,4);plan.onVerificationPending();await pending.promise;return {fileId:id(8)};},
   submitDroneDataset:async()=>({status:'DATASET_CONFIRMED',receipt:{datasetId:id(9)}}),
   operatorDatasetScope:()=> 'owner',
   readOperatorDatasetReadback:async()=>({dataset:{surveyTaskId:id(2)}}),
  }
 }});
 try {
  s.render();await s.flush();await useSaved(s);await s.flush();
  s.nodes().find(n=>n.type==='RecordingDateTimeField').props.onChangeText('2026-11-14 08:30');await s.flush();
  s.press('Nộp bộ dữ liệu 4K RGB');await s.flush();
  const progress=()=>s.nodes().find(n=>n.props.accessibilityRole==='progressbar');
  assert.equal(progress()?.props.accessibilityValue.now,100,'verification retains the completed upload bar');
  assert.match(JSON.stringify(s.nodes()),/Đã tải video/);
  assert.ok(!s.nodes().some(n=>n.type==='UploadTransferRate'),'server verification must not display an upload speed');
  assert.equal(polls,1);assert.equal(progress()?.props.accessibilityValue.now,100);
  assert.doesNotMatch(JSON.stringify(s.nodes()),/Đang tải video/);
  assert.match(JSON.stringify(s.nodes()),/Đang chờ máy chủ xác minh/);
 } finally {pending.resolve();await s.flush();s.unmount();}
});
test('Operator finishes interrupted checksum before selecting retained bytes and blocks duplicate actions',async()=>{
 const pending=deferred();let hashes=0;
 const file={...saved,availability:'LOCAL_UNHASHED',checksumSha256:null};
 const s=drone('upload',{}, {params:{taskId:id(2)},modules:{'../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],rehash:async key=>{assert.equal(key,file.key);hashes++;return pending.promise;},close(){}})}}});
 s.render();await s.flush();await showFiles(s);const button=s.nodes().find(n=>n.props.accessibilityLabel==='Dùng tệp đã lưu: retained.mp4');
 const restore=button.props.onPress();await s.flush();assert.equal(hashes,1);
 assert.doesNotMatch(JSON.stringify(selection(s)),/retained.mp4/);
 assert.equal(s.nodes().find(n=>n.type==='VideoPreparationStatus').props.state.stage,'RESTORE');
 await button.props.onPress();assert.equal(hashes,1);
 pending.resolve(saved);await restore;await s.flush();
 assert.match(JSON.stringify(selection(s)),/retained.mp4/);
 assert.equal(s.nodes().find(n=>n.type==='VideoPreparationStatus').props.state.stage,'READY');s.unmount();
});
test('Operator never publishes an interrupted checksum into a different session',async()=>{
 const pending=deferred();const file={...saved,availability:'LOCAL_UNHASHED',checksumSha256:null};
 const s=drone('upload',{}, {params:{taskId:id(2)},modules:{'../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],rehash:()=>pending.promise,close(){}})}}});
 s.render();await s.flush();await showFiles(s);const restore=s.nodes().find(n=>n.props.accessibilityLabel==='Dùng tệp đã lưu: retained.mp4').props.onPress();await s.flush();
 s.h.login('DRONE_OPERATOR',id(9));s.render();await s.flush();pending.resolve(saved);await restore;await s.flush();
 assert.doesNotMatch(JSON.stringify(selection(s)),/retained.mp4/);s.unmount();
});
for(const change of ['task','session','actor','environment','logout-relogin'])test('Drone copy stays visibly busy across '+change+' until old preservation settles',async()=>{
 const d=deferred(),params={taskId:id(2)};let copies=0,picks=0;
 const s=drone('upload',{}, {params,pick:async()=>{picks++;return {canceled:false,assets:[{name:'private-old.mp4',uri:'file:///source.mp4',size:4}]};},modules:{
 '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[],preserve:()=>{copies++;return copies===1?d.promise:Promise.resolve(saved);},close(){}})}}});
 const picker=()=>s.nodes().find(n=>n.type==='Pressable'&&n.props.children?.some(c=>c?.props?.children?.includes('Chọn tệp')));
 s.render();await s.flush();const pending=picker().props.onPress();await s.flush();assert.equal(copies,1);
 const auth=s.h.getAuth();
 if(change==='task')params.taskId=id(9);
 else if(change==='environment')s.h.client.defaults.baseURL='https://other.example.test';
 else if(change==='session')s.h.changeAuth({...auth,token:s.h.jwt(id(1),'next-session')});
 else if(change==='actor')s.h.login('DRONE_OPERATOR',id(9));
 else {s.h.logout();s.render();await s.flush();s.h.changeAuth(auth);}
 s.render();await s.flush();
 assert.equal(s.nodes().find(n=>n.type==='VideoPreparationStatus').props.state.stage,'WAIT');
 assert.equal(picker().props.disabled,true);
 await picker().props.onPress();assert.equal(picks,1,'old operation still owns lock');
 d.resolve({...saved,name:'private-old.mp4'});await pending;await s.flush();
 assert.doesNotMatch(JSON.stringify(selection(s)),/private-old.mp4/);
 assert.equal(picker().props.disabled,false);
 await picker().props.onPress();await s.flush();assert.equal(picks,2);s.unmount();
});
test('Drone upload presents local preservation without a fake online/offline switch',async()=>{
 const s=drone('upload');s.render();await s.flush();
 assert.ok(!s.nodes().some(n=>n.props?.accessibilityRole==='radio'));
 assert.doesNotMatch(JSON.stringify(s.nodes()),/CHẾ ĐỘ ĐỒNG BỘ NGOẠI TUYẾN|Trực tuyến \(Wi-Fi\/4G\)/);
 assert.match(JSON.stringify(s.nodes()),/Tệp đã lưu/);assert.doesNotMatch(JSON.stringify(s.nodes()),/Đã tải lên thành công/);s.unmount();
});
test('Drone upload preserves picker bytes before displaying selection and reopens retained files explicitly',async()=>{
 let writes=0;const d=deferred();
 const s=drone('upload',{}, {params:{taskId:id(2)},pick:async()=>({canceled:false,assets:[{name:'new.mp4',uri:'file:///source.mp4',size:4}]}),modules:{
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[saved],preserve:async()=>{writes++;return d.promise;},close(){}})}}});
 s.render();await s.flush();assert.doesNotMatch(JSON.stringify(selection(s)),/retained.mp4/);
 const pending=s.nodes().find(n=>n.type==='Pressable'&&n.props.children?.some(c=>c?.props?.children?.includes('Chọn tệp'))).props.onPress();
 await s.flush();assert.equal(writes,1);assert.equal(s.nodes().find(n=>n.type==='VideoPreparationStatus').props.state.stage,'OPEN');assert.doesNotMatch(JSON.stringify(selection(s)),/new.mp4/);
 d.resolve({...saved,name:'new.mp4'});await pending;await s.flush();assert.match(JSON.stringify(selection(s)),/new.mp4/);
 await useSaved(s);await s.flush();assert.match(JSON.stringify(selection(s)),/retained.mp4/);s.unmount();
});
test('Drone upload retains prior selection when preservation fails and hides late preservation after logout',async()=>{
 for(const logout of [false,true]){
 const d=deferred();const s=drone('upload',{}, {params:{taskId:id(2)},pick:async()=>({canceled:false,assets:[{name:'new.mp4',uri:'file:///source.mp4',size:4}]}),modules:{
 '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[saved],preserve:()=>d.promise,close(){}})}}});
 s.render();await s.flush();await useSaved(s);await s.flush();
 assert.equal(s.nodes().some(n=>n.props?.accessibilityLabel==='Chọn tệp SRT'),false);
 const pending=s.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityLabel==='Chọn video MP4').props.onPress();await s.flush();
 if(logout){s.h.changeAuth({status:'SIGNED_OUT',user:null,token:null});s.render();}
 d.reject(Error('disk full'));await pending;await s.flush();
 const text=JSON.stringify(s.nodes());if(logout)assert.doesNotMatch(text,/retained.mp4|new.mp4/);else assert.match(text,/retained.mp4/);s.unmount();
 }
});
test('Drone sync reports read errors without success and can reopen storage after init failure',async()=>{
 let opens=0,reads=0,failInit=true,failRead=true;
 const identity={actor:id(1),environment:'fixture',session:'fixture',role:'DRONE_OPERATOR'};
 const s=drone('sync',{}, {exportName:'DroneSyncContent',expose:'DroneSyncContent',props:{identity},modules:{'expo-sqlite':{},
 '../../src/offline/database':{openDatabase:()=>{opens++;return{};},initDatabase:async()=>{if(failInit)throw Error('disk');}},
 '../../src/api/droneB6Journal':{listDroneB6RecoveryItems:async()=>[]},
 '../../src/offline/upload-queue':{currentQueueIdentity:()=>identity,sameQueueIdentity:()=>true,createQueueReader:()=>({cancel(){},read:async()=>{reads++;if(failRead)throw Error('read');return[];}}),queueChecksumLabel:()=>''}}});
 s.render();await s.flush();failInit=false;
 const button=()=>s.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityLabel==='Đọc lại hàng đợi');assert.equal(button().props.disabled,false);
 await button().props.onPress();await s.flush();assert.ok(opens>=2);assert.ok(reads>0);assert.match(JSON.stringify(s.nodes()),/Chưa đọc đủ dữ liệu trên máy/);assert.doesNotMatch(JSON.stringify(s.nodes()),/Đã làm mới danh sách/);
 failRead=false;await button().props.onPress();await s.flush();assert.match(JSON.stringify(s.nodes()),/Đã làm mới danh sách/);s.unmount();
});

function mountRecoverySync(listMissions) {
 const identity={actor:id(1),environment:'fixture',scope:'fixture',role:'DRONE_OPERATOR'};
 const items=[{projectId:id(2),missionId:id(3),legId:id(4),state:'ATTACH_PENDING'},
  {projectId:id(2),missionId:id(3),legId:id(5),state:'COMPLETE_PENDING'},
  {projectId:id(6),missionId:id(3),legId:id(7),state:'TRANSFER_COMPLETE'}];
 const reads=[];
 let current=true;
 const capture=()=>()=>current;
 const sync=drone('sync',{}, {exportName:'DroneSyncContent',expose:'DroneSyncContent',props:{identity},modules:{
  'expo-sqlite':{},
  '../../src/hooks/useOperatorReadScope':{useOperatorReadScope:()=>({key:'fixture',capture})},
  '../../src/offline/database':{openDatabase:()=>({}),initDatabase:async()=>{}},
  '../../src/offline/upload-queue':{sameQueueIdentity:()=>current,createQueueReader:()=>({cancel(){},read:async()=>[]}),queueChecksumLabel:()=>''},
  '../../src/api/droneB6Journal':{listDroneB6RecoveryItems:async()=>items},
  '../../src/api/droneB6Api':{listDroneMissionsM15:(...args)=>{reads.push(args);return listMissions();}},
 }});
 const buttons=()=>sync.nodes().filter(n=>n.type==='Pressable'&&items.some(item=>n.props.key===`${item.projectId}:${item.missionId}:${item.legId}`));
 return {sync,buttons,reads,endSession:()=>{current=false;}};
}

test('CP10 Sync uses one scoped M15 page for recovery codes and keeps the exact recovery route',async()=>{
 const response=deferred();
 const {sync,buttons,reads,endSession}=mountRecoverySync(()=>response.promise);
 try {
  sync.render();await sync.flush();
  assert.deepEqual(reads,[[undefined,100]]);
  assert.equal(buttons().length,3);
  assert.ok(buttons().every(row=>JSON.stringify(row).includes('Chuyến bay khảo sát')));
  response.resolve({items:[{projectId:id(2),missionId:id(3),missionCode:'K7M3P'},
   {projectId:id(6),missionId:id(8),missionCode:'46HZQ'},{projectId:id(6),missionId:id(3),missionCode:'B6-00000000'}]});
  await sync.flush();
  assert.equal(buttons().length,3);
  assert.ok(buttons().slice(0,2).every(row=>JSON.stringify(row).includes('K7M3P')));
  assert.match(JSON.stringify(buttons()[2]),/Chuyến bay khảo sát/);
  assert.doesNotMatch(JSON.stringify(buttons()),/46HZQ|B6-0000/);
  const open=buttons()[1].props.onPress;open();
  assert.deepEqual(JSON.parse(JSON.stringify(sync.nav[0].params)),{projectId:id(2),missionId:id(3),recoveryLegId:id(5)});
  endSession();open();assert.equal(sync.nav.length,1);
 } finally {sync.unmount();}
});

for(const scenario of ['offline','session ended'])test(`CP10 Sync keeps the recovery label when M15 is ${scenario}`,async()=>{
 const response=deferred();
 const {sync,buttons,reads,endSession}=mountRecoverySync(()=>response.promise);
 try {
  sync.render();await sync.flush();
  assert.equal(reads.length,1);
  if(scenario==='offline'){
   response.reject(new Error('offline'));
  }else{
   endSession();
   response.resolve({items:[{projectId:id(2),missionId:id(3),missionCode:'K7M3P'}]});
  }
  await sync.flush();
  assert.equal(buttons().length,3);
  assert.ok(buttons().every(row=>JSON.stringify(row).includes('Chuyến bay khảo sát')));
  buttons()[0].props.onPress();
  assert.equal(sync.nav.length,scenario==='offline'?1:0);
 } finally {sync.unmount();}
});

test('Drone log does not fetch duplicate task data across an actor bounce',async()=>{
 let sessionIdentity,reads=0; const props={scope:''},s=drone('log',{listOperatorSurveyTasksReal:async()=>{reads++;return {items:[],nextCursor:null};}},{exportName:'DroneLogContent',expose:'DroneLogContent',props,modules:{'../../src/api/authApi':{passwordSessionIdentity:t=>sessionIdentity(t)}}});
 // Use the actual exported scope from the running auth fixture.
 sessionIdentity=s.h.load('src/api/authApi.ts').passwordSessionIdentity;const current=s.h.getAuth();props.scope=JSON.stringify([null,sessionIdentity(current.token)]);
 s.render();s.h.login('DRONE_OPERATOR',id(9));s.h.changeAuth(current);
 await s.flush();assert.equal(reads,0);
 assert.ok(!s.nodes().some(n=>n.type==='Pressable'&&JSON.stringify(n).includes('00000002')));s.unmount();
});

test('Operator restores a hashed local file without mislabelling it missing',async()=>{
 const file={...saved,availability:'LOCAL_READY',checksumSha256:'a'.repeat(64)};
 const s=drone('upload',{}, {params:{taskId:id(2)},modules:{'../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],close(){}})}}});
 s.render();await s.flush();await showFiles(s);const button=s.nodes().find(n=>n.props.accessibilityLabel==='Dùng tệp đã lưu: retained.mp4');assert.equal(button.props.disabled,false);
 await button.props.onPress();await s.flush();assert.match(JSON.stringify(selection(s)),/retained.mp4/);assert.doesNotMatch(JSON.stringify(s.nodes()),/Không tìm thấy tệp/);s.unmount();
});

test('Operator one press transfers verified video then submits and reads the dataset receipt',async()=>{
 const file={...saved,taskId:id(2),projectId:id(3),availability:'LOCAL_READY',checksumSha256:'a'.repeat(64)};
 const calls=[],pending=deferred(),preflight=deferred();let receipt=null,taskReads=0,submitReadOptions;
 const task={id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',scope:[{routeVersionId:id(5)}],version:'version'};
 const s=drone('upload',{
  getOperatorSurveyTaskDetailReal:async(_taskId,_signal,options)=>{taskReads++;submitReadOptions=options;return {data:task,etag:'"version"'};},
  listEligibleOperatorDronesReal:async()=>({items:[{id:id(7),serialNo:'QA'}],nextCursor:null}),
 },{params:{taskId:id(2),projectId:id(3)},modules:{
  '../../src/api/droneSelectionJournal':{openDroneSelectionJournal:async()=>({read:async()=>({droneId:id(7)}),close(){}})},
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async()=>receipt?[receipt]:[],close(){}})},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],close(){}}),openDroneFileReader:async()=>()=>assert.fail('this fixture only checks progress')},
  '../../src/api/droneDatasetWorkflow':{
   operatorDatasetScope:()=> 'owner',
   orchestrateDroneUpload:async plan=>{await preflight.promise;calls.push(['transfer',plan]);await plan.openReader();await pending.promise;return {fileId:id(8)};},
   submitDroneDataset:async plan=>{calls.push(['submit',plan]);return receipt={status:'DATASET_CONFIRMED',receipt:{datasetId:id(9)}};},
   readOperatorDatasetReadback:async(owner,datasetId)=>{calls.push(['read',owner,datasetId]);return {dataset:{surveyTaskId:id(2)}};},
  }
 }});
 s.render();await s.flush();await useSaved(s);await s.flush();
 s.nodes().find(n=>n.type==='RecordingDateTimeField').props.onChangeText('2026-11-14 08:30');await s.flush();
 const send=()=>s.nodes().find(n=>n.props.title==='Nộp bộ dữ liệu 4K RGB'||n.props.title==='Đang gửi dữ liệu…');
 assert.equal(send().props.disabled,false);const readsBeforeClick=taskReads,submit=send().props.onPress;submit();await s.flush();
 assert.equal(taskReads,readsBeforeClick,'the screen leaves initial task authority to the transfer');
 assert.ok(s.nodes().some(n=>n.props.testID==='dataset-transfer-card'),'preflight must not leave a blank screen');
 assert.match(JSON.stringify(s.nodes()),/Đang chuẩn bị gửi/);
 assert.equal(s.nodes().filter(n=>n.type==='ActivityIndicator').length,1);
 preflight.resolve();await s.flush();
 assert.equal(send(),undefined);submit();await s.flush();assert.equal(calls.length,1);
 assert.ok(s.nodes().some(n=>n.props.testID==='dataset-transfer-card'));
 assert.ok(!s.nodes().some(n=>n.type==='RecordingDateTimeField'));
 assert.ok(!s.nodes().some(n=>n.props.accessibilityLabel==='Dùng tệp đã lưu: retained.mp4'));
 assert.equal(s.nodes().filter(n=>n.type==='ActivityIndicator').length,0,'byte progress must not show a second spinner');
 const progress=s.nodes().find(n=>n.props.accessibilityRole==='progressbar');assert.equal(progress.props.accessibilityValue.now,0);
 const transferPlan=calls[0][1];transferPlan.onProgress(2,4);await s.flush();
 assert.equal(s.nodes().find(n=>n.type==='UploadTransferRate').props.sample.baselineBytes,2,'resumed parts form the baseline');
 transferPlan.onProgress(4,4);await s.flush();
 assert.equal(s.nodes().find(n=>n.type==='UploadTransferRate').props.sample.sentBytes,4);
 assert.ok(s.nodes().some(n=>n.props.accessibilityLiveRegion==='polite'));
 assert.ok(!s.nodes().some(n=>n.props.accessibilityRole==='status'),'unsupported Android role must not return');
 pending.resolve();await s.flush();
 assert.equal(taskReads,readsBeforeClick+1,'the screen retains its final task read before submit');
 assert.equal(submitReadOptions?.requireFreshEtag,true);
 assert.ok(!s.nodes().some(n=>n.type==='UploadTransferRate'),'completed transfer releases the speed display');
 assert.deepEqual(calls.map(c=>c[0]),['transfer','submit','read']);
 assert.deepEqual(Array.from(calls[1][1].payload.videoFileIds),[id(8)]);assert.equal(calls[1][1].payload.deviceId,id(7));
 assert.equal(calls[1][1].ifMatch,'"version"');
 assert.match(JSON.stringify(s.nodes()),/Máy chủ đã nhận bộ dữ liệu/);
 assert.ok(!s.nodes().some(n=>n.type==='RecordingDateTimeField'));
 assert.equal(s.nodes().filter(n=>n.type==='ActivityIndicator').length,0);s.unmount();
});

test('Operator pause aborts the active attempt and waits for explicit resume after journal readback',async()=>{
 const file={...saved,taskId:id(2),projectId:id(3)};
 const drain=deferred(), readback=deferred(), attempts=[];
 let holdReadback=false;
 const task={id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',scope:[],version:'version'};
 const s=drone('upload',{
  getOperatorSurveyTaskDetailReal:async()=>({data:task,etag:'"version"'}),
  listEligibleOperatorDronesReal:async()=>({items:[{id:id(7)}],nextCursor:null}),
 },{params:{taskId:id(2),projectId:id(3)},modules:{
  '../../src/api/droneSelectionJournal':{openDroneSelectionJournal:async()=>({read:async()=>({droneId:id(7)}),close(){}})},
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async()=>{if(holdReadback)await readback.promise;return [];},close(){}})},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],close(){}}),openDroneFileReader:async()=>()=>{}},
  '../../src/api/droneDatasetWorkflow':{
   orchestrateDroneUpload:async plan=>{
    attempts.push(plan);
    await plan.openReader(plan.signal);
    if(attempts.length===1){await drain.promise;return {fileId:id(8)};}
    throw Error('end of explicit resume fixture');
   },
   submitDroneDataset:async()=>assert.fail('paused attempt cannot submit even if a late upload result appears'),
  },
 }});
 try{
  s.render();await s.flush();await useSaved(s);await s.flush();
  s.nodes().find(n=>n.type==='RecordingDateTimeField').props.onChangeText('2026-11-14 08:30');await s.flush();
  const submit=()=>s.nodes().find(n=>n.props.title==='Nộp bộ dữ liệu 4K RGB');
  const stalePress=submit().props.onPress;
  stalePress();await s.flush();
  assert.equal(attempts.length,1);
  const stop=s.nodes().find(n=>n.props.title==='Dừng tải lên');
  stop.props.onPress();await s.flush();
  assert.ok(attempts[0].signal.aborted);
  assert.ok(s.nodes().some(n=>n.props.title==='Đang dừng…'&&n.props.disabled));
  holdReadback=true;drain.resolve();await s.flush();
  stalePress();await s.flush();
  assert.equal(attempts.length,1);
  holdReadback=false;readback.resolve();await s.flush();
  assert.equal(attempts.length,1);
  submit().props.onPress();await s.flush();
  assert.equal(attempts.length,2);
  assert.equal(attempts[1].signal.aborted,false);
 }finally{s.unmount();}
});

test('Operator corrects a retained warranty rejection with video only and preserves legacy file references', async () => {
 const file={...saved,taskId:id(2),projectId:id(3)};
 const telemetry={...file,key:id(6),kind:'TELEMETRY',name:'retained.srt'};
 const initialDate = '2026-11-06 08:30';
 const rejected = { key:id(9), taskId:id(2), status:'FAILED',
  body:{recordedAt:new Date(initialDate.replace(' ', 'T') + ':00').toISOString()},
  error:{status:422,code:'survey_outside_warranty',field:'recordedAt',warrantyStartDate:'2026-11-07',warrantyEndDate:'2026-11-27',reconciled:true} };
 const verifiedUpload = { localFileId:file.key, status:'VERIFIED', fileId:id(8) };
 const task={id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',scope:[{routeVersionId:id(5)}],version:'version'};
 let sent, savedDraft;const transfers=[];
 const s=drone('upload',{
  getOperatorSurveyTaskDetailReal:async()=>({data:task,etag:'"version"'}),
  listEligibleOperatorDronesReal:async()=>({items:[{id:id(7),serialNo:'QA'}],nextCursor:null}),
 },{params:{taskId:id(2),projectId:id(3)},modules:{
  '../../src/api/operatorUploadDraft':{openOperatorUploadDraft:async()=>({
   read:async()=>({videoKey:file.key,telemetryKey:telemetry.key,recordedAt:initialDate,timeOffset:'legacy-offset'}),
   save:async draft=>{savedDraft=draft;},close(){},
  })},
  '../../src/api/droneSelectionJournal':{openDroneSelectionJournal:async()=>({read:async()=>({droneId:id(7)}),close(){}})},
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({
   read:async kind=>kind==='dataset'?[rejected]:[verifiedUpload],close(){},
  })},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file,telemetry],close(){}})},
  '../../src/api/droneDatasetWorkflow':{
   operatorDatasetScope:()=> 'owner',
   orchestrateDroneUpload:async plan=>{transfers.push(plan);return verifiedUpload;},
   submitDroneDataset:async plan=>{sent=plan;return {status:'DATASET_CONFIRMED',receipt:{datasetId:id(9)}};},
   readOperatorDatasetReadback:async()=>({dataset:{surveyTaskId:id(2)}}),
  },
 }});
 s.render();await s.flush();
 const date=()=>s.nodes().find(n=>n.type==='RecordingDateTimeField');
 const send=()=>s.nodes().find(n=>n.props.title==='Nộp bộ dữ liệu 4K RGB');
 assert.equal(date()?.props.value,initialDate);
 assert.equal(date().props.disabled,false);
 assert.match(date().props.error,/07\/11\/2026.*27\/11\/2026/);
 assert.equal(send().props.disabled,true);
 assert.match(JSON.stringify(selection(s)),/retained.mp4/);
 await showFiles(s);
 assert.doesNotMatch(JSON.stringify(s.nodes()),/SRT|retained.srt/);
 date().props.onChangeText('2026-11-10 08:30');await s.flush();
 assert.equal(send().props.disabled,false);
 send().props.onPress();await s.flush();
 assert.deepEqual(Array.from(sent.payload.telemetryFileIds),[]);
 assert.deepEqual(Array.from(sent.payload.videoFileIds),[id(8)]);
 assert.equal(sent.payload.pairs[0].telemetryFileId,null);
 assert.equal(sent.payload.pairs[0].timeOffsetMilliseconds,0);
 assert.equal(transfers.length,1);
 assert.equal(transfers[0].file.purpose,'SURVEY_VIDEO');
 assert.equal(savedDraft.videoKey,file.key);
 assert.equal(savedDraft.telemetryKey,telemetry.key);
 assert.equal(savedDraft.timeOffset,'legacy-offset');
 assert.equal(savedDraft.recordedAt,'2026-11-10 08:30');
 s.unmount();
});

test('Operator shows the current upload instead of a cancelled session for the same clip',async()=>{
 const file={...saved,taskId:id(2),projectId:id(3)};
 const base={taskId:id(2),projectId:id(3),purpose:'SURVEY_VIDEO',body:{fileName:file.name},parts:[]};
 const cancelled={...base,key:id(8),uploadId:id(9),status:'FAILED',cancelRequest:{phase:'CONFIRMED'},error:{code:'upload_cancelled'}};
 const current={...base,key:id(10),uploadId:id(11),status:'PARTS_IN_PROGRESS',error:{code:'part_transport_unknown',storageCode:'AccessDenied',status:403}};
 const s=drone('upload',{}, {params:{taskId:id(2),projectId:id(3)},modules:{
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async kind=>kind==='upload'?[cancelled,current]:[],close(){}})},
 }});
 s.render();await s.flush();
 const nodes=JSON.stringify(s.nodes());
 assert.doesNotMatch(nodes,/Đã hủy phiên tải lên|Phiên tải lên đã lưu|AccessDenied/);
 assert.match(nodes,/Phiên tải lên hiện tại/);
 assert.match(nodes,/Dịch vụ lưu tệp từ chối phần tải lên/);
 s.unmount();
});

for(const [label,failure,expected] of [
 ['connection lost',new TypeError('Network request failed'),/Kết nối bị gián đoạn.*Kiểm tra mạng/],
 ['storage denied',Object.assign(Error('drone_storage_part_rejected'),{response:{status:403},storageCode:'AccessDenied'}),/Dịch vụ lưu tệp từ chối/],
 ['API denied',Object.assign(Error('private backend diagnostics'),{response:{status:403}}),/không còn quyền nộp dữ liệu/],
])test(`Operator explains ${label} without exposing diagnostics or submitting an unverified video`,async()=>{
 const file={...saved,taskId:id(2),projectId:id(3)};
 const task={id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',version:'version'};
 let transfers=0,submissions=0;
 const s=drone('upload',{
  getOperatorSurveyTaskDetailReal:async()=>({data:task,etag:'"version"'}),
  listEligibleOperatorDronesReal:async()=>({items:[{id:id(7)}],nextCursor:null}),
 },{params:{taskId:id(2),projectId:id(3)},modules:{
  '../../src/api/operatorUploadDraft':{openOperatorUploadDraft:async()=>({read:async()=>({videoKey:file.key,recordedAt:'2026-11-14 08:30'}),save:async()=>{},close(){}})},
  '../../src/api/droneSelectionJournal':{openDroneSelectionJournal:async()=>({read:async()=>({droneId:id(7)}),close(){}})},
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async()=>[],close(){}})},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],close(){}})},
  '../../src/api/droneDatasetWorkflow':{
   orchestrateDroneUpload:async()=>{transfers++;throw failure;},
   submitDroneDataset:async()=>{submissions++;},
  },
 }});
 s.render();await s.flush();
 assert.equal(transfers,0);
 await s.press('Nộp bộ dữ liệu 4K RGB');await s.flush();
 const alerts=s.nodes().filter(n=>n.props.accessibilityRole==='alert').map(n=>n.props.children.join(''));
 assert.equal(alerts.length,1);
 assert.match(alerts[0],expected);
 assert.doesNotMatch(alerts[0],/403|AccessDenied|Network request failed|private backend diagnostics/);
 assert.equal(transfers,1);assert.equal(submissions,0);
 s.unmount();
});

test('Operator preserves a confirmed dataset receipt when the readback is unavailable', async () => {
 const receipt={status:'DATASET_CONFIRMED',receipt:{datasetId:id(9)}};
 let reads=0;
 const s=drone('upload',{}, {params:{taskId:id(2)},modules:{
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async kind=>kind==='dataset'?[receipt]:[],close(){}})},
  '../../src/api/droneDatasetWorkflow':{
   operatorDatasetScope:()=> 'owner',
   readOperatorDatasetReadback:async()=>{reads++;throw Error('GET unavailable');},
  },
 }});
 s.render();await s.flush();
 const read=()=>s.nodes().find(n=>n.props.title==='Đọc lại kết quả nộp');
 assert.match(JSON.stringify(s.nodes()),/Máy chủ đã nhận bộ dữ liệu/);
 read().props.onPress();await s.flush();
 assert.equal(reads,1);
 assert.match(JSON.stringify(s.nodes()),/Máy chủ đã nhận bộ dữ liệu\. Chưa đọc lại được kết quả/);
 assert.ok(read());
 assert.equal(s.nodes().some(n=>n.props.title==='Nộp bộ dữ liệu 4K RGB'),false);
 s.unmount();
});

for(const status of ['PREPARED','DATASET_UNKNOWN'])test(`video-only form preserves the exact retained ${status} dataset body`,async()=>{
 const body={videoFileIds:[id(8)],telemetryFileIds:[id(6)],recordedAt:'2026-11-10T01:30:00.000Z',deviceId:id(7),scope:[{routeVersionId:id(5)}],pairs:[{videoFileId:id(8),telemetryFileId:id(6),timeOffsetMilliseconds:250}]};
 const original=JSON.stringify(body);
 const intent={taskId:id(2),projectId:id(3),status,ifMatch:'"retained-version"',body};
 const calls=[];
 const send=async plan=>{calls.push(plan);return {...intent,status:'DATASET_CONFIRMED',receipt:{datasetId:id(9)}};};
 const s=drone('upload',{}, {params:{taskId:id(2)},modules:{
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async kind=>kind==='dataset'?[intent]:[],close(){}})},
  '../../src/api/droneDatasetWorkflow':{
   operatorDatasetScope:()=> 'owner',submitDroneDataset:send,replayDroneDataset:send,
   orchestrateDroneUpload:async()=>{assert.fail('retained dataset must not upload files again');},
   readOperatorDatasetReadback:async()=>({dataset:{surveyTaskId:id(2)}}),
  },
 }});
 s.render();await s.flush();
 await s.press(status==='PREPARED'?'Tiếp tục nộp yêu cầu đã lưu':'Gửi lại đúng yêu cầu đã lưu');await s.flush();
 assert.equal(calls.length,1);assert.equal(JSON.stringify(calls[0].payload),original);
 assert.equal(calls[0].ifMatch,'"retained-version"');assert.equal(JSON.stringify(intent.body),original);
 s.unmount();
});
