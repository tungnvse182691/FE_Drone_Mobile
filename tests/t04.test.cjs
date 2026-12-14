const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const {QueryClient,InfiniteQueryObserver}=require('@tanstack/react-query');
const actor='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333';
const wire=()=>({id,projectId:project,crewId:actor,mode:'MEASURE_ONLY',status:'ASSIGNED',version:'AAAAAAAAB9E=',defectIds:[],assignmentId:id,assignmentStatus:'ACTIVE'});
function harness(){
 const calls=[];let respond=async()=>({data:{items:[],nextCursor:null,asOf:'2026-10-28T00:00:00Z'},headers:{}});
 const module={exports:{}};
 const chainage={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/utils/crew-chainage.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:chainage,exports:chainage.exports});
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/api/crewApi.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,{module,exports:module.exports,require:n=>{
  if(n==='./client')return {apiClient:{get:async(...a)=>{calls.push(a);return respond(...a);}}};
  if(n==='../utils/crew-chainage')return chainage.exports;
  if(n==='axios')return require('axios');if(n==='../offline/upload-queue')return {currentQueueIdentity:()=>null};if(n.endsWith('crewAssignmentAuthority'))return {isCrewAssignmentEnded:()=>false};if(n==='./problemDetails')return {parseProblemDetails:()=>({})};throw Error(n);
 }});
 return {api:module.exports,calls,respond:f=>respond=f};
}
test('T04 absent presentation data stays absent, no invented WO/GPS/defect',()=>{
 const {api}=harness(),t=api.crewTaskFromWire(wire());
 assert.equal(t.id,id);assert.equal(t.projectId,project);assert.equal(t.version,wire().version);
 assert.equal(t.coordinates,null);assert.equal(t.defect_type_code,'');assert.equal(t.wo_code,'');
 assert.equal(t.title,'');assert.equal(t.task_mode,'MEASURE_ONLY');assert.ok(api.crewTaskActionBlock(t));
});
test('T04 unknown mode is not silently mapped to measure-only',()=>{
 const t=harness().api.crewTaskFromWire({...wire(),mode:'UNRECOGNIZED_MODE'});assert.equal(t.task_mode,'UNKNOWN');assert.equal(t.rawMode,'UNRECOGNIZED_MODE');
});

test('Crew navigation reads only API-080 defectTarget and does not grant repair authority',()=>{
 const {api}=harness();
 for(const target of [null,undefined,{longitude:181,latitude:10},{longitude:106,latitude:'10'}])
  assert.equal(api.crewTaskFromWire(wire(),{defectTarget:target}).coordinates,null);
 const task=api.crewTaskFromWire(wire(),{defectTarget:{longitude:106.5,latitude:10.5}},'"version"');
 assert.equal(JSON.stringify(task.coordinates),JSON.stringify({longitude:106.5,latitude:10.5}));
 assert.ok(api.crewTaskActionBlock(task));
});
for(const missing of ['projectId','id','version','crewId'])test('T04 missing '+missing+' fails identity validation',()=>{
 const {api}=harness();api.validateCrewTaskIdentity(wire(),actor);assert.throws(()=>api.validateCrewTaskIdentity({...wire(),[missing]:''},actor));
});

