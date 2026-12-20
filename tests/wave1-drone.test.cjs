const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const {drone: scopedDrone}=require('./package45-drone.test.cjs');
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
const task=n=>({id:id(n),operatorId:id(1),projectId:id(98),status:'ACCEPTED',scope:[],version:'v1'});
const text=s=>s.nodes().filter(n=>n.type==='Text').map(n=>JSON.stringify(n.props.children)).join(' ');
test('W1-02 Requests offers page 2 even when current status filter is empty',async()=>{
 const calls=[],f=pagesHarness(async cursor=>{
   calls.push(cursor);return cursor?{items:[task(51)],nextCursor:null}:
    {items:Array.from({length:50},(_,i)=>({...task(i+1),status:'SUBMITTED'})),nextCursor:'page2'};
 });
 await f.s.flush();assert.equal(f.state().tasks.length,0);
 assert.match(JSON.stringify(f.s.nodes()),/trong các trang đã tải/);
 f.state().loadMore();await f.s.flush();assert.deepEqual(calls,[null,'page2']);
 assert.doesNotMatch(text(f.s),/tối đa 50/);assert.equal(f.state().nextCursor,null);
 assert.equal(f.state().tasks[0].id,id(51));f.s.unmount();
});
test('W1-05 Requests preserves AppHeader with correct page title',async()=>{
 const f=pagesHarness(async()=>({items:[],nextCursor:null}));await f.s.flush();
 assert.equal(f.s.nodes().find(n=>n.type==='SafeAreaScreen').props.header.props.title,'Khảo sát Drone');f.s.unmount();
});
function mapScreen(read){
 const calls=[],opened=[];
 const s=scopedDrone('survey-map',{}, {params:{projectId:id(98),surveyTaskId:id(1)},
   moduleFactories:{'react-native':({modules})=>({...modules['react-native'],Linking:{openURL:async url=>opened.push(url)}})}});
 s.h.client.get=async url=>{
   calls.push(url);
   return {data:{schemaVersion:'anh01.survey-work.v1',task:task(1),scopeVersion:'v1',geometryRefs:[],accessPoint:await read()}};
 };
 s.h.client.post=()=>calls.push('POST');s.render();return {s,calls,opened};
}
for(const status of [403,404,401,500,'timeout'])test('W1-03 WP '+status+' is distinct from absent point and retries only GET',async()=>{
 let bad=true;
 const {s,calls}=mapScreen(()=>{if(bad)throw typeof status==='number'?{response:{status}}:Error('timeout');return null;});
 await s.flush();const error=s.nodes().find(n=>n.type==='EmptyState');
 assert.equal(error.props.title,'Chưa tải được bản đồ');assert.doesNotMatch(text(s),/Chưa có điểm tiếp cận/);
 bad=false;error.props.onAction();await s.flush();
 assert.deepEqual(calls,Array(2).fill('/survey-tasks/'+id(1)+'/work-package'));
 assert.match(text(s),/Chưa có điểm tiếp cận/);assert.doesNotMatch(text(s),/Chỉ đường tới điểm/);s.unmount();
});
for(const [name,point] of [['null',null],['missing',undefined],['valid',{point:{latitude:10,longitude:106}}],['invalid',{point:{latitude:91,longitude:106}}]])test('R4 validates assigned access point '+name,async()=>{
 const {s,opened}=mapScreen(()=>point);await s.flush();
 assert.match(text(s),/Bản đồ tuyến bay/);assert.deepEqual(opened,[]);
 const action=s.nodes().find(n=>n.type==='AnimatedPressable'&&JSON.stringify(n).includes('điểm tiếp cận'));
 assert.equal(action.props.disabled,name!=='valid');action.props.onPress();await s.flush();
 assert.deepEqual(opened,name==='valid'?['https://www.google.com/maps/dir/?api=1&destination=10,106']:[]);s.unmount();
});
test('W1-03 late WP after session switch cannot render or enable Maps',async()=>{
 const d=deferred(),{s,opened}=mapScreen(()=>d.promise);await s.flush();
 s.h.login('DRONE_OPERATOR',id(8));d.resolve({point:{latitude:10,longitude:106}});await s.flush();s.render();
 assert.doesNotMatch(text(s),/Chỉ đường tới điểm/);assert.deepEqual(opened,[]);s.unmount();
});
test('W1-04 dataset integrity cannot turn UNKNOWN survey coverage into PASS',async()=>{
 for(const integrityStatus of ['PASSED','FAIL','UNKNOWN','NEW_STATUS']){
  const calls=[],authority={taskId:id(1),isCurrent:()=>true};
  const s=screen('src/components/drone/SurveyDatasetPanel.tsx',{exportName:'SurveyDatasetPanel',
   props:{authorize:()=>authority,writable:false},modules:{
    '../Card':{Card:'Card'},'../Button':{Button:'Button'},'./RecordingDateTimeField':{RecordingDateTimeField:'RecordingDateTimeField'},
    '../../api/droneSurveyDataset':{surveyDatasetAvailable:true,readSurveyDatasetDraft:async()=>({files:[]})},
    '../../api/droneSurveyResources':{
     readSurveyDatasetPage:async scope=>{calls.push(scope);return {items:[{id:id(8),versionNo:1,integrityStatus}],nextCursor:null};},
     readSurveyDatasetCoverage:async(scope,key)=>{calls.push([scope,key]);return {coverage:{items:[{overallCoverage:'UNKNOWN',scope:{segmentIds:[id(4)]}}]}};},
    },
   }});
  s.render();await s.flush();s.press('Xem dữ liệu đã nộp');await s.flush();s.press('Độ phủ của bộ dữ liệu phiên bản 1');await s.flush();
  assert.deepEqual(calls,[authority,[authority,id(8)]]);assert.match(text(s),/Chưa đánh giá/);assert.doesNotMatch(text(s),/Đạt|Không đạt|PASSED|NEW_STATUS/);s.unmount();
 }
});
test('R4 does not present retired access point precision as route guidance',async()=>{
 for(const accuracyMeters of [0,3.5,null,-1,NaN]){
 const {s,opened}=mapScreen(()=>({point:{latitude:10,longitude:106},accuracyMeters}));
 await s.flush();assert.doesNotMatch(text(s),/Độ chính xác vị trí|Chưa có dữ liệu độ chính xác|Bán kính an toàn/i);
 assert.ok(s.nodes().some(n=>n.props.testID==='survey-map-canvas'));
 assert.deepEqual(opened,[]);s.unmount();
 }
});

