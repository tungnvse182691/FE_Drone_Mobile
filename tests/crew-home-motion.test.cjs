const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');

function motion(props={},exportName='CrewPressable') {
 const calls=[],listeners=new Map();let resolve,focusEffect;
 const preference=new Promise(r=>resolve=r);
 const s=screen('src/components/crew/CrewMotion.tsx',{
  exportName,props,
  moduleFactories:{'react-native-reanimated':({react})=>({
   __esModule:true,default:{createAnimatedComponent:()=> 'MotionPressable',View:'AnimatedView'},
   useSharedValue:v=>react.useRef({value:v}).current,
   useAnimatedStyle:fn=>fn(),withTiming:(v,config)=>{calls.push({v,config});return v;},
   cancelAnimation:()=>calls.push({cancel:true}),ReduceMotion:{System:'system'},
  })},
  modules:{'expo-router':{useFocusEffect:fn=>{focusEffect=fn;}},'react-native':{Pressable:'Pressable',AccessibilityInfo:{
   isReduceMotionEnabled:()=>preference,
   addEventListener:(event,fn)=>{listeners.set(event,fn);return {remove:()=>listeners.delete(event)};},
  }}}
 });
 return {s,calls,listeners,resolve,focus:()=>focusEffect()};
}
test('Quick taps show foreground ripple over opaque content and keep the immediate action',()=>{
 let actions=0;const onPress=()=>actions++;
 const m=motion({onPress});m.s.render();
 const b=m.s.nodes().find(n=>n.type==='MotionPressable');
 assert.equal(b.props.android_ripple?.foreground,true);
 assert.equal(b.props.onPress,onPress);b.props.onPress();assert.equal(actions,1);
 m.s.unmount();
});
test('A cached screen replays on focus without waiting for a new API revision',async()=>{
 const m=motion({ready:true,replayOnFocus:true,revision:7,children:'cached-content'},'CrewContentTransition');
 m.s.render();m.resolve(false);await m.s.flush();
 const count=m.calls.filter(x=>x.config).length;
 m.focus();await m.s.flush();
 assert.equal(m.calls.filter(x=>x.config).length,count+1);
 m.s.render();assert.equal(m.calls.filter(x=>x.config).length,count+1,'ordinary renders do not replay');
 m.listeners.get('reduceMotionChanged')(true);await m.s.flush();
 m.focus();await m.s.flush();assert.equal(m.calls.filter(x=>x.config).length,count+1);
 assert.ok(JSON.stringify(m.s.nodes()).includes('cached-content'));m.s.unmount();
});
test('Crew press feedback respects live Reduce Motion and a late preference read',async()=>{
 const m=motion();m.s.render();
 let button=m.s.nodes().find(n=>n.type==='MotionPressable');
 button.props.onPressIn({});assert.equal(m.calls.filter(x=>x.config).length,0,'unknown preference defaults to static');
 m.resolve(false);await m.s.flush();button=m.s.nodes().find(n=>n.type==='MotionPressable');
 button.props.onPressIn({});button.props.onPressOut({});
 assert.deepEqual(m.calls.filter(x=>x.config).map(x=>x.v),[0.96,1]);
 assert.ok(m.calls.filter(x=>x.config).every(x=>x.config.reduceMotion==='system'));
 m.listeners.get('reduceMotionChanged')(true);await m.s.flush();
 const count=m.calls.filter(x=>x.config).length;
 m.s.nodes().find(n=>n.type==='MotionPressable').props.onPressIn({});
 assert.equal(m.calls.filter(x=>x.config).length,count);
 m.s.unmount();assert.equal(m.listeners.size,0);
});
test('Crew disabled controls do not animate; press callbacks and labels remain intact',async()=>{
 let pressed=0;
 const m=motion({disabled:true,accessibilityLabel:'Nhận việc',onPress:()=>pressed++});
 m.s.render();m.resolve(false);await m.s.flush();
 const b=m.s.nodes().find(n=>n.type==='MotionPressable');
 assert.equal(b.props.disabled,true);assert.equal(b.props.accessibilityLabel,'Nhận việc');
 b.props.onPressIn({});assert.equal(m.calls.filter(x=>x.config).length,0);assert.equal(pressed,0);
 m.s.unmount();
});
test('Animated native control receives concrete styles including pressed feedback',async()=>{
 const m=motion({style:({pressed})=>({backgroundColor:pressed?'pressed':'rest',minHeight:52})});
 m.s.render();let b=m.s.nodes().find(n=>n.type==='MotionPressable');
 assert.ok(Array.isArray(b.props.style));assert.equal(b.props.style[0].backgroundColor,'rest');
 b.props.onPressIn({});await m.s.flush();b=m.s.nodes().find(n=>n.type==='MotionPressable');
 assert.equal(b.props.style[0].backgroundColor,'pressed');
 b.props.onPressOut({});await m.s.flush();b=m.s.nodes().find(n=>n.type==='MotionPressable');
 assert.equal(b.props.style[0].backgroundColor,'rest');m.s.unmount();
});
test('Content motion follows real read revisions, remains static for Reduce Motion and preserves children',async()=>{
 const props={ready:true,revision:1,children:'real-content'};
 const m=motion(props,'CrewContentTransition');m.s.render();
 assert.equal(m.calls.filter(x=>x.config).length,0);
 m.resolve(false);await m.s.flush();
 assert.equal(m.calls.filter(x=>x.config).at(-1).config.duration,280);
 const count=m.calls.filter(x=>x.config).length;
 props.revision=2;m.s.render();assert.equal(m.calls.filter(x=>x.config).length,count+1);
 m.listeners.get('reduceMotionChanged')(true);await m.s.flush();
 props.revision=3;m.s.render();assert.equal(m.calls.filter(x=>x.config).length,count+1);
 assert.ok(JSON.stringify(m.s.nodes()).includes('real-content'));m.s.unmount();
});
test('M01 kind icons distinguish all four work types and colors meet readable contrast',()=>{
 const fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm'),e={};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/crew/crewHomeTones.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:e});
 const lum=h=>{const c=h.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
 const kinds=['SURVEY','MEASURE','FIELD','NORMAL'];
 const tones=kinds.map(rawMode=>e.crewTaskKindPresentation({rawMode,title:'Old title'}));
 assert.equal(new Set(tones.map(t=>t.icon)).size,4);
 for(const t of tones){const [a,b]=[lum(t.background),lum(t.foreground)].sort((a,b)=>b-a);assert.ok((a+.05)/(b+.05)>=4.5);assert.deepEqual(Object.keys(t).sort(),['background','foreground','icon','label','title']);}
 assert.equal(e.crewTaskKindPresentation({rawMode:'CONDITIONAL_FT',title:''}).label,'Chưa xác định loại công việc');
});

function home(inbox, dimensions={width:411,height:891,scale:1,fontScale:1}) {
 const nav=[];
 const s=screen('app/(crew)/home.tsx',{timers:{setInterval:()=>1,clearInterval:()=>{}},moduleFactories:{'react-native':({modules})=>({...modules['react-native'],useWindowDimensions:()=>dimensions})},modules:{
  './tasks':{useCrewInbox:()=>inbox,CrewInboxState:'CrewInboxState',CrewReceivingChoices:'CrewReceivingChoices',crewStatusLabel:s=>'Trạng thái: '+s,crewDateTime:s=>s,crewTaskCodePreview:s=>s.length>16?s.slice(0,14)+'…':s},
  '../../src/components/crew/CrewR4TaskWorkflowPanel':{CrewR4TaskWorkflowPanel:'R4Sheet'},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},
  '../../src/components/CrewTaskStatus':{CrewTaskStatus:'CrewTaskStatus'},
  '../../src/components/crew/CrewMotion':{CrewPressable:'CrewPressable',CrewContentTransition:'CrewContentTransition'},
  '../../src/components/crew/CrewHomeTaskPressable':{CrewHomeTaskPressable:'Pressable'},
  'expo-router':{useRouter:()=>({push:r=>nav.push(r)})},
 }});return {s,nav};
}

