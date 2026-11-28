const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const policy={policyState:'CONFIGURED',policyRevisionId:'revision',policyContentHash:'hash',missingReasons:['ASSESSMENT_REQUIRED'],rules:[{code:'DepressionDepth',unit:'cm',minimum:0,maximum:10}]};
function mount(options={}){
 let context={actor:'crew',scope:'session',environment:'sandbox',projectId:'project',taskId:'task'};
 let reads=0,writes=0,focus,cleanup;
 const task={id:'task',projectId:'project',mode:'CONDITIONAL_FT',status:'InProgress',requiredMeasurementType:1,version:'version',assignmentId:'assignment',repairContext:{packageId:'package',itemId:'item',bindingId:'binding',itemVersion:'rowversion'}};
 const measurement={sampleId:'sample',type:'DepressionDepth',dimension:'LENGTH',unit:'mm',value:23,state:'KNOWN',instrument:'',method:'',locationReason:''};
 const draft={measurements:[measurement],captures:[],locationProof:null};
 const s=screen('app/(crew)/field-review.tsx',{
 expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',props:{task:{id:'task',projectId:'project',task_mode:'CONDITIONAL_FT',detail:task,etag:'version'}},
 moduleFactories:{'expo-router':({react})=>({useLocalSearchParams:()=>({}),useRouter:()=>({}),useFocusEffect:fn=>{focus=fn;react.useEffect(()=>{cleanup=fn();return()=>cleanup?.();},[fn]);}})},
 modules:{
  'react-native-safe-area-context':{SafeAreaProvider:'SafeAreaProvider'},'expo-crypto':{randomUUID:()=> 'sample'},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
  './tasks':{useCrewIdentity:()=>({user:{id:'crew'},scope:context.scope}),TASK_MODE_CHIP:{CONDITIONAL_FT:{label:'Sửa nhanh'}}},
  '../../src/offline/upload-queue':{currentQueueIdentity:()=>({...context,role:'REPAIR_CREW',partition:'crew'})},
  '../../src/api/crewFastTrackEligibility':{readAssignedFastTrackEligibility:async()=>{reads++;return options.read?options.read(task):{task,eligibility:policy};}},
  '../../src/api/crewApi':{fieldCapabilityBlock:()=>null,validateCrewTaskDetail(){},getFieldInspectionTaskDetailReal:async()=>({data:task,etag:'version'})},
  '../../src/api/crewFieldDraft':{currentFieldContext:()=>context,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>structuredClone(draft),measurementTemplate:()=>measurement,fieldDraftPending:()=>false,fieldErrorMessage:e=>e.message,saveFieldMeasurements:async()=>{writes++;return structuredClone(draft);}},
 }});
 const checklist=()=>s.nodes().find(n=>n.type==='FastTrackDraftChecklist');
 const messages=()=>checklist()?.props.issues.map(x=>x.message).join(' ')??'';
 return {s,task,draft,checklist,messages,reads:()=>reads,writes:()=>writes,switchSession:()=>context={...context,scope:'other'},blur:()=>cleanup?.(),refocus:async()=>{cleanup?.();cleanup=focus();await s.flush();}};
}
test('editor uses assigned policy in the live multi-issue checklist and opens the right measurement',async()=>{
 const h=mount();h.s.render();await h.s.flush();
 assert.match(h.messages(),/chính sách dùng cm, đang nhập mm/);
 for(const part of ['dụng cụ','phương pháp','tọa độ','vị trí','Chụp ảnh'])assert.ok(h.messages().includes(part),part);
 const issue=h.checklist().props.issues.find(x=>x.message.includes('chính sách dùng'));
 h.checklist().props.onOpen(issue);h.s.render();
 assert.ok(h.s.nodes().some(n=>n.type==='InputField'&&n.props.label==='Giá trị đo thực'&&n.props.value==='23'));
 h.s.press('cm');h.s.render();assert.match(h.messages(),/ngoài khoảng 0–10 cm/);assert.doesNotMatch(h.messages(),/đang nhập mm/);
 h.s.input('Giá trị đo thực','2');assert.doesNotMatch(h.messages(),/ngoài khoảng/);assert.match(h.messages(),/dụng cụ/);
 assert.equal(h.reads(),1);assert.equal(h.writes(),0);assert.equal(h.draft.measurements[0].value,23);h.s.unmount();
});
test('policy failure leaves a truthful warning and ordinary draft controls available',async()=>{
 const h=mount({read:async()=>{throw Error('offline');}});h.s.render();await h.s.flush();
 assert.match(JSON.stringify(h.s.nodes().map(n=>n.props.children)),/Chưa đối chiếu được chính sách/);
 assert.doesNotMatch(h.messages(),/chính sách dùng|ngoài khoảng/);
 assert.ok(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Chỉnh số đo'&&!n.props.disabled));h.s.unmount();
});
test('policy from another task version or binding is discarded',async()=>{
 for(const change of [t=>({...t,version:'changed'}),t=>({...t,repairContext:{...t.repairContext,bindingId:'other'}})]){
  const h=mount({read:async t=>({task:change(t),eligibility:policy})});h.s.render();await h.s.flush();
  assert.doesNotMatch(h.messages(),/chính sách dùng/);assert.match(JSON.stringify(h.s.nodes().map(n=>n.props.children)),/Chưa đối chiếu/);h.s.unmount();
 }
});
test('late policy results after session change or blur cannot publish warnings',async()=>{
 for(const mode of ['session','blur']){
  const d=deferred();let calls=0;const h=mount({read:t=>++calls===1?d.promise.then(()=>({task:t,eligibility:policy})):Promise.reject(Error('new session read unavailable'))});h.s.render();await h.s.flush();
  if(mode==='session')h.switchSession();else h.blur();d.resolve();await h.s.flush();
  assert.doesNotMatch(h.messages(),/chính sách dùng/);assert.equal(h.writes(),0);h.s.unmount();
 }
});
test('refresh replaces policy and never retains a previous successful result on failure',async()=>{
 let fail=false;const h=mount({read:async task=>{if(fail)throw Error('offline');return {task,eligibility:policy};}});
 h.s.render();await h.s.flush();assert.match(h.messages(),/chính sách dùng/);fail=true;await h.refocus();
 assert.doesNotMatch(h.messages(),/chính sách dùng/);assert.equal(h.reads(),2);h.s.unmount();
});
