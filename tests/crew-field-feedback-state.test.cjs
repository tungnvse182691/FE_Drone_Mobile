const {test}=require('node:test'),assert=require('node:assert/strict');
const {screen,deferred}=require('./helpers/roadfe-screen.cjs');
const fs=require('node:fs'),vm=require('node:vm');
const visitScope={require,setTimeout,clearTimeout,Uint8Array,AbortController,URL};
vm.runInNewContext(fs.readFileSync('tests/t05b.test.cjs','utf8').split("test('T05B FIELD")[0]+";globalThis.visit=load('src/api/crewFieldDraft.ts');",visitScope);
function mountedNotice(){
 const props={model:{tone:'success',title:'Đã cập nhật',summary:'Ảnh đã xác minh. Hồ sơ chưa gửi.',detail:''},revision:0,expanded:false,onToggle(){}};
 const s=screen('app/(crew)/field-review.tsx',{expose:'FieldNotice',exportName:'FieldNotice',props,
  modules:{'expo-crypto':{},'./tasks':{},'../../src/components/AppHeader':{},'../../src/components/Card':{},'../../src/components/Chip':{},'../../src/components/Toast':{},'../../src/api/crewApi':{},'../../src/api/crewFieldDraft':{},'../../src/api/crewRepairWorkflow':{},'../../src/api/crewRepairDraft':{},
   'react-native':{View:'View',Text:'Text',ScrollView:'ScrollView',StyleSheet:{create:o=>o},PanResponder:{create:handlers=>({panHandlers:handlers})}}}});
 s.render();return {s,props,gesture:()=>s.nodes().find(n=>n.props.onMoveShouldSetPanResponder)};
}
test('FIELD notice dismisses with either horizontal swipe and shows a new notice',()=>{
 for(const dx of [-80,80]){
  const h=mountedNotice(),g=h.gesture();assert.ok(g,'notice supports swipe');
  assert.equal(g.props.onMoveShouldSetPanResponder(null,{dx,dy:3}),true);
  g.props.onPanResponderRelease(null,{dx,dy:3});h.s.render();assert.equal(h.s.nodes().length,0);
  h.props.model={...h.props.model,summary:'Thông báo mới'};h.s.render();assert.ok(h.gesture());h.s.unmount();
 }
});
test('FIELD notice keeps vertical scroll, short gestures and interrupted gestures',()=>{
 const h=mountedNotice(),g=h.gesture();assert.ok(g,'notice supports swipe');
 for(const movement of [{dx:8,dy:2},{dx:30,dy:70},{dx:15,dy:15}])assert.equal(g.props.onMoveShouldSetPanResponder(null,movement),false);
 for(const movement of [{dx:35,dy:0},{dx:80,dy:90}]){g.props.onPanResponderRelease(null,movement);h.s.render();assert.ok(h.gesture());}
 g.props.onPanResponderTerminate?.();h.s.render();assert.ok(h.gesture());h.s.unmount();
});
test('FIELD notice has an accessible close button without changing its result model',()=>{
 const h=mountedNotice(),original=structuredClone(h.props.model);
 const close=h.s.nodes().find(n=>n.props.accessibilityLabel==='Đóng thông báo');assert.ok(close);
 close.props.onPress();h.s.render();assert.equal(h.s.nodes().length,0);assert.deepEqual(h.props.model,original);h.s.unmount();
});
test('FIELD notice reappears for a new event even when its message is identical',()=>{
 const h=mountedNotice();h.gesture().props.onPanResponderRelease(null,{dx:80,dy:0});h.s.render();assert.equal(h.s.nodes().length,0);
 h.props.revision++;h.s.render();assert.ok(h.gesture());h.s.unmount();
});
async function mounted(options={}){
 const context={actor:'crew',scope:'session',environment:'test',projectId:'project',taskId:'task'};
 const navigation=[];
 let focus,cleanup,failSave=false,waitSave=null,submitted=false,detailReads=0,readError=null,uploads=0,currentContext=context;
 const writes=[];
 let draft={repairClaim:options.repairClaim,measurements:[{sampleId:'sample',type:'DepressionDepth',dimension:'LENGTH',unit:'cm',value:5,state:'KNOWN',instrument:'Thước',method:'Đo trực tiếp',locationReason:'Chưa lấy được GPS'}],captures:options.captures??(options.emptyCaptures?[]:[{id:'photo',parts:[],size:3,uri:'file://photo'}]),command:null,...options.draft};
 const s=screen('app/(crew)/field-review.tsx',{
 expose:'CrewFieldReviewScreenContent,safeFieldErrorDetail',exportName:'CrewFieldReviewScreenContent',
 props:{task:{id:'task',projectId:'project',task_mode:'MEASURE_ONLY',detail:{status:'InProgress',mode:'MEASURE_ONLY',requiredMeasurementType:1},etag:'version'}},
 moduleFactories:{'expo-router':({react})=>({useLocalSearchParams:()=>({...options.signed?{signed:'1'}:{},...options.supplement?{supplement:'1'}:{},...options.section?{section:options.section}:{}}),useRouter:()=>({push:p=>{navigation.push(p);cleanup?.();}}),useFocusEffect:fn=>{focus=fn;react.useEffect(()=>{cleanup=fn();return()=>cleanup?.();},[fn]);}})},
 modules:{
 'expo-crypto':{randomUUID:()=> 'sample'},
 '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},'../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
 './tasks':{useCrewIdentity:()=>({user:{id:'crew'},scope:'session'}),TASK_MODE_CHIP:{MEASURE_ONLY:{label:'Chỉ đo kiểm'}}},
 '../../src/api/crewApi':{crewLocalReadUnavailable:e=>e?.code==='ERR_NETWORK'&&!e.response,fieldCapabilityBlock:(_t,_e,_a,action)=>action==='submit'?options.submitBlock??null:null,validateCrewTaskDetail(){},getFieldInspectionTaskDetailReal:async()=>{detailReads++;if(readError)throw readError;return {data:{status:options.completed?'Completed':submitted?'Submitted':options.previous?'SupplementRequired':'InProgress',mode:options.mode??(options.normal?'NORMAL':'MEASURE_ONLY'),purpose:options.purpose,repairContext:options.repairContext,requiredMeasurementType:1,latestSubmissionId:submitted?'receipt':options.previous?'parent':null},etag:'version'};},getFieldSubmissionDetailReal:async()=>({data:{id:submitted?'receipt':'parent',taskId:'task',visitObservation:draft.visitObservation,readiness:options.incomplete||draft.visitObservation?'INCOMPLETE':'READY',missingReasons:draft.visitObservation?[draft.visitObservation.outcome]:options.incomplete?['AFTER_ATTEMPT_BINDING_UNAVAILABLE']:[],measurements:draft.measurements,evidence:options.previous?[{fileId:'retained-file',captureOriginId:'old-photo',purpose:'MEASUREMENT'}]:[]}})},
 '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:visitScope.visit.fieldVisitObservationAllowed,validateFieldVisitObservation:visitScope.visit.validateFieldVisitObservation,currentFieldContext:()=>currentContext,openFieldRuntime:async()=>({}),loadFieldDraft:async()=>structuredClone(draft),measurementTemplate:()=>draft.measurements[0],fieldDraftPending:d=>d.command?.phase==='pending',fieldErrorMessage:e=>e.message,
 saveFieldMeasurements:async(c,measurements,proof,visitObservation)=>{writes.push(structuredClone(measurements));if(waitSave)await waitSave.promise;if(failSave)throw Error('Lưu chưa thành công');if((options.visitTest||options.persistMeasurements)&&currentContext.scope===c.scope)draft={...draft,measurements:structuredClone(measurements),locationProof:proof,visitObservation:structuredClone(visitObservation)};return structuredClone(draft);},acknowledgeFieldResult:async()=>({...draft,command:null}),
 uploadFieldCapture:async(d,index,r,onProgress)=>{uploads++;draft.captures[index]={...draft.captures[index],upload:{id:'upload-'+index,status:'UPLOADING'}};onProgress?.(structuredClone(draft),37);await options.onUpload?.(index);draft.captures[index]={...draft.captures[index],verified:true,upload:{id:'upload-'+index,status:'VERIFIED',fileId:'verified-file-'+index}};onProgress?.(structuredClone(draft));return structuredClone(draft);},
 cancelFieldUpload:async(d,index)=>{draft.captures[index]={...draft.captures[index],cancelState:'BLOCKED',verified:true,upload:{id:'upload-'+index,status:'VERIFIED',fileId:'verified-file-'+index}};return structuredClone(draft);},
 uploadAndSubmitFieldDraft:async(d,r,onProgress)=>{
  if(options.transfer){
   draft.captures[0]={...draft.captures[0],upload:{status:'UPLOADING',partSizeBytes:3}};
   onProgress(structuredClone(draft),'photo',37);await options.transfer.promise;
   draft.captures[0]={...draft.captures[0],completed:true,parts:[{partNumber:1}],upload:{status:'VERIFYING',partSizeBytes:3}};
   onProgress(structuredClone(draft),'photo');await options.verification.promise;
  }
  submitted=true;draft={...draft,command:{phase:'confirmed'},result:{id:'receipt',taskId:'task',readiness:'READY'}};return structuredClone(draft);
 },
 },
 }});
 s.render();await s.flush();
 return {s,navigation,writes,uploads:()=>uploads,submitted:()=>submitted,saved:()=>structuredClone(draft),switchSession:()=>currentContext={...context,scope:'new-session'},detailReads:()=>detailReads,blur:()=>{cleanup?.();s.render();},setReadError:e=>readError=e,focus:async()=>{cleanup=focus();await s.flush();},setFailure:v=>failSave=v,setWait:d=>waitSave=d,setCommand:c=>draft.command=c,
 submit:()=>s.nodes().find(n=>n.type==='Button'&&n.props.title==='Gửi hồ sơ đo kiểm'),notice:()=>s.nodes().find(n=>typeof n.type==='function'&&n.type.name==='FieldNotice')};
}

