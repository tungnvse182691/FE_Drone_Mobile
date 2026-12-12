const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const component='src/components/drone/VideoPreparationStatus.tsx';
const text=s=>s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join('\n');
const {drone,id}=require('./package45-drone.test.cjs');

test('Saved files uses one full-width disclosure that refreshes on open and preserves file selection',async()=>{
 let reads=0;
 const file={key:id(8),kind:'VIDEO',name:'retained.mp4',size:4,availability:'LOCAL_READY',checksumSha256:'a'.repeat(64)};
 const s=drone('upload',{}, {params:{taskId:id(2)},modules:{
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>{reads++;return [file];},close(){}})},
 }});
 try{
  s.render();await s.flush();
  assert.ok(!s.nodes().some(n=>n.props.accessibilityLabel==='Đọc lại tệp đã lưu'));
  const toggle=()=>s.nodes().find(n=>n.props.testID==='saved-files-toggle');
  assert.equal(toggle().props.accessibilityState.expanded,false);
  assert.match(text(s),/Mở/);
  const before=reads;await toggle().props.onPress();await s.flush();
  assert.equal(toggle().props.accessibilityState.expanded,true);assert.ok(reads>before);
  assert.match(text(s),/Thu gọn/);
  await s.nodes().find(n=>n.props.accessibilityLabel==='Dùng tệp đã lưu: retained.mp4').props.onPress();await s.flush();
  await toggle().props.onPress();await s.flush();
  assert.equal(toggle().props.accessibilityState.expanded,false);
  assert.equal(s.nodes().find(n=>n.type==='VideoPreparationStatus').props.state.name,file.name);
 }finally{s.unmount();}
});

test('Online picker explains storage failure and retains the existing selection',async()=>{
 const failure=Object.assign(Error('drone_file_storage_low'),{requiredBytes:1800000000,availableBytes:700000000});
 const s=drone('upload',{}, {params:{taskId:id(2)},pick:async()=>({canceled:false,assets:[{name:'flight.mp4',size:837890547,uri:'content://fixture/video'}]}),modules:{
  '../../src/components/drone/VideoPreparationStatus':{VideoPreparationStatus:'VideoPreparationStatus'},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[],close(){},preserve:async()=>{throw failure;}})},
 }});
 try{
  s.render();await s.flush();await s.nodes().find(n=>n.props.accessibilityLabel==='Chọn video MP4').props.onPress();await s.flush();
  const state=s.nodes().find(n=>n.type==='VideoPreparationStatus').props.state;
  assert.equal(state.stage,'ERROR');assert.match(state.error,/không đủ chỗ/);assert.match(state.error,/1800,0 MB/);assert.match(state.error,/700,0 MB/);
 }finally{s.unmount();}
});
test('Video preparation describes actual stages and local ready without invented overall percentage',async()=>{
 for(const [stage,expected] of [['PICK','Đang chọn video'],['COPY','Đang sao lưu video'],['HASH','Đang kiểm tra tính toàn vẹn'],['PERSIST','Đang lưu kết quả bảo vệ'],['READY','Đã lưu trên thiết bị'],['ERROR','Chưa chuẩn bị được video']]){
  const s=screen(component,{exportName:'VideoPreparationStatus',props:{state:{stage,name:'long-field-flight.mp4',size:51449564,error:'Tệp gốc vẫn được giữ.'}},modules:{'react-native-reanimated':{useReducedMotion:()=>true}}});
  s.render();await s.flush();assert.match(text(s),new RegExp(expected));assert.match(text(s),/51,4 MB/);
  assert.doesNotMatch(text(s),/%|100|còn lại/);assert.ok(s.nodes().some(n=>n.props.numberOfLines===2));
  assert.ok(!s.nodes().some(n=>n.type==='ActivityIndicator'));s.unmount();
 }
});

