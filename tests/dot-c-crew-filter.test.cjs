const test=require('node:test'),assert=require('node:assert/strict');
const {screen,harness}=require('./helpers/roadfe-screen.cjs');
const actor='00000000-0000-4000-8000-000000000001',projectId='00000000-0000-4000-8000-000000000002';
const kindLabels={SURVEY:'Khảo sát tuyến',MEASURE:'Đo kiểm hiện trường',FIELD:'Xác minh hiện trường',NORMAL:'Sửa chữa theo kế hoạch'};
const componentMocks=Object.fromEntries(['AppHeader','Card','EmptyState','FAB'].map(name=>['../../src/components/'+name,{[name]:name}]));
function fixture(modes,cache,motion=true,dimensions,listTasks=async()=>({items:[],nextCursor:null})){
 const copied=[], queries=[];
 const timers=new Set();
 let currentActor=actor,session='s1';
 const apiHarness=harness({modules:{axios:require('axios')}});
 const api=apiHarness.load('src/api/crewApi.ts');
 const {classifyCrewR4Error}=apiHarness.load('src/api/crewTaskR4Api.ts');
 const rows=(modes??[['COMPLETED','MEASURE'],['COMPLETED','FIELD'],['COMPLETED','FUTURE'],['SUBMITTED','MEASURE'],['OFFERED','FIELD']])
  .map(([state,kind],i)=>({taskId:'00000000-0000-4000-8000-00000000001'+i,assignmentId:'00000000-0000-4000-8000-00000000002'+i,projectId,crewId:actor,kind,state,version:'v1',endsAt:null}));
 const query={data:{pages:[{items:rows,asOf:'2026-11-23T02:30:00Z'}]},isPending:false,isFetching:false,isError:false,hasNextPage:true,refetch(){},fetchNextPage(){}};
 const listeners=new Map();
 const s=screen('app/(crew)/tasks.tsx',{timers:{setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn)},moduleFactories:{'react-native':({modules})=>({...modules['react-native'],...(dimensions?{useWindowDimensions:()=>dimensions}:{}),Keyboard:{...modules['react-native'].Keyboard,dismiss(){}},Clipboard:{setString(value){copied.push(value);}},AccessibilityInfo:{announceForAccessibility(){},isReduceMotionEnabled:()=>Promise.resolve(motion),addEventListener:(name,fn)=>{listeners.set(name,fn);return {remove:()=>listeners.delete(name)};}}})},modules:{
  '../../src/components/crew/CrewHomeTaskPressable':{CrewHomeTaskPressable:'Pressable'},
  '@tanstack/react-query':{useQueryClient:()=>({resetQueries(){},getQueryData(key){
    if(!cache||key[0]==='crew-task')return undefined;
    assert.deepEqual(Array.from(key),['crew-r4-inbox','["'+actor+'","s1"]','fixture-env']);
    return {pages:[{items:cache(rows),asOf:'2026-11-23T02:30:00Z'}]};
  }}),useInfiniteQuery:options=>{queries.push(options);return query;}},
  'expo-router':{useRouter:()=>({push(){throw Error('unexpected navigation');}}),useFocusEffect(){},usePathname:()=>'/tasks'},
  '../../src/api/authApi':{passwordSessionIdentity:t=>t?JSON.stringify([currentActor,session]):null},
  '../../src/api/client':{apiClient:{defaults:{baseURL:'fixture-env'}}},
  '../../src/api/crewApi':api,
  '../../src/components/crew/CrewR4TaskWorkflowPanel':{CrewR4TaskWorkflowPanel:'CrewR4TaskWorkflowPanel'},
  '../../src/api/crewTaskR4Api':{listMyCrewTasksR4:listTasks,classifyCrewR4Error},
  ...componentMocks
 }});s.h.login('REPAIR_CREW',actor);
 const baseNodes=s.nodes;
 const walk=n=>!n?[]:Array.isArray(n)?n.flatMap(walk):typeof n==='object'?[n,...walk(n.props?.children)]:[];
 s.nodes=()=>{const nodes=baseNodes();return [...nodes,...nodes.filter(n=>n.props?.header).flatMap(n=>walk(n.props.header))];};
 const tap=label=>{
  const isFilter=['Tất cả',...Object.values(kindLabels),'Tất cả tiếp nhận','Chờ tiếp nhận','Đã nhận','Đã từ chối'].includes(label);
  if(isFilter&&!s.nodes().some(n=>n.type==='Modal')){s.nodes().find(n=>n.props.accessibilityLabel==='Bộ lọc').props.onPress();s.render();}
  const node=s.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityLabel===label);assert.ok(node,label);node.props.onPress();s.render();
 };
 const ids=()=>s.nodes().filter(n=>n.type==='View'&&rows.some(r=>r.assignmentId===n.props.key))
  .map(n=>rows.find(r=>r.assignmentId===n.props.key).taskId);
 const switchAccount=id=>{currentActor=id;session='s2';s.h.login('REPAIR_CREW',id);};
 s.render();return {s,query,rows,tap,ids,copied,listeners,queries,timers,switchAccount};
}