function evidenceModal(h){return h.s.nodes().find(n=>n.type==='Modal'&&n.props.visible&&n.props.presentationStyle==='fullScreen');}
function measurementHeader(h){return h.s.nodes().find(n=>n.type==='AppHeader'&&n.props.subtitle==='Số đo hiện trường');}
function measurementState(h){return h.s.nodes().find(n=>n.props.testID==='measurement-save-state')?.props.children.join('');}
function editMeasurement(h){
 h.s.press('Chỉnh số đo');h.s.render();
 h.s.nodes().find(n=>n.props.accessibilityLabel==='Sửa Độ sâu chỗ lõm').props.onPress();h.s.render();
}
test('signed FIELD editor omits the online submit prerequisite while online editor retains it',async()=>{
 const submitBlock='Cần bắt đầu nhiệm vụ và đọc mốc bắt đầu đầu tiên từ máy chủ.';
 for(const signed of [true,false]){
  const h=await mounted({signed,submitBlock});
  assert.equal(h.s.nodes().some(n=>n.type==='Text'&&n.props.children?.includes(submitBlock)),!signed);
  assert.equal(h.submitted(),false);h.s.unmount();
 }
});
function chooseVisit(h,label){const choice=h.s.nodes().find(n=>n.props.accessibilityRole==='radio'&&n.props.accessibilityLabel===label);assert.ok(choice,label);choice.props.onPress();h.s.render();return choice;}
const visitDetailLabel='Mô tả thực tế (bắt buộc)';
const visitAreaLabel='Phạm vi đã kiểm tra (bắt buộc)';

test('G05C visit fields show nearby required errors and preserve unfinished draft saving',async()=>{
 const h=await mounted({purpose:'Verification',emptyCaptures:true,visitTest:true});chooseVisit(h,'Không thấy lỗi');
 const field=label=>h.s.nodes().find(n=>n.type==='InputField'&&n.props.label===label);
 assert.equal(field(visitAreaLabel).props.error,undefined);
 assert.ok(field(visitAreaLabel).props.placeholder);assert.ok(field(visitDetailLabel).props.placeholder);
 assert.equal(field(visitAreaLabel).props.containerStyle.marginBottom,0);
 field(visitAreaLabel).props.onBlur();field(visitDetailLabel).props.onBlur();h.s.render();
 assert.match(field(visitAreaLabel).props.error,/Nhập phạm vi/);assert.match(field(visitDetailLabel).props.error,/Nhập mô tả/);
 h.s.press('Lưu kết quả chuyến kiểm tra');await h.s.flush();assert.equal(h.saved().visitObservation.detail,'');
 assert.equal(h.s.nodes().find(n=>n.type==='SafeAreaScreen').props.keyboardAware,true);
 h.s.input(visitAreaLabel,'x'.repeat(501));h.s.input(visitDetailLabel,'y'.repeat(1001));
 assert.match(field(visitAreaLabel).props.error,/500/);assert.match(field(visitDetailLabel).props.error,/1000/);
 h.s.unmount();
});

