const {test}=require('node:test');
const assert=require('node:assert/strict');
const {drone,id,task}=require('./package45-drone.test.cjs');
const texts=s=>s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join('\n');
const row=n=>n.type?.name==='OperatorTaskRow';

test('Home, detail, decline and work package share the server survey type without trusting route labels',async()=>{
 for(const [surveyType,label] of [['PERIODIC','Khảo sát định kỳ'],['AD_HOC','Khảo sát đột xuất / Sự cố'],['BASELINE','Khảo sát cơ sở'],['UNKNOWN','Chưa xác định loại khảo sát'],[null,'Chưa xác định loại khảo sát'],[undefined,'Chưa xác định loại khảo sát'],['FUTURE','Chưa xác định loại khảo sát']]){
  const source={...task,surveyType,projectName:'Dự án thật',scope:[{targetBand:'SURFACE',segmentIds:[id(6)]}]};
  const original=JSON.stringify(source);
  for(const file of ['home','request-detail','request-decline','work-package']){
   const s=drone(file,{
    getOperatorSurveyTaskDetailReal:async()=>({data:source,etag:'"version"'}),
    getOperatorWorkPackageReal:async()=>({data:{task:source,geometryRefs:[]},etag:'"version"'}),
   },file==='home'?{exportName:'OperatorTaskRow',props:{task:source,onPress(){}},modules:{'../../src/components/drone/OperatorTaskRow':{operatorTaskVisual:()=>({background:'#F8F9FA',ink:'#2D3748',rail:'#2D3748'})}}}
    :{params:{taskId:source.id,surveyType:'PERIODIC',code:'invented-route-title'}});
   s.render();await s.flush();
   assert.ok(texts(s).includes(label),`${file}/${surveyType}: ${texts(s)}`);
   assert.match(texts(s),/Mặt đường/);
   assert.doesNotMatch(texts(s),/invented-route-title/);
   assert.equal(JSON.stringify(source),original);s.unmount();
  }
 }
});

test('Premium Home prioritizes M15 ordering, composite key dedupe, progress summary and B6 route identity',async()=>{
 const routes=[];
 const items=Array.from({length:5},(_,i)=>({missionId:id(i+2),projectId:id(10),routeId:id(20),routeName:`Tuyến #${i+1}`,legs:[{legId:id(30+i),fromM:0,toM:100,stripId:'A'}],state:i===0?'COMPLETED':'OFFERED',dueAt:new Date().toISOString(),version:'v1'}));
 const s=drone('home',{},{
  moduleFactories:{'expo-router':({modules})=>({...modules['expo-router'],useRouter:()=>({push:r=>routes.push(r)})})},
  modules:{'../../src/api/droneB6Api':{droneB6MissionKey:(p,m)=>`${p}:${m}`,listDroneMissionsM15:async(cursor,size)=>{assert.equal(cursor,null);assert.equal(size,50);return {items:[...items,items[0]],nextCursor:null};}}},
 });
 s.render();await s.flush();
 const cards=s.nodes().filter(n=>typeof n.props?.testID==='string'&&n.props.testID.startsWith('b6-home-mission-'));
 assert.equal(cards.length,5);
 assert.ok(s.nodes().some(node => node.props?.accessibilityLabel === '1/5 chuyến đạt độ phủ'));
 cards[0].props.onPress();
 assert.equal(routes[0].pathname,'/(drone)/request-detail');
 assert.equal(routes[0].params.projectId,id(10));
 assert.equal(routes[0].params.mode,'b6');
 s.nodes().find(n=>n.props.testID==='open-b6-missions').props.onPress();
 assert.deepEqual(JSON.parse(JSON.stringify(routes[1])),{pathname:'/(drone)/requests',params:{mode:'b6'}});
 s.unmount();
});

test('Premium Home preserves initial loading, empty and error retry on M15 without fabricated missions',async()=>{
 for(const mode of ['loading','empty','error']){
  let calls=0;
  const s=drone('home',{},{
   modules:{'../../src/api/droneB6Api':{droneB6MissionKey:(p,m)=>`${p}:${m}`,listDroneMissionsM15:()=>{calls++;return mode==='loading'?new Promise(()=>{}):mode==='error'?Promise.reject(Error('offline')):Promise.resolve({items:[],nextCursor:null});}}},
  });
  s.render();await s.flush();
  assert.equal(s.nodes().filter(n=>typeof n.props?.testID==='string'&&n.props.testID.startsWith('b6-home-mission-')).length,0);
  if(mode==='loading') assert.ok(s.nodes().some(n=>n.type==='OperatorTaskSkeleton'));
  else if(mode==='error'){const retry=s.nodes().find(n=>n.props?.testID==='b6-home-retry');assert.ok(retry);retry.props.onPress();await s.flush();assert.equal(calls,2);}
  else {const e=s.nodes().find(n=>n.type==='EmptyState');assert.equal(e.props.title,'Chưa có chuyến bay');e.props.onAction();await s.flush();assert.equal(calls,2);}
  s.unmount();
 }
});

test('Home-only card reads existing status/target helpers and invokes callback once without changing task',()=>{
 for(const status of ['SUBMITTED','IN_PROGRESS','SUPPLEMENT_REQUIRED','FUTURE']){
  let taps=0;let s;
  s=drone('home',{}, {exportName:'OperatorTaskRow',props:{task:{...task,status,scope:[{targetBand:'SURFACE',segmentIds:[id(6),id(7)]}]},onPress:()=>taps++},modules:{'../../src/components/drone/OperatorTaskRow':{operatorTaskVisual:()=>({background:'#F8F9FA',ink:'#2D3748',rail:'#2D3748'})}}});
  s.render();assert.match(texts(s),/Mặt đường/);assert.match(texts(s),/2 phân đoạn/);
  assert.doesNotMatch(texts(s),/NHIỆM VỤ HIỆN TẠI/);
  if(status==='SUBMITTED'){assert.match(texts(s),/Đã nộp/);assert.doesNotMatch(texts(s),/Hoàn tất/);}
  if(status==='FUTURE')assert.match(texts(s),/Đang cập nhật/);
  const p=s.nodes().find(n=>n.type==='AnimatedPressable');assert.equal(p.props.accessibilityRole,'button');p.props.onPress();assert.equal(taps,1);s.unmount();
 }
});