test('Home displays the four M01 kind labels with matching icons',()=>{
 const kinds=[['SURVEY','Khảo sát tuyến','map'],['MEASURE','Đo kiểm hiện trường','straighten'],
  ['FIELD','Xác minh hiện trường','fact-check'],['NORMAL','Sửa chữa theo kế hoạch','event-note']];
 const tasks=kinds.map(([rawMode],i)=>({id:`task-${i}`,status:'ACCEPTED',rawMode,title:'Old title',projectId:'project',version:'v1'}));
 const {s}=home({enabled:true,tasks,query:{}});
 try {
  s.render();
  const text=s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat().join(''));
  for(const [,label,icon] of kinds){
   assert.ok(text.includes(label));
   assert.ok(s.nodes().some(n=>n.type==='MaterialIcons'&&n.props.name===icon&&n.props.accessibilityLabel===label));
  }
  assert.doesNotMatch(text.join(' '),/Old title|Chỉ đo kiểm/);
 } finally {s.unmount();}
});

test('R4 Home metrics filter by due date, exclude history, and distinguish loading from zero',()=>{
 const inbox={enabled:true,tasks:[],query:{}};
 const {s}=home(inbox);
 const count=label=>s.nodes().find(n=>n.props.accessibilityLabel===label).props.children.flat(Infinity).find(n=>n.type==='Text').props.children.join('');
 const now=new Date().toISOString();
 inbox.tasks=['ACCEPTED','COMPLETED','ACCEPTED','DECLINED','ACCEPTED'].map((status,i)=>({
   id:String(i),status,task_mode:'MEASURE_ONLY',due_label:[now,now,'2020-01-01',now,''][i],
 }));
 s.render();
 assert.equal(count('Hôm nay'),'2');assert.equal(count('Chưa có hạn'),'1');
 assert.ok(Number(count('Quá hạn'))>=1);
 assert.ok(JSON.stringify(s.nodes()).includes('1/2 đã nộp'));
 inbox.tasks=[{...inbox.tasks[0],status:'SUBMITTED'},{...inbox.tasks[1],status:'OFFERED'}];s.render();
 assert.ok(JSON.stringify(s.nodes()).includes('1/2 đã nộp'));
 assert.ok(!JSON.stringify(s.nodes()).includes('1/2 hoàn thành'));
 inbox.query.isPending=true;s.render();
 for(const label of ['Hôm nay','Quá hạn','Chưa có hạn']) assert.equal(count(label),'—');
 assert.equal(s.h.calls.length,0);s.unmount();
});

