const test = require('node:test');
const assert = require('node:assert/strict');
const {screen} = require('./helpers/roadfe-screen.cjs');
const fs=require('node:fs'),vm=require('node:vm');
const templateScope={require,setTimeout,clearTimeout,Uint8Array,AbortController,URL};
vm.runInNewContext(fs.readFileSync('tests/t05b.test.cjs','utf8').split("test('T05B FIELD")[0]+";globalThis.template=load('src/api/crewFieldDraft.ts').measurementTemplate;",templateScope);

function backMeasurements(s){s.nodes().find(n=>n.type==='AppHeader'&&n.props.subtitle==='Số đo hiện trường').props.onBack();}

function expand(s,label){const row=s.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityLabel===label);assert.ok(row,label);row.props.onPress();s.render();}

test('G03 submitted evidence keeps verified thumbnail, authenticated viewer arguments and server metadata together',()=>{
 const declaration={captureOriginId:'capture',purpose:'BEFORE',checksumSha256:'abc',coordinates:{latitude:10,longitude:106},capturedAt:'2026-12-09T01:00:00Z'};
 const context={actor:'crew',scope:'session',environment:'test',projectId:'project',taskId:'task'};
 const calls=[];
 const s=screen('app/(crew)/field-review.tsx',{
  expose:'SubmittedEvidence',exportName:'SubmittedEvidence',
  props:{projectId:'project',submission:{taskId:'task'},busy:false,draft:{captures:[{id:'capture',verified:true,uri:'file:///verified-photo',checksum:'ABC',upload:{fileId:'file'}}]}},
  modules:{'expo-crypto':{},'./tasks':{useCrewIdentity:()=>({scope:'session'})},
   '../../src/components/AppHeader':{AppHeader:'AppHeader'},'../../src/components/Card':{Card:'Card'},
   '../../src/components/Chip':{Chip:'Chip'},'../../src/components/Toast':{Toast:'Toast'},
   '../../src/api/crewFieldDraft':{currentFieldContext:()=>context},
   '../../src/api/crewEvidencePreview':{createCrewEvidencePreviewCache:()=>({
    open:async (...args)=>{calls.push(args);return 'file:///cached-preview';},release(){},
   })},
   '../../src/api/crewFieldReadback':{fieldEvidenceForReadback:()=>[{declaration,fileId:'file'}]}},
 });
 s.render();
 assert.equal(s.nodes().find(n=>n.type==='Image').props.source.uri,'file:///verified-photo');
 const action=s.nodes().find(n=>n.props.accessibilityLabel==='Xem ảnh 1: Hiện trạng');
 action.props.onPress();
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0].slice(0,3),[context,'file','abc']);
 assert.ok(calls[0][3] instanceof AbortSignal);
 const metadata=s.nodes().find(n=>n.type==='CrewPhotoInfo');
 assert.equal(metadata.props.coordinates,declaration.coordinates);assert.equal(metadata.props.serverMetadata,true);
 s.nodes().find(n=>n.type==='Image').props.onError();s.render();
 assert.equal(s.nodes().some(n=>n.type==='Image'),false,'failed local thumbnail must fall back without changing the server viewer');
 assert.ok(s.nodes().some(n=>n.props.accessibilityLabel==='Xem ảnh 1: Hiện trạng'));
 s.unmount();
});