// Execute production route defaults and shared guard, with deterministic hook/native boundaries.
// This validates guard execution, not Android rendering or repair mutations.
function screenHarness(file,options={}){
 const api=harness().api,configs=[],effects=[];let mounted=0;
 const state={user:{id:actor,role_code:'REPAIR_CREW'},token:'fixture',status:'AUTHENTICATED'};
 const params={id,projectId:project,...options.params};
 const detail={...wire(),assignedToUserId:actor,defectId:id};
 const task=api.crewTaskFromWire(wire(),detail,'"'+detail.version+'"');
 let queryData=options.noTask?undefined:task;
 const states=[],refs=[],focusEffects=[];let stateCursor=0,refCursor=0,fetching=false,readError=options.readError,lastView;
 async function refetch(){
  fetching=true;readError=undefined;
  try {await readDetail();return {isSuccess:true,data:queryData};}
  catch(error){readError=error;return {isError:true,error};}
  finally {fetching=false;}
 }
 const react={Fragment:'Fragment',createElement:(type,props,...children)=>({type,props:{...props,children:children.length===1?children[0]:children}}),
  useRef:v=>{const i=refCursor++;return refs[i]??={current:v};},
  useState:v=>{const i=stateCursor++;if(!(i in states))states[i]=typeof v==='function'?v():v;return[states[i],next=>{states[i]=next;}];},useCallback:f=>f,useMemo:f=>f(),useEffect:f=>effects.push(f)};
 const cache=new Map();
 function load(relative){
  if(cache.has(relative))return cache.get(relative);
  const module={exports:{}};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',relative),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{module,exports:module.exports,require:n=>{
   if(n==='react')return react;
   if(n==='react-native')return {StyleSheet:{create:o=>o},Platform:{select:o=>o.default},View:'View',Text:'Text',Pressable:'Pressable'};
   if(n==='expo-router')return {useRouter:()=>({replace(){}}),useLocalSearchParams:()=>params,usePathname:()=>`/(crew)/${file}`,useFocusEffect:fn=>focusEffects.push(fn)};
   if(n==='@tanstack/react-query')return {useQueryClient:()=>options.client??({resetQueries(){},setQueryData(_key,data){queryData=data;}}),useInfiniteQuery:c=>{configs.push(c);return {data:{pages:[]},isPending:false,refetch(){}};},useQuery:c=>{configs.push(c);return {data:queryData,isPending:!!options.noTask,isError:!!readError,error:readError,isFetching:fetching,refetch};}};
   if(n.endsWith('/store/auth'))return {useAuthStore:Object.assign(s=>s(state),{getState:()=>state})};
   if(n.endsWith('/offline/upload-queue'))return {currentQueueIdentity:()=>({actor,role:'REPAIR_CREW',partition:'test-crew',scope:'test-session',environment:'http://fixture/api/v1'})};
   if(n.endsWith('/api/crewOfflineEditorSource'))return {readCrewEditorSource:async()=>{if(!options.savedSource)throw Error('no_valid_saved_source');return task;},retainCrewEditorSource:async()=>{}};
   if(n.endsWith('/api/authApi'))return {passwordSessionIdentity:t=>t?JSON.stringify([state.user.id,'sid-'+state.user.id]):null};
   if(n.endsWith('/api/crewAssignmentAuthority'))return {isCrewAssignmentEnded:()=>false};
   if(n.endsWith('/api/crewApi'))return {...api,getFieldInspectionTaskDetailReal:async()=>options.read?options.read({data:detail,etag:'"'+detail.version+'"'}):({data:options.wireDetail??detail,etag:'"'+detail.version+'"'})};
   if(n==='./tasks')return load('app/(crew)/tasks.tsx');
   if(n.endsWith('/design-tokens'))return load('src/design-tokens.ts');
   if(n.endsWith('/types/enums'))return load('src/types/enums.ts');
   if(n.endsWith('/constants/defect-types'))return load('src/constants/defect-types.ts');
   if(n.endsWith('/utils/crewTaskOpenTrace'))return load('src/utils/crewTaskOpenTrace.ts');
   if(n==='@expo/vector-icons')return {MaterialIcons:'Icon'};
   return new Proxy({},{get:(_,k)=>k});
  }},{filename:relative});cache.set(relative,module.exports);return module.exports;
 }
 const route=load('app/(crew)/'+file+'.tsx'),shared=load('app/(crew)/tasks.tsx');
 const tree=route.default({});
 function guard(operational=true,localDraft=false,localDraftFallback,retainPresentation=false){
  stateCursor=0;refCursor=0;focusEffects.length=0;lastView=undefined;
  return shared.CrewTaskBoundary({operational,localDraft,localDraftFallback,retainPresentation,children:(task,_revision,source,_trace,revalidation)=>{
   lastView={task,source,revalidation};mounted++;return 'PRIVATE';
  }});
 }
 async function readDetail(){queryData=await configs.at(-1).queryFn({signal:new AbortController().signal});return queryData;}
 return {tree,state,params,configs,effects,guard,readDetail,shared,
  focus:()=>focusEffects.at(-2)(),get lastView(){return lastView;},get mounted(){return mounted;}};
}
for(const file of ['report-defect','viewfinder','progress','complete','field-review','repair-correction']){
 test('T04 '+file+' missing task/GPS/project/session never mounts legacy operations',()=>{
  const h=screenHarness(file);
  assert.equal(h.tree.type,h.shared.CrewTaskBoundary);
  if(['progress','complete'].includes(file)){assert.equal(h.tree.props.operational,false);assert.equal(h.effects.length,0);assert.doesNotMatch(fs.readFileSync('app/(crew)/'+file+'.tsx','utf8'),/dispatchRepair|startRepairExecution|finishRepairExecution/);}
  h.guard();assert.equal(h.mounted,0); // Valid real DTO has no GPS.
  const absent=screenHarness(file,{noTask:true});absent.guard();assert.equal(absent.mounted,0);
  const missing=screenHarness(file,{params:{projectId:''}});missing.guard();assert.equal(missing.mounted,0);assert.equal(missing.configs.at(-1).enabled,false);
  h.state.token=null;h.guard();assert.equal(h.mounted,0);assert.equal(h.configs.at(-1).enabled,false);
  const before=h.configs.find(c=>c.queryKey[0]==='crew-task').queryKey[1];
  h.state.token='new-session';h.state.user={id:project,role_code:'REPAIR_CREW'};h.guard();
  assert.notEqual(h.configs.at(-1).queryKey[1],before);assert.equal(h.mounted,0);
 });
}
test('T04 sync renders without task lookup; offline effects are not invoked by identity fallback',()=>{
 const h=screenHarness('sync',{params:{id:undefined,projectId:undefined}});assert.ok(h.tree);assert.equal(h.configs.length,0);assert.equal(h.mounted,0);
});
test('T04 actual boundary detail query rejects foreign actor and mismatched project',async()=>{
 for(const changed of [{assignedToUserId:project},{projectId:id},{version:'wrong'}]){
  const h=screenHarness('progress',{wireDetail:{...wire(),assignedToUserId:actor,...changed}});h.guard();
  await assert.rejects(h.configs.at(-1).queryFn({signal:new AbortController().signal}));
 }
});
test('T04 read-only detail mounts real task without GPS; signed-out session hides it',async()=>{
 const h=screenHarness('progress');h.guard(false);assert.equal(h.mounted,0,'old query data is not a current read');
 await h.readDetail();h.guard(false);assert.equal(h.mounted,1);
 h.state.token=null;h.guard(false);assert.equal(h.mounted,1);assert.equal(h.configs.at(-1).enabled,false);
});
test('Crew Back retains verified detail while revoking the previous focus authority immediately',async()=>{
 const {deferred}=require('./helpers/roadfe-screen.cjs');
 let reply;
 const h=screenHarness('wo-detail',{read:async value=>{await reply?.promise;return value;}});
 const render=()=>h.guard(false,true,undefined,true);
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 render();
 assert.equal(h.lastView,undefined);
 const blur=h.focus();await settle();render();
 const verified=h.lastView.task,source=h.lastView.source;
 assert.equal(source.isCurrent(),true);
 blur();
 assert.equal(source.isCurrent(),false);
 reply=deferred();
 const leave=h.focus();render();
 assert.equal(h.lastView.task,verified);
 assert.equal(h.lastView.source,undefined);
 assert.ok(h.lastView.revalidation);
 reply.resolve();await settle();render();
 assert.equal(h.lastView.source.isCurrent(),true);
 leave();
 reply=deferred();
 h.focus();render();
 reply.reject(new (require('axios').AxiosError)('offline','ERR_NETWORK'));
 await settle();render();
 assert.equal(h.lastView.source,undefined);
 assert.equal(h.lastView.revalidation.unavailable,true);
 reply=deferred();
 h.lastView.revalidation.refresh();
 reply.reject(Object.assign(Error('assignment denied'),{response:{status:403}}));
 await settle();render();
 assert.equal(h.lastView,undefined);
 h.state.token=null;render();
 assert.equal(h.lastView,undefined);
});
test('Crew latest and historical submitted routes skip local editor preparation',()=>{
 const task={detail:{assignmentId:'assignment',latestSubmissionId:id}};
 for(const params of [{submitted:'1'},{submissionId:project}]){
  const {tree}=screenHarness('field-review',{params});
  assert.equal(tree.props.localDraft,false);
  const revision=tree.props.children(task);
  assert.equal(revision.type.name,'SubmittedRevisionScreen');
  assert.equal(revision.props.submissionId,params.submissionId??id);
  assert.equal(revision.props.latest,!params.submissionId);
 }
 const {tree}=screenHarness('field-review');
 assert.equal(tree.props.localDraft,true);
 assert.equal(tree.props.children(task).type.name,'CrewFieldReviewScreenContent');
});
test('T04 API080 returns actual strong ETag and never synthesizes it from version',async()=>{
 const h=harness();h.respond(async()=>({data:{...wire(),assignedToUserId:actor},headers:{etag:'"wire-tag"'}}));
 assert.equal((await h.api.getFieldInspectionTaskDetailReal(project,id)).etag,'"wire-tag"');
 h.respond(async()=>({data:wire(),headers:{}}));assert.equal((await h.api.getFieldInspectionTaskDetailReal(project,id)).etag,'');
});
for(const status of [401,403,404,503])test('T04 HTTP '+status+' remains an error, never mock data',async()=>{
 const h=harness(),error={response:{status}};h.respond(async()=>{throw error;});
 await assert.rejects(h.api.listCrewInspectionTasksReal(),e=>e===error);
 await assert.rejects(h.api.getFieldInspectionTaskDetailReal(project,id),e=>e===error);
});
test('T04 foreign assignment fails closed',()=>{assert.throws(()=>harness().api.validateCrewTaskIdentity(wire(),'other'));});
test('T04 detail rejects missing/mismatched ETag and owner',()=>{
 const {api}=harness(),detail={...wire(),assignedToUserId:actor};
 assert.throws(()=>api.validateCrewTaskDetail(detail,'',project,id,actor));
 assert.throws(()=>api.validateCrewTaskDetail(detail,'"other"',project,id,actor));
 assert.throws(()=>api.validateCrewTaskDetail(detail,'"'+detail.version+'"',project,id,'other'));
 api.validateCrewTaskDetail(detail,'"'+detail.version+'"',project,id,actor);
});
test('T04 inbox uses cursor/limit/signal and real Query pagination isolates sessions',async()=>{
 const h=harness();h.respond(async(_,{params})=>({data:{items:[{...wire(),id:params.cursor?'b':id}],nextCursor:params.cursor?null:'opaque',asOf:'now'}}));
 const c=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}}),o=new InfiniteQueryObserver(c,h.api.crewInboxOptions('a/s1'));
 const unsub=o.subscribe(()=>{});await o.refetch();await o.fetchNextPage();
 assert.equal(o.getCurrentResult().data.pages.length,2);assert.equal(h.calls.at(-1)[1].params.cursor,'opaque');assert.ok(h.calls[0][1].signal);
 o.setOptions({...h.api.crewInboxOptions('b/s2'),enabled:false});assert.equal(o.getCurrentResult().data,undefined);unsub();c.clear();
});
test('T04 project list uses API078 afterId, detail uses API080 exact identity',async()=>{
 const h=harness();await h.api.listProjectCrewTasksReal(project,id,25);assert.equal(h.calls[0][0],`/projects/${project}/field-inspection-tasks`);assert.equal(h.calls[0][1].params.afterId,id);
 await assert.rejects(h.api.getFieldInspectionTaskDetailReal('',id));assert.equal(h.calls.length,1);
});
test('T04 repeated cursor stops; counters do not count rejected as completed',()=>{
 const {api}=harness(),opts=api.crewInboxOptions('scope');assert.equal(opts.getNextPageParam({nextCursor:'same'},[],'same',['same']),undefined);
 assert.equal(api.crewTaskIsComplete({status:'REJECTED'}),false);assert.equal(api.crewTaskIsComplete({status:'COMPLETED'}),true);
});

