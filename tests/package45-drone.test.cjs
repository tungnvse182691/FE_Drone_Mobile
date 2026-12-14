const {test}=require('node:test'); const assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
const task={id:id(2),projectId:id(3),operatorId:id(1),scope:[],status:'NEW_ASSIGNED',version:'v1'};
function drone(file,api={},extra={}) {
  const component=name=>({[name]:name});
  // Upload reads API-226 on mount to resolve the project scope. Tests that
  // exercise unrelated upload behavior do not need a server detail response;
  // keep that read explicitly unavailable instead of letting an incomplete
  // module mock crash during module/effect evaluation.
  const defaultDroneApi={getOperatorSurveyTaskDetailReal:async()=>{throw Error('detail_not_mocked');}};
  let s;
  s=screen(`app/(drone)/${file}.tsx`,{...extra,moduleFactories:{'../../src/hooks/useOperatorWorkPackage':({react})=>{
    const mod={exports:{}};
    require('node:vm').runInNewContext(require('typescript').transpileModule(require('node:fs').readFileSync('src/hooks/useOperatorWorkPackage.ts','utf8'),{compilerOptions:{module:1}}).outputText,{module:mod,exports:mod.exports,require:n=>n==='react'?react:n==='../api/droneApi'?api:n==='./useOperatorReadScope'?{useOperatorReadScope:(...a)=>s.h.load('src/hooks/useOperatorReadScope.ts').useOperatorReadScope(...a)}:n==='../api/operatorOfflineCache'?{readOperatorSnapshot:(...a)=>s.h.load('src/api/operatorOfflineCache.ts').readOperatorSnapshot(...a)}:n==='../api/operatorMapGeometry'?{operatorMapSegments:(...a)=>s.h.load('src/api/operatorMapGeometry.ts').operatorMapSegments(...a)}:n==='../api/errorCatalog'?{messageFor:(...a)=>s.h.load('src/api/errorCatalog.ts').messageFor(...a)}:{parseProblemDetails:(...a)=>s.h.load('src/api/problemDetails.ts').parseProblemDetails(...a)}});
    return mod.exports;
  },'../../src/hooks/useOperatorTaskPages':({react,modules})=>{
    const mod={exports:{}};
    require('node:vm').runInNewContext(require('typescript').transpileModule(require('node:fs').readFileSync('src/hooks/useOperatorTaskPages.ts','utf8'),{compilerOptions:{module:1}}).outputText,{module:mod,exports:mod.exports,require:n=>n==='react'?react:n==='expo-router'?modules[n]:n==='../api/droneApi'?api:n==='../api/operatorOfflineCache'?{readOperatorSnapshot:(...a)=>s.h.load('src/api/operatorOfflineCache.ts').readOperatorSnapshot(...a),operatorCachedNotice:(...a)=>s.h.load('src/api/operatorOfflineCache.ts').operatorCachedNotice(...a)}:{useOperatorReadScope:(...a)=>s.h.load('src/hooks/useOperatorReadScope.ts').useOperatorReadScope(...a)}});
    return mod.exports;
  },...extra.moduleFactories},modules:{
    '../../src/components/drone/RecordingDateTimeField':component('RecordingDateTimeField'),
    '../../src/components/drone/VideoPreparationStatus':component('VideoPreparationStatus'),
    '../../src/components/drone/UploadTransferRate':component('UploadTransferRate'),
    '../../src/components/drone/OperatorTaskRow':{OperatorTaskRow:'OperatorTaskRow',OperatorTaskSkeleton:'OperatorTaskSkeleton'},
    '../../src/components/AppHeader':component('AppHeader'), '../../src/components/Card':component('Card'),
    '../../src/components/Chip':component('Chip'),'../../src/components/EmptyState':component('EmptyState'),
    '../../src/components/AnimatedPressable':component('AnimatedPressable'), '../../src/components/Toast':component('Toast'),
    '../../src/components/drone/DroneDatasetReadbackPanel':component('DroneDatasetReadbackPanel'),
    '../../src/components/drone/DroneTaskCommandPanel':component('DroneTaskCommandPanel'),
    '../../src/components/map/RoadGuardMapLibre':component('RoadGuardMapLibre'),
    '../../src/api/droneApi':{...defaultDroneApi,...api},...extra.modules,
  }}); s.h.login('DRONE_OPERATOR',id(1)); return s;
}
test('Drone profile keeps cards without fabricated pilot, hardware, statistics or cleanup success',async()=>{
  const s=drone('profile');s.render();await s.flush();
  const text=JSON.stringify(s.nodes());
  assert.doesNotMatch(text,/HH-2089|128h|M350-HH-02|142 MB|Đội Khảo sát Số 1/);
  assert.doesNotMatch(text,/Mã NV: Chưa có mã nhân viên|Đội phụ trách|Thiết bị phân bổ|Chưa có dữ liệu phân bổ/);
  assert.ok(!s.nodes().some(n=>n.props?.accessibilityLabel==='Dọn dẹp cache máy')); s.unmount();
});
for(const file of ['home','requests']) test(`Drone ${file} discards late page after environment switch`,async()=>{
  const d=deferred();let calls=0;const s=drone(file,{listOperatorSurveyTasksReal:()=>++calls===1?d.promise:new Promise(()=>{})});s.render();
  s.h.client.defaults.baseURL='other-environment'; d.resolve({items:[task],nextCursor:null});await s.flush();
  assert.doesNotMatch(JSON.stringify(s.nodes()),/00000002/);s.unmount();
});
test('Drone upload discards picker response after logout and does not assert RTK match',async()=>{
  const d=deferred();const s=drone('upload',{}, {pick:()=>d.promise});s.render();await s.flush();
  const pending=s.nodes().find(n=>n.type==='Pressable'&&n.props.children?.some(c=>c?.props?.children?.includes('Chọn tệp'))).props.onPress();
  s.h.changeAuth({status:'SIGNED_OUT',user:null,token:null});d.resolve({canceled:false,assets:[{name:'private-video.mp4',uri:'private',size:200}]});await pending;await s.flush();
  assert.doesNotMatch(JSON.stringify(s.nodes()),/private-video|Khớp trạm RTK/);s.unmount();
});
module.exports={drone,id,task};

