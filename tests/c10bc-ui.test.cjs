const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {harness}=require('./helpers/roadfe-screen.cjs');
const location=harness().load('src/utils/crew-task-location.ts');
const wait=async()=>{for(let n=0;n<5;n++)await new Promise(r=>setImmediate(r));};
const tokens={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/design-tokens.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:tokens,exports:tokens.exports});
const mapModule={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/utils/crew-map-geometry.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:mapModule,exports:mapModule.exports});
function mount(file,name,deps,props){let cursor=0,first=true;const slots=[],effects=[],cleanups=[];
 // Motion is tested separately; keep the real read/session handlers mounted here.
 deps={'./CrewMotion':{CrewPressable:'Pressable'},'../../constants/routes':{CREW_TASK_MAP:'/(crew)/task-map'},'../../utils/crew-map-geometry':mapModule.exports,'../../utils/crew-task-location':location,'./CrewLocationDirections':{CrewLocationDirections:'Directions'},'../map/RoadGuardMapLibre':{RoadGuardMapLibre:'RoadGuardMapLibre'},...deps};
 const react={createElement:(type,p,...children)=>({type,props:p??{},children}),useState:initial=>{const n=cursor++;if(first)slots[n]=typeof initial==='function'?initial():initial;return [slots[n],v=>slots[n]=typeof v==='function'?v(slots[n]):v];},useRef:initial=>{const n=cursor++;if(first)slots[n]={current:initial};return slots[n];},useEffect:f=>{cursor++;if(first)effects.push(f);},useCallback:f=>f};
 const queryClient={invalidateQueries:async()=>{}};
 deps['@tanstack/react-query']??={useQueryClient:()=>queryClient};
 const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{module:m,exports:m.exports,AbortController,require:n=>n==='react'?react:n==='react-native'?{AppState:{addEventListener:()=>({remove(){}})},Text:'Text',View:'View',Image:'Image',Pressable:'Pressable',ScrollView:'ScrollView',ActivityIndicator:'ActivityIndicator',useWindowDimensions:()=>({width:390,height:844,fontScale:1}),StyleSheet:{create:x=>x}}:n==='expo-router'?{useRouter:()=>({back(){},push(){}}),useFocusEffect:f=>{if(first)effects.push(f);}}:n==='../Card'?{Card:'Card'}:n==='../Button'?{Button:'Button'}:n==='../../design-tokens'?tokens.exports:n==='@expo/vector-icons'?{MaterialIcons:'MaterialIcons'}:deps[n]});
 const render=()=>{cursor=0;const tree=m.exports[name](props);if(first){first=false;for(const e of effects)cleanups.push(e());}return tree;};
 const nodes=(tree)=>!tree?[]:Array.isArray(tree)?tree.flatMap(nodes):typeof tree==='object'?[tree,...tree.children.flatMap(nodes)]:[];
 return {render,nodes,unmount:()=>cleanups.forEach(f=>f?.())};
}
test('C10BC mounted detail reads real facts; unavailable actions are not offered, no POST on mount',async()=>{
 let reads=0;const i={actor:'synthetic',scope:'A'},facts={geometry:null,geometryUnavailable:true,history:{events:[],assignments:[]}};
 const h=mount('src/components/crew/CrewTaskFacts.tsx','CrewTaskFacts',{'../../api/crewSafetyWorkflow':{currentQueueIdentity:()=>i,crewReadGuard:()=>{},readAssignedFieldFacts:async()=>{reads++;return facts;},CREW_REVIEW_GATE:'READBACK_GAP',CREW_SAFETY_GATE:'BE_DISCOVERY_GAP'},'../../offline/upload-queue':{sameQueueIdentity:()=>true}},{projectId:'project',taskId:'task'});
 let tree=h.render();assert.equal(reads,0);h.nodes(tree).find(n=>n.props.accessibilityLabel==='Xem vị trí / lịch sử').props.onPress();await wait();tree=h.render();assert.equal(reads,1);
 assert.equal(h.nodes(tree).some(n=>['Yêu cầu xem xét lại','Biện pháp an toàn'].includes(n.props.title)),false);assert.match(JSON.stringify(tree),/Chưa có sự kiện/);h.unmount();
});
test('C10BC mounted sync hides stale identity and ignores late probe after unmount',async()=>{
 let active=true,resolve,reads=0;const pending=new Promise(r=>resolve=r),i={actor:'actor',scope:'A',environment:'fixture'};
 const h=mount('src/components/crew/CrewOfflinePanel.tsx','CrewOfflinePanel',{'../../api/crewOfflineDevice':{inspectOfflineDevice:()=>pending},'../../api/crewOfflineJournal':{subscribeOfflineJournal:()=>()=>{},openOfflineJournal:async()=>({list:async()=>{reads++;return [];}})},'../../api/crewOfflineWorkflow':{HANDOVER_GATE:'BLOCKED_CRYPTO_CONTRACT'},'./CrewOfflineNotice':{CrewOfflineNotice:'CrewOfflineNotice'},'../../../modules/roadguard-offline-crypto':{NATIVE_ACCEPTANCE_VERIFIED:false,offlineQaNativeFor:()=>null},'../../offline/upload-queue':{sameQueueIdentity:()=>active}},{identity:i});
 let tree=h.render();
 for(const label of ['Đăng ký thiết bị','Tạo bản dữ liệu nhiệm vụ','Gửi dữ liệu đã ký'])
   assert.equal(h.nodes(tree).filter(n=>n.props.title===label||n.props.onPress&&n.children.join('').includes(label)).length,0);
 h.unmount();active=false;resolve({deviceId:null,capability:{}});await wait();assert.equal(reads,1);assert.equal(h.render(),null);
});

