const {test}=require('node:test');
const assert=require('node:assert/strict');
const {screen}=require('./helpers/roadfe-screen.cjs');
const {contract}=require('./helpers/fast-track-p1.cjs');
function mount(options={}){
 const context={actor:'crew',scope:'session',environment:'sandbox',projectId:'project',taskId:'task'};
 let reads=0,writes=0,submissions=0,taskReads=0,localReads=0;
 const task={id:'task',projectId:'project',mode:'CONDITIONAL_FT',status:'InProgress',requiredMeasurementType:1,version:'version',assignmentId:'assignment',repairContext:{packageId:'package',itemId:'item',bindingId:'binding',itemVersion:'rowversion'}};
 const measurement={sampleId:'sample',type:'DepressionDepth',dimension:'LENGTH',unit:'mm',value:23,state:'KNOWN',instrument:'',method:'',locationReason:'Chưa có GPS',...options.measurement};
 let draft={measurements:[measurement],captures:[],locationProof:null,...options.draft};
 let nextId=0;
 const s=screen('app/(crew)/field-review.tsx',{
 expose:'CrewFieldReviewScreenContent',exportName:'CrewFieldReviewScreenContent',props:{task:{id:'task',projectId:'project',task_mode:'CONDITIONAL_FT',detail:task,etag:'version'}},
 params:options.params??{},
 modules:{
  'react-native-safe-area-context':{SafeAreaProvider:'SafeAreaProvider'},'expo-crypto':{randomUUID:()=>`new-${++nextId}`},
  '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
  './tasks':{useCrewIdentity:()=>({user:{id:'crew'},scope:context.scope}),TASK_MODE_CHIP:{CONDITIONAL_FT:{label:'Sửa nhanh'}}},
  '../../src/api/crewFastTrackEligibility':{readAssignedFastTrackEligibility:async()=>{reads++;}},
  '../../src/api/crewApi':{fieldCapabilityBlock:()=>options.block??null,validateCrewTaskDetail(){},getFieldInspectionTaskDetailReal:async()=>{taskReads++;return {data:task,etag:'version'};}},
  ...(options.offlineRules?{
    '../../src/offline/upload-queue':{currentQueueIdentity:()=>({...context,role:'REPAIR_CREW'}),sameQueueIdentity:()=>true},
    '../../src/api/crewOfflineField':{readOfflineCrewTask:async()=>{localReads++;return {snapshot:{taskVersion:'version',assignmentId:options.snapshotAssignment??'assignment'}};}},
    '../../src/api/crewFastTrackP1Contract':{...contract,fastTrackP1MeasurementRules:()=>options.offlineRules},
    '../../src/components/crew/CrewFastTrackMeasurementGuide':{useFastTrackMeasurementPolicy:(_p,_t,enabled)=>{
      if(enabled)reads++;
      return {view:null,state:'error',read:async()=>{reads++;}};
    },verifiedMeasurementPolicyRules:()=>null},
  }:{}),
  '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:()=>false,currentFieldContext:()=>context,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>structuredClone(draft),measurementTemplate:(type,sampleId,unit)=>{
    const defaults=type===1?{type:'DepressionDepth',dimension:'LENGTH',unit:unit??'cm'}:
      type===4?{type:'Area',dimension:'AREA',unit:'m²'}:null;
    return defaults&&{...defaults,sampleId,value:null,state:'UNKNOWN',unknownReason:'Chưa đo tại hiện trường',instrument:'',method:'',locationReason:'Chưa có GPS'};
  },fieldDraftPending:()=>false,fieldErrorMessage:e=>e.message,saveFieldMeasurements:async(_ctx,measurements)=>{writes++;draft={...draft,measurements:structuredClone(measurements)};return structuredClone(draft);},uploadAndSubmitFieldDraft:async saved=>{submissions++;return saved;}},
 }});
 const messages=()=>JSON.stringify(s.nodes().map(x=>x.props.children));
 return {s,messages,reads:()=>reads,writes:()=>writes,saved:()=>structuredClone(draft),submissions:()=>submissions,taskReads:()=>taskReads,localReads:()=>localReads};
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