test('Preparation groups measured copy bytes and percent without duplicate size or premature completion',async()=>{
 for(const [bytes,percent] of [[0,0],[25*1000**2,25],[100*1000**2,99]]){
  const s=screen(component,{exportName:'VideoPreparationStatus',props:{state:{stage:'COPY',name:'flight.mp4',size:100*1000**2,copyBytes:bytes,source:'PROVIDER'}},modules:{'react-native-reanimated':{useReducedMotion:()=>true}}});
  s.render();await s.flush();assert.doesNotMatch(text(s),/Bước 3\/7|Đang chuẩn bị video/);
  assert.ok(s.nodes().some(n=>n.props.percent===percent));
  assert.ok(text(s).split('\n').includes(`${percent}%`));
  assert.ok(!text(s).split('\n').includes('100,0 MB'));
  assert.ok(s.nodes().filter(n=>n.type==='Text').length<=5);
  assert.match(text(s),new RegExp(`${bytes===0?'0 B':String(bytes/1000**2)+',0 MB'} / 100,0 MB`));
  assert.doesNotMatch(text(s),/100%|đã tải lên máy chủ/i);
  if(bytes===0)assert.match(text(s),/ứng dụng nguồn/);
  s.unmount();
 }
 for(const copyBytes of [-1,NaN,Infinity,101]){
  const s=screen(component,{exportName:'VideoPreparationStatus',props:{state:{stage:'COPY',size:100,copyBytes}},modules:{'react-native-reanimated':{useReducedMotion:()=>true}}});
  s.render();await s.flush();assert.doesNotMatch(text(s),/%/);s.unmount();
 }
 const persist=screen(component,{exportName:'VideoPreparationStatus',props:{state:{stage:'PERSIST',size:100,copyBytes:100}},modules:{'react-native-reanimated':{useReducedMotion:()=>true}}});
 persist.render();await persist.flush();assert.match(text(persist),/Đang lưu kết quả bảo vệ/);assert.doesNotMatch(text(persist),/Bước 6\/7|%/);persist.unmount();
});

for(const mode of ['ready','cancel','error','logout','unmount'])test('Upload preparation finishes safely: '+mode,async()=>{
 const pending=deferred();let observe,copies=0;
 const file={key:'file',name:'flight.mp4',size:4,kind:'VIDEO',checksumSha256:'a'.repeat(64)};
 const s=drone('upload',{}, {params:{taskId:id(2)},pick:async()=>mode==='cancel'?{canceled:true}:{canceled:false,assets:[{name:file.name,size:4,uri:'file:///source'}]},modules:{
  '../../src/components/drone/VideoPreparationStatus':{VideoPreparationStatus:'VideoPreparationStatus'},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[],close(){},preserve:async(_kind,_asset,progress)=>{copies++;observe=progress;return pending.promise;}})},
 }});
 s.render();await s.flush();
 const choose=()=>s.nodes().find(n=>n.props.accessibilityLabel==='Chọn video MP4').props.onPress();
 const first=choose();await s.flush();
 if(mode==='cancel'){
  await first;await s.flush();assert.equal(copies,0);assert.ok(!s.nodes().some(n=>n.type==='VideoPreparationStatus'));s.unmount();return;
 }
 observe({stage:'PERSIST',name:file.name,size:4,elapsedMs:10,stageMs:5});await s.flush();
 assert.equal(s.nodes().find(n=>n.type==='VideoPreparationStatus').props.state.stage,'PERSIST');
 assert.equal(s.nodes().find(n=>n.type==='Button'&&n.props.title==='Nộp bộ dữ liệu 4K RGB').props.disabled,true);
 assert.doesNotMatch(text(s),/Đang sao lưu tệp, vui lòng chờ/);
 await choose();assert.equal(copies,1);
 if(mode==='logout'){s.h.logout();s.render();await s.flush();}
 if(mode==='unmount')s.unmount();
 if(mode==='error')pending.reject(Error('URI access denied'));else pending.resolve(file);
 await first;
 if(mode==='unmount')return;
 await s.flush();
 const state=s.nodes().find(n=>n.type==='VideoPreparationStatus')?.props.state;
 if(mode==='logout')assert.equal(state,undefined);
 else assert.equal(state.stage,mode==='error'?'ERROR':'READY');
 if(mode==='error')assert.ok(!s.nodes().some(n=>n.props.testID==='selected-video'));
 s.unmount();
});