// Executes the shipped screen hooks and handlers; native rendering is checked separately.
async function mounted(instrument, command = null, initial = {}, status, submission, mode = 'MEASURE_ONLY', policyRules = [], restoredMeasurements, requiredMeasurementType = 4) {
  const context = {actor:'crew', scope:'session', environment:'test', projectId:'project', taskId:'task'};
  const measurement = {sampleId:'sample', type:'Area', dimension:'AREA', unit:'m²', value:1,
    state:'KNOWN', instrument, method:'Quan sát', locationReason:'Chưa có GPS', ...initial};
  let saved = {measurements:restoredMeasurements ?? [measurement], captures:[], locationProof:null, command};
  const calls = [];let nextId=0;
  const s = screen('app/(crew)/field-review.tsx', {
    expose:'CrewFieldReviewScreenContent', exportName:'CrewFieldReviewScreenContent',
    props:{task:{id:'task',projectId:'project',task_mode:mode,detail:{mode:'FIELD'}}},
    modules:{
      'react-native-safe-area-context':{SafeAreaProvider:'SafeAreaProvider'},
      '../../src/components/AppHeader':{AppHeader:'AppHeader'},
      '../../src/components/Card':{Card:'Card'}, '../../src/components/Chip':{Chip:'Chip'},
      '../../src/components/Toast':{Toast:'Toast'}, 'expo-crypto':{randomUUID:()=> `new-sample-${++nextId}`},
      '../../src/components/crew/CrewFastTrackMeasurementGuide':{
        CrewFastTrackMeasurementGuide:'CrewFastTrackMeasurementGuide',
        useFastTrackMeasurementPolicy:(_projectId, _taskId, enabled)=>({
          view:enabled && policyRules.length ? {rules:policyRules} : null, state:'ready', read:async()=>{},
        }),
        verifiedMeasurementPolicyRules:view=>view?.rules??null,
      },
      './tasks':{useCrewIdentity:()=>({user:{id:'crew'},scope:'session'}),TASK_MODE_CHIP:{MEASURE_ONLY:{label:'Chỉ đo kiểm'}}},
      '../../src/api/crewApi':{fieldCapabilityBlock:()=>null,validateCrewTaskDetail(){},
        getFieldInspectionTaskDetailReal:async()=>({data:{mode,status,requiredMeasurementType,latestSubmissionId:submission?.id},etag:'version'}),
        getFieldSubmissionDetailReal:async()=>({data:submission})},
      '../../src/api/crewFieldDraft':{fieldVisitObservationAllowed:()=>false,
        currentFieldContext:()=>context, openFieldRuntime:async()=>({}),
        loadFieldDraft:async()=>structuredClone(saved), measurementTemplate:templateScope.template,
        fieldDraftPending:d=>!!d.command, fieldErrorMessage:e=>e.message,
        saveFieldMeasurements:async(c,measurements,proof)=>{
          calls.push(structuredClone({context:c,measurements,proof}));
          saved={...saved,measurements:structuredClone(measurements),locationProof:proof};return saved;
        },
      },
    },
  });
  s.render(); await s.flush();
  if(status!=='Submitted'&&!command) {s.press('Chỉnh số đo');s.render();expand(s,`Sửa ${{DepressionDepth:'Độ sâu chỗ lõm'}[initial.type ?? (requiredMeasurementType === 1 ? 'DepressionDepth' : 'Area')]??'Diện tích hư hại'}`);s.render();}
  return {s,calls,saved:()=>saved,input:()=>s.nodes().find(n=>n.type==='InputField'&&n.props.label==='Dụng cụ đo thực tế')};
}

test('FIELD Done saves a partial draft without dismissing missing-field feedback',async()=>{
 const h=await mounted('',null,{method:'',value:0});
 h.s.input('Giá trị đo thực','1');
 h.s.press('Xong số đo này');await h.s.flush();
 assert.ok(h.input(),'incomplete editor remains open');
 assert.match(h.input().props.error,/Nhập dụng cụ/);
 assert.match(h.s.nodes().find(n=>n.props.label==='Phương pháp đo thực tế').props.error,/Nhập phương pháp/);
 assert.equal(h.saved().measurements[0].value,1);
 assert.equal(h.saved().measurements[0].instrument,'');
 h.s.input('Dụng cụ đo thực tế','Thước');h.s.input('Phương pháp đo thực tế','Đo trực tiếp');
 h.s.press('Xong số đo này');await h.s.flush();
 assert.equal(h.input(),undefined);assert.equal(h.saved().measurements[0].instrument,'Thước');
 assert.equal(h.saved().measurements[0].method,'Đo trực tiếp');
 assert.match(h.s.nodes().find(n=>n.props.testID==='measurement-save-state').props.children.join(''),/Đã lưu nháp/);
 assert.equal(h.saved().command,null);h.s.unmount();
});