test('Sheet slides only after OS permits motion, follows changes and removes subscription',async()=>{
 const f=fixture(undefined,undefined,false);f.tap('Bộ lọc');
 const modal=()=>f.s.nodes().find(n=>n.type==='Modal');
 assert.equal(modal().props.animationType,'none');
 await Promise.resolve();f.s.render();assert.equal(modal().props.animationType,'slide');
 f.listeners.get('reduceMotionChanged')(true);f.s.render();assert.equal(modal().props.animationType,'none');
 f.s.unmount();assert.equal(f.listeners.size,0);
});

test('Loaded tab counts use the session inbox key and exclude duplicate or foreign assignments',()=>{
 const f=fixture(undefined,rows=>[...rows,rows[0],{...rows[0],assignmentId:'00000000-0000-4000-8000-000000000099',crewId:'foreign'}]);
 try {
  const tab=name=>f.s.nodes().find(n=>n.props.accessibilityRole==='tab'&&n.props.accessibilityLabel===name);
  assert.equal(tab('Hoàn thành').props.accessibilityValue.text,'3 nhiệm vụ');
  assert.equal(tab('Đang mở').props.accessibilityValue.text,'2 nhiệm vụ');
  f.tap(kindLabels.MEASURE);
  assert.equal(tab('Hoàn thành').props.accessibilityValue.text,'1 nhiệm vụ');
  assert.equal(tab('Đang mở').props.accessibilityValue.text,'1 nhiệm vụ');
  assert.match(JSON.stringify(f.s.nodes()),/Tải lúc 09:30/);
  assert.equal(f.s.nodes().find(n=>n.props.accessibilityLabel==='Thống kê trong các nhiệm vụ đã tải'),undefined);
 } finally {f.s.unmount();}
});

test('Task tabs retain selection and scoped counts down to 320 dp at large text',()=>{
 const cases=[[411,1,false],[360,1.15,false],[320,1.3,true],[390,1.3,false],[430,1,false]];
 const style=node=>Object.assign({},...[node.props.style].flat(Infinity).filter(Boolean));
 for(const [width,fontScale,stacked] of cases){
  const f=fixture(undefined,rows=>rows,true,{width,fontScale});
  const tabs=()=>f.s.nodes().filter(n=>n.props.accessibilityRole==='tab');
  try {
   const list=f.s.nodes().find(n=>n.props.accessibilityRole==='tablist');
   assert.equal(style(list).flexDirection,stacked?'column':'row');
   const counts=tabs().map(n=>n.props.accessibilityValue.text);
   tabs().forEach(tab=>{
    assert.equal(tab.props.children[0].props.children.join(''),tab.props.accessibilityLabel);
    assert.equal(style(tab).height,undefined);
    assert.ok(style(tab).minHeight>=48);
   });
   f.tap('Hoàn thành');
   assert.equal(tabs().find(n=>n.props.accessibilityState.selected).props.accessibilityLabel,'Hoàn thành');
   assert.deepEqual(tabs().map(n=>n.props.accessibilityValue.text),counts);
  } finally {f.s.unmount();}
 }
});