const repairDecision={decisionId:'new',result:'CONFIRMED',at:'2026-11-14T00:00:00Z'};
const repairRequest={requestId:'request',decisionId:'old',reason:'Kiểm tra lại',at:'2026-11-13T00:00:00Z'};
const repairMeasure={data:{id:'measure',installedAt:null,firstCheckDueAt:null,checks:[],warnings:[],acknowledgements:[],eligibleEvidenceLinks:[]}};
const emptyRepairFacts={context:{finalDecision:null,reviewRequests:[]},measures:[]};
function mountRepairFacts(read,isActive=()=>true){
 const identity={actor:'crew',scope:'A'};
 return mount('src/components/crew/CrewRepairFacts.tsx','CrewRepairFacts',{
  '../../api/crewSafetyWorkflow':{currentQueueIdentity:()=>identity,crewReadGuard:()=>{if(!isActive())throw Error('session');},
   readAssignedRepairFacts:(owner,projectId,taskId,trace)=>{assert.deepEqual([owner,projectId,taskId],[identity,'project','task']);assert.equal(trace,undefined);return read();}},
  '../../offline/upload-queue':{sameQueueIdentity:isActive},'./CrewTaskFacts':{crewHistoryTime:v=>v},
 },{projectId:'project',taskId:'task'});
}
test('Crew repair facts reads on entry, renders authoritative data, and hides it after session change',async()=>{
 let active=true,reads=0;
 const h=mountRepairFacts(async()=>{reads++;return {context:{finalDecision:repairDecision,reviewRequests:[repairRequest]},measures:[repairMeasure]};},()=>active);
 assert.equal(h.render(),null);await wait();
 assert.equal(reads,1);
 const tree=JSON.stringify(h.render());
 assert.match(tree,/Đã xác nhận kết quả/);assert.match(tree,/Quyết định trước/);assert.match(tree,/Chưa lắp đặt/);
 active=false;assert.equal(h.render(),null);h.unmount();
});
test('Crew repair facts hides the card when confirmed empty and shows each section independently',async()=>{
 for(const [facts,present,absent] of [
  [emptyRepairFacts,null,null],
  [{...emptyRepairFacts,measures:[repairMeasure]},/Xác nhận lắp đặt/,/Quyết định cuối|yêu cầu xem xét/i],
  [{...emptyRepairFacts,context:{...emptyRepairFacts.context,finalDecision:repairDecision}},/Đã xác nhận kết quả/,/biện pháp an toàn/i],
  [{...emptyRepairFacts,context:{...emptyRepairFacts.context,reviewRequests:[repairRequest]}},/Kiểm tra lại/,/biện pháp an toàn|quyết định cuối/i],
 ]){
  const h=mountRepairFacts(async()=>facts);
  h.render();await wait();const tree=h.render();
  if(present){assert.match(JSON.stringify(tree),present);assert.doesNotMatch(JSON.stringify(tree),absent);}
  else assert.equal(tree,null);
  h.unmount();
 }
});
test('Crew repair facts keeps a failed read retryable and hides after a successful empty retry',async()=>{
 let reads=0;
 const h=mountRepairFacts(async()=>{if(++reads===1)throw Error('offline');return emptyRepairFacts;});
 h.render();await wait();const tree=h.render();
 assert.match(JSON.stringify(tree),/Chưa tải được hồ sơ/);
 h.nodes(tree).find(n=>n.props.accessibilityLabel==='Tải lại an toàn và kết quả').props.onPress();
 await wait();assert.equal(reads,2);assert.equal(h.render(),null);h.unmount();
});