test('G05C local photo viewer preserves metadata and shows saved versus verification states',async()=>{
 const captures=[{id:'local',purpose:'BEFORE',parts:[],size:3,uri:'file://before',capturedAt:'2026-12-01T01:02:03Z'},
  {id:'checking',purpose:'AFTER',parts:[],size:3,uri:'file://after',completed:true,upload:{status:'VERIFYING'}},
  {id:'verified',purpose:'AFTER',parts:[],size:3,uri:'file://verified',verified:true,upload:{status:'VERIFIED'}}];
 const h=await mounted({section:'evidence',normal:true,captures});const before=h.saved();
 const text=JSON.stringify(h.s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children));
 assert.match(text,/Đã lưu trên thiết bị/);assert.match(text,/Đang xác minh/);assert.match(text,/Đã xác minh/);
 h.s.nodes().find(n=>n.props.accessibilityLabel==='Xem ảnh trên thiết bị 1').props.onPress();h.s.render();
 assert.equal(h.s.nodes().find(n=>n.props.accessibilityLabel==='Ảnh bằng chứng trên thiết bị').props.source.uri,'file://before');
 h.s.press('Đóng ảnh trên thiết bị');h.s.render();assert.deepEqual(h.saved(),before);
 h.s.nodes().find(n=>n.props.accessibilityLabel==='Ảnh trên thiết bị 1').props.onError();h.s.render();
 assert.equal(h.s.nodes().some(n=>n.props.accessibilityLabel==='Ảnh trên thiết bị 1'),false);
 assert.deepEqual(h.saved(),before);h.s.unmount();
});