test('Current M01 work kinds filter independently in open and completed tabs',()=>{
 const kinds=Object.keys(kindLabels);
 const f=fixture([...kinds.map(kind=>['OFFERED',kind]),...kinds.map(kind=>['COMPLETED',kind]),['COMPLETED','FUTURE']]);
 try {
  f.tap('Bộ lọc');
  assert.doesNotMatch(JSON.stringify(f.s.nodes()),/Chỉ đo kiểm|Sửa chữa nhanh có điều kiện/);
  for (const [index, kind] of kinds.entries()) {
   f.tap(kindLabels[kind]);assert.deepEqual(f.ids(),[f.rows[index].taskId]);
   f.tap('Hoàn thành');assert.deepEqual(f.ids(),[f.rows[index+kinds.length].taskId]);
   assert.equal(f.s.nodes().find(n=>n.props.accessibilityLabel===kindLabels[kind]).props.accessibilityState.selected,true);
   f.tap('Đang mở');
  }
  f.tap('Tất cả');assert.equal(f.ids().length,4);f.tap('Hoàn thành');assert.equal(f.ids().length,5);
 } finally {f.s.unmount();}
});
test('C4 completed uses same kind filters, retains selection and unfiltered loaded counts',()=>{
 const f=fixture(undefined,rows=>rows);assert.equal(f.ids().length,2);f.tap(kindLabels.MEASURE);assert.deepEqual(f.ids(),[f.rows[3].taskId]);f.tap('Hoàn thành');
 assert.equal(f.s.nodes().find(n=>n.props.accessibilityLabel===kindLabels.MEASURE).props.accessibilityState.selected,true);
 assert.deepEqual(f.ids(),[f.rows[0].taskId]);
 assert.ok(!f.s.nodes().some(n=>n.type==='Text'&&n.props.children.includes('Đo kiểm và xem xét sửa chữa')));
 f.tap('Tất cả');assert.equal(f.ids().length,3);f.tap('Đang mở');assert.equal(f.ids().length,2);f.tap('Hoàn thành');assert.equal(f.ids().length,3);
 assert.equal(f.s.nodes().find(n=>n.props.accessibilityLabel==='Hoàn thành').props.accessibilityValue.text,'3 nhiệm vụ');
 f.s.unmount();
});
test('C4 filtered empty state, cached transient error and foreign-owner protection remain',()=>{
 const f=fixture();f.tap('Hoàn thành');f.tap(kindLabels.MEASURE);f.query.data.pages[0].items.shift();f.s.render();
 assert.ok(f.s.nodes().some(n=>n.props.title==='Không có công việc trong bộ lọc này'));
 f.query.isError=true;f.query.error={response:{status:503}};f.tap('Tất cả');assert.equal(f.ids().length,2);
 f.query.data.pages[0].items.forEach(row=>{row.crewId='foreign';});f.s.render();assert.equal(f.ids().length,0);assert.match(JSON.stringify(f.s.nodes()),/không khớp/);assert.equal(f.s.h.calls.length,0);f.s.unmount();
});

test('Selected acceptance uses warm primary; unselected chips retain readable neutral text',()=>{
 const f=fixture();f.tap('Đã nhận');
 const flat=s=>Object.assign({},...s.flat(Infinity).filter(Boolean));
 for(const [label,foreground,background] of [['Đã nhận','#ffffff','#b83c08'],['Tất cả tiếp nhận','#171310','#efece6']]){
  const chip=f.s.nodes().find(n=>n.props.accessibilityLabel===label);
  assert.equal(flat(chip.props.style).backgroundColor.toLowerCase(),background);
  assert.equal(flat(chip.props.children[0].props.style).color.toLowerCase(),foreground);
 }
 f.s.unmount();
});