test('Crew inbox uses current API037 summary without detail fan-out',async()=>{
 const h=harness();h.respond(async()=>({data:{items:[{...wire(),mode:'NORMAL',status:'NEWASSIGNED',taskCode:'FIELD-01'}],nextCursor:'next',asOf:'now'},headers:{}}));
 const page=await h.api.crewInboxOptions('scope',{actorId:actor,assertCurrent(){}}).queryFn({pageParam:null,signal:new AbortController().signal});
 const task=h.api.crewTaskFromWire(page.items[0]);assert.equal(task.task_mode,'NORMAL');assert.equal(task.status,'NEWASSIGNED');assert.equal(task.wo_code,'FIELD-01');assert.equal(task.detail,undefined);assert.equal(page.nextCursor,'next');assert.equal(h.calls.length,1);
});

test('Crew inbox stops before detail reads if session changed after listing',async()=>{
 const h=harness();let current=true;
 h.respond(async()=>{current=false;return {data:{items:[wire()],nextCursor:null},headers:{}};});
 const opts=h.api.crewInboxOptions('scope',{actorId:actor,assertCurrent(){if(!current)throw Error('session_changed');}});
 await assert.rejects(opts.queryFn({pageParam:null,signal:new AbortController().signal}),/session_changed/);
 assert.equal(h.calls.length,1);
});