test('R4 quick actions stack at narrow effective widths and remain usable in the same inbox',()=>{
 const dimensions={width:430,height:891,scale:1,fontScale:1};
 const {s,nav}=home({enabled:true,tasks:[],query:{}},dimensions);
 const flatten=value=>Object.assign({},...value.flat(Infinity).filter(Boolean));
 for(const [width,fontScale,stacked] of [[430,1,false],[320,1,false],[360,1.15,false],[320,1.3,true],[390,1.6,true]]){
  Object.assign(dimensions,{width,fontScale});s.render();
  assert.equal(flatten(s.nodes().find(n=>n.props.testID==='crew-home-actions').props.style).flexDirection,stacked?'column':'row');
  for(const label of ['Chọn nhiệm vụ để chụp ảnh','Nhận việc']){
   const action=s.nodes().find(n=>n.props.accessibilityLabel===label);
   assert.ok(flatten(action.props.style({pressed:false})).minHeight>=48);
   action.props.onPress();s.render();
   assert.ok(s.nodes().find(n=>n.props.accessibilityLabel===label).props.accessibilityState.selected);
   if (label==='Nhận việc') s.nodes().find(n=>n.type==='CrewReceivingChoices').props.onClose();
   else s.nodes().find(n=>n.props.accessibilityLabel===label).props.onPress();
   s.render();
  }
 }
 assert.deepEqual(nav,[]);assert.equal(s.h.calls.length,0);s.unmount();
});
test('Home reserves reading space for its list heading at large text and keeps see-all reachable',()=>{
 const dimensions={width:360,height:800,scale:2,fontScale:1.15};
 const {s,nav}=home({enabled:true,tasks:[],query:{}},dimensions);
 const flatten=value=>Object.assign({},...[value].flat(Infinity).filter(Boolean));
 for(const [width,fontScale,stacked] of [[360,1.15,false],[320,1.3,true],[430,1,false]]){
  Object.assign(dimensions,{width,fontScale});s.render();
  const title=s.nodes().find(n=>n.type==='Text'&&String(n.props.children)==='Nhiệm vụ được giao');
  assert.equal(flatten(title.props.style).flex,stacked ? 0 : 1);assert.equal(title.props.numberOfLines,undefined);
  const action=s.nodes().find(n=>n.props.accessibilityLabel==='Xem tất cả nhiệm vụ');
  assert.equal(flatten(action.props.style({pressed:false})).alignSelf==='flex-end',stacked);
  action.props.onPress();
 }
 assert.deepEqual(nav,['/(crew)/tasks','/(crew)/tasks','/(crew)/tasks']);assert.equal(s.h.calls.length,0);s.unmount();
});