test('Summary replaces disclosure while refresh, warnings and pagination remain reachable',()=>{
 const f=fixture();let refreshes=0,pages=0;
 f.query.refetch=()=>{refreshes++;};f.query.fetchNextPage=()=>{pages++;};f.s.render();
 f.s.nodes().find(n=>n.props.accessibilityLabel==='Tải lại nhiệm vụ').props.onPress();
 f.s.nodes().find(n=>n.type==='Button'&&n.props.title==='Tải thêm').props.onPress();
 assert.equal(refreshes,1);assert.equal(pages,1);
 assert.ok(!f.s.nodes().some(n=>n.props.accessibilityLabel==='Dữ liệu danh sách nhiệm vụ'));
 assert.ok(!f.s.nodes().some(n=>n.props.accessibilityLabel==='Thống kê trong các nhiệm vụ đã tải'));
 f.query.isError=true;f.query.error={response:{status:503}};f.s.render();
 assert.match(JSON.stringify(f.s.nodes()),/Đang xem bản đã tải/);
 assert.equal(f.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Tải thêm'),false);f.s.unmount();
});

test('Kind selection survives loading another M01 page with the same cursor query',()=>{
 const f=fixture([['OFFERED','SURVEY'],['OFFERED','FIELD'],['OFFERED','NORMAL']]);
 const [survey,field,normal]=f.rows;
 const firstPage={items:[survey],nextCursor:'page-2'};
 const secondPage={items:[field,normal],nextCursor:'page-2'};
 f.query.data.pages=[firstPage];
 let fetches=0;
 const m01=()=>f.queries.findLast(query=>query.queryKey[0]==='crew-r4-inbox');
 const key=Array.from(m01().queryKey);
 f.query.fetchNextPage=()=>{
  fetches++;
  assert.equal(m01().getNextPageParam(firstPage,[firstPage],undefined,[undefined]),'page-2');
  f.query.data.pages.push(secondPage);
  assert.equal(m01().getNextPageParam(secondPage,[firstPage,secondPage],'page-2',[undefined,'page-2']),undefined);
 };
 try {
  f.tap(kindLabels.FIELD);f.tap('Hoàn tất');
  assert.deepEqual(f.ids(),[]);
  f.s.press('Tải thêm');f.s.render();
  assert.equal(fetches,1);
  assert.deepEqual(f.ids(),[field.taskId]);
  assert.deepEqual(Array.from(m01().queryKey),key);
  f.tap('Bộ lọc');
  assert.equal(f.s.nodes().find(n=>n.props.accessibilityLabel===kindLabels.FIELD).props.accessibilityState.selected,true);
  f.tap('Xóa lọc');assert.deepEqual(f.ids(),[survey.taskId,field.taskId,normal.taskId]);
 } finally {f.s.unmount();}
});

test('Receiving sheet shares the four kinds and filters offered rows without dispatching acceptance',()=>{
 const f=fixture(Object.keys(kindLabels).map(kind=>['OFFERED',kind]));
 const adapter=f.s.h.load('src/hooks/useCrewR4TaskFlow.ts').crewTaskFromR4Summary;
 const selected=[];
 const props={tasks:f.rows.map(adapter),hasMore:true,loading:false,unavailable:false,onSelect:task=>selected.push(task),onClose(){}};
 const s=screen('app/(crew)/tasks.tsx',{exportName:'CrewReceivingChoices',props,modules:{
  ...componentMocks,'../../src/components/crew/CrewHomeTaskPressable':{CrewHomeTaskPressable:'Pressable'},
 }});
 const choice=label=>s.nodes().find(n=>n.props.accessibilityLabel===label);
 const offered=()=>s.nodes().filter(n=>n.props.accessibilityLabel?.startsWith('Xem phân công '));
 try {
  s.render();assert.equal(offered().length,4);
  for(const label of Object.values(kindLabels)) {
   choice(label).props.onPress();s.render();
   assert.equal(choice(label).props.accessibilityState.selected,true);
   assert.deepEqual(offered().map(n=>n.props.accessibilityLabel),['Xem phân công '+label]);
  }
  assert.deepEqual(selected,[]);
  offered()[0].props.onPress();assert.equal(selected[0].rawMode,'NORMAL');
  choice('Tất cả').props.onPress();s.render();assert.equal(offered().length,4);
 } finally {s.unmount();f.s.unmount();}
});

test('Rejected history keeps tabs and both filter groups; clear and close do not navigate',()=>{
 const f=fixture();f.tap('Đã từ chối');
 assert.match(JSON.stringify(f.s.nodes()),/Lịch sử phân công đã từ chối/);
 for(const label of ['Đang mở','Hoàn thành','Khác',kindLabels.MEASURE,'Tất cả tiếp nhận'])assert.ok(f.s.nodes().some(n=>n.props.accessibilityLabel===label));
 f.tap(kindLabels.MEASURE);assert.equal(f.s.nodes().find(n=>n.props.accessibilityLabel===kindLabels.MEASURE).props.accessibilityState.selected,true);
 f.tap('Xóa lọc');
 for(const label of ['Tất cả','Tất cả tiếp nhận'])assert.equal(f.s.nodes().find(n=>n.props.accessibilityLabel===label).props.accessibilityState.selected,true);
 f.tap('Hoàn tất');assert.equal(f.s.nodes().some(n=>n.type==='Modal'),false);
 assert.equal(f.s.h.calls.length,0);f.s.unmount();
});

test('Initial loading shows row skeletons; refresh keeps loaded rows',()=>{
 const f=fixture();const before=f.ids();f.query.isFetching=true;f.s.render();assert.deepEqual(f.ids(),before);
 f.query.isPending=true;f.query.data.pages=[];f.s.render();
 assert.ok(f.s.nodes().some(n=>n.props.accessibilityLabel==='Đang tải nhiệm vụ'&&n.props.accessibilityState.busy));
 assert.equal(f.s.nodes().filter(n=>n.props.importantForAccessibility==='no-hide-descendants').length,3);
 assert.ok(!JSON.stringify(f.s.nodes()).includes('Không có công việc trong bộ lọc này'));f.s.unmount();
});

test('CP10 copies only the PM13 taskCode and keeps the task UUID for navigation',()=>{
 const f=fixture([['ACCEPTED','MEASURE'],['ACCEPTED','NORMAL'],['ACCEPTED','FIELD']]);
 f.rows[0].taskCode='46HZQ';
 f.rows[2].taskCode='FIELD-0123456789';
 f.s.render();
 const copies=f.s.nodes().filter(n=>n.props.accessibilityLabel?.startsWith('Sao chép mã nhiệm vụ'));
 assert.deepEqual(copies.map(n=>n.props.accessibilityLabel),['Sao chép mã nhiệm vụ 46HZQ']);
 copies[0].props.onPress();assert.deepEqual(f.copied,['46HZQ']);
 assert.ok(!f.s.nodes().some(n=>n.type==='CrewR4TaskWorkflowPanel'));
 const open=f.s.nodes().find(n=>n.props.accessibilityLabel==='Mở nhiệm vụ Đo kiểm hiện trường');
 open.props.onPress();f.s.render();
 const detail=f.s.nodes().find(n=>n.type==='CrewR4TaskWorkflowPanel');
 assert.equal(detail.props.taskId,f.rows[0].taskId);
 assert.equal(detail.props.projectId,projectId);
 assert.equal(f.s.h.calls.length,0);f.s.unmount();
});

test('CP10 keeps server compact-UUID results and their cursor, scoped to the current search',async()=>{
 const reads=[];
 const f=fixture([['ACCEPTED','MEASURE'],['ACCEPTED','FIELD']],undefined,true,undefined,async params=>{
  reads.push(params);
  return {items:[f.rows[1]],nextCursor:null};
 });
 try {
  const input=()=>f.s.nodes().find(n=>n.type==='TextInput');
  assert.equal(input().props.placeholder,'Nhập đúng mã nhiệm vụ hoặc UUID');
  assert.equal(input().props.accessibilityLabel,input().props.placeholder);
  const oldMore=f.s.nodes().find(n=>n.type==='Button'&&n.props.title==='Tải thêm');
  let moreCalls=0;f.query.fetchNextPage=()=>{moreCalls++;};
  const search=f.rows[1].taskId.replaceAll('-','');
  input().props.onChangeText(search);oldMore.props.onPress();
  assert.equal(moreCalls,0);
  f.s.render();assert.deepEqual(f.ids(),[]);
  for(const timer of [...f.timers])timer();
  f.query.data.pages=[{items:[f.rows[1]],nextCursor:'match-page-2'}];
  f.s.render();
  const options=f.queries.at(-1);
  assert.equal(options.queryKey.at(-1),search);
  assert.deepEqual(f.ids(),[f.rows[1].taskId]);
  const cursor=options.getNextPageParam(f.query.data.pages[0],[],undefined,[undefined]);
  await options.queryFn({pageParam:cursor,signal:new AbortController().signal});
  assert.deepEqual(JSON.parse(JSON.stringify(reads)),[{cursor:'match-page-2',search}]);
 } finally {f.s.unmount();}
});

test('CP10 discards a pending debounce and late M01 response after changing accounts',async()=>{
 let resolve;
 const f=fixture(undefined,undefined,true,undefined,()=>new Promise(done=>{resolve=done;}));
 try {
  const first=f.queries.at(-1).queryFn({signal:new AbortController().signal});
  const input=()=>f.s.nodes().find(n=>n.type==='TextInput');
  input().props.onChangeText('46HZQ');f.s.render();
  const staleTimers=[...f.timers];
  f.switchAccount('00000000-0000-4000-8000-000000000099');
  f.s.render();staleTimers.forEach(timer=>timer());
  resolve({items:f.rows,nextCursor:'foreign-page'});
  await assert.rejects(first,/crew_inbox_session_changed/);
  f.s.render();assert.equal(input().props.value,'');
  assert.equal(f.queries.at(-1).enabled,true);
  assert.equal(f.queries.at(-1).queryKey.includes('46HZQ'),false);
  assert.deepEqual(f.ids(),[]);
 } finally {f.s.unmount();}
});

test('Task cards show one status badge and distinguish assignment time from acceptance time',()=>{
 const f=fixture([['ACCEPTED','NORMAL'],['DECLINED','NORMAL']]);
 const text=()=>f.s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children.flat(Infinity).join(''));
 try {
  f.rows.forEach(row=>{row.assignedAt='2026-11-23T02:30:00Z';row.endsAt='invalid';});
  f.s.render();
  assert.equal(text().filter(label=>label==='Sửa chữa theo kế hoạch').length,1);
  const badge=()=>f.s.nodes().find(n=>n.type==='CrewTaskStatus').props;
  assert.equal(badge().label,'Đã nhận nhiệm vụ');
  assert.equal(badge().status,'ACCEPTED');
  assert.ok(text().includes('Giao · 09:30 23/11/2026'));
  assert.ok(!text().some(label=>label.includes('Chưa có thời gian hợp lệ')||label.includes('Đã nhận')));
  f.tap('Khác');
  assert.equal(badge().label,'Phân công đã từ chối');
  assert.equal(badge().status,'REJECTED');
  assert.ok(text().includes('Lịch sử từ chối. Không mở hồ sơ hiện hành.'));
  assert.ok(!text().some(label=>label.includes('Chưa có thời gian hợp lệ')));
 } finally {f.s.unmount();}
});