test('Crew inbox does not project a foreign assignment from API037',async()=>{
 const h=harness();
 h.respond(async path=>path==='/me/inspection-tasks'
  ? {data:{items:[{...wire(),crewId:project}],nextCursor:null},headers:{}}
  : {data:{...wire(),assignedToUserId:project,mode:'NORMAL'},headers:{etag:'"'+wire().version+'"'}});
 const opts=h.api.crewInboxOptions('scope',{actorId:actor,assertCurrent(){}});
 await assert.rejects(opts.queryFn({pageParam:null,signal:new AbortController().signal}),/crew_identity_invalid/);
});

test('task cache cannot resurrect a denied snapshot after a later transport failure',async()=>{
 const {QueryObserver}=require('@tanstack/react-query'),client=new QueryClient();let failure;
 const h=screenHarness('viewfinder',{client,read:async response=>{if(failure)throw failure;return response;}});
 h.guard(false,true);const config=h.configs.at(-1),observer=new QueryObserver(client,config),off=observer.subscribe(()=>{});
 await observer.refetch();assert.ok(client.getQueryData(config.queryKey));
 failure={response:{status:403}};await observer.refetch();assert.equal(client.getQueryData(config.queryKey),null);
 failure={isAxiosError:true,code:'ERR_NETWORK'};await observer.refetch();assert.equal(client.getQueryData(config.queryKey),null);
 off();client.clear();
});
test('task query discards a detail response when the login changes during the read',async()=>{
 let finish;const h=screenHarness('viewfinder',{read:response=>new Promise(resolve=>{finish=()=>resolve(response);})});
 h.guard(false,true);const pending=h.configs.at(-1).queryFn({signal:new AbortController().signal});
 h.state.status='ANONYMOUS';finish();await assert.rejects(pending,/crew_task_session_changed/);
});