for(const [label,outcome] of [['Không thấy lỗi','DEFECT_NOT_OBSERVED'],['Không tiếp cận được','SITE_INACCESSIBLE']])test('FIELD visit screen saves actual '+outcome+' without invented measurements or evidence',async()=>{
 const h=await mounted({purpose:'Verification',emptyCaptures:true,visitTest:true});
 const before=Date.now();chooseVisit(h,label);
 assert.equal(h.s.nodes().find(n=>n.props.accessibilityRole==='radio'&&n.props.accessibilityLabel===label).props.accessibilityState.selected,true);
 assert.equal(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Chỉnh số đo'),false);
 h.s.press('Lưu kết quả chuyến kiểm tra');await h.s.flush();
 const unfinished=h.saved().visitObservation;
 assert.equal(unfinished.outcome,outcome);assert.equal(unfinished.detail,'');assert.ok(Date.parse(unfinished.occurredAt)>=before);
 h.s.input(visitDetailLabel,'Ghi nhận thực tế tại hiện trường');
 if(outcome==='DEFECT_NOT_OBSERVED')h.s.input(visitAreaLabel,'Đoạn tấm đã kiểm tra cạnh cột mốc');
 else assert.equal(h.s.nodes().some(n=>n.props.label===visitAreaLabel),false);
 const send=h.s.nodes().find(n=>n.type==='Button'&&n.props.title==='Gửi kết quả chuyến kiểm tra');assert.equal(send.props.disabled,false);
 send.props.onPress();await h.s.flush();
 assert.equal(h.submitted(),true);assert.deepEqual(h.saved().measurements,[]);assert.deepEqual(h.saved().captures,[]);
 assert.equal(h.saved().visitObservation.detail,'Ghi nhận thực tế tại hiện trường');assert.equal(h.saved().visitObservation.occurredAt,unfinished.occurredAt);
 const group=h.s.nodes().find(n=>n.type?.name==='SubmissionMeasurements');assert.ok(group);
 const text=JSON.stringify(group.type(group.props));assert.match(text,/Ghi nhận thực tế tại hiện trường/);assert.match(text,/chờ PM đánh giá/);assert.match(text,/Thời điểm ghi nhận/);assert.doesNotMatch(text,/Đã sửa|Đủ điều kiện sửa/);h.s.unmount();
});

test('FIELD visit screen validates notes and inspected area before sending but preserves incomplete local notes',async()=>{
 const h=await mounted({purpose:'PreMeasurement',emptyCaptures:true,visitTest:true});chooseVisit(h,'Không thấy lỗi');
 h.s.press('Lưu kết quả chuyến kiểm tra');await h.s.flush();assert.equal(h.saved().visitObservation.detail,'');
 h.s.press('Gửi kết quả chuyến kiểm tra');await h.s.flush();assert.equal(h.submitted(),false);
 assert.match(h.s.nodes().find(n=>n.props.label===visitAreaLabel).props.error,/Nhập phạm vi/);
 assert.match(h.s.nodes().find(n=>n.props.label===visitDetailLabel).props.error,/Nhập mô tả/);
 h.s.input(visitDetailLabel,'Không thấy lỗi trong phạm vi quan sát');
 h.s.press('Gửi kết quả chuyến kiểm tra');await h.s.flush();assert.equal(h.submitted(),false);
 h.s.input(visitAreaLabel,'x'.repeat(501));h.s.press('Gửi kết quả chuyến kiểm tra');await h.s.flush();assert.equal(h.submitted(),false);
 h.s.input(visitAreaLabel,'Phạm vi đã kiểm tra thực tế');h.s.press('Gửi kết quả chuyến kiểm tra');await h.s.flush();assert.equal(h.submitted(),true);h.s.unmount();
});

test('FIELD visit screen restores the saved timestamp and notes and clears observation when measurement is selected',async()=>{
 const visitObservation={outcome:'DEFECT_NOT_OBSERVED',occurredAt:'2026-12-01T02:03:04Z',detail:'Ghi chú đã lưu',inspectedArea:'Tấm đã kiểm tra'};
 const h=await mounted({purpose:'Verification',visitTest:true,draft:{measurements:[],visitObservation}});
 assert.equal(h.s.nodes().find(n=>n.props.label===visitDetailLabel).props.value,visitObservation.detail);
 h.s.press('Lưu kết quả chuyến kiểm tra');await h.s.flush();assert.deepEqual(h.saved().visitObservation,visitObservation);
 chooseVisit(h,'Ghi số đo');h.s.press('Chỉnh số đo');h.s.render();measurementHeader(h).props.onBack();await h.s.flush();assert.equal(h.saved().visitObservation,null);h.s.unmount();
});

for(const options of [{mode:'NORMAL',purpose:'Verification'},{mode:'CONDITIONAL_FT',purpose:'PreMeasurement'},{purpose:'PostRepair'},{purpose:'Verification',repairClaim:{itemId:'item'}},{purpose:'Verification',supplement:true}])test('FIELD visit choices stay absent outside authorized task '+JSON.stringify(options),async()=>{
 const h=await mounted(options);assert.equal(h.s.nodes().some(n=>n.props.accessibilityRole==='radiogroup'&&n.props.accessibilityLabel==='Kết quả tại hiện trường'),false);h.s.unmount();
});

test('FIELD visit screen cannot submit across a session change while saving',async()=>{
 const h=await mounted({purpose:'Verification',emptyCaptures:true,visitTest:true});chooseVisit(h,'Không tiếp cận được');h.s.input(visitDetailLabel,'Cổng đang đóng');
 const wait=deferred();h.setWait(wait);h.s.press('Gửi kết quả chuyến kiểm tra');await h.s.flush();h.switchSession();wait.resolve();await h.s.flush();
 assert.equal(h.submitted(),false);assert.equal(h.saved().command,null);h.s.unmount();
});
function openPhotos(h){
 const entry=h.s.nodes().find(n=>n.props.accessibilityLabel==='Mở ảnh bằng chứng');
 assert.ok(entry,'dossier has a compact entry to the evidence screen');entry.props.onPress();h.s.render();
 assert.ok(evidenceModal(h),'photos open in a separate full-screen view');
}

test('FIELD dossier summarizes photos without rendering the long list and back preserves its draft',async()=>{
 const captures=photos();captures[0].verified=true;const h=await mounted({normal:true,captures}),original=h.saved();
 assert.equal(bulk(h),undefined);assert.equal(h.s.nodes().some(n=>n.props.accessibilityLabel==='Xóa ảnh cục bộ 2'),false);
 assert.match(JSON.stringify(h.s.nodes().map(n=>n.props.children)),/1\/3 ảnh đã xác minh/);
 openPhotos(h);assert.ok(bulk(h));assert.ok(h.s.nodes().some(n=>n.props.accessibilityLabel==='Xóa ảnh cục bộ 2'));
 evidenceModal(h).props.onRequestClose();h.s.render();assert.equal(evidenceModal(h),undefined);assert.equal(bulk(h),undefined);
 assert.deepEqual(h.saved(),original);assert.equal(h.uploads(),0);assert.equal(h.submitted(),false);h.s.unmount();
});

test('FIELD camera dismisses evidence screen and focus returns there for the same session',async()=>{
 const h=await mounted({normal:true}),original=h.saved();openPhotos(h);
 assert.equal(h.s.nodes().find(n=>n.type==='Button'&&n.props.title==='Chụp / chọn ảnh').props.variant,'secondary');
 h.s.press('Chụp / chọn ảnh');await h.s.flush();assert.equal(evidenceModal(h),undefined);
 assert.equal(h.navigation.at(-1).pathname,'/(crew)/viewfinder');
 await h.focus();assert.ok(evidenceModal(h));assert.deepEqual(h.saved(),original);
 assert.equal(h.uploads(),0);assert.equal(h.submitted(),false);h.s.unmount();
});

test('FIELD leaving the dossier dismisses its evidence overlay for other routes',async()=>{
 const h=await mounted();openPhotos(h);h.blur();assert.equal(evidenceModal(h),undefined);
 await h.focus();assert.equal(evidenceModal(h),undefined);assert.equal(h.uploads(),0);h.s.unmount();
});

test('FIELD camera return does not reopen evidence in a different session',async()=>{
 const h=await mounted();openPhotos(h);h.s.press('Chụp / chọn ảnh');await h.s.flush();h.switchSession();await h.focus();
 assert.equal(evidenceModal(h),undefined);assert.equal(h.uploads(),0);h.s.unmount();
});
test('FIELD camera navigation clears busy when returning to the editor',async()=>{
 const h=await mounted();openPhotos(h);h.s.press('Chụp / chọn ảnh');await h.s.flush();await h.focus();
 assert.equal(h.submit().props.loading,false);assert.equal(h.submit().props.disabled,false);h.s.unmount();
});

test('FIELD photo removal still requires confirmation and cancel preserves the draft',async()=>{
 const h=await mounted({normal:true});openPhotos(h);
 const remove=()=>h.s.nodes().find(n=>n.props.accessibilityLabel==='Xóa ảnh cục bộ 1');
 assert.ok(remove());remove().props.onPress();h.s.render();
 assert.ok(h.s.nodes().some(n=>n.type==='Modal'&&n.props.visible));
 h.s.press('Hủy');h.s.render();
 assert.ok(evidenceModal(h));assert.equal(h.s.nodes().some(n=>n.type==='Modal'&&n.props.visible&&n.props.presentationStyle!=='fullScreen'),false);
 assert.ok(remove());assert.equal(h.uploads(),0);h.s.unmount();
});

test('FIELD measurement rows keep value beside the edit action and opt into keyboard insets',async()=>{
 const h=await mounted();h.s.press('Chỉnh số đo');h.s.render();
 assert.ok(h.s.nodes().some(n=>n.type==='SafeAreaScreen'&&n.props.keyboardAware===true));
 const row=()=>h.s.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityLabel==='Sửa Độ sâu chỗ lõm');
 assert.ok(row());assert.equal(row().props.accessibilityState.expanded,false);
 assert.match(JSON.stringify(row().props.children),/5 cm/);
 row().props.onPress();h.s.render();assert.equal(row().props.accessibilityState.expanded,true);
 assert.ok(h.s.nodes().some(n=>n.type==='InputField'&&n.props.label==='Giá trị đo thực'));
 assert.ok(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Xong số đo này'));
 h.s.unmount();
});
test('FIELD Android Back waits for the newest autosave and coalesces queued edits',async()=>{
 const h=await mounted({persistMeasurements:true});editMeasurement(h);
 const first=deferred(),last=deferred();h.setWait(first);
 h.s.input('Giá trị đo thực','6');await h.s.flush();
 h.s.input('Giá trị đo thực','7');h.s.input('Giá trị đo thực','8');
 evidenceModal(h).props.onRequestClose();await h.s.flush();
 assert.deepEqual(h.writes.map(([m])=>m.value),[6]);
 assert.match(measurementState(h),/Đang lưu/);
 assert.ok(evidenceModal(h));assert.equal(h.submit().props.loading,false);
 h.setWait(last);first.resolve();await h.s.flush();
 assert.deepEqual(h.writes.map(([m])=>m.value),[6,8]);
 assert.equal(h.saved().measurements[0].value,6);assert.ok(evidenceModal(h));
 last.resolve();await h.s.flush();
 assert.equal(h.saved().measurements[0].value,8);
 assert.equal(evidenceModal(h),undefined);assert.equal(h.submitted(),false);h.s.unmount();
});

test('FIELD autosave failure keeps local edits open and retry saves them without submitting',async()=>{
 const h=await mounted({persistMeasurements:true});editMeasurement(h);
 h.setFailure(true);h.s.input('Giá trị đo thực','6');await h.s.flush();
 measurementHeader(h).props.onBack();await h.s.flush();
 assert.match(measurementState(h),/Chưa lưu được/);
 assert.equal(h.saved().measurements[0].value,5);
 assert.equal(h.s.nodes().find(n=>n.props.label==='Giá trị đo thực').props.value,'6');
 h.setFailure(false);h.s.press('Thử lại');await h.s.flush();
 assert.equal(h.saved().measurements[0].value,6);assert.match(measurementState(h),/Đã lưu nháp/);
 measurementHeader(h).props.onBack();await h.s.flush();
 assert.equal(evidenceModal(h),undefined);assert.equal(h.submitted(),false);h.s.unmount();
});

test('FIELD invalid quantity stays visible and cannot overwrite the saved measurement',async()=>{
 const h=await mounted({persistMeasurements:true});editMeasurement(h);
 h.s.input('Giá trị đo thực',',');measurementHeader(h).props.onBack();await h.s.flush();
 assert.match(measurementState(h),/chưa hợp lệ/);
 assert.equal(h.s.nodes().find(n=>n.props.label==='Giá trị đo thực').props.value,',');
 assert.equal(h.writes.length,0);assert.equal(h.saved().measurements[0].value,5);h.s.unmount();
});

test('FIELD unit selection requires clearing the current quantity before entering a new unit',async()=>{
 const h=await mounted();h.s.press('Chỉnh số đo');h.s.render();
 h.s.nodes().find(n=>n.props.accessibilityLabel==='Sửa Độ sâu chỗ lõm').props.onPress();h.s.render();
 const unit=name=>h.s.nodes().find(n=>n.type==='Button'&&n.props.title===name);
 assert.equal(unit('mm').props.disabled,true);
 // Even a stale direct press cannot relabel an existing quantity.
 unit('mm').props.onPress();h.s.render();assert.equal(unit('cm').props.variant,'secondary');
 for(const value of ['0','0,8','-','1.']){h.s.input('Giá trị đo thực',value);h.s.render();assert.equal(unit('mm').props.disabled,true,value);}
 h.s.input('Giá trị đo thực','');h.s.render();assert.equal(unit('mm').props.disabled,false);
 unit('mm').props.onPress();h.s.render();assert.equal(unit('mm').props.variant,'secondary');
 assert.equal(h.s.nodes().find(n=>n.props.label==='Giá trị đo thực').props.value,'');
 h.s.input('Giá trị đo thực','800');h.s.render();assert.equal(unit('cm').props.disabled,true);
 assert.match(JSON.stringify(h.s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children)),/Xóa giá trị hiện tại/);
 assert.equal(h.saved().measurements[0].value,5);assert.equal(h.saved().measurements[0].unit,'cm');
 assert.equal(h.submitted(),false);h.s.unmount();
});