test('FIELD position editor has no unknown radio and keeps an unselected draft incomplete',async()=>{
 const h=await mounted('Thước');
 backMeasurements(h.s);await h.s.flush();
 h.s.press('Chỉnh vị trí');h.s.render();
 const text=h.s.nodes().filter(n=>n.type==='Text').flatMap(n=>n.props.children).join(' ');
 assert.doesNotMatch(text,/Chưa xác định/);
 assert.match(text,/Nhiệm vụ chưa có dữ liệu dấu mốc hợp lệ/);
 assert.equal(h.s.nodes().some(n=>n.props.accessibilityRole==='radio'&&n.props.accessibilityState?.selected),false);
 h.s.press('Lưu vị trí');await h.s.flush();
 assert.equal(h.saved().locationProof,null,'removing a radio must never invent position evidence');
 h.s.unmount();
});

test('FIELD Fast Track lists assigned rules and restores saved measurements', async () => {
  const rules = [
    {code:'Area',unit:'m²',minimum:0,maximum:3},
    {code:'DepressionDepth',unit:'mm',minimum:0,maximum:30},
  ];
  const h = await mounted('Thước', null, {}, undefined, undefined, 'CONDITIONAL_FT', rules);
  const statuses = screen => screen.nodes().filter(node => node.type === 'Text')
    .flatMap(node => node.props.children).join(' ').replace(/\s+/g, ' ');
  assert.match(statuses(h.s), /Diện tích hư hại Đã nhập Ngưỡng sửa nhanh 0–3 m²/);
  assert.match(statuses(h.s), /Độ sâu chỗ lõm Chưa nhập Ngưỡng sửa nhanh 0–30 mm/);
  assert.equal(h.saved().measurements.length, 1);
  h.s.press('Nhập độ sâu chỗ lõm');
  h.s.render();
  assert.equal(h.s.nodes().some(node => node.props.accessibilityLabel === 'Bỏ Độ sâu chỗ lõm'), false);
  h.s.input('Giá trị đo thực', '4');
  assert.doesNotMatch(statuses(h.s), /Chưa nhập/);
  backMeasurements(h.s);
  await h.s.flush();
  const measurements = h.saved().measurements;
  assert.deepEqual(measurements.map(({type, value, unit}) => [type, value, unit]), [
    ['Area', 1, 'm²'], ['DepressionDepth', 4, 'mm'],
  ]);
  assert.equal(measurements[0].sampleId, 'sample');
  h.s.unmount();
  const restored = await mounted('Thước', null, {}, undefined, undefined, 'CONDITIONAL_FT', rules, measurements);
  assert.doesNotMatch(statuses(restored.s), /Chưa nhập/);
  assert.equal(restored.saved().measurements[1].sampleId, measurements[1].sampleId);
  restored.s.unmount();
});

test('FIELD policy guidance appears only inside an open conditional Fast Track measurement editor',async()=>{
 for(const mode of ['MEASURE_ONLY','NORMAL','CONDITIONAL_FT']) {
  const h=await mounted('Thước',null,{type:'DepressionDepth',dimension:'LENGTH',unit:'cm',value:23},undefined,undefined,mode);
  const guide=()=>h.s.nodes().filter(n=>n.type==='CrewFastTrackMeasurementGuide');
  assert.equal(guide().length,mode==='CONDITIONAL_FT'?1:0);
  assert.equal(h.s.nodes().some(n=>n.type==='Text'&&n.props.children.includes('Số đo cần thực hiện')),mode==='CONDITIONAL_FT');
  if(mode==='CONDITIONAL_FT') {
   assert.equal(guide()[0].props.taskId,'task');assert.equal(guide()[0].props.projectId,'project');
   assert.equal(guide()[0].props.measurement.value,23);
   h.s.input('Giá trị đo thực','2');assert.equal(guide()[0].props.measurement.value,2);
   expand(h.s,'Sửa Độ sâu chỗ lõm');assert.equal(guide().length,0);
   backMeasurements(h.s);await h.s.flush();assert.equal(h.calls.at(-1).measurements[0].value,2);
  }
  h.s.unmount();
 }
});