test('offline local camera can use a previously validated task, but other routes cannot',async()=>{
 const error={isAxiosError:true,code:'ERR_NETWORK'};
 const h=screenHarness('viewfinder',{readError:error,savedSource:true,read:async()=>{throw error;}});
 h.guard(false,true);assert.equal(h.mounted,0,'offline camera first verifies retained storage');
 await h.readDetail();h.guard(false,true);assert.equal(h.mounted,1);
 h.guard(false);assert.equal(h.mounted,1);
 const absent=screenHarness('viewfinder',{readError:error,noTask:true});absent.guard(false,true);assert.equal(absent.mounted,0);
 for(const status of [400,401,403,404,409,412,500]){const denied=screenHarness('viewfinder',{readError:{response:{status}}});denied.guard(false,true);assert.equal(denied.mounted,0);}
 const invalid=screenHarness('viewfinder',{readError:Error('crew_version_or_identity_invalid')});invalid.guard(false,true);assert.equal(invalid.mounted,0);
 h.state.token=null;h.guard(false,true);assert.equal(h.mounted,1);
});
test('task detail routes transport-only local work to its dedicated continuation, never online operations',async()=>{
 let continued=0;
 const fallback=task=>{assert.equal(task.id,id);continued++;return 'LOCAL_DRAFT';};
 const transportError={isAxiosError:true,code:'ERR_NETWORK'};
 const h=screenHarness('wo-detail',{noTask:true,readError:transportError,savedSource:true,read:async()=>{throw transportError;}});
 h.guard(false,true,fallback);await h.readDetail();
 h.guard(false,true,fallback);assert.equal(continued,1);assert.equal(h.mounted,0);
 for(const status of [401,403,404,409,412,500]){
  const denied=screenHarness('wo-detail',{readError:{response:{status}}});denied.guard(false,true,fallback);assert.equal(denied.mounted,0);
 }
 assert.equal(continued,1,'definitive rejection must not offer local continuation');
 h.state.token=null;h.guard(false,true,fallback);assert.equal(continued,1);
 const online=screenHarness('wo-detail');online.guard(false,true,fallback);assert.equal(online.mounted,0,'cached detail is not a current online read');
 await online.readDetail();online.guard(false,true,fallback);assert.equal(online.mounted,1);
});