test('FIELD incomplete measurement explains blocked submission inside the opened editor without uploading',async()=>{
 const h=await mounted({draft:{measurements:[{sampleId:'sample',type:'DepressionDepth',dimension:'LENGTH',unit:'cm',value:null,state:'KNOWN',instrument:'Thước',method:'Đo trực tiếp'}]}});
 h.s.press('Gửi hồ sơ đo kiểm');await h.s.flush();
 assert.ok(h.s.nodes().some(n=>n.type==='Modal'&&n.props.visible));
 const alert=h.s.nodes().find(n=>n.props.testID==='measurement-submit-error');
 assert.ok(alert);assert.match(JSON.stringify(alert.props.children),/Chưa gửi được hồ sơ/);
 assert.equal(h.uploads(),0);assert.equal(h.submitted(),false);h.s.unmount();
});
test('FIELD confirmed frozen command hides redundant disabled submit',async()=>{
 const h=await mounted();h.setCommand({phase:'confirmed'});await h.focus();
 assert.equal(h.s.nodes().some(n=>n.type==='Button'&&['Chỉnh số đo','Chỉnh vị trí','Chụp / chọn ảnh'].includes(n.props.title)),false);
 assert.equal(h.submit(),undefined);assert.ok(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Đã xem kết quả — tạo nháp mới'));h.s.unmount();
});

test('FIELD supplement with retained server evidence does not claim there are no photos',async()=>{
 const h=await mounted({previous:true,emptyCaptures:true});openPhotos(h);
 const text=h.s.nodes().filter(n=>n.type==='Text').map(n=>JSON.stringify(n.props.children)).join(' ');
 assert.equal(text.includes('Chưa có ảnh. Thêm ảnh hiện trường để gửi hồ sơ.'),false);
 assert.ok(text.includes('Ảnh đã gửi được giữ lại. Thêm ảnh nếu cần.'));
 assert.ok(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Gửi bổ sung đo kiểm'&&!n.props.disabled));h.s.unmount();
});

test('FIELD confirmed send refreshes task and receipt immediately without another user refresh',async()=>{
 const h=await mounted(),reads=h.detailReads();
 h.s.press('Gửi hồ sơ đo kiểm');await h.s.flush();
 assert.ok(h.detailReads()>reads,'must reload task after confirmed send');
 assert.ok(h.s.nodes().some(n=>n.type==='CrewTaskStatus'&&n.props.label==='Đã nộp'));
 assert.equal(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Chỉnh số đo'),false);
 h.s.unmount();
});

test('FIELD final decision takes precedence over historical FIELD readiness without rewriting it',async()=>{
 const h=await mounted({previous:true,completed:true,incomplete:true,repairContext:{status:'Confirmed',finalDecision:{result:'CONFIRMED'}}});
 assert.ok(h.s.nodes().some(n=>n.type==='Chip'&&n.props.label==='Sửa chữa: Đã nghiệm thu'));
 assert.ok(h.s.nodes().some(n=>n.type==='Chip'&&n.props.label==='Lần gửi trước: Chờ liên kết lượt sửa chữa'));
 const banner=h.s.nodes()[0].props.header.props.children[1];
 assert.equal(banner.props.model.title,'Đã nghiệm thu');
 assert.match(banner.props.model.detail,/Ảnh sau sửa chưa liên kết/);
 h.s.unmount();
});

test('FIELD Completed alone never implies final repair acceptance',async()=>{
 const h=await mounted({previous:true,completed:true,incomplete:true});
 assert.equal(h.s.nodes().some(n=>n.type==='Chip'&&n.props.label==='Sửa chữa: Đã nghiệm thu'),false);
 h.s.unmount();
});

test('FIELD a saved claim awaiting formal intake offers the existing closeout route without resubmitting',async()=>{
 const h=await mounted({previous:true,incomplete:true,repairContext:{status:'InProgress'}});
 const action=h.s.nodes().find(n=>n.type==='Button'&&n.props.title==='Kiểm tra và gửi hồ sơ hoàn tất');
 assert.ok(action);assert.equal(action.props.disabled,false);
 h.s.unmount();
});


test('FIELD current linked attempt replaces historical binding warning and opens closeout directly',async()=>{
 const h=await mounted({previous:true,incomplete:true,repairContext:{status:'Submitted',attempt:{attemptId:'attempt',effectiveSubmissionId:'parent',review:null}}});
 const banner=h.s.nodes()[0].props.header.props.children[1];
 assert.equal(banner.props.model.title,'Đã nộp hồ sơ sửa chữa');
 assert.equal(banner.props.model.summary,'Chờ quản lý đánh giá');
 assert.equal(banner.props.model.tone,'success');
 assert.ok(h.s.nodes().some(n=>n.type==='Chip'&&n.props.label==='Lần gửi trước: Đã liên kết lượt sửa chữa'));
 const text=JSON.stringify(h.s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children));
 assert.doesNotMatch(text,/Thông tin còn thiếu|Ảnh sau sửa chưa liên kết/);
 assert.equal(h.s.nodes().some(n=>n.type==='CrewTechnicalDetails'),false);
 h.s.press('Xem hồ sơ hoàn tất');
 assert.equal(h.navigation.at(-1).pathname,'/(crew)/complete');
 assert.equal(h.navigation.at(-1).params.id,'task');
 h.s.unmount();
});

test('FIELD unrelated attempt cannot clear current submission binding warning',async()=>{
 const h=await mounted({previous:true,incomplete:true,repairContext:{status:'Submitted',attempt:{attemptId:'attempt',effectiveSubmissionId:'other',review:null}}});
 const banner=h.s.nodes()[0].props.header.props.children[1];
 assert.notEqual(banner?.props.model.title,'Đã nộp hồ sơ sửa chữa');
 assert.ok(h.s.nodes().some(n=>n.type==='Chip'&&n.props.label==='Lần gửi trước: Chờ liên kết lượt sửa chữa'));
 h.s.unmount();
});

test('FIELD progress stays 100 during verification without claiming VERIFIED',()=>{
 const fs=require('node:fs'),vm=require('node:vm');const scope={require,setTimeout,clearTimeout,Uint8Array,AbortController,URL};
 vm.runInNewContext(fs.readFileSync('tests/t05b.test.cjs','utf8').split("test('T05B FIELD")[0]+";globalThis.e=load('src/utils/crew-field-presentation.ts');",scope);const e=scope.e;
 const c={parts:[{partNumber:1}],size:3,completed:true,upload:{status:'VERIFYING',partSizeBytes:3}};
 const feedback=e.fieldPhotoFeedback(c,true);
 assert.equal(feedback.percent,100);assert.equal(feedback.verified,false);
 assert.equal(e.fieldPhotoFeedback({...c,completed:false,parts:[],upload:{status:'UPLOADING',partSizeBytes:3}},true,37).percent,37);
});

test('FIELD labels submitted snapshot separately from unsent supplement',async()=>{
 const h=await mounted({previous:true});
 const text=h.s.nodes().filter(n=>n.type==='Text').map(n=>JSON.stringify(n.props.children)).join(' ');
 assert.match(text,/Thông tin bên dưới là bản bổ sung đang soạn/);
 h.s.unmount();
});

test('FIELD screen shows transport percent then keeps 100 while waiting for verification',async()=>{
 const transfer=deferred(),verification=deferred(),h=await mounted({transfer,verification});
 h.s.press('Gửi hồ sơ đo kiểm');await h.s.flush();openPhotos(h);
 const progress=()=>h.s.nodes().filter(n=>n.props?.accessibilityRole==='progressbar');
 assert.ok(progress().some(n=>n.props.accessibilityValue.now===37));
 transfer.resolve();await h.s.flush();
 assert.ok(progress().some(n=>n.props.accessibilityValue.now===100));
 assert.ok(h.s.nodes().some(n=>n.props?.accessibilityLabel==='Ảnh 1: Đang kiểm tra 100%'));
 assert.equal(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Gửi hồ sơ đo kiểm'&&!n.props.disabled),false);
 verification.resolve();await h.s.flush();h.s.unmount();
});

test('FIELD long help is opt-in and each section expands independently',async()=>{
 const h=await mounted({normal:true,emptyCaptures:true});openPhotos(h);
 const copy=()=>JSON.stringify(h.s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children));
 assert.doesNotMatch(copy(),/Ảnh chụp được lưu trên máy trước|Sau khi lưu số đo và tải ảnh/);
 const toggle=label=>h.s.nodes().find(n=>n.props.accessibilityLabel===label);
 assert.equal(toggle('Hướng dẫn ảnh bằng chứng').props.accessibilityState.expanded,false);
 toggle('Hướng dẫn ảnh bằng chứng').props.onPress();h.s.render();
 assert.match(copy(),/Ảnh chụp được lưu trên máy trước/);
 assert.doesNotMatch(copy(),/Sau khi lưu số đo và tải ảnh/);
 evidenceModal(h).props.onRequestClose();h.s.render();
 toggle('Hướng dẫn đánh giá trước sửa').props.onPress();h.s.render();
 assert.match(copy(),/Sau khi lưu số đo và tải ảnh/);
 openPhotos(h);toggle('Hướng dẫn ảnh bằng chứng').props.onPress();h.s.render();
 assert.doesNotMatch(copy(),/Ảnh chụp được lưu trên máy trước/);
 h.s.unmount();
});

 test('FIELD offline return restores local form and camera but never enables send or upload',async()=>{
 const h=await mounted();h.setReadError({code:'ERR_NETWORK'});await h.focus();openPhotos(h);
 const action=title=>h.s.nodes().find(n=>n.type==='Button'&&n.props.title===title);
 assert.ok(action('Chỉnh số đo'));assert.equal(action('Chụp / chọn ảnh').props.disabled,false);
 assert.equal(h.submit().props.disabled,true);assert.equal(action('Tải ảnh này lên'),undefined);
 assert.match(JSON.stringify(h.s.nodes().filter(n=>n.type==='Text').map(n=>n.props.children)),/Chỉ lưu nháp trên máy/);
 h.s.press('Chụp / chọn ảnh');await h.s.flush();assert.equal(h.navigation.at(-1).pathname,'/(crew)/viewfinder');h.s.unmount();
 });
 test('FIELD definitive denial cannot fall back to a snapshot on a later offline read',async()=>{
 const h=await mounted();h.setReadError({response:{status:403}});await h.focus();
 assert.equal(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Chụp / chọn ảnh'),false);
 h.setReadError({code:'ERR_NETWORK'});await h.focus();
 assert.equal(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Chụp / chọn ảnh'),false);h.s.unmount();
 });


test('FIELD signed editor retains local evidence for admission without ordinary upload or submission',async()=>{
 const h=await mounted({signed:true});openPhotos(h);
 const action=t=>h.s.nodes().find(n=>n.type==='Button'&&n.props.title===t);
 assert.equal(action('Tải ảnh này lên'),undefined);
 assert.equal(h.submit(),undefined);
 assert.equal(h.uploads(),0);
 h.s.press('Chụp / chọn ảnh');await h.s.flush();assert.equal(h.navigation.at(-1).params.signed,'1');
 h.s.unmount();
});

 test('FIELD checklist evidence route opens existing evidence controls without acquiring a new photo',async()=>{
 const h=await mounted({normal:true,section:'evidence'});
 const modal=h.s.nodes().find(n=>n.type==='Modal'&&n.props.visible);
 assert.ok(modal);assert.ok(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Tải tất cả ảnh'));
 assert.equal(h.navigation.length,0);assert.equal(h.uploads(),0);
 modal.props.onRequestClose();h.s.render();assert.equal(h.s.nodes().some(n=>n.type==='Modal'&&n.props.visible),false);h.s.unmount();
 });

const photos=()=>[0,1,2].map(i=>({id:'photo-'+i,parts:[],size:3,uri:'file://photo-'+i}));
const bulk=h=>h.s.nodes().find(n=>n.type==='Button'&&n.props.title==='Tải tất cả ảnh');

test('FIELD repair photos keep before and after groups with one fixed upload action and original indices',async()=>{
 const captures=photos();captures[0].purpose='AFTER';captures[1].purpose='BEFORE';captures[1].verified=true;captures[2].purpose='AFTER';
 const order=[],h=await mounted({normal:true,repairClaim:{attemptId:'attempt'},captures,onUpload:async i=>order.push(i)});openPhotos(h);
 const before=h.s.nodes().find(n=>n.props.accessibilityLabel==='Ảnh trước sửa · 1 ảnh');
 const after=h.s.nodes().find(n=>n.props.accessibilityLabel==='Ảnh sau sửa · 2 ảnh');
 assert.ok(before,'before photos have their own group');assert.ok(after,'after photos have their own group');
 const actions=h.s.nodes().filter(n=>n.type==='Button'&&n.props.title==='Tải tất cả ảnh');assert.equal(actions.length,1);
 const scroll=h.s.nodes().find(n=>n.type==='ScrollView'&&n.props.testID==='field-evidence-scroll');assert.ok(scroll);
 assert.equal(JSON.stringify(scroll.props.children).includes('Tải tất cả ảnh'),false,'upload stays outside the scrolling list');
 assert.ok(h.s.nodes().some(n=>n.props.accessibilityLabel==='Xóa ảnh cục bộ 1'));
 const original=h.saved();h.s.press('Tải tất cả ảnh');await h.s.flush();
 assert.deepEqual(order,[0,2]);assert.equal(h.submitted(),false);assert.equal(h.saved().command,null);
 assert.deepEqual(h.saved().repairClaim,original.repairClaim);assert.deepEqual(h.saved().captures.map(c=>[c.id,c.purpose]),original.captures.map(c=>[c.id,c.purpose]));
 assert.equal(bulk(h),undefined);h.s.unmount();
});

test('FIELD repair photos show separate empty before and after sections without creating captures',async()=>{
 const h=await mounted({normal:true,repairClaim:{attemptId:'attempt'},emptyCaptures:true});openPhotos(h);
 for(const label of ['Ảnh trước sửa · 0 ảnh','Ảnh sau sửa · 0 ảnh'])assert.ok(h.s.nodes().some(n=>n.props.accessibilityLabel===label));
 assert.equal(bulk(h),undefined);assert.equal(h.saved().captures.length,0);assert.equal(h.uploads(),0);h.s.unmount();
});
test('FIELD repair upload keeps signed, supplement, completed and frozen guards in both repair modes',async()=>{
 for(const mode of ['NORMAL','CONDITIONAL_FT']){
  const repairClaim={attemptId:'attempt'};
  const enabled=await mounted({mode,repairClaim});openPhotos(enabled);assert.ok(bulk(enabled));enabled.s.unmount();
  for(const guard of [{signed:true},{supplement:true},{completed:true},{frozen:true}]){
   const h=await mounted({mode,repairClaim,...guard});
   if(guard.frozen){h.setCommand({phase:'pending'});await h.focus();}
   if(h.s.nodes().some(n=>n.props.accessibilityLabel==='Mở ảnh bằng chứng'))openPhotos(h);
   assert.equal(bulk(h),undefined,`${mode}: ${JSON.stringify(guard)}`);assert.equal(h.uploads(),0);h.s.unmount();
  }
 }
});

test('FIELD one group action uploads waiting photos sequentially, skips verified and never submits dossier',async()=>{
 const captures=photos();captures[0].verified=true;const wait=deferred(),order=[];
 const h=await mounted({normal:true,captures,onUpload:async i=>{order.push(i);if(i===1)await wait.promise;}});openPhotos(h);
 assert.ok(bulk(h));assert.equal(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Tải ảnh này lên'),false);
 const press=bulk(h).props.onPress;press();press();await h.s.flush();
 assert.deepEqual(order,[1]);assert.equal(h.uploads(),1);
 assert.ok(h.s.nodes().some(n=>n.props.accessibilityLabel==='Ảnh 2: Đang tải 37%'));
 evidenceModal(h).props.onRequestClose();h.s.render();assert.ok(evidenceModal(h),'back cannot hide an active transfer');
 wait.resolve();await h.s.flush();assert.deepEqual(order,[1,2]);
 assert.equal(h.submitted(),false);assert.ok(h.saved().captures.every(c=>c.verified));
 assert.equal(h.notice().props.model.tone,'success');
 const photoHeader=h.s.nodes().find(n=>typeof n.type==='function'&&n.type.name==='FieldEvidenceScreen').props.header;
 assert.match(JSON.stringify(photoHeader),/Ảnh đã được máy chủ xác minh/,'upload result is visible inside the photo screen');
 evidenceModal(h).props.onRequestClose();h.s.render();openPhotos(h);assert.equal(h.uploads(),2);
 assert.equal(bulk(h),undefined);assert.match(JSON.stringify(h.s.nodes().map(n=>n.props.children)),/Đã xác minh 3\/3 ảnh/);
 h.s.unmount();
});
test('FIELD group error stops at failing photo and explicit retry resumes without reuploading verified photos',async()=>{
 let fail=true;const order=[],h=await mounted({normal:true,captures:photos(),onUpload:async i=>{order.push(i);if(i===1&&fail)throw Error('network-failed');}});openPhotos(h);
 h.s.press('Tải tất cả ảnh');await h.s.flush();assert.deepEqual(order,[0,1]);
 assert.equal(h.saved().captures[0].verified,true);assert.equal(h.saved().captures[2].verified,undefined);
 assert.equal(h.notice().props.model.detail.includes('network-failed'),true);
 fail=false;h.s.press('Tải tất cả ảnh');await h.s.flush();assert.deepEqual(order,[0,1,1,2]);
 assert.equal(h.submitted(),false);h.s.unmount();
});
test('FIELD confirmed cancel stops group even when active photo finishes before cancellation readback',async()=>{
 const wait=deferred(),h=await mounted({normal:true,captures:photos(),onUpload:async()=>wait.promise});openPhotos(h);
 h.s.press('Tải tất cả ảnh');await h.s.flush();h.s.press('Hủy tải lên');h.s.render();h.s.press('Xác nhận');await h.s.flush();
 wait.resolve();await h.s.flush();assert.equal(h.uploads(),1);
 assert.equal(h.saved().captures[1].verified,undefined);assert.equal(h.submitted(),false);h.s.unmount();
});
test('FIELD session change between photos stops the group',async()=>{
 const wait=deferred(),h=await mounted({normal:true,captures:photos(),onUpload:async()=>wait.promise});openPhotos(h);
 h.s.press('Tải tất cả ảnh');await h.s.flush();h.switchSession();wait.resolve();await h.s.flush();
 assert.equal(h.uploads(),1);assert.equal(h.submitted(),false);h.s.unmount();
});
test('FIELD group action is absent in signed, read-only and local-only modes',async()=>{
 for(const options of [{normal:true,signed:true},{normal:true,completed:true},{normal:false}]){
  const h=await mounted(options);if(!options.completed)openPhotos(h);assert.equal(bulk(h),undefined);assert.equal(h.uploads(),0);h.s.unmount();
 }
 const h=await mounted({normal:true});h.setReadError({code:'ERR_NETWORK'});await h.focus();openPhotos(h);assert.equal(bulk(h),undefined);h.s.unmount();
});
test('FIELD group blocks unresolved cancellation without uploading any other photo',async()=>{
 const captures=photos();captures[1].cancelState='UNKNOWN';const h=await mounted({normal:true,captures});openPhotos(h);
 const action=bulk(h);assert.ok(!action||action.props.disabled);
 if(action)action.props.onPress();await h.s.flush();assert.equal(h.uploads(),0);h.s.unmount();
});
test('FIELD confirmed cancelled photo stays local while the group uploads the remaining photos',async()=>{
 const captures=photos();captures[0].cancelState='CONFIRMED';const order=[];
 const h=await mounted({normal:true,captures,onUpload:async i=>order.push(i)});openPhotos(h);
 h.s.press('Tải tất cả ảnh');await h.s.flush();assert.deepEqual(order,[1,2]);
 assert.equal(h.saved().captures[0].verified,undefined);assert.equal(h.submitted(),false);
 const copy=JSON.stringify(h.s.nodes().map(n=>n.props.children));
 assert.match(copy,/Đã xác minh 2\/3 ảnh/);assert.match(copy,/1 ảnh đã hủy/);
 assert.doesNotMatch(JSON.stringify(h.notice()?.props),/Tất cả ảnh đã/);h.s.unmount();
});