test('Crew home motion does not change task identity, disabled navigation or API calls',()=>{
 const task={id:'00000000-0000-4000-8000-000000000001',projectId:'00000000-0000-4000-8000-000000000002',
  assignmentId:'00000000-0000-4000-8000-000000000003',assignmentStatus:'ACTIVE',
  version:'actual-version',title:'Nhiệm vụ thật',status:'InProgress',rawMode:'MEASURE',task_mode:'MEASURE_ONLY'};
 const {s,nav}=home({enabled:true,tasks:[task,{...task,id:'incomplete',version:null}],query:{}});s.render();
 const rows=s.nodes().filter(n=>n.props.testID?.startsWith('crew-home-task-'));
 rows.find(n=>!n.props.disabled).props.onPress();
 s.render();
 const sheet=s.nodes().find(n=>n.type==='R4Sheet');
 assert.equal(sheet.props.taskId,task.id);assert.equal(sheet.props.projectId,task.projectId);assert.equal(nav.length,0);
 assert.equal(rows.find(n=>n.props.disabled).props.disabled,true);
 assert.ok(s.nodes().some(n=>n.type==='CrewTaskStatus'&&n.props.status==='InProgress'&&n.props.label==='Trạng thái: InProgress'));
 assert.equal(s.h.calls.length,0);assert.equal(task.version,'actual-version');s.unmount();
});
test('Home uses loading placeholders only while initial real query is pending',()=>{
 const inbox={enabled:true,tasks:[],query:{isPending:true}};
 const {s}=home(inbox);s.render();assert.ok(s.nodes().some(n=>n.props.testID==='crew-home-loading'));
 inbox.query.isPending=false;inbox.error='Không tải được';s.render();
 assert.ok(!s.nodes().some(n=>n.props.testID==='crew-home-loading'));
 assert.ok(s.nodes().some(n=>n.type==='CrewInboxState'&&n.props.inbox.error));
 assert.equal(s.h.calls.length,0);s.unmount();
});

test('Home uses one list heading and leaves the loaded-scope note only in the overview',()=>{
 const {s}=home({enabled:true,tasks:[],query:{hasNextPage:true}});s.render();
 const text=JSON.stringify(s.nodes());
 assert.equal(s.nodes().filter(n=>n.type==='Text'&&String(n.props.children)==='Thống kê trong các nhiệm vụ đã tải').length,1);
 assert.ok(text.includes('Nhiệm vụ được giao'));
 assert.ok(!text.includes('Nhiệm vụ đang theo dõi'));
 assert.equal(s.nodes().find(n=>n.type==='CrewInboxState').props.presentation,'home');s.unmount();
});

test('Home exposes loading and pagination controls before any task cards, including a long inbox',()=>{
 for(const [width,fontScale] of [[411,1],[360,1.15],[320,1.3]]){
  const inbox={enabled:true,tasks:Array.from({length:45},(_,i)=>({id:`task-${i}`,status:'InProgress',task_mode:'MEASURE_ONLY',projectId:'project',version:'version'})),query:{hasNextPage:true}};
  const {s}=home(inbox,{width,height:891,scale:1,fontScale});s.render();
  const nodes=s.nodes(),controls=nodes.filter(n=>n.type==='CrewInboxState');
  assert.equal(controls.length,1);assert.equal(controls[0].props.inbox,inbox);
  const firstTask=nodes.findIndex(n=>n.props.testID?.startsWith('crew-home-task-'));
  assert.ok(firstTask>=0);assert.ok(nodes.indexOf(controls[0])<firstTask,'load more must not require scrolling past 45 task cards');
  s.unmount();
 }
});

