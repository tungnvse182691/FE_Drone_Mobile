const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const {drone,id,task}=require('./package45-drone.test.cjs');
const text=s=>s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join('')).join('\n');
const fixture=(status,n=2)=>({...task,id:id(n),status,scope:[{targetBand:'SURFACE',segmentIds:[id(6),id(7)]}]});
const rows=s=>s.nodes().filter(n=>(n.type==='OperatorTaskRow'||n.type?.name==='OperatorTaskRow'));
const tap=async(s,label)=>{s.nodes().find(n=>n.props.accessibilityLabel===label).props.onPress();await s.flush();};

test('UI05 Home compact summary counts loaded statuses, removes email and duplicate shortcuts',async()=>{
 const s=drone('home',{listOperatorSurveyTasksReal:async()=>({items:[fixture('Submitted'),fixture('Accepted',3),fixture('InProgress',4)],nextCursor:'more'})});
 s.render();await s.flush();
 assert.match(text(s),/Đã tải/);assert.match(text(s),/Đã nộp/);
 for(const [name,count] of [['loaded',3],['ongoing',2],['submitted',1]]) {
  const n=s.nodes().find(n=>n.props.testID===`operator-kpi-${name}`);assert.ok(n);assert.equal(n.props.children[0],count);assert.equal(Object.assign({},...[n.props.style].flat(Infinity).filter(Boolean)).fontSize,s.h.load('src/design-tokens.ts').typography.titleMd.fontSize);
 }
 assert.doesNotMatch(text(s),/@|nhiệm vụ trong danh sách đã tải/);
 assert.ok(!s.nodes().some(n=>n.type==='AnimatedPressable'&&/Đồng bộ|Nhiệm vụ"/.test(JSON.stringify(n.props.children))));
 assert.equal(rows(s).length,3);assert.match(text(s),/trang đầu/);s.unmount();
});
test('UI05 Requests keeps loaded rows while refreshing and reports an honest filtered count',async()=>{
 const d=deferred();let calls=0;const routes=[];
 const s=drone('requests',{listOperatorSurveyTasksReal:(_c,_l,q={})=>++calls<=2?Promise.resolve({items:q.statusGroup?[fixture('SUBMITTED')]:[fixture('Submitted'),fixture('Accepted',3)],nextCursor:'more'}):d.promise},
 {moduleFactories:{'expo-router':({modules})=>({...modules['expo-router'],useRouter:()=>({push:r=>routes.push(r)})})}});
 s.render();await s.flush();assert.match(text(s),/2 nhiệm vụ đã tải/);assert.doesNotMatch(text(s),/Trong 2/);
 await tap(s,'Lọc trạng thái: Tất cả trạng thái');await tap(s,'Đã nộp');
 assert.match(text(s),/1 nhiệm vụ đã tải trong bộ lọc này/);assert.equal(rows(s).length,1);
 rows(s)[0].props.onPress();assert.equal(routes[0].params.taskId,id(2));
 await tap(s,'Làm mới nhiệm vụ');assert.equal(rows(s).length,1);
 assert.ok(s.nodes().some(n=>n.type==='ActivityIndicator'&&n.props.accessibilityLabel==='Đang tải nhiệm vụ'));
 assert.equal(s.nodes().find(n=>n.props.accessibilityLabel==='Làm mới nhiệm vụ').props.disabled,true);
 d.reject(Error('offline'));await s.flush();assert.equal(rows(s).length,1);assert.ok(s.nodes().some(n=>n.props.accessibilityRole==='alert'));s.unmount();
});
test('UI05 first loading, empty and failed reads remain distinct',async()=>{
 for(const mode of ['loading','empty','error']){
  const s=drone('requests',{listOperatorSurveyTasksReal:()=>mode==='loading'?new Promise(()=>{}):mode==='error'?Promise.reject(Error('offline')):Promise.resolve({items:[],nextCursor:null})});
  s.render();await s.flush();
  if(mode==='loading')assert.ok(s.nodes().some(n=>n.type==='OperatorTaskSkeleton'));
  else assert.equal(s.nodes().find(n=>n.type==='EmptyState').props.title,mode==='error'?'Không tải được nhiệm vụ':'Không có nhiệm vụ');
  s.unmount();
 }
});
test('UI05 shared row prioritizes real scope and status, retains exact navigation callback',()=>{
 let pressed=0;const t=fixture('Submitted');
 const s=screen('src/components/drone/OperatorTaskRow.tsx',{exportName:'OperatorTaskRow',props:{task:t,onPress:()=>pressed++},modules:{'../Card':{Card:'Card'},'../AnimatedPressable':{AnimatedPressable:'AnimatedPressable'}}});
 s.render();assert.match(text(s),/Mặt đường/);assert.match(text(s),/Đã nộp/);assert.match(text(s),/2 phân đoạn/);
 const statusIcon=s.nodes().find(n=>n.type==='MaterialIcons'&&n.props.name==='task-alt');
 assert.ok(statusIcon,'Submitted row uses task-alt icon matching filter');
 const theme=s.h.load('src/design-tokens.ts').getRoadGuardTheme();
 const tone=theme.tones.info;
 assert.equal(statusIcon.props.color,tone.foreground,'Submitted data has the V4 informational tone');
 assert.ok(s.nodes().some(n=>n.type==='View'&&Object.assign({},...[n.props.style].flat(Infinity).filter(Boolean)).backgroundColor===tone.background));
 assert.doesNotMatch(text(s),new RegExp(t.projectId+'|'+t.id+'|Nhiệm vụ hiện tại|Chi tiết'));
 const p=s.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityRole==='button');p.props.onPress();assert.equal(pressed,1);
 const row=Object.assign({},...p.props.style({pressed:false}).flat(Infinity).filter(Boolean));
 assert.ok(row.minHeight>=68);assert.equal(row.borderLeftWidth,undefined);s.unmount();
});
test('UI05 shared row handles unknown enums without invented scope, deadline or priority',()=>{
 const s=screen('src/components/drone/OperatorTaskRow.tsx',{exportName:'OperatorTaskRow',props:{task:{...task,status:'FUTURE',scope:[{targetBand:'FUTURE',segmentIds:[]}]},onPress(){}},modules:{'../Card':{Card:'Card'},'../AnimatedPressable':{AnimatedPressable:'AnimatedPressable'}}});
 s.render();assert.match(text(s),/Chưa xác định/);assert.match(text(s),/Đang cập nhật/);assert.doesNotMatch(text(s),/ĐH\.05|Ưu tiên|Hạn|Hiện tại/);s.unmount();
});
test('UI05 V4 masthead exposes only supplied notification actions and keeps the profile control',()=>{
 for(const variant of [undefined,'operatorCompact']){
  for(const hasNotifications of [false,true]) {
   let tapped=0;
   const s=screen('src/components/AppHeader.tsx',{exportName:'AppHeader',props:{subtitle:'Trang chủ',variant,
    onNotifications:hasNotifications?()=>tapped++:undefined},modules:{'expo-router':{useRouter:()=>({push(){}})}}});
   s.h.login('DRONE_OPERATOR',id(1));s.h.changeAuth({...s.h.getAuth(),role:'DRONE_OPERATOR'});s.render();
   const notifications=s.nodes().find(n=>n.props.accessibilityLabel==='Thông báo');
   assert.equal(!!notifications,hasNotifications);
   if(notifications) { notifications.props.onPress();assert.equal(tapped,1); }
   const profile=s.nodes().find(n=>n.props.accessibilityLabel==='Trang cá nhân');
   assert.ok(profile.props.style({pressed:false}).some(v=>v?.width>=48));
   s.unmount();
  }
 }
});