for (const raw of ['RULER','Thước thép tại hiện trường','Backend custom instrument 42']) {
  test(`FIELD restores original free text without rewriting the draft: ${raw}`,async()=>{
    const h=await mounted(raw);
    assert.equal(h.input().props.value,raw);
    backMeasurements(h.s); await h.s.flush();
    assert.equal(h.calls.length,0); assert.equal(h.saved().measurements[0].instrument,raw);
    h.s.unmount();
  });
}
test('FIELD actual onChangeText saves exactly what Crew types without translation',async()=>{
  const h=await mounted('RULER');
  for(const text of ['Thước đo thép 2 m','RULER','  dụng cụ riêng / A-2  ']) {
    h.s.input('Dụng cụ đo thực tế',text);
    assert.equal(h.input().props.value,text);
    await h.s.flush();
    assert.equal(h.calls.at(-1).measurements[0].instrument,text);
  }
  h.s.unmount();
});

test('FIELD adds optional length and width with unique samples and preserves the required area',async()=>{
 const h=await mounted('Thước');
 for(const [label,type] of [['Chiều dài chỗ lõm','DepressionLength'],['Chiều rộng chỗ lõm','DepressionWidth']]) {
  h.s.press('Thêm số đo');h.s.render();h.s.press(label);await h.s.flush();
  assert.ok(h.saved().measurements.some(m=>m.type===type),'a new row persists before Done or Back');
 }
 backMeasurements(h.s);await h.s.flush();
 assert.deepEqual(h.calls.at(-1).measurements.map(m=>m.type),['Area','DepressionLength','DepressionWidth']);
 assert.equal(new Set(h.calls.at(-1).measurements.map(m=>m.sampleId)).size,3);
 assert.equal(h.s.nodes().some(n=>n.props.accessibilityLabel==='Bỏ Diện tích hư hại'),false);
 h.s.press('Chỉnh số đo');h.s.render();expand(h.s,'Sửa Chiều rộng chỗ lõm');h.s.render();
 const remove=h.s.nodes().find(n=>n.props.accessibilityLabel==='Bỏ Chiều rộng chỗ lõm');remove.props.onPress();
 await h.s.flush();
 assert.deepEqual(h.saved().measurements.map(m=>m.type),['Area','DepressionLength']);
 h.s.unmount();
});

test('FIELD submitted page shows server measurements once and no editable draft or new-draft action',async()=>{
  const submission={id:'receipt',taskId:'task',revision:2,readiness:'INCOMPLETE',missingReasons:['LOCATION_UNKNOWN'],
    measurements:[{sampleId:'server',type:'DepressionDepth',value:4,unit:'cm',instrument:'Thước máy chủ',method:'Đo trực tiếp'}],evidence:[]};
  const h=await mounted('Nháp không phải kết quả', {phase:'confirmed'}, {}, 'Submitted', submission);
  const nodes=h.s.nodes();
  const measurementGroups=nodes.filter(n=>n.type?.name==='SubmissionMeasurements');
  assert.equal(measurementGroups.length,1);
  // Render the pure submission group and its fact rows, which the hook harness leaves as nodes.
  const readText = node => {
    if (Array.isArray(node)) return node.map(readText).join(' ');
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node !== 'object') return String(node);
    if (['SubmissionMeasurements', 'SubmissionFact'].includes(node.type?.name)) {
      return readText(node.type(node.props));
    }
    return readText(node.props?.children);
  };
  const text = readText(measurementGroups[0]);
  assert.match(nodes.filter(n=>n.type==='Text').flatMap(n=>n.props.children).join(' '),/Hồ sơ đã gửi/);
  assert.match(text,/Thước máy chủ/);
  assert.doesNotMatch(readText(nodes.filter(n=>n.type==='Text'))+' '+text,/Số đo lượt trước|Số đo đang chỉnh|Nháp không phải kết quả/);
  assert.equal(nodes.some(n=>n.type==='InputField'),false);
  assert.equal(nodes.some(n=>n.type==='Button'&&n.props.title==='Đã xem kết quả — tạo nháp mới'),false);
  h.s.unmount();
});

test('FIELD typing a measurement does not move instrument and method into the reason slot',async()=>{
  const h=await mounted('Thước',null,{value:null,state:'UNKNOWN',unknownReason:'Chưa đo'});
  const labels=()=>h.s.nodes().filter(n=>n.type==='InputField').map(n=>n.props.label);
  const before=labels();
  h.s.input('Giá trị đo thực','4');
  assert.equal(labels().indexOf('Dụng cụ đo thực tế'),before.indexOf('Dụng cụ đo thực tế'));
  assert.equal(labels().indexOf('Phương pháp đo thực tế'),before.indexOf('Phương pháp đo thực tế'));
  h.s.unmount();
});