test('Home-style card keeps rejected history disabled while the original code remains copyable',()=>{
 const f=fixture();f.tap('Đã từ chối');
 f.rows.splice(0,f.rows.length,{...f.rows[0],state:'DECLINED',taskCode:'46HZQ'});
 f.query.data.pages=[{items:f.rows}];f.s.render();
 const open=f.s.nodes().find(n=>n.props.accessibilityLabel?.startsWith('Mở nhiệm vụ'));
 assert.ok(open);assert.equal(open.props.disabled,true);assert.equal(open.props.accessibilityState.disabled,true);
 open.props.onPress();assert.equal(f.s.h.calls.length,0);
 const copy=f.s.nodes().find(n=>n.props.accessibilityLabel?.startsWith('Sao chép mã nhiệm vụ'));
 copy.props.onPress();assert.deepEqual(f.copied,['46HZQ']);
 const status=f.s.nodes().find(n=>n.type==='CrewTaskStatus');assert.equal(status.props.status,'REJECTED');assert.equal(status.props.label,'Phân công đã từ chối');
 f.s.unmount();
});


test('Supplement filters the loaded M01 assignments with a stable pagination key',()=>{
 const f=fixture([['SUPPLEMENTREQUIRED','NORMAL'],['IN_PROGRESS','NORMAL'],['COMPLETED','NORMAL']]);
 try {
  f.tap('Bộ lọc');f.tap('Cần bổ sung');
  const lastM01 = () => f.queries.findLast(queryOptions => queryOptions.queryKey[0] === 'crew-r4-inbox');
  const options=lastM01();
  assert.deepEqual(Array.from(options.queryKey),['crew-r4-inbox','["'+actor+'","s1"]','fixture-env']);
  assert.equal(options.initialPageParam,undefined);
  assert.deepEqual(f.ids(),[f.rows[0].taskId]);
  f.tap('Tất cả tiếp nhận');
  assert.deepEqual(f.ids(),[f.rows[0].taskId,f.rows[1].taskId]);
  assert.deepEqual(options.queryKey,lastM01().queryKey);
  f.tap('Cần bổ sung');f.tap('Xóa lọc');
  assert.deepEqual(f.ids(),[f.rows[0].taskId,f.rows[1].taskId]);
 } finally {f.s.unmount();}
});