for(const file of ['request-detail','request-decline','work-package']) test(`Drone ${file} discards task after logout`,async()=>{
  const d=deferred(); const s=drone(file,{getOperatorSurveyTaskDetailReal:()=>d.promise,getOperatorWorkPackageReal:()=>d.promise},{params:{taskId:task.id}});
  s.render(); s.h.changeAuth({status:'SIGNED_OUT',user:null,token:null});
  d.resolve({data:file==='work-package'?{task,geometryRefs:[]}:task,etag:'"v1"'}); await s.flush();
  assert.doesNotMatch(JSON.stringify(s.nodes()),/00000002|00000003/); s.unmount();
});

test('Drone work package retains task when geometry read fails and hides invalid GPS',async()=>{
 const wp={task,geometryRefs:[{routeVersionId:id(4),segmentSetId:id(5),segmentIds:[id(6)]}],accessPoint:{point:{latitude:200,longitude:106},source:'PLANNED_RENDEZVOUS'}};
 const s=drone('work-package',{getOperatorWorkPackageReal:async()=>({data:wp}),getOperatorGeometryPackageReal:async()=>{throw Error('offline');}},{params:{taskId:task.id}});
 s.render(); await s.flush();const text=JSON.stringify(s.nodes());
 assert.match(text,/Thông tin nhiệm vụ vẫn được giữ/);assert.match(text,/Nhiệm vụ khảo sát/);assert.doesNotMatch(text,/200.000000/);s.unmount();
});
test('Drone sync local ACK is not a server receipt and raw payload/error is not rendered',()=>{
 const s=drone('sync',{}, {exportName:'describeItem',expose:'describeItem',props:{id:'local',kind:'submit_dataset',status:'ACKED',attempt:1,last_error:'private-backend-detail',payload_json:'{}',checksum_sha256:null},modules:{'expo-sqlite':{}}});
 s.render();const result=s.nodes()[0];
 // The exported formatter returns a data object, not an Android view.
 assert.match(result.statusText,/chưa xác minh/);assert.doesNotMatch(JSON.stringify(result),/private-backend-detail/);s.unmount();
});

test('Drone read survives refresh status changes in same sid but not actor bounce',async()=>{
 for(const bounce of [false,true]) {
  const d=deferred();let calls=0;const s=drone('requests',{listOperatorSurveyTasksReal:()=>++calls===1?d.promise:new Promise(()=>{})},{params:{mode:'legacy'}});s.render();
  const initial=s.h.getAuth();
  if(bounce){s.h.login('DRONE_OPERATOR',id(7));s.h.changeAuth(initial);}
  else {s.h.changeAuth({...initial,status:'REFRESHING'});s.h.changeAuth(initial);}
  d.resolve({items:[task],nextCursor:null});await s.flush();
  if(bounce) assert.doesNotMatch(JSON.stringify(s.nodes()),/00000002/);
  else assert.match(JSON.stringify(s.nodes()),/00000002/);
  s.unmount();
 }
});

test('Drone task recovery remains reachable even when current detail GET is forbidden',async()=>{
 for(const file of ['request-detail','request-decline']) {
  const s=drone(file,{getOperatorSurveyTaskDetailReal:async()=>{throw {response:{status:403}};}},{params:{taskId:id(2)}});
  s.render();await s.flush();assert.ok(s.nodes().some(n=>n.type==='DroneTaskCommandPanel'&&n.props.taskId===id(2)));s.unmount();
 }
});