const signedParams={signed:'1',local:'1',section:'measurements',sampleId:'sample'};
const offlineRules=[{code:'DepressionDepth',unit:'mm',minimum:1,maximum:10}];
test('signed Fast Track shows the saved threshold and wrong unit without changing the draft or fetching HTTP',async()=>{
 const h=mount({params:signedParams,offlineRules,measurement:{unit:'cm',value:3}});
 h.s.render();await h.s.flush();
 assert.match(h.messages(),/1–10 mm/);
 assert.match(h.messages(),/Tiêu chí yêu cầu đơn vị mm/);
 assert.equal(h.localReads(),1);
 assert.equal(h.reads()+h.taskReads()+h.writes(),0);
 assert.equal(h.saved().measurements[0].unit,'cm');
 assert.equal(h.saved().measurements[0].value,3);
 h.s.unmount();
});

test('signed Fast Track does not show thresholds for a different assignment and retains the draft',async()=>{
 const h=mount({params:signedParams,offlineRules,snapshotAssignment:'other'});
 h.s.render();await h.s.flush();
 assert.match(h.messages(),/Chưa đọc được tiêu chí sửa nhanh từ nhiệm vụ đã tải/);
 assert.doesNotMatch(h.messages(),/1–10 mm/);
 assert.equal(h.reads()+h.taskReads()+h.writes(),0);
 assert.ok(h.s.nodes().some(n=>n.type==='InputField'&&n.props.label==='Giá trị đo thực'&&n.props.value==='23'));
 h.s.unmount();
});

test('signed Fast Track adds a missing required measure from its row without duplicating it or fetching',async()=>{
 const h=mount({params:signedParams,offlineRules:[...offlineRules,{code:'Area',unit:'m²',minimum:0,maximum:5}]});
 h.s.render();await h.s.flush();
 const add=()=>h.s.nodes().find(n=>n.props.accessibilityLabel==='Nhập diện tích hư hại');
 assert.match(add().props.accessibilityHint,/0–5 m²/);
 assert.doesNotMatch(h.messages(),/Số đo cần thực hiện/);
 add().props.onPress();h.s.render();await h.s.flush();
 assert.equal(add(),undefined);
 assert.equal(h.s.nodes().filter(n=>n.props.accessibilityLabel==='Sửa Diện tích hư hại').length,1);
 assert.equal(h.saved().measurements.find(m=>m.type==='Area').unit,'m²');
 assert.equal(h.reads()+h.taskReads()+h.submissions(),0);
 h.s.unmount();
});

test('signed Fast Track tells the crew how to unlock units without reinterpreting the entered value',async()=>{
 const h=mount({params:signedParams,offlineRules,measurement:{unit:'cm',value:3,instrument:'Thước',method:'Đo trực tiếp'}});
 h.s.render();await h.s.flush();
 const mm=()=>h.s.nodes().find(n=>n.type==='Button'&&n.props.title==='mm');
 assert.equal(mm().props.disabled,true);
 assert.match(h.messages(),/Xóa giá trị để đổi đơn vị/);
 mm().props.onPress();
 assert.equal(h.saved().measurements[0].unit,'cm');
 h.s.input('Giá trị đo thực','');await h.s.flush();
 assert.equal(mm().props.disabled,false);
 assert.doesNotMatch(h.messages(),/Xóa giá trị để đổi đơn vị/);
 mm().props.onPress();h.s.render();await h.s.flush();
 assert.equal(h.saved().measurements[0].value,null);
 h.s.input('Giá trị đo thực','6');await h.s.flush();
 assert.equal(h.saved().measurements[0].unit,'mm');
 assert.equal(h.saved().measurements[0].value,6);
 assert.equal(h.reads()+h.taskReads()+h.submissions(),0);
 h.s.unmount();
});