function pagesHarness(read) {
 const s=scopedDrone('requests');
 s.h.client.get=async(url,{params})=>{
   assert.equal(url,'/me/survey-tasks');
   return {data:await read(params.cursor??null)};
 };
 s.render();
 const find=id=>s.nodes().find(n=>n.props.testID===id);
 const state=()=>({
   tasks:s.nodes().filter(n=>n.props.testID?.startsWith('survey-task-')).map(n=>({id:n.props.testID.slice(-36)})),
   nextCursor:find('b6-survey-load-more')?'available':null,
   error:s.nodes().find(n=>n.props.accessibilityRole==='alert')?.props.children?.join('')??null,
   loading:find('b6-survey-load-more')?.props.disabled,
   loadMore:()=>find('b6-survey-load-more')?.props.onPress(),
   refresh:()=>s.tap('b6-missions-refresh'),
 });
 const change=()=>s.h.login('DRONE_OPERATOR',id(7));
 return {s,state,switch:change,bounce:()=>{change();s.h.login('DRONE_OPERATOR',id(1));}};
}
test('W1-02 cursor pages 1/2/3 dedupe and stop without loading everything',async()=>{
 const calls=[],f=pagesHarness(async cursor=>{calls.push(cursor);return cursor==='p3'?{items:[task(51),task(52)],nextCursor:null}:cursor==='p2'?{items:[task(50),task(51)],nextCursor:'p3'}:{items:Array.from({length:50},(_,i)=>task(i+1)),nextCursor:'p2'};});
 await f.s.flush();assert.equal(f.state().tasks.length,50);assert.equal(calls.length,1);
 await f.state().loadMore();await f.s.flush();assert.equal(f.state().tasks.length,51);
 await f.state().loadMore();await f.s.flush();assert.equal(f.state().tasks.length,52);assert.equal(f.state().nextCursor,null);
 await f.state().loadMore();assert.deepEqual(calls,[null,'p2','p3']);f.s.unmount();
});
test('W1-02 page 2 failure retains page 1 and retries same cursor once even on double tap',async()=>{
 let fail=true;const calls=[],d=deferred(),f=pagesHarness(async cursor=>{calls.push(cursor);if(!cursor)return {items:[task(1)],nextCursor:'p2'};if(fail)throw Error('network');return d.promise;});
 await f.s.flush();await f.state().loadMore();await f.s.flush();assert.equal(f.state().tasks.length,1);assert.ok(f.state().error);
 fail=false;const send=f.state().loadMore();f.state().loadMore();await f.s.flush();assert.equal(f.state().loading,true);
 d.resolve({items:[task(2)],nextCursor:null});await send;await f.s.flush();assert.equal(f.state().tasks.length,2);assert.equal(f.state().error,null);assert.deepEqual(calls,[null,'p2','p2']);f.s.unmount();
});
for(const status of [401,403,404])test('Operator clears displayed tasks on '+status,async()=>{
 const f=pagesHarness(async cursor=>{if(cursor)throw {response:{status}};return {items:[task(1)],nextCursor:'p2'};});
 await f.s.flush();assert.equal(f.state().tasks.length,1);
 await f.state().loadMore();await f.s.flush();assert.equal(f.state().tasks.length,0);assert.equal(f.state().nextCursor,null);assert.match(f.state().error,status===404?/Không tải thêm được/:/Không còn quyền/);f.s.unmount();
});
for(const nextCursor of ['p2','','   ',undefined,42])test('W1-02 repeated or malformed cursor stops safe: '+String(nextCursor),async()=>{
 let calls=0;const f=pagesHarness(async cursor=>{calls++;return cursor?{items:[task(2)],nextCursor}:{items:[task(1)],nextCursor:'p2'};});
 await f.s.flush();await f.state().loadMore();await f.s.flush();assert.ok(f.state().error);
 if(nextCursor==='p2'){assert.equal(f.state().nextCursor,null);await f.state().loadMore();assert.equal(calls,2);}
 else assert.equal(f.state().tasks.length,1);f.s.unmount();
});
test('W1-02 refresh replaces pages and supersedes late page 2',async()=>{
 const d=deferred();let refreshes=0;
 const f=pagesHarness(async cursor=>cursor?d.promise:{items:[task(++refreshes)],nextCursor:'p2'});
 await f.s.flush();const pending=f.state().loadMore();await f.state().refresh();await f.s.flush();
 d.resolve({items:[task(99)],nextCursor:null});await pending;await f.s.flush();assert.equal(f.state().tasks.length,1);assert.equal(f.state().tasks[0].id,id(2));f.s.unmount();
});
test('W1-02 actor change and ABA bounce reject late page, no cross-session tasks',async()=>{
 for(const change of ['switch','bounce']){
 const d=deferred(),f=pagesHarness(()=>d.promise);if(change==='switch')f.switch(null);else f.bounce();
 d.resolve({items:[task(99)],nextCursor:'p2'});await f.s.flush();assert.equal(f.state().tasks.length,0);f.s.unmount();
 }
});
test('R4 Home loads Survey cursor pages and links to Khảo sát',async()=>{
 const calls=[],s=scopedDrone('home');
 s.h.client.get=async(url,{params})=>{
   assert.equal(url,'/me/survey-tasks');calls.push(params.cursor??null);
   return {data:{items:[{...task(params.cursor?2:1),projectName:params.cursor?'Tuyến trang hai':'Tuyến trang một'}],
     nextCursor:params.cursor?null:'p2',asOf:new Date().toISOString()}};
 };
 s.render();await s.flush();assert.deepEqual(calls,[null,'p2']);
 assert.match(text(s),/Tuyến trang một/);assert.match(text(s),/Tuyến trang hai/);
 s.tap('open-survey-tasks');assert.equal(s.nav.at(-1),'/(drone)/requests');s.unmount();
});

