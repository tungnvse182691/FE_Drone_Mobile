const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
const mod={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/utils/crew-field-supplement.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:mod,exports:mod.exports});
const reason=mod.exports.currentFieldSupplementReason;
const task={id:'task',status:'SupplementRequired',assignmentId:'assignment',latestSubmissionId:'submission'};
const submission={id:'submission',taskId:'task',serverReceivedAt:'2026-11-28T06:57:54Z'};
const event={assignmentId:'assignment',kind:'SUPPLEMENT',reason:' Add one photo ',occurredAt:'2026-11-28T06:59:16Z'};
test('current FIELD supplement reason uses the matching assignment after the latest submission',()=>{
 assert.equal(reason(task,submission,{events:[event]}),'Add one photo');
 assert.equal(reason(task,submission,{events:[{...event,occurredAt:'2026-11-27T00:00:00Z'},event]}),'Add one photo');
});
test('old, unrelated, ambiguous or superseded reasons are not shown as the current request',()=>{
 for(const events of [[{...event,assignmentId:'other'}],[{...event,occurredAt:submission.serverReceivedAt}],[{...event,reason:null}],[{...event,reason:' '}],
   [event,{...event,kind:'SUBMITTED',occurredAt:'2026-11-28T07:00:00Z'}],[event,{...event,kind:'REVIEWED'}],[]])
  assert.equal(reason(task,submission,{events}),null);
});
test('a different task, submission, state or repair review cannot reuse a FIELD request',()=>{
 for(const changed of [{...task,status:'Submitted'},{...task,assignmentId:null},{...task,latestSubmissionId:'other'},{...task,id:'other'},{...task,repairContext:{}}])
  assert.equal(reason(changed,submission,{events:[event]}),null);
 assert.equal(reason(task,null,{events:[event]}),null);
 assert.equal(reason(task,{...submission,serverReceivedAt:'invalid'},{events:[event]}),null);
});

// Executes the shipped screen load effects; HTTP/native are verified separately.
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
function mount(options={}){
 let context={actor:'crew',scope:'session',environment:'sandbox',projectId:'project',taskId:'task'},cleanup,focus,reads=0;
 const detail={...task,projectId:'project',mode:'MEASURE_ONLY',version:'version',requiredMeasurementType:1};
 const s=screen('app/(crew)/field-review.tsx',{
  expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',props:{task:{id:'task',projectId:'project',task_mode:'MEASURE_ONLY',detail,etag:'version'}},
  moduleFactories:{'expo-router':({react})=>({useLocalSearchParams:()=>({}),useRouter:()=>({}),useFocusEffect:fn=>{focus=fn;react.useEffect(()=>{cleanup=fn();return()=>cleanup?.();},[fn]);}})},
  modules:{'react-native-safe-area-context':{SafeAreaProvider:'SafeAreaProvider'},'expo-crypto':{randomUUID:()=> 'sample'},
   '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
   './tasks':{useCrewIdentity:()=>({user:{id:'crew'},scope:context.scope}),TASK_MODE_CHIP:{MEASURE_ONLY:{label:'Đo kiểm'}}},
   '../../src/api/crewApi':{fieldCapabilityBlock:()=>null,validateCrewTaskDetail(){},getFieldInspectionTaskDetailReal:async()=>({data:options.taskRead?options.taskRead(++reads,detail):detail,etag:'version'}),getFieldSubmissionDetailReal:async()=>({data:{...submission,measurements:[],evidence:[]}}),getFieldTaskHistoryReal:async()=>options.history?options.history():{events:[event]}},
   '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:()=>false,currentFieldContext:()=>context,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>null,measurementTemplate:()=>null,fieldDraftPending:()=>false,fieldErrorMessage:e=>e.message},
  }});
 const text=()=>JSON.stringify(s.nodes().map(n=>n.props.children));
 return {s,text,blur:()=>cleanup?.(),switchSession:()=>context={...context,scope:'other'},refocus:async()=>{cleanup?.();cleanup=focus();await s.flush();}};
}
test('FIELD editor shows the current PM reason and clears it when refresh fails',async()=>{
 let fail=false;const h=mount({history:async()=>{if(fail)throw Error('offline');return {events:[event]};}});
 h.s.render();await h.s.flush();assert.match(h.text(),/Add one photo/);
 fail=true;await h.refocus();assert.doesNotMatch(h.text(),/Add one photo/);h.s.unmount();
});
test('late FIELD history after blur/session change or changed task cannot publish a stale request',async()=>{
 for(const mode of ['blur','session','version','assignment','submission']){
  const pending=deferred();const h=mount({history:()=>pending.promise,taskRead:(n,t)=>n===1?t:mode==='version'?{...t,version:'new'}:mode==='assignment'?{...t,assignmentId:'other'}:mode==='submission'?{...t,latestSubmissionId:'other'}:t});
  h.s.render();await h.s.flush();if(mode==='blur')h.blur();if(mode==='session')h.switchSession();
  pending.resolve({events:[event]});await h.s.flush();assert.doesNotMatch(h.text(),/Add one photo/);h.s.unmount();
 }
});