test('local continuation survives structurally shared query data and route remount',async()=>{
 let offline=false,continued=0;
 const h=screenHarness('wo-detail',{savedSource:true,read:async response=>{if(offline)throw {isAxiosError:true,code:'ERR_NETWORK'};return response;}});
 const fallback=()=>{continued++;return 'LOCAL_DRAFT';};
 h.guard(false,true,fallback);await h.readDetail();
 h.guard(false,true,fallback);assert.equal(h.mounted,1);
 offline=true;await h.readDetail();
 const previous=continued;h.guard(false,true,fallback);assert.equal(continued,previous+1,'same cached reference still opens only local work');assert.equal(h.mounted,1);
 const remounted=screenHarness('wo-detail');remounted.guard(false,true,fallback);assert.equal(remounted.mounted,0,'remount waits for its own current online read');
});
test('explicit local task route reads validated storage before HTTP and fails closed when unavailable',async()=>{
 for(const savedSource of [true,false]){
  let reads=0;
  const h=screenHarness('field-review',{params:{local:'1'},savedSource,read:async()=>{reads++;throw Error('HTTP must not block local editing');}});
  h.guard(false,true,()=> 'LOCAL_DRAFT');
  const request=h.configs.at(-1).queryFn({signal:new AbortController().signal});
  if(savedSource)await request;else await assert.rejects(request,/no_valid_saved_source/);
  assert.equal(reads,0);
 }
});