test('FIELD DepressionDepth is displayed as depth, never as length merely because dimension is LENGTH',async()=>{
  const h=await mounted('Thước',null,{type:'DepressionDepth',dimension:'LENGTH',unit:'cm'});
  const text=h.s.nodes().filter(n=>n.type==='Text').flatMap(n=>n.props.children).join(' ');
  assert.match(text,/Độ sâu/);assert.doesNotMatch(text,/Chiều dài/);
  h.s.unmount();
});
test('FIELD pending command exposes reconciliation without editable draft controls',async()=>{
  const command={phase:'pending',key:'immutable-key',version:'original-version',body:{measurements:[{instrument:'RULER'}]}};
  const h=await mounted('RULER',command), before=JSON.stringify(h.saved());
  assert.equal(h.input(),undefined);
  assert.equal(h.s.nodes().some(n=>n.type==='Button'&&['Chỉnh số đo','Chỉnh vị trí','Lưu nháp số đo','Chụp / chọn ảnh'].includes(n.props.title)),false);
  assert.ok(h.s.nodes().some(n=>n.type==='Button'&&n.props.title==='Kiểm tra lần gửi'));
  assert.equal(h.calls.length,0); assert.equal(JSON.stringify(h.saved()),before);
  h.s.unmount();
});

test('FIELD length unit changes preserve saved quantities and require a new value after clearing',async()=>{
  const h=await mounted('Thước',null,{type:'DepressionDepth',dimension:'LENGTH',unit:'cm',value:4});
  const unit=name=>h.s.nodes().find(n=>n.type==='Button'&&n.props.title===name);
  assert.equal(unit('mm').props.disabled,true);
  unit('mm').props.onPress();h.s.render();
  backMeasurements(h.s);await h.s.flush();
  assert.equal(h.saved().measurements[0].unit,'cm');
  assert.equal(h.saved().measurements[0].value,4);
  h.s.press('Chỉnh số đo');h.s.render();
  expand(h.s,'Sửa Độ sâu chỗ lõm');
  h.s.input('Giá trị đo thực','');h.s.render();
  assert.equal(unit('mm').props.disabled,false);
  h.s.press('mm');h.s.render();
  assert.equal(h.s.nodes().find(n=>n.props.label==='Giá trị đo thực').props.value,'');
  h.s.input('Giá trị đo thực','40');h.s.render();
  backMeasurements(h.s);await h.s.flush();
  const m=h.calls.at(-1).measurements[0];
  assert.equal(m.unit,'mm');assert.equal(m.value,40);assert.equal(m.sampleId,'sample');
  h.s.unmount();
});

for(const editor of ['measurements','position'])test('FIELD '+editor+' modal owns safe area without changing saved measurements or proof',async()=>{
 const h=await mounted('Thước hiện trường');
 if(editor==='position'){backMeasurements(h.s);await h.s.flush();h.s.press('Chỉnh vị trí');h.s.render();}
 const modal=h.s.nodes().find(n=>n.type==='Modal'&&n.props.visible===true&&!n.props.transparent);assert.ok(modal);assert.equal(modal.props.presentationStyle,'fullScreen');
 const provider=modal.props.children.flat(Infinity).find(n=>n.type==='SafeAreaProvider');assert.ok(provider,'native modal needs local safe area measurement');
 const safe=provider.props.children.flat(Infinity).find(n=>n.type==='SafeAreaScreen');assert.ok(safe);assert.equal(safe.props.keyboardAware,true);assert.equal(safe.props.scroll,true);assert.equal(safe.props.appearance,'crew');
 for(const control of h.s.nodes().filter(n=>n.type==='Button'||n.type==='InputField'))assert.equal(control.props.appearance,'warm','deep editors keep the Crew controls appearance');
 const before=JSON.stringify(h.saved());const count=h.calls.length;
 const header=typeof safe.props.header.props.onBack==='function'?safe.props.header:safe.props.header.props.children.flat(Infinity).find(n=>n.type==='AppHeader');
 await header.props.onBack();await h.s.flush();
 assert.equal(h.calls.length,count+(editor==='position'?1:0));assert.equal(JSON.stringify(h.saved()),before,'layout must preserve stored measurements, proof and command');h.s.unmount();
});

