const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
function mount(options={}){
 const context={actor:'crew',scope:'session',environment:'sandbox',projectId:'project',taskId:'task'};
 let reads=0,writes=0,submissions=0;
 const task={id:'task',projectId:'project',mode:'CONDITIONAL_FT',status:'InProgress',requiredMeasurementType:1,version:'version',assignmentId:'assignment',repairContext:{packageId:'package',itemId:'item',bindingId:'binding',itemVersion:'rowversion'}};
 const measurement={sampleId:'sample',type:'DepressionDepth',dimension:'LENGTH',unit:'mm',value:23,state:'KNOWN',instrument:'',method:'',locationReason:'Chưa có GPS',...options.measurement};
 let draft={measurements:[measurement],captures:[],locationProof:null,...options.draft};
 const s=screen('app/(crew)/field-review.tsx',{
 expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',props:{task:{id:'task',projectId:'project',task_mode:'CONDITIONAL_FT',detail:task,etag:'version'}},
 params:options.params??{},
 modules:{
  'react-native-safe-area-context':{SafeAreaProvider:'SafeAreaProvider'},'expo-crypto':{randomUUID:()=> 'sample'},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
  './tasks':{useCrewIdentity:()=>({user:{id:'crew'},scope:context.scope}),TASK_MODE_CHIP:{CONDITIONAL_FT:{label:'Sửa nhanh'}}},
  '../../src/api/crewFastTrackEligibility':{readAssignedFastTrackEligibility:async()=>{reads++;}},
  '../../src/api/crewApi':{fieldCapabilityBlock:()=>options.block??null,validateCrewTaskDetail(){},getFieldInspectionTaskDetailReal:async()=>({data:task,etag:'version'})},
  '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:()=>false,currentFieldContext:()=>context,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>structuredClone(draft),measurementTemplate:()=>measurement,fieldDraftPending:()=>false,fieldErrorMessage:e=>e.message,saveFieldMeasurements:async(_ctx,measurements)=>{writes++;draft={...draft,measurements:structuredClone(measurements)};return structuredClone(draft);},uploadAndSubmitFieldDraft:async saved=>{submissions++;return saved;}},
 }});
 const messages=()=>JSON.stringify(s.nodes().map(x=>x.props.children));
 return {s,messages,reads:()=>reads,writes:()=>writes,saved:()=>structuredClone(draft),submissions:()=>submissions};
}
const send='Gửi hồ sơ đo kiểm sau sửa';
const grouped='Bổ sung dụng cụ và phương pháp đo.';
test('Fast Track editor opens without checklist, warnings or an eager eligibility read',async()=>{
 const h=mount();h.s.render();await h.s.flush();
 assert.doesNotMatch(h.messages(),/Nháp còn thiếu gì|Bổ sung dụng cụ/);
 assert.equal(h.reads(),0);
 assert.ok(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Chỉnh số đo'&&!n.props.disabled));h.s.unmount();
});
test('Fast Track field submit groups missing inputs, opens the sample and clears the warning as it is fixed',async()=>{
 const h=mount({draft:{repairClaim:{}}});h.s.render();await h.s.flush();
 assert.ok(h.s.nodes().some(n=>n.props.title===send&&!n.props.disabled));
 assert.ok(!h.messages().includes(grouped));
 h.s.press(send);await h.s.flush();
 assert.ok(h.messages().includes(grouped));
 h.s.press('Mở số đo');h.s.render();
 assert.ok(h.s.nodes().some(n=>n.type==='InputField'&&n.props.label==='Giá trị đo thực'&&n.props.value==='23'));
 h.s.input('Dụng cụ đo thực tế','Thước');h.s.input('Phương pháp đo thực tế','Đo trực tiếp');
 assert.ok(!h.messages().includes(grouped));
 assert.ok(h.s.nodes().some(n=>n.props.title==='Mở ảnh bằng chứng'));
 await h.s.flush();
 assert.equal(h.writes(),1);assert.equal(h.saved().measurements[0].method,'Đo trực tiếp');
 assert.equal(h.submissions(),0);h.s.unmount();
});
test('Fast Track field submit retains UNKNOWN with a reason and points to missing photos',async()=>{
 const h=mount({draft:{repairClaim:{}},measurement:{value:null,state:'UNKNOWN',unknownReason:'Nước che',instrument:'Thước',method:'Đo trực tiếp'}});
 h.s.render();await h.s.flush();h.s.press(send);await h.s.flush();
 assert.ok(h.messages().includes('Thêm ảnh bằng chứng.'));
 assert.doesNotMatch(h.messages(),/ghi lý do chưa đo|chưa xác định giá trị; giữ nguyên/);
 h.s.press('Mở ảnh bằng chứng');h.s.render();
 // The evidence modal now owns its safe-area wrapper; inspect its actual header.
 assert.ok(h.s.nodes().some(n=>n.type?.name==='FieldEvidenceScreen'&&n.props.header?.props.children?.some(child=>child?.type==='AppHeader'&&child.props.subtitle==='Ảnh bằng chứng')));
 assert.equal(h.writes(),0);assert.equal(h.submissions(),0);h.s.unmount();
});
test('Fast Track field submit stays disabled when the existing guard blocks',async()=>{
 const h=mount({draft:{repairClaim:{}},block:'Không có quyền gửi'});h.s.render();await h.s.flush();
 assert.ok(h.s.nodes().some(n=>n.props.title===send&&n.props.disabled));
 h.s.press(send);await h.s.flush();
 assert.ok(!h.messages().includes(grouped));
 assert.equal(h.writes(),0);assert.equal(h.submissions(),0);h.s.unmount();
});
test('a link from the assessment action opens its existing measurement editor with live feedback',async()=>{
 const h=mount({params:{section:'measurements',sampleId:'sample',validation:'assessment'}});
 h.s.render();await h.s.flush();assert.ok(h.messages().includes(grouped));
 h.s.input('Dụng cụ đo thực tế','Thước');h.s.input('Phương pháp đo thực tế','Đo trực tiếp');
 await h.s.flush();assert.ok(!h.messages().includes(grouped));
 assert.equal(h.writes(),1);assert.equal(h.saved().measurements[0].instrument,'Thước');
 assert.equal(h.submissions(),0);h.s.unmount();
});