test('W1-02 Sync keeps recovery reachable without duplicating the survey list read',async()=>{
 const calls=[],identity={actorId:id(1),role:'DRONE_OPERATOR'};
 const s=scopedDrone('sync',{}, {exportName:'DroneSyncContent',expose:'DroneSyncContent',props:{identity},modules:{
   'expo-sqlite':{},'../../src/offline/database':{openDatabase:()=>({}),initDatabase:async()=>{}},
   '../../src/offline/upload-queue':{sameQueueIdentity:()=>true,createQueueReader:()=>({read:async()=>[],cancel(){}})},
   '../../src/api/droneSurveyDataset':{listSurveyRecovery:async()=>[{taskId:id(2),projectId:id(3),state:'UPLOAD'}]},
 }});
 s.h.client.get=s.h.client.post=url=>calls.push(url);s.render();await s.flush();
 assert.deepEqual(calls,[]);assert.match(text(s),/Có tiến trình tải đã lưu/);
 assert.ok(s.nodes().some(n=>n.props.testID==='survey-sync-open-tasks'));
 assert.ok(!s.nodes().some(n=>n.props.title==='Tải thêm nhiệm vụ'||n.props.testID==='log-tab-tasks'));s.unmount();
});

test('Survey pagination breaks a non-adjacent cursor cycle',async()=>{
 const calls=[],f=pagesHarness(async cursor=>{
   calls.push(cursor);return {items:[task(calls.length)],nextCursor:cursor==='p2'?'p3':'p2'};
 });
 await f.s.flush();f.state().loadMore();await f.s.flush();f.state().loadMore();await f.s.flush();
 assert.equal(f.state().nextCursor,null);assert.ok(f.state().error);
 f.state().loadMore();assert.deepEqual(calls,[null,'p2','p3']);f.s.unmount();
});

test('Survey list discards the invalid cursor on BE validation 400 and retries from page one',async()=>{
 const calls=[],f=pagesHarness(async cursor=>{
   calls.push(cursor);if(cursor)throw {response:{status:400}};
   return {items:[task(1)],nextCursor:'expired'};
 });
 await f.s.flush();f.state().loadMore();await f.s.flush();
 assert.equal(f.state().nextCursor,null);assert.equal(f.state().tasks.length,0);
 f.s.tap('b6-missions-retry');await f.s.flush();assert.deepEqual(calls,[null,'expired',null]);f.s.unmount();
});