test('R4 Home opens pending M01 assignments without changing the selected calendar day',()=>{
 const day=(offset)=>new Date(Date.now()+offset*86400000).toISOString();
 const tasks=['OFFERED','ACCEPTED','COMPLETED','DECLINED','AWAITING_REPLACEMENT'].map((status,i)=>({
   id:'task-'+i,projectId:'project',version:'v',status,task_mode:'MEASURE_ONLY',
   due_label:day(i===1?-1:1),title:'Row '+i,acceptanceOutcome:i===0||i===4?'PENDING':'ACCEPTED',
 }));
 const {s,nav}=home({enabled:true,tasks,query:{}});
 const press=label=>{s.nodes().find(n=>n.props.accessibilityLabel===label).props.onPress();s.render();};
 const rows=()=>s.nodes().filter(n=>n.props.testID?.startsWith('crew-home-task-')).map(n=>n.props.testID);
 s.render();
 assert.ok(JSON.stringify(s.nodes()).includes('0/0 đã nộp'));
 press('Chọn nhiệm vụ để chụp ảnh');assert.deepEqual(rows(),['crew-home-task-task-1']);
 press('Về hôm nay');assert.deepEqual(rows(),[]);
 press('Nhận việc');
 const sheet=s.nodes().find(n=>n.type==='CrewReceivingChoices');
 assert.ok(sheet,'the receive action opens a sheet above the existing calendar selection');
 assert.deepEqual(Array.from(sheet.props.tasks,t=>t.id),['task-0']);
 sheet.props.onSelect(sheet.props.tasks[0]);s.render();
 const detail=s.nodes().find(n=>n.type==='R4Sheet');
 assert.equal(detail.props.taskId,'task-0');
 detail.props.onClose();s.render();
 assert.deepEqual(rows(),[]);
 assert.ok(s.nodes().some(n=>n.props.accessibilityLabel?.startsWith('Hôm nay, ')&&n.props.accessibilityState.selected));
 assert.deepEqual(nav,[]);s.unmount();
});


test('R4 Home places the true daily progress in an illustrated overview and keeps the week on one row at 390 px',()=>{
 const today=new Date().toISOString();
 const {s}=home({enabled:true,query:{},tasks:[
  {id:'a',status:'COMPLETED',task_mode:'MEASURE_ONLY',due_label:today},
  {id:'b',status:'ACCEPTED',task_mode:'MEASURE_ONLY',due_label:today},
 ]},{width:390,height:844,scale:1,fontScale:1});
 s.render();
 const overview=s.nodes().find(n=>n.props.testID==='crew-home-agenda');
 assert.ok(overview,'the daily total needs a specific visible overview');
 const art=s.nodes().find(n=>n.type==='View'&&n.props.testID==='crew-home-agenda-art');
 assert.ok(art,'the decorative road scene must render with the overview');
 assert.equal(art.props.importantForAccessibility,'no-hide-descendants');
 const bar=s.nodes().find(n=>n.props.accessibilityRole==='progressbar');
 assert.equal(bar.props.accessibilityValue.now,50);
 const weekdays=s.nodes().filter(n=>n.props.accessibilityLabel?.match(/(?:T[2-7]|CN) \d\d\/\d\d$/));
 assert.equal(weekdays.length,7);
 assert.notEqual(s.nodes().find(n=>n.props.accessibilityLabel==='Lịch theo hạn nhiệm vụ').props.style.flexWrap,'wrap');
 for(const day of weekdays){
  const style=Object.assign({},...day.props.style.flat(Infinity).filter(Boolean));
  assert.equal(style.flexBasis,0);
  assert.equal(style.flexGrow,1);
  assert.ok(style.minHeight>=48);
 }
 s.unmount();
});