test('Verified video keeps server status after dataset submission fails',async()=>{
 const file={key:id(8),taskId:id(2),projectId:id(3),kind:'VIDEO',name:'flight.mp4',size:4,uri:'file:///private/flight.mp4',availability:'LOCAL_READY',checksumSha256:'a'.repeat(64)};
 const s=drone('upload',{
  getOperatorSurveyTaskDetailReal:async()=>({data:{id:id(2),projectId:id(3),operatorId:id(1),status:'ACCEPTED',scope:[],version:'version'},etag:'"version"'}),
  listEligibleOperatorDronesReal:async()=>({items:[{id:id(7)}],nextCursor:null}),
 },{params:{taskId:id(2),projectId:id(3)},modules:{
  '../../src/api/droneSelectionJournal':{openDroneSelectionJournal:async()=>({read:async()=>({droneId:id(7)}),close(){}})},
  '../../src/api/droneTaskJournal':{openDroneUploadJournal:async()=>({read:async()=>[],close(){}})},
  '../../src/api/droneLocalFiles':{openDroneLocalFiles:async()=>({list:async()=>[file],close(){}})},
  '../../src/api/operatorUploadDraft':{openOperatorUploadDraft:async()=>({read:async()=>null,save:async()=>{},close(){}})},
  '../../src/api/droneDatasetWorkflow':{orchestrateDroneUpload:async()=>({fileId:id(9)}),submitDroneDataset:async()=>{throw Error('offline');}},
 }});
 s.render();await s.flush();s.nodes().find(n=>n.props.testID==='saved-files-toggle').props.onPress();await s.flush();
 await s.nodes().find(n=>n.props.accessibilityLabel==='Dùng tệp đã lưu: flight.mp4').props.onPress();await s.flush();
 assert.equal(s.nodes().find(n=>n.type==='VideoPreparationStatus').props.state.stage,'READY');
 s.nodes().find(n=>n.type==='RecordingDateTimeField').props.onChangeText('2026-11-14 08:30');await s.flush();
 await s.press('Nộp bộ dữ liệu 4K RGB');await s.flush();
 assert.match(text(s),/Máy chủ đã xác minh tệp/);assert.ok(!s.nodes().some(n=>n.type==='VideoPreparationStatus'));
 s.unmount();
});

test('Reduced motion progress is static and animation is cancelled on unmount',async()=>{
 let repetitions=0,cancelled=0;
 for(const reduced of [true,false]){
  const s=screen(component,{exportName:'PreparationBar',modules:{'react-native-reanimated':{
   __esModule:true,default:{View:'AnimatedView'},useReducedMotion:()=>reduced,useSharedValue:()=>({value:0}),useAnimatedStyle:fn=>fn(),
   Easing:{linear:'linear'},withTiming:v=>v,withRepeat:v=>{repetitions++;return v;},cancelAnimation:()=>cancelled++,
  }}});
  s.render();s.nodes().find(n=>n.props.accessibilityRole==='progressbar').props.onLayout({nativeEvent:{layout:{width:300}}});await s.flush();
  assert.equal(s.nodes().some(n=>n.type==='AnimatedView'),!reduced);s.unmount();
 }
 assert.ok(repetitions>0);assert.ok(cancelled>=2);
});
test('Cold picker shows real progress, prevents double pick, and retains old selection after error',async()=>{
 const d=deferred(),selected=[];let calls=0,progress;
 const s=screen('src/components/drone/OperatorLocalFiles.tsx',{exportName:'OperatorLocalFiles',props:{taskId:'task',onSelect:f=>selected.push(f)},modules:{
  '../../api/droneLocalFiles':{openLocalDroneFiles:async()=>({list:async()=>[],preserve:async(_kind,_asset,observe)=>{progress=observe;return d.promise;},close(){}})},
  '../../store/auth':{useAuthStore:{subscribe:()=>()=>{}}},
  'expo-document-picker':{getDocumentAsync:async()=>{calls++;return {canceled:false,assets:[{name:'flight.mp4',uri:'file:///picked',size:4}]};}},
  './VideoPreparationStatus':{VideoPreparationStatus:'VideoPreparationStatus'},'../Button':{Button:'Button'},
 }});
 s.render();await s.flush();const first=s.press('Thêm video MP4');await s.flush();
 progress({stage:'PERSIST',name:'flight.mp4',size:4,elapsedMs:20,stageMs:5});await s.flush();
 assert.equal(s.nodes().find(n=>n.type==='VideoPreparationStatus').props.state.stage,'PERSIST');
 await s.press('Thêm video MP4');assert.equal(calls,1);
 d.reject(Error('disk full'));await first;await s.flush();
 assert.equal(s.nodes().find(n=>n.type==='VideoPreparationStatus').props.state.stage,'ERROR');assert.equal(selected.length,0);
 assert.equal(s.nodes().find(n=>n.type==='Button').props.disabled,false);s.unmount();
});