test('Supplement and rejected filters choose the right tab and do not persist invisibly',()=>{
 const f=fixture([['SUPPLEMENTREQUIRED','NORMAL'],['COMPLETED','NORMAL'],['DECLINED','NORMAL'],['OFFERED','NORMAL'],['ACCEPTED','NORMAL']]);
 try {
  const selected=(label)=>f.s.nodes().find(n=>n.props.accessibilityLabel===label).props.accessibilityState.selected;
  f.tap('Hoàn thành');f.tap('Bộ lọc');f.tap('Chờ tiếp nhận');
  assert.equal(selected('Đang mở'),true);
  assert.deepEqual(f.ids(),[f.rows[3].taskId]);
  f.tap('Cần bổ sung');
  assert.equal(selected('Đang mở'),true);
  assert.deepEqual(f.ids(),[f.rows[0].taskId]);
  f.tap('Hoàn thành');assert.equal(selected('Cần bổ sung'),false);
  f.tap('Cần bổ sung');f.tap('Khác');assert.equal(selected('Cần bổ sung'),false);
  f.tap('Cần bổ sung');f.tap('Đã từ chối');
  assert.equal(selected('Khác'),true);
  assert.equal(selected('Đã từ chối'),true);
  assert.deepEqual(f.ids(),[f.rows[2].taskId]);
  f.tap('Cần bổ sung');assert.equal(selected('Đã từ chối'),false);
  f.tap('Đã nhận');assert.equal(selected('Cần bổ sung'),false);
  assert.deepEqual(f.ids(),[f.rows[4].taskId]);
 } finally {f.s.unmount();}
});


test('Supplement is one exclusive choice in receiving group, without a separate status section',()=>{
 const f=fixture();f.tap('Bộ lọc');
 assert.doesNotMatch(JSON.stringify(f.s.nodes()),/Trạng thái công việc|Tất cả trạng thái/);
 const labels=['Tất cả tiếp nhận','Chờ tiếp nhận','Đã nhận','Đã từ chối','Cần bổ sung'];
 const nodes=()=>labels.map(label=>f.s.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityLabel===label));
 const group=f.s.nodes().find(n=>n.type==='View'&&nodes().every(chip=>n.props.children?.flat(Infinity).includes(chip)));
 assert.ok(group,'all five receiving choices share the same group');
 for(const label of ['Cần bổ sung','Tất cả tiếp nhận','Cần bổ sung','Đã nhận','Cần bổ sung','Đã từ chối']){
   f.tap(label);
   assert.deepEqual(nodes().filter(n=>n.props.accessibilityState.selected).map(n=>n.props.accessibilityLabel),[label]);
 }
 f.s.unmount();
});