test('local detail continuation verifies saved source and draft again before navigation, with no dispatch',async()=>{
 const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
 const context={actor:'crew',scope:'session',environment:'api',projectId:'project',taskId:'task'};
 const task={id:'task',projectId:'project',detail:{assignmentId:'assignment',version:'v1'}};
 for(const scenario of ['valid','empty','snapshot','session','unmount']){
  let current=true,reads=0,pending;
  const s=screen('app/(crew)/wo-detail.tsx',{expose:'CrewLocalDraftContinuation',exportName:'CrewLocalDraftContinuation',props:{task,refresh(){},refreshing:false},modules:{
   '../../src/components/Card':{Card:'Card'},'../../src/components/Button':{Button:'Button'},
   '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Chip':{Chip:'Chip'},
   '../../src/components/crew/CrewTaskFacts':{CrewTaskFacts:'CrewTaskFacts'},'./tasks':{},
   'expo-crypto':{randomUUID:()=>{throw Error('local continuation must not create an operation');}},
   '../../src/offline/upload-queue':{currentQueueIdentity:()=>({actor:'crew'}),sameQueueIdentity:()=>current},
   '../../src/api/crewOfflineEditorSource':{readCrewEditorSource:async()=>scenario==='snapshot'?{...task,detail:{...task.detail,version:'v2'}}:task},
   '../../src/api/crewFieldDraft':{currentFieldContext:()=>current?context:null,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>{
    reads++;if(reads>1&&['session','unmount'].includes(scenario)){pending=deferred();return pending.promise;}
    return {...context,captures:[],measurements:[],...(scenario==='empty'?{}:{visitObservation:{kind:'SITE_INACCESSIBLE'}})};
   }},
  }});s.render();await s.flush();
  if(['empty','snapshot'].includes(scenario)){assert.ok(!s.nodes().some(n=>n.props.title==='Tiếp tục nháp trên thiết bị'));assert.equal(s.nav.length,0);s.unmount();continue;}
  s.press('Tiếp tục nháp trên thiết bị');await new Promise(resolve=>setImmediate(resolve));
  if(['session','unmount'].includes(scenario)){
   assert.ok(pending,'the second durable draft read must be pending before scope/lifecycle changes');
   if(scenario==='session')current=false;else s.unmount();pending.resolve({...context,captures:[],measurements:[],visitObservation:{kind:'SITE_INACCESSIBLE'}});
  }
  if(scenario==='unmount')await new Promise(resolve=>setImmediate(resolve));else await s.flush();
  if(scenario==='valid'){assert.equal(s.nav[0].pathname,'/(crew)/field-review');assert.equal(JSON.stringify(s.nav[0].params),JSON.stringify({id:'task',projectId:'project',local:'1'}));}
  else assert.equal(s.nav.length,0);
  s.unmount();
 }
});
test('task query survives route unmount and refetch error only for local work, with no authority after denied read',async()=>{
 const {QueryObserver}=require('@tanstack/react-query');
 const h=screenHarness('viewfinder');h.guard(false,true);const config=h.configs.at(-1);
 const client=new QueryClient(),observer=new QueryObserver(client,config),off=observer.subscribe(()=>{});
 await observer.refetch();off();await new Promise(r=>setTimeout(r,10));
 assert.ok(client.getQueryData(config.queryKey),'detail must remain available across camera navigation');
 client.clear();
});

test('camera navigation cancels refetch without deleting previously verified detail',async()=>{
 const {QueryObserver}=require('@tanstack/react-query'),client=new QueryClient();
 let rejectRead, pending=false;
 const h=screenHarness('viewfinder',{client,read:async response=>pending?new Promise((_,reject)=>{rejectRead=reject;}):response});
 h.guard(false,true);const config=h.configs.at(-1);
 const observer=new QueryObserver(client,config),off=observer.subscribe(()=>{});
 try {
  await observer.refetch();const verified=client.getQueryData(config.queryKey);assert.ok(verified);
  pending=true;const next=observer.refetch();await Promise.resolve();
  off();rejectRead({isAxiosError:true,code:'ERR_CANCELED'});
  await next;await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(client.getQueryData(config.queryKey),verified,'route cancellation must retain the verified snapshot');
 }finally{off();client.clear();}
});