for (const unit of ['mm', 'cm', 'm']) {
  test(`FIELD Fast Track initializes the main API-080 sample in the API-146 unit ${unit}`, async () => {
    const rules = [{code:'DepressionDepth', unit, minimum:0, maximum:3}];
    const h = await mounted('', null, {}, undefined, undefined, 'CONDITIONAL_FT', rules, [], 1);
    const text = h.s.nodes().filter(n=>n.type==='Text').flatMap(n=>n.props.children).join(' ');
    assert.ok(text.includes(`0–3 ${unit}`));
    assert.doesNotMatch(text, /Diện tích hư hại|Độ chênh tấm/);
    h.s.input('Giá trị đo thực', '1.2');
    backMeasurements(h.s);
    await h.s.flush();
    assert.deepEqual(h.saved().measurements.map(({type,value,unit})=>[type,value,unit]), [['DepressionDepth',1.2,unit]]);
    h.s.unmount();
  });
}

test('FIELD late Fast Track policy updates the already auto-saved untouched placeholder',async()=>{
  const rules=[];
  const h=await mounted('',null,{},undefined,undefined,'CONDITIONAL_FT',rules,[],1);
  h.s.input('Dụng cụ đo thực tế','Thước');await h.s.flush();
  assert.equal(h.saved().measurements[0].unit,'cm');
  rules.push({code:'DepressionDepth',unit:'mm',minimum:0,maximum:30});
  h.s.render();await h.s.flush();
  assert.deepEqual(h.saved().measurements.map(({value,unit,instrument})=>[value,unit,instrument]),[[null,'mm','Thước']]);
  h.s.unmount();
});

test('FIELD Area-only policy keeps the API-080 depth requirement without assigning it a policy range', async () => {
  const rules = [{code:'Area', unit:'m²', minimum:0, maximum:3}];
  const h = await mounted('', null, {}, undefined, undefined, 'CONDITIONAL_FT', rules, [], 1);
  const text = h.s.nodes().filter(n=>n.type==='Text').flatMap(n=>n.props.children).join(' ').replace(/\s+/g, ' ');
  assert.match(text, /Độ sâu chỗ lõm Chưa nhập/);
  assert.match(text, /Diện tích hư hại Chưa nhập Ngưỡng sửa nhanh 0–3 m²/);
  assert.doesNotMatch(text, /Độ chênh tấm|0–3 cm/);
  h.s.press('Nhập diện tích hư hại');
  h.s.render();
  h.s.input('Giá trị đo thực', '1');
  backMeasurements(h.s);
  await h.s.flush();
  assert.deepEqual(h.saved().measurements.map(({type,value,unit})=>[type,value,unit]), [['DepressionDepth',null,'cm'],['Area',1,'m²']]);
  h.s.unmount();
});

test('FIELD Fast Track preserves a restored value in its original unit and guards manual relabeling', async () => {
  const rules = [{code:'DepressionDepth', unit:'m', minimum:0, maximum:3}];
  const h = await mounted('Thước', null, {type:'DepressionDepth',dimension:'LENGTH',unit:'cm',value:23}, undefined, undefined, 'CONDITIONAL_FT', rules, undefined, 1);
  const button = () => h.s.nodes().find(n=>n.type==='Button'&&n.props.title==='m');
  assert.equal(button().props.disabled,true);
  backMeasurements(h.s);
  await h.s.flush();
  assert.equal(h.saved().measurements[0].unit,'cm');
  assert.equal(h.saved().measurements[0].value,23);
  h.s.press('Chỉnh số đo');
  expand(h.s,'Sửa Độ sâu chỗ lõm');
  h.s.input('Giá trị đo thực','');
  assert.equal(button().props.disabled,false);
  h.s.press('m');
  h.s.input('Giá trị đo thực','0.23');
  backMeasurements(h.s);
  await h.s.flush();
  assert.equal(h.saved().measurements[0].unit,'m');
  assert.equal(h.saved().measurements[0].value,0.23);
  h.s.unmount();
});
