const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const {drone,id,task}=require('./package45-drone.test.cjs');
const text=s=>s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join('\n');
const fixture=(status,n=2)=>({...task,id:id(n),status,scope:[{targetBand:'SURFACE',segmentIds:[id(6),id(7)]}]});
const rows=s=>s.nodes().filter(n=>n.props.testID?.startsWith('survey-task-'));
const tab=(s,label)=>s.nodes().find(n=>n.props.accessibilityRole==='tab'&&JSON.stringify(n.props.children).includes(label)).props.onPress();
test('UI05 Home counts submitted tasks due today without email or legacy KPIs',async()=>{
 const s=drone('home'),now=new Date().toISOString();
 s.h.client.get=async()=>({data:{asOf:now,items:['COMPLETED','NEW_ASSIGNED','IN_PROGRESS'].map((status,i)=>({...fixture(status,i+2),dueAt:now})),nextCursor:null}});
 s.render();await s.flush();assert.match(text(s),/Tiến độ hôm nay/);
 assert.ok(s.nodes().some(n=>n.props.accessibilityLabel==='1/3 chuyến đến hạn đã nộp dữ liệu'));
 assert.doesNotMatch(text(s),/@|nhiệm vụ trong danh sách đã tải|đạt độ phủ/);
 assert.equal(s.nodes().filter(n=>n.props.testID?.startsWith('survey-home-mission-')).length,3);s.unmount();
});
test('UI05 Requests retains loaded rows during refresh and reports exact filtered count',async()=>{
 const d=deferred(),s=drone('requests');let calls=0;
 s.h.client.get=async()=>++calls===1?{data:{items:[fixture('SUBMITTED'),fixture('ACCEPTED',3)],nextCursor:'more'}}:d.promise;
 s.render();await s.flush();assert.match(text(s),/Đang mở · 1/);assert.doesNotMatch(text(s),/Trong 2/);
 tab(s,'Đã nộp');await s.flush();assert.match(text(s),/Đã nộp · 1/);assert.equal(rows(s).length,1);
 rows(s)[0].props.onPress();assert.deepEqual(structuredClone(s.nav[0].params),{projectId:task.projectId,surveyTaskId:id(2)});
 s.tap('b6-missions-refresh');await s.flush();assert.equal(rows(s).length,1);
 assert.ok(s.nodes().some(n=>n.type==='ActivityIndicator'&&n.props.accessibilityLabel==='Đang tải chuyến bay'));
 assert.equal(s.nodes().find(n=>n.props.testID==='b6-missions-refresh').props.disabled,true);
 d.reject({code:'ERR_NETWORK'});await s.flush();assert.equal(rows(s).length,1);assert.ok(s.nodes().some(n=>n.props.accessibilityRole==='alert'));s.unmount();
});
test('UI05 first loading, empty and failed reads remain distinct',async()=>{
 for(const mode of ['loading','empty','error']){
  const s=drone('requests');s.h.client.get=async()=>mode==='loading'?new Promise(()=>{}):mode==='error'?Promise.reject(Error('offline')):{data:{items:[],nextCursor:null}};
  s.render();await s.flush();
  assert.equal(s.nodes().some(n=>n.type==='OperatorTaskSkeleton'),mode==='loading');
  assert.equal(s.nodes().some(n=>n.type==='EmptyState'&&n.props.title==='Chưa có chuyến bay'),mode==='empty');
  assert.equal(s.nodes().some(n=>n.props.accessibilityRole==='alert'),mode==='error');s.unmount();
 }
});
test('UI05 Survey card prioritizes project and status with exact navigation',async()=>{
 const s=drone('requests'),item={...fixture('SUBMITTED'),projectName:'Đường ven sông'};
 s.h.client.get=async()=>({data:{items:[item],nextCursor:null}});
 s.render();await s.flush();tab(s,'Đã nộp');await s.flush();
 assert.equal(rows(s).length,1);const card=rows(s)[0];
 assert.equal(card.props.accessibilityLabel,'Chuyến bay Đường ven sông, Đã nộp');
 assert.equal(card.props.accessibilityRole,'button');assert.equal(card.props.style.borderRadius,20);
 assert.match(text(s),/Đường ven sông/);assert.match(text(s),/Đã nộp/);
 assert.doesNotMatch(text(s),new RegExp(item.projectId+'|'+item.id+'|Nhiệm vụ hiện tại|Chi tiết'));
 card.props.onPress();assert.equal(s.nav.length,1);
 assert.deepEqual(structuredClone(s.nav[0]),{pathname:'/(drone)/request-detail',params:{projectId:item.projectId,surveyTaskId:item.id}});
 s.unmount();
});
test('UI05 Survey card handles unknown enums without invented scope, deadline or priority',async()=>{
 const s=drone('requests');
 s.h.client.get=async()=>({data:{items:[{...task,status:'FUTURE',scope:[{targetBand:'FUTURE',segmentIds:[]}]}],nextCursor:null}});
 s.render();await s.flush();tab(s,'Khác');await s.flush();
 assert.equal(rows(s).length,1);assert.match(text(s),/Chưa xác định/);assert.match(text(s),/Chưa có hạn/);
 assert.doesNotMatch(text(s),/ĐH\.05|Ưu tiên|Hạn [0-9]|Hiện tại|FUTURE|Mặt đường/);s.unmount();
});
test('UI05 header hides unsupported notifications in both Operator variants',()=>{
 for(const variant of [undefined,'operatorCompact']){
  const s=screen('src/components/AppHeader.tsx',{exportName:'AppHeader',props:{subtitle:'Trang chủ',variant},modules:{'expo-router':{useRouter:()=>({push(){}})}}});
  s.h.login('DRONE_OPERATOR',id(1));s.h.changeAuth({...s.h.getAuth(),role:'DRONE_OPERATOR'});s.render();
  assert.equal(s.nodes().some(n=>n.props.accessibilityLabel==='Thông báo'),false);
  if(variant){const p=s.nodes().find(n=>n.props.accessibilityLabel==='Trang cá nhân');assert.ok(p.props.style({pressed:false}).some(v=>v?.width>=48));}
  s.unmount();
 }
});