test('Crew dedicated map keeps explicit target when route unavailable and selects segments without joining gaps',async()=>{
 const identity={actor:'crew',role:'REPAIR_CREW'};
 const make=async facts=>{
  const h=mount('src/components/crew/CrewTaskMap.tsx','CrewTaskMap',{'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},'../../api/crewSafetyWorkflow':{currentQueueIdentity:()=>identity,crewReadGuard:()=>{},readAssignedFieldFacts:async()=>facts},'../../offline/upload-queue':{sameQueueIdentity:()=>true}},{projectId:'project',taskId:'task'});
  h.render();await wait();return h;
 };
 const base={history:{events:[],assignments:[]},defectTarget:{longitude:106.5,latitude:10.5}};
 const h=await make({...base,geometry:null,geometryUnavailable:true});
 let map=h.nodes(h.render()).find(n=>n.type==='RoadGuardMapLibre');assert.equal(JSON.stringify(map.props.markers[0].coordinate),'[106.5,10.5]');assert.equal(map.props.routeCoordinates.length,0);h.unmount();
 const line=coordinates=>({wgs84Geometry:{type:'LineString',coordinates}});
 const s=await make({...base,geometry:{route:line([[106,10],[106.1,10]]),segments:[{id:'one',sequence:1,...line([[106,10],[106.01,10]])},{id:'two',sequence:2,...line([[107,11],[107.01,11]])}]}});
 let tree=s.render();s.nodes(tree).find(n=>n.type==='Pressable'&&JSON.stringify(n.children).includes('Đoạn 2')).props.onPress();
 map=s.nodes(s.render()).find(n=>n.type==='RoadGuardMapLibre');assert.equal(JSON.stringify(map.props.routeCoordinates),'[[107,11],[107.01,11]]');s.unmount();
});

test('Crew detail links to dedicated map without mounting an inline map',()=>{
 const s=fs.readFileSync('src/components/crew/CrewTaskFacts.tsx','utf8');
 assert.doesNotMatch(s,/<RoadGuardMapLibre/);assert.match(s,/CREW_TASK_MAP/);assert.match(s,/Mở bản đồ/);
 assert.match(fs.readFileSync('app/(crew)/task-map.tsx','utf8'),/CrewTaskBoundary operational=\{false\}/);
 assert.match(fs.readFileSync('app/(crew)/_layout.tsx','utf8'),/activeRoute === '\/\(crew\)\/task-map'/);
});

test('Crew repair plan localizes only the exact known QA text and retains arbitrary business content',()=>{
 const file='app/(crew)/wo-detail.tsx',source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const fn=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='crewRepairPlanLabel');assert.ok(fn);
 const label=vm.runInNewContext(ts.transpileModule(fn.getText().replace(/^export /,''),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';crewRepairPlanLabel');
 assert.match(label('QA concrete surface repair with safety boundary'),/bê tông/);
 assert.doesNotMatch(label('QA concrete surface repair with safety boundary'),/QA concrete/);
 assert.equal(label('Custom approved plan'),'Custom approved plan');assert.equal(label(null),'Chưa có hướng dẫn');
});

test('Crew dedicated map suppresses stale session data and late read after unmount',async()=>{
 let active=true,resolve;const identity={actor:'crew',scope:'A'},pending=new Promise(r=>resolve=r);
 const h=mount('src/components/crew/CrewTaskMap.tsx','CrewTaskMap',{'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},'../../api/crewSafetyWorkflow':{currentQueueIdentity:()=>identity,crewReadGuard:()=>{if(!active)throw Error('session');},readAssignedFieldFacts:()=>pending},'../../offline/upload-queue':{sameQueueIdentity:()=>active}},{projectId:'project',taskId:'task'});
 h.render();h.unmount();active=false;resolve({geometry:null,history:{events:[]},defectTarget:{longitude:106,latitude:10}});await wait();assert.equal(h.render(),null);
});

test('Crew dedicated map renders forbidden reads without a map',async()=>{
 const identity={actor:'crew'};
 const h=mount('src/components/crew/CrewTaskMap.tsx','CrewTaskMap',{'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},'../../api/crewSafetyWorkflow':{currentQueueIdentity:()=>identity,crewReadGuard:()=>{},readAssignedFieldFacts:async()=>{throw {response:{status:403}};}},'../../offline/upload-queue':{sameQueueIdentity:()=>true}},{projectId:'project',taskId:'task'});
 h.render();await wait();const tree=h.render();assert.match(JSON.stringify(tree),/Không có quyền đọc nhiệm vụ/);assert.equal(h.nodes(tree).some(n=>n.type==='RoadGuardMapLibre'),false);h.unmount();
});


const reference = (sourceKind, longitude = 106.5) => ({ sourceKind, sourceId: 'fixture-source',
  positionMeaning: sourceKind === 'AI_DETECTION' ? 'DRONE_REFERENCE_NOT_GROUND_LOCATION' : 'PHOTO_CAPTURE_REFERENCE',
  longitude, latitude: 10.5, accuracyMeters: sourceKind === 'REPORT' ? 12 : null });

function directionsFixture() {
  const references = { version: 'a'.repeat(64), items: [reference('REPORT'), reference('AI_DETECTION', 106.6)] };
  const identity = { actor: 'crew', scope: 'session-a', environment: 'test' };
  let active = true;
  let fresh = { data: { assignmentId: 'assigned', locationReferences: references }, etag: 'task-etag' };
  let respond = async () => fresh;
  const links = [], reads = [];
  const view = mount('src/components/crew/CrewLocationDirections.tsx', 'CrewLocationDirections', {
    'expo-linking': { openURL: async url => { links.push(url); } },
    '../../api/crewSafetyWorkflow': { currentQueueIdentity: () => identity,
      crewReadGuard: current => { if (!active || current !== identity) throw Error('crew_session_changed'); } },
    '../../api/crewApi': { getFieldInspectionTaskDetailReal: async (...args) => { reads.push(args); return respond(); },
      validateCrewTaskDetail: (_, etag, project, task, actor) => assert.deepEqual([etag, project, task, actor], ['task-etag', 'project', 'task', 'crew']) },
  }, { projectId: 'project', taskId: 'task', assignmentId: 'assigned', etag: 'task-etag', target: null, references });
  return { ...view, reads, links, references, select: index => view.nodes(view.render()).filter(n => n.props.accessibilityRole === 'radio')[index].props.onPress(),
    confirm: () => view.nodes(view.render()).find(n => n.props.title === 'Xác nhận mở Google Maps'),
    update: patch => { fresh = { ...fresh, data: { ...fresh.data, ...patch } }; },
    switchSession: () => { active = false; }, setResponse: fn => { respond = fn; } };
}

test('DATA-01 reference-only directions require a choice and fresh read before opening the selected point', async () => {
  const view = directionsFixture();
  const initial = view.confirm();
  assert.equal(initial.props.disabled, true);
  initial.props.onPress();
  assert.equal(view.reads.length, 0);
  view.select(1);
  assert.equal(view.links.length, 0);
  assert.equal(view.confirm().props.disabled, false);
  view.confirm().props.onPress();
  await wait();
  assert.equal(view.reads.length, 1);
  assert.match(view.links[0], /destination=10\.5,106\.6$/);
  view.unmount();
});

test('DATA-01 confirmation rejects new source version or assignment despite the same task ETag', async () => {
  for (const changed of ['references', 'assignment']) {
    const view = directionsFixture();
    view.select(0);
    view.update(changed === 'references' ? { locationReferences: { ...view.references, version: 'b'.repeat(64) } } : { assignmentId: 'new-assignment' });
    view.confirm().props.onPress();
    await wait();
    assert.equal(view.links.length, 0);
    assert.equal(view.confirm().props.disabled, true);
    assert.match(JSON.stringify(view.render()), /đã thay đổi/);
    view.unmount();
  }
});

test('DATA-01 closes no external link when the session switches or the screen blurs during readback', async () => {
  for (const changed of ['session', 'blur']) {
    const view = directionsFixture();
    let resolve;
    view.setResponse(() => new Promise(done => { resolve = done; }));
    view.select(0);
    view.confirm().props.onPress();
    if (changed === 'session') view.switchSession();
    else {
      view.unmount();
      assert.equal(view.reads[0][2].aborted, true);
    }
    resolve({ data: { assignmentId: 'assigned', locationReferences: view.references }, etag: 'task-etag' });
    await wait();
    assert.equal(view.links.length, 0);
  }
});
